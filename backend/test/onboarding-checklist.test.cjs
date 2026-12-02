const assert = require('node:assert/strict');
const test = require('node:test');
const { ForbiddenException, NotFoundException } = require('@nestjs/common');
const {
  DEFAULT_COMPANY_ONBOARDING_TEMPLATES,
  OnboardingTemplateService,
  getDepartmentPresetSuggestions,
  resolveOnboardingTasksForUser,
  resolveChecklistWithEntityManager,
} = require('../dist/modules/onboarding/onboarding-template.service.js');
const { OnboardingService } = require('../dist/modules/onboarding/onboarding.service.js');
const { OnboardingTemplate } = require('../dist/entities/onboarding-template.entity.js');
const { TaskCategory } = require('../dist/entities/onboarding-task.entity.js');
const { UserRole } = require('../dist/entities/user.entity.js');

test('resolveOnboardingTasksForUser combines company-wide (departmentId=null) and department-specific templates consistently', () => {
  const dbTemplates = [
    {
      departmentId: null,
      title: 'Ký hợp đồng lao động & NDA',
      description: 'Hoàn tất ký HĐLĐ',
      category: TaskCategory.PAPERWORK,
      dueDay: 1,
      sortOrder: 1,
      isActive: true,
    },
    {
      departmentId: 10, // IT department
      title: 'Cài đặt Docker, Git & VPN dự án',
      description: 'Cài đặt môi trường kỹ thuật',
      category: TaskCategory.EQUIPMENT,
      dueDay: 2,
      sortOrder: 10,
      isActive: true,
    },
    {
      departmentId: 20, // Sales department
      title: 'Học hệ thống CRM & Pipeline',
      description: 'Đào tạo CRM',
      category: TaskCategory.TRAINING,
      dueDay: 3,
      sortOrder: 10,
      isActive: true,
    },
    {
      departmentId: 10,
      title: 'Mẫu đã tạm ẩn',
      description: 'Không được gán',
      category: TaskCategory.MEETING,
      dueDay: 5,
      sortOrder: 20,
      isActive: false,
    },
  ];

  // IT employee gets company-wide + IT-specific only (not Sales, not inactive)
  const itTasks = resolveOnboardingTasksForUser({
    userId: 501,
    departmentId: 10,
    templates: dbTemplates,
  });
  assert.equal(itTasks.length, 2);
  assert.equal(itTasks[0].title, 'Ký hợp đồng lao động & NDA');
  assert.equal(itTasks[1].title, 'Cài đặt Docker, Git & VPN dự án');
  assert.equal(itTasks[1].userId, 501);

  // Sales employee gets company-wide + Sales-specific only
  const salesTasks = resolveOnboardingTasksForUser({
    userId: 502,
    departmentId: 20,
    templates: dbTemplates,
  });
  assert.equal(salesTasks.length, 2);
  assert.equal(salesTasks[1].title, 'Học hệ thống CRM & Pipeline');

  // Empty DB falls back cleanly to DEFAULT_COMPANY_ONBOARDING_TEMPLATES
  const fallback = resolveOnboardingTasksForUser({ userId: 503, departmentId: 10, templates: [] });
  assert.equal(fallback.length, DEFAULT_COMPANY_ONBOARDING_TEMPLATES.length);
});

test('ATS hireCandidate (resolveChecklistWithEntityManager) and Users/Onboarding (seedOnboardingTasks) produce identical checklists for the same department', async () => {
  const templatesInDb = [
    ...DEFAULT_COMPANY_ONBOARDING_TEMPLATES.map((t, idx) => ({
      id: idx + 1,
      departmentId: null,
      isActive: true,
      ...t,
    })),
    {
      id: 100,
      departmentId: 10,
      title: 'Cài đặt Docker, Git & SSH key',
      description: 'Task đặc thù phòng Kỹ thuật',
      category: TaskCategory.EQUIPMENT,
      dueDay: 3,
      sortOrder: 10,
      isActive: true,
    },
    {
      id: 101,
      departmentId: 20,
      title: 'Thực hành CRM & Kịch bản tư vấn',
      description: 'Task đặc thù phòng Kinh doanh',
      category: TaskCategory.TRAINING,
      dueDay: 4,
      sortOrder: 10,
      isActive: true,
    },
  ];

  const templateRepo = {
    async find({ where } = {}) {
      const clauses = Array.isArray(where) ? where : [where];
      return templatesInDb.filter((tpl) =>
        clauses.some((clause) => {
          const deptMatch =
            clause.departmentId && clause.departmentId._type === 'isNull'
              ? tpl.departmentId === null
              : tpl.departmentId === clause.departmentId;
          const activeMatch =
            clause.isActive === undefined ? true : tpl.isActive === clause.isActive;
          return deptMatch && activeMatch;
        }),
      );
    },
    async count() {
      return templatesInDb.length;
    },
  };

  // 1. Path A: ATS hireCandidate via EntityManager
  const fakeManager = {
    getRepository(entity) {
      if (entity === OnboardingTemplate) return templateRepo;
      throw new Error('Unexpected entity');
    },
  };
  const atsChecklist = await resolveChecklistWithEntityManager(fakeManager, 701, 10);

  // 2. Path B: User Management / OnboardingService.seedOnboardingTasks
  const savedTasks = [];
  const taskRepo = {
    async count({ where }) {
      return savedTasks.filter((t) => t.userId === where.userId).length;
    },
    create: (value) => ({ ...value }),
    save: async (rows) => {
      savedTasks.push(...rows);
      return rows;
    },
  };
  const userRepo = {
    async findOne({ where }) {
      if (where.id === 702) return { id: 702, fullName: 'Nguyễn Văn A', departmentId: 10 };
      return null;
    },
  };
  const templateService = new OnboardingTemplateService(templateRepo, {}, userRepo);
  const onboardingService = new OnboardingService(
    taskRepo,
    {},
    {},
    {},
    {},
    userRepo,
    {},
    {},
    {},
    {},
    templateService,
  );

  const seedResult = await onboardingService.seedOnboardingTasks(702);
  assert.equal(seedResult.seeded, true);
  assert.equal(seedResult.count, atsChecklist.length);
  assert.equal(atsChecklist.length, DEFAULT_COMPANY_ONBOARDING_TEMPLATES.length + 1);

  // Exact title + category + dueDay parity between ATS and User Management!
  assert.deepEqual(
    savedTasks.map(({ title, category, dueDay }) => ({ title, category, dueDay })),
    atsChecklist.map(({ title, category, dueDay }) => ({ title, category, dueDay })),
  );

  // Verify department preset helper works for IT & Sales
  assert.ok(getDepartmentPresetSuggestions('Kỹ Thuật & AI', 'IT').length >= 1);
  assert.ok(getDepartmentPresetSuggestions('Kinh Doanh', 'SALES').length >= 1);
});

test('HR and Manager can create, update, and delete employee onboarding tasks with cross-department RBAC protection', async () => {
  const deptA = { id: 10, name: 'Kỹ thuật', managerId: 100 };
  const deptB = { id: 20, name: 'Kinh doanh', managerId: 200 };
  const users = [
    { id: 2, fullName: 'HR', role: UserRole.HR, departmentId: null },
    { id: 100, fullName: 'Manager A', role: UserRole.MANAGER, departmentId: 10, department: deptA },
    { id: 101, fullName: 'Emp A', role: UserRole.EMPLOYEE, departmentId: 10, department: deptA, managerId: 100 },
    { id: 201, fullName: 'Emp B', role: UserRole.EMPLOYEE, departmentId: 20, department: deptB, managerId: 200 },
  ];
  const tasks = [
    { id: 1, userId: 101, title: 'Task 1', description: '', category: TaskCategory.PAPERWORK, dueDay: 1, isCompleted: true },
  ];
  let nextId = 2;

  const taskRepo = {
    create: (v) => ({ ...v }),
    async save(v) {
      if (!v.id) {
        const row = { ...v, id: nextId++ };
        tasks.push(row);
        return row;
      }
      const idx = tasks.findIndex((t) => t.id === v.id);
      if (idx >= 0) tasks[idx] = { ...v };
      return v;
    },
    async findOne({ where }) {
      return tasks.find((t) => t.id === where.id) || null;
    },
    async find({ where }) {
      return tasks.filter((t) => t.userId === where.userId);
    },
    async delete({ id }) {
      const idx = tasks.findIndex((t) => t.id === id);
      if (idx >= 0) tasks.splice(idx, 1);
    },
  };
  const userRepo = {
    async findOne({ where }) {
      return users.find((u) => u.id === where.id) || null;
    },
  };

  const service = new OnboardingService(taskRepo, {}, {}, {}, {}, userRepo, {}, {}, {}, {});

  // 1. Manager A adds task for Emp A (same dept) -> OK, progress updates from 100% (1/1) to 50% (1/2)
  const created = await service.createTaskForEmployee(
    {
      userId: 101,
      title: 'Cài Docker & chạy repo',
      description: 'Setup local env',
      category: TaskCategory.EQUIPMENT,
      dueDay: 3,
    },
    100,
    UserRole.MANAGER,
  );
  assert.equal(created.task.title, 'Cài Docker & chạy repo');
  assert.equal(created.totalTasks, 2);
  assert.equal(created.completedTasks, 1);
  assert.equal(created.progressPercent, 50);

  // 2. Manager A tries to add task for Emp B (different dept) -> 403 Forbidden
  await assert.rejects(
    () =>
      service.createTaskForEmployee(
        {
          userId: 201,
          title: 'Task phòng khác',
          category: TaskCategory.MEETING,
          dueDay: 5,
        },
        100,
        UserRole.MANAGER,
      ),
    (err) => err instanceof ForbiddenException,
  );

  // 3. HR updates task of Emp A -> OK
  const updated = await service.updateTaskForEmployee(
    created.task.id,
    { title: 'Cài Docker, Git & VPN', dueDay: 4 },
    2,
    UserRole.HR,
  );
  assert.equal(updated.task.title, 'Cài Docker, Git & VPN');
  assert.equal(updated.task.dueDay, 4);

  // 4. Manager A deletes the newly added task -> OK, progress returns to 100% (1/1)
  const deleted = await service.deleteTaskForEmployee(created.task.id, 100, UserRole.MANAGER);
  assert.equal(deleted.deletedTaskId, created.task.id);
  assert.equal(deleted.totalTasks, 1);
  assert.equal(deleted.progressPercent, 100);

  // 5. Deleting non-existent task -> 404 NotFound
  await assert.rejects(
    () => service.deleteTaskForEmployee(9999, 2, UserRole.HR),
    (err) => err instanceof NotFoundException,
  );
});
