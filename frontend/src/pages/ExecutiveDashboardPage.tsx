import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Briefcase,
  Building2,
  CheckCircle2,
  Download,
  GraduationCap,
  HeartPulse,
  Loader2,
  RefreshCw,
  Users,
} from 'lucide-react';
import {
  dashboardApi,
  type DashboardExportType,
  type ExecutiveDashboardData,
} from '../api/dashboard.api';

const FUNNEL_BAR_COLORS: Record<string, string> = {
  APPLIED: 'bg-blue-600',
  INTERVIEWING: 'bg-blue-500',
  OFFERED: 'bg-amber-500',
  HIRED: 'bg-emerald-600',
  REJECTED: 'bg-rose-500',
};

export const ExecutiveDashboardPage: React.FC = () => {
  const [data, setData] = useState<ExecutiveDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportingType, setExportingType] = useState<DashboardExportType | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const overview = await dashboardApi.getExecutiveOverview();
      setData(overview);
    } catch (err: any) {
      setError(err?.message || 'Không thể tải dữ liệu Dashboard tổng quan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleExport = async (type: DashboardExportType, label: string) => {
    setExportingType(type);
    setExportFeedback(null);
    try {
      await dashboardApi.downloadReportCsv(type);
      setExportFeedback({
        type: 'success',
        message: `Đã xuất báo cáo ${label} (CSV UTF-8 BOM mở chuẩn trên Excel).`,
      });
    } catch (err: any) {
      setExportFeedback({
        type: 'error',
        message: err?.message || `Xuất báo cáo ${label} thất bại.`,
      });
    } finally {
      setExportingType(null);
    }
  };

  const maxDeptCount = Math.max(
    1,
    ...(data?.headcountByDepartment.map((d) => d.active) || [1]),
  );
  const maxFunnelCount = Math.max(
    1,
    ...(data?.recruitmentFunnel.map((f) => f.count) || [1]),
  );

  return (
    <div className="min-h-screen bg-slate-50 py-6">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Header + Export controls */}
        <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                <BarChart3 className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-900">
                  Dashboard Tổng Quan Nhân Sự (Executive HR)
                </h1>
                <p className="text-xs text-slate-500">
                  Tổng hợp nhân sự toàn công ty, phễu tuyển dụng, tiến độ Onboarding/Đào tạo & sức
                  khỏe đội ngũ
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportingType !== null}
              onClick={() => void handleExport('employees', 'Nhân sự')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              {exportingType === 'employees' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
              ) : (
                <Download className="h-3.5 w-3.5 text-blue-600" />
              )}
              Xuất CSV Nhân sự
            </button>
            <button
              type="button"
              disabled={exportingType !== null}
              onClick={() => void handleExport('recruitment', 'Tuyển dụng')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              {exportingType === 'recruitment' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
              ) : (
                <Download className="h-3.5 w-3.5 text-blue-600" />
              )}
              Xuất CSV Tuyển dụng
            </button>
            <button
              type="button"
              disabled={exportingType !== null}
              onClick={() => void handleExport('training', 'Đào tạo')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            >
              {exportingType === 'training' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
              ) : (
                <Download className="h-3.5 w-3.5 text-blue-600" />
              )}
              Xuất CSV Đào tạo
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadDashboard()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Làm mới
            </button>
          </div>
        </div>

        {exportFeedback && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
              exportFeedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {exportFeedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
            )}
            <span>{exportFeedback.message}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              {error}
            </span>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-rose-700 border border-rose-200 hover:bg-rose-100"
            >
              Thử lại
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" />
            Đang tổng hợp số liệu toàn hệ thống...
          </div>
        ) : (
          data && (
            <>
              {/* 4 KPI Summary Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Nhân sự hoạt động</span>
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                      <Users className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-slate-900">
                    {data.summary.totalActiveUsers}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {data.summary.totalDepartments} phòng ban • {data.summary.totalInactiveUsers} đã
                    nghỉ / khóa
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Tuyển dụng ATS</span>
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                      <Briefcase className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-slate-900">
                    {data.summary.monthlyApplications}
                    <span className="ml-1.5 text-xs font-medium text-slate-500">hồ sơ / tháng</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {data.summary.openJobs} vị trí đang mở • {data.summary.hiredCount} đã tuyển
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">
                      Onboarding & Đào tạo
                    </span>
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                      <GraduationCap className="h-4 w-4" />
                    </div>
                  </div>
                  <p className="mt-2 text-2xl font-bold text-emerald-600">
                    {data.summary.onboardingCompletionRate}%
                    <span className="ml-2 text-sm font-semibold text-blue-600">
                      / {data.summary.trainingCompletionRate}% L&D
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {data.training.overdue > 0
                      ? `${data.training.overdue} lượt học quá hạn`
                      : 'Không có khóa học quá hạn'}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-500">Cảnh báo Burnout</span>
                    <div
                      className={`flex h-8 w-8 items-center justify-center rounded-lg ${
                        data.summary.unresolvedBurnoutCases > 0
                          ? 'bg-rose-50 text-rose-600'
                          : 'bg-emerald-50 text-emerald-600'
                      }`}
                    >
                      <HeartPulse className="h-4 w-4" />
                    </div>
                  </div>
                  <p
                    className={`mt-2 text-2xl font-bold ${
                      data.summary.unresolvedBurnoutCases > 0 ? 'text-rose-600' : 'text-emerald-600'
                    }`}
                  >
                    {data.summary.unresolvedBurnoutCases}
                    <span className="ml-1.5 text-xs font-medium text-slate-500">chưa xử lý</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Tổng lịch sử: {data.summary.totalBurnoutCases} ca • {data.summary.activeOffboardingCases} ca nghỉ việc đang mở
                  </p>
                </div>
              </div>

              {/* Charts Row 1: Headcount by Department + Recruitment Funnel */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="rounded-xl border border-slate-200 bg-white p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-blue-600" />
                        Nhân Sự Theo Phòng Ban
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Số nhân sự đang hoạt động phân bổ theo từng đơn vị
                      </p>
                    </div>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
                      {data.headcountByDepartment.length} đơn vị
                    </span>
                  </div>

                  {data.headcountByDepartment.length === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      Chưa có dữ liệu phòng ban.
                    </p>
                  ) : (
                    <div className="space-y-3.5">
                      {data.headcountByDepartment.map((dept) => {
                        const widthPct = Math.max(
                          6,
                          Math.round((dept.active / maxDeptCount) * 100),
                        );
                        return (
                          <div key={dept.departmentName} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-slate-800">
                                {dept.departmentName}
                              </span>
                              <span className="text-slate-600">
                                <strong className="text-slate-900">{dept.active}</strong> hoạt động
                                ({dept.managers} QL/HR • {dept.employees} NV)
                              </span>
                            </div>
                            <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div
                                className="h-full rounded-full bg-blue-600 transition-all"
                                style={{ width: `${widthPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-6">
                  <div className="mb-4 flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <Briefcase className="h-4 w-4 text-blue-600" />
                        Phễu Tuyển Dụng ATS
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Tổng {data.summary.totalApplications} hồ sơ (tháng này:{' '}
                        {data.summary.monthlyApplications})
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3.5">
                    {data.recruitmentFunnel.map((stage) => {
                      const widthPct =
                        stage.count > 0
                          ? Math.max(8, Math.round((stage.count / maxFunnelCount) * 100))
                          : 2;
                      return (
                        <div key={stage.status} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800">{stage.label}</span>
                            <span className="text-slate-600">
                              <strong className="text-slate-900">{stage.count}</strong> tổng •{' '}
                              <span className="text-blue-600 font-semibold">
                                +{stage.monthlyCount}
                              </span>{' '}
                              tháng này
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all ${
                                FUNNEL_BAR_COLORS[stage.status] || 'bg-blue-600'
                              }`}
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Charts Row 2: Onboarding & Training + Mood/Burnout Health */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <GraduationCap className="h-4 w-4 text-blue-600" />
                      Tiến Độ Onboarding & Đào Tạo (L&D)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Theo dõi mức độ hoàn thành checklist hội nhập và các khóa học bắt buộc
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">Checklist Onboarding</span>
                      <span className="font-bold text-emerald-600">
                        {data.onboarding.completed}/{data.onboarding.total} nhiệm vụ (
                        {data.onboarding.rate}%)
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-600"
                        style={{ width: `${data.onboarding.rate}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800">Đào tạo & Phát triển (L&D)</span>
                      <span className="font-bold text-blue-600">
                        {data.training.completed}/{data.training.total} lượt học (
                        {data.training.rate}%)
                      </span>
                    </div>
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-blue-600"
                        style={{ width: `${data.training.rate}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-2 text-center">
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                        <p className="text-xs font-bold text-slate-900">{data.training.assigned}</p>
                        <p className="text-[11px] text-slate-500">Chưa bắt đầu</p>
                      </div>
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                        <p className="text-xs font-bold text-amber-700">
                          {data.training.inProgress}
                        </p>
                        <p className="text-[11px] text-amber-700">Đang học</p>
                      </div>
                      <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5">
                        <p className="text-xs font-bold text-rose-700">{data.training.overdue}</p>
                        <p className="text-[11px] text-rose-700">Quá hạn</p>
                      </div>
                    </div>
                  </div>
                </section>

                <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <HeartPulse className="h-4 w-4 text-rose-600" />
                      Sức Khỏe Tinh Thần & Burnout (30 ngày)
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Phân bổ check-in cảm xúc hằng ngày toàn công ty ({data.moodHealth.last30DaysTotal}{' '}
                      lượt)
                    </p>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center">
                      <p className="text-xl font-bold text-emerald-700">{data.moodHealth.great}</p>
                      <p className="mt-1 text-xs font-semibold text-emerald-700">Tích cực</p>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-center">
                      <p className="text-xl font-bold text-amber-700">{data.moodHealth.normal}</p>
                      <p className="mt-1 text-xs font-semibold text-amber-700">Bình thường</p>
                    </div>
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center">
                      <p className="text-xl font-bold text-rose-700">{data.moodHealth.stressed}</p>
                      <p className="mt-1 text-xs font-semibold text-rose-700">Căng thẳng</p>
                    </div>
                  </div>

                  <div
                    className={`flex items-start gap-3 rounded-xl border p-4 text-xs ${
                      data.moodHealth.unresolvedBurnoutCases > 0
                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    }`}
                  >
                    {data.moodHealth.unresolvedBurnoutCases > 0 ? (
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
                    )}
                    <div>
                      <p className="font-bold">
                        {data.moodHealth.unresolvedBurnoutCases > 0
                          ? `Hiện có ${data.moodHealth.unresolvedBurnoutCases} ca cảnh báo Burnout chưa được xử lý.`
                          : 'Tất cả cảnh báo Burnout đều đã được xử lý ổn định.'}
                      </p>
                      <p className="mt-0.5 opacity-90">
                        Vào mục Giám sát Đội ngũ & Mood để trao đổi và đánh dấu hoàn tất hỗ trợ.
                      </p>
                    </div>
                  </div>
                </section>
              </div>
            </>
          )
        )}
      </div>
    </div>
  );
};
