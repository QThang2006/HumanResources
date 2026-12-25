import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  User,
  Department,
  Job,
  Application,
  OnboardingTask,
  EmployeeTraining,
  EmployeeMood,
  OffboardingCase,
} from '../../entities';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Department,
      Job,
      Application,
      OnboardingTask,
      EmployeeTraining,
      EmployeeMood,
      OffboardingCase,
    ]),
  ],
  controllers: [DashboardController],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class DashboardModule {}
