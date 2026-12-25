import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersService } from './users.service';
import { UsersController } from './users.controller';
import { User } from '../../entities/user.entity';
import { Department } from '../../entities/department.entity';
import { PasswordResetToken } from '../../entities/password-reset-token.entity';

@Module({
  imports: [TypeOrmModule.forFeature([User, Department, PasswordResetToken])],
  controllers: [UsersController],
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
