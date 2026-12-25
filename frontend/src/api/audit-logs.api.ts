import { apiClient } from './client';

export interface AuditLogEntry {
  id: number;
  action: string;
  actorIp: string | null;
  targetEmail: string | null;
  details: string | null;
  createdAt: string;
}

export interface AuditLogListResponse {
  items: AuditLogEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export const auditLogsApi = {
  list: async (params?: {
    action?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<AuditLogListResponse> => {
    const query = new URLSearchParams();
    if (params?.action && params.action !== 'ALL') query.set('action', params.action);
    if (params?.search?.trim()) query.set('search', params.search.trim());
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    const qs = query.toString();
    return apiClient.get(`/audit-logs${qs ? `?${qs}` : ''}`);
  },

  getActions: async (): Promise<string[]> => {
    return apiClient.get('/audit-logs/actions');
  },
};
