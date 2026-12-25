import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Notification, NotificationType } from '../../entities/notification.entity';
import { Interview, InterviewResult } from '../../entities/interview.entity';
import { EmployeeTraining, TrainingStatus } from '../../entities/employee-training.entity';
import { EmployeeMood } from '../../entities/employee-mood.entity';
import { PerformanceReview } from '../../entities/performance-review.entity';
import { UserRole } from '../../entities/user.entity';

interface NotificationCandidate {
  type: NotificationType;
  title: string;
  message: string;
  link: string;
  referenceKey: string;
}

@Injectable()
export class NotificationsService {
  constructor(
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(Interview)
    private readonly interviewRepository: Repository<Interview>,
    @InjectRepository(EmployeeTraining)
    private readonly trainingRepository: Repository<EmployeeTraining>,
    @InjectRepository(EmployeeMood)
    private readonly moodRepository: Repository<EmployeeMood>,
    @InjectRepository(PerformanceReview)
    private readonly reviewRepository: Repository<PerformanceReview>,
  ) {}

  private async syncLiveNotifications(userId: number, role: UserRole) {
    const now = new Date();
    const sevenDaysLater = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const candidates: NotificationCandidate[] = [];

    // 1. Lịch phỏng vấn sắp tới (7 ngày tới)
    if ([UserRole.SUPERADMIN, UserRole.HR, UserRole.MANAGER].includes(role)) {
      const interviews = await this.interviewRepository.find({
        where:
          role === UserRole.MANAGER
            ? { interviewerId: userId, result: InterviewResult.PENDING }
            : { result: InterviewResult.PENDING },
        relations: ['application'],
        order: { scheduledAt: 'ASC' },
        take: 10,
      });

      for (const iv of interviews) {
        const scheduled = new Date(iv.scheduledAt);
        if (scheduled.getTime() >= now.getTime() - 60 * 60 * 1000 && scheduled <= sevenDaysLater) {
          const candidateName = iv.application?.candidateName || `Hồ sơ #${iv.applicationId}`;
          const dateLabel = scheduled.toLocaleString('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          });
          candidates.push({
            type: 'INTERVIEW',
            title: `Lịch phỏng vấn sắp tới: ${candidateName}`,
            message: `Vòng ${iv.round} lúc ${dateLabel}. Vui lòng chuẩn bị câu hỏi đánh giá.`,
            link: '/admin/recruitment',
            referenceKey: `interview:${iv.id}`,
          });
        }
      }
    }

    // 2. Khóa học sắp quá hạn hoặc đã quá hạn của người dùng
    const myTrainings = await this.trainingRepository.find({
      where: { userId },
      relations: ['course'],
      take: 15,
    });
    for (const tr of myTrainings) {
      if (tr.status === TrainingStatus.COMPLETED || !tr.dueAt) continue;
      const due = new Date(tr.dueAt);
      if (due <= sevenDaysLater) {
        const isOverdue = due.getTime() < now.getTime();
        const title = tr.course?.title || tr.courseSnapshot?.title || 'Khóa học đào tạo';
        const dueLabel = due.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
        candidates.push({
          type: 'TRAINING',
          title: isOverdue ? `Khóa học đã quá hạn: ${title}` : `Khóa học sắp đến hạn: ${title}`,
          message: `Tiến độ hiện tại ${tr.progressPercent ?? 0}% • Hạn nộp: ${dueLabel}.`,
          link: '/employee/workspace',
          referenceKey: `training:${tr.id}:${isOverdue ? 'overdue' : 'soon'}`,
        });
      }
    }

    // 3. Cảnh báo Burnout chưa xử lý (cho Manager / HR / SuperAdmin)
    if ([UserRole.SUPERADMIN, UserRole.HR, UserRole.MANAGER].includes(role)) {
      const burnouts = await this.moodRepository.find({
        where: { isBurnoutRisk: true, isResolved: false },
        relations: ['user'],
        order: { createdAt: 'DESC' },
        take: 10,
      });
      for (const mood of burnouts) {
        const staffName = mood.user?.fullName || `Nhân viên #${mood.userId}`;
        candidates.push({
          type: 'BURNOUT',
          title: `Cảnh báo Burnout cần hỗ trợ: ${staffName}`,
          message: mood.feedbackText
            ? `Ghi chú: "${mood.feedbackText.slice(0, 140)}"`
            : 'Nhân viên có dấu hiệu căng thẳng kéo dài, cần quản lý trao đổi hỗ trợ.',
          link: '/employee/workspace',
          referenceKey: `burnout:${mood.id}`,
        });
      }
    }

    // 4. Điểm KPI đánh giá mới (trong 30 ngày gần nhất)
    const myReviews = await this.reviewRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 5,
    });
    for (const rev of myReviews) {
      if (rev.createdAt && new Date(rev.createdAt) >= thirtyDaysAgo) {
        candidates.push({
          type: 'KPI',
          title: `Có kết quả đánh giá KPI kỳ ${rev.reviewPeriod}`,
          message: `Điểm KPI: ${rev.kpiScore} (${rev.ratingRank}). Bấm để xem nhận xét của quản lý.`,
          link: '/employee/workspace',
          referenceKey: `kpi:${rev.id}`,
        });
      }
    }

    if (candidates.length === 0) return;

    const existing = await this.notificationRepository.find({ where: { userId } });
    const existingKeys = new Set(existing.map((n) => n.referenceKey).filter(Boolean));

    const toInsert = candidates
      .filter((c) => !existingKeys.has(c.referenceKey))
      .map((c) =>
        this.notificationRepository.create({
          userId,
          type: c.type,
          title: c.title.slice(0, 180),
          message: c.message.slice(0, 500),
          link: c.link,
          referenceKey: c.referenceKey,
          isRead: false,
          readAt: null,
        }),
      );

    if (toInsert.length > 0) {
      try {
        await this.notificationRepository.save(toInsert);
      } catch {
        // Bỏ qua lỗi trùng unique key nếu có 2 request đồng thời
      }
    }
  }

  async getMyNotifications(userId: number, role: UserRole) {
    await this.syncLiveNotifications(userId, role);

    const items = await this.notificationRepository.find({
      where: { userId },
      order: { isRead: 'ASC', createdAt: 'DESC', id: 'DESC' },
      take: 30,
    });
    const unreadCount = items.filter((item) => !item.isRead).length;

    return {
      unreadCount,
      items,
    };
  }

  async markAsRead(userId: number, notificationId: number) {
    const item = await this.notificationRepository.findOne({
      where: { id: notificationId, userId },
    });
    if (!item) {
      throw new NotFoundException('Không tìm thấy thông báo.');
    }
    if (!item.isRead) {
      item.isRead = true;
      item.readAt = new Date();
      await this.notificationRepository.save(item);
    }
    return { success: true, item };
  }

  async markAllAsRead(userId: number) {
    const now = new Date();
    const result = await this.notificationRepository.update(
      { userId, isRead: false },
      { isRead: true, readAt: now },
    );
    return {
      success: true,
      updatedCount: Number(result?.affected ?? 0),
    };
  }
}
