import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  IsBoolean,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TaskCategory } from '../../../entities/onboarding-task.entity';

export class CreateOnboardingTaskDto {
  @Type(() => Number)
  @IsInt({ message: 'userId phải là số nguyên dương.' })
  @Min(1, { message: 'userId phải lớn hơn 0.' })
  userId: number;

  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề nhiệm vụ không được để trống.' })
  @MinLength(2, { message: 'Tiêu đề nhiệm vụ cần tối thiểu 2 ký tự.' })
  @MaxLength(255, { message: 'Tiêu đề nhiệm vụ tối đa 255 ký tự.' })
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000, { message: 'Mô tả nhiệm vụ tối đa 2000 ký tự.' })
  description?: string;

  @IsEnum(TaskCategory, {
    message: 'Danh mục phải là PAPERWORK, EQUIPMENT, TRAINING hoặc MEETING.',
  })
  category: TaskCategory;

  @Type(() => Number)
  @IsInt({ message: 'Hạn hoàn thành (dueDay) phải là số nguyên.' })
  @Min(1, { message: 'Hạn hoàn thành tối thiểu là Ngày 1.' })
  @Max(90, { message: 'Hạn hoàn thành tối đa là Ngày 90.' })
  dueDay: number;
}

export class UpdateOnboardingTaskDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề nhiệm vụ không được để trống.' })
  @MinLength(2, { message: 'Tiêu đề nhiệm vụ cần tối thiểu 2 ký tự.' })
  @MaxLength(255, { message: 'Tiêu đề nhiệm vụ tối đa 255 ký tự.' })
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000, { message: 'Mô tả nhiệm vụ tối đa 2000 ký tự.' })
  description?: string;

  @IsOptional()
  @IsEnum(TaskCategory, {
    message: 'Danh mục phải là PAPERWORK, EQUIPMENT, TRAINING hoặc MEETING.',
  })
  category?: TaskCategory;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Hạn hoàn thành (dueDay) phải là số nguyên.' })
  @Min(1, { message: 'Hạn hoàn thành tối thiểu là Ngày 1.' })
  @Max(90, { message: 'Hạn hoàn thành tối đa là Ngày 90.' })
  dueDay?: number;
}

export class CreateOnboardingTemplateDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'departmentId phải là số nguyên dương hoặc để trống (toàn công ty).' })
  @Min(1)
  departmentId?: number | null;

  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề mẫu nhiệm vụ không được để trống.' })
  @MinLength(2, { message: 'Tiêu đề mẫu nhiệm vụ cần tối thiểu 2 ký tự.' })
  @MaxLength(255, { message: 'Tiêu đề mẫu nhiệm vụ tối đa 255 ký tự.' })
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000, { message: 'Mô tả mẫu nhiệm vụ tối đa 2000 ký tự.' })
  description?: string;

  @IsEnum(TaskCategory, {
    message: 'Danh mục phải là PAPERWORK, EQUIPMENT, TRAINING hoặc MEETING.',
  })
  category: TaskCategory;

  @Type(() => Number)
  @IsInt({ message: 'Hạn hoàn thành (dueDay) phải là số nguyên.' })
  @Min(1, { message: 'Hạn hoàn thành tối thiểu là Ngày 1.' })
  @Max(90, { message: 'Hạn hoàn thành tối đa là Ngày 90.' })
  dueDay: number;
}

export class UpdateOnboardingTemplateDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Tiêu đề mẫu nhiệm vụ không được để trống.' })
  @MinLength(2)
  @MaxLength(255)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsEnum(TaskCategory)
  category?: TaskCategory;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(90)
  dueDay?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
