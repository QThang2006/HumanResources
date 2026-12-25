const assert = require('node:assert/strict');
const test = require('node:test');
const { GUARDS_METADATA } = require('@nestjs/common/constants');
const { OnboardingService } = require('../dist/modules/onboarding/onboarding.service.js');
const { OnboardingAutomationController } = require('../dist/modules/onboarding/onboarding-automation.controller.js');
const { AutomationSecretGuard } = require('../dist/common/guards/automation-secret.guard.js');
const { detectCopilotToolIntent } = require('../dist/modules/onboarding/copilot-agent.js');
const { MoodType } = require('../dist/entities/employee-mood.entity.js');
const { UserRole } = require('../dist/entities/user.entity.js');

test('detectCopilotToolIntent matches task completion & mood check-in without false positives on policy Q&A', () => {
  const pendingTasks = [
    {
      id: 1,
      userId: 6,
      title: 'Nhận máy tính làm việc & Thiết lập tài khoản nội bộ',
      description: 'Nhận laptop công ty và kích hoạt email/VPN',
      isCompleted: false,
    },
    {
      id: 2,
      userId: 6,
      title: 'Cài đặt môi trường phát triển (Git, Docker, IDE)',
      description: 'Chạy Docker local',
      isCompleted: false,
    },
  ];

  // Policy questions MUST NOT trigger any tool action
  assert.equal(detectCopilotToolIntent('Nghỉ phép năm được bao nhiêu ngày?', pendingTasks), null);
  assert.equal(detectCopilotToolIntent('Quy định làm việc từ xa như thế nào?', pendingTasks), null);

  // Task completion intent matches exact task
  const taskIntent = detectCopilotToolIntent(
    'Em vừa cài xong Docker và Git rồi, tích hoàn thành giúp em nhé',
    pendingTasks,
  );
  assert.ok(taskIntent);
  assert.equal(taskIntent.type, 'COMPLETE_TASK');
  assert.equal(taskIntent.matchedTasks[0].id, 2);

  // Mood check-in intent classifies mood accurately
  const stressedIntent = detectCopilotToolIntent(
    'Check-in cảm xúc giúp em, hôm nay deadline dí căng thẳng quá',
    pendingTasks,
  );
  assert.ok(stressedIntent);
  assert.equal(stressedIntent.type, 'CHECKIN_MOOD');
  assert.equal(stressedIntent.mood, MoodType.STRESSED);
});

test('Agentic Copilot executes COMPLETE_TASK and CHECKIN_MOOD directly via OnboardingService', async () => {
  const tasks = [
    {
      id: 10,
      userId: 6,
      title: 'Nhận laptop & thiết bị làm việc',
      description: 'Gặp IT nhận laptop',
      isCompleted: false,
      completedAt: null,
    },
    {
      id: 11,
      userId: 6,
      title: 'Ký hợp đồng lao động & NDA',
      description: 'Ký hợp đồng thử việc',
      isCompleted: false,
      completedAt: null,
    },
  ];
  const moods = [];
  const savedMessages = [];

  const taskRepo = {
    async find({ where } = {}) {
      return tasks.filter(
        (t) =>
          t.userId === where.userId &&
          (where.isCompleted === undefined || t.isCompleted === where.isCompleted),
      );
    },
    async save(items) {
      return items;
    },
  };
  const moodRepo = {
    async findOne({ where } = {}) {
      return moods.find((m) => m.userId === where.userId) || null;
    },
    async find() {
      return moods;
    },
    create: (v) => ({ isBurnoutRisk: false, isResolved: false, ...v }),
    async save(v) {
      const row = { id: moods.length + 1, createdAt: new Date(), ...v };
      moods.push(row);
      return row;
    },
  };
  const docRepo = { async find() { return []; } };
  const userRepo = {
    async findOne({ where }) {
      return { id: where.id, fullName: 'Trần Viết Đạt', role: UserRole.EMPLOYEE };
    },
  };
  const copilotRepo = {
    async find() { return []; },
    create: (v) => ({ ...v }),
    async save(rows) {
      savedMessages.push(...rows);
      return rows;
    },
  };

  const service = new OnboardingService(
    taskRepo,
    moodRepo,
    docRepo,
    {},
    {},
    userRepo,
    {},
    { isAvailable: () => false },
    {},
    { triggerBurnoutAlert: async () => true },
    undefined,
    copilotRepo,
  );

  // 1. Complete task via natural language
  const taskRes = await service.chatWithCopilot(6, 'Em đã nhận laptop rồi, tích hoàn thành giúp em');
  assert.equal(taskRes.toolActionExecuted.type, 'COMPLETE_TASK');
  assert.equal(taskRes.toolActionExecuted.status, 'EXECUTED');
  assert.equal(taskRes.toolActionExecuted.progressPercent, 50);
  assert.equal(tasks[0].isCompleted, true);
  assert.equal(tasks[1].isCompleted, false);

  // 2. Check-in mood via natural language
  const moodRes = await service.chatWithCopilot(6, 'Ghi nhận cảm xúc hôm nay rất vui và tuyệt vời');
  assert.equal(moodRes.toolActionExecuted.type, 'CHECKIN_MOOD');
  assert.equal(moodRes.toolActionExecuted.status, 'EXECUTED');
  assert.equal(moodRes.toolActionExecuted.mood, MoodType.GREAT);
  assert.equal(moods.length, 1);

  // 3. Duplicate check-in same day gracefully returns ALREADY_DONE
  const dupRes = await service.chatWithCopilot(6, 'Check-in cảm xúc hôm nay bình thường');
  assert.equal(dupRes.toolActionExecuted.status, 'ALREADY_DONE');
  assert.equal(moods.length, 1);
});

test('OnboardingAutomationController is guarded by AutomationSecretGuard and executes closed-loop mood-checkin & burnout resolve', async () => {
  const guards = Reflect.getMetadata(GUARDS_METADATA, OnboardingAutomationController);
  assert.deepEqual(guards, [AutomationSecretGuard]);

  const resolvedCalls = [];
  const moodCalls = [];

  const mockOnboardingService = {
    async recordMood(userId, mood, feedback) {
      moodCalls.push({ userId, mood, feedback });
      return { id: 99, userId, mood, isBurnoutRisk: false };
    },
    async resolveBurnout(moodId, managerId, note, role) {
      resolvedCalls.push({ moodId, managerId, note, role });
      return { id: moodId, isResolved: true, resolvedById: managerId, message: 'OK' };
    },
  };

  const userRepo = {
    async findOne({ where }) {
      if (where.id === 6) return { id: 6, fullName: 'Trần Viết Đạt', role: UserRole.EMPLOYEE };
      if (where.id === 7) return { id: 7, fullName: 'Vũ Trần', role: UserRole.MANAGER };
      return null;
    },
  };

  const controller = new OnboardingAutomationController(mockOnboardingService, userRepo, {}, {});

  const checkin = await controller.recordMoodFromAutomation({
    userId: 6,
    mood: MoodType.GREAT,
    source: 'Telegram Inline Button',
  });
  assert.equal(checkin.success, true);
  assert.equal(checkin.alreadyCheckedIn, false);
  assert.equal(moodCalls.length, 1);
  assert.equal(moodCalls[0].mood, MoodType.GREAT);

  const resolved = await controller.resolveBurnoutFromAutomation(99, {
    managerId: 7,
    note: 'Đã hẹn 1-on-1 trên Telegram',
  });
  assert.equal(resolved.isResolved, true);
  assert.equal(resolvedCalls.length, 1);
  assert.equal(resolvedCalls[0].role, UserRole.MANAGER);
});
