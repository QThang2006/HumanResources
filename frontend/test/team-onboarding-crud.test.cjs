const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('SCRUM-23: onboardingApi and ManagerTeamOnboardingWidget expose task CRUD and department templates with Enterprise ATS Blue tokens', () => {
  const apiSource = fs.readFileSync(
    path.join(__dirname, '../src/api/onboarding.api.ts'),
    'utf8',
  );
  const widgetSource = fs.readFileSync(
    path.join(__dirname, '../src/features/team-onboarding/ManagerTeamOnboardingWidget.tsx'),
    'utf8',
  );

  // API endpoints wired
  assert.match(apiSource, /createEmployeeTask/);
  assert.match(apiSource, /updateEmployeeTask/);
  assert.match(apiSource, /deleteEmployeeTask/);
  assert.match(apiSource, /getTemplates/);
  assert.match(apiSource, /createTemplate/);
  assert.match(apiSource, /deleteTemplate/);

  // UI supports adding, editing, deleting employee tasks and customizing department templates
  assert.match(widgetSource, /Thêm nhiệm vụ/);
  assert.match(widgetSource, /Chỉnh sửa nhiệm vụ thử việc/);
  assert.match(widgetSource, /Mẫu Checklist Phòng Ban/);
  assert.match(widgetSource, /handleDeleteTask/);
  assert.match(widgetSource, /handleSubmitTaskForm/);

  // Enterprise ATS Blue token compliance (AGENTS.md)
  assert.match(widgetSource, /bg-blue-600/);
  assert.doesNotMatch(widgetSource, /\b(?:indigo|purple)-/);
  assert.doesNotMatch(widgetSource, /backdrop-blur/);
});
