require('reflect-metadata');
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), { randomBytes, createHash } = require('node:crypto');
const bcrypt = require('bcrypt');
const { Test } = require('@nestjs/testing');
const { ConfigModule, ConfigService } = require('@nestjs/config');
const { TypeOrmModule } = require('@nestjs/typeorm');
const { DataSource } = require('typeorm');
const entities = require('../dist/entities');
const { InterviewDelivery } = require('../dist/modules/applications/interview-delivery.entity');
const { PerformanceReviewSchedule } = require('../dist/modules/training/performance-review-schedule.entity');
const { AuthModule } = require('../dist/modules/auth/auth.module');
const { PerformanceReviewController } = require('../dist/modules/training/performance-review.controller');
const { PerformanceReviewService } = require('../dist/modules/training/performance-review.service');
const { ReviewCalendarService } = require('../dist/modules/training/review-calendar.service');
const { TransformInterceptor } = require('../dist/common/interceptors/transform.interceptor');

test('SCRUM-24 local MySQL: login, submit, own history, edits and isolation', {
  skip: process.env.TV4_LOCAL_MYSQL_TEST !== '1', timeout: 120000,
}, async t => {
  const env = require('dotenv').parse(fs.readFileSync(path.resolve(__dirname, '../.env')));
  assert.ok(['127.0.0.1', 'localhost'].includes(env.DB_HOST), 'Only localhost is allowed');
  assert.notEqual(env.DB_USERNAME, 'root', 'Use application credentials');
  const prefix = 'tv4_scrum24_test_' + randomBytes(6).toString('hex') + '_';
  const secret = randomBytes(32).toString('hex');
  let app, db, baseline;
  async function primaryFingerprint() {
    const rows = [];
    for (const table of ['users', 'departments', 'performance_reviews', 'offboarding_cases']) {
      rows.push(await db.query('SELECT * FROM `' + table + '` ORDER BY id'));
    }
    return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  }
  t.after(async () => {
    try {
      if (db?.isInitialized) {
        const runner = db.createQueryRunner(); await runner.connect();
        try {
          const all = await runner.query('SELECT table_name AS name FROM information_schema.tables WHERE table_schema=DATABASE()');
          const names = all.map(row => row.name).filter(name => name.startsWith(prefix));
          assert.ok(names.every(name => /^tv4_scrum24_test_[a-f0-9]{12}_[a-z0-9_]+$/.test(name)));
          await runner.query('SET FOREIGN_KEY_CHECKS=0');
          try { for (const name of names) await runner.query('DROP TABLE IF EXISTS `' + name + '`'); }
          finally { await runner.query('SET FOREIGN_KEY_CHECKS=1'); }
          console.log(`CLEANUP: removed ${names.length} isolated SCRUM-24 tables.`);
          const remaining = await runner.query('SELECT table_name AS name FROM information_schema.tables WHERE table_schema=DATABASE()');
          assert.equal(remaining.filter(row => row.name.startsWith(prefix)).length, 0);
          if (baseline) assert.equal(await primaryFingerprint(), baseline, 'Primary application data must remain unchanged');
          console.log('PRIMARY DATA: unchanged users, departments, reviews and offboarding cases.');
        } finally { await runner.release(); }
      }
    } finally { if (app) await app.close(); }
  });
  const module = await Test.createTestingModule({
    imports: [ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      TypeOrmModule.forRoot({ type: 'mysql', host: '127.0.0.1', port: Number(env.DB_PORT || 3306),
        username: env.DB_USERNAME, password: env.DB_PASSWORD, database: env.DB_DATABASE,
        entities: [...Object.values(entities).filter(value => typeof value === 'function'), InterviewDelivery, PerformanceReviewSchedule],
        entityPrefix: prefix, synchronize: false, logging: false, timezone: 'Z', extra: { connectionLimit: 4 } }),
      TypeOrmModule.forFeature([entities.User, entities.PerformanceReview, entities.PerformanceReviewReminder, PerformanceReviewSchedule]), AuthModule],
    controllers: [PerformanceReviewController], providers: [PerformanceReviewService, ReviewCalendarService],
  }).overrideProvider(ConfigService).useValue({ get: (key, fallback) => key === 'JWT_SECRET' ? secret : fallback }).compile();
  app = module.createNestApplication({ logger: false }); db = app.get(DataSource);
  assert.ok(db.entityMetadatas.every(meta => meta.tableName.startsWith(prefix)));
  baseline = await primaryFingerprint();
  await db.synchronize();
  app.setGlobalPrefix('api'); app.useGlobalInterceptors(new TransformInterceptor());
  await app.listen(0, '127.0.0.1'); const base = await app.getUrl();
  const users = db.getRepository(entities.User), departments = db.getRepository(entities.Department), reviews = db.getRepository(entities.PerformanceReview);
  const password = randomBytes(20).toString('hex'), passwordHash = await bcrypt.hash(password, 4);
  const department = await departments.save({ name: 'SCRUM24 QA', code: 'S24_QA' });
  for (const [id, role, fullName] of [[3, 'MANAGER', 'Quản lý QA'], [4, 'EMPLOYEE', 'Nhân viên QA A'], [5, 'EMPLOYEE', 'Nhân viên QA B']]) {
    await users.save({ id, role, fullName, departmentId: department.id, managerId: id === 3 ? null : 3,
      email: `scrum24-${id}@example.invalid`, passwordHash, isActive: true });
  }
  const tokens = {};
  async function request(route, actor, method = 'GET', body) {
    const response = await fetch(base + '/api' + route, { method,
      headers: { ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }
  await t.test('real password login and empty employee history', async () => {
    for (const id of [3, 4, 5]) {
      const response = await request('/auth/login', null, 'POST', { email: `scrum24-${id}@example.invalid`, password });
      assert.equal(response.status, 201); tokens[id] = response.body.data.accessToken;
      assert.equal(typeof tokens[id], 'string');
    }
    assert.deepEqual((await request('/performance-reviews/my', 4)).body.data, []);
  });
  const input = (period, score, comment, userId = 4) => ({ userId, reviewPeriod: period, kpiScore: score, ratingRank: score >= 90 ? 'EXCELLENT' : 'GOOD', managerComment: comment });
  await t.test('manager saves two months; employee sees latest period first, all fields and safe reviewer', async () => {
    assert.equal((await request('/performance-reviews', 3, 'POST', input('2026-11', 85.5, 'Hoàn thành tốt.\nCần chủ động hơn.'))).status, 201);
    assert.equal((await request('/performance-reviews', 3, 'POST', input('2026-10', 78, 'Nhận xét kỳ trước.'))).status, 201);
    const result = await request('/performance-reviews/my', 4);
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.data.map(row => row.reviewPeriod), ['2026-11', '2026-10']);
    assert.equal(result.body.data[0].kpiScore, 85.5);
    assert.equal(result.body.data[0].managerComment, 'Hoàn thành tốt.\nCần chủ động hơn.');
    assert.deepEqual(result.body.data[0].reviewer, { id: 3, fullName: 'Quản lý QA' });
    assert.doesNotMatch(JSON.stringify(result.body.data), /passwordHash|password_hash|example.invalid/);
  });
  await t.test('another employee cannot obtain history by supplying an ID', async () => {
    assert.deepEqual((await request('/performance-reviews/my?userId=4', 5)).body.data, []);
    assert.equal((await request('/performance-reviews/my/4', 5)).status, 404);
    assert.equal((await request('/performance-reviews', 4, 'POST', input('2026-11', 100, 'Not allowed'))).status, 403);
    assert.equal((await request('/performance-reviews/pending', 4)).status, 403);
    assert.equal((await request('/performance-reviews/my', null)).status, 401);
  });
  await t.test('saving again updates one period and refresh reads the new score without a duplicate', async () => {
    assert.equal((await request('/performance-reviews', 3, 'POST', input('2026-11', 93, 'Đã cải thiện phối hợp nhóm.'))).status, 201);
    const data = (await request('/performance-reviews/my', 4)).body.data;
    assert.equal(data.length, 2); assert.equal(data[0].kpiScore, 93); assert.equal(data[0].ratingRank, 'EXCELLENT');
    assert.equal(data[0].managerComment, 'Đã cải thiện phối hợp nhóm.');
    assert.equal(await reviews.countBy({ userId: 4, reviewPeriod: '2026-11' }), 1);
    assert.equal((await request('/performance-reviews', 3, 'POST', input('2026-11', 72, 'Chỉ dành cho B.', 5))).status, 201);
    assert.equal((await request('/performance-reviews/my', 5)).body.data[0].managerComment, 'Chỉ dành cho B.');
    assert.equal((await request('/performance-reviews/my', 4)).body.data[0].managerComment, 'Đã cải thiện phối hợp nhóm.');
  });
});
