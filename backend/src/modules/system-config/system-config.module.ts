import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SystemConfigController } from './system-config.controller';
import { SystemConfigService } from './system-config.service';
import { AutomationSecretGuard } from '../../common/guards/automation-secret.guard';
import { AuditLog } from '../../entities/audit-log.entity';

@Module({
  imports: [TypeOrmModule.forFeature([AuditLog])],
  controllers: [SystemConfigController],
  providers: [SystemConfigService, AutomationSecretGuard],
})
export class SystemConfigModule {}
