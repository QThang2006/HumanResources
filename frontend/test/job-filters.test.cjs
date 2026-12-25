const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadTsModule(relPath, mocks = {}) {
  const source = fs.readFileSync(path.join(__dirname, '..', relPath), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  const req = (id) => {
    if (id in mocks) return mocks[id];
    throw new Error('Unexpected require: ' + id);
  };
  new vm.Script('(function(exports, require, module) {\n' + compiled.outputText + '\n})').runInThisContext()(
    mod.exports,
    req,
    mod,
  );
  return mod.exports;
}

const deadlineHelper = loadTsModule('src/features/recruitment/job-deadline.ts');
const jobFilters = loadTsModule('src/features/recruitment/job-filters.ts', {
  './job-deadline': deadlineHelper,
});

const sampleJobs = [
  {
    id: 1,
    title: 'Backend NodeJS Engineer',
    departmentId: 1,
    departmentName: 'Kỹ thuật',
    location: 'TP.HCM',
    status: 'OPEN',
    applicationCount: 5,
    hiredCount: 0,
    headcount: 2,
    deadline: '2099-05-10',
  },
  {
    id: 2,
    title: 'Accountant Specialist',
    departmentId: 2,
    departmentName: 'Tài chính',
    location: 'Hà Nội',
    status: 'OPEN',
    applicationCount: 0,
    hiredCount: 1,
    headcount: 1,
    deadline: '2020-01-01',
  },
  {
    id: 3,
    title: 'Frontend React Developer',
    departmentId: 1,
    departmentName: 'Kỹ thuật',
    location: 'Đà Nẵng',
    status: 'CLOSED',
    applicationCount: 9,
    hiredCount: 2,
    headcount: 2,
    deadline: null,
  },
];

test('job filter helpers filter by applicants, hiring quota, and expired deadlines', () => {
  assert.deepEqual(
    jobFilters.applyJobFiltersAndSort(sampleJobs, 'HAS_APPLICANTS', 'NEWEST').map((j) => j.id),
    [1, 3],
  );
  assert.deepEqual(
    jobFilters.applyJobFiltersAndSort(sampleJobs, 'NO_APPLICANTS', 'NEWEST').map((j) => j.id),
    [2],
  );
  assert.deepEqual(
    jobFilters.applyJobFiltersAndSort(sampleJobs, 'OPEN_QUOTA', 'NEWEST').map((j) => j.id),
    [1],
  );
  assert.deepEqual(
    jobFilters.applyJobFiltersAndSort(sampleJobs, 'REACHED_QUOTA', 'NEWEST').map((j) => j.id),
    [2, 3],
  );
  assert.deepEqual(
    jobFilters.applyJobFiltersAndSort(sampleJobs, 'EXPIRED', 'NEWEST').map((j) => j.id),
    [2],
  );
});

test('job filter helpers sort by applicants, nearest deadline, and Vietnamese title', () => {
  assert.deepEqual(
    jobFilters.applyJobFiltersAndSort(sampleJobs, 'ALL', 'MOST_APPLICANTS').map((j) => j.id),
    [3, 1, 2],
  );
  assert.deepEqual(
    jobFilters.applyJobFiltersAndSort(sampleJobs, 'ALL', 'DEADLINE_SOON').map((j) => j.id),
    [2, 1, 3],
  );
  assert.deepEqual(
    jobFilters.applyJobFiltersAndSort(sampleJobs, 'ALL', 'TITLE_ASC').map((j) => j.id),
    [2, 1, 3],
  );
  assert.deepEqual(
    jobFilters.mergeUniqueLocations(['TP.HCM', '  ', 'Remote'], sampleJobs),
    ['Đà Nẵng', 'Hà Nội', 'Remote', 'TP.HCM'],
  );
});

test('RecruitmentAdminPage implements collapsible wider job sidebar, advanced filters, and Enterprise ATS Blue tokens', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../src/pages/RecruitmentAdminPage.tsx'),
    'utf8',
  );
  assert.match(source, /Thu gọn danh sách vị trí/);
  assert.match(source, /Mở danh sách vị trí tuyển dụng/);
  assert.match(source, /Lọc theo phòng ban/);
  assert.match(source, /Lọc theo địa điểm/);
  assert.match(source, /Lọc theo tiến độ tuyển/);
  assert.match(source, /Sắp xếp vị trí tuyển dụng/);
  assert.match(source, /lg:grid-cols-\[320px_minmax\(0,1fr\)\]/);
  assert.doesNotMatch(source, /\b(indigo|purple)-\d+/);
});
