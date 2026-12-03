import { apiClient } from './client';

export type DocumentVisibility = 'ALL_EMPLOYEES' | 'MANAGERS_ONLY' | 'HR_ADMIN_ONLY';

export interface KnowledgeDocument {
    id: number;
    title: string;
    fileUrl: string;
    fileType: string;
    status: 'PROCESSING' | 'READY' | 'FAILED';
    visibility?: DocumentVisibility;
    processingError?: string | null;
    extractionMethod?: 'TEXT' | 'OCR' | null;
    uploadedBy: number;

    uploader: {
        id: number;
        name: string;
        email: string;
    } | null;

    chunkCount: number;
    createdAt: string;
}

export interface RagSearchResult {
    chunkId: number;
    documentId: number;
    documentTitle: string;
    chunkIndex: number;
    content: string;
    similarity: number;
}

export interface RagWorkflowSearchResponse {
    workflow: string;
    answer: string;
    sources: Array<{
        chunkId: number;
        documentId: number;
        documentTitle: string;
        similarity: number;
        chunkIndex?: number;
        excerpt?: string;
        excerptIsPartial?: boolean;
    }>;
    results: RagSearchResult[];
    suggestedFollowUpQuestions: string[];
    requiresHrIntervention: boolean;
    aiGenerated: boolean;
}

export const documentsApi = {
    getAll: async (): Promise<KnowledgeDocument[]> => {
        return apiClient.get('/documents');
    },

    uploadPdf: async (
        file: File,
        visibility: DocumentVisibility = 'ALL_EMPLOYEES',
    ): Promise<{
        id: number;
        title: string;
        status: string;
        chunkCount: number;
        message: string;
    }> => {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('visibility', visibility);

        return apiClient.post('/documents/upload', formData);
    },

    delete: async (
        documentId: number,
    ): Promise<{ id: number; message: string }> => {
        return apiClient.delete(`/documents/${documentId}`);
    },

    search: async (
        query: string,
        topK: number = 3,
    ): Promise<RagSearchResult[]> => {
        return apiClient.post('/documents/search', {
            query,
            topK,
        });
    },

    searchThroughWorkflow: async (
        query: string,
        topK: number = 3,
    ): Promise<RagWorkflowSearchResponse> => {
        return apiClient.post('/documents/workflow-search', {
            query,
            topK,
        });
    },
};
