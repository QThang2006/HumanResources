import { useEffect, useMemo, useState } from 'react';
import {
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authApi } from '../api/auth.api';
import { recruitmentApi as api } from '../features/recruitment/api';
import type { CandidatePage, Capabilities, Job, Lookup, Page } from '../features/recruitment/types';
import { statusLabels } from '../features/recruitment/types';
import {
  Alert,
  Field,
  Pagination,
  buttonClass,
  errorText,
  inputClass,
  secondaryClass,
} from '../features/recruitment/ui';
import { JobEditor } from '../features/recruitment/JobEditor';
import { CandidateDetail } from '../features/recruitment/CandidateDetail';
import { InterviewSchedule } from '../features/recruitment/InterviewSchedule';
import {
  formatDeadlineDate,
  formatHiringProgress,
  isJobDeadlineExpired,
} from '../features/recruitment/job-deadline';
import {
  applyJobFiltersAndSort,
  mergeUniqueLocations,
  type JobProgressFilter,
  type JobSortOption,
} from '../features/recruitment/job-filters';

function RecruitmentLogin() {
  const { setAuthSession } = useAuth();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try {
      const result = await authApi.login({
        email: String(data.get('email')),
        password: String(data.get('password')),
      });
      setAuthSession(result.user, result.accessToken);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <h1 className="text-2xl font-bold">Đăng nhập hệ thống tuyển dụng</h1>
      <p className="my-4 text-sm text-slate-600">
        Sử dụng tài khoản HR hoặc Manager được cấp để thao tác trên hồ sơ thật.
      </p>
      <form onSubmit={submit} className="space-y-4 rounded-xl border bg-white p-6">
        {error && <Alert>{error}</Alert>}
        <Field label="Email">
          <input
            name="email"
            type="email"
            autoComplete="username"
            required
            className={inputClass}
            disabled={busy}
          />
        </Field>
        <Field label="Mật khẩu">
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            className={inputClass}
            disabled={busy}
          />
        </Field>
        <button className={buttonClass} disabled={busy}>
          {busy ? 'Đang đăng nhập...' : 'Đăng nhập'}
        </button>
      </form>
    </main>
  );
}

function RecruitmentBoard() {
  const { user } = useAuth();
  const operator = user?.role === 'HR' || user?.role === 'SUPERADMIN';
  const [jobs, setJobs] = useState<Page<Job>>({ items: [], total: 0, page: 1, pageSize: 10 });
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);
  const [jobQuery, setJobQuery] = useState('');
  const [jobPage, setJobPage] = useState(1);
  const [jobStatus, setJobStatus] = useState('');
  const [jobDepartmentId, setJobDepartmentId] = useState('');
  const [jobLocation, setJobLocation] = useState('');
  const [jobProgressFilter, setJobProgressFilter] = useState<JobProgressFilter>('ALL');
  const [jobSort, setJobSort] = useState<JobSortOption>('NEWEST');
  const [departments, setDepartments] = useState<Lookup[]>([]);
  const [locations, setLocations] = useState<string[]>([]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(true);
  const [jobLoading, setJobLoading] = useState(true);
  const [jobError, setJobError] = useState('');
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [data, setData] = useState<CandidatePage>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 30,
    counts: {},
  });
  const [q, setQ] = useState('');
  const [minScore, setMinScore] = useState('');
  const [rejected, setRejected] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [editor, setEditor] = useState<{ job: Job | null } | null>(null);
  const [candidateId, setCandidateId] = useState<number | null>(null);
  const [loadedJobId, setLoadedJobId] = useState<number | null>(null);
  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [boardNotice, setBoardNotice] = useState<{ message: string; success?: boolean } | null>(null);
  const [focusSchedule, setFocusSchedule] = useState(false);
  const [focusHire, setFocusHire] = useState(false);
  const [section, setSection] = useState<'board' | 'schedule'>('board');
  useEffect(() => {
    let active = true;
    api
      .capabilities()
      .then((value) => {
        if (active) setCapabilities(value);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    api
      .filters()
      .then((value) => {
        if (!active) return;
        setLocations(value.locations || []);
        if (!operator) setDepartments(value.departments || []);
      })
      .catch(() => {});
    if (operator) {
      api
        .departments()
        .then((value) => {
          if (active) setDepartments(value.map((d) => ({ id: d.id, name: d.name })));
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [operator, revision]);
  const usesClientRefinement = jobProgressFilter !== 'ALL' || jobSort !== 'NEWEST';
  const fetchJobPage = usesClientRefinement ? 1 : jobPage;
  const fetchJobPageSize = usesClientRefinement ? 100 : 10;
  useEffect(() => {
    const controller = new AbortController();
    setJobLoading(true);
    setJobError('');
    const timer = setTimeout(
      () =>
        api
          .jobs(
            {
              q: jobQuery || undefined,
              page: fetchJobPage,
              pageSize: fetchJobPageSize,
              status: jobStatus || undefined,
              departmentId: jobDepartmentId ? Number(jobDepartmentId) : undefined,
              location: jobLocation || undefined,
            },
            true,
            controller.signal,
          )
          .then((value) => {
            if (controller.signal.aborted) return;
            if (!usesClientRefinement) {
              const lastPage = Math.max(1, Math.ceil(value.total / 10));
              if (fetchJobPage > lastPage) {
                setJobPage(lastPage);
                return;
              }
            }
            setJobs(value);
            if (!usesClientRefinement) {
              setSelectedJob(
                (current) =>
                  value.items.find((j) => j.id === current?.id) || value.items[0] || null,
              );
            }
          })
          .catch((e) => {
            if (!controller.signal.aborted) setJobError(errorText(e));
          })
          .finally(() => {
            if (!controller.signal.aborted) setJobLoading(false);
          }),
      250,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    jobQuery,
    fetchJobPage,
    fetchJobPageSize,
    usesClientRefinement,
    jobStatus,
    jobDepartmentId,
    jobLocation,
    revision,
  ]);
  const refinedJobs = useMemo(
    () =>
      usesClientRefinement
        ? applyJobFiltersAndSort(jobs.items, jobProgressFilter, jobSort)
        : jobs.items,
    [usesClientRefinement, jobs.items, jobProgressFilter, jobSort],
  );
  const displayJobTotal = usesClientRefinement ? refinedJobs.length : jobs.total;
  const safeJobPage = usesClientRefinement
    ? Math.min(jobPage, Math.max(1, Math.ceil(refinedJobs.length / 10)))
    : jobPage;
  const displayJobs = useMemo(
    () =>
      usesClientRefinement
        ? refinedJobs.slice((safeJobPage - 1) * 10, safeJobPage * 10)
        : jobs.items,
    [usesClientRefinement, refinedJobs, safeJobPage, jobs.items],
  );
  const selected = usesClientRefinement
    ? displayJobs.find((j) => j.id === selectedJob?.id) || displayJobs[0] || null
    : selectedJob;
  const availableLocations = useMemo(
    () => mergeUniqueLocations(locations, jobs.items),
    [locations, jobs.items],
  );
  const advancedFilterCount =
    (jobDepartmentId ? 1 : 0) +
    (jobLocation ? 1 : 0) +
    (jobProgressFilter !== 'ALL' ? 1 : 0) +
    (jobSort !== 'NEWEST' ? 1 : 0);
  const hasAnyJobFilter = Boolean(jobQuery || jobStatus || advancedFilterCount > 0);
  function resetJobFilters() {
    setJobQuery('');
    setJobStatus('');
    setJobDepartmentId('');
    setJobLocation('');
    setJobProgressFilter('ALL');
    setJobSort('NEWEST');
    setJobPage(1);
  }
  const jobId = selected?.id;
  useEffect(() => {
    if (!jobId || section !== 'board') return;
    const controller = new AbortController();
    let fetching = false;
    const timer = setInterval(async () => {
      if (document.hidden || fetching) return;
      fetching = true;
      try {
        const value = await api.candidates({ jobId, q: q || undefined,
          minScore: minScore || undefined, status: rejected ? 'REJECTED' : undefined,
          page, pageSize: 30 }, controller.signal);
        if (!controller.signal.aborted) setData(value);
      } catch { /* Keep the current list during a temporary network failure. */ }
      finally { fetching = false; }
    }, 5000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [jobId, section, q, minScore, rejected, page]);
  useEffect(() => {
    if (!jobId) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const timer = setTimeout(
      () =>
        api
          .candidates(
            {
              jobId,
              q: q || undefined,
              minScore: minScore || undefined,
              status: rejected ? 'REJECTED' : undefined,
              page,
              pageSize: 30,
            },
            controller.signal,
          )
          .then((value) => {
            if (controller.signal.aborted) return;
            const lastPage = Math.max(1, Math.ceil(value.total / 30));
            if (page > lastPage) {
              setPage(lastPage);
              return;
            }
            setData(value);
            setLoadedJobId(jobId);
          })
          .catch((e) => {
            if (!controller.signal.aborted) setError(errorText(e));
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          }),
      200,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [jobId, q, minScore, rejected, page, revision]);
  function choose(job: Job) {
    setSelectedJob(job);
    setPage(1);
    setQ('');
    setMinScore('');
    setRejected(false);
    setCandidateId(null);
    setBoardNotice(null);
    setDraggedId(null);
    setLoadedJobId(null);
    setData({ items: [], total: 0, page: 1, pageSize: 30, counts: {} });
    setRevision((value) => value + 1);
  }
  function dropCandidate(target: string) {
    const candidate = data.items.find((item) => item.id === draggedId);
    setDraggedId(null);
    if (!operator || !candidate || candidate.jobId !== jobId || target === candidate.status) return;
    if (target === 'INTERVIEWING' && candidate.status === 'APPLIED') {
      setFocusHire(false);
      setFocusSchedule(true);
      setCandidateId(candidate.id);
      setBoardNotice(null);
    } else if (
      target === 'HIRED' &&
      capabilities?.hire &&
      ['INTERVIEWING', 'OFFERED'].includes(candidate.status)
    ) {
      setFocusSchedule(false);
      setFocusHire(true);
      setCandidateId(candidate.id);
      setBoardNotice(null);
    } else {
      setBoardNotice({
        message:
          target === 'HIRED'
            ? 'Chỉ tuyển hồ sơ có vòng phỏng vấn mới nhất đạt. Mở hồ sơ để kiểm tra; trạng thái chưa thay đổi.'
            : 'Chưa chuyển hồ sơ. Hãy mở hồ sơ và dùng thao tác phù hợp với trạng thái hiện tại.',
      });
    }
  }
  async function toggleStatus() {
    if (!selected || busy) return;
    setBusy(true);
    setError('');
    try {
      setSelectedJob(await api.jobStatus(selected));
      setRevision((v) => v + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const columns = rejected
    ? [{ title: 'Đã từ chối', statuses: ['REJECTED'], color: 'bg-rose-100' }]
    : [
        { title: 'Mới nộp', statuses: ['APPLIED'], color: 'bg-blue-100' },
        {
          title: 'Đang phỏng vấn / Đề xuất',
          statuses: ['INTERVIEWING', 'OFFERED'],
          color: 'bg-amber-100',
        },
        { title: 'Đã nhận việc', statuses: ['HIRED'], color: 'bg-emerald-100' },
      ];
  return (
    <main className="mx-auto max-w-[1600px] space-y-6 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-blue-600">
            {user?.role === 'SUPERADMIN'
              ? 'Bàn tuyển dụng Admin'
              : operator
                ? 'Bàn tuyển dụng HR'
                : 'Không gian phỏng vấn Manager'}
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-slate-900">Quản lý tuyển dụng</h1>
        </div>
        {operator && (
          <button className={buttonClass} onClick={() => setEditor({ job: null })}>
            + Đăng tuyển
          </button>
        )}
      </header>
      <div
        className="flex gap-1 rounded-xl bg-slate-100 p-1 sm:w-fit"
        role="group"
        aria-label="Không gian tuyển dụng"
      >
        <button
          aria-pressed={section === 'board'}
          onClick={() => setSection('board')}
          className={
            'rounded-lg px-4 py-2.5 text-sm font-semibold ' +
            (section === 'board'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:bg-white/70')
          }
        >
          Bảng ứng viên
        </button>
        <button
          aria-pressed={section === 'schedule'}
          onClick={() => setSection('schedule')}
          className={
            'rounded-lg px-4 py-2.5 text-sm font-semibold ' +
            (section === 'schedule'
              ? 'bg-white text-blue-700 shadow-sm'
              : 'text-slate-600 hover:bg-white/70')
          }
        >
          Lịch phỏng vấn
        </button>
      </div>
      {section === 'schedule' ? (
        <InterviewSchedule
          openCandidate={(id) => {
            setFocusSchedule(false);
            setFocusHire(false);
            setCandidateId(id);
          }}
        />
      ) : (
        <div
          className={
            'grid items-start gap-6 ' +
            (sidebarCollapsed
              ? 'grid-cols-1'
              : 'lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]')
          }
        >
          {!sidebarCollapsed && (
            <aside className="flex min-h-0 flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm lg:sticky lg:top-20 lg:h-[calc(100vh-120px)] lg:min-h-[580px] lg:overflow-hidden">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-slate-900">Vị trí tuyển dụng</h2>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                    {displayJobTotal}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(true)}
                  aria-label="Thu gọn danh sách vị trí"
                  title="Thu gọn danh sách để mở rộng bảng ứng viên"
                  className="hidden items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 lg:inline-flex"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" />
                  Thu gọn
                </button>
              </div>

              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                />
                <input
                  aria-label="Tìm vị trí tuyển dụng"
                  placeholder="Tìm vị trí tuyển dụng..."
                  maxLength={150}
                  className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-8 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                  value={jobQuery}
                  onChange={(e) => {
                    setJobQuery(e.target.value);
                    setJobPage(1);
                  }}
                />
                {jobQuery && (
                  <button
                    type="button"
                    aria-label="Xóa từ khóa tìm kiếm"
                    onClick={() => {
                      setJobQuery('');
                      setJobPage(1);
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div
                role="group"
                aria-label="Trạng thái tin tuyển dụng"
                className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-0.5"
              >
                {[
                  { value: '', label: 'Tất cả' },
                  { value: 'OPEN', label: 'Đang mở' },
                  { value: 'CLOSED', label: 'Đã đóng' },
                ].map((option) => {
                  const active = jobStatus === option.value;
                  return (
                    <button
                      key={option.value || 'ALL'}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setJobStatus(option.value);
                        setJobPage(1);
                      }}
                      className={
                        'rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ' +
                        (active
                          ? 'bg-white text-blue-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900')
                      }
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  aria-expanded={showAdvancedFilters}
                  onClick={() => setShowAdvancedFilters((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                  {showAdvancedFilters ? 'Ẩn lọc nâng cao' : 'Lọc nâng cao'}
                  {advancedFilterCount > 0 && (
                    <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white">
                      {advancedFilterCount}
                    </span>
                  )}
                </button>
                {hasAnyJobFilter && (
                  <button
                    type="button"
                    onClick={resetJobFilters}
                    className="inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50 hover:text-blue-700"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Đặt lại
                  </button>
                )}
              </div>

              {showAdvancedFilters && (
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2">
                  {operator && departments.length > 0 && (
                    <select
                      aria-label="Lọc theo phòng ban"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                      value={jobDepartmentId}
                      onChange={(e) => {
                        setJobDepartmentId(e.target.value);
                        setJobPage(1);
                      }}
                    >
                      <option value="">Tất cả phòng ban</option>
                      {departments.map((dept) => (
                        <option key={dept.id} value={String(dept.id)}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    aria-label="Lọc theo địa điểm"
                    className={
                      'w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 ' +
                      (!operator || departments.length === 0 ? 'col-span-2' : '')
                    }
                    value={jobLocation}
                    onChange={(e) => {
                      setJobLocation(e.target.value);
                      setJobPage(1);
                    }}
                  >
                    <option value="">Tất cả địa điểm</option>
                    {availableLocations.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Lọc theo tiến độ tuyển"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                    value={jobProgressFilter}
                    onChange={(e) => {
                      setJobProgressFilter(e.target.value as JobProgressFilter);
                      setJobPage(1);
                    }}
                  >
                    <option value="ALL">Tất cả tiến độ</option>
                    <option value="HAS_APPLICANTS">Có hồ sơ (&gt;0)</option>
                    <option value="NO_APPLICANTS">Chưa có hồ sơ</option>
                    <option value="OPEN_QUOTA">Chưa đủ chỉ tiêu</option>
                    <option value="REACHED_QUOTA">Đã đủ chỉ tiêu</option>
                    <option value="EXPIRED">Quá hạn nộp</option>
                  </select>
                  <select
                    aria-label="Sắp xếp vị trí tuyển dụng"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
                    value={jobSort}
                    onChange={(e) => {
                      setJobSort(e.target.value as JobSortOption);
                      setJobPage(1);
                    }}
                  >
                    <option value="NEWEST">Mới nhất</option>
                    <option value="MOST_APPLICANTS">Nhiều hồ sơ nhất</option>
                    <option value="DEADLINE_SOON">Sắp hết hạn</option>
                    <option value="TITLE_ASC">Tên A → Z</option>
                  </select>
                </div>
              )}

              {jobError && (
                <Alert>
                  {jobError}
                  <button className={secondaryClass} onClick={() => setRevision((v) => v + 1)}>
                    Thử lại
                  </button>
                </Alert>
              )}

              <div
                role="region"
                aria-label="Danh sách vị trí tuyển dụng"
                tabIndex={0}
                className="min-h-0 space-y-2 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 lg:flex-1 lg:overflow-y-auto lg:pr-1"
              >
                {jobLoading ? (
                  <p role="status" className="py-4 text-center text-sm text-slate-500">
                    Đang tải vị trí...
                  </p>
                ) : displayJobs.length ? (
                  displayJobs.map((job) => {
                    const hiredCount = job.hiredCount ?? 0;
                    const headcount = Math.max(1, job.headcount ?? 1);
                    const reachedQuota = hiredCount >= headcount;
                    const expired = job.status === 'OPEN' && isJobDeadlineExpired(job.deadline);
                    const deadlineLabel = formatDeadlineDate(job.deadline);
                    const isSelected = selected?.id === job.id;
                    return (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => choose(job)}
                        aria-pressed={isSelected}
                        title={job.title}
                        className={
                          'block w-full rounded-lg border p-2.5 text-left transition-colors ' +
                          (isSelected
                            ? 'border-blue-500 bg-blue-50/80 shadow-sm ring-1 ring-blue-500/20'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50')
                        }
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">
                            {job.title}
                          </span>
                          <span
                            className={
                              'mt-0.5 shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ' +
                              (job.status === 'OPEN'
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-slate-200 bg-slate-100 text-slate-600')
                            }
                          >
                            {job.status === 'OPEN' ? 'Đang mở' : 'Đã đóng'}
                          </span>
                        </div>
                        <span className="mt-1 block truncate text-xs text-slate-500">
                          {job.departmentName}
                          {job.location ? ` · ${job.location}` : ''} ·{' '}
                          <strong className="font-semibold text-slate-700">
                            {job.applicationCount} hồ sơ
                          </strong>
                        </span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                          <span
                            className={
                              'rounded-md border px-1.5 py-0.5 ' +
                              (reachedQuota
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                : 'border-blue-200 bg-blue-50 text-blue-700')
                            }
                          >
                            {formatHiringProgress(hiredCount, headcount)}
                          </span>
                          {expired ? (
                            <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-amber-700">
                              Quá hạn nộp
                            </span>
                          ) : (
                            deadlineLabel && (
                              <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-slate-600">
                                Hạn: {deadlineLabel}
                              </span>
                            )
                          )}
                        </span>
                      </button>
                    );
                  })
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center">
                    <p className="text-sm text-slate-500">Không tìm thấy vị trí phù hợp.</p>
                    {hasAnyJobFilter && (
                      <button
                        type="button"
                        onClick={resetJobFilters}
                        className="mt-2 inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Xóa bộ lọc
                      </button>
                    )}
                  </div>
                )}
              </div>
              <Pagination
                compact
                page={safeJobPage}
                total={displayJobTotal}
                pageSize={10}
                change={setJobPage}
              />
            </aside>
          )}
          <section className="min-w-0 space-y-4">
            {sidebarCollapsed && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(false)}
                  aria-label="Mở danh sách vị trí tuyển dụng"
                  className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                  Mở danh sách vị trí ({displayJobTotal})
                </button>
                {selected && (
                  <p className="truncate text-xs text-slate-600">
                    Đang xem:{' '}
                    <strong className="font-semibold text-slate-900">{selected.title}</strong> ·{' '}
                    {selected.departmentName} · {selected.applicationCount} hồ sơ
                  </p>
                )}
              </div>
            )}
            {!selected ? (
              <p className="rounded-xl border border-dashed p-12 text-center text-slate-500">
                Chọn hoặc tạo vị trí tuyển dụng để bắt đầu.
              </p>
            ) : (
              <>
                <header className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900">{selected.title}</h2>
                      <p className="mt-1 text-sm text-slate-500">
                        {selected.departmentName} ·{' '}
                        {selected.status === 'OPEN' ? 'Đang mở ứng tuyển' : 'Đã đóng ứng tuyển'}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold">
                        <span
                          className={
                            'rounded-lg border px-2.5 py-1 ' +
                            ((selected.hiredCount ?? 0) >= Math.max(1, selected.headcount ?? 1)
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-blue-200 bg-blue-50 text-blue-700')
                          }
                        >
                          {formatHiringProgress(selected.hiredCount, selected.headcount)}
                        </span>
                        <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-700">
                          Hạn nộp:{' '}
                          {selected.deadline
                            ? formatDeadlineDate(selected.deadline)
                            : 'Không giới hạn'}
                        </span>
                        {selected.status === 'OPEN' && isJobDeadlineExpired(selected.deadline) && (
                          <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-800">
                            Quá hạn nộp — đã ẩn khỏi /careers
                          </span>
                        )}
                      </div>
                    </div>
                    {operator && (
                      <div className="flex gap-2">
                        <button
                          className={secondaryClass}
                          onClick={() => setEditor({ job: selected })}
                        >
                          Sửa JD
                        </button>
                        <button disabled={busy} className={secondaryClass} onClick={toggleStatus}>
                          {selected.status === 'OPEN' ? 'Đóng tuyển' : 'Mở lại'}
                        </button>
                      </div>
                    )}
                  </div>
                  {selected.status === 'OPEN' && isJobDeadlineExpired(selected.deadline) && (
                    <div
                      role="status"
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900"
                    >
                      Tin tuyển dụng này đã quá hạn nộp ({formatDeadlineDate(selected.deadline)}) theo
                      ngày Việt Nam nên đã tự động ẩn khỏi cổng công khai <code>/careers</code> và
                      ngừng nhận CV mới. Hãy gia hạn trong <strong>Sửa JD</strong> hoặc bấm{' '}
                      <strong>Đóng tuyển</strong>.
                    </div>
                  )}
                </header>
                <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-[1fr_180px_auto]">
                  <Field label="Tên hoặc email ứng viên">
                    <input
                      maxLength={150}
                      className={inputClass}
                      value={q}
                      onChange={(e) => {
                        setQ(e.target.value);
                        setPage(1);
                      }}
                    />
                  </Field>
                  <Field label="Điểm AI tối thiểu">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      className={inputClass}
                      value={minScore}
                      onChange={(e) => {
                        setMinScore(e.target.value);
                        setPage(1);
                      }}
                    />
                  </Field>
                  <label className="flex items-center gap-2 self-end py-3 text-sm">
                    <input
                      type="checkbox"
                      checked={rejected}
                      onChange={(e) => {
                        setRejected(e.target.checked);
                        setPage(1);
                      }}
                    />
                    Chỉ hồ sơ bị từ chối
                  </label>
                </div>
                {error && (
                  <Alert>
                    {error}
                    <button className={secondaryClass} onClick={() => setRevision((v) => v + 1)}>
                      Tải lại
                    </button>
                  </Alert>
                )}
                {boardNotice && <Alert success={boardNotice.success}>{boardNotice.message}</Alert>}
                <p className="text-xs text-slate-500">
                  Ưu tiên điểm AI cao → thấp; bằng điểm thì hồ sơ mới hơn trước. Hồ sơ chưa chấm nằm cuối.
                </p>
                {loading || (!error && loadedJobId !== jobId) ? (
                  <p role="status">Đang tải hồ sơ...</p>
                ) : (
                  !error && (
                    <>
                      <div
                        className={'grid items-start gap-4 ' + (rejected ? '' : 'lg:grid-cols-3')}
                      >
                        {columns.map((column) => (
                          <section
                            key={column.title}
                            aria-label={column.title}
                            onDragOver={(event) => {
                              if (operator && draggedId !== null) event.preventDefault();
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              dropCandidate(column.statuses[0]);
                            }}
                            className="flex min-h-0 min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-100/80 p-3 lg:h-[68vh] lg:min-h-[480px] lg:overflow-hidden"
                          >
                            <h3
                              className={
                                'mb-3 shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-slate-800 ' + column.color
                              }
                            >
                              {column.title} ·{' '}
                              {column.statuses.reduce(
                                (sum, status) =>
                                  sum + (data.counts[status as keyof typeof data.counts] || 0),
                                0,
                              )}
                            </h3>
                            <div
                              role="region"
                              aria-label={'Danh sách ứng viên: ' + column.title}
                              tabIndex={0}
                              className="min-h-0 space-y-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 lg:flex-1 lg:overflow-y-auto lg:pr-1"
                            >
                              {data.items
                                .filter((c) => column.statuses.includes(c.status))
                                .map((candidate) => (
                                  <button
                                    key={candidate.id}
                                    draggable={
                                      operator && !['HIRED', 'REJECTED'].includes(candidate.status)
                                    }
                                    onDragStart={(event) => {
                                      setDraggedId(candidate.id);
                                      event.dataTransfer.setData(
                                        'text/plain',
                                        String(candidate.id),
                                      );
                                      event.dataTransfer.effectAllowed = 'move';
                                    }}
                                    onDragEnd={() => setDraggedId(null)}
                                    onClick={() => {
                                      setFocusSchedule(false);
                                      setFocusHire(false);
                                      setCandidateId(candidate.id);
                                    }}
                                    className="block w-full rounded-xl border border-slate-200 bg-white p-4 shadow-sm text-left shadow-sm hover:border-blue-400 focus-visible:outline-blue-600"
                                  >
                                    <span className="block break-words font-semibold">
                                      {candidate.candidateName}
                                    </span>
                                    <span className="mt-1 block break-all text-xs text-slate-500">
                                      {candidate.candidateEmail}
                                    </span>
                                    <span className="mt-3 block text-sm font-semibold text-blue-700">
                                      {candidate.matchScore === null
                                        ? 'Chưa chấm CV'
                                        : 'AI: ' + candidate.matchScore + '/100'}
                                    </span>
                                    <span className="mt-2 block text-xs text-slate-500">
                                      {statusLabels[candidate.status]}
                                    </span>
                                  </button>
                                ))}
                              {!data.items.some((c) => column.statuses.includes(c.status)) && (
                                <p className="p-4 text-center text-sm text-slate-500">
                                  Không có hồ sơ trong trang này.
                                </p>
                              )}
                            </div>
                          </section>
                        ))}
                      </div>
                      <Pagination page={page} total={data.total} pageSize={30} change={setPage} />
                      <p className="text-xs text-slate-500">
                        Số ở đầu cột là tổng theo bộ lọc; thẻ ứng viên hiển thị theo trang. Kéo thẻ
                        từ Mới nộp sang Phỏng vấn để mở form xếp lịch; chỉ đổi trạng thái sau khi
                        lưu. Bạn cũng có thể bấm hoặc dùng bàn phím mở hồ sơ. Hồ sơ từ chối nằm
                        trong bộ lọc riêng.
                      </p>
                    </>
                  )
                )}
              </>
            )}
          </section>
        </div>
      )}
      {editor && (
        <JobEditor
          job={editor.job}
          capabilities={capabilities}
          close={() => setEditor(null)}
          saved={(job) => {
            choose(job);
            setEditor(null);
          }}
        />
      )}
      {candidateId !== null && (
        <CandidateDetail
          key={candidateId}
          id={candidateId}
          focusSchedule={focusSchedule}
          focusHire={focusHire}
          capabilities={capabilities}
          close={() => {
            setCandidateId(null);
            setFocusHire(false);
          }}
          notifyBoard={(message, success) => setBoardNotice({ message, success })}
          changed={() => setRevision((v) => v + 1)}
        />
      )}
    </main>
  );
}

export function RecruitmentAdminPage() {
  const { user } = useAuth();
  const token = localStorage.getItem('hr_access_token');
  return !token || token.startsWith('mock_') ? (
    <RecruitmentLogin />
  ) : (
    <RecruitmentBoard key={user?.id + ':' + user?.role} />
  );
}
