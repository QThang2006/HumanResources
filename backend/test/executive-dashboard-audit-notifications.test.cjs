const assert = require('node:assert/strict');
const test = require('node:test');
require('reflect-metadata');

const { buildCsvWithBom, escapeCsvCell } = require('../dist/modules/dashboard/csv-export.js');
const { DashboardService } = require('../dist/modules/dashboard/dashboard.service.js');
const { DashboardController } = require('../dist/modules/dashboard/dashboard.controller.js');
const { AuditLogController } = require('../dist/modules/audit-log/audit-log.controller.js');
const { resolveSensitiveAuditAction } = require('../dist/modules/audit-log/audit-log.interceptor.js');
const { NotificationsService } = require('../dist/modules/notifications/notifications.service.js');
const { NotificationsController } = require('../dist/modules/notifications/notifications.controller.js');
const { JwtAuthGuard } = require('../dist/common/guards/jwt-auth.guard.js');
const { RolesGuard } = require('../dist/common/guards/roles.guard.js');
const { ROLES_KEY } = require('../dist/common/decorators/roles.decorator.js');
const { UserRole } = require('../dist/entities/user.entity.js');
const { ApplicationStatus } = require('../dist/entities/application.entity.js');
const { JobStatus } = require('../dist/entities/job.entity.js');
const { TrainingStatus } = require('../dist/entities/employee-training.entity.js');
const { MoodType } = require('../dist/entities/employee-mood.entity.js');

test('[SCRUM-32] buildCsvWithBom có UTF-8 BOM cho tiếng Việt, escape chuẩn RFC-4180 và chống formula injection', () => {
  const csv = buildCsvWithBom(
    ['Họ và tên', 'Phòng ban', 'Ghi chú'],
    [
      ['Nguyễn Văn An', 'Kỹ Thuật, AI', 'Xuất sắc "Top 1"'],
      ['=SUM(A1:A5)', 'Nhân Sự', '+100%'],
    ],
  );

  assert.equal(csv.charCodeAt(0), 0xfeff, 'CSV phải có UTF-8 BOM ở đầu file');
  assert.match(csv, /Nguyễn Văn An,"Kỹ Thuật, AI","Xuất sắc ""Top 1"""/);
  assert.equal(escapeCsvCell('=cmd()'), "'=cmd()");
  assert.equal(escapeCsvCell('+123'), "'+123");
});

test('[SCRUM-32] resolveSensitiveAuditAction nhận diện đúng các thao tác nhạy cảm cần ghi AuditLog', () => {
  assert.equal(resolveSensitiveAuditAction('POST', '/api/auth/login'), 'AUTH_LOGIN_FAILED');
  assert.equal(resolveSensitiveAuditAction('PATCH', '/api/users/5/role'), 'USER_ROLE_UPDATED');
  assert.equal(resolveSensitiveAuditAction('PATCH', '/api/users/5'), 'USER_UPDATED');
  assert.equal(resolveSensitiveAuditAction('DELETE', '/api/users/5'), 'USER_DELETED');
  assert.equal(resolveSensitiveAuditAction('PATCH', '/api/system-config'), 'SYSTEM_CONFIG_UPDATED');
  assert.equal(resolveSensitiveAuditAction('POST', '/api/applications/12/hire'), 'CANDIDATE_HIRED');
  assert.equal(resolveSensitiveAuditAction('POST', '/api/offboarding'), 'OFFBOARDING_INITIATED');
  assert.equal(resolveSensitiveAuditAction('GET', '/api/jobs'), null);
});

test('[SCRUM-32] RBAC Guards: AuditLog chỉ SUPERADMIN; Dashboard cho SUPERADMIN/HR/MANAGER; Notifications yêu cầu JWT', () => {
  const auditGuards = Reflect.getMetadata('__guards__', AuditLogController) || [];
  assert.ok(auditGuards.includes(JwtAuthGuard));
  assert.ok(auditGuards.includes(RolesGuard));
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, AuditLogController), [UserRole.SUPERADMIN]);

  const dashGuards = Reflect.getMetadata('__guards__', DashboardController) || [];
  assert.ok(dashGuards.includes(JwtAuthGuard));
  assert.ok(dashGuards.includes(RolesGuard));
  assert.deepEqual(Reflect.getMetadata(ROLES_KEY, DashboardController), [
    UserRole.SUPERADMIN,
    UserRole.HR,
    UserRole.MANAGER,
  ]);

  const notifGuards = Reflect.getMetadata('__guards__', NotificationsController) || [];
  assert.ok(notifGuards.includes(JwtAuthGuard));
});

test('[SCRUM-32] DashboardService tổng hợp chuẩn nhân sự, phễu tuyển dụng, onboarding/training, burnout và xuất CSV', async () => {
  const now = new Date();
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const users = [
    { id: 1, fullName: 'Sếp Tech', email: 'mgr@co.com', role: UserRole.MANAGER, departmentId: 1, department: { id: 1, name: 'Kỹ Thuật' }, isActive: true },
    { id: 2, fullName: 'Nhân viên A', email: 'a@co.com', role: UserRole.EMPLOYEE, departmentId: 1, department: { id: 1, name: 'Kỹ Thuật' }, isActive: true },
    { id: 3, fullName: 'Nhân viên nghỉ', email: 'b@co.com', role: UserRole.EMPLOYEE, departmentId: 2, department: { id: 2, name: 'Nhân Sự' }, isActive: false },
  ];
  const departments = [
    { id: 1, name: 'Kỹ Thuật' },
    { id: 2, name: 'Nhân Sự' },
  ];
  const jobs = [
    { id: 1, title: 'Backend Engineer', status: JobStatus.OPEN },
    { id: 2, title: 'Old Job', status: JobStatus.CLOSED },
  ];
  const applications = [
    { id: 1, jobId: 1, candidateName: 'Ứng viên 1', candidateEmail: 'uv1@mail.com', status: ApplicationStatus.APPLIED, createdAt: now },
    { id: 2, jobId: 1, candidateName: 'Ứng viên 2', candidateEmail: 'uv2@mail.com', status: ApplicationStatus.HIRED, createdAt: now },
  ];
  const tasks = [
    { id: 1, isCompleted: true },
    { id: 2, isCompleted: false },
  ];
  const trainings = [
    { id: 1, userId: 2, status: TrainingStatus.COMPLETED, progressPercent: 100 },
    { id: 2, userId: 2, status: TrainingStatus.ASSIGNED, progressPercent: 0, dueAt: yesterday },
  ];
  const moods = [
    { id: 1, mood: MoodType.GREAT, isBurnoutRisk: false, isResolved: false, createdAt: now },
    { id: 2, mood: MoodType.STRESSED, isBurnoutRisk: true, isResolved: false, createdAt: now },
  ];
  const offboardings = [{ id: 1, status: 'PENDING' }, { id: 2, status: 'COMPLETED' }];

  const service = new DashboardService(
    { find: async () => users },
    { find: async () => departments },
    { find: async () => jobs },
    { find: async () => applications },
    { find: async () => tasks },
    { find: async () => trainings },
    { find: async () => moods },
    { find: async () => offboardings },
  );

  const overview = await service.getExecutiveOverview();
  assert.equal(overview.summary.totalActiveUsers, 2);
  assert.equal(overview.summary.totalInactiveUsers, 1);
  assert.equal(overview.summary.openJobs, 1);
  assert.equal(overview.summary.hiredCount, 1);
  assert.equal(overview.summary.onboardingCompletionRate, 50);
  assert.equal(overview.summary.trainingCompletionRate, 50);
  assert.equal(overview.training.overdue, 1);
  assert.equal(overview.summary.unresolvedBurnoutCases, 1);
  assert.equal(overview.summary.activeOffboardingCases, 1);

  const csvReport = await service.exportReportCsv('employees');
  assert.equal(csvReport.content.charCodeAt(0), 0xfeff);
  assert.match(csvReport.content, /Sếp Tech/);
  assert.match(csvReport.filename, /^bao-cao-nhan-su-\d{4}-\d{2}-\d{2}\.csv$/);

  await assert.rejects(service.exportReportCsv('invalid'), /không hợp lệ/);
});

test('[SCRUM-32] NotificationsService đồng bộ thông báo sự kiện, tránh trùng lặp và đánh dấu đã đọc chính xác', async () => {
  const stored = [];
  let seq = 1;
  const notifRepo = {
    create: (data) => ({ id: seq++, createdAt: new Date(), ...data }),
    async find({ where }) {
      return stored.filter((n) => n.userId === where.userId).map((n) => ({ ...n }));
    },
    async findOne({ where }) {
      const hit = stored.find((n) => n.id === where.id && n.userId === where.userId);
      return hit ? { ...hit } : null;
    },
    async save(items) {
      const arr = Array.isArray(items) ? items : [items];
      for (const item of arr) {
        const idx = stored.findIndex((s) => s.id === item.id);
        if (idx >= 0) stored[idx] = { ...item };
        else stored.push({ ...item });
      }
      return items;
    },
    async update(where, patch) {
      let affected = 0;
      for (const item of stored) {
        if (item.userId === where.userId && item.isRead === where.isRead) {
          Object.assign(item, patch);
          affected++;
        }
      }
      return { affected };
    },
  };

  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const service = new NotificationsService(
    notifRepo,
    { find: async () => [{ id: 10, round: 1, applicationId: 5, scheduledAt: tomorrow, application: { candidateName: 'Ứng viên A' } }] },
    { find: async () => [{ id: 20, status: TrainingStatus.ASSIGNED, progressPercent: 20, dueAt: tomorrow, course: { title: 'Bảo mật thông tin' } }] },
    { find: async () => [{ id: 30, userId: 9, isBurnoutRisk: true, isResolved: false, feedbackText: 'Áp lực cao', user: { fullName: 'Trần B' } }] },
    { find: async () => [{ id: 40, reviewPeriod: '2026-Q4', kpiScore: 92, ratingRank: 'EXCELLENT', createdAt: new Date() }] },
  );

  const first = await service.getMyNotifications(1, UserRole.MANAGER);
  assert.equal(first.unreadCount, 4);
  assert.equal(first.items.length, 4);

  // Gọi lần 2 không tạo trùng thông báo
  const second = await service.getMyNotifications(1, UserRole.MANAGER);
  assert.equal(second.items.length, 4);

  // Đánh dấu đọc 1 cái -> unreadCount giảm còn 3
  await service.markAsRead(1, first.items[0].id);
  const third = await service.getMyNotifications(1, UserRole.MANAGER);
  assert.equal(third.unreadCount, 3);

  // Đánh dấu đọc tất cả -> unreadCount về 0
  const allRes = await service.markAllAsRead(1);
  assert.equal(allRes.updatedCount, 3);
  const fourth = await service.getMyNotifications(1, UserRole.MANAGER);
  assert.equal(fourth.unreadCount, 0);
});
