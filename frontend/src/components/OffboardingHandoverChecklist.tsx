import { useRef, useState } from 'react';
import type { OffboardingCase, OffboardingHandoverInput } from '../api/offboarding.api';

const ITEMS = [
  { key: 'itHandoverConfirmed', time: 'itHandoverConfirmedAt', label: 'IT đã thu hồi tài sản và quyền truy cập' },
  { key: 'financeSettled', time: 'financeSettledAt', label: 'Kế toán đã hoàn tất quyết toán' },
  { key: 'workHandoverConfirmed', time: 'workHandoverConfirmedAt', label: 'Đã bàn giao công việc và tài liệu' },
] as const;

type Props = {
  record: OffboardingCase;
  busy: boolean;
  onSave?: (input: OffboardingHandoverInput) => Promise<void>;
};

function confirmedDate(value: string) {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Đã xác nhận'
    : `Đã xác nhận lúc ${new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' }).format(parsed)}`;
}

export function OffboardingHandoverChecklist({ record, busy, onSave }: Props) {
  const [draft, setDraft] = useState<OffboardingHandoverInput>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const completed = ITEMS.filter(item => record.handover?.[item.time]).length;
  const pending = ITEMS.filter(item => draft[item.key] && !record.handover?.[item.time]);
  const readOnly = record.status === 'CANCELLED' || !onSave;

  const save = async () => {
    if (lock.current || busy || readOnly || !pending.length) return;
    const input: OffboardingHandoverInput = {};
    pending.forEach(item => { input[item.key] = true; });
    lock.current = true; setSaving(true); setError('');
    try { await onSave?.(input); setDraft({}); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể lưu xác nhận. Hãy thử lại.'); }
    finally { lock.current = false; setSaving(false); }
  };

  return <section className="tv4-off-handover" aria-labelledby="tv4-off-handover-title" aria-busy={saving}>
    <div className="tv4-off-handover-heading"><h4 id="tv4-off-handover-title">Bàn giao thực tế</h4><span aria-live="polite">{completed}/3 hoàn tất</span></div>
    <progress max={3} value={completed} aria-label="Tiến độ bàn giao thực tế" />
    <p className="tv4-off-note">{completed === 3 ? 'Đã xác nhận đủ ba hạng mục bàn giao.' : readOnly ? 'Các xác nhận bàn giao đã lưu được hiển thị bên dưới.' : 'Xác nhận sau khi kiểm tra bàn giao, rồi bấm Lưu xác nhận. Các mốc đã lưu được giữ nguyên.'}</p>
    <fieldset disabled={busy || saving || readOnly}>
      <legend className="sr-only">Các hạng mục bàn giao cần xác nhận</legend>
      {ITEMS.map(item => {
        const timestamp = record.handover?.[item.time];
        return <label key={item.key} className={timestamp ? 'is-confirmed' : ''}>
          <input type="checkbox" checked={Boolean(timestamp || draft[item.key])} disabled={Boolean(timestamp)}
            onChange={event => { setDraft(current => { const next = { ...current }; if (event.target.checked) next[item.key] = true; else delete next[item.key]; return next; }); setError(''); }} />
          <span><strong>{item.label}</strong><small>{timestamp ? confirmedDate(timestamp) : draft[item.key] ? 'Chờ lưu xác nhận' : 'Chưa xác nhận'}</small></span>
        </label>;
      })}
    </fieldset>
    {error && <p className="tv4-off-error" role="alert">{error}</p>}
    {record.status === 'CANCELLED' ? <p className="tv4-off-note">Hồ sơ đã hủy. Các xác nhận đã lưu được giữ để đối chiếu.</p>
      : onSave && completed < 3 && <div className="tv4-off-handover-actions">
        <button type="button" className="tv4-user-button" disabled={busy || saving || !pending.length} onClick={() => { setDraft({}); setError(''); }}>Bỏ chọn</button>
        <button type="button" className="tv4-user-button is-primary" disabled={busy || saving || !pending.length} onClick={() => void save()}>{saving ? 'Đang lưu…' : 'Lưu xác nhận'}</button>
      </div>}
  </section>;
}
