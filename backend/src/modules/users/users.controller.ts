import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';

import { UsersService } from './users.service';
import { UserRole } from '../../entities/user.entity';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AdminResetPasswordDto } from '../auth/dto/password.dto';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  // =========================================================
  // DANH SÁCH NGƯỜI DÙNG
  // SUPERADMIN, HR và MANAGER được xem
  // =========================================================
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN, UserRole.HR, UserRole.MANAGER)
  @Get()
  async findAll() {
    return this.usersService.findAll();
  }

  // =========================================================
  // DANH SÁCH PHÒNG BAN
  // Dùng cho dropdown chỉnh sửa phòng ban ở Admin
  // =========================================================
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Get('departments')
  async getDepartments() {
    return this.usersService.getDepartments();
  }
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Post('departments')
  async createDepartment(
      @Body()
      body: {
        name: string;
        code: string;
        description?: string;
      },
  ) {
    return this.usersService.createDepartment(body);
  }
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Post()
  async createUser(
      @Body()
      body: {
        fullName: string;
        email: string;
        password: string;
        phone?: string;
        jobTitle?: string;
        departmentId?: number;
        managerId?: number | null;
        role: UserRole;
      },
  ) {
    return this.usersService.createUser(body);
  }
  // =========================================================
  // CẬP NHẬT USER
  // Phòng ban / Chức danh / Vai trò / Trạng thái
  // =========================================================
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Patch(':id')
  async updateUser(
      @Param('id', ParseIntPipe) id: number,
      @Body()
      body: {
        departmentId?: number;
        managerId?: number | null;
        jobTitle?: string;
        role?: UserRole;
        isActive?: boolean;
      },
      @CurrentUser('id') currentUserId: number,
  ) {
    return this.usersService.updateUser(id, body, currentUserId);
  }

  // =========================================================
  // ĐỔI VAI TRÒ
  // Giữ lại API cũ để không ảnh hưởng frontend hiện tại
  // =========================================================
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Patch(':id/role')
  async updateRole(
      @Param('id', ParseIntPipe) id: number,
      @Body('role') role: UserRole,
      @CurrentUser('id') currentUserId: number,
  ) {
    return this.usersService.updateRole(id, role, currentUserId);
  }

  // =========================================================
  // XÓA VĨNH VIỄN USER
  // Không cho tự xóa tài khoản đang đăng nhập
  // =========================================================
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Delete(':id')
  async deleteUser(
      @Param('id', ParseIntPipe) id: number,
      @CurrentUser('id') currentUserId: number,
  ) {
    return this.usersService.deleteUser(id, currentUserId);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Post(':id/reset-password')
  async adminResetPassword(
      @Param('id', ParseIntPipe) id: number,
      @Body() body: AdminResetPasswordDto,
  ) {
    return this.usersService.adminResetPassword(id, body);
  }

  // =========================================================
  // SEED TÀI KHOẢN DEMO
  // Giữ nguyên chức năng cũ
  // =========================================================
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Post('seed')
  async seedDemoUsers() {
    return this.usersService.seedInitialData();
  }
}
