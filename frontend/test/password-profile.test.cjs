const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('[SCRUM-21] App đăng ký /forgot-password & /reset-password, LoginPage có link Quên mật khẩu, Navbar mở MyProfileModal', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '../src/App.tsx'), 'utf8');
  const loginSrc = fs.readFileSync(path.join(__dirname, '../src/pages/LoginPage.tsx'), 'utf8');
  const navbarSrc = fs.readFileSync(path.join(__dirname, '../src/components/Navbar.tsx'), 'utf8');
  const profileSrc = fs.readFileSync(path.join(__dirname, '../src/components/MyProfileModal.tsx'), 'utf8');
  const forgotSrc = fs.readFileSync(path.join(__dirname, '../src/pages/ForgotPasswordPage.tsx'), 'utf8');
  const resetSrc = fs.readFileSync(path.join(__dirname, '../src/pages/ResetPasswordPage.tsx'), 'utf8');
  const adminResetSrc = fs.readFileSync(
    path.join(__dirname, '../src/components/AdminResetPasswordModal.tsx'),
    'utf8',
  );

  assert.match(appSrc, /path="\/forgot-password"/);
  assert.match(appSrc, /path="\/reset-password"/);
  assert.match(loginSrc, /to="\/forgot-password"/);
  assert.match(loginSrc, /Quên mật khẩu\?/);
  assert.match(navbarSrc, /MyProfileModal/);

  for (const [name, src] of [
    ['MyProfileModal.tsx', profileSrc],
    ['ForgotPasswordPage.tsx', forgotSrc],
    ['ResetPasswordPage.tsx', resetSrc],
    ['AdminResetPasswordModal.tsx', adminResetSrc],
  ]) {
    assert.doesNotMatch(src, /\b(?:indigo|purple)-/, `${name} phải dùng Enterprise ATS Blue`);
    assert.doesNotMatch(src, /backdrop-blur/, `${name} không dùng glassmorphism`);
  }
});
