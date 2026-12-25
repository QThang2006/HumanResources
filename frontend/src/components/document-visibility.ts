import type { DocumentVisibility } from '../api/documents.api';

export const documentVisibilityLabels: Record<DocumentVisibility, string> = {
  ALL_EMPLOYEES: 'Toàn bộ nhân viên',
  MANAGERS_ONLY: 'Quản lý, HR và Super Admin',
  HR_ADMIN_ONLY: 'Chỉ HR và Super Admin',
};
