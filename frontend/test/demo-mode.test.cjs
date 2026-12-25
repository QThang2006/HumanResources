const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');

const demoModeSource = fs.readFileSync(
  path.join(__dirname, '../src/utils/demo-mode.ts'),
  'utf8',
);
// Replace import.meta.env for CommonJS test harness
const sanitizedSource = demoModeSource.replace(
  /import\.meta\.env\?\.VITE_DEMO_MODE/g,
  'process.env.VITE_DEMO_MODE',
);
const compiled = ts.transpileModule(sanitizedSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const demoMod = {};
new vm.Script('(function(exports) {\n' + compiled.outputText + '\n})').runInThisContext()(demoMod);

test('[SCRUM-18] parseDemoModeFlag chỉ bật Demo khi VITE_DEMO_MODE=true và ẩn hoàn toàn khi false/rỗng', () => {
  assert.equal(demoMod.parseDemoModeFlag('true'), true);
  assert.equal(demoMod.parseDemoModeFlag('  TRUE  '), true);
  assert.equal(demoMod.parseDemoModeFlag('false'), false);
  assert.equal(demoMod.parseDemoModeFlag(''), false);
  assert.equal(demoMod.parseDemoModeFlag(undefined), false);
  assert.equal(demoMod.parseDemoModeFlag(null), false);
});

test('[SCRUM-18] DEMO_ACCOUNTS chuẩn hóa đủ 4 vai trò RBAC và đường dẫn đích tương ứng', () => {
  assert.equal(demoMod.DEMO_ACCOUNTS.length, 4);
  const roles = demoMod.DEMO_ACCOUNTS.map((a) => a.role);
  assert.deepEqual(roles, ['SUPERADMIN', 'HR', 'MANAGER', 'EMPLOYEE']);

  assert.equal(demoMod.getDemoAccountByRole('SUPERADMIN').email, 'superadmin@company.com');
  assert.equal(demoMod.getDemoAccountByRole('HR').email, 'hr@company.com');
  assert.equal(demoMod.getDemoAccountByRole('MANAGER').email, 'manager@company.com');
  assert.equal(demoMod.getDemoAccountByRole('EMPLOYEE').email, 'employee@company.com');

  assert.equal(demoMod.getDefaultRouteForRole('SUPERADMIN'), '/admin/settings');
  assert.equal(demoMod.getDefaultRouteForRole('HR'), '/admin/recruitment');
  assert.equal(demoMod.getDefaultRouteForRole('MANAGER'), '/admin/recruitment');
  assert.equal(demoMod.getDefaultRouteForRole('EMPLOYEE'), '/employee/workspace');
});

test('[SCRUM-18] LoginPage và Navbar chỉ hiện UI Demo khi isDemoModeEnabled()=true và tuân thủ Enterprise ATS Blue', () => {
  const loginSrc = fs.readFileSync(path.join(__dirname, '../src/pages/LoginPage.tsx'), 'utf8');
  const navbarSrc = fs.readFileSync(path.join(__dirname, '../src/components/Navbar.tsx'), 'utf8');

  assert.match(loginSrc, /isDemoModeEnabled\(\)/);
  assert.match(loginSrc, /\{demoMode && \(/);
  assert.doesNotMatch(loginSrc, /authApi\.unblockIp/);
  assert.doesNotMatch(loginSrc, /\b(?:indigo|purple)-/);
  assert.doesNotMatch(loginSrc, /backdrop-blur/);

  assert.match(navbarSrc, /isDemoModeEnabled\(\)/);
  assert.match(navbarSrc, /Chuyển vai Demo/);
  assert.match(navbarSrc, /switchDemoRole/);
  assert.doesNotMatch(navbarSrc, /\b(?:indigo|purple)-/);
  assert.doesNotMatch(navbarSrc, /backdrop-blur/);
});
