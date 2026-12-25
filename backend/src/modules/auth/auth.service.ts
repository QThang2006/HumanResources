import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../../entities/user.entity';
import { PasswordResetToken } from '../../entities/password-reset-token.entity';
import {
  buildPasswordResetUrl,
  generateRawResetToken,
  hashResetToken,
  PASSWORD_RESET_TTL_MS,
  sendPasswordResetEmail,
} from './password-mail';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    private jwtService: JwtService,
    @Optional()
    @InjectRepository(PasswordResetToken)
    private passwordResetTokenRepository?: Repository<PasswordResetToken>,
  ) { }

  async validateUser(email: string, pass: string): Promise<User | null> {
    const emailAliases: Record<string, string> = {
      'admin@company.com': 'superadmin@company.com',
      'manager@company.com': 'vutranpoh@gmail.com',
      'employee@company.com': 'dattrandn@gmail.com',
    };

    const lookupEmail = emailAliases[email] || (email === 'admin@company.com' ? 'superadmin@company.com' : email);

    let user = await this.userRepository.findOne({
      where: { email: lookupEmail },
      relations: ['department'],
    });

    // Fallback sang email ban đầu nếu alias không tồn tại trong CSDL
    if (!user && lookupEmail !== email) {
      user = await this.userRepository.findOne({
        where: { email },
        relations: ['department'],
      });
    }

    // Phải kiểm tra null TRƯỚC khi đọc isActive
    if (!user) {
      return null;
    }

    const isMatch = await bcrypt.compare(pass, user.passwordHash);

    if (!isMatch) {
      return null;
    }

    return user;
  }

  private normalizeIp(ip?: string): string {
    if (!ip) return '127.0.0.1';
    let clean = ip.trim();
    if (clean.startsWith('::ffff:')) {
      clean = clean.replace('::ffff:', '');
    }
    if (clean === '::1') {
      clean = '127.0.0.1';
    }
    return clean;
  }

  async login(
    email: string,
    pass: string,
    rawClientIp?: string,
    userAgent?: string,
  ) {
    const clientIp = this.normalizeIp(rawClientIp);

    // 1. Kiểm tra xem IP có đang bị phong tỏa tạm thời bởi n8n không
    if (this.isIpBlocked(clientIp)) {
      const banInfo = this.blockedIps.get(clientIp);
      throw new UnauthorizedException(
        `Địa chỉ IP [${clientIp}] đang bị phong tỏa tạm thời đến ${banInfo?.banUntil.toLocaleTimeString('vi-VN')} do phát hiện nghi vấn dò quét mật khẩu.`,
      );
    }

    const user = await this.validateUser(email, pass);

    // Sai email hoặc sai mật khẩu
    if (!user) {
      const targetIp = clientIp;
      const now = Date.now();
      const windowMs = 15 * 60 * 1000; // Khung trượt 15 phút

      const currentRecord = this.loginAttempts.get(targetIp) || { count: 0, firstAttempt: now };
      if (now - currentRecord.firstAttempt > windowMs) {
        currentRecord.count = 1;
        currentRecord.firstAttempt = now;
      } else {
        currentRecord.count++;
      }
      this.loginAttempts.set(targetIp, currentRecord);

      // Tra cứu role thật của email mục tiêu trong CSDL để gửi sang n8n
      const lookupEmail = email === 'admin@company.com' ? 'superadmin@company.com' : email;
      const existingUser = await this.userRepository.findOne({ where: { email: lookupEmail } });
      let targetRole = existingUser ? existingUser.role : 'EMPLOYEE';
      if (email.toLowerCase().includes('admin') || email.toLowerCase().includes('superadmin')) {
        targetRole = 'SUPERADMIN' as any;
      } else if (email.toLowerCase().includes('hr')) {
        targetRole = 'HR' as any;
      }

      // Bắn security alert sang n8n WF-01 bất đồng bộ kèm role và số lần thử sai lũy kế
      this.dispatchSecurityAlertToN8n({
        ip: targetIp,
        email,
        targetRole,
        userAgent: userAgent || 'Unknown-Browser',
        reason: 'LOGIN_FAILED_CREDENTIALS_MISMATCH',
        failedAttempts: currentRecord.count,
        firstAttempt: new Date(currentRecord.firstAttempt).toISOString(),
        timestamp: new Date().toISOString(),
      });

      throw new UnauthorizedException(
        'Email hoặc mật khẩu không chính xác.',
      );
    }

    // Đến đây chắc chắn user không còn null
    if (user.isActive === false) {
      throw new UnauthorizedException(
        'Tài khoản đã bị tạm khóa. Vui lòng liên hệ quản trị viên.',
      );
    }

    const payload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      fullName: user.fullName,
    };

    return {
      accessToken: this.jwtService.sign(payload),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        department: user.department?.name || 'Khối Chung',
        jobTitle: user.jobTitle,
      },
    };
  }

  // Bộ đếm số lần đăng nhập sai theo IP (Rate Limiter In-memory: IP -> { count, firstAttempt })
  private loginAttempts = new Map<string, { count: number; firstAttempt: number }>();

  // Danh sách IP bị phong tỏa tạm thời (In-memory IP Blacklist)
  private blockedIps = new Map<string, { banUntil: Date; reason: string; incidentId: string }>();

  async blockIp(
    ip: string,
    durationMinutes: number = 60,
    incidentId?: string,
    reason?: string,
    email?: string,
    failedAttempts?: number,
  ) {
    const cleanIp = this.normalizeIp(ip);
    const banUntil = new Date(Date.now() + durationMinutes * 60 * 1000);
    this.blockedIps.set(cleanIp, {
      banUntil,
      reason: reason || 'Brute-force limit exceeded',
      incidentId: incidentId || 'N/A',
    });
    return {
      success: true,
      message: `Đã tạm khóa địa chỉ IP [${cleanIp}] trong ${durationMinutes} phút.`,
      ip: cleanIp,
      email: email || 'quocthangngo2006@gmail.com',
      failedAttempts: failedAttempts || 5,
      banMinutes: durationMinutes,
      banUntil,
      incidentId: incidentId || `INC-BRUTE-${Date.now().toString(36).toUpperCase()}`,
    };
  }

  isIpBlocked(ip?: string): boolean {
    const cleanIp = this.normalizeIp(ip);
    const record = this.blockedIps.get(cleanIp);
    if (!record) return false;
    if (new Date() > record.banUntil) {
      this.blockedIps.delete(cleanIp);
      return false;
    }
    return true;
  }

  unblockIp(ip: string) {
    const cleanIp = this.normalizeIp(ip);
    this.blockedIps.delete(cleanIp);
    this.loginAttempts.delete(cleanIp);
    return {
      success: true,
      message: `Đã gỡ phong tỏa địa chỉ IP [${cleanIp}].`,
      ip: cleanIp,
    };
  }

  async changePassword(userId: number, currentPassword: string, newPassword: string) {
    if (!currentPassword || !newPassword) {
      throw new BadRequestException('Vui lòng nhập đầy đủ mật khẩu hiện tại và mật khẩu mới.');
    }
    if (newPassword.length < 8) {
      throw new BadRequestException('Mật khẩu mới phải có tối thiểu 8 ký tự.');
    }
    if (currentPassword === newPassword) {
      throw new BadRequestException('Mật khẩu mới không được trùng với mật khẩu hiện tại.');
    }

    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('Không tìm thấy tài khoản người dùng.');
    }

    const isCurrentMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isCurrentMatch) {
      throw new UnauthorizedException('Mật khẩu hiện tại không chính xác.');
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await this.userRepository.save(user);

    return {
      success: true,
      message: 'Đổi mật khẩu thành công. Vui lòng sử dụng mật khẩu mới cho lần đăng nhập tiếp theo.',
    };
  }

  async forgotPassword(email: string) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail) {
      throw new BadRequestException('Vui lòng nhập địa chỉ email.');
    }
    if (!this.passwordResetTokenRepository) {
      throw new ServiceUnavailableException('Dịch vụ khôi phục mật khẩu chưa sẵn sàng.');
    }

    const genericResponse = {
      success: true,
      message:
        'Nếu email tồn tại trong hệ thống, liên kết đặt lại mật khẩu (hiệu lực 15 phút) đã được gửi tới hộp thư của bạn.',
    };

    const user = await this.userRepository.findOne({ where: { email: normalizedEmail } });
    if (!user || user.isActive === false) {
      return genericResponse;
    }

    const now = new Date();
    // Vô hiệu hóa các token chưa sử dụng trước đó của cùng tài khoản
    if (typeof this.passwordResetTokenRepository.update === 'function') {
      await this.passwordResetTokenRepository.update(
        { userId: user.id, usedAt: IsNull() },
        { usedAt: now },
      );
    }

    const rawToken = generateRawResetToken();
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);

    const tokenEntity = this.passwordResetTokenRepository.create({
      userId: user.id,
      tokenHash,
      expiresAt,
      usedAt: null,
    });
    await this.passwordResetTokenRepository.save(tokenEntity);

    const resetUrl = buildPasswordResetUrl(rawToken);
    await this.sendResetMail({
      toEmail: user.email,
      fullName: user.fullName,
      resetUrl,
      initiatedByAdmin: false,
    });

    return genericResponse;
  }

  async resetPassword(rawToken: string, newPassword: string) {
    const cleanToken = String(rawToken || '').trim();
    if (!cleanToken) {
      throw new BadRequestException('Thiếu mã đặt lại mật khẩu.');
    }
    if (!newPassword || newPassword.length < 8) {
      throw new BadRequestException('Mật khẩu mới phải có tối thiểu 8 ký tự.');
    }
    if (!this.passwordResetTokenRepository) {
      throw new ServiceUnavailableException('Dịch vụ khôi phục mật khẩu chưa sẵn sàng.');
    }

    const tokenHash = hashResetToken(cleanToken);
    const record = await this.passwordResetTokenRepository.findOne({
      where: { tokenHash },
    });

    if (!record) {
      throw new BadRequestException('Liên kết đặt lại mật khẩu không hợp lệ.');
    }
    if (record.usedAt) {
      throw new BadRequestException('Liên kết đặt lại mật khẩu này đã được sử dụng.');
    }
    const now = new Date();
    if (new Date(record.expiresAt).getTime() <= now.getTime()) {
      throw new BadRequestException('Liên kết đặt lại mật khẩu đã hết hạn (quá 15 phút).');
    }

    const user = await this.userRepository.findOne({ where: { id: record.userId } });
    if (!user || user.isActive === false) {
      throw new BadRequestException('Tài khoản không khả dụng để đặt lại mật khẩu.');
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    await this.userRepository.save(user);

    record.usedAt = now;
    await this.passwordResetTokenRepository.save(record);

    return {
      success: true,
      message: 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới ngay bây giờ.',
    };
  }

  protected async sendResetMail(params: {
    toEmail: string;
    fullName: string;
    resetUrl: string;
    initiatedByAdmin?: boolean;
  }) {
    return sendPasswordResetEmail(params);
  }

  // Bắn webhook thông báo đăng nhập sai sang n8n WF-01 Brute-force Defense
  private dispatchSecurityAlertToN8n(payload: any) {
    const baseUrl = process.env.N8N_WEBHOOK_URL || 'http://localhost:5678/webhook';
    const webhookUrl = `${baseUrl.replace(/\/$/, '')}/security-alert`;
    fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(3000),
      body: JSON.stringify(payload),
    }).catch(() => {
      // Bỏ qua lỗi kết nối n8n để không làm chậm luồng người dùng
    });
  }
}