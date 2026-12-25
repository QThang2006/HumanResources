import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from '../../entities/audit-log.entity';

export interface RecordAuditParams {
  action: string;
  actorIp?: string | null;
  targetEmail?: string | null;
  details?: string | Record<string, unknown> | null;
}

export interface ListAuditLogsQuery {
  action?: string;
  search?: string;
  page?: number;
  limit?: number;
}

@Injectable()
export class AuditLogService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
  ) {}

  async record(params: RecordAuditParams): Promise<AuditLog | null> {
    try {
      const action = String(params.action || 'SYSTEM_EVENT').trim().slice(0, 100);
      const actorIp = params.actorIp ? String(params.actorIp).trim().slice(0, 100) : '127.0.0.1';
      const targetEmail = params.targetEmail
        ? String(params.targetEmail).trim().slice(0, 255)
        : undefined;
      let details: string | undefined;
      if (params.details !== undefined && params.details !== null) {
        details =
          typeof params.details === 'string'
            ? params.details.slice(0, 65000)
            : JSON.stringify(params.details).slice(0, 65000);
      }

      const entity = this.auditLogRepository.create({
        action,
        actorIp,
        targetEmail,
        details,
      });
      return await this.auditLogRepository.save(entity);
    } catch {
      // Không bao giờ làm gián đoạn luồng nghiệp vụ chính nếu ghi audit lỗi
      return null;
    }
  }

  async findAll(query: ListAuditLogsQuery = {}) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
    const action = query.action?.trim();
    const search = query.search?.trim();

    const qb = this.auditLogRepository
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC');

    if (action && action !== 'ALL') {
      qb.andWhere('log.action = :action', { action });
    }

    if (search) {
      qb.andWhere(
        '(log.action LIKE :kw OR log.actorIp LIKE :kw OR log.targetEmail LIKE :kw OR log.details LIKE :kw)',
        { kw: `%${search}%` },
      );
    }

    const [items, total] = await qb
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  async getDistinctActions(): Promise<string[]> {
    const rows = await this.auditLogRepository
      .createQueryBuilder('log')
      .select('DISTINCT log.action', 'action')
      .orderBy('log.action', 'ASC')
      .getRawMany();
    return rows.map((r) => String(r.action)).filter(Boolean);
  }
}
