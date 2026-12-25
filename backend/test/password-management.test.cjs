const assert = require('node:assert/strict');
const test = require('node:test');
const bcrypt = require('bcrypt');
require('reflect-metadata');

const { AuthService } = require('../dist/modules/auth/auth.service.js');
const { AuthController } = require('../dist/modules/auth/auth.controller.js');
const { UsersService } = require('../dist/modules/users/users.service.js');
const { UsersController } = require('../dist/modules/users/users.controller.js');
const { JwtAuthGuard } = require('../dist/common/guards/jwt-auth.guard.js');
const { RolesGuard } = require('../dist/common/guards/roles.guard.js');
const { ROLES_KEY } = require('../dist/common/decorators/roles.decorator.js');
const { UserRole } = require('../dist/entities/user.entity.js');
const { hashResetToken } = require('../dist/modules/auth/password-mail.js');

function createInMemoryTokenRepo() {
  const rows = [];
  let seq = 1;
  return {
    rows,
    create(data) {
      return { id: seq++, createdAt: new Date(), ...data };
    },
    async save(entity) {
      const idx = rows.findIndex((r) => r.id === entity.id);
      const copy = { ...entity };
      if (idx >= 0) rows[idx] = copy;
      else rows.push(copy);
      return copy;
    },
    async findOne({ where }) {
      const found = rows.find((r) => {
        if (where.tokenHash && r.tokenHash !== where.tokenHash) return false;
        if (where.userId && r.userId !== where.userId) return false;
        return true;
      });
      return found ? { ...found } : null;
    },
    async update(where, patch) {
      for (const r of rows) {
        if (where.userId && r.userId !== where.userId) continue;
        if (r.usedAt === null) Object.assign(r, patch);
      }
    },
  };
}

class TestableAuthService extends AuthService {
  constructor(userRepo, jwtService, tokenRepo) {
    super(userRepo, jwtService, undefined, tokenRepo);
    this.sentMails = [];
  }
  async sendResetMail(params) {
    this.sentMails.push(params);
    return { sent: true };
  }
}

async function createHarness() {
  const initialHash = await bcrypt.hash('OldPass123!', 4);
  const users = [
    {
      id: 10,
      email: 'nhanvien@company.com',
      fullName: 'Nguyễn Nhân Viên',
      role: UserRole.EMPLOYEE,
      isActive: true,
      passwordHash: initialHash,
      department: { name: 'Kỹ Thuật' },
      jobTitle: 'Kỹ sư',
    },
  ];

  const userRepo = {
    async findOne({ where }) {
      const hit = users.find((u) => {
        if (where.id !== undefined && u.id !== where.id) return false;
        if (where.email !== undefined && u.email !== where.email) return false;
        return true;
      });
      return hit || null;
    },
    async save(entity) {
      const idx = users.findIndex((u) => u.id === entity.id);
      if (idx >= 0) users[idx] = entity;
      else users.push(entity);
      return entity;
    },
  };

  const tokenRepo = createInMemoryTokenRepo();
  const jwtService = { sign: (p) => `jwt.${p.sub}` };
  const authService = new TestableAuthService(userRepo, jwtService, tokenRepo);
  const usersService = new UsersService(userRepo, {}, tokenRepo);

  return { users, userRepo, tokenRepo, authService, usersService };
}

test('[SCRUM-21] changePassword kiểm tra mật khẩu cũ, yêu cầu >= 8 ký tự, mật khẩu cũ bị từ chối sau khi đổi', async () => {
  const { authService } = await createHarness();

  await assert.rejects(
    authService.changePassword(10, 'WrongPass!', 'NewStrong99!'),
    /Mật khẩu hiện tại không chính xác/,
  );

  await assert.rejects(
    authService.changePassword(10, 'OldPass123!', 'short'),
    /tối thiểu 8 ký tự/,
  );

  const res = await authService.changePassword(10, 'OldPass123!', 'NewStrong99!');
  assert.equal(res.success, true);

  // Đăng nhập bằng mật khẩu cũ phải thất bại, mật khẩu mới thành công
  const oldValid = await authService.validateUser('nhanvien@company.com', 'OldPass123!');
  assert.equal(oldValid, null);

  const newValid = await authService.validateUser('nhanvien@company.com', 'NewStrong99!');
  assert.equal(newValid.id, 10);
});

test('[SCRUM-21] forgotPassword lưu SHA-256 hash + 15 phút; resetPassword chỉ dùng 1 lần và chặn token hết hạn', async () => {
  const { authService, tokenRepo } = await createHarness();

  const forgotRes = await authService.forgotPassword('nhanvien@company.com');
  assert.equal(forgotRes.success, true);
  assert.equal(authService.sentMails.length, 1);
  assert.equal(tokenRepo.rows.length, 1);

  const resetUrl = authService.sentMails[0].resetUrl;
  const rawToken = new URL(resetUrl).searchParams.get('token');
  assert.ok(rawToken && rawToken.length >= 32);

  // Trong DB chỉ lưu SHA-256 hash, không bao giờ lưu raw token
  assert.notEqual(tokenRepo.rows[0].tokenHash, rawToken);
  assert.equal(tokenRepo.rows[0].tokenHash, hashResetToken(rawToken));

  const ttlMs = tokenRepo.rows[0].expiresAt.getTime() - Date.now();
  assert.ok(ttlMs > 14 * 60 * 1000 && ttlMs <= 15 * 60 * 1000 + 2000);

  // Đặt lại mật khẩu thành công lần 1
  const resetRes = await authService.resetPassword(rawToken, 'ResetPass2026!');
  assert.equal(resetRes.success, true);
  assert.ok(await authService.validateUser('nhanvien@company.com', 'ResetPass2026!'));

  // Dùng lại token lần 2 -> BỊ TỪ CHỐI (single-use)
  await assert.rejects(
    authService.resetPassword(rawToken, 'AnotherPass99!'),
    /đã được sử dụng/,
  );

  // Tạo token mới rồi giả lập hết hạn sau 15 phút -> BỊ TỪ CHỐI
  await authService.forgotPassword('nhanvien@company.com');
  const expiredUrl = authService.sentMails[1].resetUrl;
  const expiredToken = new URL(expiredUrl).searchParams.get('token');
  const stored = tokenRepo.rows.find((r) => r.tokenHash === hashResetToken(expiredToken));
  stored.expiresAt = new Date(Date.now() - 1000);

  await assert.rejects(
    authService.resetPassword(expiredToken, 'ExpiredPass99!'),
    /đã hết hạn/,
  );
});

test('[SCRUM-21] POST /auth/change-password yêu cầu JWT; POST /users/:id/reset-password chỉ SUPERADMIN', async () => {
  const changeGuards = Reflect.getMetadata('__guards__', AuthController.prototype.changePassword) || [];
  assert.ok(changeGuards.includes(JwtAuthGuard));

  const adminGuards = Reflect.getMetadata('__guards__', UsersController.prototype.adminResetPassword) || [];
  assert.ok(adminGuards.includes(JwtAuthGuard));
  assert.ok(adminGuards.includes(RolesGuard));
  const adminRoles = Reflect.getMetadata(ROLES_KEY, UsersController.prototype.adminResetPassword) || [];
  assert.deepEqual(adminRoles, [UserRole.SUPERADMIN]);

  const { usersService, authService } = await createHarness();
  const tempRes = await usersService.adminResetPassword(10, { mode: 'TEMP_PASSWORD' });
  assert.equal(tempRes.success, true);
  assert.ok(tempRes.temporaryPassword && tempRes.temporaryPassword.length >= 8);
  assert.ok(await authService.validateUser('nhanvien@company.com', tempRes.temporaryPassword));

  const linkRes = await usersService.adminResetPassword(10, { mode: 'RESET_LINK' });
  assert.equal(linkRes.success, true);
  assert.equal(linkRes.mode, 'RESET_LINK');
  assert.match(linkRes.resetUrl, /\/reset-password\?token=/);
});
