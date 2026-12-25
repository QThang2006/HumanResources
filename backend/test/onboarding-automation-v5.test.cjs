const assert = require('node:assert/strict');
const test = require('node:test');
const { GUARDS_METADATA } = require('@nestjs/common/constants');
const {
  OnboardingAutomationV5Controller,
} = require('../dist/modules/onboarding/onboarding-automation-v5.controller.js');
const { AutomationSecretGuard } = require('../dist/common/guards/automation-secret.guard.js');

test('OnboardingAutomationV5Controller is strictly protected by AutomationSecretGuard', () => {
  const guards = Reflect.getMetadata(GUARDS_METADATA, OnboardingAutomationV5Controller) || [];
  assert.ok(
    guards.includes(AutomationSecretGuard),
    'OnboardingAutomationV5Controller must use AutomationSecretGuard',
  );
});

test('getWorkflowConfig validates prefixes strictly and returns { cfg }', async () => {
  const calls = [];
  const dataSource = {
    async query(sql, params) {
      calls.push({ sql, params });
      return [{ cfg: '{"wf01.hr_chat_id":"123","common.admin_chat_id":"999"}' }];
    },
  };
  const ctrl = new OnboardingAutomationV5Controller(dataSource);

  const res = await ctrl.getWorkflowConfig('wf01.,common.');
  assert.equal(res.cfg, '{"wf01.hr_chat_id":"123","common.admin_chat_id":"999"}');
  assert.deepEqual(calls[0].params, ['wf01.%', 'common.%']);

  await assert.rejects(() => ctrl.getWorkflowConfig(''), /prefixes/);
  await assert.rejects(() => ctrl.getWorkflowConfig("wf01.'; DROP TABLE users; --"), /khong hop le/i);
});

test('handleCaseCallback & escalateCase reject invalid actions and pass parameterized queries', async () => {
  const calls = [];
  const dataSource = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SHOW COLUMNS FROM hr_cases')) {
        return [{ Field: 'id' }, { Field: 'status' }, { Field: 'last_escalated_at' }];
      }
      return { affectedRows: 1, insertId: 0 };
    },
  };
  const ctrl = new OnboardingAutomationV5Controller(dataSource);

  const cb = await ctrl.handleCaseCallback(42, { action: 'ACK', who: 'Manager Vu' });
  assert.deepEqual(cb, { affectedRows: 1, insertId: 0 });
  assert.deepEqual(calls[1].params, ['ACK', 'Manager Vu', 'ACK', 'ACK', 42]);

  await assert.rejects(() => ctrl.handleCaseCallback(42, { action: 'DELETE_ALL' }), /action phai la/i);

  const esc = await ctrl.escalateCase(42, { action: 'ESCALATE_L2', delivered: 1 });
  assert.deepEqual(esc, { affectedRows: 1, insertId: 0 });
  assert.deepEqual(calls[2].params, ['ESCALATE_L2', 42, 1]);

  await assert.rejects(() => ctrl.escalateCase(42, { action: 'UNKNOWN', delivered: 1 }), /action phai la/i);
});

test('hr_cases endpoints omit last_escalated_at when column is absent on legacy schema', async () => {
  const calls = [];
  const dataSource = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SHOW COLUMNS FROM hr_cases')) {
        return [{ Field: 'id' }, { Field: 'status' }, { Field: 'opened_at' }];
      }
      if (sql.trim().startsWith('SELECT')) {
        return [];
      }
      return { affectedRows: 1, insertId: 0 };
    },
  };
  const ctrl = new OnboardingAutomationV5Controller(dataSource);

  await ctrl.findOverdueCases();
  assert.doesNotMatch(calls[1].sql, /last_escalated_at/);

  await ctrl.handleCaseCallback(9, { action: 'SUPPORT', who: 'HR' });
  assert.doesNotMatch(calls[2].sql, /last_escalated_at/);
  assert.deepEqual(calls[2].params, ['SUPPORT', 'HR', 'SUPPORT', 9]);

  await ctrl.escalateCase(9, { action: 'REMIND', delivered: 1 });
  assert.doesNotMatch(calls[3].sql, /last_escalated_at/);
});

test('logNotifications supports both single and batch items & archiveMoraleMetrics skips mocks', async () => {
  const calls = [];
  const dataSource = {
    async query(sql, params) {
      calls.push({ sql, params });
      return { affectedRows: 1, insertId: 7 };
    },
  };
  const ctrl = new OnboardingAutomationV5Controller(dataSource);

  const batch = await ctrl.logNotifications({
    items: [
      {
        workflow: 'WF-03',
        notifType: 'OVERDUE',
        userId: 6,
        periodKey: '2026-W50',
        channel: 'TELEGRAM',
        status: 'SENT',
        errorMessage: null,
        runId: 'run-1',
      },
      {
        workflow: 'WF-03',
        notifType: 'OVERDUE',
        userId: 6,
        periodKey: '2026-W50',
        channel: 'EMAIL',
        status: 'SENT',
        errorMessage: null,
        runId: 'run-1',
      },
    ],
  });
  assert.equal(batch.affectedRows, 2);
  assert.equal(calls.length, 2);

  const skipped = await ctrl.archiveMoraleMetrics({
    weekStart: '2026-12-07',
    companyScore: 80,
    isMock: 1,
  });
  assert.equal(skipped.skippedMock, true);
  assert.equal(skipped.affectedRows, 0);
  assert.equal(calls.length, 2);

  const archived = await ctrl.archiveMoraleMetrics({
    weekStart: '2026-12-07',
    companyScore: 84,
    totalCheckins: 12,
    participationPct: 90,
    greatPct: 60,
    normalPct: 30,
    stressedPct: 10,
    overdueTasks: 2,
    burnoutFlags: 1,
    aiSummary: 'Team morale is healthy.',
    hotspotCount: 0,
    isMock: 0,
  });
  assert.equal(archived.affectedRows, 1);
  assert.equal(calls.length, 3);
});

test('findPendingWebhooks & markPendingWebhookResult adapt cleanly when attempts column is missing', async () => {
  const calls = [];
  const dataSource = {
    async query(sql, params) {
      calls.push({ sql, params });
      if (sql.startsWith('SHOW COLUMNS FROM pending_webhooks')) {
        return [{ Field: 'id' }, { Field: 'payload' }, { Field: 'status' }, { Field: 'retry_count' }];
      }
      if (sql.trim().startsWith('SELECT')) {
        return [{ id: 1, payload: '{}', attempts: 2, webhook_url: 'http://x' }];
      }
      return { affectedRows: 1, insertId: 0 };
    },
  };
  const ctrl = new OnboardingAutomationV5Controller(dataSource);

  const rows = await ctrl.findPendingWebhooks();
  assert.equal(rows.length, 1);
  assert.match(calls[1].sql, /retry_count AS attempts/);

  const res = await ctrl.markPendingWebhookResult(1, { success: 1, lastError: null });
  assert.deepEqual(res, { affectedRows: 1, insertId: 0 });
  assert.match(calls[2].sql, /retry_count = retry_count \+ 1/);
});
