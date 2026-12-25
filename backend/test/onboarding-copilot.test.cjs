const assert = require('node:assert/strict');
const test = require('node:test');
const { OnboardingService } = require('../dist/modules/onboarding/onboarding.service.js');
const { CopilotMessageRole } = require('../dist/entities/copilot-message.entity.js');
const { GeminiService } = require('../dist/modules/core/ai/gemini.service.js');

function createCopilotHarness() {
  const storedMessages = [];
  let nextId = 1;
  const geminiCalls = [];

  const copilotRepo = {
    async find({ where, order, take } = {}) {
      let rows = storedMessages.filter((m) => m.userId === where?.userId);
      if (order?.createdAt === 'DESC') {
        rows = [...rows].sort((a, b) => b.id - a.id);
      } else {
        rows = [...rows].sort((a, b) => a.id - b.id);
      }
      return typeof take === 'number' ? rows.slice(0, take) : rows;
    },
    create: (value) => ({ ...value }),
    async save(items) {
      const arr = Array.isArray(items) ? items : [items];
      const saved = arr.map((item) => {
        const row = {
          id: nextId++,
          createdAt: new Date(Date.now() + nextId * 10),
          ...item,
        };
        storedMessages.push(row);
        return row;
      });
      return Array.isArray(items) ? saved : saved[0];
    },
    async delete({ userId }) {
      const before = storedMessages.length;
      for (let i = storedMessages.length - 1; i >= 0; i--) {
        if (storedMessages[i].userId === userId) storedMessages.splice(i, 1);
      }
      return { affected: before - storedMessages.length };
    },
  };

  const docRepo = {
    async find() {
      return [
        {
          id: 1,
          title: 'Sổ Tay Nhân Viên 2026',
          chunks: [
            {
              id: 10,
              content:
                'Nhân viên chính thức có 12 ngày phép năm. Nhân viên thử việc được hưởng 1 ngày phép/tháng.',
            },
          ],
        },
      ];
    },
  };

  const userRepo = {
    async findOne({ where }) {
      return {
        id: where.id,
        role: 'EMPLOYEE',
        fullName: 'Trần Viết Đạt',
        jobTitle: 'AI Engineer',
        department: { id: 1, name: 'Kỹ Thuật & AI' },
      };
    },
  };

  const vectorService = {
    async generateEmbedding() {
      return [0.1, 0.2, 0.3];
    },
    findSimilar(_embedding, chunks) {
      return chunks.map((chunk) => ({ chunk, similarity: 0.88 }));
    },
  };

  const geminiService = {
    isAvailable: () => true,
    async generateText(prompt, systemInstruction, options) {
      geminiCalls.push({ prompt, systemInstruction, options });
      if (prompt.includes('thử việc thì sao')) {
        return 'Chào bạn Trần Viết Đạt, tiếp nối câu hỏi về ngày phép: trong thời gian thử việc bạn được hưởng 1 ngày phép/tháng.';
      }
      return 'Chào bạn Trần Viết Đạt, nhân viên chính thức có 12 ngày phép năm theo Sổ Tay Nhân Viên 2026.';
    },
  };

  const service = new OnboardingService(
    {},
    {},
    docRepo,
    {},
    {},
    userRepo,
    {},
    geminiService,
    vectorService,
    {},
    undefined,
    copilotRepo,
  );

  return { service, storedMessages, geminiCalls };
}

test('SCRUM-29: chatWithCopilot persists messages, passes recent multi-turn history into prompt, and sets timeoutMs=20000', async () => {
  const { service, storedMessages, geminiCalls } = createCopilotHarness();

  // Turn 1: initial question about annual leave
  const turn1 = await service.chatWithCopilot(6, 'Chính sách nghỉ phép năm như thế nào?');
  assert.match(turn1.reply, /12 ngày phép năm/);
  assert.equal(geminiCalls.length, 1);
  assert.deepEqual(geminiCalls[0].options, { timeoutMs: 20000 });
  assert.equal(storedMessages.length, 2);
  assert.equal(storedMessages[0].role, CopilotMessageRole.USER);
  assert.equal(storedMessages[1].role, CopilotMessageRole.ASSISTANT);

  // Turn 2: follow-up question referencing turn 1
  const turn2 = await service.chatWithCopilot(6, 'Còn thử việc thì sao?');
  assert.match(turn2.reply, /1 ngày phép\/tháng/);
  assert.equal(geminiCalls.length, 2);
  assert.deepEqual(geminiCalls[1].options, { timeoutMs: 20000 });
  // Prompt sent to Gemini MUST contain Turn 1's user + assistant history
  assert.match(geminiCalls[1].prompt, /Chính sách nghỉ phép năm như thế nào\?/);
  assert.match(geminiCalls[1].prompt, /12 ngày phép năm/);
  assert.equal(storedMessages.length, 4);

  // History endpoint returns all 4 messages in chronological order (surviving F5)
  const history = await service.getCopilotHistory(6);
  assert.equal(history.messages.length, 4);
  assert.equal(history.messages[0].content, 'Chính sách nghỉ phép năm như thế nào?');
  assert.equal(history.messages[3].role, CopilotMessageRole.ASSISTANT);

  // Clearing history wipes only user 6's conversation ("Cuộc trò chuyện mới")
  await service.chatWithCopilot(99, 'Câu hỏi của user khác');
  const cleared = await service.clearCopilotHistory(6);
  assert.equal(cleared.cleared, true);
  assert.equal(cleared.deletedCount, 4);

  const afterClear = await service.getCopilotHistory(6);
  assert.equal(afterClear.messages.length, 0);
  const otherUserHistory = await service.getCopilotHistory(99);
  assert.equal(otherUserHistory.messages.length, 2);
});

test('SCRUM-29: GeminiService.generateText forwards remaining timeoutMs to SDK generateContent', async () => {
  const capturedRequestOptions = [];
  const config = {
    get(key) {
      if (key === 'GEMINI_API_KEY') return 'test-key-not-real';
      if (key === 'GEMINI_MODEL') return 'gemini-flash-latest';
      return '';
    },
  };
  const service = new GeminiService(config);
  service.genAI = {
    getGenerativeModel: () => ({
      generateContent: async (_prompt, requestOptions) => {
        capturedRequestOptions.push(requestOptions);
        return { response: { text: () => 'Trả lời thành công trong thời hạn.' } };
      },
    }),
  };

  const reply = await service.generateText('Xin chào', 'System', { timeoutMs: 20000 });
  assert.equal(reply, 'Trả lời thành công trong thời hạn.');
  assert.equal(capturedRequestOptions.length, 1);
  assert.ok(
    capturedRequestOptions[0].timeout > 0 && capturedRequestOptions[0].timeout <= 20000,
    `Expected timeout within (0, 20000], got ${capturedRequestOptions[0].timeout}`,
  );
});
