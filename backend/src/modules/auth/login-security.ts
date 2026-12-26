import { createHash, randomUUID } from 'crypto';

export const DEVICE_COOKIE_NAME = 'hr_device_id';
export const CLIENT_WINDOW_MS = 15 * 60 * 1000; // 15 phút
export const HARD_IP_WINDOW_MS = 10 * 60 * 1000; // 10 phút
export const HARD_IP_MAX_ATTEMPTS = 25; // > 25 lần sai / 10 phút -> khóa IP cứng
export const HARD_IP_LOCK_MINUTES = 30;

export function normalizeIp(ip?: string | null): string {
  if (!ip) return '127.0.0.1';
  let clean = String(ip).split(',')[0].trim();
  if (clean.startsWith('::ffff:')) {
    clean = clean.slice(7);
  }
  if (clean === '::1' || clean.toLowerCase() === 'localhost') {
    return '127.0.0.1';
  }
  return clean || '127.0.0.1';
}

export function isInternalOrLoopbackIp(ip?: string | null): boolean {
  if (!ip) return true;
  const raw = String(ip).split(',')[0].trim().toLowerCase();
  if (
    raw === '::1' ||
    raw === 'localhost' ||
    raw === '0.0.0.0' ||
    raw === '::' ||
    raw === '::ffff:127.0.0.1'
  ) {
    return true;
  }
  const normalized = normalizeIp(raw);
  return normalized === '127.0.0.1' || normalized.startsWith('127.');
}

function readHeaderValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  key: string,
): string | undefined {
  if (!headers) return undefined;
  const value = headers[key] ?? headers[key.toLowerCase()];
  if (Array.isArray(value)) {
    return value[0];
  }
  return typeof value === 'string' ? value : undefined;
}

/**
 * Trích xuất IP thật của người dùng sau Cloudflare / Nginx Reverse Proxy.
 * Thứ tự ưu tiên: cf-connecting-ip -> x-forwarded-for -> x-real-ip -> req.ip -> socket.remoteAddress
 */
export function extractClientIp(req?: {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
}): string {
  const cfConnectingIp = readHeaderValue(req?.headers, 'cf-connecting-ip');
  if (cfConnectingIp?.trim()) {
    return normalizeIp(cfConnectingIp);
  }

  const xForwardedFor = readHeaderValue(req?.headers, 'x-forwarded-for');
  if (xForwardedFor?.trim()) {
    const firstIp = xForwardedFor
      .split(',')
      .map((part) => part.trim())
      .find(Boolean);
    if (firstIp) {
      return normalizeIp(firstIp);
    }
  }

  const xRealIp = readHeaderValue(req?.headers, 'x-real-ip');
  if (xRealIp?.trim()) {
    return normalizeIp(xRealIp);
  }

  if (req?.ip?.trim()) {
    return normalizeIp(req.ip);
  }

  if (req?.socket?.remoteAddress?.trim()) {
    return normalizeIp(req.socket.remoteAddress);
  }

  return '127.0.0.1';
}

export function parseDeviceIdFromCookie(cookieHeader?: string | null): string | null {
  if (!cookieHeader) return null;
  const parts = String(cookieHeader).split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name !== DEVICE_COOKIE_NAME) continue;
    const value = decodeURIComponent(part.slice(idx + 1).trim());
    if (/^[a-zA-Z0-9_-]{8,128}$/.test(value)) {
      return value;
    }
  }
  return null;
}

export function generateDeviceId(): string {
  return randomUUID();
}

export function buildDeviceCookieHeader(deviceId: string, secure = false): string {
  const parts = [
    `${DEVICE_COOKIE_NAME}=${encodeURIComponent(deviceId)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=31536000',
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClientEmailScopeKey(
  ip: string,
  deviceId: string,
  email: string,
): string {
  const digest = createHash('sha256')
    .update(`${normalizeIp(ip)}|${deviceId.trim()}|${email.trim().toLowerCase()}`)
    .digest('hex');
  return `client:${digest}`;
}

export function buildIpHardScopeKey(ip: string): string {
  return `ip_hard:${normalizeIp(ip)}`;
}

export function buildIpManualScopeKey(ip: string): string {
  return `ip_manual:${normalizeIp(ip)}`;
}

/**
 * Khóa bậc thang (Progressive Delay) theo cặp (IP + Device + Email):
 * - 1–4 lần sai: 0 phút (chỉ báo sai mật khẩu)
 * - 5 lần sai: khóa 1 phút (+ bắn cảnh báo n8n WF-01 khớp ngưỡng >= 5)
 * - 6–8 lần sai: khóa 5 phút (+ bắn cảnh báo n8n WF-01)
 * - >= 9 lần sai: khóa 30 phút (+ bắn cảnh báo n8n WF-01)
 */
export function calculateProgressiveLockMinutes(failedAttempts: number): number {
  if (failedAttempts <= 4) return 0;
  if (failedAttempts === 5) return 1;
  if (failedAttempts <= 8) return 5;
  return 30;
}

export function formatRemainingWait(lockedUntil: Date, now: Date = new Date()): string {
  const diffSeconds = Math.max(1, Math.ceil((lockedUntil.getTime() - now.getTime()) / 1000));
  if (diffSeconds < 60) {
    return `${diffSeconds} giây`;
  }
  const minutes = Math.ceil(diffSeconds / 60);
  return `${minutes} phút`;
}
