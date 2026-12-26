const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('[SCRUM-32] App, Navbar, AdminSettingsPage tích hợp ExecutiveDashboard, AuditLogsPanel & NotificationBell chuẩn Enterprise ATS Blue', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '../src/App.tsx'), 'utf8');
  const navbarSrc = fs.readFileSync(path.join(__dirname, '../src/components/Navbar.tsx'), 'utf8');
  const settingsSrc = fs.readFileSync(path.join(__dirname, '../src/pages/AdminSettingsPage.tsx'), 'utf8');
  const dashSrc = fs.readFileSync(path.join(__dirname, '../src/pages/ExecutiveDashboardPage.tsx'), 'utf8');
  const auditSrc = fs.readFileSync(path.join(__dirname, '../src/components/AuditLogsPanel.tsx'), 'utf8');
  const bellSrc = fs.readFileSync(path.join(__dirname, '../src/components/NotificationBell.tsx'), 'utf8');

  assert.match(appSrc, /path="\/admin\/dashboard"/);
  assert.match(appSrc, /path="\/admin\/dashboard"[\s\S]*?allowedRoles=\{\['SUPERADMIN', 'HR'\]\}/);
  assert.match(navbarSrc, /to="\/admin\/dashboard"/);
  const managerNavMatch = navbarSrc.match(/user\?\.role === 'MANAGER' && \([\s\S]*?\)\}/);
  assert.ok(managerNavMatch, 'Phải có khối Navbar của MANAGER');
  assert.doesNotMatch(managerNavMatch[0], /\/admin\/dashboard/, 'MANAGER không được thấy link Tổng Quan HR toàn công ty');
  assert.match(navbarSrc, /<NotificationBell \/>/);
  assert.match(settingsSrc, /Nhật ký hệ thống/);
  assert.match(settingsSrc, /<AuditLogsPanel \/>/);

  assert.match(dashSrc, /Xuất CSV Nhân sự/);
  assert.match(dashSrc, /Xuất CSV Tuyển dụng/);
  assert.match(dashSrc, /Xuất CSV Đào tạo/);
  assert.match(auditSrc, /Nhật Ký Hệ Thống/);
  assert.match(auditSrc, /Mở khóa IP/);
  assert.match(auditSrc, /authApi\.unblockIp/);
  assert.match(bellSrc, /Đọc hết/);

  for (const [name, src] of [
    ['ExecutiveDashboardPage.tsx', dashSrc],
    ['AuditLogsPanel.tsx', auditSrc],
    ['NotificationBell.tsx', bellSrc],
  ]) {
    assert.doesNotMatch(src, /\b(?:indigo|purple)-/, `${name} phải dùng Enterprise ATS Blue`);
    assert.doesNotMatch(src, /backdrop-blur/, `${name} không dùng glassmorphism`);
  }
});
