require('reflect-metadata');
const test = require('node:test'), assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Test } = require('@nestjs/testing');
const { JwtService } = require('@nestjs/jwt');
const { ConfigService } = require('@nestjs/config');
const { PassportModule } = require('@nestjs/passport');
const { getRepositoryToken } = require('@nestjs/typeorm');
const { User } = require('../dist/entities');
const { JwtStrategy } = require('../dist/modules/auth/jwt.strategy');
const { PerformanceReviewController } = require('../dist/modules/training/performance-review.controller');
const { PerformanceReviewService } = require('../dist/modules/training/performance-review.service');
const { ReviewCalendarService } = require('../dist/modules/training/review-calendar.service');
const { TransformInterceptor } = require('../dist/common/interceptors/transform.interceptor');

test('SCRUM-24 HTTP: signed identity, own scope, protected writes and deterministic history contract', async t => {
  const secret = randomBytes(32).toString('hex');
  const jwt = new JwtService({ secret });
  const calls = [];
  const rows = [4, 5].map(id => ({ id, userId: id, reviewPeriod: '2026-11', kpiScore: '90.25', ratingRank: 'EXCELLENT',
    managerComment: `Nhận xét riêng ${id}`, createdAt: new Date('2026-11-30T08:00:00Z'), reviewer: { id: 3, fullName: 'Quản lý phụ trách' } }));
  const service = new PerformanceReviewService({ find: async options => {
    calls.push(options); return rows.filter(row => row.userId === options.where.userId);
  } }, {}, {});
  const actors = new Map([[1, 'SUPERADMIN'], [2, 'HR'], [3, 'MANAGER'], [4, 'EMPLOYEE'], [5, 'EMPLOYEE'], [6, 'EMPLOYEE']]);
  const module = await Test.createTestingModule({ imports: [PassportModule.register({ defaultStrategy: 'jwt' })], controllers: [PerformanceReviewController], providers: [
    { provide: PerformanceReviewService, useValue: service }, { provide: ReviewCalendarService, useValue: {} },
    JwtStrategy, { provide: ConfigService, useValue: { get: () => secret } },
    { provide: getRepositoryToken(User), useValue: { findOne: async options => {
      assert.equal(options.where.isActive, true);
      const id = options.where.id;
      return actors.has(id) ? { id, isActive: true, role: actors.get(id) } : null;
    } } },
  ] }).compile();
  const app = module.createNestApplication({ logger: false });
  t.after(() => app.close());
  app.setGlobalPrefix('api'); app.useGlobalInterceptors(new TransformInterceptor());
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl();
  const token = (sub, role = 'EMPLOYEE') => jwt.sign({ sub, role });
  async function request(path, auth, method = 'GET') {
    const response = await fetch(base + '/api/performance-reviews' + path, { method,
      headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      ...(method === 'POST' ? { body: JSON.stringify({ userId: 5, kpiScore: 100 }) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }
  await t.test('anonymous/invalid/expired tokens cannot read', async () => {
    for (const auth of [undefined, 'invalid', token(7), jwt.sign({ sub: 4, role: 'EMPLOYEE' }, { expiresIn: -1 })]) {
      assert.equal((await request('/my', auth)).status, 401);
    }
    assert.equal(calls.length, 0);
  });
  await t.test('query parameters cannot substitute another employee identity', async () => {
    const a = await request('/my?userId=5&employeeId=5', token(4));
    assert.equal(a.status, 200); assert.equal(a.body.success, true);
    assert.deepEqual(a.body.data.map(row => row.id), [4]);
    assert.equal(a.body.data[0].kpiScore, 90.25);
    const b = await request('/my', token(5)); assert.deepEqual(b.body.data.map(row => row.id), [5]);
    assert.deepEqual((await request('/my', token(6))).body.data, []);
    assert.equal((await request('/my/5', token(4))).status, 404);
  });
  await t.test('employee cannot read manager board or pending roster, nor submit reviews', async () => {
    for (const path of ['/calendar/2026-11', '/pending']) assert.equal((await request(path, token(4))).status, 403);
    assert.equal((await request('', token(4), 'POST')).status, 403);
    for (const id of [2, 3]) assert.equal((await request('/my', token(id))).status, 403);
    assert.equal((await request('/pending', token(4, 'MANAGER'))).status, 403, 'database role overrides stale JWT role');
  });
});
