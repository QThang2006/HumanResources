import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OnboardingService } from './onboarding.service';
import { OnboardingTemplateService } from './onboarding-template.service';
import { OnboardingController } from './onboarding.controller';
import { OnboardingAutomationController } from './onboarding-automation.controller';
import { OnboardingAutomationV5Controller } from './onboarding-automation-v5.controller';
import { AutomationSecretGuard } from '../../common/guards/automation-secret.guard';
import { OnboardingTask } from '../../entities/onboarding-task.entity';
import { OnboardingTemplate } from '../../entities/onboarding-template.entity';
import { CopilotMessage } from '../../entities/copilot-message.entity';
import { EmployeeMood } from '../../entities/employee-mood.entity';
import { Document } from '../../entities/document.entity';
import { EmployeeTraining } from '../../entities/employee-training.entity';
import { TrainingCourse } from '../../entities/training-course.entity';
import { User } from '../../entities/user.entity';
import { Department } from '../../entities/department.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      OnboardingTask,
      OnboardingTemplate,
      CopilotMessage,
      EmployeeMood,
      Document,
      EmployeeTraining,
      TrainingCourse,
      User,
      Department,
    ]),
  ],
  controllers: [
    OnboardingController,
    OnboardingAutomationController,
    OnboardingAutomationV5Controller,
  ],
  providers: [OnboardingService, OnboardingTemplateService, AutomationSecretGuard],
  exports: [OnboardingService, OnboardingTemplateService],
})
export class OnboardingModule {}