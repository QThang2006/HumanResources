import { apiClient } from './client';
import type {
  EmployeeMood,
  OnboardingTasksResponse,
  ToggleTaskResponse,
  SeedTasksResponse,
  ChatCopilotResponse,
} from '../types';

export interface CheckInMoodPayload {
  mood: 'GREAT' | 'NORMAL' | 'STRESSED';
  feedbackText?: string;
}

export const onboardingApi = {
  getTasks: async (): Promise<OnboardingTasksResponse> => {
    return apiClient.get('/onboarding/tasks');
  },

  getTodayMood: async (): Promise<EmployeeMood | null> => {
    return apiClient.get('/onboarding/mood/today');
  },

  getMoodHistory: async (): Promise<EmployeeMood[]> => {
    return apiClient.get('/onboarding/mood/history');
  },

  toggleTask: async (taskId: number): Promise<ToggleTaskResponse> => {
    return apiClient.patch(`/onboarding/tasks/${taskId}/toggle`);
  },

  seedTasks: async (): Promise<SeedTasksResponse> => {
    return apiClient.post('/onboarding/seed-tasks');
  },

  checkInMood: async (payload: CheckInMoodPayload): Promise<EmployeeMood> => {
    return apiClient.post('/onboarding/mood', payload);
  },

  getBurnoutAlerts: async (): Promise<any[]> => {
    return apiClient.get('/onboarding/burnout-alerts');
  },

  getTeamMood: async (departmentId?: number): Promise<any> => {
    return apiClient.get('/onboarding/team-mood', {
      params: departmentId ? { departmentId } : undefined,
    });
  },

  resolveBurnout: async (moodId: number, note?: string): Promise<any> => {
    return apiClient.patch(`/onboarding/mood/${moodId}/resolve`, { note });
  },

  getTrainings: async (): Promise<any[]> => {
    return apiClient.get('/onboarding/trainings');
  },

  updateTrainingProgress: async (assignmentId: number, progressPercent: number): Promise<any> => {
    return apiClient.patch(`/onboarding/trainings/${assignmentId}/progress`, { progressPercent });
  },

  getTeamOnboarding: async (departmentId?: number): Promise<TeamOnboardingResponse> => {
    return apiClient.get('/onboarding/team-onboarding', {
      params: departmentId ? { departmentId } : undefined,
    });
  },

  createEmployeeTask: async (payload: {
    userId: number;
    title: string;
    description?: string;
    category: OnboardingTaskCategory;
    dueDay: number;
  }): Promise<MutateEmployeeTaskResponse> => {
    return apiClient.post('/onboarding/tasks', payload);
  },

  updateEmployeeTask: async (
    taskId: number,
    payload: {
      title?: string;
      description?: string;
      category?: OnboardingTaskCategory;
      dueDay?: number;
    },
  ): Promise<MutateEmployeeTaskResponse> => {
    return apiClient.patch(`/onboarding/tasks/${taskId}`, payload);
  },

  deleteEmployeeTask: async (taskId: number): Promise<DeleteEmployeeTaskResponse> => {
    return apiClient.delete(`/onboarding/tasks/${taskId}`);
  },

  getTemplates: async (departmentId?: number): Promise<OnboardingTemplatesResponse> => {
    return apiClient.get('/onboarding/templates', {
      params: departmentId ? { departmentId } : undefined,
    });
  },

  createTemplate: async (payload: {
    departmentId?: number | null;
    title: string;
    description?: string;
    category: OnboardingTaskCategory;
    dueDay: number;
  }): Promise<{ template: OnboardingTemplateItem; message: string }> => {
    return apiClient.post('/onboarding/templates', payload);
  },

  updateTemplate: async (
    templateId: number,
    payload: {
      title?: string;
      description?: string;
      category?: OnboardingTaskCategory;
      dueDay?: number;
      isActive?: boolean;
    },
  ): Promise<{ template: OnboardingTemplateItem; message: string }> => {
    return apiClient.patch(`/onboarding/templates/${templateId}`, payload);
  },

  deleteTemplate: async (
    templateId: number,
  ): Promise<{ deletedTemplateId: number; message: string }> => {
    return apiClient.delete(`/onboarding/templates/${templateId}`);
  },

  getCopilotHistory: async (): Promise<CopilotHistoryResponse> => {
    return apiClient.get('/onboarding/chat/history');
  },

  clearCopilotHistory: async (): Promise<{
    cleared: boolean;
    deletedCount: number;
    message: string;
  }> => {
    return apiClient.delete('/onboarding/chat/history');
  },

  chatWithCopilot: async (message: string): Promise<ChatCopilotResponse> => {
    return apiClient.post('/onboarding/chat', { message }, { timeout: 35000 });
  },
};

export interface CopilotHistoryMessage {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  sourceDocuments?: string[];
  createdAt: string;
}

export interface CopilotHistoryResponse {
  userId: number;
  messages: CopilotHistoryMessage[];
}

export type OnboardingTaskCategory = 'PAPERWORK' | 'EQUIPMENT' | 'TRAINING' | 'MEETING';

export interface MutateEmployeeTaskResponse {
  task: TeamOnboardingTaskItem;
  progressPercent: number;
  totalTasks: number;
  completedTasks: number;
  message: string;
}

export interface DeleteEmployeeTaskResponse {
  deletedTaskId: number;
  userId: number;
  progressPercent: number;
  totalTasks: number;
  completedTasks: number;
  message: string;
}

export interface OnboardingTemplateItem {
  id: number;
  departmentId: number | null;
  title: string;
  description?: string | null;
  category: OnboardingTaskCategory;
  dueDay: number;
  sortOrder?: number;
  isActive: boolean;
}

export interface OnboardingTemplatesResponse {
  departmentId: number | null;
  departmentName: string | null;
  companyTemplates: OnboardingTemplateItem[];
  departmentTemplates: OnboardingTemplateItem[];
  presetSuggestions: Array<{
    title: string;
    description: string;
    category: OnboardingTaskCategory;
    dueDay: number;
    sortOrder: number;
  }>;
}

export interface TeamOnboardingTaskItem {
  id: number;
  title: string;
  description?: string;
  category: string;
  dueDay: number;
  isCompleted: boolean;
  completedAt?: string | null;
}

export interface TeamOnboardingEmployee {
  userId: number;
  fullName: string;
  email: string;
  jobTitle?: string | null;
  phone?: string | null;
  totalTasks: number;
  completedTasks: number;
  progressPercent: number;
  tasks: TeamOnboardingTaskItem[];
}

export interface TeamOnboardingResponse {
  departmentId?: number;
  departmentName: string;
  departments: Array<{ id: number; name: string; code?: string }>;
  canSwitchDepartment?: boolean;
  summary: {
    totalEmployees: number;
    completedAllCount: number;
    inProgressCount: number;
    averageProgress: number;
  };
  employees: TeamOnboardingEmployee[];
}