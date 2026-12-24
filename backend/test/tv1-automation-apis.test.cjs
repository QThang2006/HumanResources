const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
require('reflect-metadata');

const { SystemConfigController } = require('../dist/modules/system-config/system-config.controller.js');
const { SystemConfigService } = require('../dist/modules/system-config/system-config.service.js');
const { AutomationSecretGuard } = require('../dist/common/guards/automation-secret.guard.js');

function createHarness() {
  const savedLogs = [];
  let deleteQuery = null;
  let rawSqlCalls = [];

  const auditLogRepo = {
    create(data) {
      return { ...data };
    },
    async save(entity) {
      const saved = { id: savedLogs.length + 1, createdAt: new Date(), ...entity };
      savedLogs.push(saved);
      return saved;
    },
    createQueryBuilder() {
      const state = { whereSql: '', params: null };
      const qb = {
        delete() {
          return qb;
        },
        from() {
          return qb;
        },
        where(sql, params) {
          state.whereSql = sql;
          state.params = params;
          return qb;
        },
        async execute() {
          deleteQuery = state;
          return { affected: 7 };
        },
      };
      return qb;
    },
  };

  const dataSource = {
    async query(sql, params) {
      rawSqlCalls.push({ sql, params });
      return [{ db_name: 'hr_enterprise_db', total_size_mb: '4.25', table_count: '19' }];
    },
  };

  const configService = {
    get(key, fallback) {
      if (key === 'DB_DATABASE') return 'hr_enterprise_db';
      return fallback;
    },
  };

  const service = new SystemConfigService(
    configService,
    { isAvailable: () => false, getModelName: () => 'mock' },
    undefined,
    auditLogRepo,
    dataSource,
  );

  return {
    service,
    savedLogs,
    rawSqlCalls,
    getDeleteQuery: () => deleteQuery,
  };
}

test('[TV1 n8n->API] Tất cả 3 endpoint automation mới đều gắn AutomationSecretGuard', () => {
  for (const methodName of ['getDatabaseMetrics', 'createAuditLog', 'cleanupOldAuditLogs']) {
    const guards = Reflect.getMetadata('__guards__', SystemConfigController.prototype[methodName]) || [];
    assert.ok(
      guards.includes(AutomationSecretGuard),
      `SystemConfigController.${methodName} phải được bảo vệ bởi AutomationSecretGuard`,
    );
  }
});

test('[TV1 n8n->API] createAuditLog validate action và serialize details object an toàn', async () => {
  const { service, savedLogs } = createHarness();

  await assert.rejects(
    service.createAuditLog({ action: '' }),
    /action.*không hợp lệ/i,
  );
  await assert.rejects(
    service.createAuditLog({ action: "BRUTE'; DROP TABLE users;--" }),
    /action.*không hợp lệ/i,
  );

  const created = await service.createAuditLog({
    action: 'BRUTE_FORCE_BLOCKED',
    actorIp: '203.0.113.10',
    targetEmail: 'superadmin@company.com',
    details: { incidentId: 'INC-123', failedAttempts: 6 },
  });

  assert.equal(savedLogs.length, 1);
  assert.equal(created.action, 'BRUTE_FORCE_BLOCKED');
  assert.equal(created.actorIp, '203.0.113.10');
  assert.equal(created.targetEmail, 'superadmin@company.com');
  assert.deepEqual(JSON.parse(created.details), { incidentId: 'INC-123', failedAttempts: 6 });
});

test('[TV1 n8n->API] getDatabaseMetrics truy vấn parameterized và trả đúng số liệu', async () => {
  const { service, rawSqlCalls } = createHarness();
  const metrics = await service.getDatabaseMetrics();

  assert.equal(rawSqlCalls.length, 1);
  assert.match(rawSqlCalls[0].sql, /WHERE table_schema = \?/);
  assert.deepEqual(rawSqlCalls[0].params, ['hr_enterprise_db']);

  assert.equal(metrics.db_name, 'hr_enterprise_db');
  assert.equal(metrics.total_size_mb, 4.25);
  assert.equal(metrics.table_count, 19);
  assert.equal(metrics.totalSizeMb, 4.25);
  assert.equal(metrics.tableCount, 19);
});

test('[TV1 n8n->API] cleanupOldAuditLogs kiểm tra retentionDays và xóa bản ghi cũ bằng cutoffDate', async () => {
  const { service, getDeleteQuery } = createHarness();

  await assert.rejects(service.cleanupOldAuditLogs(0), /từ 1 đến 3650/);
  await assert.rejects(service.cleanupOldAuditLogs(5000), /từ 1 đến 3650/);

  const res = await service.cleanupOldAuditLogs(90);
  assert.equal(res.deletedCount, 7);
  assert.equal(res.retentionDays, 90);

  const dq = getDeleteQuery();
  assert.ok(dq);
  assert.match(dq.whereSql, /created_at < :cutoffDate/);
  assert.ok(dq.params.cutoffDate instanceof Date);
});

test('[TV1 n8n->API] Cả 3 workflow TV1 không còn bất kỳ node MySQL trực tiếp hay secret hardcode nào', () => {
  const dir = path.join(__dirname, '../../workflows/tv1_core_security');
  const files = [
    '01_bruteforce_defense_firewall.json',
    '02_db_health_automated_backup.json',
    '03_system_incident_ai_debugger.json',
  ];

  for (const filename of files) {
    const raw = fs.readFileSync(path.join(dir, filename), 'utf8');
    assert.doesNotMatch(raw, /n8n-nodes-base\.mySql/, `${filename} không được chứa node MySQL`);
    assert.doesNotMatch(raw, /change_this_to_a_long_random_secret/, `${filename} không được hardcode secret`);

    const wf = JSON.parse(raw);
    const nodeNames = new Set(wf.nodes.map((n) => n.name));

    for (const node of wf.nodes) {
      assert.ok(!node.credentials?.mySql, `${filename} -> ${node.name} không được dùng mySql credential`);

      if (node.type === 'n8n-nodes-base.httpRequest') {
        const url = String(node.parameters?.url || '');
        assert.match(url, /\$env\.HR_BACKEND_URL/, `${filename} -> ${node.name} phải dùng $env.HR_BACKEND_URL`);

        const isPublicHealth = url.includes('/system-config/health');
        if (!isPublicHealth) {
          assert.equal(node.parameters?.sendHeaders, true, `${filename} -> ${node.name} phải bật sendHeaders`);
          const headers = node.parameters?.headerParameters?.parameters || [];
          const authHeader = headers.find((h) => String(h.name).toLowerCase() === 'x-automation-secret');
          assert.ok(authHeader, `${filename} -> ${node.name} phải gửi header x-automation-secret`);
          assert.match(
            String(authHeader.value),
            /\$env\.N8N_AUTOMATION_SECRET/,
            `${filename} -> ${node.name} phải đọc $env.N8N_AUTOMATION_SECRET`,
          );
        }
      }
    }

    // Kiểm tra toàn bộ connections đều trỏ tới node tồn tại
    for (const [src, cfg] of Object.entries(wf.connections || {})) {
      assert.ok(nodeNames.has(src), `${filename}: connection nguồn "${src}" không tồn tại`);
      for (const branches of Object.values(cfg)) {
        for (const branch of branches) {
          for (const edge of branch) {
            assert.ok(nodeNames.has(edge.node), `${filename}: connection đích "${edge.node}" không tồn tại`);
          }
        }
      }
    }
  }
});
