import { useId } from 'react';
import type { DocumentVisibility } from '../api/documents.api';
import { documentVisibilityLabels } from './document-visibility';

export function DocumentVisibilityField({ value, onChange, disabled = false }: {
  value: DocumentVisibility; onChange: (value: DocumentVisibility) => void; disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="mt-5">
      <label htmlFor={id} className="block text-sm font-semibold text-slate-900">Ai được xem tài liệu?</label>
      <select id={id} value={value} disabled={disabled} aria-describedby={`${id}-hint`}
        onChange={event => onChange(event.target.value as DocumentVisibility)}
        className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50">
        {Object.entries(documentVisibilityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <p id={`${id}-hint`} className="mt-2 text-xs leading-5 text-slate-600">Quyền này áp dụng cho tra cứu Kho tri thức và câu trả lời của AI Copilot.</p>
    </div>
  );
}
