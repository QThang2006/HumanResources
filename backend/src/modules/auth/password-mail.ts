import { createHash, randomBytes } from 'crypto';
import * as nodemailer from 'nodemailer';

export const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000; // 15 phút

export function generateRawResetToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashResetToken(rawToken: string): string {
  return createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

export function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  const bytes = randomBytes(12);
  let result = '';
  for (let i = 0; i < 12; i++) {
    result += alphabet[bytes[i] % alphabet.length];
  }
  return result;
}

export function buildPasswordResetUrl(rawToken: string): string {
  const baseUrl = String(
    process.env.PUBLIC_WEB_BASE_URL || 'http://localhost:5173',
  ).replace(/\/$/, '');
  return `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
}

export interface PasswordResetMailResult {
  sent: boolean;
  reason?: string;
}

export async function sendPasswordResetEmail(params: {
  toEmail: string;
  fullName: string;
  resetUrl: string;
  initiatedByAdmin?: boolean;
}): Promise<PasswordResetMailResult> {
  const host = process.env.SMTP_HOST?.trim();
  const user = (process.env.SMTP_USER || process.env.SMTP_USERNAME || '').trim();
  const pass = (process.env.SMTP_PASS || process.env.SMTP_PASSWORD || '').trim();
  const port = parseInt(process.env.SMTP_PORT || '587', 10);
  const fromEmail = (process.env.SMTP_FROM || user || 'no-reply@jobmanager.cv').trim();

  if (!host || !user || !pass) {
    return { sent: false, reason: 'SMTP_NOT_CONFIGURED' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass },
      connectionTimeout: 5000,
      socketTimeout: 8000,
    });

    const subject = params.initiatedByAdmin
      ? '[TalentHunt HR] Quản trị viên đã tạo liên kết đặt lại mật khẩu cho bạn'
      : '[TalentHunt HR] Yêu cầu đặt lại mật khẩu tài khoản nội bộ';

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; color: #1e293b;">
        <div style="background: #2563eb; color: #ffffff; padding: 20px 24px;">
          <h2 style="margin: 0; font-size: 18px;">TalentHunt Enterprise HR</h2>
          <p style="margin: 4px 0 0; font-size: 13px; opacity: 0.9;">Yêu cầu đặt lại mật khẩu tài khoản</p>
        </div>
        <div style="padding: 24px; line-height: 1.6; font-size: 14px;">
          <p>Xin chào <b>${params.fullName}</b>,</p>
          <p>${
            params.initiatedByAdmin
              ? 'Quản trị viên hệ thống đã khởi tạo yêu cầu đặt lại mật khẩu cho tài khoản của bạn.'
              : 'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn.'
          }</p>
          <p>Nhấn vào nút bên dưới để đặt mật khẩu mới (liên kết chỉ sử dụng <b>1 lần</b> và hết hạn sau <b>15 phút</b>):</p>
          <p style="margin: 24px 0;">
            <a href="${params.resetUrl}" style="display: inline-block; background: #2563eb; color: #ffffff; text-decoration: none; font-weight: 600; padding: 12px 24px; border-radius: 8px;">Đặt lại mật khẩu</a>
          </p>
          <p style="font-size: 12px; color: #64748b; word-break: break-all;">Nếu nút không hoạt động, hãy copy đường dẫn sau vào trình duyệt:<br/>${params.resetUrl}</p>
          <p style="font-size: 12px; color: #64748b;">Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này — mật khẩu hiện tại của bạn vẫn an toàn.</p>
        </div>
      </div>
    `;

    await transporter.sendMail({
      from: fromEmail,
      to: params.toEmail,
      subject,
      html,
    });

    return { sent: true };
  } catch (err: any) {
    return { sent: false, reason: err?.message || 'SMTP_SEND_FAILED' };
  }
}
