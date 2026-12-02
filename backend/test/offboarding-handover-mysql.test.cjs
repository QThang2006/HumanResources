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
const { OffboardingController } = require('../dist/modules/offboarding/offboarding.controller');
const { OffboardingService } = require('../dist/modules/offboarding/offboarding.service');
const { N8nService } = require('../dist/modules/core/automation/n8n.service');
const { TransformInterceptor } = require('../dist/common/interceptors/transform.interceptor');

test('SCRUM-31 local MySQL: handover permissions, persistence, concurrency and rollback', {
  skip: process.env.TV4_LOCAL_MYSQL_TEST !== '1', timeout: 120000,
}, async t => {
  const env = require('dotenv').parse(fs.readFileSync(path.resolve(__dirname, '../.env')));
  assert.ok(['127.0.0.1', 'localhost'].includes(env.DB_HOST), 'Only localhost is allowed');
  assert.notEqual(env.DB_USERNAME, 'root', 'Use application credentials');
  const prefix = 'tv4_scrum31_test_' + randomBytes(6).toString('hex') + '_';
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
          assert.ok(names.every(name => /^tv4_scrum31_test_[a-f0-9]{12}_[a-z0-9_]+$/.test(name)));
          await runner.query('SET FOREIGN_KEY_CHECKS=0');
          try { for (const name of names) await runner.query('DROP TABLE IF EXISTS `' + name + '`'); }
          finally { await runner.query('SET FOREIGN_KEY_CHECKS=1'); }
          console.log(`CLEANUP: removed ${names.length} isolated SCRUM-31 tables.`);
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
      TypeOrmModule.forFeature([entities.User, entities.OffboardingCase]), AuthModule],
    controllers: [OffboardingController], providers: [OffboardingService, { provide: N8nService, useValue: { triggerOffboardingApproved: async () => { throw Error('No notifications in handover tests'); } } }],
  }).overrideProvider(ConfigService).useValue({ get: (key, fallback) => key === 'JWT_SECRET' ? secret : fallback }).compile();
  app = module.createNestApplication({ logger: false }); db = app.get(DataSource);
  assert.ok(db.entityMetadatas.every(meta => meta.tableName.startsWith(prefix)));
  baseline = await primaryFingerprint();
  await db.synchronize();
  app.setGlobalPrefix('api'); app.useGlobalInterceptors(new TransformInterceptor());
  await app.listen(0, '127.0.0.1'); const base = await app.getUrl();
  const users = db.getRepository(entities.User), departments = db.getRepository(entities.Department), cases = db.getRepository(entities.OffboardingCase);
  const password = randomBytes(20).toString('hex'), passwordHash = await bcrypt.hash(password, 4);
  const department = await departments.save({ name: 'SCRUM31 QA', code: 'S31_QA' });
  for (const [id, role, fullName] of [[1, 'SUPERADMIN', 'Admin QA'], [2, 'HR', 'HR QA'], [3, 'MANAGER', 'Quản lý QA'], [4, 'EMPLOYEE', 'Nhân viên QA A'], [5, 'EMPLOYEE', 'Nhân viên QA B']]) {
    await users.save({ id, role, fullName, departmentId: department.id, managerId: null,
      email: `scrum31-${id}@example.invalid`, passwordHash, isActive: true });
  }
  const tokens = {};
  async function request(route, actor, method = 'GET', body) {
    const response = await fetch(base + '/api' + route, { method,
      headers: { ...(tokens[actor] ? { Authorization: `Bearer ${tokens[actor]}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }
  for (const id of [1,2,3,4]) {
    const login = await request('/auth/login', null, 'POST', {email:`scrum31-${id}@example.invalid`,password});
    assert.equal(login.status,201); tokens[id]=login.body.data.accessToken;
  }
  const service=app.get(OffboardingService);
  const record=await cases.save({userId:5,approvedById:2,lastWorkingDate:'2099-12-31',status:'IN_PROGRESS',itNotifiedAt:new Date()});
  const route='/offboarding/'+record.id+'/handover';
  await t.test('only HR and SuperAdmin can confirm; email delivery leaves checklist at zero',async()=>{
    const list=await request('/offboarding',2);assert.equal(list.status,200);assert.equal(list.body.data[0].handover.completedCount,0);
    for(const actor of [null,3,4])assert.equal((await request(route,actor,'PATCH',{itHandoverConfirmed:true})).status,actor?403:401);
    const response=await request(route,2,'PATCH',{itHandoverConfirmed:true});assert.equal(response.status,200);
    assert.equal(response.body.data.offboarding.handover.completedCount,1);
    assert.ok((await cases.findOneBy({id:record.id})).itHandoverConfirmedAt);
    assert.equal((await db.getRepository(entities.User).findOneBy({id:5})).isActive,true);
  });
  await t.test('invalid and forged timestamps are rejected; first confirmation survives repeats',async()=>{
    const before=await cases.findOneBy({id:record.id});
    for(const input of [{},{itHandoverConfirmed:false},{itHandoverConfirmedAt:'2000-01-01'},{status:'COMPLETED'},{financeSettled:'true'},{financeSettled:true,unexpected:true}])
      assert.equal((await request(route,2,'PATCH',input)).status,400);
    assert.equal((await request(route,1,'PATCH',{itHandoverConfirmed:true})).status,200);
    const after=await cases.findOneBy({id:record.id});
    assert.equal(after.itHandoverConfirmedAt.toISOString(),before.itHandoverConfirmedAt.toISOString());
    assert.equal(after.updatedAt.toISOString(),before.updatedAt.toISOString());
    assert.equal((await request('/offboarding/999999/handover',2,'PATCH',{financeSettled:true})).status,404);
    assert.equal((await request('/offboarding/not-an-id/handover',2,'PATCH',{financeSettled:true})).status,400);
  });
  await t.test('simultaneous independent confirmations preserve both changes and persist across reload',async()=>{
    const responses=await Promise.all([request(route,1,'PATCH',{financeSettled:true}),request(route,2,'PATCH',{workHandoverConfirmed:true})]);
    assert.deepEqual(responses.map(r=>r.status),[200,200]);
    const saved=await cases.findOneBy({id:record.id});assert.ok(saved.financeSettledAt);assert.ok(saved.workHandoverConfirmedAt);
    const list=(await request('/offboarding',2)).body.data;assert.equal(list.find(r=>r.id===record.id).handover.completedCount,3);
    assert.equal(saved.status,'IN_PROGRESS');assert.equal(saved.finalizedAt,null);
    const callback=await service.recordAutomationResult(record.id,{runId:'scrum31-delivery',itNotified:true,financeNotified:true,employeeNotified:true,telegramNotified:true,status:'SENT'});
    assert.equal(callback.status,'IN_PROGRESS');assert.equal((await service.findAll()).find(r=>r.id===record.id).handover.completedCount,3);
  });
  await t.test('cancelled cases reject; finalized cases can record handover without changing closure',async()=>{
    const cancelled=await cases.save({userId:5,approvedById:2,lastWorkingDate:'2099-12-31',status:'CANCELLED'});
    assert.equal((await request(`/offboarding/${cancelled.id}/handover`,2,'PATCH',{financeSettled:true})).status,400);
    assert.equal((await cases.findOneBy({id:cancelled.id})).financeSettledAt,null);
    const closedAt=new Date('2026-01-01T01:00:00Z');
    const closed=await cases.save({userId:5,approvedById:2,lastWorkingDate:'2026-01-01',status:'COMPLETED',finalizedAt:closedAt});
    assert.equal((await request(`/offboarding/${closed.id}/handover`,2,'PATCH',{financeSettled:true})).status,200);
    const saved=await cases.findOneBy({id:closed.id});assert.equal(saved.status,'COMPLETED');assert.equal(saved.finalizedAt.toISOString(),closedAt.toISOString());
  });
  await t.test('write failure rolls back the batch; SCRUM-17 closure still works independently',async()=>{
    const target=await cases.save({userId:5,approvedById:2,lastWorkingDate:service.vietnamDateKey(new Date()),status:'IN_PROGRESS'});
    const {Repository}=require('typeorm'),original=Repository.prototype.save;
    Repository.prototype.save=function(...args){if(this.target===entities.OffboardingCase)throw Error('Intentional isolated rollback');return original.apply(this,args);};
    try { assert.equal((await request(`/offboarding/${target.id}/handover`,2,'PATCH',{itHandoverConfirmed:true,financeSettled:true})).status,500); }
    finally { Repository.prototype.save=original; }
    const fresh=await cases.findOneBy({id:target.id});assert.equal(fresh.itHandoverConfirmedAt,null);assert.equal(fresh.financeSettledAt,null);
    const finalized=await service.finalize(target.id);assert.equal(finalized.offboarding.status,'COMPLETED');assert.equal(finalized.offboarding.handover.completedCount,0);
    assert.equal((await db.getRepository(entities.User).findOneBy({id:5})).isActive,false);
  });
  await t.test('migration adds nullable handover fields without inferring completion from old delivery data',async()=>{
    const table=cases.metadata.tableName;
    assert.match(table,/^tv4_scrum31_test_[a-f0-9]{12}_offboarding_cases$/);
    const old=await db.query('SELECT id,status,finalized_at,it_notified_at FROM `'+table+'` ORDER BY id');
    await db.query('ALTER TABLE `'+table+'` DROP COLUMN it_handover_confirmed_at, DROP COLUMN finance_settled_at, DROP COLUMN work_handover_confirmed_at');
    const migration=fs.readFileSync(path.resolve(__dirname,'../migrations/20261201_tv4_offboarding_handover.sql'),'utf8');
    assert.equal((migration.match(/ALTER TABLE offboarding_cases/g)||[]).length,1);
    await db.query(migration.replace('ALTER TABLE offboarding_cases','ALTER TABLE `'+table+'`'));
    const fresh=await db.query('SELECT id,status,finalized_at,it_notified_at FROM `'+table+'` ORDER BY id');
    assert.deepEqual(fresh,old);
    const rows=await db.query('SELECT it_handover_confirmed_at,finance_settled_at,work_handover_confirmed_at FROM `'+table+'`');
    assert.ok(rows.length>0);assert.ok(rows.every(row=>Object.values(row).every(value=>value===null)));
  });
});
