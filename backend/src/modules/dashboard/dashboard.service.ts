import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, UserRole } from '../../entities/user.entity';
import { Department } from '../../entities/department.entity';
import { Job, JobStatus } from '../../entities/job.entity';
import { Application, ApplicationStatus } from '../../entities/application.entity';
import { OnboardingTask } from '../../entities/onboarding-task.entity';
import { EmployeeTraining, TrainingStatus } from '../../entities/employee-training.entity';
import { EmployeeMood, MoodType } from '../../entities/employee-mood.entity';
import { OffboardingCase } from '../../entities/offboarding-case.entity';
import { buildCsvWithBom } from './csv-export';

const FUNNEL_LABELS: Record<ApplicationStatus, string> = {
  [ApplicationStatus.APPLIED]: 'Mới ứng tuyển',
  [ApplicationStatus.INTERVIEWING]: 'Đang phỏng vấn',
  [ApplicationStatus.OFFERED]: 'Đã gửi Offer',
  [ApplicationStatus.HIRED]: 'Đã nhận việc',
  [ApplicationStatus.REJECTED]: 'Từ chối',
};

const FUNNEL_ORDER: ApplicationStatus[] = [
  ApplicationStatus.APPLIED,
  ApplicationStatus.INTERVIEWING,
  ApplicationStatus.OFFERED,
  ApplicationStatus.HIRED,
  ApplicationStatus.REJECTED,
];

@Injectable()
export class DashboardService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Department)
    private readonly departmentRepository: Repository<Department>,
    @InjectRepository(Job)
    private readonly jobRepository: Repository<Job>,
    @InjectRepository(Application)
    private readonly applicationRepository: Repository<Application>,
    @InjectRepository(OnboardingTask)
    private readonly onboardingTaskRepository: Repository<OnboardingTask>,
    @InjectRepository(EmployeeTraining)
    private readonly trainingRepository: Repository<EmployeeTraining>,
    @InjectRepository(EmployeeMood)
    private readonly moodRepository: Repository<EmployeeMood>,
    @InjectRepository(OffboardingCase)
    private readonly offboardingRepository: Repository<OffboardingCase>,
  ) {}

  async getExecutiveOverview() {
    const [users, departments, jobs, applications, tasks, trainings, moods, offboardings] =
      await Promise.all([
        this.userRepository.find({ relations: ['department'] }),
        this.departmentRepository.find({ order: { name: 'ASC' } }),
        this.jobRepository.find(),
        this.applicationRepository.find(),
        this.onboardingTaskRepository.find(),
        this.trainingRepository.find(),
        this.moodRepository.find(),
        this.offboardingRepository.find(),
      ]);

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const totalActiveUsers = users.filter((u) => u.isActive !== false).length;
    const totalInactiveUsers = users.length - totalActiveUsers;

    // 1. Nhân sự theo phòng ban
    const deptMap = new Map<
      string,
      {
        departmentId: number | null;
        departmentName: string;
        total: number;
        active: number;
        managers: number;
        employees: number;
      }
    >();

    for (const dept of departments) {
      deptMap.set(String(dept.id), {
        departmentId: dept.id,
        departmentName: dept.name,
        total: 0,
        active: 0,
        managers: 0,
        employees: 0,
      });
    }

    for (const u of users) {
      const key = u.departmentId ? String(u.departmentId) : 'unassigned';
      if (!deptMap.has(key)) {
        deptMap.set(key, {
          departmentId: u.departmentId ?? null,
          departmentName: u.department?.name || 'Chưa phân phòng',
          total: 0,
          active: 0,
          managers: 0,
          employees: 0,
        });
      }
      const bucket = deptMap.get(key)!;
      bucket.total += 1;
      if (u.isActive !== false) bucket.active += 1;
      if (u.role === UserRole.MANAGER || u.role === UserRole.HR || u.role === UserRole.SUPERADMIN) {
        bucket.managers += 1;
      } else {
        bucket.employees += 1;
      }
    }

    const headcountByDepartment = Array.from(deptMap.values()).sort(
      (a, b) => b.active - a.active || a.departmentName.localeCompare(b.departmentName),
    );

    // 2. Phễu tuyển dụng (Toàn thời gian & Tháng hiện tại)
    const openJobs = jobs.filter((j) => j.status === JobStatus.OPEN).length;
    const recruitmentFunnel = FUNNEL_ORDER.map((status) => {
      const matched = applications.filter((a) => a.status === status);
      const monthly = matched.filter(
        (a) => a.createdAt && new Date(a.createdAt).getTime() >= monthStart.getTime(),
      );
      return {
        status,
        label: FUNNEL_LABELS[status],
        count: matched.length,
        monthlyCount: monthly.length,
      };
    });
    const monthlyApplications = applications.filter(
      (a) => a.createdAt && new Date(a.createdAt).getTime() >= monthStart.getTime(),
    ).length;
    const hiredCount = applications.filter((a) => a.status === ApplicationStatus.HIRED).length;

    // 3. Tỷ lệ hoàn thành Onboarding & Đào tạo (L&D)
    const completedOnboarding = tasks.filter((t) => t.isCompleted).length;
    const onboardingCompletionRate =
      tasks.length > 0 ? Math.round((completedOnboarding / tasks.length) * 100) : 0;

    const completedTrainings = trainings.filter(
      (t) => t.status === TrainingStatus.COMPLETED,
    ).length;
    const inProgressTrainings = trainings.filter(
      (t) => t.status === TrainingStatus.IN_PROGRESS,
    ).length;
    const assignedTrainings = trainings.filter(
      (t) => t.status === TrainingStatus.ASSIGNED,
    ).length;
    const overdueTrainings = trainings.filter(
      (t) =>
        t.status !== TrainingStatus.COMPLETED &&
        t.dueAt &&
        new Date(t.dueAt).getTime() < now.getTime(),
    ).length;
    const trainingCompletionRate =
      trainings.length > 0 ? Math.round((completedTrainings / trainings.length) * 100) : 0;

    // 4. Mood & Burnout (30 ngày gần nhất + tổng chưa xử lý)
    const recentMoods = moods.filter(
      (m) => m.createdAt && new Date(m.createdAt).getTime() >= thirtyDaysAgo.getTime(),
    );
    const burnoutMoods = moods.filter((m) => m.isBurnoutRisk);
    const unresolvedBurnoutCases = burnoutMoods.filter((m) => !m.isResolved).length;

    const activeOffboardingCases = offboardings.filter(
      (c: any) => !['COMPLETED', 'CANCELLED'].includes(String(c.status || '').toUpperCase()),
    ).length;

    return {
      generatedAt: now.toISOString(),
      summary: {
        totalUsers: users.length,
        totalActiveUsers,
        totalInactiveUsers,
        totalDepartments: departments.length,
        openJobs,
        totalJobs: jobs.length,
        totalApplications: applications.length,
        monthlyApplications,
        hiredCount,
        onboardingCompletionRate,
        trainingCompletionRate,
        totalBurnoutCases: burnoutMoods.length,
        unresolvedBurnoutCases,
        activeOffboardingCases,
      },
      headcountByDepartment,
      recruitmentFunnel,
      onboarding: {
        total: tasks.length,
        completed: completedOnboarding,
        pending: tasks.length - completedOnboarding,
        rate: onboardingCompletionRate,
      },
      training: {
        total: trainings.length,
        completed: completedTrainings,
        inProgress: inProgressTrainings,
        assigned: assignedTrainings,
        overdue: overdueTrainings,
        rate: trainingCompletionRate,
      },
      moodHealth: {
        last30DaysTotal: recentMoods.length,
        great: recentMoods.filter((m) => m.mood === MoodType.GREAT).length,
        normal: recentMoods.filter((m) => m.mood === MoodType.NORMAL).length,
        stressed: recentMoods.filter((m) => m.mood === MoodType.STRESSED).length,
        totalBurnoutCases: burnoutMoods.length,
        unresolvedBurnoutCases,
      },
    };
  }

  async exportReportCsv(type: string): Promise<{ filename: string; content: string }> {
    const cleanType = String(type || 'employees').trim().toLowerCase();
    const dateStamp = new Date().toISOString().slice(0, 10);

    if (cleanType === 'employees') {
      const users = await this.userRepository.find({
        relations: ['department'],
        order: { id: 'ASC' },
      });
      const headers = [
        'ID',
        'Họ và tên',
        'Email',
        'Vai trò',
        'Phòng ban',
        'Chức danh',
        'Số điện thoại',
        'Trạng thái',
        'Ngày gia nhập',
      ];
      const rows = users.map((u) => [
        u.id,
        u.fullName,
        u.email,
        u.role,
        u.department?.name || 'Chưa phân phòng',
        u.jobTitle || '',
        u.phone || '',
        u.isActive === false ? 'Vô hiệu hóa' : 'Đang hoạt động',
        u.joinedDate ? String(u.joinedDate).slice(0, 10) : '',
      ]);
      return {
        filename: `bao-cao-nhan-su-${dateStamp}.csv`,
        content: buildCsvWithBom(headers, rows),
      };
    }

    if (cleanType === 'recruitment') {
      const applications = await this.applicationRepository.find({
        relations: ['job'],
        order: { createdAt: 'DESC' },
      });
      const headers = [
        'Mã hồ sơ',
        'Ứng viên',
        'Email',
        'Số điện thoại',
        'Vị trí ứng tuyển',
        'Điểm AI phù hợp',
        'Đề xuất AI',
        'Trạng thái',
        'Ngày nộp',
      ];
      const rows = applications.map((a) => [
        a.id,
        a.candidateName,
        a.candidateEmail,
        a.candidatePhone || '',
        a.job?.title || `Job #${a.jobId}`,
        a.matchScore ?? '',
        a.aiRecommendation || '',
        FUNNEL_LABELS[a.status] || a.status,
        a.createdAt ? new Date(a.createdAt).toISOString().slice(0, 10) : '',
      ]);
      return {
        filename: `bao-cao-tuyen-dung-${dateStamp}.csv`,
        content: buildCsvWithBom(headers, rows),
      };
    }

    if (cleanType === 'training') {
      const trainings = await this.trainingRepository.find({
        relations: ['user', 'course'],
        order: { id: 'DESC' },
      });
      const headers = [
        'ID',
        'Nhân viên',
        'Email',
        'Khóa học',
        'Tiến độ (%)',
        'Trạng thái',
        'Hạn hoàn thành',
        'Ngày hoàn thành',
      ];
      const rows = trainings.map((t) => [
        t.id,
        t.user?.fullName || `User #${t.userId}`,
        t.user?.email || '',
        t.course?.title || t.courseSnapshot?.title || 'Khóa học lưu trữ',
        t.progressPercent ?? 0,
        t.status,
        t.dueAt ? new Date(t.dueAt).toISOString().slice(0, 10) : '',
        t.completedAt ? new Date(t.completedAt).toISOString().slice(0, 10) : '',
      ]);
      return {
        filename: `bao-cao-dao-tao-${dateStamp}.csv`,
        content: buildCsvWithBom(headers, rows),
      };
    }

    throw new BadRequestException(
      'Loại báo cáo không hợp lệ. Chỉ hỗ trợ: employees, recruitment, training.',
    );
  }
}
