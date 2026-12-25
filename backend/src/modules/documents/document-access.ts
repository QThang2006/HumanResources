import { DocumentVisibility } from '../../entities/document.entity';
import { UserRole } from '../../entities/user.entity';

export function readableDocumentVisibilities(role: unknown): DocumentVisibility[] {
  switch (role) {
    case UserRole.SUPERADMIN:
    case UserRole.HR:
      return Object.values(DocumentVisibility);
    case UserRole.MANAGER:
      return [DocumentVisibility.ALL_EMPLOYEES, DocumentVisibility.MANAGERS_ONLY];
    case UserRole.EMPLOYEE:
      return [DocumentVisibility.ALL_EMPLOYEES];
    default:
      return [];
  }
}

export function canReadDocument(document: { visibility?: string }, role: unknown): boolean {
  // Existing records receive ALL_EMPLOYEES in the migration.
  return readableDocumentVisibilities(role).includes(
    (document.visibility ?? DocumentVisibility.ALL_EMPLOYEES) as DocumentVisibility,
  );
}

// Conversation sources are stored as titles by SCRUM-29. If a title is ambiguous,
// a restricted document with that title takes precedence over a public namesake.
export function redactDocumentHistory<T extends { role: string; content: string; sourceDocuments?: string[] | null }>(
  messages: T[], documents: Array<{ title: string; visibility?: string }>, role: unknown,
): T[] {
  return messages.map(message => {
    const sources = Array.isArray(message.sourceDocuments) ? message.sourceDocuments : [];
    const forbidden = sources.some(title => {
      const matches = documents.filter(document => document.title === title);
      return !matches.length || matches.some(document => !canReadDocument(document, role));
    });
    return message.role === 'assistant' && forbidden
      ? { ...message, content: 'Nội dung tham chiếu không còn thuộc quyền truy cập hiện tại.', sourceDocuments: [] }
      : message;
  });
}
