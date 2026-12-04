const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

async function ensureDepartment(conn, name, code, description) {
  const [rows] = await conn.query('SELECT id FROM departments WHERE name = ? OR code = ? LIMIT 1', [
    name,
    code,
  ]);
  if (rows.length > 0) {
    return rows[0].id;
  }
  const [res] = await conn.query(
    'INSERT INTO departments (name, code, description) VALUES (?, ?, ?)',
    [name, code, description],
  );
  console.log(`  ✅ Đã tạo phòng ban: ${name} (ID: ${res.insertId})`);
  return res.insertId;
}

async function ensureDemoUser(conn, user) {
  const [existing] = await conn.query('SELECT id, role FROM users WHERE email = ? LIMIT 1', [
    user.email,
  ]);
  if (existing.length > 0) {
    console.log(`  ℹ️ [${user.role}] ${user.email} đã tồn tại (ID: ${existing[0].id}) — giữ nguyên.`);
    return existing[0].id;
  }

  const [res] = await conn.query(
    `INSERT INTO users (full_name, email, password_hash, role, job_title, department_id, manager_id, phone, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      user.fullName,
      user.email,
      user.passwordHash,
      user.role,
      user.jobTitle,
      user.departmentId,
      user.managerId || null,
      user.phone,
    ],
  );
  console.log(`  ✅ [${user.role}] ${user.email} (ID: ${res.insertId})`);
  return res.insertId;
}

async function seedUsers() {
  const dbHost = process.env.DB_HOST || 'localhost';
  const dbPort = parseInt(process.env.DB_PORT || '3306', 10);
  const dbUser = process.env.DB_USERNAME || 'root';
  const dbPassword = process.env.DB_PASSWORD || '';
  const dbDatabase = process.env.DB_DATABASE || 'hr_enterprise_db';

  console.log(`🔌 Kết nối tới MySQL [${dbDatabase}] tại ${dbHost}:${dbPort}...`);
  const conn = await mysql.createConnection({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    database: dbDatabase,
  });

  try {
    console.log('🏢 Đảm bảo 2 phòng ban chuẩn cho tài khoản Demo...');
    const techDeptId = await ensureDepartment(
      conn,
      'Kỹ Thuật & AI',
      'TECH',
      'Phát triển sản phẩm và ứng dụng AI',
    );
    const hrDeptId = await ensureDepartment(
      conn,
      'Nhân Sự & Đào Tạo',
      'HR',
      'Quản trị nhân tài và văn hóa',
    );

    const demoPassword = process.env.DEMO_DEFAULT_PASSWORD || 'admin123';
    console.log(`🔑 Chuẩn bị mã hóa mật khẩu Demo (${demoPassword})...`);
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(demoPassword, salt);

    console.log('👤 Đảm bảo đủ 4 tài khoản Demo cho 4 vai trò (RBAC)...');

    await ensureDemoUser(conn, {
      fullName: 'Nguyễn Văn Quản Trị',
      email: 'superadmin@company.com',
      passwordHash,
      role: 'SUPERADMIN',
      jobTitle: 'Hệ Thống Trưởng',
      departmentId: techDeptId,
      phone: '0901111222',
    });

    await ensureDemoUser(conn, {
      fullName: 'Lê Thị Thu Thảo',
      email: 'hr@company.com',
      passwordHash,
      role: 'HR',
      jobTitle: 'Trưởng Nhóm Tuyển Dụng',
      departmentId: hrDeptId,
      phone: '0903333444',
    });

    const managerId = await ensureDemoUser(conn, {
      fullName: 'Trần Văn Minh',
      email: 'manager@company.com',
      passwordHash,
      role: 'MANAGER',
      jobTitle: 'Trưởng Phòng Kỹ Thuật',
      departmentId: techDeptId,
      phone: '0905555666',
    });

    await ensureDemoUser(conn, {
      fullName: 'Phạm Hồng Quân',
      email: 'employee@company.com',
      passwordHash,
      role: 'EMPLOYEE',
      jobTitle: 'Kỹ Sư Phần Mềm Mới',
      departmentId: techDeptId,
      managerId,
      phone: '0907777888',
    });

    console.log('\n🎉 ĐỒNG BỘ 4 TÀI KHOẢN DEMO 4 ROLE THÀNH CÔNG!');
    console.log(`Mật khẩu mặc định cho 4 tài khoản Demo mới tạo: ${demoPassword}`);
  } catch (error) {
    console.error('❌ Lỗi khi seed users:', error.message);
  } finally {
    await conn.end();
  }
}

seedUsers();
