import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, tap } from 'rxjs';
import { AuditLogService } from './audit-log.service';

export function resolveSensitiveAuditAction(method: string, path: string): string | null {
  const m = method.toUpperCase();
  const cleanPath = path.split('?')[0];

  if (m === 'POST' && /^\/api\/auth\/login\/?$/.test(cleanPath)) return 'AUTH_LOGIN_FAILED';
  if (m === 'POST' && /^\/api\/auth\/unblock-ip\/?$/.test(cleanPath)) return 'AUTH_IP_UNBLOCKED';
  if (m === 'POST' && /^\/api\/users\/?$/.test(cleanPath)) return 'USER_CREATED';
  if (m === 'PATCH' && /^\/api\/users\/\d+\/role\/?$/.test(cleanPath)) return 'USER_ROLE_UPDATED';
  if (m === 'PATCH' && /^\/api\/users\/\d+\/?$/.test(cleanPath)) return 'USER_UPDATED';
  if (m === 'DELETE' && /^\/api\/users\/\d+\/?$/.test(cleanPath)) return 'USER_DELETED';
  if (m === 'PATCH' && /^\/api\/system-config\/?$/.test(cleanPath)) return 'SYSTEM_CONFIG_UPDATED';
  if (m === 'POST' && /^\/api\/applications\/\d+\/hire\/?$/.test(cleanPath)) return 'CANDIDATE_HIRED';
  if (m === 'POST' && /^\/api\/offboarding\/?$/.test(cleanPath)) return 'OFFBOARDING_INITIATED';
  if (m === 'PATCH' && /^\/api\/offboarding\/\d+\/(complete|cancel)\/?$/.test(cleanPath)) {
    return cleanPath.endsWith('/cancel') ? 'OFFBOARDING_CANCELLED' : 'OFFBOARDING_COMPLETED';
  }
  return null;
}

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  constructor(private readonly auditLogService: AuditLogService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest();
    const method = String(req?.method || 'GET').toUpperCase();
    const url = String(req?.originalUrl || req?.url || '');
    const action = resolveSensitiveAuditAction(method, url);

    if (!action) {
      return next.handle();
    }

    const rawIp =
      req?.headers?.['cf-connecting-ip'] ||
      (typeof req?.headers?.['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]
        : undefined) ||
      req?.headers?.['x-real-ip'] ||
      req?.ip ||
      '127.0.0.1';
    const actorIp = String(rawIp).replace(/^::ffff:/, '').trim();
    const actorEmail = req?.user?.email || req?.body?.email || null;

    if (action === 'AUTH_LOGIN_FAILED') {
      return next.handle().pipe(
        tap({
          error: (err) => {
            void this.auditLogService.record({
              action: 'AUTH_LOGIN_FAILED',
              actorIp,
              targetEmail: actorEmail,
              details: {
                method,
                path: url.split('?')[0],
                statusCode: typeof err?.getStatus === 'function' ? err.getStatus() : 401,
                reason: err?.message || 'Unauthorized',
              },
            });
          },
        }),
      );
    }

    return next.handle().pipe(
      tap({
        next: () => {
          const safeBody: Record<string, unknown> = {};
          if (req?.body && typeof req.body === 'object') {
            for (const [k, v] of Object.entries(req.body)) {
              const lower = k.toLowerCase();
              if (lower.includes('password') || lower.includes('key') || lower.includes('secret')) {
                safeBody[k] = '******';
              } else {
                safeBody[k] = v;
              }
            }
          }

          void this.auditLogService.record({
            action,
            actorIp,
            targetEmail: actorEmail,
            details: {
              method,
              path: url.split('?')[0],
              actorId: req?.user?.id ?? null,
              actorRole: req?.user?.role ?? null,
              payload: safeBody,
            },
          });
        },
      }),
    );
  }
}
