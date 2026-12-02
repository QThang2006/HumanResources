const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const root = path.resolve(__dirname, '../src');
function load(file, mocks = {}) {
  const filename = path.join(root, file), m = new Module(filename, module);
  m.filename = filename; m.paths = Module._nodeModulePaths(path.dirname(filename));
  const original = m.require.bind(m);
  m.require = name => name.endsWith('.css') ? {} : Object.hasOwn(mocks, name) ? mocks[name] : original(name);
  m._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, filename);
  return m.exports;
}
const helpers = load('components/user-management.ts');
const users = [
  { id: 1, fullName: 'Protected root', role: 'SUPERADMIN', isActive: true },
  { id: 2, fullName: 'HR head', role: 'HR', isActive: true },
  { id: 3, fullName: 'Operations manager', role: 'MANAGER', isActive: true },
  { id: 4, fullName: 'Employee', role: 'EMPLOYEE', isActive: true, departmentId: 1, managerId: 3, jobTitle: 'Specialist', email: 'person@example.invalid' },
  { id: 5, fullName: 'Engineering manager', role: 'MANAGER', isActive: true },
  { id: 6, fullName: 'Inactive manager', role: 'MANAGER', isActive: false },
];
const departments = [{ id: 1, name: 'Operations', managerId: 3 }, { id: 2, name: 'Engineering', managerId: 5 }, { id: 3, name: 'People', managerId: 2 }, { id: 4, name: 'No head', managerId: null }];
const person = users[3];

test('manager choices include active Manager/HR, exclude self, root, Employee and inactive people', () => {
  assert.deepEqual(helpers.availableManagers(users).map(user => user.id), [2, 3, 5]);
  assert.deepEqual(helpers.availableManagers(users, 3).map(user => user.id), [2, 5]);
  assert.equal(helpers.defaultManagerId('1', departments, users), 3);
  assert.equal(helpers.defaultManagerId('3', departments, users), 2);
  assert.equal(helpers.defaultManagerId('1', departments, users, 3), null);
  assert.equal(helpers.defaultManagerId('4', departments, users), null);
});

test('AUTO on transfer leaves manager selection to the server; explicit selection or NONE overrides it', () => {
  assert.deepEqual(helpers.managerDraftPatch('AUTO', person, '2', departments, users), {});
  assert.deepEqual(helpers.managerDraftPatch('3', person, '2', departments, users), { managerId: 3 });
  assert.deepEqual(helpers.managerDraftPatch('NONE', person, '2', departments, users), { managerId: null });
});

test('unchanged selections stay untouched; choosing automatic on the same department can reset a custom manager', () => {
  assert.deepEqual(helpers.managerDraftPatch('3', person, '1', departments, users), {});
  assert.deepEqual(helpers.managerDraftPatch('AUTO', person, '1', departments, users), {});
  assert.deepEqual(helpers.managerDraftPatch('AUTO', { ...person, managerId: 5 }, '1', departments, users), { managerId: 3 });
  assert.deepEqual(helpers.managerDraftPatch('NONE', { ...person, managerId: null }, '1', departments, users), {});
});

function renderDrawer(user = person, states = {}) {
  let index = 0;
  const { UserDetailsDrawer } = load('components/UserDetailsDrawer.tsx', {
    react: { ...React, useState: initial => React.useState(Object.hasOwn(states, index) ? states[index++] : (index++, initial)) },
    './user-management': helpers,
    './common': { Badge: ({ children }) => React.createElement('span', null, children) },
  });
  return renderToStaticMarkup(React.createElement(UserDetailsDrawer, { user, currentUserId: 1, users, departments, busy: false, error: '', onClose() {}, onSave() {}, onDelete() {} }));
}

test('drawer displays direct manager controls, retains a stale manager for review and hides self from choices', () => {
  const html = renderDrawer(); assert.match(html, /Quản lý trực tiếp/); assert.match(html, /Engineering manager/); assert.doesNotMatch(html, /Inactive manager/);
  assert.match(renderDrawer({ ...person, managerId: 6 }), /Inactive manager.*Không còn đủ điều kiện/);
  const own = renderDrawer({ ...users[2], email: 'manager@example.invalid', departmentId: 1 });
  const managerSelect = own.match(/<select[^>]*aria-describedby="user-manager-help"[^>]*>[\s\S]*?<\/select>/)[0];
  assert.doesNotMatch(managerSelect, /value="3"/);
});

test('confirmation warns when deactivating a head and includes direct-manager changes', () => {
  const head = { ...users[2], departmentId: 1, email: 'head@example.invalid' };
  const warning = renderDrawer(head, { 3: false, 4: 'confirm' });
  assert.match(warning, /gỡ người này khỏi vị trí trưởng phòng/); assert.match(warning, /Operations/);
  const changed = renderDrawer(person, { 4: 'confirm', 8: '5' });
  assert.match(changed, /Quản lý trực tiếp/); assert.match(changed, /Operations manager.*Engineering manager/);
});

function handler(name, context) {
  const source = fs.readFileSync(path.join(root, 'components/UserManagementPanel.tsx'), 'utf8');
  let expression;
  function visit(node) { if (ts.isVariableDeclaration(node) && node.name.getText() === name) expression = node.initializer.getText(); ts.forEachChild(node, visit); }
  visit(ts.createSourceFile('panel.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX));
  assert.ok(expression);
  return vm.runInNewContext('(function(){' + ts.transpileModule('const run=' + expression, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText + ';return run;})()', context);
}

test('create payload distinguishes automatic, explicit manager and explicitly no manager', async () => {
  for (const [managerChoice, expected] of [['AUTO', undefined], ['5', 5], ['NONE', null]]) {
    let sent;
    const context = { newUserForm: { fullName: 'New employee', email: 'new@example.invalid', password: 'OnlyForLocalQA', phone: '', jobTitle: 'Specialist', departmentId: '2', role: 'EMPLOYEE', managerChoice },
      showToast() {}, setCreatingUser() {}, setUsers() {}, resetCreateUserForm() {}, setShowCreateUserModal() {}, usersApi: { createUser: async input => { sent = input; return { user: { id: 11 } }; } } };
    await handler('handleCreateUser', context)(); assert.equal(sent.managerId, expected); assert.equal(Object.hasOwn(sent, 'managerId'), managerChoice !== 'AUTO');
  }
});

test('saving refreshes canonical users/departments instead of retaining a stale optimistic manager', async () => {
  const calls = [], context = { selectedUser: person, updatingId: null, setUpdatingId() {}, setDetailError() {}, setSelectedUser() {}, showToast() {},
    usersApi: { updateUser: async (id, payload) => { calls.push(['save', id, payload.departmentId]); return { message: 'Saved' }; } }, fetchUsers: async () => calls.push(['reload']) };
  await handler('handleSaveUser', context)({ departmentId: 2 });
  assert.deepEqual(calls, [['save', 4, 2], ['reload']]);
});
