import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Building2,
  RotateCcw,
  Search,
  Check,
  Calendar,
  AlertCircle,
  Sparkles,
  ChevronDown,
  ChevronUp,
  UserCheck,
  ListTodo,
  Plus,
  Pencil,
  Trash2,
  X,
  Layers,
} from 'lucide-react';
import { onboardingApi } from '../../api/onboarding.api';
import type {
  OnboardingTaskCategory,
  OnboardingTemplateItem,
  OnboardingTemplatesResponse,
  TeamOnboardingResponse,
  TeamOnboardingTaskItem,
} from '../../api/onboarding.api';

interface ManagerTeamOnboardingWidgetProps {
  initialDeptId?: number;
}

const CATEGORY_TAG_COLORS: Record<string, string> = {
  ADMINISTRATIVE: 'bg-blue-50 text-blue-700 border-blue-200',
  PAPERWORK: 'bg-blue-50 text-blue-700 border-blue-200',
  EQUIPMENT: 'bg-sky-50 text-sky-700 border-sky-200',
  TRAINING: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  MEETING: 'bg-amber-50 text-amber-700 border-amber-200',
  GOAL_SETTING: 'bg-rose-50 text-rose-700 border-rose-200',
};

const CATEGORY_NAMES: Record<string, string> = {
  ADMINISTRATIVE: 'Hành chính',
  PAPERWORK: 'Hành chính',
  EQUIPMENT: 'Thiết bị',
  TRAINING: 'Đào tạo',
  MEETING: 'Gặp gỡ',
  GOAL_SETTING: 'Mục tiêu',
};

const CATEGORY_OPTIONS: Array<{ value: OnboardingTaskCategory; label: string }> = [
  { value: 'PAPERWORK', label: 'Hành chính (PAPERWORK)' },
  { value: 'EQUIPMENT', label: 'Thiết bị & Môi trường (EQUIPMENT)' },
  { value: 'TRAINING', label: 'Đào tạo & Quy trình (TRAINING)' },
  { value: 'MEETING', label: 'Gặp gỡ & Review (MEETING)' },
];

interface TaskFormState {
  mode: 'create' | 'edit';
  employeeId: number;
  employeeName: string;
  taskId?: number;
  title: string;
  description: string;
  category: OnboardingTaskCategory;
  dueDay: number;
}

interface TemplateFormState {
  scope: 'DEPARTMENT' | 'COMPANY';
  title: string;
  description: string;
  category: OnboardingTaskCategory;
  dueDay: number;
}

export const ManagerTeamOnboardingWidget: React.FC<ManagerTeamOnboardingWidgetProps> = ({
  initialDeptId,
}) => {
  const [data, setData] = useState<TeamOnboardingResponse | null>(null);
  const [selectedDeptId, setSelectedDeptId] = useState<number | undefined>(initialDeptId);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'IN_PROGRESS' | 'COMPLETED'>('ALL');
  const [expandedUserIds, setExpandedUserIds] = useState<Set<number>>(new Set());
  const [togglingTaskId, setTogglingTaskId] = useState<number | null>(null);
  const [deletingTaskId, setDeletingTaskId] = useState<number | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modal state cho Thêm / Sửa nhiệm vụ thử việc của 1 nhân viên
  const [taskModal, setTaskModal] = useState<TaskFormState | null>(null);
  const [savingTask, setSavingTask] = useState(false);
  const [taskFormError, setTaskFormError] = useState<string | null>(null);

  // Drawer / Modal state cho Mẫu Checklist theo phòng ban
  const [templatePanelOpen, setTemplatePanelOpen] = useState(false);
  const [templatesData, setTemplatesData] = useState<OnboardingTemplatesResponse | null>(null);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateForm, setTemplateForm] = useState<TemplateFormState>({
    scope: 'DEPARTMENT',
    title: '',
    description: '',
    category: 'EQUIPMENT',
    dueDay: 3,
  });

  const recomputeSummary = (employees: TeamOnboardingResponse['employees']) => {
    const totalEmployees = employees.length;
    const completedAllCount = employees.filter((e) => e.progressPercent === 100).length;
    const averageProgress =
      totalEmployees > 0
        ? Math.round(employees.reduce((acc, cur) => acc + cur.progressPercent, 0) / totalEmployees)
        : 0;
    return {
      totalEmployees,
      completedAllCount,
      inProgressCount: totalEmployees - completedAllCount,
      averageProgress,
    };
  };

  const loadData = useCallback(async (deptId?: number, isRefresh = false) => {
    try {
      if (isRefresh) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      const res = await onboardingApi.getTeamOnboarding(deptId);
      setData(res);
      if (res.departmentId && !deptId) {
        setSelectedDeptId(res.departmentId);
      }
      if (res.employees && res.employees.length > 0) {
        setExpandedUserIds(new Set(res.employees.map((e) => e.userId)));
      }
    } catch (err: any) {
      setError(err?.message || 'Không thể tải tiến độ onboarding của đội ngũ.');
    } finally {
      setLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const loadTemplates = useCallback(async (deptId?: number) => {
    try {
      setTemplatesLoading(true);
      const res = await onboardingApi.getTemplates(deptId);
      setTemplatesData(res);
    } catch (err: any) {
      setToastMessage(err?.message || 'Không thể tải danh sách mẫu checklist phòng ban.');
    } finally {
      setTemplatesLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData(selectedDeptId);
  }, [selectedDeptId, loadData]);

  useEffect(() => {
    if (templatePanelOpen) {
      void loadTemplates(selectedDeptId ?? data?.departmentId);
    }
  }, [templatePanelOpen, selectedDeptId, data?.departmentId, loadTemplates]);

  const handleSelectDepartment = (deptId: number) => {
    setSelectedDeptId(deptId);
  };

  const handleRefresh = () => {
    void loadData(selectedDeptId, true);
  };

  const toggleExpand = (userId: number) => {
    setExpandedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Toggle task của một nhân viên và cập nhật tiến trình ngay lập tức
  const handleToggleTask = async (employeeId: number, task: TeamOnboardingTaskItem) => {
    if (togglingTaskId !== null) return;
    setTogglingTaskId(task.id);

    const targetState = !task.isCompleted;

    setData((prev) => {
      if (!prev) return prev;
      const updatedEmployees = prev.employees.map((emp) => {
        if (emp.userId !== employeeId) return emp;

        const updatedTasks = emp.tasks.map((t) =>
          t.id === task.id
            ? { ...t, isCompleted: targetState, completedAt: targetState ? new Date().toISOString() : null }
            : t,
        );
        const completedCount = updatedTasks.filter((t) => t.isCompleted).length;
        const total = updatedTasks.length;
        const progress = total > 0 ? Math.round((completedCount / total) * 100) : 0;

        return {
          ...emp,
          tasks: updatedTasks,
          completedTasks: completedCount,
          progressPercent: progress,
        };
      });

      return {
        ...prev,
        summary: recomputeSummary(updatedEmployees),
        employees: updatedEmployees,
      };
    });

    try {
      const res = await onboardingApi.toggleTask(task.id);
      showToast(
        res.task.isCompleted
          ? `✅ Đã tick hoàn thành: "${task.title}" (Tiến độ: ${res.progressPercent}%)`
          : `↩️ Đã bỏ tick: "${task.title}" (Tiến độ: ${res.progressPercent}%)`,
      );
    } catch {
      showToast('❌ Có lỗi khi cập nhật nhiệm vụ. Đang tải lại dữ liệu...');
      await loadData(selectedDeptId, true);
    } finally {
      setTogglingTaskId(null);
    }
  };

  // Mở modal thêm nhiệm vụ mới cho nhân viên
  const openCreateTaskModal = (employeeId: number, employeeName: string) => {
    setTaskFormError(null);
    setTaskModal({
      mode: 'create',
      employeeId,
      employeeName,
      title: '',
      description: '',
      category: 'EQUIPMENT',
      dueDay: 5,
    });
  };

  // Mở modal sửa nhiệm vụ của nhân viên
  const openEditTaskModal = (
    employeeId: number,
    employeeName: string,
    task: TeamOnboardingTaskItem,
  ) => {
    setTaskFormError(null);
    const validCategory: OnboardingTaskCategory =
      task.category === 'PAPERWORK' ||
      task.category === 'EQUIPMENT' ||
      task.category === 'TRAINING' ||
      task.category === 'MEETING'
        ? task.category
        : 'EQUIPMENT';

    setTaskModal({
      mode: 'edit',
      employeeId,
      employeeName,
      taskId: task.id,
      title: task.title,
      description: task.description || '',
      category: validCategory,
      dueDay: task.dueDay,
    });
  };

  // Lưu nhiệm vụ (Thêm mới hoặc Cập nhật)
  const handleSubmitTaskForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskModal) return;

    const trimmedTitle = taskModal.title.trim();
    if (trimmedTitle.length < 2) {
      setTaskFormError('Tiêu đề nhiệm vụ cần tối thiểu 2 ký tự.');
      return;
    }

    const dueDayNum = Number(taskModal.dueDay);
    if (!Number.isInteger(dueDayNum) || dueDayNum < 1 || dueDayNum > 90) {
      setTaskFormError('Hạn hoàn thành phải là số nguyên từ Ngày 1 đến Ngày 90.');
      return;
    }

    setSavingTask(true);
    setTaskFormError(null);

    try {
      if (taskModal.mode === 'create') {
        const res = await onboardingApi.createEmployeeTask({
          userId: taskModal.employeeId,
          title: trimmedTitle,
          description: taskModal.description.trim() || undefined,
          category: taskModal.category,
          dueDay: dueDayNum,
        });

        setData((prev) => {
          if (!prev) return prev;
          const updatedEmployees = prev.employees.map((emp) => {
            if (emp.userId !== taskModal.employeeId) return emp;
            const nextTasks = [...emp.tasks, res.task].sort((a, b) => a.dueDay - b.dueDay);
            return {
              ...emp,
              tasks: nextTasks,
              totalTasks: res.totalTasks,
              completedTasks: res.completedTasks,
              progressPercent: res.progressPercent,
            };
          });
          return {
            ...prev,
            summary: recomputeSummary(updatedEmployees),
            employees: updatedEmployees,
          };
        });
        showToast(`✅ ${res.message}`);
      } else if (taskModal.taskId) {
        const res = await onboardingApi.updateEmployeeTask(taskModal.taskId, {
          title: trimmedTitle,
          description: taskModal.description.trim(),
          category: taskModal.category,
          dueDay: dueDayNum,
        });

        setData((prev) => {
          if (!prev) return prev;
          const updatedEmployees = prev.employees.map((emp) => {
            if (emp.userId !== taskModal.employeeId) return emp;
            const nextTasks = emp.tasks
              .map((t) => (t.id === res.task.id ? res.task : t))
              .sort((a, b) => a.dueDay - b.dueDay);
            return {
              ...emp,
              tasks: nextTasks,
              totalTasks: res.totalTasks,
              completedTasks: res.completedTasks,
              progressPercent: res.progressPercent,
            };
          });
          return {
            ...prev,
            summary: recomputeSummary(updatedEmployees),
            employees: updatedEmployees,
          };
        });
        showToast(`✅ ${res.message}`);
      }
      setTaskModal(null);
    } catch (err: any) {
      setTaskFormError(err?.response?.data?.message || err?.message || 'Không thể lưu nhiệm vụ.');
    } finally {
      setSavingTask(false);
    }
  };

  // Xóa nhiệm vụ thử việc của 1 nhân viên
  const handleDeleteTask = async (employeeId: number, task: TeamOnboardingTaskItem) => {
    if (deletingTaskId !== null) return;
    if (!window.confirm(`Xác nhận xóa nhiệm vụ "${task.title}"?`)) return;

    setDeletingTaskId(task.id);
    try {
      const res = await onboardingApi.deleteEmployeeTask(task.id);
      setData((prev) => {
        if (!prev) return prev;
        const updatedEmployees = prev.employees.map((emp) => {
          if (emp.userId !== employeeId) return emp;
          const nextTasks = emp.tasks.filter((t) => t.id !== task.id);
          return {
            ...emp,
            tasks: nextTasks,
            totalTasks: res.totalTasks,
            completedTasks: res.completedTasks,
            progressPercent: res.progressPercent,
          };
        });
        return {
          ...prev,
          summary: recomputeSummary(updatedEmployees),
          employees: updatedEmployees,
        };
      });
      showToast(`🗑️ ${res.message}`);
    } catch (err: any) {
      showToast(err?.response?.data?.message || err?.message || '❌ Không thể xóa nhiệm vụ.');
    } finally {
      setDeletingTaskId(null);
    }
  };

  // Thêm mẫu checklist phòng ban hoặc chung toàn công ty
  const handleCreateTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = templateForm.title.trim();
    if (title.length < 2) return;

    setSavingTemplate(true);
    try {
      const targetDeptId =
        templateForm.scope === 'COMPANY'
          ? null
          : (selectedDeptId ?? data?.departmentId ?? null);

      const res = await onboardingApi.createTemplate({
        departmentId: targetDeptId,
        title,
        description: templateForm.description.trim() || undefined,
        category: templateForm.category,
        dueDay: Number(templateForm.dueDay) || 5,
      });
      setTemplateForm((prev) => ({ ...prev, title: '', description: '' }));
      showToast(`✅ ${res.message}`);
      await loadTemplates(selectedDeptId ?? data?.departmentId);
    } catch (err: any) {
      showToast(err?.response?.data?.message || err?.message || '❌ Không thể thêm mẫu checklist.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleApplyPresetSuggestion = async (preset: {
    title: string;
    description: string;
    category: OnboardingTaskCategory;
    dueDay: number;
  }) => {
    const targetDeptId = selectedDeptId ?? data?.departmentId ?? null;
    if (!targetDeptId) return;
    setSavingTemplate(true);
    try {
      const res = await onboardingApi.createTemplate({
        departmentId: targetDeptId,
        title: preset.title,
        description: preset.description,
        category: preset.category,
        dueDay: preset.dueDay,
      });
      showToast(`✅ ${res.message}`);
      await loadTemplates(targetDeptId);
    } catch (err: any) {
      showToast(err?.response?.data?.message || err?.message || '❌ Không thể thêm mẫu gợi ý.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleDeleteTemplate = async (tpl: OnboardingTemplateItem) => {
    if (!window.confirm(`Xác nhận xóa mẫu "${tpl.title}"?`)) return;
    try {
      const res = await onboardingApi.deleteTemplate(tpl.id);
      showToast(`🗑️ ${res.message}`);
      await loadTemplates(selectedDeptId ?? data?.departmentId);
    } catch (err: any) {
      showToast(err?.response?.data?.message || err?.message || '❌ Không thể xóa mẫu checklist.');
    }
  };

  // Lọc danh sách nhân viên theo từ khóa tìm kiếm và trạng thái
  const filteredEmployees = (data?.employees || []).filter((emp) => {
    const matchSearch =
      emp.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (emp.jobTitle && emp.jobTitle.toLowerCase().includes(searchTerm.toLowerCase()));

    if (!matchSearch) return false;
    if (statusFilter === 'COMPLETED') return emp.progressPercent === 100;
    if (statusFilter === 'IN_PROGRESS') return emp.progressPercent < 100;
    return true;
  });

  const canManageCompanyTemplates = data?.canSwitchDepartment !== false;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-7 shadow-xs">
      {/* Toast thông báo nhanh */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs font-semibold shadow-xl border border-slate-700">
          <span>{toastMessage}</span>
        </div>
      )}

      {/* ── 1. HEADER & BỘ LỌC PHÒNG BAN ── */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 flex items-center gap-2">
              <ListTodo className="w-6 h-6 text-blue-600" />
              Tiến Độ Thử Việc Đội Ngũ (30 Ngày)
            </h2>
            {data?.departments && data.departments.length > 0 && (
              data.canSwitchDepartment !== false && data.departments.length > 1 ? (
                <div className="relative inline-flex items-center">
                  <label htmlFor="team-onboarding-dept-select" className="sr-only">
                    Lọc theo phòng ban
                  </label>
                  <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-xs transition hover:border-slate-300 focus-within:ring-2 focus-within:ring-blue-500">
                    <Building2 className="h-3.5 w-3.5 text-blue-600" />
                    <select
                      id="team-onboarding-dept-select"
                      value={selectedDeptId ?? data.departmentId ?? ''}
                      onChange={(e) => handleSelectDepartment(Number(e.target.value))}
                      disabled={isRefreshing || loading}
                      className="bg-transparent font-semibold text-slate-700 outline-none cursor-pointer text-xs"
                    >
                      {data.departments.map((dept) => (
                        <option key={dept.id} value={dept.id}>
                          {dept.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 shadow-xs">
                  <Building2 className="h-3.5 w-3.5 text-blue-600" />
                  <span>{data.departmentName || (data.departments && data.departments[0]?.name) || 'Đội ngũ trực thuộc'}</span>
                  <span className="ml-1 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">Đội ngũ của bạn</span>
                </div>
              )
            )}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Giám sát, tùy biến mẫu checklist theo phòng ban và thêm/sửa/xóa nhiệm vụ thử việc cho từng nhân sự
          </p>
        </div>

        {/* Hành động nhanh */}
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTemplatePanelOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-xs transition ${
              templatePanelOpen
                ? 'border-blue-600 bg-blue-600 text-white hover:bg-blue-700'
                : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>Mẫu Checklist Phòng Ban</span>
          </button>

          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing || loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-xs transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
          >
            <RotateCcw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-blue-600' : ''}`} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* ── 1B. PANEL QUẢN LÝ MẪU CHECKLIST CHUNG & PHÒNG BAN ── */}
      {templatePanelOpen && (
        <div className="mb-6 rounded-xl border border-blue-200 bg-slate-50 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Layers className="w-4 h-4 text-blue-600" />
                Bộ Mẫu Checklist Thống Nhất — {templatesData?.departmentName || data?.departmentName || 'Toàn công ty'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mọi nhân viên mới (từ Tuyển dụng ATS hoặc Quản lý User) sẽ tự động nhận đủ bộ mẫu chung + mẫu đặc thù phòng ban này.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTemplatePanelOpen(false)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              aria-label="Đóng bảng mẫu checklist"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {templatesLoading ? (
            <div className="h-20 rounded-xl bg-slate-200/70 animate-pulse" />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Cột 1: Danh sách mẫu hiện có */}
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                    Mẫu chung toàn công ty ({templatesData?.companyTemplates.length || 0})
                  </p>
                  <div className="space-y-1.5">
                    {(templatesData?.companyTemplates || []).map((tpl) => (
                      <div
                        key={tpl.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-800 block truncate">{tpl.title}</span>
                          <span className="text-[10px] text-slate-500">
                            {CATEGORY_NAMES[tpl.category] || tpl.category} • Ngày {tpl.dueDay}
                          </span>
                        </div>
                        {canManageCompanyTemplates && (
                          <button
                            type="button"
                            onClick={() => handleDeleteTemplate(tpl)}
                            className="p-1 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 shrink-0"
                            title="Xóa mẫu chung"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700 mb-2">
                    Mẫu đặc thù phòng {templatesData?.departmentName || data?.departmentName} ({templatesData?.departmentTemplates.length || 0})
                  </p>
                  {(templatesData?.departmentTemplates || []).length === 0 ? (
                    <p className="text-xs text-slate-400 italic">
                      Chưa có nhiệm vụ đặc thù riêng cho phòng ban này.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {(templatesData?.departmentTemplates || []).map((tpl) => (
                        <div
                          key={tpl.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/40 px-2.5 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-800 block truncate">{tpl.title}</span>
                            <span className="text-[10px] text-slate-500">
                              {CATEGORY_NAMES[tpl.category] || tpl.category} • Ngày {tpl.dueDay}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteTemplate(tpl)}
                            className="p-1 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 shrink-0"
                            title="Xóa mẫu phòng ban"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Gợi ý nhanh theo phòng ban (VD: IT cài Docker/Git, Sales học CRM) */}
                  {templatesData?.presetSuggestions && templatesData.presetSuggestions.length > 0 && (
                    <div className="mt-3 pt-3 border-t border-slate-100">
                      <p className="text-[11px] font-semibold text-slate-500 mb-1.5">
                        Gợi ý nhanh đặc thù phòng ban:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {templatesData.presetSuggestions.map((preset) => (
                          <button
                            key={preset.title}
                            type="button"
                            disabled={savingTemplate}
                            onClick={() => handleApplyPresetSuggestion(preset)}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                          >
                            <Plus className="w-3 h-3" />
                            <span>{preset.title}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Cột 2: Form thêm mẫu mới */}
              <form
                onSubmit={handleCreateTemplate}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 self-start"
              >
                <p className="text-xs font-bold text-slate-900">Thêm mẫu nhiệm vụ mới</p>

                {canManageCompanyTemplates && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Phạm vi áp dụng
                    </label>
                    <select
                      value={templateForm.scope}
                      onChange={(e) =>
                        setTemplateForm((prev) => ({
                          ...prev,
                          scope: e.target.value as 'DEPARTMENT' | 'COMPANY',
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="DEPARTMENT">
                        Đặc thù phòng {templatesData?.departmentName || data?.departmentName}
                      </option>
                      <option value="COMPANY">Chung toàn công ty (mọi phòng ban)</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Tên nhiệm vụ mẫu *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={255}
                    placeholder="VD: Cài đặt Docker/Git hoặc Thực hành CRM..."
                    value={templateForm.title}
                    onChange={(e) => setTemplateForm((prev) => ({ ...prev, title: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Mô tả chi tiết
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Hướng dẫn cụ thể cho nhân viên mới..."
                    value={templateForm.description}
                    onChange={(e) =>
                      setTemplateForm((prev) => ({ ...prev, description: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Danh mục
                    </label>
                    <select
                      value={templateForm.category}
                      onChange={(e) =>
                        setTemplateForm((prev) => ({
                          ...prev,
                          category: e.target.value as OnboardingTaskCategory,
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                    >
                      {CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Hạn hoàn thành (Ngày thứ)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={templateForm.dueDay}
                      onChange={(e) =>
                        setTemplateForm((prev) => ({
                          ...prev,
                          dueDay: Math.max(1, Math.min(90, Number(e.target.value) || 1)),
                        }))
                      }
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingTemplate}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{savingTemplate ? 'Đang lưu...' : 'Lưu mẫu checklist'}</span>
                </button>
              </form>
            </div>
          )}
        </div>
      )}

      {/* ── 2. METRICS TỔNG QUAN PHÒNG BAN ── */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Tổng nhân sự thử việc</p>
            <p className="text-2xl font-black text-slate-900 mt-1">{data.summary.totalEmployees}</p>
            <p className="text-[11px] text-slate-500 mt-0.5">Phòng {data.departmentName}</p>
          </div>

          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Đã hoàn thành 100%</p>
            <p className="text-2xl font-black text-emerald-800 mt-1">{data.summary.completedAllCount}</p>
            <p className="text-[11px] text-emerald-600 mt-0.5">Vượt qua thử việc</p>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 shadow-xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-700">Đang thực hiện</p>
            <p className="text-2xl font-black text-blue-800 mt-1">{data.summary.inProgressCount}</p>
            <p className="text-[11px] text-blue-600 mt-0.5">Cần theo sát tiến độ</p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-700">Tiến độ trung bình</p>
              <span className="text-xs font-black text-slate-800">{data.summary.averageProgress}%</span>
            </div>
            <div className="h-2 bg-slate-200 rounded-full overflow-hidden mt-2.5">
              <div
                className="h-full bg-blue-600 rounded-full transition-all duration-500"
                style={{ width: `${data.summary.averageProgress}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1 font-medium">
              <Sparkles className="w-3 h-3 text-blue-600" /> Toàn phòng ban
            </p>
          </div>
        </div>
      )}

      {/* ── 3. SEARCH & TABS LỌC TRẠNG THÁI ── */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mb-5">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Tìm theo tên, chức danh hoặc email nhân viên..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 bg-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setStatusFilter('ALL')}
            className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
              statusFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Tất cả
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('IN_PROGRESS')}
            className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
              statusFilter === 'IN_PROGRESS'
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Đang thử việc
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('COMPLETED')}
            className={`px-3 py-1 text-xs font-bold rounded-lg transition ${
              statusFilter === 'COMPLETED'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Đã xong 100%
          </button>
        </div>
      </div>

      {/* ── 4. LOADING & ERROR STATES ── */}
      {loading && (
        <div className="space-y-3 animate-pulse">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-28 bg-slate-100 rounded-xl" />
          ))}
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-3 text-rose-700">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p className="text-xs font-medium">{error}</p>
        </div>
      )}

      {/* ── 5. DANH SÁCH NHÂN VIÊN & CHECKLIST CHI TIẾT ── */}
      {!loading && !error && filteredEmployees.length === 0 && (
        <div className="text-center py-12 border border-dashed border-slate-200 rounded-xl bg-slate-50">
          <UserCheck className="w-9 h-9 mx-auto mb-2 text-slate-300" />
          <p className="text-sm font-bold text-slate-700">Không tìm thấy nhân viên nào</p>
          <p className="text-xs text-slate-400 mt-0.5">
            {searchTerm ? 'Không khớp với từ khóa tìm kiếm.' : 'Chưa có nhân viên nào trong phòng ban này.'}
          </p>
        </div>
      )}

      {!loading && !error && filteredEmployees.length > 0 && (
        <div className="space-y-3">
          {filteredEmployees.map((emp) => {
            const isExpanded = expandedUserIds.has(emp.userId);
            const isCompletedAll = emp.progressPercent === 100;

            return (
              <div
                key={emp.userId}
                className="bg-white border border-slate-200 rounded-xl shadow-xs transition hover:border-slate-300 overflow-hidden"
              >
                {/* Header thẻ nhân viên */}
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  {/* Thông tin nhân viên */}
                  <div className="flex items-center gap-3.5">
                    <div className="relative">
                      <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white font-bold text-sm shadow-xs">
                        {emp.fullName
                          .split(' ')
                          .pop()
                          ?.charAt(0)
                          .toUpperCase() || 'U'}
                      </div>
                      <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-white" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-bold text-slate-900">{emp.fullName}</h4>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            isCompletedAll
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                          }`}
                        >
                          {isCompletedAll ? 'Hoàn tất 100%' : 'Đang thử việc'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 flex items-center gap-1.5">
                        <span>{emp.jobTitle}</span>
                        <span>•</span>
                        <span className="font-mono text-[11px]">{emp.email}</span>
                      </p>
                    </div>
                  </div>

                  {/* Thanh tiến độ & Nút mở rộng */}
                  <div className="flex items-center justify-between sm:justify-end gap-5">
                    <div className="w-48 sm:w-56">
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-[11px] text-slate-500 font-medium">
                          {emp.completedTasks}/{emp.totalTasks} nhiệm vụ
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">{emp.progressPercent}%</span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${
                            isCompletedAll ? 'bg-emerald-600' : 'bg-blue-600'
                          }`}
                          style={{ width: `${emp.progressPercent}%` }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleExpand(emp.userId)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-lg transition"
                    >
                      <span>{isExpanded ? 'Thu gọn' : `Xem ${emp.totalTasks} task`}</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Danh sách nhiệm vụ khi mở rộng */}
                {isExpanded && (
                  <div className="border-t border-slate-100 bg-slate-50 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <ListTodo className="w-4 h-4 text-blue-600" />
                        Danh sách nhiệm vụ thử việc của {emp.fullName}
                      </p>
                      <button
                        type="button"
                        onClick={() => openCreateTaskModal(emp.userId, emp.fullName)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Thêm nhiệm vụ</span>
                      </button>
                    </div>

                    <div className="space-y-2">
                      {emp.tasks.map((task) => {
                        const isToggling = togglingTaskId === task.id;
                        const isDeleting = deletingTaskId === task.id;
                        const categoryColor = CATEGORY_TAG_COLORS[task.category] || 'bg-slate-100 text-slate-600';
                        const categoryName = CATEGORY_NAMES[task.category] || task.category;

                        return (
                          <div
                            key={task.id}
                            className={`flex items-start justify-between gap-3 p-3 rounded-lg border transition ${
                              task.isCompleted
                                ? 'bg-emerald-50/50 border-emerald-200'
                                : 'bg-white border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              {/* Checkbox có thể tick trực tiếp */}
                              <button
                                type="button"
                                disabled={isToggling}
                                onClick={() => handleToggleTask(emp.userId, task)}
                                aria-label={`Đánh dấu ${task.title}`}
                                className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center transition shrink-0 ${
                                  task.isCompleted
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'border-slate-300 bg-white hover:border-blue-500'
                                } ${isToggling ? 'opacity-50 animate-pulse' : ''}`}
                              >
                                {task.isCompleted && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                              </button>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`text-xs font-bold ${
                                      task.isCompleted ? 'text-slate-500 line-through' : 'text-slate-800'
                                    }`}
                                  >
                                    {task.title}
                                  </span>
                                  <span
                                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded border uppercase tracking-wider ${categoryColor}`}
                                  >
                                    {categoryName}
                                  </span>
                                </div>
                                {task.description && (
                                  <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                                    {task.description}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <div className="flex flex-col items-end text-right">
                                <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                                  <Calendar className="w-3 h-3 text-slate-400" />
                                  Ngày {task.dueDay}
                                </span>
                                {task.isCompleted && (
                                  <span className="text-[10px] font-medium text-emerald-600 flex items-center gap-0.5 mt-0.5">
                                    <CheckCircle2 className="w-3 h-3" /> Đã hoàn tất
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
                                <button
                                  type="button"
                                  onClick={() => openEditTaskModal(emp.userId, emp.fullName, task)}
                                  title="Chỉnh sửa nhiệm vụ"
                                  aria-label={`Sửa ${task.title}`}
                                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => handleDeleteTask(emp.userId, task)}
                                  title="Xóa nhiệm vụ"
                                  aria-label={`Xóa ${task.title}`}
                                  className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── 6. MODAL THÊM / SỬA NHIỆM VỤ THỬ VIỆC CHO NHÂN VIÊN ── */}
      {taskModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {taskModal.mode === 'create'
                    ? 'Thêm nhiệm vụ thử việc mới'
                    : 'Chỉnh sửa nhiệm vụ thử việc'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Nhân sự: <span className="font-semibold text-slate-700">{taskModal.employeeName}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTaskModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Đóng hộp thoại"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {taskFormError && (
              <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {taskFormError}
              </div>
            )}

            <form onSubmit={handleSubmitTaskForm} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tiêu đề nhiệm vụ *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={255}
                  value={taskModal.title}
                  onChange={(e) => setTaskModal({ ...taskModal, title: e.target.value })}
                  placeholder="VD: Cài đặt Docker & chạy hệ thống local"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mô tả chi tiết
                </label>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={taskModal.description}
                  onChange={(e) => setTaskModal({ ...taskModal, description: e.target.value })}
                  placeholder="Mô tả tiêu chí hoàn thành hoặc tài liệu đính kèm..."
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Danh mục
                  </label>
                  <select
                    value={taskModal.category}
                    onChange={(e) =>
                      setTaskModal({
                        ...taskModal,
                        category: e.target.value as OnboardingTaskCategory,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hạn hoàn thành (Ngày thứ 1–90)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={90}
                    value={taskModal.dueDay}
                    onChange={(e) =>
                      setTaskModal({
                        ...taskModal,
                        dueDay: Number(e.target.value) || 1,
                      })
                    }
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setTaskModal(null)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingTask}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                >
                  {savingTask
                    ? 'Đang lưu...'
                    : taskModal.mode === 'create'
                      ? 'Thêm nhiệm vụ'
                      : 'Lưu thay đổi'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
