import { Module } from '@nestjs/common';
import { DocumentsModule } from './modules/documents/documents.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { SystemConfigModule } from './modules/system-config/system-config.module';
import { TrainingModule } from './modules/training/training.module';
import {
  Department,
  User,
  Job,
  Application,
  Interview,
  OnboardingTask,
  OnboardingTemplate,
  CopilotMessage,
  Document,
  DocumentChunk,
  TrainingCourse,
  EmployeeTraining,
  PerformanceReview,
  PerformanceReviewReminder,
  OffboardingCase,
  EmployeeMood,
  AuditLog,
  Offer,
  PasswordResetToken,
  Notification,
  LoginSecurityState,
} from './entities';
import { AiModule } from './modules/core/ai/ai.module';
import { AutomationModule } from './modules/core/automation/automation.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { ApplicationsModule } from './modules/applications/applications.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { InterviewDelivery } from './modules/applications/interview-delivery.entity';
import { OffboardingModule } from './modules/offboarding/offboarding.module';
import { HealthModule } from './modules/health/health.module';
import { AuditLogModule } from './modules/audit-log/audit-log.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PerformanceReviewSchedule } from './modules/training/performance-review-schedule.entity';

@Module({
  imports: [
    // 1. Quản lý biến môi trường
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),

    // 2. Event Emitter xử lý bất đồng bộ
    EventEmitterModule.forRoot(),

    // 3. Kết nối MySQL với 12 Entity chuẩn (bao gồm DocumentChunk cho Vector DB & RAG)
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'mysql',
        host: configService.get<string>('DB_HOST', 'localhost'),
        port: configService.get<number>('DB_PORT', 3306),
        username: configService.get<string>('DB_USERNAME', 'root'),
        password: configService.get<string>('DB_PASSWORD', 'rootpassword'),
        database: configService.get<string>('DB_DATABASE', 'hr_enterprise_db'),
        entities: [
          Department,
          User,
          Job,
          Application,
          Interview,
          InterviewDelivery,
          OnboardingTask,
          OnboardingTemplate,
          CopilotMessage,
          Document,
          DocumentChunk,
          TrainingCourse,
          EmployeeTraining,
          PerformanceReview,
          PerformanceReviewReminder,
          PerformanceReviewSchedule,
          OffboardingCase,
          EmployeeMood,
          AuditLog,
          Offer,
          PasswordResetToken,
          Notification,
          LoginSecurityState,
        ],
        synchronize: true, // Tự động đồng bộ cấu trúc các bảng khi khởi động (Môi trường Dev)
        logging: ['error', 'warn'],
        charset: 'utf8mb4_unicode_ci',
        // Đồng bộ múi giờ UTC ('Z') giữa TypeORM/mysql2 và MySQL CURRENT_TIMESTAMP,
        // tránh lệch 7 tiếng (00:00–06:59 VN) khi container backend chạy TZ=Asia/Ho_Chi_Minh.
        timezone: configService.get<string>('DB_TIMEZONE', 'Z'),
        dateStrings: ['DATE'],
      }),
    }),

    // 4. Core Shared Modules (AI & Automation)
    AiModule,
    AutomationModule,

    // 5. Các Feature Modules phục vụ Nghiệp vụ
    AuthModule,
    UsersModule,
    JobsModule,
    ApplicationsModule,
    OnboardingModule,
    SystemConfigModule,
    DocumentsModule,
    TrainingModule,
    OffboardingModule,
    HealthModule,
    AuditLogModule,
    DashboardModule,
    NotificationsModule,
  ],
})
export class AppModule {}
