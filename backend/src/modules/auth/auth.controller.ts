import {
  Controller,
  Post,
  Body,
  Get,
  UseGuards,
  BadRequestException,
  Headers,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AutomationSecretGuard } from '../../common/guards/automation-secret.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../../entities/user.entity';
import { LoginDto } from './dto/login.dto';
import {
  buildDeviceCookieHeader,
  extractClientIp,
  generateDeviceId,
  parseDeviceIdFromCookie,
} from './login-security';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  ResetPasswordDto,
} from './dto/password.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('user-agent') userAgent: string,
  ) {
    if (!body.email || !body.password) {
      throw new BadRequestException('Vui lòng nhập đầy đủ email và mật khẩu.');
    }

    const clientIp = extractClientIp(req);
    let deviceId = parseDeviceIdFromCookie(req?.headers?.cookie);
    if (!deviceId) {
      deviceId = generateDeviceId();
      const secureCookie = process.env.COOKIE_SECURE === 'true';
      res.setHeader('Set-Cookie', buildDeviceCookieHeader(deviceId, secureCookie));
    }

    return this.authService.login(body.email, body.password, clientIp, userAgent, deviceId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('profile')
  getProfile(@CurrentUser() user: any) {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      department: user.department?.name || 'Khối Chung',
      jobTitle: user.jobTitle,
    };
  }

  @Post('logout')
  logout() {
    return {
      success: true,
      message: 'Đăng xuất phiên làm việc thành công.',
    };
  }

  @UseGuards(JwtAuthGuard)
  @Post('change-password')
  changePassword(
    @CurrentUser('id') userId: number,
    @Body() body: ChangePasswordDto,
  ) {
    return this.authService.changePassword(
      userId,
      body.currentPassword,
      body.newPassword,
    );
  }

  @Post('forgot-password')
  forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('reset-password')
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body.token, body.newPassword);
  }

  // Endpoint tiếp nhận lệnh cấm IP từ n8n WF-01 Brute-force Defense (bắt buộc x-automation-secret)
  @UseGuards(AutomationSecretGuard)
  @Post('block-ip')
  blockIp(
    @Body()
    body: {
      ip: string;
      durationMinutes?: number;
      incidentId?: string;
      reason?: string;
      email?: string;
      failedAttempts?: number;
    },
  ) {
    if (!body.ip) {
      throw new BadRequestException('Vui lòng cung cấp địa chỉ IP cần khóa.');
    }
    return this.authService.blockIp(
      body.ip,
      body.durationMinutes,
      body.incidentId,
      body.reason,
      body.email,
      body.failedAttempts,
    );
  }

  // Endpoint mở khóa IP thủ công chỉ dành cho SUPERADMIN
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPERADMIN)
  @Post('unblock-ip')
  unblockIp(@Body() body: { ip: string }) {
    if (!body.ip) {
      throw new BadRequestException('Vui lòng cung cấp địa chỉ IP cần mở khóa.');
    }
    return this.authService.unblockIp(body.ip);
  }
}
