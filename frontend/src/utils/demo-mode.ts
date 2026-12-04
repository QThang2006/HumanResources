import type { UserRole } from '../types';

export interface DemoAccountConfig {
  role: UserRole;
  label: string;
  shortLabel: string;
  description: string;
  email: string;
  password: string;
  landingPath: string;
  tone: 'rose' | 'blue' | 'amber' | 'emerald';
}

export const DEMO_ACCOUNTS: readonly DemoAccountConfig[] = [
  {
    role: 'SUPERADMIN',
    label: 'SuperAdmin (IT Ops)',
    shortLabel: 'SuperAdmin',
    description: 'Quản trị RBAC, cấu hình hệ thống & giám sát toàn bộ',
    email: 'superadmin@company.com',
    password: 'admin123',
    landingPath: '/admin/settings',
    tone: 'rose',
  },
  {
    role: 'HR',
    label: 'HR (Talent Acquisition)',
    shortLabel: 'HR',
    description: 'Đăng Job AI, ATS Kanban, 1-Click Hire & Kho tri thức',
    email: 'hr@company.com',
    password: 'admin123',
    landingPath: '/admin/recruitment',
    tone: 'blue',
  },
  {
    role: 'MANAGER',
    label: 'Manager (Trưởng Phòng Tech)',
    shortLabel: 'Manager',
    description: 'Chấm điểm PV Kỹ thuật, Đào tạo & Team Mood',
    email: 'manager@company.com',
    password: 'admin123',
    landingPath: '/admin/recruitment',
    tone: 'amber',
  },
  {
    role: 'EMPLOYEE',
    label: 'Employee (Nhân Viên Mới)',
    shortLabel: 'Employee',
    description: 'Checklist 30 ngày, Mood Check-in, Copilot RAG & Đào tạo',
    email: 'employee@company.com',
    password: 'admin123',
    landingPath: '/employee/workspace',
    tone: 'emerald',
  },
] as const;

export function parseDemoModeFlag(rawValue: unknown): boolean {
  return String(rawValue ?? '').trim().toLowerCase() === 'true';
}

export function isDemoModeEnabled(): boolean {
  return parseDemoModeFlag(import.meta.env?.VITE_DEMO_MODE);
}

export function getDemoAccountByRole(role: UserRole): DemoAccountConfig {
  const found = DEMO_ACCOUNTS.find((account) => account.role === role);
  return found || DEMO_ACCOUNTS[0];
}

export function getDefaultRouteForRole(role: UserRole): string {
  return getDemoAccountByRole(role).landingPath;
}
