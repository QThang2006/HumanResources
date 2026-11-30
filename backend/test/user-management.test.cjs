require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { ConfigService } = require('@nestjs/config');
const bcrypt = require('bcrypt');
const { Test } = require('@nestjs/testing');
const { TypeOrmModule } = require('@nestjs/typeorm');
const { ConfigModule } = require('@nestjs/config');
const { DataSource, Repository } = require('typeorm');
const entities = require('../dist/entities');
const { InterviewDelivery } = require('../dist/modules/applications/interview-delivery.entity');
const { UsersModule } = require('../dist/modules/users/users.module');
const { AuthModule } = require('../dist/modules/auth/auth.module');
const { N8nService } = require('../dist/modules/core/automation/n8n.service');
const { TransformInterceptor } = require('../dist/common/interceptors/transform.interceptor');

test('TV4 account management with isolated database and real authenticated HTTP', { timeout: 60000, skip: process.env.TV4_LOCAL_MYSQL_TEST !== '1' }, async t => {
  const env = require('dotenv').parse(fs.readFileSync(path.resolve(__dirname, '../.env')));
  assert.ok(['localhost', '127.0.0.1'].includes(env.DB_HOST));
  assert.notEqual(env.DB_USERNAME, 'root', 'Use the normal application database account.');
  const prefix = 'tv4_users_test_' + randomBytes(6).toString('hex') + '_';
  const secret = randomBytes(32).toString('hex');
  let app, db;
  t.after(async () => {
    if (db?.isInitialized) {
      const runner = db.createQueryRunner(); await runner.connect();
      try {
        const tables = await runner.query('SELECT table_name AS name FROM information_schema.tables WHERE table_schema=DATABASE()');
        const names = tables.map(row => row.name).filter(name => name.startsWith(prefix));
        assert.ok(names.every(name => /^tv4_users_test_[a-f0-9]{12}_[a-z0-9_]+$/.test(name)));
        await runner.query('SET FOREIGN_KEY_CHECKS=0');
        try { for (const name of names) await runner.query('DROP TABLE IF EXISTS `' + name + '`'); }
        finally { await runner.query('SET FOREIGN_KEY_CHECKS=1'); }
        console.log('CLEANUP: removed ' + names.length + ' isolated user-management tables.');
      } finally { await runner.release(); }
    }
    if (app) await app.close();
  });
  const module = await Test.createTestingModule({ imports: [
    ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
    TypeOrmModule.forRoot({ type: 'mysql', host: '127.0.0.1', port: Number(env.DB_PORT || 3306), username: env.DB_USERNAME, password: env.DB_PASSWORD, database: env.DB_DATABASE, entityPrefix: prefix,
      entities: [...Object.values(entities).filter(value => typeof value === 'function'), InterviewDelivery], synchronize: false, logging: false }),
    AuthModule, UsersModule,
  ] }).overrideProvider(ConfigService).useValue({ get: (key, fallback) => key === 'JWT_SECRET' ? secret : fallback }).overrideProvider(N8nService).useValue({}).compile();
  app = module.createNestApplication({ logger: false });
  db = app.get(DataSource);
  assert.ok(db.entityMetadatas.every(metadata => metadata.tableName.startsWith(prefix)));
  await db.synchronize();
  app.setGlobalPrefix('api');
  app.useGlobalInterceptors(new TransformInterceptor());
  await app.listen(0, '127.0.0.1');
  const users = db.getRepository(entities.User);
  const departments = db.getRepository(entities.Department);
  const deptA = await departments.save({ name: 'Phòng kiểm thử A', code: 'USER_A' });
  const deptB = await departments.save({ name: 'Phòng kiểm thử B', code: 'USER_B' });
  const password = randomBytes(18).toString('hex');
  const passwordHash = await bcrypt.hash(password, 4);
  const actors = {};
  for (const [name, role] of Object.entries({ admin: 'SUPERADMIN', hr: 'HR', manager: 'MANAGER', employee: 'EMPLOYEE', target: 'EMPLOYEE' })) {
    actors[name] = await users.save({ email: `${name}@example.invalid`, fullName: `Kiểm thử ${name}`, passwordHash, role, isActive: true, departmentId: deptA.id, jobTitle: 'Kỹ sư' });
  }
  const tokens = {};
  const base = await app.getUrl() + '/api';
  async function request(path, method = 'GET', body, actor = 'admin') {
    const response = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(tokens[actor] ? { Authorization: 'Bearer ' + tokens[actor] } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = await response.json();
    return { status: response.status, data: json.data ?? json };
  }
  for (const [name, actor] of Object.entries(actors)) {
    const login = await request('/auth/login', 'POST', { email: actor.email, password }, null);
    assert.equal(login.status, 201);
    tokens[name] = login.data.accessToken;
  }
  const targetPath = `/users/${actors.target.id}`;

  await t.test('only Super Admin can mutate accounts; HR retains read access', async () => {
    assert.equal((await request('/users', 'GET', undefined, 'hr')).status, 200);
    for (const actor of [null, 'hr', 'manager', 'employee']) {
      const expected = actor ? 403 : 401;
      assert.equal((await request(targetPath, 'PATCH', { jobTitle: 'Không lưu' }, actor)).status, expected);
      assert.equal((await request(targetPath + '/role', 'PATCH', { role: 'HR' }, actor)).status, expected);
      assert.equal((await request(targetPath, 'DELETE', undefined, actor)).status, expected);
    }
  });
  await t.test('one request updates the intended fields and rejects invalid data without partial writes', async () => {
    const result = await request(targetPath, 'PATCH', { departmentId: deptB.id, jobTitle: '  Kỹ sư chính  ', role: 'MANAGER' });
    assert.equal(result.status, 200);
    let saved = await users.findOneBy({ id: actors.target.id });
    assert.equal(saved.departmentId, deptB.id);
    assert.equal(saved.jobTitle, 'Kỹ sư chính');
    assert.equal(saved.role, 'MANAGER');
    for (const body of [{}, { role: 'OWNER' }, { isActive: 'false' }, { departmentId: '1' }, { departmentId: 0 }, { jobTitle: 123 }, { jobTitle: 'x'.repeat(101) }, { email: 'changed@example.invalid' }, { managerId: '3' }, { managerId: 0 }, { managerId: actors.target.id }, { departmentId: deptA.id, role: 'NO_ROLE' }]) {
      assert.equal((await request(targetPath, 'PATCH', body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await request(targetPath + '/role', 'PATCH', { role: 'OWNER' })).status, 400);
    saved = await users.findOneBy({ id: actors.target.id });
    assert.equal(saved.departmentId, deptB.id);
    assert.equal(saved.role, 'MANAGER');
    assert.equal(saved.isActive, true);
    assert.equal((await request(targetPath, 'PATCH', { departmentId: 999999 })).status, 404);
  });
  await t.test('root identity and the current administrator cannot be disabled, downgraded or deleted', async () => {
    assert.equal((await request('/users/1', 'PATCH', { isActive: false })).status, 400);
    assert.equal((await request('/users/1', 'PATCH', { role: 'EMPLOYEE' })).status, 400);
    assert.equal((await request('/users/1', 'DELETE')).status, 400);
    assert.equal((await request(targetPath, 'PATCH', { role: 'SUPERADMIN' })).status, 400);
  });
  await t.test('old JWT uses the current role and disabling immediately rejects protected requests and login', async () => {
    assert.equal((await request('/users', 'GET', undefined, 'target')).status, 200); // The prior test promoted target to MANAGER; main grants read access.
    assert.equal((await request(targetPath, 'PATCH', { role: 'HR' })).status, 200);
    assert.equal((await request('/users', 'GET', undefined, 'target')).status, 200);
    assert.equal((await request(targetPath, 'PATCH', { role: 'EMPLOYEE' })).status, 200);
    assert.equal((await request('/users', 'GET', undefined, 'target')).status, 403);
    assert.equal((await request(targetPath, 'PATCH', { isActive: false })).status, 200);
    assert.equal((await request('/auth/profile', 'GET', undefined, 'target')).status, 401);
    const login = await request('/auth/login', 'POST', { email: actors.target.email, password }, null);
    assert.equal(login.status, 401);
    assert.equal((await request(targetPath, 'PATCH', { isActive: true })).status, 200);
    assert.equal((await request('/auth/profile', 'GET', undefined, 'target')).status, 200);
  });
  await t.test('deletion requires disabled status and preserves cascade-linked learning history', async () => {
    assert.equal((await request(targetPath, 'DELETE')).status, 400);
    const course = await db.getRepository(entities.TrainingCourse).save({ title: 'Lịch sử cần giữ', type: 'SOFT_SKILL', skillsProvided: ['Excel'], durationHours: 2 });
    const learning = await db.getRepository(entities.EmployeeTraining).save({ userId: actors.target.id, courseId: course.id, progressPercent: 75, status: 'IN_PROGRESS' });
    const before = JSON.stringify(await db.getRepository(entities.EmployeeTraining).findOneBy({ id: learning.id }));
    assert.equal((await request(targetPath, 'PATCH', { isActive: false })).status, 200);
    assert.equal((await request(targetPath, 'DELETE')).status, 409);
    assert.equal(JSON.stringify(await db.getRepository(entities.EmployeeTraining).findOneBy({ id: learning.id })), before);
    assert.ok(await users.findOneBy({ id: actors.target.id }));
  });
  await t.test('deletion also preserves SET NULL links to a manager and department owner', async () => {
    const manager = await users.save({ email: 'linked-manager@example.invalid', fullName: 'Quản lý có liên kết', passwordHash, role: 'MANAGER', isActive: false });
    await users.update(actors.employee.id, { managerId: manager.id });
    assert.equal((await request(`/users/${manager.id}`, 'DELETE')).status, 409);
    assert.equal((await users.findOneBy({ id: actors.employee.id })).managerId, manager.id);
    await users.update(actors.employee.id, { managerId: null });
    await departments.update(deptB.id, { managerId: manager.id });
    assert.equal((await request(`/users/${manager.id}`, 'DELETE')).status, 409);
    assert.equal((await departments.findOneBy({ id: deptB.id })).managerId, manager.id);
  });
  await t.test('an unused disabled account can be deleted without changing other accounts', async () => {
    const empty = await users.save({ email: 'unused@example.invalid', fullName: 'Tài khoản tạo nhầm', passwordHash, role: 'EMPLOYEE', isActive: false });
    const snapshot = JSON.stringify(await users.find({ order: { id: 'ASC' } }));
    assert.equal((await request(`/users/${empty.id}`, 'DELETE')).status, 200);
    assert.equal(await users.findOneBy({ id: empty.id }), null);
    const expected = JSON.parse(snapshot).filter(user => user.id !== empty.id);
    assert.deepEqual(JSON.parse(JSON.stringify(await users.find({ order: { id: 'ASC' } }))), expected);
  });
  // SCRUM-20: the same protected HTTP routes, using only the prefixed fixture tables.
  let managerB, worker, sequence = 0;
  const create = (patch = {}) => request('/users', 'POST', {
    fullName: 'Manager sync QA', email: `manager-sync-${++sequence}@example.invalid`, password,
    role: 'EMPLOYEE', jobTitle: 'Specialist', departmentId: deptA.id, ...patch,
  });
  await t.test('SCRUM-20 creates with department head or explicit override; reads expose IDs without password hashes', async () => {
    managerB = await users.save({ email: 'head-b@example.invalid', fullName: 'Head B', passwordHash, role: 'MANAGER', isActive: true, departmentId: deptB.id });
    await departments.update(deptA.id, { managerId: actors.manager.id });
    await departments.update(deptB.id, { managerId: managerB.id });
    const defaults = await create(); assert.equal(defaults.status, 201);
    worker = defaults.data.user;
    assert.equal(worker.managerId, actors.manager.id);
    assert.equal(defaults.data.user.passwordHash, undefined);
    const custom = await create({ managerId: managerB.id }); assert.equal(custom.data.user.managerId, managerB.id);
    const none = await create({ managerId: null }); assert.equal(none.data.user.managerId, null);
    const hrDept = await departments.save({ name: 'People QA', code: 'SYNC_HR', managerId: actors.hr.id });
    const hrDefault = await create({ departmentId: hrDept.id }); assert.equal(hrDefault.data.user.managerId, actors.hr.id);
    const roster = await request('/users'); assert.equal(roster.data.find(person => person.id === worker.id).managerId, actors.manager.id);
    assert.ok(!JSON.stringify(roster.data).includes('passwordHash'));
    const lookup = await request('/users/departments'); assert.equal(lookup.data.find(department => department.id === deptB.id).managerId, managerB.id);
  });
  await t.test('SCRUM-20 transfer automatically changes direct manager, while explicit and unrelated updates are respected', async () => {
    const endpoint = `/users/${worker.id}`;
    assert.equal((await request(endpoint, 'PATCH', { departmentId: deptB.id })).status, 200);
    assert.equal((await users.findOneBy({ id: worker.id })).managerId, managerB.id);
    await request(endpoint, 'PATCH', { managerId: actors.hr.id });
    await request(endpoint, 'PATCH', { jobTitle: 'Senior specialist', departmentId: deptB.id });
    assert.equal((await users.findOneBy({ id: worker.id })).managerId, actors.hr.id);
    await request(endpoint, 'PATCH', { departmentId: deptA.id, managerId: managerB.id });
    assert.equal((await users.findOneBy({ id: worker.id })).managerId, managerB.id);
    await request(endpoint, 'PATCH', { departmentId: deptB.id, managerId: null });
    assert.equal((await users.findOneBy({ id: worker.id })).managerId, null);
  });
  await t.test('SCRUM-20 invalid/inactive/self managers reject the entire update; create validation is also enforced', async () => {
    const inactive = await users.save({ email: 'inactive-head@example.invalid', fullName: 'Inactive manager', passwordHash, role: 'MANAGER', isActive: false });
    const snapshot = JSON.stringify(await users.findOneBy({ id: worker.id }));
    for (const managerId of [worker.id, inactive.id, actors.employee.id, actors.admin.id, 999999, '3', 0]) {
      assert.equal((await request(`/users/${worker.id}`, 'PATCH', { departmentId: deptA.id, managerId })).status, 400);
      assert.equal(JSON.stringify(await users.findOneBy({ id: worker.id })), snapshot);
    }
    const before = await users.count(); assert.equal((await create({ managerId: inactive.id })).status, 400); assert.equal(await users.count(), before);
  });
  await t.test('SCRUM-20 deactivation removes leadership; a department with no eligible head clears default reporting', async () => {
    assert.equal((await request(`/users/${managerB.id}`, 'PATCH', { isActive: false })).status, 200);
    assert.equal((await departments.findOneBy({ id: deptB.id })).managerId, null);
    assert.equal((await request(`/users/${worker.id}`, 'PATCH', { departmentId: deptA.id })).status, 200);
    assert.equal((await request(`/users/${worker.id}`, 'PATCH', { departmentId: deptB.id })).status, 200);
    assert.equal((await users.findOneBy({ id: worker.id })).managerId, null);
    assert.equal((await request(`/users/${worker.id}`, 'PATCH', { managerId: managerB.id })).status, 400);
    assert.equal((await request(`/users/${actors.manager.id}/role`, 'PATCH', { role: 'EMPLOYEE' })).status, 200);
    assert.equal((await departments.findOneBy({ id: deptA.id })).managerId, null);
  });
  await t.test('SCRUM-20 a failed user write rolls back removal of department leadership', async () => {
    const head = await users.save({ email: 'atomic-head@example.invalid', fullName: 'Atomic head', passwordHash, role: 'MANAGER', isActive: true, departmentId: deptA.id });
    await departments.update(deptA.id, { managerId: head.id });
    const original = Repository.prototype.save;
    Repository.prototype.save = function(entity, ...args) {
      if (this.target === entities.User && entity.id === head.id && entity.isActive === false) throw Error('Intentional isolated rollback test');
      return original.call(this, entity, ...args);
    };
    try { assert.equal((await request(`/users/${head.id}`, 'PATCH', { isActive: false })).status, 500); }
    finally { Repository.prototype.save = original; }
    assert.equal((await users.findOneBy({ id: head.id })).isActive, true);
    assert.equal((await departments.findOneBy({ id: deptA.id })).managerId, head.id);
  });
  await t.test('SCRUM-20 concurrent transfer and head deactivation stay atomic and clear the head', async () => {
    await request(`/users/${managerB.id}`, 'PATCH', { isActive: true });
    await departments.update(deptB.id, { managerId: managerB.id });
    await request(`/users/${worker.id}`, 'PATCH', { departmentId: deptA.id });
    const results = await Promise.all([
      request(`/users/${worker.id}`, 'PATCH', { departmentId: deptB.id }),
      request(`/users/${managerB.id}`, 'PATCH', { isActive: false }),
    ]);
    assert.deepEqual(results.map(result => result.status), [200, 200]);
    assert.equal((await departments.findOneBy({ id: deptB.id })).managerId, null);
    assert.equal((await users.findOneBy({ id: managerB.id })).isActive, false);
    assert.equal((await users.findOneBy({ id: worker.id })).departmentId, deptB.id);
  });

});
