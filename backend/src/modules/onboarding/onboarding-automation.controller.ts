import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, In, Repository } from 'typeorm';
import { AutomationSecretGuard } from '../../common/guards/automation-secret.guard';
import { OnboardingService } from './onboarding.service';
import { User, UserRole } from '../../entities/user.entity';
import { EmployeeMood, MoodType } from '../../entities/employee-mood.entity';
import { OnboardingTask } from '../../entities/onboarding-task.entity';
import { getVietnamDayBounds, getVietnamCalendarDayDiff } from './vietnam-time';

/**
 * Closed-Loop Automation API cho n8n (TV3 Onboarding & Mood).
 *
 * Bảo mật bằng `AutomationSecretGuard` (`x-automation-secret`), tuân thủ kiến trúc
 * n8n -> Backend REST API -> MySQL (KHÔNG ghi/đọc DB trực tiếp từ n8n) để bảo toàn
 * 100% validation, múi giờ `Asia/Ho_Chi_Minh`, Burnout Detection và RBAC.
 */
@Controller('onboarding/automation')
@UseGuards(AutomationSecretGuard)
export class OnboardingAutomationController {
  constructor(
    private readonly onboardingService: OnboardingService,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(EmployeeMood)
    private readonly moodRepository: Repository<EmployeeMood>,
    @InjectRepository(OnboardingTask)
    private readonly taskRepository: Repository<OnboardingTask>,
  ) {}

  /**
   * 1. Closed-Loop Telegram Daily Mood Check-in:
   *    Nhân viên bấm nút [Tuyệt vời / Bình thường / Căng thẳng] trên Telegram
   *    -> n8n gọi endpoint này -> Backend ghi nhận theo đúng luật 1 lần/ngày (VN) + Burnout Detection.
   */
  @Post('mood-checkin')
  async recordMoodFromAutomation(
    @Body()
    body: {
      userId?: number;
      email?: string;
      mood: MoodType;
      feedbackText?: string;
      source?: string;
    },
  ) {
    if (!body?.mood || !Object.values(MoodType).includes(body.mood)) {
      throw new BadRequestException('Mood phải là GREAT, NORMAL hoặc STRESSED.');
    }

    let user: User | null = null;
    if (body.userId && Number(body.userId) > 0) {
      user = await this.userRepository.findOne({ where: { id: Number(body.userId) } });
    } else if (body.email?.trim()) {
      user = await this.userRepository.findOne({
        where: { email: body.email.trim().toLowerCase() },
      });
    }

    if (!user) {
      throw new NotFoundException('Không tìm thấy nhân viên tương ứng cho lượt check-in.');
    }

    const sourceTag = body.source ? `[${body.source}] ` : '[Telegram Bot] ';
    const feedback = body.feedbackText?.trim()
      ? `${sourceTag}${body.feedbackText.trim()}`
      : `${sourceTag}Check-in nhanh 1 chạm`;

    try {
      const saved = await this.onboardingService.recordMood(user.id, body.mood, feedback);
      return {
        success: true,
        alreadyCheckedIn: false,
        userId: user.id,
        employeeName: user.fullName,
        mood: saved.mood,
        isBurnoutRisk: saved.isBurnoutRisk,
        message: `Đã ghi nhận cảm xúc ${saved.mood} cho ${user.fullName}.`,
      };
    } catch (err: any) {
      if (err instanceof ConflictException) {
        return {
          success: true,
          alreadyCheckedIn: true,
          userId: user.id,
          employeeName: user.fullName,
          mood: body.mood,
          isBurnoutRisk: false,
          message: `${user.fullName} đã check-in cảm xúc trong ngày hôm nay rồi.`,
        };
      }
      throw err;
    }
  }

  /**
   * 2. Closed-Loop Telegram Burnout Resolution:
   *    Quản lý/HR bấm nút [Xác nhận đã hẹn 1-on-1] ngay trên tin nhắn cảnh báo Telegram
   *    -> n8n gọi endpoint này -> Dashboard Web tắt cảnh báo đỏ tức thì.
   */
  @Patch('burnout/:id/resolve')
  async resolveBurnoutFromAutomation(
    @Param('id', ParseIntPipe) moodId: number,
    @Body()
    body: {
      managerId?: number;
      managerEmail?: string;
      note?: string;
    },
  ) {
    let actor: User | null = null;
    if (body?.managerId && Number(body.managerId) > 0) {
      actor = await this.userRepository.findOne({ where: { id: Number(body.managerId) } });
    } else if (body?.managerEmail?.trim()) {
      actor = await this.userRepository.findOne({
        where: { email: body.managerEmail.trim().toLowerCase() },
      });
    }

    if (!actor) {
      // Fallback sang HR/SUPERADMIN hệ thống nếu callback không kèm managerId
      actor = await this.userRepository.findOne({
        where: { role: In([UserRole.HR, UserRole.SUPERADMIN]), isActive: true },
        order: { id: 'ASC' },
      });
    }

    if (!actor) {
      throw new NotFoundException('Không tìm thấy tài khoản Quản lý/HR để xác nhận can thiệp.');
    }

    const note =
      body?.note?.trim() ||
      'Đã xác nhận hẹn lịch 1-on-1 hỗ trợ nhân viên qua Telegram Closed-Loop Bot.';

    return this.onboardingService.resolveBurnout(moodId, actor.id, note, actor.role);
  }

  /**
   * 3. Danh sách nhân viên chưa check-in cảm xúc hôm nay theo giờ Việt Nam (`Asia/Ho_Chi_Minh`).
   *    Thay thế việc n8n WF-02 phải tự viết SQL query trực tiếp vào MySQL.
   */
  @Get('pending-mood-users')
  async getPendingMoodUsers() {
    const { startOfDay, endOfDay, dateKey } = getVietnamDayBounds(new Date());

    const activeEmployees = await this.userRepository.find({
      where: { role: UserRole.EMPLOYEE, isActive: true },
      relations: ['department'],
      order: { id: 'ASC' },
    });

    if (activeEmployees.length === 0) {
      return { date: dateKey, totalPending: 0, users: [] };
    }

    const checkedInMoods = await this.moodRepository.find({
      where: {
        userId: In(activeEmployees.map((u) => u.id)),
        createdAt: Between(startOfDay, endOfDay),
      },
    });
    const checkedInSet = new Set(checkedInMoods.map((m) => m.userId));

    const pending = activeEmployees
      .filter((u) => !checkedInSet.has(u.id))
      .map((u) => ({
        userId: u.id,
        fullName: u.fullName,
        email: u.email,
        jobTitle: u.jobTitle || 'Nhân viên',
        departmentName: u.department?.name || 'Chưa phân phòng',
      }));

    return {
      date: dateKey,
      totalPending: pending.length,
      users: pending,
    };
  }

  /**
   * 4. Tổng hợp SLA Onboarding quá hạn cho n8n WF-03 (thay thế query SQL trực tiếp).
   */
  @Get('sla-overdue-summary')
  async getSlaOverdueSummary() {
    const now = new Date();
    const activeEmployees = await this.userRepository.find({
      where: { role: UserRole.EMPLOYEE, isActive: true },
      relations: ['department', 'manager'],
      order: { id: 'ASC' },
    });

    const results = [];
    for (const emp of activeEmployees) {
      const startRef = emp.joinedDate ? new Date(emp.joinedDate) : new Date(emp.createdAt);
      const daysInCompany = Math.max(0, getVietnamCalendarDayDiff(now, startRef));
      if (daysInCompany > 35) continue;

      const tasks = await this.taskRepository.find({
        where: { userId: emp.id },
        order: { dueDay: 'ASC', id: 'ASC' },
      });
      const totalTasks = tasks.length;
      const completedTasks = tasks.filter((t) => t.isCompleted).length;
      const progressPercent = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
      const overdueTasks = tasks
        .filter((t) => !t.isCompleted && daysInCompany > t.dueDay)
        .map((t) => ({
          id: t.id,
          title: t.title,
          category: t.category,
          dueDay: t.dueDay,
          lateDays: daysInCompany - t.dueDay,
        }));

      results.push({
        userId: emp.id,
        fullName: emp.fullName,
        email: emp.email,
        jobTitle: emp.jobTitle || 'Nhân viên mới',
        departmentName: emp.department?.name || 'Chưa phân phòng',
        mentorName: emp.manager?.fullName || null,
        mentorEmail: emp.manager?.email || null,
        daysInCompany,
        totalTasks,
        completedTasks,
        progressPercent,
        overdueCount: overdueTasks.length,
        overdueTasks,
      });
    }

    return {
      totalProbationEmployees: results.length,
      overdueEmployeesCount: results.filter((r) => r.overdueCount > 0).length,
      employees: results,
    };
  }
}
