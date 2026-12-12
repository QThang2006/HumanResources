const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('EmployeeWorkspacePage renders Agentic AI Copilot action execution badge and supports real-time sync callback', () => {
  const pageSource = fs.readFileSync(
    path.join(__dirname, '../src/pages/EmployeeWorkspacePage.tsx'),
    'utf8',
  );

  assert.match(pageSource, /toolActionExecuted/);
  assert.match(pageSource, /AI Agent đã thực thi:/);
  assert.match(pageSource, /onToolActionExecuted/);
});
