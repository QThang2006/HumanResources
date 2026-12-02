import { apiClient } from './client';

export type KpiRating = 'EXCELLENT' | 'GOOD' | 'AVERAGE' | 'POOR';
export interface MyPerformanceReview {
  id: number;
  reviewPeriod: string;
  kpiScore: number;
  ratingRank: KpiRating;
  managerComment: string | null;
  createdAt: string;
  reviewer: { id: number; fullName: string } | null;
}

export const performanceReviewsApi = {
  getMyReviews: (signal?: AbortSignal): Promise<MyPerformanceReview[]> =>
    apiClient.get('/performance-reviews/my', { signal }),
};
