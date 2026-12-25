import { apiClient } from './client';

export type NotificationType = 'INTERVIEW' | 'TRAINING' | 'BURNOUT' | 'KPI' | 'SYSTEM';

export interface AppNotification {
  id: number;
  userId: number;
  type: NotificationType;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationListResponse {
  unreadCount: number;
  items: AppNotification[];
}

export const notificationsApi = {
  getMine: async (): Promise<NotificationListResponse> => {
    return apiClient.get('/notifications');
  },

  markAsRead: async (id: number): Promise<{ success: boolean; item: AppNotification }> => {
    return apiClient.patch(`/notifications/${id}/read`);
  },

  markAllAsRead: async (): Promise<{ success: boolean; updatedCount: number }> => {
    return apiClient.patch('/notifications/read-all');
  },
};
