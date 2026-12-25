import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { GeminiService } from '../core/ai/gemini.service';
import { VectorService } from '../core/ai/vector.service';
import { ConfigService } from '@nestjs/config';
import { AuditLog } from '../../entities/audit-log.entity';
import { CreateAuditLogDto } from './dto/automation.dto';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class SystemConfigService {
  constructor(
      private readonly configService: ConfigService,
      private readonly geminiService: GeminiService,
      @Optional() private readonly vectorService?: VectorService,
      @Optional()
      @InjectRepository(AuditLog)
      private readonly auditLogRepository?: Repository<AuditLog>,
      @Optional() private readonly dataSource?: DataSource,
  ) {}

  getConfig() {
    const geminiKey = process.env.GEMINI_API_KEY || '';
    const n8nUrl =
        process.env.N8N_WEBHOOK_URL || 'http://localhost:5678/webhook';

    return {
      geminiApiKey: geminiKey && geminiKey !== 'your_gemini_api_key_here' &&
          !/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(geminiKey.trim())
          ? `********${geminiKey.slice(-4)}`
          : '',
      n8nWebhookUrl: n8nUrl,
    };
  }

  updateConfig(geminiApiKey?: string, n8nWebhookUrl?: string) {
    const envPath = path.join(process.cwd(), '.env');
    // Không ghi đè API Key thật bằng chuỗi đã được che ********xxxx
    const nextKey = geminiApiKey?.trim() && !geminiApiKey.trim().startsWith('********')
        ? geminiApiKey.trim()
        : undefined;
    const nextWebhookUrl = n8nWebhookUrl?.trim() || undefined;

    if (nextKey) {
      if (/[\r\n]/.test(geminiApiKey)) {
        throw new BadRequestException('Khóa Gemini phải nằm trên một dòng, không được chứa ký tự xuống dòng.');
      }
      if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(nextKey)) {
        throw new BadRequestException('Ô Gemini API Key cần chuỗi khóa API Gemini, không phải đường dẫn website hoặc địa chỉ n8n. Hãy nhập khóa API thật rồi lưu lại.');
      }
    }

    if (nextWebhookUrl) {
      try {
        const parsedUrl = new URL(nextWebhookUrl);

        if (
            parsedUrl.protocol !== 'http:' &&
            parsedUrl.protocol !== 'https:'
        ) {
          throw new Error();
        }
      } catch {
        throw new BadRequestException(
            'n8n Webhook URL phải là địa chỉ HTTP hoặc HTTPS hợp lệ.',
        );
      }
    }

    let envContent = fs.existsSync(envPath)
        ? fs.readFileSync(envPath, 'utf8')
        : '';
    if (nextKey) {
      envContent = this.setEnvValue(envContent, 'GEMINI_API_KEY', nextKey);
    }
    if (nextWebhookUrl) {
      envContent = this.setEnvValue(
          envContent,
          'N8N_WEBHOOK_URL',
          nextWebhookUrl,
      );
    }

    fs.writeFileSync(envPath, envContent, 'utf8');

    // Chỉ cập nhật runtime sau khi toàn bộ cấu hình đã hợp lệ và lưu thành công.
    if (nextWebhookUrl) process.env.N8N_WEBHOOK_URL = nextWebhookUrl;
    if (nextKey) {
      process.env.GEMINI_API_KEY = nextKey;
      this.geminiService.refreshConfiguration();
      this.vectorService?.refreshConfiguration();
    }

    return this.getConfig();
  }
  async testN8n(webhookUrl?: string) {
    const url =
        webhookUrl?.trim() ||
        process.env.N8N_WEBHOOK_URL?.trim();

    if (!url) {
      throw new BadRequestException(
          'Chưa cấu hình n8n Webhook Endpoint.',
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);

      if (
          parsedUrl.protocol !== 'http:' &&
          parsedUrl.protocol !== 'https:'
      ) {
        throw new Error('Invalid protocol');
      }
    } catch {
      throw new BadRequestException(
          'n8n Webhook URL không hợp lệ.',
      );
    }

    try {
      // 1. Kiểm tra máy chủ n8n có đang hoạt động không qua endpoint /healthz
      const origin = parsedUrl.origin;
      try {
        const healthRes = await fetch(`${origin}/healthz`, {
          signal: AbortSignal.timeout(3000),
        });
        if (healthRes.ok) {
          return {
            success: true,
            message: 'Kết nối máy chủ n8n thành công (Health: OK).',
            source: 'n8n Automation Engine',
          };
        }
      } catch {
        // Nếu không gọi được /healthz, tiếp tục thử gọi trực tiếp url bên dưới
      }

      // 2. Thử gọi trực tiếp endpoint
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source: 'HR Admin',
          message: 'Test ket noi n8n',
        }),
        signal: AbortSignal.timeout(3000),
      });

      if (response.ok) {
        let data: any = {};
        try {
          data = await response.json();
        } catch {
          data = {};
        }

        return {
          success: true,
          message: data?.message || 'Kết nối n8n thành công.',
          source: data?.source || 'n8n Automation Engine',
        };
      }

      // Nếu server n8n phản hồi 404/500 nghĩa là máy chủ n8n đang chạy bình thường
      if (response.status === 404 || response.status === 500) {
        return {
          success: true,
          message: `Máy chủ n8n đang hoạt động tại ${origin}.`,
          source: 'n8n Automation Engine',
        };
      }

      throw new Error(`n8n trả về HTTP ${response.status}`);
    } catch (error: any) {
      console.error('Lỗi kết nối n8n:', error?.message || error);

      throw new BadGatewayException(
        'Không thể kết nối tới n8n Webhook. Hãy đảm bảo Docker n8n đang chạy tại cổng 5678.',
      );
    }
  }

  async testGemini() {
    if (!this.geminiService.isAvailable()) {
      return {
        success: false,
        message: 'Chưa cấu hình khóa Gemini hợp lệ cho backend. Hãy nhập khóa API, lưu cấu hình rồi kiểm tra lại. Khóa trong credential n8n không tự áp dụng cho backend.',
        model: this.geminiService.getModelName(),
      };
    }

    try {
      const result = await this.geminiService.generateJson<{
        ok: boolean;
        message: string;
      }>(
        `
Hãy kiểm tra kết nối dịch vụ AI.

BẮT BUỘC chỉ trả về JSON:
{
  "ok": true,
  "message": "Gemini connection OK"
}
      `.trim(),
      );

      if (result && result.ok === true) {
        return {
          success: true,
          message: result.message || 'Gemini connection OK',
          model: this.geminiService.getModelName(),
        };
      }

      return {
        success: false,
        message: 'Gemini chưa trả về kết quả kiểm tra hợp lệ. Hãy kiểm tra khóa API, hạn mức và kết nối mạng rồi thử lại.',
        model: this.geminiService.getModelName(),
      };
    } catch {
      return {
        success: false,
        message: 'Không thể kết nối Gemini. Hãy kiểm tra khóa API, hạn mức và kết nối mạng rồi thử lại.',
        model: this.geminiService.getModelName(),
      };
    }
  }

  async createAuditLog(dto: CreateAuditLogDto) {
    if (!this.auditLogRepository) {
      throw new ServiceUnavailableException('Kho lưu trữ AuditLog chưa sẵn sàng.');
    }

    const action = String(dto?.action || '').trim();
    if (!action || action.length > 100 || !/^[A-Za-z0-9_.:-]+$/.test(action)) {
      throw new BadRequestException('Mã hành động kiểm toán (action) không hợp lệ.');
    }

    const actorIp = String(dto?.actorIp || '127.0.0.1').trim().slice(0, 100);
    const targetEmail = dto?.targetEmail
      ? String(dto.targetEmail).trim().slice(0, 255)
      : null;

    let serializedDetails: string | null = null;
    if (dto?.details !== undefined && dto?.details !== null) {
      if (typeof dto.details === 'string') {
        serializedDetails = dto.details.slice(0, 65000);
      } else if (typeof dto.details === 'object') {
        serializedDetails = JSON.stringify(dto.details).slice(0, 65000);
      } else {
        serializedDetails = String(dto.details).slice(0, 65000);
      }
    }

    const entity = this.auditLogRepository.create({
      action,
      actorIp,
      targetEmail: targetEmail ?? undefined,
      details: serializedDetails ?? undefined,
    });
    const saved = await this.auditLogRepository.save(entity);

    return {
      id: saved.id,
      action: saved.action,
      actorIp: saved.actorIp,
      targetEmail: saved.targetEmail ?? null,
      details: saved.details ?? null,
      createdAt: saved.createdAt ?? new Date(),
    };
  }

  async getDatabaseMetrics() {
    if (!this.dataSource) {
      throw new ServiceUnavailableException('Kết nối cơ sở dữ liệu chưa sẵn sàng.');
    }

    const dbName = String(
      this.configService.get<string>('DB_DATABASE') ||
        process.env.DB_DATABASE ||
        'hr_enterprise_db',
    ).trim();

    if (!/^[a-zA-Z0-9_]{1,64}$/.test(dbName)) {
      throw new BadRequestException('Tên cơ sở dữ liệu cấu hình không hợp lệ.');
    }

    const rows = await this.dataSource.query(
      `SELECT
         table_schema AS db_name,
         ROUND(COALESCE(SUM(data_length + index_length), 0) / 1024 / 1024, 2) AS total_size_mb,
         COUNT(*) AS table_count
       FROM information_schema.tables
       WHERE table_schema = ?
       GROUP BY table_schema`,
      [dbName],
    );

    const row = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
    const totalSizeMb = Number(row?.total_size_mb ?? 0);
    const tableCount = Number(row?.table_count ?? 0);
    const resolvedDbName = String(row?.db_name || dbName);

    return {
      db_name: resolvedDbName,
      total_size_mb: totalSizeMb,
      table_count: tableCount,
      dbName: resolvedDbName,
      totalSizeMb,
      tableCount,
      measuredAt: new Date().toISOString(),
    };
  }

  async cleanupOldAuditLogs(retentionDays = 90) {
    if (!this.auditLogRepository) {
      throw new ServiceUnavailableException('Kho lưu trữ AuditLog chưa sẵn sàng.');
    }

    const parsedDays = Number(retentionDays ?? 90);
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
      throw new BadRequestException('retentionDays phải là số nguyên từ 1 đến 3650 ngày.');
    }

    const cutoffDate = new Date(Date.now() - parsedDays * 24 * 60 * 60 * 1000);
    const result = await this.auditLogRepository
      .createQueryBuilder()
      .delete()
      .from(AuditLog)
      .where('created_at < :cutoffDate', { cutoffDate })
      .execute();

    return {
      deletedCount: Number(result?.affected ?? 0),
      retentionDays: parsedDays,
      cutoffDate: cutoffDate.toISOString(),
    };
  }

  private setEnvValue(
      envContent: string,
      key: string,
      value: string,
  ): string {
    const line = `${key}=${value}`;
    const regex = new RegExp(`^${key}=.*$`, 'm');

    if (regex.test(envContent)) {
      return envContent.replace(regex, line);
    }

    const separator =
        envContent.length > 0 && !envContent.endsWith('\n')
            ? '\n'
            : '';

    return `${envContent}${separator}${line}\n`;
  }

}
