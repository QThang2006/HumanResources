const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcrypt');
require('reflect-metadata');

const { AuthService } = require('../dist/modules/auth/auth.service.js');
const { AuthController } = require('../dist/modules/auth/auth.controller.js');
const {
  extractClientIp,
  isInternalOrLoopbackIp,
  parseDeviceIdFromCookie,
  buildDeviceCookieHeader,
  calculateProgressiveLockMinutes,
  HARD_IP_MAX_ATTEMPTS,
} = require('../dist/modules/auth/login-security.js');
const { AutomationSecretGuard } = require('../dist/common/guards/automation-secret.guard.js');
const { JwtAuthGuard } = require('../dist/common/guards/jwt-auth.guard.js');
const { RolesGuard } = require('../dist/common/guards/roles.guard.js');
const { ROLES_KEY } = require('../dist/common/decorators/roles.decorator.js');
const { UserRole } = require('../dist/entities/user.entity.js');

function createInMemorySecurityRepo() {
  const store = new Map();
  let autoId = 1;
  return {
    store,
    create(data) {
      return { id: autoId++, ...data };
    },
    async findOne({ where }) {
      if (where.scopeKey) {
        const hit = store.get(where.scopeKey);
        return hit ? { ...hit } : null;
      }
      for (const item of store.values()) {
        if (where.ip && item.ip === where.ip) return { ...item };
      }
      return null;
    },
    async save(entity) {
      const saved = { ...entity, id: entity.id || autoId++ };
      store.set(saved.scopeKey, saved);
      return saved;
    },
    async delete(criteria) {
      if (criteria.scopeKey) {
        store.delete(criteria.scopeKey);
        return;
      }
      if (criteria.ip) {
        for (const [k, v] of store.entries()) {
          if (v.ip === criteria.ip) store.delete(k);
        }
      }
    },
  };
}

class TestableAuthService extends AuthService {
  constructor(userRepo, jwtService, securityRepo) {
    super(userRepo, jwtService, securityRepo);
    this.alerts = [];
  }
  dispatchSecurityAlertToN8n(payload) {
    this.alerts.push(payload);
  }
}

async function createAuthHarness(usersList = []) {
  const passwordHash = await bcrypt.hash('admin123', 4);
  const users = usersList.map((u, idx) => ({
    id: idx + 1,
    isActive: true,
    department: { name: 'Kỹ Thuật' },
    jobTitle: 'Nhân sự',
    passwordHash,
    ...u,
  }));
  const queriedEmails = [];
  const userRepo = {
    async findOne({ where }) {
      queriedEmails.push(where.email);
      return users.find((u) => u.email === where.email) || null;
    },
  };
  const jwtService = {
    sign(payload) {
      return `jwt.${payload.sub}.${payload.role}`;
    },
  };
  const securityRepo = createInMemorySecurityRepo();
  const service = new TestableAuthService(userRepo, jwtService, securityRepo);
  return { service, userRepo, jwtService, securityRepo, queriedEmails };
}

test('[SCRUM-10] extractClientIp ưu tiên cf-connecting-ip -> x-forwarded-for -> x-real-ip -> req.ip', () => {
  assert.equal(
    extractClientIp({
      headers: {
        'cf-connecting-ip': '198.51.100.7',
        'x-forwarded-for': '203.0.113.1, 10.0.0.1',
        'x-real-ip': '203.0.113.2',
      },
      ip: '127.0.0.1',
    }),
    '198.51.100.7',
  );

  assert.equal(
    extractClientIp({
      headers: {
        'x-forwarded-for': '203.0.113.45, 172.16.0.1',
        'x-real-ip': '203.0.113.99',
      },
      ip: '::ffff:127.0.0.1',
    }),
    '203.0.113.45',
  );

  assert.equal(
    extractClientIp({
      headers: { 'x-real-ip': '::ffff:192.0.2.88' },
      ip: '127.0.0.1',
    }),
    '192.0.2.88',
  );

  assert.equal(extractClientIp({ ip: '::ffff:198.51.100.20' }), '198.51.100.20');
});

test('[SCRUM-10] Cookie hr_device_id được tạo httpOnly và parse chuẩn xác', () => {
  const cookieHeader = buildDeviceCookieHeader('dev-abc-123456', false);
  assert.match(cookieHeader, /hr_device_id=dev-abc-123456/);
  assert.match(cookieHeader, /HttpOnly/);
  assert.match(cookieHeader, /SameSite=Lax/);
  assert.equal(parseDeviceIdFromCookie('other=1; hr_device_id=dev-abc-123456; foo=bar'), 'dev-abc-123456');
  assert.equal(parseDeviceIdFromCookie('hr_device_id=bad;'), null);
});

test('[SCRUM-10] Cấm tuyệt đối khóa IP nội bộ (127.0.0.1, ::1, localhost)', async () => {
  const { service } = await createAuthHarness();
  for (const internalIp of ['127.0.0.1', '::1', 'localhost', '::ffff:127.0.0.1']) {
    assert.equal(isInternalOrLoopbackIp(internalIp), true);
    await assert.rejects(service.blockIp(internalIp, 60), /Không được phép phong tỏa địa chỉ IP nội bộ/);
    assert.equal(await service.isIpBlocked(internalIp), false);
  }
});

test('[SCRUM-10] Progressive Delay theo (IP + Device + Email): máy A sai 5 lần bị khóa & báo n8n WF-01, máy B cùng Wi-Fi vẫn đăng nhập Sếp bình thường', async () => {
  const { service } = await createAuthHarness([
    { email: 'boss@company.com', fullName: 'Giám Đốc', role: UserRole.SUPERADMIN },
  ]);
  const officeWifiIp = '203.0.113.50';

  assert.equal(calculateProgressiveLockMinutes(1), 0);
  assert.equal(calculateProgressiveLockMinutes(4), 0);
  assert.equal(calculateProgressiveLockMinutes(5), 1);
  assert.equal(calculateProgressiveLockMinutes(6), 5);
  assert.equal(calculateProgressiveLockMinutes(9), 30);

  // Máy A sai 4 lần đầu -> chỉ báo sai mật khẩu (401), chưa khóa, chưa gọi n8n
  for (let i = 1; i <= 4; i++) {
    await assert.rejects(
      service.login('boss@company.com', 'wrong', officeWifiIp, 'Chrome', 'device-A-1111'),
      (err) => err.getStatus() === 401,
    );
  }
  assert.equal(service.alerts.length, 0);

  // Lần thứ 5 trên máy A -> khóa 1 phút (429) & bắn ngay webhook sang n8n WF-01
  await assert.rejects(
    service.login('boss@company.com', 'wrong', officeWifiIp, 'Chrome', 'device-A-1111'),
    (err) => err.getStatus() === 429 && /1 phút/.test(err.message),
  );
  assert.equal(service.alerts.length, 1);
  assert.equal(service.alerts[0].failedAttempts, 5);

  // Máy A thử lại ngay cả với mật khẩu ĐÚNG vẫn bị chặn vì đang trong 1 phút khóa
  await assert.rejects(
    service.login('boss@company.com', 'admin123', officeWifiIp, 'Chrome', 'device-A-1111'),
    (err) => err.getStatus() === 429 && /tạm khóa/.test(err.message),
  );

  // Máy B (của Sếp) dùng CÙNG IP Wi-Fi văn phòng đăng nhập email Sếp -> THÀNH CÔNG!
  const bossLogin = await service.login(
    'boss@company.com',
    'admin123',
    officeWifiIp,
    'Safari',
    'device-B-2222',
  );
  assert.equal(bossLogin.user.email, 'boss@company.com');
  assert.ok(bossLogin.accessToken);
});

test('[SCRUM-10] Lưu trạng thái vào DB (sống sót sau restart), báo n8n từ lần 5, nâng bậc 5 phút ở lần 6 & reset bộ đếm khi đăng nhập đúng', async () => {
  const { service, userRepo, jwtService, securityRepo } = await createAuthHarness([
    { email: 'hr@company.com', fullName: 'HR Lead', role: UserRole.HR },
  ]);
  const ip = '203.0.113.77';
  const device = 'device-persist-01';

  // Giả lập đã có 5 lần sai trước đó (lần 5 đã bắn n8n WF-01 và vừa hết hạn 1 phút khóa)
  for (let i = 1; i <= 5; i++) {
    await assert.rejects(service.login('hr@company.com', 'wrong', ip, 'UA', device));
    // Tua hết khóa để thử lần tiếp theo
    for (const rec of securityRepo.store.values()) {
      rec.lockedUntil = new Date(Date.now() - 1000);
    }
  }
  assert.equal(service.alerts.length, 1);
  assert.equal(service.alerts[0].failedAttempts, 5);

  // Lần 6 -> nâng khóa 5 phút & tiếp tục báo n8n
  await assert.rejects(
    service.login('hr@company.com', 'wrong', ip, 'UA', device),
    (err) => err.getStatus() === 429 && /5 phút/.test(err.message),
  );
  assert.equal(service.alerts.length, 2);
  assert.equal(service.alerts[1].failedAttempts, 6);

  // Mô phỏng restart container hr_backend (khởi tạo AuthService mới hoàn toàn dùng chung DB repo)
  const restartedService = new TestableAuthService(userRepo, jwtService, securityRepo);
  await assert.rejects(
    restartedService.login('hr@company.com', 'admin123', ip, 'UA', device),
    (err) => err.getStatus() === 429,
  );

  // Hết thời gian khóa -> đăng nhập ĐÚNG -> reset bộ đếm về 0
  for (const rec of securityRepo.store.values()) {
    rec.lockedUntil = new Date(Date.now() - 1000);
  }
  const ok = await restartedService.login('hr@company.com', 'admin123', ip, 'UA', device);
  assert.equal(ok.user.email, 'hr@company.com');

  // Sai lại 1 lần sau khi đã reset -> chỉ báo 401 (không bị nhảy lên 5 phút nữa)
  await assert.rejects(
    restartedService.login('hr@company.com', 'wrong', ip, 'UA', device),
    (err) => err.getStatus() === 401,
  );
});

test('[SCRUM-10] Hard IP Limit (>25 lần sai / 10 phút) chặn IP spam xoay cookie/tab ẩn danh nhưng không chặn 127.0.0.1', async () => {
  const { service } = await createAuthHarness([
    { email: 'employee@company.com', fullName: 'NV', role: UserRole.EMPLOYEE },
  ]);
  const attackerIp = '198.51.100.200';

  for (let i = 1; i <= HARD_IP_MAX_ATTEMPTS; i++) {
    await assert.rejects(
      service.login(`victim${i}@company.com`, 'wrong', attackerIp, 'Bot', `incognito-${i}`),
      (err) => err.getStatus() === 401,
    );
  }
  assert.equal(await service.isIpBlocked(attackerIp), false);

  // Lần thứ 26 -> kích hoạt Hard IP Limit (429) & khóa toàn bộ IP này
  await assert.rejects(
    service.login('victim26@company.com', 'wrong', attackerIp, 'Bot', 'incognito-26'),
    (err) => err.getStatus() === 429 && /vượt quá 25 lần/.test(err.message),
  );
  assert.equal(await service.isIpBlocked(attackerIp), true);

  // Mở tab ẩn danh mới hoàn toàn trên cùng IP vẫn bị chặn
  await assert.rejects(
    service.login('employee@company.com', 'admin123', attackerIp, 'Bot', 'brand-new-device'),
    (err) => err.getStatus() === 429,
  );

  // Trong khi đó 127.0.0.1 dù sai 26 lần với nhiều thiết bị khác nhau vẫn KHÔNG BAO GIỜ bị khóa IP cứng
  for (let i = 1; i <= HARD_IP_MAX_ATTEMPTS + 1; i++) {
    await assert.rejects(
      service.login(`local${i}@company.com`, 'wrong', '127.0.0.1', 'Local', `local-dev-${i}`),
      (err) => err.getStatus() === 401,
    );
  }
  assert.equal(await service.isIpBlocked('127.0.0.1'), false);
});

test('[SCRUM-11] POST /auth/block-ip gắn AutomationSecretGuard & POST /auth/unblock-ip chỉ cho SUPERADMIN', () => {
  const blockGuards = Reflect.getMetadata('__guards__', AuthController.prototype.blockIp) || [];
  assert.ok(blockGuards.includes(AutomationSecretGuard), 'blockIp phải được bảo vệ bởi AutomationSecretGuard');

  const unblockGuards = Reflect.getMetadata('__guards__', AuthController.prototype.unblockIp) || [];
  assert.ok(unblockGuards.includes(JwtAuthGuard), 'unblockIp phải gắn JwtAuthGuard');
  assert.ok(unblockGuards.includes(RolesGuard), 'unblockIp phải gắn RolesGuard');
  const unblockRoles = Reflect.getMetadata(ROLES_KEY, AuthController.prototype.unblockIp) || [];
  assert.deepEqual(unblockRoles, [UserRole.SUPERADMIN]);

  // Kiểm thử hành vi thực tế của AutomationSecretGuard
  const secretGuard = new AutomationSecretGuard({ get: () => 'super-secret-n8n-key' });
  const makeCtx = (headers = {}, user = null) => ({
    switchToHttp: () => ({ getRequest: () => ({ headers, user }) }),
    getHandler: () => AuthController.prototype.unblockIp,
    getClass: () => AuthController,
  });

  assert.throws(() => secretGuard.canActivate(makeCtx({})), /chưa được xác thực/);
  assert.throws(
    () => secretGuard.canActivate(makeCtx({ 'x-automation-secret': 'wrong-secret' })),
    /chưa được xác thực/,
  );
  assert.equal(
    secretGuard.canActivate(makeCtx({ 'x-automation-secret': 'super-secret-n8n-key' })),
    true,
  );

  // Kiểm thử hành vi thực tế của RolesGuard trên unblockIp
  const reflector = {
    getAllAndOverride: () => [UserRole.SUPERADMIN],
  };
  const rolesGuard = new RolesGuard(reflector);
  assert.throws(() => rolesGuard.canActivate(makeCtx({}, null)), /Missing role/);
  assert.throws(() => rolesGuard.canActivate(makeCtx({}, { role: UserRole.EMPLOYEE })), /Từ chối truy cập/);
  assert.throws(() => rolesGuard.canActivate(makeCtx({}, { role: UserRole.HR })), /Từ chối truy cập/);
  assert.equal(rolesGuard.canActivate(makeCtx({}, { role: UserRole.SUPERADMIN })), true);
});

test('[SCRUM-12] Xóa sạch emailAliases & email cá nhân hardcode trong AuthService, tra cứu đúng email chuẩn hóa', async () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../src/modules/auth/auth.service.ts'),
    'utf8',
  );
  assert.doesNotMatch(source, /emailAliases/);
  assert.doesNotMatch(source, /vutranpoh@gmail\.com/i);
  assert.doesNotMatch(source, /dattrandn@gmail\.com/i);
  assert.doesNotMatch(source, /quocthangngo2006@gmail\.com/i);

  const { service, queriedEmails } = await createAuthHarness([
    { email: 'manager@company.com', fullName: 'Trưởng Phòng', role: UserRole.MANAGER },
  ]);

  const user = await service.validateUser('  MANAGER@Company.COM  ', 'admin123');
  assert.equal(user.email, 'manager@company.com');
  assert.deepEqual(queriedEmails, ['manager@company.com']);

  const prevAdminAlert = process.env.ADMIN_ALERT_EMAIL;
  delete process.env.ADMIN_ALERT_EMAIL;
  try {
    const blocked = await service.blockIp('203.0.113.12', 15);
    assert.equal(blocked.email, 'unknown');
  } finally {
    if (prevAdminAlert !== undefined) process.env.ADMIN_ALERT_EMAIL = prevAdminAlert;
  }
});
