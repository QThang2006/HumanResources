import {
  Injectable,
  ConflictException,
  NotFoundException,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Between, In, Not } from 'typeorm';
import { OnboardingTask } from '../../entities/onboarding-task.entity';
import { CopilotMessage, CopilotMessageRole } from '../../entities/copilot-message.entity';
import { EmployeeMood, MoodType } from '../../entities/employee-mood.entity';
import { Document } from '../../entities/document.entity';
import { EmployeeTraining, TrainingStatus } from '../../entities/employee-training.entity';
import { TrainingCourse, TrainingCourseType } from '../../entities/training-course.entity';
import { User, UserRole } from '../../entities/user.entity';
import { Department } from '../../entities/department.entity';
import { GeminiService } from '../core/ai/gemini.service';
import { VectorService } from '../core/ai/vector.service';
import { N8nService } from '../core/automation/n8n.service';
import {
  getVietnamCalendarDayDiff,
  getVietnamDayBounds,
  getVietnamDayRange,
  getVietnamRecentDays,
  shiftVietnamDateKey,
} from './vietnam-time';
import {
  OnboardingTemplateService,
  resolveOnboardingTasksForUser,
} from './onboarding-template.service';
import {
  CreateOnboardingTaskDto,
  UpdateOnboardingTaskDto,
} from './dto/onboarding-task.dto';
import {
  CopilotToolActionResult,
  detectCopilotToolIntent,
} from './copilot-agent';
import { getTrainingCourseDetails } from '../training/training-course-history';
import { parseTrainingDueDate } from '../training/training-due-date';
import { canReadDocument, readableDocumentVisibilities, redactDocumentHistory } from '../documents/document-access';

/**
 * 📌 PHÂN HỆ ONBOARDING, COPILOT RAG & TEAM MOOD
 * Phân công:
 * - Thành viên 4: Checklist thử việc 30 ngày, Khóa học L&D, Trợ lý AI Copilot RAG (Sprint 4)
 * - Thành viên 3: Check-in cảm xúc hàng ngày, Giám sát Team Mood & Can thiệp Burnout 1-on-1 (Sprint 3 & 4)
 */
@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    @InjectRepository(OnboardingTask)
    private readonly taskRepository: Repository<OnboardingTask>,
    @InjectRepository(EmployeeMood)
    private readonly moodRepository: Repository<EmployeeMood>,
    @InjectRepository(Document)
    private readonly docRepository: Repository<Document>,
    @InjectRepository(EmployeeTraining)
    private readonly trainingRepository: Repository<EmployeeTraining>,
    @InjectRepository(TrainingCourse)
    private readonly courseRepository: Repository<TrainingCourse>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Department)
    private readonly departmentRepository: Repository<Department>,
    private readonly geminiService: GeminiService,
    private readonly vectorService: VectorService,
    private readonly n8nService: N8nService,
    @Optional()
    private readonly templateService?: OnboardingTemplateService,
    @Optional()
    @InjectRepository(CopilotMessage)
    private readonly copilotMessageRepository?: Repository<CopilotMessage>,
  ) { }

  // ────────────────────────────────────────────────────────────────────
  // THÀNH VIÊN 3: LỘ TRÌNH THỬ VIỆC 30 NGÀY (Bước 2)
  // ────────────────────────────────────────────────────────────────────

  /**
   * Lấy danh sách nhiệm vụ onboarding + tính phần trăm hoàn thành.
   * progressPercent = (số task isCompleted / tổng số task) * 100, làm tròn.
   */
  async getTasks(userId: number) {
    let tasks = await this.taskRepository.find({
      where: { userId },
      order: { dueDay: 'ASC' },
    });

    // Tự động khởi tạo lộ trình 10 nhiệm vụ mẫu cho nhân viên mới nếu chưa có
    if (tasks.length === 0) {
      await this.seedOnboardingTasks(userId);
      tasks = await this.taskRepository.find({
        where: { userId },
        order: { dueDay: 'ASC' },
      });
    }

    const total = tasks.length;
    const completed = tasks.filter((t) => t.isCompleted).length;
    const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

    return {
      userId,
      progressPercent,
      totalTasks: total,
      completedTasks: completed,
      tasks,
      message: total === 0
        ? 'Chưa có nhiệm vụ onboarding nào. Vui lòng liên hệ HR.'
        : `Lộ trình thử việc: ${completed}/${total} nhiệm vụ hoàn thành (${progressPercent}%).`,
    };
  }

  /**
   * Kiểm tra phạm vi quản lý của MANAGER đối với một nhân viên mục tiêu.
   * Hợp lệ khi nhân viên thuộc cùng phòng ban, có `managerId === actorId`,
   * hoặc thuộc phòng ban do `actorId` làm Trưởng phòng (`department.managerId === actorId`).
   */
  private async assertManagerCanAccessEmployee(
    actorId: number,
    targetUserId: number,
    preloadedTargetUser?: User | null,
  ): Promise<void> {
    const [actor, targetUser] = await Promise.all([
      this.userRepository.findOne({ where: { id: actorId } }),
      preloadedTargetUser !== undefined
        ? Promise.resolve(preloadedTargetUser)
        : this.userRepository.findOne({
            where: { id: targetUserId },
            relations: ['department'],
          }),
    ]);

    if (!actor || !targetUser) {
      throw new ForbiddenException(
        'Bạn không có quyền thao tác với nhân viên thuộc phòng ban khác.',
      );
    }

    const isDirectManager = targetUser.managerId === actor.id;
    const isDepartmentHead = targetUser.department?.managerId === actor.id;
    const isSameDepartment =
      actor.departmentId !== null &&
      actor.departmentId !== undefined &&
      targetUser.departmentId !== null &&
      targetUser.departmentId !== undefined &&
      actor.departmentId === targetUser.departmentId;

    if (!isDirectManager && !isDepartmentHead && !isSameDepartment) {
      throw new ForbiddenException(
        'Bạn chỉ có quyền thao tác với nhân viên thuộc phòng ban hoặc quyền quản lý của mình.',
      );
    }
  }

  /**
   * Toggle trạng thái hoàn thành nhiệm vụ.
   * - Nếu chưa hoàn thành → đánh dấu hoàn thành + ghi completedAt
   * - Nếu đã hoàn thành → bỏ đánh dấu + xóa completedAt
   * Trả về task đã cập nhật + progress mới.
   */
  async toggleTask(taskId: number, userId: number, userRole?: UserRole) {
    const task = await this.taskRepository.findOne({
      where: { id: taskId },
    });

    if (!task) {
      throw new NotFoundException(`Không tìm thấy nhiệm vụ #${taskId}.`);
    }

    // Nếu không phải chính chủ, kiểm tra quyền MANAGER, HR hoặc SUPERADMIN
    if (task.userId !== userId) {
      if (
        !userRole ||
        (userRole !== UserRole.MANAGER &&
          userRole !== UserRole.HR &&
          userRole !== UserRole.SUPERADMIN)
      ) {
        throw new ForbiddenException(
          'Bạn không có quyền thao tác trên nhiệm vụ của nhân viên khác.',
        );
      }

      // 🔒 MANAGER chỉ được thao tác task của nhân viên cùng phòng ban hoặc dưới quyền quản lý
      if (userRole === UserRole.MANAGER) {
        await this.assertManagerCanAccessEmployee(userId, task.userId);
      }
    }

    // Toggle trạng thái
    task.isCompleted = !task.isCompleted;
    task.completedAt = task.isCompleted ? new Date() : null;

    const saved = await this.taskRepository.save(task);
    const taskOwnerId = task.userId;

    this.logger.log(
      `📋 Task toggled: taskId=${taskId}, targetUserId=${taskOwnerId}, byUserId=${userId}, isCompleted=${saved.isCompleted}`,
    );

    // Tính lại progress của nhân viên sở hữu task sau khi toggle
    const allTasks = await this.taskRepository.find({ where: { userId: taskOwnerId } });
    const total = allTasks.length;
    const completed = allTasks.filter((t) => t.isCompleted).length;
    const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

    return {
      task: saved,
      progressPercent,
      totalTasks: total,
      completedTasks: completed,
      message: saved.isCompleted
        ? `✅ Đã hoàn thành: "${saved.title}"`
        : `↩️ Đã bỏ đánh dấu: "${saved.title}"`,
    };
  }

  /**
   * Tính lại tiến độ onboarding cho 1 nhân viên sau khi thêm/sửa/xóa nhiệm vụ.
   */
  private async computeTaskProgress(userId: number) {
    const allTasks = await this.taskRepository.find({
      where: { userId },
      order: { dueDay: 'ASC', id: 'ASC' },
    });
    const totalTasks = allTasks.length;
    const completedTasks = allTasks.filter((t) => t.isCompleted).length;
    const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
    return { totalTasks, completedTasks, progressPercent };
  }

  /**
   * HR / Manager / SuperAdmin thêm nhiệm vụ thử việc riêng cho 1 nhân viên.
   */
  async createTaskForEmployee(
    dto: CreateOnboardingTaskDto,
    actorId: number,
    actorRole: UserRole,
  ) {
    if (
      actorRole !== UserRole.MANAGER &&
      actorRole !== UserRole.HR &&
      actorRole !== UserRole.SUPERADMIN
    ) {
      throw new ForbiddenException('Bạn không có quyền thêm nhiệm vụ thử việc.');
    }

    const targetUser = await this.userRepository.findOne({
      where: { id: dto.userId },
      relations: ['department'],
    });
    if (!targetUser) {
      throw new NotFoundException(`Không tìm thấy nhân viên #${dto.userId}.`);
    }

    if (actorRole === UserRole.MANAGER && targetUser.id !== actorId) {
      await this.assertManagerCanAccessEmployee(actorId, targetUser.id, targetUser);
    }

    const created = this.taskRepository.create({
      userId: targetUser.id,
      title: dto.title.trim(),
      description: dto.description?.trim() || '',
      category: dto.category,
      dueDay: dto.dueDay,
      isCompleted: false,
      completedAt: null as any,
    });
    const saved = await this.taskRepository.save(created);
    const progress = await this.computeTaskProgress(targetUser.id);

    this.logger.log(
      `➕ Onboarding task created: taskId=${saved.id}, targetUserId=${targetUser.id}, byUserId=${actorId}`,
    );

    return {
      task: saved,
      ...progress,
      message: `Đã thêm nhiệm vụ "${saved.title}" cho ${targetUser.fullName}.`,
    };
  }

  /**
   * HR / Manager / SuperAdmin chỉnh sửa nhiệm vụ thử việc của 1 nhân viên.
   */
  async updateTaskForEmployee(
    taskId: number,
    dto: UpdateOnboardingTaskDto,
    actorId: number,
    actorRole: UserRole,
  ) {
    if (
      actorRole !== UserRole.MANAGER &&
      actorRole !== UserRole.HR &&
      actorRole !== UserRole.SUPERADMIN
    ) {
      throw new ForbiddenException('Bạn không có quyền chỉnh sửa nhiệm vụ thử việc.');
    }

    const task = await this.taskRepository.findOne({ where: { id: taskId } });
    if (!task) {
      throw new NotFoundException(`Không tìm thấy nhiệm vụ #${taskId}.`);
    }

    if (actorRole === UserRole.MANAGER && task.userId !== actorId) {
      await this.assertManagerCanAccessEmployee(actorId, task.userId);
    }

    if (dto.title !== undefined) task.title = dto.title.trim();
    if (dto.description !== undefined) task.description = dto.description.trim();
    if (dto.category !== undefined) task.category = dto.category;
    if (dto.dueDay !== undefined) task.dueDay = dto.dueDay;

    const saved = await this.taskRepository.save(task);
    const progress = await this.computeTaskProgress(task.userId);

    this.logger.log(
      `✏️ Onboarding task updated: taskId=${saved.id}, targetUserId=${task.userId}, byUserId=${actorId}`,
    );

    return {
      task: saved,
      ...progress,
      message: `Đã cập nhật nhiệm vụ "${saved.title}".`,
    };
  }

  /**
   * HR / Manager / SuperAdmin xóa nhiệm vụ thử việc của 1 nhân viên.
   */
  async deleteTaskForEmployee(
    taskId: number,
    actorId: number,
    actorRole: UserRole,
  ) {
    if (
      actorRole !== UserRole.MANAGER &&
      actorRole !== UserRole.HR &&
      actorRole !== UserRole.SUPERADMIN
    ) {
      throw new ForbiddenException('Bạn không có quyền xóa nhiệm vụ thử việc.');
    }

    const task = await this.taskRepository.findOne({ where: { id: taskId } });
    if (!task) {
      throw new NotFoundException(`Không tìm thấy nhiệm vụ #${taskId}.`);
    }

    if (actorRole === UserRole.MANAGER && task.userId !== actorId) {
      await this.assertManagerCanAccessEmployee(actorId, task.userId);
    }

    await this.taskRepository.delete({ id: taskId });
    const progress = await this.computeTaskProgress(task.userId);

    this.logger.log(
      `🗑️ Onboarding task deleted: taskId=${taskId}, targetUserId=${task.userId}, byUserId=${actorId}`,
    );

    return {
      deletedTaskId: taskId,
      userId: task.userId,
      ...progress,
      message: `Đã xóa nhiệm vụ "${task.title}".`,
    };
  }

  // ────────────────────────────────────────────────────────────────────
  // THÀNH VIÊN 3: CHECK-IN CẢM XÚC HÀNG NGÀY & BURNOUT DETECTION
  // ────────────────────────────────────────────────────────────────────

  /**
   * Kiểm tra nhân viên đã check-in cảm xúc hôm nay chưa.
   * Trả về bản ghi mood nếu đã check-in, hoặc null nếu chưa.
   */
  async getTodayMood(userId: number, now: Date = new Date()): Promise<EmployeeMood | null> {
    const { startOfDay, endOfDay } = getVietnamDayBounds(now);

    const todayMood = await this.moodRepository.findOne({
      where: {
        userId,
        createdAt: Between(startOfDay, endOfDay),
      },
      order: { createdAt: 'DESC' },
    });

    return todayMood || null;
  }

  /**
   * Lấy lịch sử cảm xúc N ngày gần nhất (mặc định 7 ngày) theo múi giờ Việt Nam (Asia/Ho_Chi_Minh).
   * Frontend dùng để hiển thị dãy chấm tròn mood history.
   */
  async getMoodHistory(
    userId: number,
    days: number = 7,
    now: Date = new Date(),
  ): Promise<EmployeeMood[]> {
    const { startDate, endDate } = getVietnamDayRange(days, now);

    return this.moodRepository.find({
      where: {
        userId,
        createdAt: Between(startDate, endDate),
      },
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * Ghi nhận cảm xúc hàng ngày + Phát hiện kiệt sức tự động (Burnout Detection).
   *
   * Luồng xử lý:
   *   1. Chặn trùng: Mỗi nhân viên chỉ được check-in 1 lần/ngày (theo ngày Việt Nam Asia/Ho_Chi_Minh).
   *   2. Tạo bản ghi EmployeeMood mới trong DB.
   *   3. Nếu mood = STRESSED → đếm chuỗi ngày STRESSED liên tiếp gần nhất theo lịch Việt Nam.
   *   4. Nếu chuỗi ≥ 3 ngày → đánh cờ isBurnoutRisk = true
   *      → gọi n8nService.triggerBurnoutAlert() bắn Telegram/Email cho HR & Manager.
   *
   * Tham khảo thiết kế: Lattice (1 lần/ngày), 15Five (ngưỡng 3 tuần), WHO Burnout Framework.
   */
  async recordMood(
    userId: number,
    mood: MoodType,
    feedbackText?: string,
    now: Date = new Date(),
  ) {
    // ── Bước 1: Chặn check-in trùng (1 lần/ngày theo giờ Việt Nam) ──
    const existing = await this.getTodayMood(userId, now);
    if (existing) {
      throw new ConflictException(
        'Bạn đã chia sẻ cảm xúc hôm nay rồi. Hẹn gặp lại ngày mai!',
      );
    }

    // ── Bước 2: Tạo bản ghi mood mới ──
    const newMood = this.moodRepository.create({
      userId,
      mood,
      feedbackText: feedbackText || null,
    });

    // ── Bước 3: Burnout Detection (chỉ khi STRESSED) ──
    if (mood === MoodType.STRESSED) {
      // Lấy 5 bản ghi mood gần nhất (trước hôm nay) để đếm chuỗi stress liên tiếp
      const recentMoods = await this.moodRepository.find({
        where: { userId },
        order: { createdAt: 'DESC' },
        take: 5,
      });

      // Đếm chuỗi STRESSED liên tiếp theo ngày làm việc thực tế tại Việt Nam (chặn đứt chuỗi nếu > 3 ngày)
      let consecutiveStressBefore = 0;
      let lastCheckDate: Date = getVietnamDayBounds(now).startOfDay;

      for (const record of recentMoods) {
        if (record.mood !== MoodType.STRESSED) {
          break;
        }

        const recordDayStart = getVietnamDayBounds(new Date(record.createdAt)).startOfDay;
        const diffDays = getVietnamCalendarDayDiff(lastCheckDate, recordDayStart);

        // Khoảng cách <= 3 ngày (cho phép 2 ngày cuối tuần T7, CN mà không làm đứt chuỗi)
        if (diffDays >= 1 && diffDays <= 3) {
          consecutiveStressBefore++;
          lastCheckDate = recordDayStart;
        } else {
          // Khoảng cách ngày quá xa (> 3 ngày) -> đứt chuỗi căng thẳng liên tục
          break;
        }
      }

      // Tổng cộng = chuỗi trước đó + 1 (hôm nay). Ngưỡng cảnh báo: ≥ 3 ngày
      const totalStressDays = consecutiveStressBefore + 1;

      if (totalStressDays >= 3) {
        newMood.isBurnoutRisk = true;

        this.logger.warn(
          `🔴 BURNOUT DETECTED: userId=${userId} — ${totalStressDays} ngày STRESSED liên tiếp!`,
        );

        // Lấy thông tin nhân viên để gửi cảnh báo có tên và phòng ban
        const user = await this.userRepository.findOne({
          where: { id: userId },
          relations: ['department'],
        });

        // Bắn webhook n8n → Telegram Bot / Email cho HR & Manager
        await this.n8nService.triggerBurnoutAlert({
          userId,
          employeeName: user?.fullName || 'Nhân viên',
          departmentName: user?.department?.name || 'Chưa xác định',
          stressDays: totalStressDays,
          latestFeedback: feedbackText,
        });
      }
    }

    // ── Bước 4: Lưu vào MySQL và trả kết quả ──
    const saved = await this.moodRepository.save(newMood);

    this.logger.log(
      `✅ Mood check-in: userId=${userId}, mood=${mood}, burnoutRisk=${saved.isBurnoutRisk}`,
    );

    return saved;
  }

  // ────────────────────────────────────────────────────────────────────
  // THÀNH VIÊN 3: GIÁM SÁT TEAM MOOD & CAN THIỆP BURNOUT (Bước 3)
  // ────────────────────────────────────────────────────────────────────

  /**
   * Lấy danh sách cảnh báo kiệt sức (burnout) chưa được xử lý.
   * JOIN user để lấy fullName, department.
   * Chỉ HR và SUPERADMIN được xem (controller đã guard).
   */
  async getBurnoutAlerts() {
    const alerts = await this.moodRepository.find({
      where: {
        isBurnoutRisk: true,
        isResolved: false,
      },
      relations: ['user', 'user.department'],
      order: { createdAt: 'DESC' },
    });

    return alerts.map((alert) => ({
      id: alert.id,
      userId: alert.userId,
      employeeName: alert.user?.fullName || 'Không xác định',
      departmentName: alert.user?.department?.name || 'Chưa phân phòng',
      mood: alert.mood,
      feedbackText: alert.feedbackText,
      isBurnoutRisk: alert.isBurnoutRisk,
      isResolved: alert.isResolved,
      createdAt: alert.createdAt,
    }));
  }

  /**
   * Manager/HR/SuperAdmin can thiệp xử lý cảnh báo kiệt sức.
   * - MANAGER chỉ được xử lý cảnh báo của nhân viên thuộc phòng ban hoặc dưới quyền quản lý.
   * - HR & SUPERADMIN được xử lý trên toàn hệ thống.
   * Đánh dấu isResolved = true, ghi lại resolvedById + resolvedNote.
   */
  async resolveBurnout(
    id: number,
    managerId: number,
    note?: string,
    actorRole?: UserRole,
  ) {
    const mood = await this.moodRepository.findOne({
      where: { id },
      relations: ['user', 'user.department'],
    });

    if (!mood) {
      throw new NotFoundException(`Không tìm thấy bản ghi mood #${id}.`);
    }

    // Xác định vai trò người thao tác (defense-in-depth nếu gọi trực tiếp từ service)
    let effectiveRole = actorRole;
    if (!effectiveRole) {
      const actor = await this.userRepository.findOne({ where: { id: managerId } });
      effectiveRole = actor?.role;
    }

    if (
      effectiveRole !== UserRole.MANAGER &&
      effectiveRole !== UserRole.HR &&
      effectiveRole !== UserRole.SUPERADMIN
    ) {
      throw new ForbiddenException(
        'Bạn không có quyền xử lý cảnh báo kiệt sức của nhân viên.',
      );
    }

    // 🔒 MANAGER chỉ được xử lý cảnh báo của nhân viên cùng phòng ban hoặc dưới quyền quản lý
    if (effectiveRole === UserRole.MANAGER && mood.userId !== managerId) {
      await this.assertManagerCanAccessEmployee(managerId, mood.userId, mood.user);
    }

    if (mood.isResolved) {
      return {
        id: mood.id,
        isResolved: true,
        message: 'Cảnh báo này đã được xử lý trước đó.',
      };
    }

    mood.isResolved = true;
    mood.resolvedById = managerId;
    mood.resolvedNote = note || 'Đã hẹn 1-on-1 gỡ rối với nhân viên.';

    const saved = await this.moodRepository.save(mood);

    this.logger.log(
      `🟢 Burnout resolved: moodId=${id}, resolvedBy=managerId#${managerId}`,
    );

    return {
      id: saved.id,
      userId: saved.userId,
      employeeName: saved.user?.fullName || 'Không xác định',
      isResolved: saved.isResolved,
      resolvedById: saved.resolvedById,
      resolvedNote: saved.resolvedNote,
      message: `✅ Đã can thiệp thành công cho nhân viên ${saved.user?.fullName || '#' + saved.userId}.`,
    };
  }

  /**
   * Lấy mood hôm nay của toàn bộ nhân viên theo từng phòng ban.
   * - Hỗ trợ lọc theo từng ban (departmentId) phù hợp với toàn bộ flow n8n và ATS.
   * - Hỗ trợ cả MANAGER, HR, SUPERADMIN giám sát.
   * - QUY TẮC CHUẨN: Chỉ lấy nhân viên (role = EMPLOYEE), loại bỏ SuperAdmin và chính Manager ra khỏi danh sách cấp dưới.
   * - Tổng hợp cảnh báo sớm nếu có nhân viên check-in Căng thẳng hôm nay.
   */
  async getTeamMood(
    userId: number,
    userRole?: UserRole,
    departmentId?: number,
    now: Date = new Date(),
  ) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['department'],
    });

    const isManagerRole =
      userRole === UserRole.MANAGER || (!userRole && user?.role === UserRole.MANAGER);

    // Lấy tất cả phòng ban hiện có để cung cấp cho bộ lọc (Dropdown Filter)
    const allDepartments = await this.departmentRepository.find({
      order: { name: 'ASC' },
    });

    // 🔒 NGUYÊN TẮC: Nếu là MANAGER, CHỈ ĐƯỢC PHÉP xem phòng ban của chính mình quản lý, không xem phòng khác!
    // Chỉ có SUPERADMIN và HR mới có quyền chọn phòng ban khác.
    let targetDeptId = departmentId;
    if (isManagerRole) {
      targetDeptId = user?.departmentId || undefined;
    } else if (!targetDeptId) {
      if (user?.departmentId) {
        targetDeptId = user.departmentId;
      } else if (allDepartments.length > 0) {
        targetDeptId = allDepartments[0].id;
      }
    }

    const currentDept = allDepartments.find((d) => d.id === targetDeptId) || user?.department;
    const departmentName = currentDept?.name || 'Toàn công ty';

    // Nếu là Manager, chỉ gửi danh sách chứa phòng ban của họ (không cho đổi phòng ban)
    const accessibleDepartments = isManagerRole
      ? (currentDept ? [{ id: currentDept.id, name: currentDept.name, code: currentDept.code }] : [])
      : allDepartments.map((d) => ({
          id: d.id,
          name: d.name,
          code: d.code,
        }));

    // Lấy danh sách nhân viên thuộc phòng ban mục tiêu:
    // CHỈ lấy nhân viên (role = EMPLOYEE), loại trừ tài khoản đang đăng nhập và các Manager/SuperAdmin
    let teamMembers: User[] = [];
    if (targetDeptId) {
      teamMembers = await this.userRepository.find({
        where: {
          departmentId: targetDeptId,
          role: UserRole.EMPLOYEE,
          isActive: true,
          id: Not(userId),
        },
        order: { fullName: 'ASC' },
      });
    }

    const { startOfDay, endOfDay } = getVietnamDayBounds(now);

    // ── 1. MOOD HÔM NAY (theo ngày Việt Nam Asia/Ho_Chi_Minh) ──
    const memberIds = teamMembers.map((m) => m.id);
    let todayMoods: EmployeeMood[] = [];

    if (memberIds.length > 0) {
      todayMoods = await this.moodRepository.find({
        where: {
          userId: In(memberIds),
          createdAt: Between(startOfDay, endOfDay),
        },
        relations: ['user'],
        order: { createdAt: 'DESC' },
      });
    }

    // ── 2. TỔNG HỢP MOOD TUẦN (7 NGÀY GẦN NHẤT THEO GIỜ VIỆT NAM) ──
    const { startDate: past7DaysStart } = getVietnamDayRange(7, now);
    const recent7Days = getVietnamRecentDays(7, now);

    let weekMoods: EmployeeMood[] = [];
    if (memberIds.length > 0) {
      weekMoods = await this.moodRepository.find({
        where: {
          userId: In(memberIds),
          createdAt: Between(past7DaysStart, endOfDay),
        },
        order: { createdAt: 'ASC' },
      });
    }

    // Phân bổ mood 7 ngày theo từng ngày Việt Nam (Day-by-Day Trend)
    const daysTrend = [];
    const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

    for (const dayInfo of recent7Days) {
      const dayRecords = weekMoods.filter((m) => {
        const time = new Date(m.createdAt).getTime();
        return time >= dayInfo.startOfDay.getTime() && time <= dayInfo.endOfDay.getTime();
      });

      const dayGreat = dayRecords.filter((m) => m.mood === MoodType.GREAT).length;
      const dayNormal = dayRecords.filter((m) => m.mood === MoodType.NORMAL).length;
      const dayStressed = dayRecords.filter((m) => m.mood === MoodType.STRESSED).length;
      const dayTotal = dayRecords.length;

      let dominantMood: MoodType | null = null;
      if (dayTotal > 0) {
        if (dayGreat >= dayNormal && dayGreat >= dayStressed) dominantMood = MoodType.GREAT;
        else if (dayStressed >= dayNormal) dominantMood = MoodType.STRESSED;
        else dominantMood = MoodType.NORMAL;
      }

      const dayLabel = dayInfo.isToday
        ? 'Hôm nay'
        : `${dayNames[dayInfo.dayOfWeek]} (${dayInfo.displayDate})`;

      daysTrend.push({
        date: dayInfo.dateKey,
        dayLabel,
        dayName: dayNames[dayInfo.dayOfWeek],
        isToday: dayInfo.isToday,
        stats: {
          great: dayGreat,
          normal: dayNormal,
          stressed: dayStressed,
          total: dayTotal,
        },
        dominantMood,
      });
    }

    // Tổng hợp chỉ số tuần
    const totalWeekCheckins = weekMoods.length;
    const weekGreat = weekMoods.filter((m) => m.mood === MoodType.GREAT).length;
    const weekNormal = weekMoods.filter((m) => m.mood === MoodType.NORMAL).length;
    const weekStressed = weekMoods.filter((m) => m.mood === MoodType.STRESSED).length;

    const greatPercent = totalWeekCheckins > 0 ? Math.round((weekGreat / totalWeekCheckins) * 100) : 0;
    const normalPercent = totalWeekCheckins > 0 ? Math.round((weekNormal / totalWeekCheckins) * 100) : 0;
    const stressedPercent = totalWeekCheckins > 0 ? Math.round((weekStressed / totalWeekCheckins) * 100) : 0;

    // Chỉ số năng lượng đội ngũ (Morale Score / 100)
    const moraleScore = totalWeekCheckins > 0
      ? Math.round(((weekGreat * 100) + (weekNormal * 70) + (weekStressed * 30)) / totalWeekCheckins)
      : 85;

    let moraleStatus = 'Năng Lượng Tích Cực';
    let moraleBadgeColor = 'emerald';
    if (moraleScore < 60) {
      moraleStatus = 'Cần Giải Tỏa Áp Lực';
      moraleBadgeColor = 'rose';
    } else if (moraleScore < 75) {
      moraleStatus = 'Duy Trì Ổn Định';
      moraleBadgeColor = 'amber';
    }

    const weeklySummary = {
      totalCheckins: totalWeekCheckins,
      moraleScore,
      moraleStatus,
      moraleBadgeColor,
      stats: {
        great: weekGreat,
        normal: weekNormal,
        stressed: weekStressed,
      },
      percentages: {
        great: greatPercent,
        normal: normalPercent,
        stressed: stressedPercent,
      },
      daysTrend,
    };

    // Nhóm weekMoods theo userId để gán lịch sử 7 ngày vào từng thành viên
    const userWeekMoodsMap = new Map<number, EmployeeMood[]>();
    for (const m of weekMoods) {
      const list = userWeekMoodsMap.get(m.userId) || [];
      list.push(m);
      userWeekMoodsMap.set(m.userId, list);
    }

    // ── 3. NGUY CƠ BURNOUT CHƯA RESOLVE ──
    let unresolvedBurnouts: EmployeeMood[] = [];
    if (memberIds.length > 0) {
      unresolvedBurnouts = await this.moodRepository.find({
        where: {
          userId: In(memberIds),
          isBurnoutRisk: true,
          isResolved: false,
        },
        relations: ['user'],
        order: { createdAt: 'DESC' },
      });
    }

    // Map mood hôm nay theo userId để tra cứu nhanh
    const moodMap = new Map(todayMoods.map((m) => [m.userId, m]));

    const teamOverview = teamMembers.map((member) => {
      const todayMood = moodMap.get(member.id);
      const memberWeekMoods = userWeekMoodsMap.get(member.id) || [];

      // Dải 7 chấm tròn cảm xúc của nhân viên này trong 7 ngày (theo giờ Việt Nam)
      const history7Days = recent7Days.map((dayInfo) => {
        const found = memberWeekMoods.find((m) => {
          const t = new Date(m.createdAt).getTime();
          return t >= dayInfo.startOfDay.getTime() && t <= dayInfo.endOfDay.getTime();
        });

        return {
          date: dayInfo.dateKey,
          dayName: dayNames[dayInfo.dayOfWeek],
          isToday: dayInfo.isToday,
          mood: found?.mood || null,
          hasCheckedIn: !!found,
        };
      });

      return {
        userId: member.id,
        fullName: member.fullName,
        jobTitle: member.jobTitle,
        hasCheckedIn: !!todayMood,
        mood: todayMood?.mood || null,
        feedbackText: todayMood?.feedbackText || null,
        isBurnoutRisk: todayMood?.isBurnoutRisk || false,
        history7Days,
      };
    });

    // Thống kê nhịp năng lượng hôm nay
    const checkedInCount = teamOverview.filter((m) => m.hasCheckedIn).length;
    const stressedCount = teamOverview.filter((m) => m.mood === 'STRESSED').length;
    const greatCount = teamOverview.filter((m) => m.mood === 'GREAT').length;
    const normalCount = teamOverview.filter((m) => m.mood === 'NORMAL').length;

    // Danh sách nhân viên check-in Căng thẳng hôm nay (Cảnh báo sớm trong ngày)
    const todayStressed = teamOverview
      .filter((m) => m.mood === 'STRESSED')
      .map((m) => ({
        userId: m.userId,
        employeeName: m.fullName,
        jobTitle: m.jobTitle,
        feedbackText: m.feedbackText,
      }));

    return {
      departmentId: targetDeptId,
      departmentName,
      departments: accessibleDepartments,
      canSwitchDepartment: !isManagerRole,
      managerId: userId,
      totalMembers: teamMembers.length,
      checkedInCount,
      stats: {
        great: greatCount,
        normal: normalCount,
        stressed: stressedCount,
      },
      teamOverview,
      weeklySummary, // 🌟 Bổ sung Tổng Hợp Mood 7 Ngày Gần Nhất
      burnoutAlerts: unresolvedBurnouts.map((b) => ({
        id: b.id,
        userId: b.userId,
        employeeName: b.user?.fullName || 'Không xác định',
        mood: b.mood,
        feedbackText: b.feedbackText,
        createdAt: b.createdAt,
      })),
      todayStressed,
    };
  }

  /**
   * Lấy danh sách khóa đào tạo (L&D) được gán cho nhân viên.
   * Truy vấn từ bảng employee_trainings kết hợp training_courses.
   */
  async getTrainings(userId: number) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('Không tìm thấy nhân viên.');
    }

    if (user.role === UserRole.EMPLOYEE) {
      try {
        const mandatoryCourses = await this.courseRepository.find({
          where: { type: TrainingCourseType.MANDATORY, isArchived: false },
        });

        if (mandatoryCourses.length > 0) {
          const existingAssignments = await this.trainingRepository.find({
            where: { userId },
            select: ['courseId'],
          });
          const assignedCourseIds = new Set(existingAssignments.map((a) => a.courseId));

          const unassigned = mandatoryCourses.filter((c) => !assignedCourseIds.has(c.id));
          if (unassigned.length > 0) {
            const dueAt = parseTrainingDueDate(
              shiftVietnamDateKey(getVietnamDayBounds().dateKey, 30),
            );
            const newAssignments = unassigned.map((c) =>
              this.trainingRepository.create({
                userId,
                courseId: c.id,
                progressPercent: 0,
                assignedByAi: false,
                status: TrainingStatus.ASSIGNED,
                dueAt,
              }),
            );
            await this.trainingRepository.save(newAssignments);
          }
        }
      } catch (err) {
        this.logger.warn(
          `Không thể tự động đồng bộ khóa học bắt buộc cho user ${userId}: ${(err as Error).message}`,
        );
      }
    }

    // 2. Truy vấn danh sách khóa học thực tế
    const trainings = await this.trainingRepository.find({
      where: { userId },
      relations: ['course'],
      order: { createdAt: 'DESC' },
    });

    return trainings.map((t) => {
      const course = getTrainingCourseDetails(t);
      return {
        id: t.id,
        courseId: t.courseId,
        title: course?.title || 'Khóa học đào tạo',
        type: course?.type || 'MANDATORY',
        skillsProvided: course?.skillsProvided || [],
        courseUrl: course?.courseUrl || null,
        durationHours: course?.durationHours ?? 10,
        isCourseDeleted: t.courseId === null,
        progressPercent: t.progressPercent,
        status: t.status,
        assignedByAi: t.assignedByAi,
        aiReason: t.aiReason,
        completedAt: t.completedAt,
        dueAt: t.dueAt ?? null,
        createdAt: t.createdAt,
      };
    });
  }

  /**
   * Cập nhật tiến độ học tập của nhân viên.
   */
  async updateTrainingProgress(assignmentId: number, userId: number, progressPercent: number) {
    const assignment = await this.trainingRepository.findOne({
      where: { id: assignmentId, userId },
      relations: ['course'],
    });

    if (!assignment) {
      throw new NotFoundException('Không tìm thấy thông tin khóa học được gán cho bạn.');
    }

    const validProgress = Math.min(100, Math.max(0, progressPercent));
    assignment.progressPercent = validProgress;
    if (validProgress === 100) {
      assignment.status = TrainingStatus.COMPLETED;
      assignment.completedAt = new Date();
    } else if (validProgress > 0) {
      assignment.status = TrainingStatus.IN_PROGRESS;
      assignment.completedAt = null;
    } else {
      assignment.status = TrainingStatus.ASSIGNED;
      assignment.completedAt = null;
    }

    await this.trainingRepository.update({ id: assignmentId, userId }, {
      progressPercent: assignment.progressPercent,
      status: assignment.status,
      completedAt: assignment.completedAt,
    });
    const saved = await this.trainingRepository.findOne({ where: { id: assignmentId, userId } });
    this.logger.log(`🎓 Training progress updated: assignmentId=${assignmentId}, userId=${userId}, progress=${validProgress}%`);
    return saved;
  }

  /**
   * Giám sát tiến độ thử việc & onboarding của nhân viên theo từng phòng ban.
   * - Hỗ trợ Manager, HR, SuperAdmin.
   * - Tự động đối soát và nạp đủ 10 task onboarding cho nhân viên nếu chưa có.
   * - Tính toán completedTasks, totalTasks, progressPercent cho từng nhân sự.
   */
  async getTeamOnboarding(userId: number, userRole?: UserRole, departmentId?: number) {
    const user = await this.userRepository.findOne({
      where: { id: userId },
      relations: ['department'],
    });

    const isManagerRole =
      userRole === UserRole.MANAGER || (!userRole && user?.role === UserRole.MANAGER);

    const allDepartments = await this.departmentRepository.find({
      order: { name: 'ASC' },
    });

    // 🔒 NGUYÊN TẮC: Nếu là MANAGER, chỉ xem phòng ban của chính mình quản lý, không xem phòng khác!
    let targetDeptId = departmentId;
    if (isManagerRole) {
      targetDeptId = user?.departmentId || undefined;
    } else if (!targetDeptId) {
      if (user?.departmentId) {
        targetDeptId = user.departmentId;
      } else if (allDepartments.length > 0) {
        targetDeptId = allDepartments[0].id;
      }
    }

    const currentDept = allDepartments.find((d) => d.id === targetDeptId) || user?.department;
    const departmentName = currentDept?.name || 'Toàn công ty';

    const accessibleDepartments = isManagerRole
      ? (currentDept ? [{ id: currentDept.id, name: currentDept.name, code: currentDept.code }] : [])
      : allDepartments.map((d) => ({
          id: d.id,
          name: d.name,
          code: d.code,
        }));

    let teamMembers: User[] = [];
    if (targetDeptId) {
      teamMembers = await this.userRepository.find({
        where: {
          departmentId: targetDeptId,
          role: UserRole.EMPLOYEE,
          isActive: true,
          id: Not(userId),
        },
        order: { fullName: 'ASC' },
      });
    }

    // 1. Tự động đảm bảo mọi nhân viên đều có đủ 10 task onboarding chuẩn hóa
    for (const member of teamMembers) {
      const taskCount = await this.taskRepository.count({ where: { userId: member.id } });
      if (taskCount === 0) {
        await this.seedOnboardingTasks(member.id);
      }
    }

    // 2. Lấy toàn bộ tasks của tất cả nhân viên trong ban
    const memberIds = teamMembers.map((m) => m.id);
    let memberTasks: OnboardingTask[] = [];
    if (memberIds.length > 0) {
      memberTasks = await this.taskRepository.find({
        where: { userId: In(memberIds) },
        order: { dueDay: 'ASC', id: 'ASC' },
      });
    }

    // Nhóm tasks theo userId
    const taskMap = new Map<number, OnboardingTask[]>();
    for (const t of memberTasks) {
      const list = taskMap.get(t.userId) || [];
      list.push(t);
      taskMap.set(t.userId, list);
    }

    const employees = teamMembers.map((emp) => {
      const tasks = taskMap.get(emp.id) || [];
      const total = tasks.length;
      const completed = tasks.filter((t) => t.isCompleted).length;
      const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;

      return {
        userId: emp.id,
        fullName: emp.fullName,
        email: emp.email,
        jobTitle: emp.jobTitle || 'Nhân viên mới',
        phone: emp.phone || null,
        totalTasks: total,
        completedTasks: completed,
        progressPercent,
        tasks: tasks.map((t) => ({
          id: t.id,
          title: t.title,
          description: t.description,
          category: t.category,
          dueDay: t.dueDay,
          isCompleted: t.isCompleted,
          completedAt: t.completedAt,
        })),
      };
    });

    const totalEmployees = employees.length;
    const completedAllCount = employees.filter((e) => e.progressPercent === 100).length;
    const averageProgress = totalEmployees > 0
      ? Math.round(employees.reduce((acc, cur) => acc + cur.progressPercent, 0) / totalEmployees)
      : 0;

    return {
      departmentId: targetDeptId,
      departmentName,
      departments: accessibleDepartments,
      canSwitchDepartment: !isManagerRole,
      summary: {
        totalEmployees,
        completedAllCount,
        inProgressCount: totalEmployees - completedAllCount,
        averageProgress,
      },
      employees,
    };
  }

  // ────────────────────────────────────────────────────────────────────
  // THÀNH VIÊN 3: TRỢ LÝ SỔ TAY AI COPILOT (Bước 4 — Đa lượt & Lưu lịch sử)
  // ────────────────────────────────────────────────────────────────────

  /**
   * Lấy lịch sử hội thoại AI Copilot đã lưu theo `userId` (mặc định 50 tin gần nhất).
   */
  async getCopilotHistory(userId: number, limit: number = 50) {
    if (!this.copilotMessageRepository) {
      return { userId, messages: [] };
    }

    const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const latestDesc = await this.copilotMessageRepository.find({
      where: { userId },
      order: { createdAt: 'DESC', id: 'DESC' },
      take: safeLimit,
    });

    const [user, sourceDocuments] = await Promise.all([
      this.userRepository.findOne({ where: { id: userId }, select: { id: true, role: true } }),
      this.docRepository.find({ select: { id: true, title: true, visibility: true } }),
    ]);
    const messages = redactDocumentHistory([...latestDesc].reverse(), sourceDocuments, user?.role).map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      sourceDocuments: Array.isArray(m.sourceDocuments) ? m.sourceDocuments : [],
      createdAt: m.createdAt,
    }));

    return { userId, messages };
  }

  /**
   * Xóa toàn bộ lịch sử hội thoại AI Copilot của `userId` ("Cuộc trò chuyện mới").
   */
  async clearCopilotHistory(userId: number) {
    if (!this.copilotMessageRepository) {
      return { cleared: true, deletedCount: 0, message: 'Đã bắt đầu cuộc trò chuyện mới.' };
    }

    const result = await this.copilotMessageRepository.delete({ userId });
    const deletedCount = result?.affected ?? 0;

    this.logger.log(`🧹 Cleared Copilot history: userId=${userId}, deleted=${deletedCount}`);

    return {
      cleared: true,
      deletedCount,
      message: 'Đã bắt đầu cuộc trò chuyện mới.',
    };
  }

  private async saveCopilotExchange(
    userId: number,
    userMessage: string,
    assistantReply: string,
    sourceDocuments: string[],
  ): Promise<void> {
    if (!this.copilotMessageRepository) return;

    const userRow = this.copilotMessageRepository.create({
      userId,
      role: CopilotMessageRole.USER,
      content: userMessage,
      sourceDocuments: null,
    });
    const assistantRow = this.copilotMessageRepository.create({
      userId,
      role: CopilotMessageRole.ASSISTANT,
      content: assistantReply,
      sourceDocuments: sourceDocuments.length > 0 ? sourceDocuments : null,
    });

    await this.copilotMessageRepository.save([userRow, assistantRow]);
  }

  /**
   * Trợ lý Sổ tay AI Copilot — RAG-based chatbot hỗ trợ hội thoại đa lượt.
   * Luồng xử lý:
   *   1. Tải 6 tin nhắn gần nhất của userId từ `copilot_messages` làm ngữ cảnh đa lượt.
   *   2. Tra cứu hybrid RAG (vector + BM25) kết hợp ngữ cảnh câu hỏi trước cho câu hỏi nối tiếp.
   *   3. Gọi GeminiService.generateText() kèm `{ timeoutMs: 20000 }` tránh treo request.
   *   4. Lưu tin nhắn user & phản hồi assistant vào `copilot_messages`.
   */
  async chatWithCopilot(userId: number, message: string) {
    const COPILOT_CONTEXT_LIMIT = 6;
    const COPILOT_TIMEOUT_MS = 20000;

    // 1. Lấy thông tin user & 6 tin nhắn gần nhất làm ngữ cảnh hội thoại đa lượt
    const [user, recentHistoryDesc] = await Promise.all([
      this.userRepository.findOne({
        where: { id: userId },
        relations: ['department'],
      }),
      this.copilotMessageRepository
        ? this.copilotMessageRepository.find({
            where: { userId },
            order: { createdAt: 'DESC', id: 'DESC' },
            take: COPILOT_CONTEXT_LIMIT,
          })
        : Promise.resolve([] as CopilotMessage[]),
    ]);

    const sourceAccess = await this.docRepository.find({ select: { id: true, title: true, visibility: true } });
    const recentHistory = redactDocumentHistory([...recentHistoryDesc].reverse(), sourceAccess, user?.role);

    // 1B. Agentic Tool Calling: thực thi hành động thật khi nhân viên yêu cầu bằng ngôn ngữ tự nhiên
    const pendingTasks =
      this.taskRepository && typeof this.taskRepository.find === 'function'
        ? await this.taskRepository.find({
            where: { userId, isCompleted: false },
            order: { dueDay: 'ASC', id: 'ASC' },
          })
        : [];

    const detectedIntent = detectCopilotToolIntent(message, pendingTasks);
    if (detectedIntent) {
      if (detectedIntent.type === 'COMPLETE_TASK') {
        const nowCompleted = new Date();
        for (const task of detectedIntent.matchedTasks) {
          task.isCompleted = true;
          task.completedAt = nowCompleted;
        }
        await this.taskRepository.save(detectedIntent.matchedTasks);
        const progress = await this.computeTaskProgress(userId);
        const taskTitles = detectedIntent.matchedTasks.map((t) => t.title);
        const toolAction: CopilotToolActionResult = {
          type: 'COMPLETE_TASK',
          status: 'EXECUTED',
          summary: `Đã tự động đánh dấu hoàn thành ${taskTitles.length} nhiệm vụ (${progress.completedTasks}/${progress.totalTasks} — ${progress.progressPercent}%)`,
          taskIds: detectedIntent.matchedTasks.map((t) => t.id),
          taskTitles,
          ...progress,
        };

        const reply = [
          `Chào bạn ${user?.fullName || 'Nhân sự'}, tôi đã tự động cập nhật lộ trình thử việc giúp bạn!`,
          '',
          '**Nhiệm vụ vừa hoàn thành:**',
          ...taskTitles.map((title) => `- ✅ ${title}`),
          '',
          `📊 **Tiến độ thử việc hiện tại:** ${progress.completedTasks}/${progress.totalTasks} nhiệm vụ (**${progress.progressPercent}%**).`,
          'Chúc bạn tiếp tục làm việc hiệu quả!',
        ].join('\n');

        await this.saveCopilotExchange(userId, message, reply, []);
        this.logger.log(
          `⚡ Agentic Copilot executed COMPLETE_TASK: userId=${userId}, tasks=[${toolAction.taskIds?.join(',')}]`,
        );

        return {
          userId,
          reply,
          sourceDocuments: [],
          toolActionExecuted: toolAction,
        };
      }

      if (detectedIntent.type === 'CHECKIN_MOOD') {
        const moodLabels: Record<MoodType, string> = {
          [MoodType.GREAT]: 'Tuyệt vời (GREAT)',
          [MoodType.NORMAL]: 'Bình thường (NORMAL)',
          [MoodType.STRESSED]: 'Căng thẳng (STRESSED)',
        };

        try {
          const savedMood = await this.recordMood(
            userId,
            detectedIntent.mood,
            detectedIntent.feedbackText,
          );
          const toolAction: CopilotToolActionResult = {
            type: 'CHECKIN_MOOD',
            status: 'EXECUTED',
            summary: `Đã tự động check-in cảm xúc hôm nay: ${moodLabels[detectedIntent.mood]}`,
            mood: detectedIntent.mood,
            isBurnoutRisk: savedMood.isBurnoutRisk,
          };

          const reply = [
            `Chào bạn ${user?.fullName || 'Nhân sự'}, tôi đã ghi nhận check-in cảm xúc hôm nay cho bạn!`,
            '',
            `- **Trạng thái:** ${moodLabels[detectedIntent.mood]}`,
            savedMood.isBurnoutRisk
              ? '- ⚠️ **Lưu ý sức khỏe tinh thần:** Hệ thống phát hiện bạn đã căng thẳng từ 3 ngày liên tiếp và đã gửi thông báo hỗ trợ tới Quản lý/HR để sắp xếp trao đổi 1-on-1.'
              : '- Cảm ơn bạn đã chia sẻ nhịp năng lượng hôm nay. Chúc bạn một ngày làm việc thật hiệu quả!',
          ].join('\n');

          await this.saveCopilotExchange(userId, message, reply, []);
          this.logger.log(
            `⚡ Agentic Copilot executed CHECKIN_MOOD: userId=${userId}, mood=${detectedIntent.mood}, burnout=${savedMood.isBurnoutRisk}`,
          );

          return {
            userId,
            reply,
            sourceDocuments: [],
            toolActionExecuted: toolAction,
          };
        } catch (err: any) {
          if (err instanceof ConflictException) {
            const toolAction: CopilotToolActionResult = {
              type: 'CHECKIN_MOOD',
              status: 'ALREADY_DONE',
              summary: 'Bạn đã check-in cảm xúc trong ngày hôm nay rồi.',
              mood: detectedIntent.mood,
            };
            const reply = `Chào bạn ${user?.fullName || 'Nhân sự'}, hệ thống ghi nhận hôm nay bạn đã hoàn tất check-in cảm xúc rồi (mỗi ngày 1 lần theo giờ Việt Nam). Hẹn gặp lại bạn vào ngày mai nhé!`;
            await this.saveCopilotExchange(userId, message, reply, []);
            return {
              userId,
              reply,
              sourceDocuments: [],
              toolActionExecuted: toolAction,
            };
          }
          throw err;
        }
      }
    }

    // Kết hợp câu hỏi gần nhất nếu câu hiện tại là câu hỏi nối tiếp ngắn để RAG không mất chủ đề
    const lastUserMessage = [...recentHistory]
      .reverse()
      .find((m) => m.role === CopilotMessageRole.USER)?.content;
    const retrievalQuery =
      lastUserMessage && message.trim().length < 60
        ? `${lastUserMessage} ${message}`
        : message;

    // Lấy documents có sẵn (sổ tay, tài liệu nội bộ) kèm các Chunks nội dung để làm RAG context
    const documents = await this.docRepository.find({
      where: { status: 'READY' as any, visibility: In(readableDocumentVisibilities(user?.role)) },
      relations: ['chunks'],
      take: 20,
      order: { createdAt: 'DESC' },
    }).then(rows => rows.filter(document => canReadDocument(document, user?.role)));

    const docTitles = documents.map((d) => d.title);

    // Thu thập toàn bộ chunks và liên kết thông tin document
    const allChunks: any[] = [];
    for (const doc of documents) {
      if (doc.chunks && doc.chunks.length > 0) {
        for (const chunk of doc.chunks) {
          chunk.document = doc;
          allChunks.push(chunk);
        }
      }
    }

    let sourceDocuments: string[] = [];
    let docContext = '';

    if (allChunks.length > 0) {
      let queryEmbedding: number[] = [];
      try {
        queryEmbedding = await this.vectorService.generateEmbedding(retrievalQuery);
      } catch (err: any) {
        this.logger.warn(`Lỗi tạo embedding câu hỏi Copilot: ${err.message}`);
      }

      // Tìm top 4 chunks sát nhất bằng hybrid search (vector cosine + BM25 keyword matching)
      const relevantResults = this.vectorService.findSimilar(
        queryEmbedding,
        allChunks,
        4,
        0.05,
        retrievalQuery,
      );

      if (relevantResults.length > 0) {
        const foundDocTitles = new Set<string>();
        relevantResults.forEach((r) => {
          if (r.chunk?.document?.title) {
            foundDocTitles.add(r.chunk.document.title);
          }
        });
        sourceDocuments = Array.from(foundDocTitles);

        docContext = relevantResults
          .map(
            (r, idx) =>
              `=== [TRÍCH ĐOẠN ${idx + 1} - NGUỒN: ${r.chunk?.document?.title || 'Tài liệu nội bộ'} (Độ khớp: ${Math.round(r.similarity * 100)}%)] ===\n${r.chunk.content}`,
          )
          .join('\n\n------------------------------------\n\n');
      }
    }

    // Fallback nếu không có chunk nào khớp tiêu chí tìm kiếm
    if (!docContext && documents.length > 0) {
      sourceDocuments = docTitles.slice(0, 3);
      docContext = documents
        .slice(0, 3)
        .map((d) => {
          const chunksText = (d.chunks || [])
            .slice(0, 2)
            .map((c) => c.content)
            .join('\n\n');
          return `=== [TÀI LIỆU NỘI BỘ: ${d.title}] ===\n${chunksText}`;
        })
        .join('\n\n------------------------------------\n\n');
    }

    const resolvedSources = sourceDocuments.length > 0 ? sourceDocuments : docTitles.slice(0, 3);

    // Kiểm tra Gemini có sẵn sàng không
    if (!this.geminiService.isAvailable()) {
      this.logger.warn('Gemini AI chưa cấu hình — trả fallback cho chatWithCopilot.');
      const fallbackReply = this.getFallbackReply(message);
      await this.saveCopilotExchange(userId, message, fallbackReply, resolvedSources);
      return {
        userId,
        reply: fallbackReply,
        sourceDocuments: resolvedSources,
        toolActionExecuted: null,
      };
    }

    // Xây dựng khối ngữ cảnh lịch sử hội thoại gần đây (4-6 tin nhắn)
    const historyBlock =
      recentHistory.length > 0
        ? recentHistory
            .map((m) => {
              const speaker = m.role === CopilotMessageRole.USER ? 'Nhân viên' : 'AI Copilot';
              return `- ${speaker}: ${String(m.content || '').slice(0, 600)}`;
            })
            .join('\n')
        : '(Chưa có lịch sử hội thoại trước đó — đây là câu hỏi đầu tiên.)';

    // Xây dựng prompt RAG với system instruction chuyên sâu & hỗ trợ hội thoại đa lượt
    const systemInstruction = `Bạn là Trợ lý Sổ tay Nhân viên AI (HR Copilot) chính thức của công ty Enterprise HR Tech Corporation.
Nhiệm vụ: Trả lời chính xác, tận tình, đầy đủ và thân thiện các câu hỏi của nhân viên về quy trình nội bộ, chính sách thử việc, ngày phép, giờ giấc làm việc, chế độ đãi ngộ, bảo hiểm, thiết bị, và văn hóa công ty.
Nguyên tắc trả lời:
1. Sử dụng trực tiếp thông tin từ các tài liệu nội bộ và quy chế công ty được cung cấp dưới đây để trả lời câu hỏi một cách chi tiết, cụ thể (nêu rõ số ngày phép, con số %, khung giờ, quyền lợi, thiết bị, quy trình đánh giá, v.v.).
2. Luôn đọc kỹ LỊCH SỬ HỘI THOẠI GẦN ĐÂY để hiểu đúng ngữ cảnh khi nhân viên hỏi nối tiếp (ví dụ: "còn thử việc thì sao?", "nộp ở đâu?", "tỷ lệ bao nhiêu?").
3. Tuyệt đối KHÔNG đùn đẩy hoặc trả lời qua loa bảo nhân viên "liên hệ phòng HR" khi thông tin đã có trong quy chế. Hãy giải thích cặn kẽ và giải đáp thoả đáng trước; chỉ gợi ý liên hệ HR khi nhân viên cần làm thủ tục giấy tờ nộp đơn hoặc trường hợp đặc biệt ngoài quy chế.
4. Luôn xưng hô thân thiện, lịch sự bằng tiếng Việt ("Chào bạn [Tên]", "Chúc bạn làm việc hiệu quả").
5. Định dạng câu trả lời rõ ràng bằng gạch đầu dòng Markdown dễ đọc.`;

    const prompt = `THÔNG TIN NHÂN SỰ ĐANG HỎI:
- Họ và tên: ${user?.fullName || 'Nhân viên'}
- Vị trí công tác: ${user?.jobTitle || 'Nhân sự mới'}
- Phòng ban: ${user?.department?.name || 'N/A'}

LỊCH SỬ HỘI THOẠI GẦN ĐÂY (${recentHistory.length} tin nhắn):
${historyBlock}

CƠ SỞ TRI THỨC VÀ QUY CHẾ CÔNG TY ĐÃ ĐƯỢC PHÊ DUYỆT (KNOWLEDGE BASE):
${docContext}

CÂU HỎI MỚI NHẤT CỦA NHÂN VIÊN:
"${message}"

Hãy dựa vào lịch sử hội thoại và quy chế nội bộ trên để giải thích và trả lời cặn kẽ, cụ thể cho bạn ${user?.fullName || 'Nhân sự'}.`;

    try {
      let reply = await this.geminiService.generateText(prompt, systemInstruction, {
        timeoutMs: COPILOT_TIMEOUT_MS,
      });

      if (!reply || reply.trim().length === 0 || reply.includes('sự cố kết nối')) {
        reply = `Chào bạn ${user?.fullName || 'Nhân sự'},\n\nDựa trên các quy chế và tài liệu nội bộ đã được phê duyệt (${sourceDocuments.join(', ')}):\n\n${docContext}`;
      }

      await this.saveCopilotExchange(userId, message, reply, resolvedSources);

      this.logger.log(`🤖 AI Copilot: userId=${userId}, history=${recentHistory.length}, question="${message.substring(0, 50)}...", gemini=OK, sources=${sourceDocuments.join(', ')}`);

      return {
        userId,
        reply,
        sourceDocuments: resolvedSources,
        toolActionExecuted: null,
      };
    } catch (error: any) {
      this.logger.error(`AI Copilot error: ${error.message}`);
      const errorFallbackReply = docContext
        ? `Chào bạn ${user?.fullName || 'Nhân sự'},\n\nDựa trên các quy chế nội bộ (${sourceDocuments.join(', ')}):\n\n${docContext}`
        : 'Xin lỗi, trợ lý AI đang gặp sự cố. Vui lòng thử lại sau hoặc liên hệ phòng HR.';

      await this.saveCopilotExchange(userId, message, errorFallbackReply, resolvedSources);

      return {
        userId,
        reply: errorFallbackReply,
        sourceDocuments: resolvedSources,
        toolActionExecuted: null,
      };
    }
  }

  /**
   * Fallback reply khi Gemini AI không khả dụng.
   * Trả lời dựa trên keyword matching đơn giản.
   */
  private getFallbackReply(message: string): string {
    const lowerMsg = message.toLowerCase();

    if (lowerMsg.includes('nghỉ phép') || lowerMsg.includes('ngày phép')) {
      return '📅 Theo chính sách công ty, nhân viên chính thức được hưởng 12 ngày phép năm. Nhân viên thử việc được hưởng 1 ngày/tháng. Vui lòng liên hệ HR để biết thêm chi tiết.';
    }
    if (lowerMsg.includes('lương') || lowerMsg.includes('thanh toán')) {
      return '💰 Lương được thanh toán vào ngày 5 hàng tháng qua tài khoản ngân hàng đã đăng ký. Nếu có thắc mắc về bảng lương, vui lòng liên hệ phòng HR.';
    }
    if (lowerMsg.includes('bảo hiểm')) {
      return '🏥 Công ty đóng đầy đủ BHXH, BHYT, BHTN cho nhân viên theo quy định pháp luật. Ngoài ra có gói bảo hiểm sức khỏe bổ sung. Liên hệ HR để biết thêm.';
    }
    if (lowerMsg.includes('onboarding') || lowerMsg.includes('thử việc')) {
      return '🚀 Giai đoạn thử việc kéo dài 60 ngày. Hãy hoàn thành checklist onboarding trong tab "Lộ trình 30 ngày" để được đánh giá tốt nhất!';
    }
    if (lowerMsg.includes('wifi') || lowerMsg.includes('wi-fi') || lowerMsg.includes('mạng') || lowerMsg.includes('password') || lowerMsg.includes('mật khẩu')) {
      return '📶 Thông tin WiFi văn phòng: Tên mạng "Company-Wifi", mật khẩu liên hệ IT Support. Nếu cần hỗ trợ kỹ thuật, gửi ticket qua hệ thống IT Helpdesk.';
    }

    return '🤖 Cảm ơn bạn đã hỏi! Hiện tại trợ lý AI đang ở chế độ offline. Vui lòng liên hệ phòng HR (hr@company.com) hoặc hỏi lại khi Gemini AI được kích hoạt.';
  }

  // ────────────────────────────────────────────────────────────────────
  // KHỞI TẠO CHECKLIST ONBOARDING THỐNG NHẤT (CHUNG + ĐẶC THÙ PHÒNG BAN)
  // ────────────────────────────────────────────────────────────────────

  /**
   * Khởi tạo bộ nhiệm vụ onboarding thống nhất cho userId chỉ định
   * (chung toàn công ty + đặc thù phòng ban của nhân viên).
   * Dùng chung nguồn `OnboardingTemplateService` với luồng ATS `hireCandidate`.
   * Chỉ khởi tạo khi user chưa có nhiệm vụ nào.
   */
  async seedOnboardingTasks(userId: number) {
    const existingCount = await this.taskRepository.count({ where: { userId } });
    if (existingCount > 0) {
      return {
        message: `User #${userId} đã có ${existingCount} nhiệm vụ onboarding, không cần seed lại.`,
        seeded: false,
      };
    }

    const user = await this.userRepository.findOne({ where: { id: userId } });
    const departmentId = user?.departmentId ?? null;

    const draftTasks = this.templateService
      ? await this.templateService.getChecklistItemsForUser(userId, departmentId)
      : resolveOnboardingTasksForUser({ userId, departmentId, templates: [] });

    const tasks = draftTasks.map((t) => this.taskRepository.create(t));
    await this.taskRepository.save(tasks);

    this.logger.log(
      `🌱 Seeded ${tasks.length} unified onboarding tasks for userId=${userId} (departmentId=${departmentId ?? 'ALL'})`,
    );

    return {
      message: `Đã tạo ${tasks.length} nhiệm vụ onboarding chuẩn cho user #${userId}.`,
      seeded: true,
      count: tasks.length,
    };
  }
}
