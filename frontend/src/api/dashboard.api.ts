import { apiClient } from './client';

export interface ExecutiveDashboardData {
  generatedAt: string;
  summary: {
    totalUsers: number;
    totalActiveUsers: number;
    totalInactiveUsers: number;
    totalDepartments: number;
    openJobs: number;
    totalJobs: number;
    totalApplications: number;
    monthlyApplications: number;
    hiredCount: number;
    onboardingCompletionRate: number;
    trainingCompletionRate: number;
    totalBurnoutCases: number;
    unresolvedBurnoutCases: number;
    activeOffboardingCases: number;
  };
  headcountByDepartment: Array<{
    departmentId: number | null;
    departmentName: string;
    total: number;
    active: number;
    managers: number;
    employees: number;
  }>;
  recruitmentFunnel: Array<{
    status: string;
    label: string;
    count: number;
    monthlyCount: number;
  }>;
  onboarding: {
    total: number;
    completed: number;
    pending: number;
    rate: number;
  };
  training: {
    total: number;
    completed: number;
    inProgress: number;
    assigned: number;
    overdue: number;
    rate: number;
  };
  moodHealth: {
    last30DaysTotal: number;
    great: number;
    normal: number;
    stressed: number;
    totalBurnoutCases: number;
    unresolvedBurnoutCases: number;
  };
}

export type DashboardExportType = 'employees' | 'recruitment' | 'training';

export const dashboardApi = {
  getExecutiveOverview: async (): Promise<ExecutiveDashboardData> => {
    return apiClient.get('/dashboard/executive');
  },

  downloadReportCsv: async (type: DashboardExportType): Promise<void> => {
    const token = localStorage.getItem('hr_access_token');
    const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api';
    const response = await fetch(`${baseUrl}/dashboard/export?type=${encodeURIComponent(type)}`, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

    if (!response.ok) {
      throw new Error('Không thể xuất báo cáo CSV. Vui lòng thử lại.');
    }

    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') || '';
    const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
    const filename =
      filenameMatch?.[1] || `bao-cao-${type}-${new Date().toISOString().slice(0, 10)}.csv`;

    const blobUrl = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = blobUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(blobUrl);
  },
};
