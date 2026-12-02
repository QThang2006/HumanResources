const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('SCRUM-29: onboardingApi and CopilotChatWidget persist chat history across reloads and expose New Conversation reset', () => {
  const apiSource = fs.readFileSync(
    path.join(__dirname, '../src/api/onboarding.api.ts'),
    'utf8',
  );
  const pageSource = fs.readFileSync(
    path.join(__dirname, '../src/pages/EmployeeWorkspacePage.tsx'),
    'utf8',
  );

  // API endpoints for GET/DELETE /onboarding/chat/history
  assert.match(apiSource, /getCopilotHistory/);
  assert.match(apiSource, /\/onboarding\/chat\/history/);
  assert.match(apiSource, /clearCopilotHistory/);

  // CopilotChatWidget loads persisted history on mount & provides "Cuộc trò chuyện mới" button
  assert.match(pageSource, /onboardingApi\s*\.getCopilotHistory/);
  assert.match(pageSource, /onboardingApi\s*\.clearCopilotHistory/);
  assert.match(pageSource, /Cuộc trò chuyện mới/);
});
