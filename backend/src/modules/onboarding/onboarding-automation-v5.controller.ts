import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AutomationSecretGuard } from '../../common/guards/automation-secret.guard';

interface MysqlWriteResult {
  affectedRows?: number;
  insertId?: number;
}

const VALID_PREFIX_PATTERN = /^[a-z0-9_]+\.$/i;
const VALID_CALLBACK_ACTIONS = new Set(['ACK', 'SUPPORT', 'FALSE_ALARM']);
const VALID_ESCALATE_ACTIONS = new Set(['REMIND', 'ESCALATE_L2', 'ESCALATE_L3']);

function toWriteResponse(result: unknown) {
  const r = (result || {}) as MysqlWriteResult;
  return {
    affectedRows: Number(r.affectedRows ?? 0),
    insertId: Number(r.insertId ?? 0),
  };
}

/**
 * V5 Ultra Automation API cho toan bo 9 workflow n8n (4 luong chinh + 5 luong phu).
 *
 * Bao ve 100% bang `AutomationSecretGuard` (`x-automation-secret`), thay the hoan toan
 * cac node MySQL truc tiep trong n8n bang kien truc:
 *   n8n (Orchestrator) -> Backend REST API (Validation & Security) -> MySQL.
 */
@Controller('onboarding/automation/v5')
@UseGuards(AutomationSecretGuard)
export class OnboardingAutomationV5Controller {
  constructor(private readonly dataSource: DataSource) {}

  // =========================================================================
  // 1. SHARED CONFIG, WORKFLOW RUNS & NOTIFICATION LOGS
  // =========================================================================

  /**
   * Tai cau hinh dong tu bang `workflow_config` theo prefix (vd: `wf01.,common.`).
   * Tra ve `{ cfg: JSON_STRING }` giong het dinh dang cua node `MySQL Load Config`.
   */
  @Get('config')
  async getWorkflowConfig(@Query('prefixes') prefixesRaw?: string) {
    const prefixes = String(prefixesRaw || '')
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    if (prefixes.length === 0) {
      throw new BadRequestException('Tham so prefixes la bat buoc (vd: wf01. hoac wf01.,common.).');
    }

    for (const prefix of prefixes) {
      if (!VALID_PREFIX_PATTERN.test(prefix)) {
        throw new BadRequestException(`Prefix khong hop le: ${prefix}`);
      }
    }

    const whereClause = prefixes.map(() => 'config_key LIKE ?').join(' OR ');
    const params = prefixes.map((p) => `${p}%`);

    const rows: Array<{ cfg: string | null }> = await this.dataSource.query(
      `SELECT CAST(JSON_OBJECTAGG(config_key, config_value) AS CHAR) AS cfg FROM workflow_config WHERE ${whereClause}`,
      params,
    );

    return { cfg: rows[0]?.cfg || '{}' };
  }

  /**
   * Lay `common.admin_chat_id` cho WF-00 Global Error Handler.
   */
  @Get('config/admin-chat')
  async getAdminChatId() {
    const rows: Array<{ admin_chat_id: string }> = await this.dataSource.query(
      `SELECT COALESCE((SELECT config_value FROM workflow_config WHERE config_key = 'common.admin_chat_id'), '') AS admin_chat_id`,
    );
    return { admin_chat_id: rows[0]?.admin_chat_id || '' };
  }

  /**
   * Ghi nhat ky mot lan chay workflow vao `workflow_runs` (WF-00, WF-01, WF-01b, WF-01c, WF-04).
   */
  @Post('workflow-runs')
  async logWorkflowRun(
    @Body()
    body: {
      runId: string;
      workflow: string;
      triggerType?: string;
      processed?: number;
      succeeded?: number;
      failed?: number;
      status?: string;
      details?: unknown;
    },
  ) {
    if (!body?.runId || !body?.workflow) {
      throw new BadRequestException('runId va workflow la bat buoc.');
    }

    const detailsStr =
      typeof body.details === 'string'
        ? body.details
        : JSON.stringify(body.details ?? {});

    const res = await this.dataSource.query(
      `INSERT INTO workflow_runs (run_id, workflow, trigger_type, finished_at, processed, succeeded, failed, status, details)
       VALUES (?, ?, ?, NOW(), ?, ?, ?, ?, ?)`,
      [
        String(body.runId),
        String(body.workflow),
        String(body.triggerType || 'CRON'),
        Number(body.processed ?? 0),
        Number(body.succeeded ?? 0),
        Number(body.failed ?? 0),
        String(body.status || 'SUCCESS'),
        detailsStr,
      ],
    );

    return toWriteResponse(res);
  }

  /**
   * Ghi nhat ky workflow bang cach tong hop so luong SENT/FAILED tu `notification_log` (WF-02, WF-03).
   */
  @Post('workflow-runs/from-notifications')
  async logWorkflowRunFromNotifications(
    @Body()
    body: {
      runId: string;
      workflow: string;
      triggerType?: string;
      candidates?: number;
      statusOverride?: string;
      details?: Record<string, unknown>;
    },
  ) {
    if (!body?.runId || !body?.workflow) {
      throw new BadRequestException('runId va workflow la bat buoc.');
    }

    const detailsStr = JSON.stringify(body.details ?? {});
    const statusOverride = body.statusOverride || '';

    const res = await this.dataSource.query(
      `INSERT INTO workflow_runs (run_id, workflow, trigger_type, finished_at, processed, succeeded, failed, status, details)
       SELECT ?, ?, ?, NOW(), ?,
              COALESCE(SUM(status = 'SENT'), 0),
              COALESCE(SUM(status = 'FAILED'), 0),
              CASE
                WHEN ? = 'SKIPPED' THEN 'SKIPPED'
                WHEN COALESCE(SUM(status = 'FAILED'), 0) = 0 THEN 'SUCCESS'
                WHEN COALESCE(SUM(status = 'SENT'), 0) > 0 THEN 'PARTIAL'
                ELSE 'FAILED'
              END,
              ?
       FROM notification_log
       WHERE run_id = ?`,
      [
        String(body.runId),
        String(body.workflow),
        String(body.triggerType || 'CRON'),
        Number(body.candidates ?? 0),
        statusOverride,
        detailsStr,
        String(body.runId),
      ],
    );

    return toWriteResponse(res);
  }

  /**
   * Ghi nhat ky gui thong bao (1 hoac nhieu kenh) vao `notification_log` (WF-02, WF-02b, WF-03).
   */
  @Post('notifications/log')
  async logNotifications(
    @Body()
    body: {
      items?: Array<{
        workflow: string;
        notifType: string;
        userId: number | null;
        periodKey: string;
        channel: string;
        status: string;
        errorMessage?: string | null;
        runId: string;
      }>;
      workflow?: string;
      notifType?: string;
      userId?: number | null;
      periodKey?: string;
      channel?: string;
      status?: string;
      errorMessage?: string | null;
      runId?: string;
    },
  ) {
    const items =
      Array.isArray(body?.items) && body.items.length > 0
        ? body.items
        : body?.workflow && body?.notifType
          ? [
              {
                workflow: body.workflow,
                notifType: body.notifType,
                userId: body.userId ?? null,
                periodKey: body.periodKey || '',
                channel: body.channel || 'TELEGRAM',
                status: body.status || 'SENT',
                errorMessage: body.errorMessage ?? null,
                runId: body.runId || '',
              },
            ]
          : [];

    if (items.length === 0) {
      throw new BadRequestException('Can it nhat 1 ban ghi notification de luu.');
    }

    let totalAffected = 0;
    let lastInsertId = 0;
    for (const item of items) {
      const res = await this.dataSource.query(
        `INSERT INTO notification_log (workflow, notif_type, user_id, period_key, channel, status, error_message, run_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           status = VALUES(status),
           error_message = VALUES(error_message),
           run_id = VALUES(run_id),
           created_at = NOW()`,
        [
          String(item.workflow),
          String(item.notifType),
          item.userId !== undefined && item.userId !== null ? Number(item.userId) : null,
          String(item.periodKey || ''),
          String(item.channel || 'TELEGRAM'),
          String(item.status || 'SENT'),
          item.errorMessage ? String(item.errorMessage).slice(0, 480) : null,
          String(item.runId || ''),
        ],
      );
      const parsed = toWriteResponse(res);
      totalAffected += parsed.affectedRows;
      if (parsed.insertId) lastInsertId = parsed.insertId;
    }

    return { affectedRows: totalAffected, insertId: lastInsertId };
  }

  // =========================================================================
  // 2. WF-00b, WF-01 & WF-01b: BURNOUT CRISIS, HR CASES & SLA SWEEPER
  // =========================================================================

  @Get('users/:userId/profile')
  async getUserProfile(@Param('userId', ParseIntPipe) userId: number) {
    const rows = await this.dataSource.query(
      `SELECT u.id, u.full_name, u.email, u.job_title,
              d.name AS dept_name,
              m.full_name AS manager_name,
              m.email AS manager_email
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       LEFT JOIN users m ON u.manager_id = m.id
       WHERE u.id = ?`,
      [userId],
    );
    return rows[0] || {};
  }

  @Get('users/:userId/mood-history')
  async getUserMoodHistory(@Param('userId', ParseIntPipe) userId: number) {
    const rows = await this.dataSource.query(
      `SELECT CAST(COALESCE(
          JSON_ARRAYAGG(JSON_OBJECT('mood', t.mood, 'feedback', t.feedback_text, 'date', t.check_date)),
          JSON_ARRAY()
       ) AS CHAR) AS history_json
       FROM (
         SELECT mood, feedback_text, DATE(created_at) AS check_date
         FROM employee_moods
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 7
       ) t`,
      [userId],
    );
    return rows[0] || { history_json: '[]' };
  }

  @Patch('users/:userId/mark-burnout-risk')
  async markUserBurnoutRisk(@Param('userId', ParseIntPipe) userId: number) {
    const res = await this.dataSource.query(
      `UPDATE employee_moods
       SET is_burnout_risk = 1
       WHERE user_id = ?
         AND mood = 'STRESSED'
         AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
         AND is_burnout_risk = 0`,
      [userId],
    );
    return toWriteResponse(res);
  }

  @Get('cases/open')
  async findOpenCase(@Query('userId') userIdRaw?: string) {
    const userId = Number(userIdRaw);
    if (!Number.isFinite(userId) || userId <= 0) {
      throw new BadRequestException('userId hop le la bat buoc.');
    }

    const rows = await this.dataSource.query(
      `SELECT id, severity, status
       FROM hr_cases
       WHERE user_id = ?
         AND status IN ('OPEN','ACKED','ESCALATED_L2','ESCALATED_L3')
         AND last_signal_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
       ORDER BY id DESC
       LIMIT 1`,
      [userId],
    );
    return rows[0] || {};
  }

  @Post('cases/upsert')
  async upsertHrCase(
    @Body()
    body: {
      id?: number | null;
      userId: number;
      severity: string;
      crisisFlag?: number | boolean;
      stressDays?: number;
      runId?: string;
      slaHours?: number;
    },
  ) {
    const userId = Number(body?.userId);
    if (!Number.isFinite(userId) || userId <= 0) {
      throw new BadRequestException('userId hop le la bat buoc.');
    }

    const res = await this.dataSource.query(
      `INSERT INTO hr_cases (id, user_id, severity, status, crisis_flag, stress_days, run_id, sla_due_at)
       VALUES (?, ?, ?, 'OPEN', ?, ?, ?, DATE_ADD(NOW(), INTERVAL ? HOUR))
       ON DUPLICATE KEY UPDATE
         status = IF(VALUES(severity) <> severity, 'OPEN', status),
         sla_due_at = IF(VALUES(severity) <> severity, VALUES(sla_due_at), sla_due_at),
         severity = VALUES(severity),
         crisis_flag = GREATEST(crisis_flag, VALUES(crisis_flag)),
         stress_days = VALUES(stress_days),
         run_id = VALUES(run_id),
         last_signal_at = NOW()`,
      [
        body.id ? Number(body.id) : null,
        userId,
        String(body.severity || 'WARNING'),
        body.crisisFlag ? 1 : 0,
        Number(body.stressDays ?? 0),
        String(body.runId || ''),
        Number(body.slaHours ?? 24),
      ],
    );
    return toWriteResponse(res);
  }

  private hrCasesColumns: Set<string> | null = null;

  private async hasHrCasesColumn(colName: string): Promise<boolean> {
    if (this.hrCasesColumns === null) {
      try {
        const cols: Array<{ Field?: string; field?: string }> = await this.dataSource.query(
          'SHOW COLUMNS FROM hr_cases',
        );
        this.hrCasesColumns = new Set(cols.map((c) => String(c.Field ?? c.field ?? '').toLowerCase()));
      } catch {
        this.hrCasesColumns = new Set();
      }
    }
    return this.hrCasesColumns.has(colName.toLowerCase());
  }

  @Patch('cases/:id/callback')
  async handleCaseCallback(
    @Param('id', ParseIntPipe) caseId: number,
    @Body() body: { action: string; who?: string },
  ) {
    const action = String(body?.action || '').toUpperCase();
    if (!VALID_CALLBACK_ACTIONS.has(action)) {
      throw new BadRequestException('action phai la ACK, SUPPORT hoac FALSE_ALARM.');
    }

    const hasLastEscalated = await this.hasHrCasesColumn('last_escalated_at');
    const lastEscalatedSql = hasLastEscalated
      ? `, last_escalated_at = IF(? = 'SUPPORT', NOW(), last_escalated_at)`
      : '';
    const params = hasLastEscalated
      ? [action, String(body?.who || 'Telegram'), action, action, caseId]
      : [action, String(body?.who || 'Telegram'), action, caseId];

    const res = await this.dataSource.query(
      `UPDATE hr_cases
       SET status = CASE ?
             WHEN 'ACK' THEN 'ACKED'
             WHEN 'SUPPORT' THEN IF(status = 'OPEN', 'ESCALATED_L2', status)
             WHEN 'FALSE_ALARM' THEN 'FALSE_ALARM'
             ELSE status
           END,
           ack_at = COALESCE(ack_at, NOW()),
           ack_by = ?,
           closed_at = IF(? = 'FALSE_ALARM', NOW(), closed_at)${lastEscalatedSql}
       WHERE id = ?
         AND status IN ('OPEN','ESCALATED_L2','ESCALATED_L3')`,
      params,
    );
    return toWriteResponse(res);
  }

  @Get('cases/overdue')
  async findOverdueCases() {
    try {
      const hasLastEscalated = await this.hasHrCasesColumn('last_escalated_at');
      const remindCheck = hasLastEscalated
        ? `c.status = 'OPEN' AND c.last_escalated_at IS NULL AND NOW() >= c.sla_due_at`
        : `c.status = 'OPEN' AND NOW() >= c.sla_due_at`;

      return await this.dataSource.query(
        `SELECT * FROM (
           SELECT c.id AS case_id, c.user_id, c.severity, c.status, c.crisis_flag, c.stress_days,
                  u.full_name,
                  COALESCE(d.name, 'Chưa phân phòng') AS dept_name,
                  TIMESTAMPDIFF(HOUR, c.opened_at, NOW()) AS age_hours,
                  COALESCE((SELECT config_value FROM workflow_config WHERE config_key = 'wf01.manager_chat_id'), '') AS manager_chat_id,
                  COALESCE((SELECT config_value FROM workflow_config WHERE config_key = 'wf01.hr_chat_id'), '') AS hr_chat_id,
                  COALESCE(
                    (SELECT config_value FROM workflow_config WHERE config_key = 'wf01.director_chat_id'),
                    (SELECT config_value FROM workflow_config WHERE config_key = 'wf01.hr_chat_id'),
                    ''
                  ) AS director_chat_id,
                  CASE
                    WHEN c.status = 'ESCALATED_L2' AND TIMESTAMPDIFF(HOUR, c.opened_at, NOW()) >= COALESCE((SELECT CAST(config_value AS UNSIGNED) FROM workflow_config WHERE config_key = 'wf01.escalate_l3_hours'), 48) THEN 'ESCALATE_L3'
                    WHEN c.status = 'OPEN' AND TIMESTAMPDIFF(HOUR, c.opened_at, NOW()) >= COALESCE((SELECT CAST(config_value AS UNSIGNED) FROM workflow_config WHERE config_key = 'wf01.escalate_l2_hours'), 24) THEN 'ESCALATE_L2'
                    WHEN ${remindCheck} THEN 'REMIND'
                    ELSE NULL
                  END AS action
           FROM hr_cases c
           JOIN users u ON u.id = c.user_id
           LEFT JOIN departments d ON d.id = u.department_id
           WHERE c.status IN ('OPEN', 'ESCALATED_L2')
         ) x
         WHERE x.action IS NOT NULL
         ORDER BY x.case_id`,
      );
    } catch {
      return [];
    }
  }

  @Patch('cases/:id/escalate')
  async escalateCase(
    @Param('id', ParseIntPipe) caseId: number,
    @Body() body: { action: string; delivered: number | boolean },
  ) {
    const action = String(body?.action || '').toUpperCase();
    if (!VALID_ESCALATE_ACTIONS.has(action)) {
      throw new BadRequestException('action phai la REMIND, ESCALATE_L2 hoac ESCALATE_L3.');
    }

    const delivered = body?.delivered ? 1 : 0;
    const hasLastEscalated = await this.hasHrCasesColumn('last_escalated_at');
    const lastEscalatedSql = hasLastEscalated ? ', last_escalated_at = NOW()' : '';

    const res = await this.dataSource.query(
      `UPDATE hr_cases
       SET status = CASE ?
             WHEN 'ESCALATE_L2' THEN 'ESCALATED_L2'
             WHEN 'ESCALATE_L3' THEN 'ESCALATED_L3'
             ELSE status
           END${lastEscalatedSql}
       WHERE id = ? AND ? = 1`,
      [action, caseId, delivered],
    );
    return toWriteResponse(res);
  }

  // =========================================================================
  // 3. WF-01c: OUTBOX WEBHOOK RETRY
  // =========================================================================

  private pendingWebhooksRetryCol: 'attempts' | 'retry_count' | 'none' | null = null;

  private async getPendingWebhooksRetryCol(): Promise<'attempts' | 'retry_count' | 'none'> {
    if (this.pendingWebhooksRetryCol !== null) {
      return this.pendingWebhooksRetryCol;
    }
    try {
      const cols: Array<{ Field?: string; field?: string }> = await this.dataSource.query(
        'SHOW COLUMNS FROM pending_webhooks',
      );
      const names = new Set(cols.map((c) => String(c.Field ?? c.field ?? '').toLowerCase()));
      if (names.has('attempts')) {
        this.pendingWebhooksRetryCol = 'attempts';
      } else if (names.has('retry_count')) {
        this.pendingWebhooksRetryCol = 'retry_count';
      } else {
        this.pendingWebhooksRetryCol = 'none';
      }
    } catch {
      this.pendingWebhooksRetryCol = 'none';
    }
    return this.pendingWebhooksRetryCol;
  }

  @Get('pending-webhooks')
  async findPendingWebhooks() {
    const retryCol = await this.getPendingWebhooksRetryCol();
    try {
      if (retryCol === 'attempts' || retryCol === 'retry_count') {
        return await this.dataSource.query(
          `SELECT id, payload, ${retryCol} AS attempts,
                  COALESCE(
                    (SELECT config_value FROM workflow_config WHERE config_key = 'wf01.webhook_url'),
                    'http://localhost:5678/webhook/burnout-alert'
                  ) AS webhook_url
           FROM pending_webhooks
           WHERE status = 'PENDING'
             AND ${retryCol} < 5
             AND updated_at <= DATE_SUB(NOW(), INTERVAL POW(2, ${retryCol}) MINUTE)
           ORDER BY id
           LIMIT 20`,
        );
      }

      return await this.dataSource.query(
        `SELECT id, payload, 0 AS attempts,
                COALESCE(
                  (SELECT config_value FROM workflow_config WHERE config_key = 'wf01.webhook_url'),
                  'http://localhost:5678/webhook/burnout-alert'
                ) AS webhook_url
         FROM pending_webhooks
         WHERE status = 'PENDING'
         ORDER BY id
         LIMIT 20`,
      );
    } catch {
      return [];
    }
  }

  @Patch('pending-webhooks/:id')
  async markPendingWebhookResult(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { success: number | boolean; lastError?: string | null },
  ) {
    const ok = body?.success ? 1 : 0;
    const err = body?.lastError ? String(body.lastError).slice(0, 480) : null;
    const retryCol = await this.getPendingWebhooksRetryCol();

    if (retryCol === 'attempts' || retryCol === 'retry_count') {
      const res = await this.dataSource.query(
        `UPDATE pending_webhooks
         SET status = IF(? = 1, 'DONE', IF(${retryCol} + 1 >= 5, 'FAILED', 'PENDING')),
             ${retryCol} = ${retryCol} + 1,
             last_error = ?
         WHERE id = ?`,
        [ok, err, id],
      );
      return toWriteResponse(res);
    }

    const res = await this.dataSource.query(
      `UPDATE pending_webhooks
       SET status = IF(? = 1, 'DONE', 'FAILED')
       WHERE id = ?`,
      [ok, id],
    );
    return toWriteResponse(res);
  }

  // =========================================================================
  // 4. WF-02 & WF-02b: DAILY MOOD OMNICHANNEL & SECOND REMINDER
  // =========================================================================

  @Get('mood/unchecked-users')
  async getUncheckedMoodUsers(
    @Query('forceUserId') forceUserIdRaw?: string,
    @Query('currentDate') currentDate?: string,
  ) {
    const parsedForce =
      forceUserIdRaw !== undefined && forceUserIdRaw !== '' && forceUserIdRaw !== 'null'
        ? Number(forceUserIdRaw)
        : null;
    const forceUserId = parsedForce && Number.isFinite(parsedForce) ? parsedForce : null;
    const periodKey = currentDate || new Date().toISOString().slice(0, 10);

    return this.dataSource.query(
      `SELECT u.id, u.full_name, u.email, u.job_title,
              d.name AS dept_name,
              uc.address AS telegram_chat_id
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       LEFT JOIN user_channels uc ON uc.user_id = u.id AND uc.channel = 'TELEGRAM' AND uc.is_active = 1
       WHERE (? IS NOT NULL AND u.id = ?)
          OR (? IS NULL
              AND u.role = 'EMPLOYEE'
              AND u.is_active = 1
              AND NOT EXISTS (SELECT 1 FROM employee_moods em WHERE em.user_id = u.id AND em.created_at >= CURDATE())
              AND NOT EXISTS (
                SELECT 1 FROM notification_log nl
                WHERE nl.workflow = 'WF-02'
                  AND nl.notif_type = 'REMINDER_1'
                  AND nl.user_id = u.id
                  AND nl.period_key = ?
                  AND nl.status = 'SENT'
              ))`,
      [forceUserId, forceUserId, forceUserId, periodKey],
    );
  }

  @Get('users/:userId/mood-streak')
  async getUserMoodStreak(@Param('userId', ParseIntPipe) userId: number) {
    const rows = await this.dataSource.query(
      `SELECT u.id, u.full_name, u.email, u.job_title,
              d.name AS dept_name,
              uc.address AS telegram_chat_id,
              (SELECT COUNT(DISTINCT DATE(em.created_at))
               FROM employee_moods em
               WHERE em.user_id = u.id AND em.created_at >= DATE_SUB(CURDATE(), INTERVAL 14 DAY)) AS checkin_days,
              (SELECT DATEDIFF(CURDATE(), MAX(DATE(em2.created_at)))
               FROM employee_moods em2
               WHERE em2.user_id = u.id) AS days_since_last
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       LEFT JOIN user_channels uc ON uc.user_id = u.id AND uc.channel = 'TELEGRAM' AND uc.is_active = 1
       WHERE u.id = ?`,
      [userId],
    );
    return rows[0] || {};
  }

  @Get('mood/second-reminder-users')
  async getSecondReminderUsers(@Query('periodKey') periodKeyRaw?: string) {
    const periodKey = periodKeyRaw || new Date().toISOString().slice(0, 10);
    return this.dataSource.query(
      `SELECT * FROM (
         SELECT DISTINCT u.id, u.full_name,
                COALESCE(NULLIF(uc.address, ''), (SELECT config_value FROM workflow_config WHERE config_key = 'wf02.default_chat_id'), '') AS chat_id,
                COALESCE((SELECT config_value FROM workflow_config WHERE config_key = 'wf02.workspace_url'), 'http://localhost:5173/workspace') AS workspace_url,
                COALESCE((SELECT config_value FROM workflow_config WHERE config_key IN ('wf02.wait_seconds')), '2') AS wait_seconds
         FROM notification_log r1
         JOIN users u ON u.id = r1.user_id
         LEFT JOIN user_channels uc ON uc.user_id = u.id AND uc.channel = 'TELEGRAM' AND uc.is_active = 1
         WHERE r1.workflow = 'WF-02'
           AND r1.notif_type = 'REMINDER_1'
           AND r1.status = 'SENT'
           AND r1.period_key = ?
           AND u.is_active = 1
           AND COALESCE((SELECT config_value FROM workflow_config WHERE config_key = 'wf02.enabled'), '1') = '1'
           AND NOT EXISTS (SELECT 1 FROM employee_moods em WHERE em.user_id = u.id AND em.created_at >= CURDATE())
           AND NOT EXISTS (
             SELECT 1 FROM notification_log r2
             WHERE r2.workflow = 'WF-02'
               AND r2.notif_type = 'REMINDER_2'
               AND r2.user_id = u.id
               AND r2.period_key = ?
               AND r2.status = 'SENT'
           )
       ) x
       WHERE x.chat_id <> ''`,
      [periodKey, periodKey],
    );
  }

  // =========================================================================
  // 5. WF-03: ONBOARDING SLA GUARDIAN
  // =========================================================================

  @Get('onboarding/probation-employees')
  async getProbationEmployees(@Query('forceUserId') forceUserIdRaw?: string) {
    const parsedForce =
      forceUserIdRaw !== undefined && forceUserIdRaw !== '' && forceUserIdRaw !== 'null'
        ? Number(forceUserIdRaw)
        : null;
    const forceUserId = parsedForce && Number.isFinite(parsedForce) ? parsedForce : null;

    return this.dataSource.query(
      `SELECT u.id, u.full_name, u.email, u.job_title,
              u.created_at AS hire_date,
              d.name AS dept_name,
              m.full_name AS mentor_name,
              m.email AS mentor_email,
              DATEDIFF(NOW(), u.created_at) AS days_in_company
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       LEFT JOIN users m ON u.manager_id = m.id
       WHERE (? IS NOT NULL AND u.id = ?)
          OR (? IS NULL
              AND u.role = 'EMPLOYEE'
              AND u.is_active = 1
              AND DATEDIFF(NOW(), u.created_at) <= 35
              AND NOT EXISTS (
                SELECT 1 FROM notification_log nl
                WHERE nl.workflow = 'WF-03'
                  AND nl.notif_type = 'GRADUATION'
                  AND nl.user_id = u.id
                  AND nl.status = 'SENT'
              ))`,
      [forceUserId, forceUserId, forceUserId],
    );
  }

  @Get('users/:userId/onboarding-tasks')
  async getUserOnboardingTasks(@Param('userId', ParseIntPipe) userId: number) {
    return this.dataSource.query(
      `SELECT id, title, category, due_day, is_completed, completed_at
       FROM onboarding_tasks
       WHERE user_id = ?
       ORDER BY due_day ASC`,
      [userId],
    );
  }

  @Get('onboarding/sent-log')
  async getOnboardingSentLog(
    @Query('userId') userIdRaw?: string,
    @Query('weekKey') weekKey?: string,
  ) {
    const userId = Number(userIdRaw);
    if (!Number.isFinite(userId) || userId <= 0) {
      throw new BadRequestException('userId hop le la bat buoc.');
    }

    return this.dataSource.query(
      `SELECT notif_type, period_key, channel, status
       FROM notification_log
       WHERE workflow = 'WF-03'
         AND user_id = ?
         AND status = 'SENT'
         AND (notif_type = 'GRADUATION' OR (notif_type = 'OVERDUE' AND period_key = ?))`,
      [userId, String(weekKey || '')],
    );
  }

  // =========================================================================
  // 6. WF-04: WEEKLY MORALE DIGEST
  // =========================================================================

  @Get('morale/weekly-stats')
  async getWeeklyMoraleStats() {
    return this.dataSource.query(
      `SELECT COALESCE(d.name, 'Chưa phân phòng') AS dept_name,
              em.mood,
              COUNT(*) AS count,
              (SELECT COUNT(DISTINCT em2.user_id)
               FROM employee_moods em2
               JOIN users u2 ON em2.user_id = u2.id
               WHERE COALESCE(u2.department_id, 0) = COALESCE(u.department_id, 0)
                 AND em2.created_at >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)) AS dept_people
       FROM employee_moods em
       JOIN users u ON em.user_id = u.id
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE em.created_at >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)
       GROUP BY dept_name, em.mood, u.department_id`,
    );
  }

  @Get('morale/overdue-context')
  async getMoraleOverdueContext() {
    const rows = await this.dataSource.query(
      `SELECT
         (SELECT COUNT(*) FROM onboarding_tasks t JOIN users u ON u.id = t.user_id WHERE t.is_completed = 0 AND u.is_active = 1 AND DATEDIFF(NOW(), u.created_at) > t.due_day) AS total_overdue_tasks,
         (SELECT COUNT(DISTINCT user_id) FROM employee_moods WHERE is_burnout_risk = 1 AND created_at >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)) AS burnout_flags,
         (SELECT COUNT(*) FROM users WHERE role = 'EMPLOYEE' AND is_active = 1) AS active_employees,
         (SELECT COUNT(DISTINCT user_id) FROM employee_moods WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)) AS participants,
         (SELECT COUNT(*) FROM employee_moods WHERE mood = 'GREAT' AND created_at >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) + 7 DAY) AND created_at < DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)) AS prev_great,
         (SELECT COUNT(*) FROM employee_moods WHERE mood = 'NORMAL' AND created_at >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) + 7 DAY) AND created_at < DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)) AS prev_normal,
         (SELECT COUNT(*) FROM employee_moods WHERE mood = 'STRESSED' AND created_at >= DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) + 7 DAY) AND created_at < DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY)) AS prev_stressed`,
    );
    return rows[0] || {};
  }

  @Get('morale/previous-weeks')
  async getPreviousMoraleWeeks(@Query('beforeWeekStart') beforeWeekStart?: string) {
    const cutoff = beforeWeekStart || new Date().toISOString().slice(0, 10);
    return this.dataSource.query(
      `SELECT week_start, company_score
       FROM morale_reports
       WHERE week_start < ? AND company_score IS NOT NULL
       ORDER BY week_start DESC
       LIMIT 4`,
      [cutoff],
    );
  }

  @Post('morale/archive')
  async archiveMoraleMetrics(
    @Body()
    body: {
      weekStart: string;
      companyScore?: number | null;
      totalCheckins?: number;
      participationPct?: number;
      greatPct?: number;
      normalPct?: number;
      stressedPct?: number;
      overdueTasks?: number;
      burnoutFlags?: number;
      aiSummary?: string | null;
      hotspotCount?: number;
      isMock?: number | boolean;
    },
  ) {
    if (!body?.weekStart) {
      throw new BadRequestException('weekStart la bat buoc.');
    }

    if (body.isMock) {
      return { affectedRows: 0, insertId: 0, skippedMock: true };
    }

    const res = await this.dataSource.query(
      `INSERT INTO morale_reports (
         week_start, company_score, total_checkins, participation_pct,
         great_pct, normal_pct, stressed_pct, overdue_tasks,
         burnout_flags, ai_summary, hotspot_count
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         company_score = VALUES(company_score),
         total_checkins = VALUES(total_checkins),
         participation_pct = VALUES(participation_pct),
         great_pct = VALUES(great_pct),
         normal_pct = VALUES(normal_pct),
         stressed_pct = VALUES(stressed_pct),
         overdue_tasks = VALUES(overdue_tasks),
         burnout_flags = VALUES(burnout_flags),
         ai_summary = VALUES(ai_summary),
         hotspot_count = VALUES(hotspot_count)`,
      [
        String(body.weekStart),
        body.companyScore ?? null,
        Number(body.totalCheckins ?? 0),
        Number(body.participationPct ?? 0),
        Number(body.greatPct ?? 0),
        Number(body.normalPct ?? 0),
        Number(body.stressedPct ?? 0),
        Number(body.overdueTasks ?? 0),
        Number(body.burnoutFlags ?? 0),
        body.aiSummary ? String(body.aiSummary).slice(0, 4000) : null,
        Number(body.hotspotCount ?? 0),
      ],
    );
    return toWriteResponse(res);
  }
}
