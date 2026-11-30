import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../../entities/user.entity';
import {
  LoginSecurityScopeType,
  LoginSecurityState,
} from '../../entities/login-security-state.entity';
import {
  buildClientEmailScopeKey,
  buildIpHardScopeKey,
  buildIpManualScopeKey,
  calculateProgressiveLockMinutes,
  CLIENT_WINDOW_MS,
  formatRemainingWait,
  HARD_IP_LOCK_MINUTES,
  HARD_IP_MAX_ATTEMPTS,
  HARD_IP_WINDOW_MS,
  isInternalOrLoopbackIp,
  normalizeIp,
} from './login-security';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User)
    private userRepository: Repository<User>,
    private jwtService: JwtService,
    @InjectRepository(LoginSecurityState)
    private securityStateRepository: Repository<LoginSecurityState>,
  ) {}

  async validateUser(email: string, pass: string): Promise<User | null> {
    const emailAliases: Record<string, string> = {
      'admin@company.com': 'superadmin@company.com',
      'manager@company.com': 'vutranpoh@gmail.com',
      'employee@company.com': 'dattrandn@gmail.com',
    };

    const normalizedEmail = email.trim().toLowerCase();
    const lookupEmail = emailAliases[normalizedEmail] || normalizedEmail;

    let user = await this.userRepository.findOne({
      where: { email: lookupEmail },
      relations: ['department'],
    });

    // Fallback sang email ban đầu nếu alias không tồn tại trong CSDL
    if (!user && lookupEmail !== normalizedEmail) {
      user = await this.userRepository.findOne({
        where: { email: normalizedEmail },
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

  private async findActiveLock(scopeKey: string, now: Date): Promise<LoginSecurityState | null> {
    const state = await this.securityStateRepository.findOne({ where: { scopeKey } });
    if (!state || !state.lockedUntil) {
      return null;
    }
    const lockedUntil = new Date(state.lockedUntil);
    if (lockedUntil.getTime() <= now.getTime()) {
      return null;
    }
    return state;
  }

  private async upsertAttemptState(params: {
    scopeType: LoginSecurityScopeType;
    scopeKey: string;
    ip: string;
    deviceId: string | null;
    email: string | null;
    windowMs: number;
    now: Date;
  }): Promise<LoginSecurityState> {
    let state = await this.securityStateRepository.findOne({
      where: { scopeKey: params.scopeKey },
    });

    if (!state) {
      state = this.securityStateRepository.create({
        scopeType: params.scopeType,
        scopeKey: params.scopeKey,
        ip: params.ip,
        deviceId: params.deviceId,
        email: params.email,
        failedAttempts: 1,
        windowStartedAt: params.now,
        lockedUntil: null,
        reason: null,
        incidentId: null,
      });
      return state;
    }

    const windowStartedAt = state.windowStartedAt ? new Date(state.windowStartedAt) : null;
    const isExpiredWindow =
      !windowStartedAt || params.now.getTime() - windowStartedAt.getTime() > params.windowMs;

    if (isExpiredWindow) {
      state.failedAttempts = 1;
      state.windowStartedAt = params.now;
      state.lockedUntil = null;
      state.reason = null;
      state.incidentId = null;
    } else {
      state.failedAttempts += 1;
    }

    state.ip = params.ip;
    state.deviceId = params.deviceId;
    state.email = params.email;
    return state;
  }

  async login(
    email: string,
    pass: string,
    rawClientIp?: string,
    userAgent?: string,
    deviceId?: string,
  ) {
    const clientIp = normalizeIp(rawClientIp);
    const normalizedEmail = email.trim().toLowerCase();
    const effectiveDeviceId = (deviceId || 'anonymous-device').trim();
    const now = new Date();
    const isInternalIp = isInternalOrLoopbackIp(clientIp);

    // 1. Kiểm tra khóa IP thủ công (n8n) và khóa IP cứng (>25 lần sai / 10 phút) — KHÔNG BAO GIỜ khóa IP nội bộ
    if (!isInternalIp) {
      const manualLock = await this.findActiveLock(buildIpManualScopeKey(clientIp), now);
      if (manualLock?.lockedUntil) {
        const waitText = formatRemainingWait(new Date(manualLock.lockedUntil), now);
        throw new HttpException(
          `Địa chỉ IP [${clientIp}] đang bị phong tỏa tạm thời (còn ${waitText}) do phát hiện nghi vấn dò quét mật khẩu.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const hardIpLock = await this.findActiveLock(buildIpHardScopeKey(clientIp), now);
      if (hardIpLock?.lockedUntil) {
        const waitText = formatRemainingWait(new Date(hardIpLock.lockedUntil), now);
        throw new HttpException(
          `Địa chỉ IP [${clientIp}] tạm bị giới hạn đăng nhập (còn ${waitText}) do vượt ngưỡng thất bại bất thường.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    // 2. Kiểm tra khóa bậc thang (Progressive Delay) theo bộ ba (IP + Device + Email)
    const clientScopeKey = buildClientEmailScopeKey(clientIp, effectiveDeviceId, normalizedEmail);
    const clientLock = await this.findActiveLock(clientScopeKey, now);
    if (clientLock?.lockedUntil) {
      const waitText = formatRemainingWait(new Date(clientLock.lockedUntil), now);
      throw new HttpException(
        `Thiết bị này đang tạm khóa đăng nhập cho tài khoản [${normalizedEmail}] (vui lòng thử lại sau ${waitText}).`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const user = await this.validateUser(normalizedEmail, pass);

    // Sai email hoặc sai mật khẩu -> ghi nhận vào DB (MySQL)
    if (!user) {
      const clientState = await this.upsertAttemptState({
        scopeType: 'CLIENT_EMAIL',
        scopeKey: clientScopeKey,
        ip: clientIp,
        deviceId: effectiveDeviceId,
        email: normalizedEmail,
        windowMs: CLIENT_WINDOW_MS,
        now,
      });

      const progressiveMinutes = calculateProgressiveLockMinutes(clientState.failedAttempts);
      if (progressiveMinutes > 0) {
        clientState.lockedUntil = new Date(now.getTime() + progressiveMinutes * 60 * 1000);
        clientState.reason = `PROGRESSIVE_DELAY_${progressiveMinutes}M`;
      }
      await this.securityStateRepository.save(clientState);

      let hardIpTriggered = false;
      let hardIpCount = 0;

      if (!isInternalIp) {
        const ipHardState = await this.upsertAttemptState({
          scopeType: 'IP_HARD',
          scopeKey: buildIpHardScopeKey(clientIp),
          ip: clientIp,
          deviceId: null,
          email: normalizedEmail,
          windowMs: HARD_IP_WINDOW_MS,
          now,
        });
        hardIpCount = ipHardState.failedAttempts;

        if (ipHardState.failedAttempts > HARD_IP_MAX_ATTEMPTS) {
          hardIpTriggered = true;
          ipHardState.lockedUntil = new Date(now.getTime() + HARD_IP_LOCK_MINUTES * 60 * 1000);
          ipHardState.reason = 'HARD_IP_LIMIT_EXCEEDED';
          ipHardState.incidentId = `INC-HARDIP-${Date.now().toString(36).toUpperCase()}`;
        }
        await this.securityStateRepository.save(ipHardState);
      }

      // Chỉ gửi cảnh báo sang n8n khi đạt mức nghi vấn thực sự (>= 6 lần trên cùng thiết bị/email hoặc vượt Hard IP Limit)
      if (clientState.failedAttempts >= 6 || hardIpTriggered) {
        const existingUser = await this.userRepository.findOne({
          where: { email: normalizedEmail },
        });
        let targetRole = existingUser ? existingUser.role : 'EMPLOYEE';
        if (
          !existingUser &&
          (normalizedEmail.includes('admin') || normalizedEmail.includes('superadmin'))
        ) {
          targetRole = 'SUPERADMIN' as any;
        } else if (!existingUser && normalizedEmail.includes('hr')) {
          targetRole = 'HR' as any;
        }

        this.dispatchSecurityAlertToN8n({
          ip: clientIp,
          deviceId: effectiveDeviceId,
          email: normalizedEmail,
          targetRole,
          userAgent: userAgent || 'Unknown-Browser',
          reason: hardIpTriggered
            ? 'HARD_IP_BRUTE_FORCE_LIMIT_EXCEEDED'
            : 'LOGIN_FAILED_PROGRESSIVE_THRESHOLD',
          failedAttempts: hardIpTriggered ? hardIpCount : clientState.failedAttempts,
          firstAttempt: (clientState.windowStartedAt || now).toISOString(),
          timestamp: now.toISOString(),
        });
      }

      if (hardIpTriggered) {
        throw new HttpException(
          `Địa chỉ IP [${clientIp}] tạm bị giới hạn trong ${HARD_IP_LOCK_MINUTES} phút do vượt quá ${HARD_IP_MAX_ATTEMPTS} lần đăng nhập sai liên tiếp.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      if (progressiveMinutes > 0) {
        throw new HttpException(
          `Sai thông tin đăng nhập (${clientState.failedAttempts} lần). Thiết bị này tạm khóa thử đăng nhập tài khoản trên trong ${progressiveMinutes} phút.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác.');
    }

    // Kiểm tra trạng thái hoạt động tài khoản
    if (user.isActive === false) {
      throw new UnauthorizedException(
        'Tài khoản đã bị tạm khóa. Vui lòng liên hệ quản trị viên.',
      );
    }

    // 3. Đăng nhập thành công -> reset bộ đếm lỗi của (IP + Device + Email) về 0
    await this.securityStateRepository.delete({ scopeKey: clientScopeKey });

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

  async blockIp(
    ip: string,
    durationMinutes: number = 60,
    incidentId?: string,
    reason?: string,
    email?: string,
    failedAttempts?: number,
  ) {
    const cleanIp = normalizeIp(ip);
    if (isInternalOrLoopbackIp(ip) || isInternalOrLoopbackIp(cleanIp)) {
      throw new BadRequestException(
        'Không được phép phong tỏa địa chỉ IP nội bộ (127.0.0.1 / ::1 / localhost).',
      );
    }

    const safeMinutes = Math.max(1, Number(durationMinutes) || 60);
    const now = new Date();
    const banUntil = new Date(now.getTime() + safeMinutes * 60 * 1000);
    const resolvedIncidentId =
      incidentId || `INC-BRUTE-${Date.now().toString(36).toUpperCase()}`;
    const scopeKey = buildIpManualScopeKey(cleanIp);

    let record = await this.securityStateRepository.findOne({ where: { scopeKey } });
    if (!record) {
      record = this.securityStateRepository.create({
        scopeType: 'IP_MANUAL',
        scopeKey,
        ip: cleanIp,
        deviceId: null,
        email: email || null,
        failedAttempts: failedAttempts || 5,
        windowStartedAt: now,
        lockedUntil: banUntil,
        reason: reason || 'Brute-force limit exceeded',
        incidentId: resolvedIncidentId,
      });
    } else {
      record.lockedUntil = banUntil;
      record.reason = reason || 'Brute-force limit exceeded';
      record.incidentId = resolvedIncidentId;
      record.email = email || record.email;
      record.failedAttempts = failedAttempts || record.failedAttempts || 5;
    }

    await this.securityStateRepository.save(record);

    return {
      success: true,
      message: `Đã tạm khóa địa chỉ IP [${cleanIp}] trong ${safeMinutes} phút.`,
      ip: cleanIp,
      email: email || 'quocthangngo2006@gmail.com',
      failedAttempts: failedAttempts || 5,
      banMinutes: safeMinutes,
      banUntil,
      incidentId: resolvedIncidentId,
    };
  }

  async isIpBlocked(ip?: string): Promise<boolean> {
    const cleanIp = normalizeIp(ip);
    if (isInternalOrLoopbackIp(ip) || isInternalOrLoopbackIp(cleanIp)) {
      return false;
    }
    const now = new Date();
    const manualLock = await this.findActiveLock(buildIpManualScopeKey(cleanIp), now);
    if (manualLock) return true;
    const hardLock = await this.findActiveLock(buildIpHardScopeKey(cleanIp), now);
    return Boolean(hardLock);
  }

  async unblockIp(ip: string) {
    const cleanIp = normalizeIp(ip);
    await this.securityStateRepository.delete({ ip: cleanIp });
    return {
      success: true,
      message: `Đã gỡ phong tỏa địa chỉ IP [${cleanIp}].`,
      ip: cleanIp,
    };
  }

  // Bắn webhook thông báo đăng nhập sai sang n8n WF-01 Brute-force Defense
  protected dispatchSecurityAlertToN8n(payload: any) {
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
