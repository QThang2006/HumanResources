import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  X,
} from 'lucide-react';
import { usersApi } from '../api/users.api';
import type { ManagedUser } from './user-management';

interface AdminResetPasswordModalProps {
  user: ManagedUser | null;
  onClose: () => void;
  onSuccess?: (message: string) => void;
}

export const AdminResetPasswordModal: React.FC<AdminResetPasswordModalProps> = ({
  user,
  onClose,
  onSuccess,
}) => {
  const [mode, setMode] = useState<'TEMP_PASSWORD' | 'RESET_LINK'>('TEMP_PASSWORD');
  const [customPassword, setCustomPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{
    message: string;
    temporaryPassword?: string;
    resetUrl?: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!user) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode === 'TEMP_PASSWORD' && customPassword.trim() && customPassword.trim().length < 8) {
      setError('Mật khẩu đặt lại phải có tối thiểu 8 ký tự (hoặc để trống để hệ thống tự sinh).');
      return;
    }

    setBusy(true);
    try {
      const res = await usersApi.resetPassword(user.id, {
        mode,
        ...(mode === 'TEMP_PASSWORD' && customPassword.trim()
          ? { newPassword: customPassword.trim() }
          : {}),
      });
      setResult({
        message: res.message,
        temporaryPassword: res.temporaryPassword,
        resetUrl: res.resetUrl,
      });
      onSuccess?.(res.message);
    } catch (err: any) {
      setError(err?.message || 'Không thể đặt lại mật khẩu. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-reset-password-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h3 id="admin-reset-password-title" className="text-sm font-bold text-slate-900">
                Đặt Lại Mật Khẩu Nhân Viên
              </h3>
              <p className="text-xs text-slate-500">
                {user.fullName} ({user.email})
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {result ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{result.message}</span>
              </div>

              {(result.temporaryPassword || result.resetUrl) && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <p className="text-xs font-semibold text-slate-700">
                    {result.temporaryPassword ? 'Mật khẩu tạm thời mới:' : 'Liên kết đặt lại (15 phút):'}
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 break-all rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-mono text-slate-900">
                      {result.temporaryPassword || result.resetUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(result.temporaryPassword || result.resetUrl || '')
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? 'Đã chép' : 'Chép'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  Hoàn tất
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setMode('TEMP_PASSWORD')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                    mode === 'TEMP_PASSWORD'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Cấp mật khẩu mới
                </button>
                <button
                  type="button"
                  onClick={() => setMode('RESET_LINK')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                    mode === 'RESET_LINK'
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Gửi link (15 phút)
                </button>
              </div>

              {mode === 'TEMP_PASSWORD' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Mật khẩu mới (để trống sẽ tự sinh ngẫu nhiên 12 ký tự)
                  </label>
                  <input
                    type="text"
                    value={customPassword}
                    onChange={(e) => setCustomPassword(e.target.value)}
                    placeholder="Nhập tối thiểu 8 ký tự hoặc bỏ trống..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                  />
                </div>
              ) : (
                <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  Hệ thống sẽ sinh mã khôi phục dùng 1 lần (lưu dạng SHA-256, hiệu lực 15 phút) và
                  gửi email tới <strong>{user.email}</strong>.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Đang xử lý...
                    </>
                  ) : (
                    'Xác nhận đặt lại'
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
