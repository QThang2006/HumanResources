import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Repository } from 'typeorm';
import { OnboardingTemplate } from '../../entities/onboarding-template.entity';
import { TaskCategory } from '../../entities/onboarding-task.entity';
import { Department } from '../../entities/department.entity';
import { User, UserRole } from '../../entities/user.entity';
import {
  CreateOnboardingTemplateDto,
  UpdateOnboardingTemplateDto,
} from './dto/onboarding-task.dto';

export interface OnboardingChecklistSeedItem {
  title: string;
  description: string;
  category: TaskCategory;
  dueDay: number;
  sortOrder: number;
}

export interface OnboardingTaskDraft {
  userId: number;
  title: string;
  description: string;
  category: TaskCategory;
  dueDay: number;
}

/**
 * Bộ Checklist Onboarding chuẩn mặc định toàn công ty (`departmentId = null`).
 * Dùng thống nhất cho cả luồng tuyển dụng ATS (`hireCandidate`) lẫn luồng
 * quản lý nhân sự (`Users` / `OnboardingService`), loại bỏ chênh lệch 5 vs 10 task.
 */
export const DEFAULT_COMPANY_ONBOARDING_TEMPLATES: readonly OnboardingChecklistSeedItem[] = [
  {
    title: 'Nộp hồ sơ nhân sự & Ký hợp đồng lao động',
    description:
      'Nộp bản sao CCCD, bằng cấp chuyên môn, ảnh thẻ và hoàn tất ký hợp đồng thử việc + NDA tại phòng HR.',
    category: TaskCategory.PAPERWORK,
    dueDay: 1,
    sortOrder: 1,
  },
  {
    title: 'Nhận máy tính làm việc & Thiết lập tài khoản nội bộ',
    description:
      'Gặp bộ phận IT Helpdesk nhận laptop, thiết bị làm việc, thẻ ra vào và kích hoạt email/VPN công ty.',
    category: TaskCategory.EQUIPMENT,
    dueDay: 2,
    sortOrder: 2,
  },
  {
    title: 'Gặp gỡ Quản lý trực tiếp (1-on-1) & Phân công Buddy',
    description:
      'Buổi họp định hướng mục tiêu thử việc, kỳ vọng công việc và nhận phân công người kèm cặp (Buddy).',
    category: TaskCategory.MEETING,
    dueDay: 3,
    sortOrder: 3,
  },
  {
    title: 'Hoàn thành khóa học Văn hóa Công ty & An toàn Thông tin',
    description:
      'Đọc kỹ Sổ tay nhân viên 2026 và hoàn thành bài kiểm tra bắt buộc về văn hóa, quy chế bảo mật thông tin.',
    category: TaskCategory.TRAINING,
    dueDay: 7,
    sortOrder: 4,
  },
  {
    title: 'Buổi đánh giá tổng kết thử việc 30 ngày cùng Manager',
    description:
      'Họp 1-on-1 cùng Trưởng phòng và HR để tổng kết kết quả hòa nhập và kế hoạch mục tiêu quý tiếp theo.',
    category: TaskCategory.MEETING,
    dueDay: 30,
    sortOrder: 5,
  },
];

/**
 * Gợi ý bộ task đặc thù theo phòng ban (VD: IT cài Docker/Git, Sales học CRM)
 * khi HR/Manager muốn khởi tạo nhanh mẫu phòng ban.
 */
export function getDepartmentPresetSuggestions(
  departmentName?: string | null,
  departmentCode?: string | null,
): OnboardingChecklistSeedItem[] {
  const key = `${departmentCode || ''} ${departmentName || ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');

  if (/\b(it|tech|eng|ai)\b|ky thuat|cong nghe|phan mem/.test(key)) {
    return [
      {
        title: 'Cài đặt môi trường phát triển (Git, Docker, IDE & VPN)',
        description:
          'Thiết lập SSH key, clone source code dự án, chạy thành công Docker local và đọc tài liệu kiến trúc hệ thống.',
        category: TaskCategory.EQUIPMENT,
        dueDay: 3,
        sortOrder: 10,
      },
      {
        title: 'Hoàn thành bài tập / mini-project làm quen codebase',
        description:
          'Thực hiện 1 pull request đầu tiên theo chuẩn CI/CD & code review của đội ngũ kỹ thuật.',
        category: TaskCategory.TRAINING,
        dueDay: 14,
        sortOrder: 11,
      },
    ];
  }

  if (/\b(sales|biz|crm|cskh)\b|kinh doanh|ban hang|khach hang/.test(key)) {
    return [
      {
        title: 'Làm quen hệ thống CRM & Quy trình quản lý pipeline',
        description:
          'Được cấp tài khoản CRM, thực hành tạo lead, cập nhật cơ hội và nắm quy chuẩn báo cáo doanh số.',
        category: TaskCategory.TRAINING,
        dueDay: 3,
        sortOrder: 10,
      },
      {
        title: 'Thực hành kịch bản tư vấn & Demo sản phẩm mẫu',
        description:
          'Tham gia nghe gọi thực tế cùng Buddy và thực hành buổi role-play tư vấn giải pháp cho khách hàng.',
        category: TaskCategory.MEETING,
        dueDay: 10,
        sortOrder: 11,
      },
    ];
  }

  if (/\b(hr|people)\b|nhan su|hanh chinh/.test(key)) {
    return [
      {
        title: 'Nắm vững quy trình tuyển dụng ATS & Sổ tay chính sách',
        description:
          'Thực hành sử dụng phân hệ ATS, quản lý lịch phỏng vấn và nắm các biểu mẫu nhân sự chuẩn.',
        category: TaskCategory.TRAINING,
        dueDay: 5,
        sortOrder: 10,
      },
    ];
  }

  return [];
}

/**
 * Pure resolver: kết hợp bộ mẫu chung toàn công ty (`departmentId = null`)
 * với các mẫu đặc thù của phòng ban (`departmentId = userDepartmentId`).
 * Nếu DB chưa có mẫu chung toàn công ty nào, tự dùng `DEFAULT_COMPANY_ONBOARDING_TEMPLATES`.
 */
export function resolveOnboardingTasksForUser(params: {
  userId: number;
  departmentId?: number | null;
  templates?: Array<{
    departmentId: number | null;
    title: string;
    description?: string | null;
    category: TaskCategory;
    dueDay: number;
    sortOrder?: number;
    isActive?: boolean;
  }>;
}): OnboardingTaskDraft[] {
  const { userId, departmentId = null, templates = [] } = params;
  const activeTemplates = templates.filter((t) => t.isActive !== false);

  const companyTemplates = activeTemplates.filter((t) => t.departmentId === null || t.departmentId === undefined);
  const departmentTemplates =
    departmentId !== null && departmentId !== undefined
      ? activeTemplates.filter((t) => Number(t.departmentId) === Number(departmentId))
      : [];

  const baselineCompany =
    companyTemplates.length > 0
      ? companyTemplates
      : DEFAULT_COMPANY_ONBOARDING_TEMPLATES.map((t) => ({
          ...t,
          departmentId: null,
          isActive: true,
        }));

  const combined = [...baselineCompany, ...departmentTemplates].sort((a, b) => {
    if (a.dueDay !== b.dueDay) return a.dueDay - b.dueDay;
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });

  const seenTitles = new Set<string>();
  const drafts: OnboardingTaskDraft[] = [];

  for (const item of combined) {
    const cleanTitle = String(item.title || '').trim();
    if (!cleanTitle) continue;
    const dedupKey = cleanTitle.toLowerCase();
    if (seenTitles.has(dedupKey)) continue;
    seenTitles.add(dedupKey);

    drafts.push({
      userId,
      title: cleanTitle,
      description: String(item.description || '').trim(),
      category: item.category || TaskCategory.EQUIPMENT,
      dueDay: Math.max(1, Math.min(90, Number(item.dueDay) || 7)),
    });
  }

  return drafts;
}

/**
 * Helper dùng chung trong TypeORM transaction (`ApplicationsService.hireCandidate`)
 * để đọc `OnboardingTemplate` nếu repository khả dụng và fallback an toàn về bộ chuẩn.
 */
export async function resolveChecklistWithEntityManager(
  manager: Pick<EntityManager, 'getRepository'>,
  userId: number,
  departmentId?: number | null,
): Promise<OnboardingTaskDraft[]> {
  let templateRepo: Repository<OnboardingTemplate> | null = null;
  try {
    templateRepo = manager.getRepository(OnboardingTemplate);
  } catch {
    templateRepo = null;
  }

  if (!templateRepo || typeof templateRepo.find !== 'function') {
    return resolveOnboardingTasksForUser({ userId, departmentId, templates: [] });
  }

  const whereClauses: Array<Record<string, unknown>> = [
    { departmentId: IsNull(), isActive: true },
  ];
  if (departmentId !== null && departmentId !== undefined) {
    whereClauses.push({ departmentId, isActive: true });
  }

  const templates = await templateRepo.find({
    where: whereClauses as any,
    order: { dueDay: 'ASC', sortOrder: 'ASC', id: 'ASC' },
  });

  return resolveOnboardingTasksForUser({ userId, departmentId, templates });
}

@Injectable()
export class OnboardingTemplateService {
  constructor(
    @InjectRepository(OnboardingTemplate)
    private readonly templateRepository: Repository<OnboardingTemplate>,
    @InjectRepository(Department)
    private readonly departmentRepository: Repository<Department>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  /**
   * Đảm bảo bộ mẫu chung toàn công ty (`departmentId = null`) đã được khởi tạo trong DB
   * khi bảng `onboarding_templates` chưa có mẫu chung nào.
   */
  async ensureDefaultCompanyTemplates(): Promise<void> {
    const companyCount = await this.templateRepository.count({
      where: { departmentId: IsNull() },
    });
    if (companyCount > 0) return;

    const entities = DEFAULT_COMPANY_ONBOARDING_TEMPLATES.map((item) =>
      this.templateRepository.create({
        departmentId: null,
        title: item.title,
        description: item.description,
        category: item.category,
        dueDay: item.dueDay,
        sortOrder: item.sortOrder,
        isActive: true,
      }),
    );
    await this.templateRepository.save(entities);
  }

  /**
   * Lấy bộ task chuẩn hợp nhất (chung toàn công ty + đặc thù phòng ban) cho 1 nhân viên.
   */
  async getChecklistItemsForUser(
    userId: number,
    departmentId?: number | null,
  ): Promise<OnboardingTaskDraft[]> {
    const whereClauses: Array<Record<string, unknown>> = [
      { departmentId: IsNull(), isActive: true },
    ];
    if (departmentId !== null && departmentId !== undefined) {
      whereClauses.push({ departmentId, isActive: true });
    }

    const templates = await this.templateRepository.find({
      where: whereClauses as any,
      order: { dueDay: 'ASC', sortOrder: 'ASC', id: 'ASC' },
    });

    return resolveOnboardingTasksForUser({ userId, departmentId, templates });
  }

  /**
   * Liệt kê các mẫu checklist (chung toàn công ty + đặc thù phòng ban đang xem).
   */
  async listTemplates(
    actorId: number,
    actorRole: UserRole,
    departmentId?: number,
  ) {
    await this.ensureDefaultCompanyTemplates();

    let targetDeptId: number | null = departmentId ?? null;
    if (actorRole === UserRole.MANAGER) {
      const actor = await this.userRepository.findOne({ where: { id: actorId } });
      targetDeptId = actor?.departmentId ?? null;
    }

    const whereClauses: Array<Record<string, unknown>> = [
      { departmentId: IsNull(), isActive: true },
    ];
    if (targetDeptId !== null) {
      whereClauses.push({ departmentId: targetDeptId, isActive: true });
    }

    const templates = await this.templateRepository.find({
      where: whereClauses as any,
      order: { dueDay: 'ASC', sortOrder: 'ASC', id: 'ASC' },
    });

    const dept =
      targetDeptId !== null
        ? await this.departmentRepository.findOne({ where: { id: targetDeptId } })
        : null;

    return {
      departmentId: targetDeptId,
      departmentName: dept?.name || null,
      companyTemplates: templates.filter((t) => t.departmentId === null),
      departmentTemplates: templates.filter((t) => t.departmentId !== null),
      presetSuggestions: dept
        ? getDepartmentPresetSuggestions(dept.name, dept.code)
        : [],
    };
  }

  private async assertCanManageTemplateScope(
    actorId: number,
    actorRole: UserRole,
    departmentId: number | null,
  ): Promise<void> {
    if (actorRole === UserRole.HR || actorRole === UserRole.SUPERADMIN) {
      return;
    }
    if (actorRole !== UserRole.MANAGER) {
      throw new ForbiddenException('Bạn không có quyền quản lý mẫu checklist onboarding.');
    }
    if (departmentId === null) {
      throw new ForbiddenException(
        'Quản lý phòng ban chỉ được tùy biến mẫu của phòng ban mình, không thể sửa mẫu chung toàn công ty.',
      );
    }

    const [actor, dept] = await Promise.all([
      this.userRepository.findOne({ where: { id: actorId } }),
      this.departmentRepository.findOne({ where: { id: departmentId } }),
    ]);

    const isOwnDept =
      (actor?.departmentId !== null &&
        actor?.departmentId !== undefined &&
        actor.departmentId === departmentId) ||
      dept?.managerId === actorId;

    if (!isOwnDept) {
      throw new ForbiddenException(
        'Bạn chỉ có quyền quản lý mẫu checklist cho phòng ban của mình.',
      );
    }
  }

  async createTemplate(
    dto: CreateOnboardingTemplateDto,
    actorId: number,
    actorRole: UserRole,
  ) {
    let targetDeptId: number | null =
      dto.departmentId !== undefined ? dto.departmentId : null;

    if (actorRole === UserRole.MANAGER && targetDeptId === null) {
      const actor = await this.userRepository.findOne({ where: { id: actorId } });
      if (!actor?.departmentId) {
        throw new BadRequestException('Tài khoản Manager chưa được gắn phòng ban.');
      }
      targetDeptId = actor.departmentId;
    }

    await this.assertCanManageTemplateScope(actorId, actorRole, targetDeptId);

    if (targetDeptId !== null) {
      const dept = await this.departmentRepository.findOne({ where: { id: targetDeptId } });
      if (!dept) {
        throw new NotFoundException(`Không tìm thấy phòng ban #${targetDeptId}.`);
      }
    }

    const template = this.templateRepository.create({
      departmentId: targetDeptId,
      title: dto.title.trim(),
      description: dto.description?.trim() || null,
      category: dto.category,
      dueDay: dto.dueDay,
      sortOrder: targetDeptId === null ? 5 : 10,
      isActive: true,
    });

    const saved = await this.templateRepository.save(template);
    return {
      template: saved,
      message: `Đã thêm mẫu checklist "${saved.title}".`,
    };
  }

  async updateTemplate(
    id: number,
    dto: UpdateOnboardingTemplateDto,
    actorId: number,
    actorRole: UserRole,
  ) {
    const template = await this.templateRepository.findOne({ where: { id } });
    if (!template) {
      throw new NotFoundException(`Không tìm thấy mẫu checklist #${id}.`);
    }

    await this.assertCanManageTemplateScope(actorId, actorRole, template.departmentId);

    if (dto.title !== undefined) template.title = dto.title.trim();
    if (dto.description !== undefined) template.description = dto.description.trim() || null;
    if (dto.category !== undefined) template.category = dto.category;
    if (dto.dueDay !== undefined) template.dueDay = dto.dueDay;
    if (dto.isActive !== undefined) template.isActive = dto.isActive;

    const saved = await this.templateRepository.save(template);
    return {
      template: saved,
      message: `Đã cập nhật mẫu checklist "${saved.title}".`,
    };
  }

  async deleteTemplate(id: number, actorId: number, actorRole: UserRole) {
    const template = await this.templateRepository.findOne({ where: { id } });
    if (!template) {
      throw new NotFoundException(`Không tìm thấy mẫu checklist #${id}.`);
    }

    await this.assertCanManageTemplateScope(actorId, actorRole, template.departmentId);

    await this.templateRepository.delete({ id });
    return {
      deletedTemplateId: id,
      message: `Đã xóa mẫu checklist "${template.title}".`,
    };
  }
}
