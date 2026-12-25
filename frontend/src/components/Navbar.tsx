import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { MyProfileModal } from './MyProfileModal';
import { NotificationBell } from './NotificationBell';
import type { UserRole } from '../types';
import {
  DEMO_ACCOUNTS,
  getDefaultRouteForRole,
  isDemoModeEnabled,
} from '../utils/demo-mode';
import {
  BarChart3,
  Briefcase,
  Users,
  LayoutDashboard,
  Settings,
  Bot,
  LogOut,
  ClipboardCheck,
  GraduationCap,
  Repeat,
  ChevronDown,
  Check,
  Loader2,
} from 'lucide-react';

const DEMO_BADGE_CLASS: Record<'rose' | 'blue' | 'amber' | 'emerald', string> = {
  rose: 'border-rose-200 bg-rose-50 text-rose-700',
  blue: 'border-blue-200 bg-blue-50 text-blue-700',
  amber: 'border-amber-200 bg-amber-50 text-amber-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700',
};

export const Navbar: React.FC = () => {
  const { user, logout, isAuthenticated, switchDemoRole } = useAuth();
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const demoMode = isDemoModeEnabled();

  const [isDemoMenuOpen, setIsDemoMenuOpen] = useState(false);
  const [switchingRole, setSwitchingRole] = useState<UserRole | null>(null);
  const [switchError, setSwitchError] = useState('');
  const demoMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isDemoMenuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (demoMenuRef.current && !demoMenuRef.current.contains(event.target as Node)) {
        setIsDemoMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsDemoMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDemoMenuOpen]);

  const isActive = (path: string) => location.pathname === path;
  const handleLogout = () => {
    setIsProfileModalOpen(false);
    setIsDemoMenuOpen(false);
    logout();
    navigate('/login');
  };

  const handleDemoSwitch = async (targetRole: UserRole) => {
    if (switchingRole) return;
    if (user?.role === targetRole) {
      setIsDemoMenuOpen(false);
      navigate(getDefaultRouteForRole(targetRole));
      return;
    }

    setSwitchingRole(targetRole);
    setSwitchError('');
    try {
      const switchedUser = await switchDemoRole(targetRole);
      setIsDemoMenuOpen(false);
      navigate(getDefaultRouteForRole(switchedUser.role));
    } catch (err: any) {
      setSwitchError(err?.message || 'Không thể chuyển vai trò Demo.');
    } finally {
      setSwitchingRole(null);
    }
  };

  const navLinkClass = (path: string) =>
    `flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-xs font-medium transition-colors lg:px-3 lg:text-sm ${
      isActive(path)
        ? 'bg-blue-50 text-blue-600 font-semibold'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
    }`;

  const renderNavLinks = () => (
    <>
      {isAuthenticated && user?.role === 'HR' && (
        <>
          <Link to="/admin/dashboard" className={navLinkClass('/admin/dashboard')}>
            <BarChart3 className="h-4 w-4 shrink-0" />
            Tổng Quan HR
          </Link>

          <Link to="/admin/recruitment" className={navLinkClass('/admin/recruitment')}>
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            Bàn Tuyển Dụng ATS
          </Link>

          <Link to="/employee/workspace" className={navLinkClass('/employee/workspace')}>
            <Users className="h-4 w-4 shrink-0" />
            Giám sát Đội ngũ & Mood
          </Link>

          <Link to="/admin/settings" className={navLinkClass('/admin/settings')}>
            <Settings className="h-4 w-4 shrink-0" />
            Kho Tri Thức & Sổ Tay RAG
          </Link>

          <Link to="/careers" className={navLinkClass('/careers')}>
            <Briefcase className="h-4 w-4 shrink-0" />
            Cổng Việc Làm
          </Link>
        </>
      )}

      {isAuthenticated && user?.role === 'SUPERADMIN' && (
        <>
          <Link to="/admin/dashboard" className={navLinkClass('/admin/dashboard')}>
            <BarChart3 className="h-4 w-4 shrink-0" />
            Tổng Quan HR
          </Link>

          <Link to="/admin/recruitment" className={navLinkClass('/admin/recruitment')}>
            <ClipboardCheck className="h-4 w-4 shrink-0" />
            Góc Phỏng Vấn & Tuyển Dụng
          </Link>

          <Link to="/employee/workspace" className={navLinkClass('/employee/workspace')}>
            <Users className="h-4 w-4 shrink-0" />
            Giám sát Đội ngũ & Mood
          </Link>

          <Link to="/admin/settings" className={navLinkClass('/admin/settings')}>
            <Settings className="h-4 w-4 shrink-0" />
            Cài Đặt Hệ Thống
          </Link>

          <Link to="/careers" className={navLinkClass('/careers')}>
            <Briefcase className="h-4 w-4 shrink-0" />
            Cổng Việc Làm
          </Link>
        </>
      )}

      {isAuthenticated && user?.role === 'MANAGER' && (
        <>
          <Link to="/admin/dashboard" className={navLinkClass('/admin/dashboard')}>
            <BarChart3 className="h-4 w-4 shrink-0" />
            Tổng Quan HR
          </Link>

          <Link to="/admin/recruitment" className={navLinkClass('/admin/recruitment')}>
            <ClipboardCheck className="h-4 w-4 shrink-0" />
            Góc Phỏng Vấn Chuyên Môn
          </Link>

          <Link to="/admin/settings" className={navLinkClass('/admin/settings')}>
            <GraduationCap className="h-4 w-4 shrink-0" />
            Đào Tạo & Đánh Giá
          </Link>

          <Link to="/employee/workspace" className={navLinkClass('/employee/workspace')}>
            <Users className="h-4 w-4 shrink-0" />
            Không Gian Làm Việc
          </Link>
        </>
      )}

      {isAuthenticated && user?.role === 'EMPLOYEE' && (
        <>
          <Link to="/employee/workspace" className={navLinkClass('/employee/workspace')}>
            <Users className="h-4 w-4 shrink-0" />
            Không Gian Của Tôi (Onboarding)
          </Link>

          <Link to="/careers" className={navLinkClass('/careers')}>
            <Briefcase className="h-4 w-4 shrink-0" />
            Cổng Việc Làm
          </Link>
        </>
      )}

      {!isAuthenticated && (
        <Link to="/careers" className={navLinkClass('/careers')}>
          <Briefcase className="h-4 w-4 shrink-0" />
          Cổng Việc Làm
        </Link>
      )}
    </>
  );

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-2">
          {/* Brand */}
          <div className="flex shrink-0 items-center">
            <Link to="/" className="group flex items-center gap-2.5">
              <div className="relative flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm transition-transform duration-200 group-hover:-translate-y-0.5">
                <Bot className="h-5 w-5 text-white" />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />
              </div>

              <div className="leading-none">
                <div className="flex items-center gap-1.5">
                  <span className="text-base font-bold text-slate-900">TalentHunt</span>
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-600">
                    ATS
                  </span>
                </div>
                <span className="mt-0.5 block text-[10px] font-medium text-slate-500">
                  Enterprise Agentic Platform
                </span>
              </div>
            </Link>
          </div>

          {/* Desktop Navigation */}
          <nav className="hidden min-w-0 items-center gap-1 overflow-x-auto md:flex">
            {renderNavLinks()}
          </nav>

          {/* Account controls */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {isAuthenticated ? (
              <div className="flex items-center gap-2 sm:gap-3">
                <NotificationBell />

                {/* Chuyển vai Demo 1-click (chỉ hiển thị khi VITE_DEMO_MODE=true) */}
                {demoMode && (
                  <div className="relative" ref={demoMenuRef}>
                    <button
                      type="button"
                      disabled={Boolean(switchingRole)}
                      onClick={() => {
                        setSwitchError('');
                        setIsDemoMenuOpen((prev) => !prev);
                      }}
                      aria-expanded={isDemoMenuOpen}
                      aria-haspopup="menu"
                      className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-60"
                    >
                      {switchingRole ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
                      ) : (
                        <Repeat className="h-3.5 w-3.5 text-blue-600" />
                      )}
                      <span className="hidden sm:inline">
                        {switchingRole ? 'Đang chuyển...' : 'Chuyển vai Demo'}
                      </span>
                      <ChevronDown className="h-3.5 w-3.5 text-blue-600" />
                    </button>

                    {isDemoMenuOpen && (
                      <div
                        role="menu"
                        className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 bg-white p-2 shadow-lg z-50"
                      >
                        <div className="px-2.5 py-1.5 border-b border-slate-100 mb-1">
                          <p className="text-xs font-bold text-slate-900">
                            Chuyển vai trò Demo (JWT thật)
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Đổi phiên đăng nhập 1-click, giữ nguyên phân quyền RBAC
                          </p>
                        </div>

                        {switchError && (
                          <div className="mb-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700">
                            {switchError}
                          </div>
                        )}

                        <div className="space-y-1">
                          {DEMO_ACCOUNTS.map((account) => {
                            const isCurrent = user?.role === account.role;
                            const isBusy = switchingRole === account.role;
                            return (
                              <button
                                key={account.role}
                                type="button"
                                role="menuitem"
                                disabled={Boolean(switchingRole)}
                                onClick={() => void handleDemoSwitch(account.role)}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors disabled:opacity-60 ${
                                  isCurrent
                                    ? 'bg-blue-50 text-blue-700'
                                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`inline-block rounded-full border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${DEMO_BADGE_CLASS[account.tone]}`}
                                    >
                                      {account.role}
                                    </span>
                                    <span className="truncate text-xs font-semibold text-slate-900">
                                      {account.shortLabel}
                                    </span>
                                  </div>
                                  <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                                    {account.email}
                                  </span>
                                </div>

                                <div className="shrink-0">
                                  {isBusy ? (
                                    <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                                  ) : isCurrent ? (
                                    <Check className="h-4 w-4 text-blue-600" />
                                  ) : null}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setIsProfileModalOpen(true)}
                  title="Xem hồ sơ cá nhân & đổi mật khẩu"
                  className="hidden rounded-lg px-2 py-1 text-right transition-colors hover:bg-slate-100 sm:block"
                >
                  <span className="block max-w-[140px] truncate text-xs font-semibold text-slate-900">
                    {user?.fullName}
                  </span>
                  <span className="mt-0.5 inline-block rounded-full border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-blue-700">
                    {user?.role}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleLogout}
                  title="Đăng xuất"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-blue-700"
              >
                Đăng Nhập Nội Bộ
              </Link>
            )}
          </div>
        </div>

        {/* Mobile / Compact Navigation */}
        <nav
          aria-label="Điều hướng di động"
          className="flex items-center gap-1 overflow-x-auto border-t border-slate-100 py-2 md:hidden"
        >
          {renderNavLinks()}
        </nav>
      </div>

      {isAuthenticated && user && (
        <MyProfileModal
          user={user}
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
        />
      )}
    </header>
  );
};
