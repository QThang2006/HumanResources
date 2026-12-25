import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authApi } from '../api/auth.api';
import type { UserRole } from '../types';
import {
  DEMO_ACCOUNTS,
  getDefaultRouteForRole,
  getDemoAccountByRole,
  isDemoModeEnabled,
} from '../utils/demo-mode';
import {
  Bot,
  ShieldCheck,
  UserCheck,
  Briefcase,
  User,
  LogIn,
  KeyRound,
  Mail,
  CheckCircle2,
  Loader2,
} from 'lucide-react';

const ROLE_ICON: Record<UserRole, React.ComponentType<{ className?: string }>> = {
  SUPERADMIN: ShieldCheck,
  HR: Briefcase,
  MANAGER: UserCheck,
  EMPLOYEE: User,
};

const TONE_STYLES: Record<
  'rose' | 'blue' | 'amber' | 'emerald',
  {
    buttonHover: string;
    iconBg: string;
    titleHover: string;
    arrowText: string;
  }
> = {
  rose: {
    buttonHover: 'hover:border-rose-400 hover:bg-rose-50/40',
    iconBg: 'bg-rose-100 text-rose-600',
    titleHover: 'group-hover:text-rose-600',
    arrowText: 'text-rose-600',
  },
  blue: {
    buttonHover: 'hover:border-blue-400 hover:bg-blue-50/40',
    iconBg: 'bg-blue-100 text-blue-600',
    titleHover: 'group-hover:text-blue-600',
    arrowText: 'text-blue-600',
  },
  amber: {
    buttonHover: 'hover:border-amber-400 hover:bg-amber-50/40',
    iconBg: 'bg-amber-100 text-amber-600',
    titleHover: 'group-hover:text-amber-600',
    arrowText: 'text-amber-600',
  },
  emerald: {
    buttonHover: 'hover:border-emerald-400 hover:bg-emerald-50/40',
    iconBg: 'bg-emerald-100 text-emerald-600',
    titleHover: 'group-hover:text-emerald-600',
    arrowText: 'text-emerald-600',
  },
};

export const LoginPage: React.FC = () => {
  const { user, setAuthSession, logout, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const demoMode = isDemoModeEnabled();

  const [email, setEmail] = useState(demoMode ? 'superadmin@company.com' : '');
  const [password, setPassword] = useState(demoMode ? 'admin123' : '');
  const [errorMessage, setErrorMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const executeLogin = async (targetEmail: string, targetPass: string) => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      const res = await authApi.login({ email: targetEmail, password: targetPass });
      setAuthSession(res.user, res.accessToken);
      navigate(getDefaultRouteForRole(res.user.role));
    } catch (err: any) {
      setErrorMessage(err.message || 'Email hoặc mật khẩu không chính xác.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRoleQuickFill = (role: UserRole) => {
    const account = getDemoAccountByRole(role);
    setEmail(account.email);
    setPassword(account.password);
    void executeLogin(account.email, account.password);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeLogin(email, password);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-xl border border-slate-200 p-8 shadow-sm">
        {/* Logo & Tiêu đề */}
        <div className="text-center mb-6">
          <div className="w-12 h-12 bg-blue-600 text-white rounded-xl flex items-center justify-center mx-auto mb-3 shadow-sm">
            <Bot className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
            Đăng Nhập Cổng Nội Bộ
          </h1>
          <p className="text-xs text-slate-500 mt-1 font-medium">
            Hệ thống Quản trị Tuyển dụng & Nhân sự TalentHunt ATS
          </p>
        </div>

        {/* Trạng thái nếu đã đăng nhập */}
        {isAuthenticated && user && (
          <div className="mb-6 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-left">
            <div className="flex items-center gap-2 text-emerald-800 text-xs font-bold mb-1">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              Đang đăng nhập: {user.fullName}
            </div>
            <div className="text-[11px] text-emerald-700 mb-3">
              Vai trò: <span className="font-bold underline">{user.role}</span> (
              {user.jobTitle || 'Cán bộ nhân viên'})
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => navigate(getDefaultRouteForRole(user.role))}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2 rounded-lg transition-colors text-center shadow-sm"
              >
                Vào Hệ Thống &rarr;
              </button>
              <button
                type="button"
                onClick={logout}
                className="px-3 bg-white hover:bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold py-2 rounded-lg transition-colors"
              >
                Đăng Xuất
              </button>
            </div>
          </div>
        )}

        {/* Form Đăng Nhập Tiêu Chuẩn */}
        <form onSubmit={handleFormSubmit} className="space-y-4 mb-6 text-left">
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-medium">
              {errorMessage}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Email công vụ:
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="vd: superadmin@company.com, hr@company.com..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-600 focus:border-blue-600 placeholder:text-slate-400"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">
                Mật khẩu:
              </label>
              <Link
                to="/forgot-password"
                className="text-xs font-semibold text-blue-600 hover:text-blue-700 transition-colors"
              >
                Quên mật khẩu?
              </Link>
            </div>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Nhập mật khẩu..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-600 focus:border-blue-600 placeholder:text-slate-400"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold h-10 rounded-lg text-sm flex items-center justify-center gap-2 shadow-sm transition-colors"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Đang xác thực...
              </>
            ) : (
              <>
                <LogIn className="w-4 h-4" />
                Đăng Nhập
              </>
            )}
          </button>
        </form>

        {/* 4 Nút Đăng Nhập Nhanh Cho Chế Độ Demo (chỉ hiển thị khi VITE_DEMO_MODE=true) */}
        {demoMode && (
          <>
            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200"></div>
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-3 text-slate-500 font-medium text-xs">
                  Chế độ Demo — Chọn nhanh 4 vai trò (RBAC)
                </span>
              </div>
            </div>

            <div className="space-y-2.5" data-testid="demo-role-quick-login">
              {DEMO_ACCOUNTS.map((account) => {
                const Icon = ROLE_ICON[account.role];
                const tone = TONE_STYLES[account.tone];
                return (
                  <button
                    key={account.role}
                    type="button"
                    disabled={isLoading}
                    onClick={() => handleRoleQuickFill(account.role)}
                    className={`w-full flex items-center justify-between p-3 rounded-lg border border-slate-200 ${tone.buttonHover} transition-colors text-left group disabled:opacity-50`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 shrink-0 rounded-lg ${tone.iconBg} flex items-center justify-center`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span
                          className={`text-xs font-semibold text-slate-900 block truncate ${tone.titleHover}`}
                        >
                          {account.label}
                        </span>
                        <span className="text-[10px] text-slate-500 block truncate">
                          {account.email} • {account.description}
                        </span>
                      </div>
                    </div>
                    <span
                      className={`text-xs ${tone.arrowText} font-bold shrink-0 ml-2 opacity-0 group-hover:opacity-100 transition-opacity`}
                    >
                      Vào &rarr;
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
