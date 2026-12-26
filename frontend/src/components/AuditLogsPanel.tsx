import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import { auditLogsApi, type AuditLogEntry } from '../api/audit-logs.api';
import { authApi } from '../api/auth.api';

function isSecurityBlockAction(action: string): boolean {
  const upper = action.toUpperCase();
  return (
    upper.includes('BRUTE') ||
    upper.includes('BLOCK') ||
    upper.includes('LOGIN_FAILED') ||
    upper.includes('SECURITY')
  );
}

function getActionBadgeClass(action: string): string {
  const upper = action.toUpperCase();
  if (
    upper.includes('FAIL') ||
    upper.includes('BRUTE') ||
    upper.includes('DELETE') ||
    upper.includes('INCIDENT')
  ) {
    return 'border-rose-200 bg-rose-50 text-rose-700';
  }
  if (
    upper.includes('ROLE') ||
    upper.includes('CONFIG') ||
    upper.includes('OFFBOARD') ||
    upper.includes('UPDATE')
  ) {
    return 'border-amber-200 bg-amber-50 text-amber-800';
  }
  if (upper.includes('HIRE') || upper.includes('CREATE')) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  }
  return 'border-blue-200 bg-blue-50 text-blue-700';
}

function formatDateTimeVn(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const AuditLogsPanel: React.FC = () => {
  const [items, setItems] = useState<AuditLogEntry[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [selectedAction, setSelectedAction] = useState('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unblockIpInput, setUnblockIpInput] = useState('');
  const [unblockingIp, setUnblockingIp] = useState<string | null>(null);
  const [unblockFeedback, setUnblockFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [res, actionList] = await Promise.all([
        auditLogsApi.list({
          action: selectedAction,
          search: appliedSearch,
          page,
          limit: 15,
        }),
        auditLogsApi.getActions().catch(() => [] as string[]),
      ]);
      setItems(res.items || []);
      setTotal(res.total || 0);
      setTotalPages(res.totalPages || 1);
      if (actionList.length > 0) setActions(actionList);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải nhật ký kiểm toán hệ thống.');
    } finally {
      setLoading(false);
    }
  }, [selectedAction, appliedSearch, page]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedSearch(searchTerm.trim());
  };

  const handleUnblockIp = async (targetIp: string) => {
    const cleanIp = targetIp.trim();
    if (!cleanIp || unblockingIp) return;
    setUnblockingIp(cleanIp);
    setUnblockFeedback(null);
    try {
      const res = await authApi.unblockIp(cleanIp);
      setUnblockFeedback({
        type: 'success',
        message: res?.message || `Đã gỡ phong tỏa địa chỉ IP [${cleanIp}].`,
      });
      setUnblockIpInput('');
      void fetchLogs();
    } catch (err: any) {
      setUnblockFeedback({
        type: 'error',
        message: err?.message || `Không thể mở khóa địa chỉ IP [${cleanIp}].`,
      });
    } finally {
      setUnblockingIp(null);
    }
  };

  const handleUnblockSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleUnblockIp(unblockIpInput);
  };

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-col gap-4 border-b border-slate-200 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Nhật Ký Hệ Thống (Audit Log)</h2>
            <p className="text-xs text-slate-500">
              Truy vết thao tác nhạy cảm: phân quyền, khóa tài khoản, tuyển dụng, thôi việc & an
              ninh đăng nhập ({total} bản ghi)
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void fetchLogs()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {/* Unblock IP Quick Action (SuperAdmin) */}
      <form
        onSubmit={handleUnblockSubmit}
        className="flex flex-col gap-2.5 border-b border-slate-200 bg-white px-5 py-3.5 sm:flex-row sm:items-center sm:px-7"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 shrink-0">
          <Unlock className="h-4 w-4 text-emerald-600" />
          <span>Mở khóa IP bị phong tỏa:</span>
        </div>
        <input
          type="text"
          value={unblockIpInput}
          onChange={(e) => setUnblockIpInput(e.target.value)}
          placeholder="Nhập địa chỉ IP cần gỡ khóa (VD: 113.161.x.x)..."
          aria-label="Địa chỉ IP cần mở khóa"
          className="h-9 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-600"
        />
        <button
          type="submit"
          disabled={!unblockIpInput.trim() || unblockingIp !== null}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {unblockingIp === unblockIpInput.trim() && unblockIpInput.trim() ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Unlock className="h-3.5 w-3.5" />
          )}
          Mở khóa IP
        </button>
      </form>

      {unblockFeedback && (
        <div
          role="status"
          className={`mx-5 mt-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium sm:mx-7 ${
            unblockFeedback.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {unblockFeedback.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{unblockFeedback.message}</span>
        </div>
      )}

      {/* Filters */}
      <form
        onSubmit={handleSearchSubmit}
        className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50 px-5 py-4 sm:flex-row sm:items-center sm:px-7"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm theo email, IP, hành động hoặc nội dung chi tiết..."
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
          />
        </div>

        <select
          value={selectedAction}
          onChange={(e) => {
            setSelectedAction(e.target.value);
            setPage(1);
          }}
          aria-label="Lọc theo loại hành động"
          className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
        >
          <option value="ALL">Tất cả hành động</option>
          {actions.map((act) => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>

        <button
          type="submit"
          className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 transition-colors"
        >
          Tìm kiếm
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="mx-5 mt-4 flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700 sm:mx-7"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div className="flex items-center justify-center py-16 text-xs text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
          Đang tải nhật ký kiểm toán...
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center text-xs text-slate-500">
          <FileSearch className="mb-2 h-8 w-8 text-slate-300" />
          <p className="font-semibold text-slate-700">Chưa có bản ghi nhật ký phù hợp</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Thời gian</th>
                <th className="px-4 py-3">Hành động</th>
                <th className="px-4 py-3">Tài khoản / Mục tiêu</th>
                <th className="px-4 py-3">Địa chỉ IP</th>
                <th className="px-5 py-3">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                    {formatDateTimeVn(log.createdAt)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${getActionBadgeClass(
                        log.action,
                      )}`}
                    >
                      {log.action}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {log.targetEmail || '—'}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600">
                    <div className="flex items-center gap-2">
                      <span>{log.actorIp || '—'}</span>
                      {log.actorIp &&
                        log.actorIp !== '127.0.0.1' &&
                        isSecurityBlockAction(log.action) && (
                          <button
                            type="button"
                            disabled={unblockingIp !== null}
                            onClick={() => void handleUnblockIp(log.actorIp!)}
                            title={`Gỡ phong tỏa ngay IP ${log.actorIp}`}
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-sans text-[10px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50"
                          >
                            <Unlock className="h-3 w-3" />
                            Mở khóa
                          </button>
                        )}
                    </div>
                  </td>
                  <td className="max-w-md truncate px-5 py-3 text-slate-600" title={log.details || ''}>
                    {log.details || '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3.5 text-xs text-slate-600 sm:px-7">
        <span>
          Trang <strong>{page}</strong> / <strong>{totalPages}</strong> (tổng {total} bản ghi)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Trước
          </button>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Sau
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </section>
  );
};
