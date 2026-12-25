require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { QueryFailedError } = require('typeorm');
const { UsersService } = require('../dist/modules/users/users.service');
const { User, Department } = require('../dist/entities');
const { validateUserAccountUpdate } = require('../dist/modules/users/user-account-update');

function fixture() {
  let state = {
    users: [
      { id: 1, role: 'SUPERADMIN', isActive: true }, { id: 2, role: 'HR', isActive: true },
      { id: 3, role: 'MANAGER', isActive: true }, { id: 4, role: 'EMPLOYEE', isActive: true, managerId: 3 },
      { id: 5, role: 'MANAGER', isActive: true }, { id: 6, role: 'MANAGER', isActive: false },
      { id: 7, role: 'EMPLOYEE', isActive: true },
    ].map(user => ({ departmentId: 1, managerId: null, email: `qa${user.id}@example.invalid`, fullName: `QA ${user.id}`, jobTitle: 'Specialist', ...user })),
    departments: [
      { id: 1, name: 'Operations', managerId: 3 }, { id: 2, name: 'Engineering', managerId: 5 },
      { id: 3, name: 'People', managerId: 2 }, { id: 4, name: 'No head', managerId: null },
      { id: 5, name: 'Inactive head', managerId: 6 }, { id: 6, name: 'Invalid head', managerId: 7 },
    ],
  };
  let attempts = 0, writes = 0;
  const fail = { save: false, department: false, deadlocks: 0 };
  const matches = (row, where) => Object.entries(where || {}).every(([key, value]) => row[key] === value);
  const repositories = new Map();
  const manager = {
    getRepository: entity => repositories.get(entity),
    async transaction(action) {
      attempts++;
      const before = structuredClone(state), previousWrites = writes;
      try {
        if (fail.deadlocks > 0) { fail.deadlocks--; throw new QueryFailedError('QA', [], { code: 'ER_LOCK_DEADLOCK' }); }
        return await action(manager);
      } catch (error) { state = before; writes = previousWrites; throw error; }
    },
  };
  for (const [entity, key] of [[User, 'users'], [Department, 'departments']]) {
    const hydrate = row => row ? { ...row, ...(entity === User ? { department: state.departments.find(department => department.id === row.departmentId) } : {}) } : null;
    repositories.set(entity, {
      manager,
      async find({ where } = {}) { return state[key].filter(row => matches(row, where)).map(hydrate); },
      async findOne({ where, relations }) {
        const found = state[key].find(row => matches(row, where));
        if (!found) return null;
        return relations ? hydrate(found) : { ...found };
      },
      create: data => ({ ...data }),
      async save(row) {
        if (fail.save) throw Error('QA user save failure');
        writes++;
        const saved = { ...row, id: row.id || Math.max(0, ...state[key].map(value => value.id)) + 1 };
        const index = state[key].findIndex(value => value.id === saved.id);
        if (index < 0) state[key].push(saved); else state[key][index] = saved;
        return saved;
      },
      async update(where, patch) {
        if (fail.department) throw Error('QA department failure');
        for (const row of state[key]) if (matches(row, typeof where === 'number' ? { id: where } : where)) Object.assign(row, patch);
      },
    });
  }
  return {
    service: new UsersService(repositories.get(User), repositories.get(Department)), fail,
    get state() { return state; }, get attempts() { return attempts; }, get writes() { return writes; },
  };
}
const input = (patch = {}) => ({ fullName: 'New employee', email: 'new@example.invalid', password: 'OnlyForLocalQA', departmentId: 1, jobTitle: 'Specialist', role: 'EMPLOYEE', ...patch });
const rejects400 = action => assert.rejects(action, error => error.getStatus?.() === 400);

test('create assigns the active head, including an HR head; absent/inactive/invalid heads yield no direct manager', async () => {
  for (const [departmentId, managerId] of [[1, 3], [2, 5], [3, 2], [4, null], [5, null], [6, null]]) {
    const f = fixture(), response = await f.service.createUser(input({ departmentId }));
    assert.equal(response.user.managerId, managerId); assert.equal(f.state.users.at(-1).managerId, managerId);
    assert.equal(response.user.passwordHash, undefined);
  }
});

test('create respects an explicit cross-department manager and explicit null', async () => {
  for (const managerId of [5, null]) {
    const f = fixture(); assert.equal((await f.service.createUser(input({ managerId }))).user.managerId, managerId);
  }
  const f = fixture(); assert.equal((await f.service.createUser(input({ departmentId: undefined, role: 'HR', managerId: 3 }))).user.managerId, 3);
});

test('invalid or self manager IDs are rejected without modifying the user or department', async () => {
  for (const managerId of [0, -1, '3', undefined, 4, 6, 7, 1, 999]) {
    const f = fixture(), before = structuredClone(f.state);
    await rejects400(() => f.service.updateUser(4, { departmentId: 2, managerId }, 1));
    assert.deepEqual(f.state, before);
  }
  for (const managerId of [0, '3', undefined, 6, 7, 1, 999]) {
    const f = fixture(); await rejects400(() => f.service.createUser(input({ managerId }))); assert.equal(f.state.users.length, 7);
  }
});

test('moving department defaults to its new head and unrelated edits preserve a manually selected manager', async () => {
  const f = fixture(); await f.service.updateUser(4, { departmentId: 2 }, 1);
  assert.equal(f.state.users[3].managerId, 5); assert.equal(f.state.users[3].departmentId, 2);
  await f.service.updateUser(4, { managerId: 2 }, 1);
  await f.service.updateUser(4, { jobTitle: 'Senior specialist', departmentId: 2 }, 1);
  assert.equal(f.state.users[3].managerId, 2);
});

test('explicit manager or no-manager overrides department defaults; a head is never assigned to themselves', async () => {
  const f = fixture(); await f.service.updateUser(4, { departmentId: 2, managerId: 3 }, 1); assert.equal(f.state.users[3].managerId, 3);
  await f.service.updateUser(4, { departmentId: 3, managerId: null }, 1); assert.equal(f.state.users[3].managerId, null);
  f.state.departments[1].managerId = 3;
  await f.service.updateUser(3, { departmentId: 2 }, 1); assert.equal(f.state.users[2].managerId, null);
});

test('moving into a department with no eligible head clears the previous direct manager', async () => {
  for (const departmentId of [4, 5, 6]) {
    const f = fixture(); await f.service.updateUser(4, { departmentId }, 1); assert.equal(f.state.users[3].managerId, null);
  }
});

test('disabling a head clears every department owned by them without deleting reporting history', async () => {
  const f = fixture(); f.state.departments[1].managerId = 3;
  await f.service.updateUser(3, { isActive: false }, 1);
  assert.equal(f.state.users[2].isActive, false); assert.ok(f.state.departments.every(department => department.managerId !== 3));
  assert.equal(f.state.users[3].managerId, 3);
});

test('both update routes clear leadership on demotion; promotion retains a valid HR department head', async () => {
  for (const method of ['updateUser', 'updateRole']) {
    const f = fixture(); await f.service[method](3, method === 'updateRole' ? 'EMPLOYEE' : { role: 'EMPLOYEE' }, 1);
    assert.equal(f.state.departments[0].managerId, null); assert.equal(f.state.users[2].role, 'EMPLOYEE');
  }
  const f = fixture(); await f.service.updateUser(3, { role: 'HR' }, 1); assert.equal(f.state.departments[0].managerId, 3);
  await f.service.updateUser(2, { role: 'MANAGER' }, 1); assert.equal(f.state.departments[2].managerId, null);
});

test('account and department writes roll back together if either repository fails', async () => {
  for (const failure of ['save', 'department']) {
    const f = fixture(), before = structuredClone(f.state); f.fail[failure] = true;
    await assert.rejects(() => f.service.updateUser(3, { isActive: false, departmentId: 2 }, 1));
    assert.deepEqual(f.state, before);
  }
});

test('only rolled-back deadlocks are retried and retries are bounded', async () => {
  const f = fixture(); f.fail.deadlocks = 1; await f.service.updateUser(4, { managerId: 5 }, 1);
  assert.equal(f.attempts, 2); assert.equal(f.writes, 1);
  const stopped = fixture(); stopped.fail.deadlocks = 9;
  await assert.rejects(() => stopped.service.updateUser(4, { managerId: 5 }, 1)); assert.equal(stopped.attempts, 3); assert.equal(stopped.writes, 0);
  const other = fixture(); other.fail.save = true; await assert.rejects(() => other.service.updateUser(4, { managerId: 5 }, 1)); assert.equal(other.attempts, 1);
});

test('nullable optional manager is validated while root/self access protections stay intact', async () => {
  assert.doesNotThrow(() => validateUserAccountUpdate({ managerId: null }));
  assert.doesNotThrow(() => validateUserAccountUpdate({ managerId: 3 }));
  for (const managerId of [0, -1, '3', true, [], undefined]) assert.throws(() => validateUserAccountUpdate({ managerId }));
  const f = fixture(); await rejects400(() => f.service.updateUser(1, { role: 'HR' }, 99));
  await rejects400(() => f.service.updateUser(1, { isActive: false }, 99));
  await rejects400(() => f.service.updateUser(3, { isActive: false }, 3));
  await rejects400(() => f.service.updateUser(3, { role: 'SUPERADMIN' }, 1));
});
