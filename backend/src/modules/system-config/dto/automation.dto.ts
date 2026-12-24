import {
  Allow,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateAuditLogDto {
  @IsString({ message: 'action phải là chuỗi ký tự.' })
  @IsNotEmpty({ message: 'action không được để trống.' })
  @MaxLength(100, { message: 'action tối đa 100 ký tự.' })
  action: string;

  @IsOptional()
  @IsString({ message: 'actorIp phải là chuỗi ký tự.' })
  @MaxLength(100, { message: 'actorIp tối đa 100 ký tự.' })
  actorIp?: string;

  @IsOptional()
  @IsString({ message: 'targetEmail phải là chuỗi ký tự.' })
  @MaxLength(255, { message: 'targetEmail tối đa 255 ký tự.' })
  targetEmail?: string;

  @IsOptional()
  @Allow()
  details?: string | Record<string, unknown>;
}

export class CleanupAuditLogsDto {
  @IsOptional()
  @IsInt({ message: 'retentionDays phải là số nguyên.' })
  @Min(1, { message: 'retentionDays tối thiểu là 1 ngày.' })
  @Max(3650, { message: 'retentionDays tối đa là 3650 ngày.' })
  retentionDays?: number;
}
