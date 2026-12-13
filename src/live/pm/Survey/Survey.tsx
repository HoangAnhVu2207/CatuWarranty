import {useMemo, useState} from 'react';
import {ArrowRight, CalendarClock, CheckCircle2, ClipboardList, Film, Plane} from 'lucide-react';
import {useResource} from '../../core/resource';
import {duplicatedPrefixes, formatDateTime, statusLabel} from '../../core/labels';
import {KpiCard, KpiStrip} from '../../shared/KpiCard/KpiCard';
import {DeadlinePill, ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {SearchInput} from '../../shared/SearchInput/SearchInput';
import {TabBar, type TabItem} from '../../shared/TabBar/TabBar';
import {listProjectSurveyPlans, listProjectSurveyTasks} from './Survey.api';
import type {SurveyPlanSummary, SurveyTaskSummary} from './Survey.types';
import {SurveyPlanCreate} from './SurveyPlanCreate';
import {SurveyRequestCreate} from './SurveyRequestCreate';
import {SurveyTaskAssign} from './SurveyTaskAssign';
import './Survey.scss';

export type PmSurveyTab = 'tasks' | 'plans';

export interface PmSurveyUrlState {
  tab: PmSurveyTab;
  status: string;
  q: string;
}

export interface PmSurveyListProps {
  projectId: string;
  /** Optional verified selected project label (host wires; wraps long names cleanly). */
  projectName?: string;
  /** Controlled query string owned by Codex host (without or with leading '?'). */
  queryString?: string;
  /** Emits the updated query string (preserving host params) when tab/filter/search changes. */
  onQueryChange?: (nextQueryString: string, mode?: 'push' | 'replace') => void;
  /** Builds the canonical href for a task detail route (wired by Codex / S3). */
  getTaskHref?: (taskId: string, projectId: string) => string;
  /** Builds the canonical href for a plan detail route (wired by Codex / S3). */
  getPlanHref?: (planId: string, projectId: string) => string;
  /** Optional click callback when a task row or link is activated. */
  onSelectTask?: (task: SurveyTaskSummary) => void;
  /** Optional click callback when a plan row or link is activated. */
  onSelectPlan?: (plan: SurveyPlanSummary) => void;
}

const SUPPLEMENT_STATUSES = new Set([
  'NEEDS_SUPPLEMENT',
  'SUPPLEMENT_REQUIRED',
  'PENDING_SUPPLEMENT',
  'CHANGES_REQUESTED',
  'REJECTED',
]);

const COMPLETED_STATUSES = new Set(['COMPLETED']);

const TERMINAL_OR_SUBMITTED_STATUSES = new Set([
  'COMPLETED',
  'CANCELLED',
  'CANCELED',
  'SUBMITTED',
  'APPROVED',
  'CONFIRMED',
  'REJECTED',
  'DECLINED',
]);

function surveyTypeText(type?: string | null): string {
  switch ((type ?? '').toUpperCase()) {
    case 'BASELINE':
      return 'Khảo sát cơ sở';
    case 'PERIODIC':
      return 'Khảo sát định kỳ';
    case 'AD_HOC':
      return 'Khảo sát bổ sung';
    default:
      return 'Nhiệm vụ khảo sát';
  }
}

function normalizeStatusText(code?: string | null): string {
  const upper = (code ?? '').toUpperCase();
  if (upper === 'POSTPONED') return 'Đã hoãn';
  return statusLabel(code ?? undefined);
}

function normalizeScopeAvailability(code?: string | null): string {
  if (!code || !code.trim()) return '—';
  return statusLabel(code);
}

function statusTone(code?: string | null): 'ok' | 'wait' | 'issue' | 'neutral' {
  const upper = (code ?? '').toUpperCase();
  if (SUPPLEMENT_STATUSES.has(upper)) return 'issue';
  if (COMPLETED_STATUSES.has(upper) || upper === 'APPROVED' || upper === 'CONFIRMED') return 'ok';
  if (upper === 'SUBMITTED' || upper === 'POSTPONED') return 'wait';
  return 'neutral';
}

function isNearOrOverdue(dueAt?: string | null, status?: string | null): boolean {
  if (!dueAt || TERMINAL_OR_SUBMITTED_STATUSES.has((status ?? '').toUpperCase())) return false;
  const ms = Date.parse(dueAt);
  return Number.isFinite(ms) && ms <= Date.now() + 72 * 3600_000;
}

export function parseSurveyQuery(queryString?: string): PmSurveyUrlState {
  const raw = (queryString ?? '').replace(/^\?/, '');
  const params = new URLSearchParams(raw);
  const tab: PmSurveyTab = params.get('tab') === 'plans' ? 'plans' : 'tasks';
  const status = (params.get('status') ?? '').trim().toUpperCase();
  const q = params.get('q') ?? '';
  return {tab, status, q};
}

export function buildSurveyQuery(baseQueryString: string | undefined, next: PmSurveyUrlState): string {
  const raw = (baseQueryString ?? '').replace(/^\?/, '');
  const params = new URLSearchParams(raw);

  if (next.tab === 'plans') params.set('tab', 'plans');
  else params.delete('tab');

  if (next.status) params.set('status', next.status);
  else params.delete('status');

  if (next.q.length > 0) params.set('q', next.q);
  else params.delete('q');

  return params.toString();
}

export function PmSurveyList({
  projectId,
  projectName,
  queryString,
  onQueryChange,
  getTaskHref,
  getPlanHref,
  onSelectTask,
  onSelectPlan,
}: PmSurveyListProps) {
  const isControlled = queryString !== undefined;
  const [uncontrolledState, setUncontrolledState] = useState<PmSurveyUrlState>({
    tab: 'tasks',
    status: '',
    q: '',
  });

  const urlState = useMemo(
    () => (isControlled ? parseSurveyQuery(queryString) : uncontrolledState),
    [isControlled, queryString, uncontrolledState],
  );

  const commitQueryPatch = (patch: Partial<PmSurveyUrlState>, mode: 'push' | 'replace' = 'replace') => {
    const next: PmSurveyUrlState = {...urlState, ...patch};
    if (!isControlled) {
      setUncontrolledState(next);
    }
    if (onQueryChange) {
      onQueryChange(buildSurveyQuery(queryString, next), mode);
    }
  };

  const tasksState = useResource(
    projectId ? `pm-survey-tasks:${projectId}` : '',
    signal => listProjectSurveyTasks(projectId, signal),
  );
  const plansState = useResource(
    projectId ? `pm-survey-plans:${projectId}` : '',
    signal => listProjectSurveyPlans(projectId, signal),
  );

  const tasksLoaded = tasksState.data !== undefined;
  const plansLoaded = plansState.data !== undefined;
  const tasks = tasksState.data ?? [];
  const plans = plansState.data ?? [];

  const activeState = urlState.tab === 'tasks' ? tasksState : plansState;
  const activeSettled = Boolean(!projectId.trim() || activeState.data !== undefined || activeState.error);

  const taskDupPrefixes = useMemo(() => duplicatedPrefixes(tasks.map(t => t.id)), [tasks]);
  const planDupPrefixes = useMemo(() => duplicatedPrefixes(plans.map(p => p.id)), [plans]);

  const taskStatusCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of tasks) {
      const key = (row.status ?? '').toUpperCase();
      if (key) map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [tasks]);

  const planStatusCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of plans) {
      const key = (row.status ?? '').toUpperCase();
      if (key) map.set(key, (map.get(key) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [plans]);

  const filteredTasks = useMemo(() => {
    const q = urlState.q.trim().toLowerCase();
    return tasks.filter(row => {
      if (urlState.status === '__SUPPLEMENT__') {
        if (!SUPPLEMENT_STATUSES.has((row.status ?? '').toUpperCase())) return false;
      } else if (urlState.status === '__OVERDUE__') {
        if (!isNearOrOverdue(row.dueAt, row.status)) return false;
      } else if (urlState.status && (row.status ?? '').toUpperCase() !== urlState.status) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        surveyTypeText(row.surveyType),
        normalizeStatusText(row.status),
        row.operatorDisplayName ?? '',
        row.operatorId ?? '',
        row.id,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [tasks, urlState.status, urlState.q]);

  const filteredPlans = useMemo(() => {
    const q = urlState.q.trim().toLowerCase();
    return plans.filter(row => {
      if (urlState.status && (row.status ?? '').toUpperCase() !== urlState.status) return false;
      if (!q) return true;
      const haystack = [
        surveyTypeText(row.surveyType),
        normalizeStatusText(row.status),
        row.id,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [plans, urlState.status, urlState.q]);

  const nearOrOverdueCount = useMemo(
    () => tasks.filter(t => isNearOrOverdue(t.dueAt, t.status)).length,
    [tasks],
  );
  const supplementCount = useMemo(
    () => tasks.filter(t => SUPPLEMENT_STATUSES.has((t.status ?? '').toUpperCase())).length,
    [tasks],
  );
  const completedTasksCount = useMemo(
    () => tasks.filter(t => COMPLETED_STATUSES.has((t.status ?? '').toUpperCase())).length,
    [tasks],
  );

  const tabItems: TabItem<PmSurveyTab>[] = [
    {
      id: 'tasks',
      label: 'Nhiệm vụ khảo sát',
      icon: <Plane size={15} aria-hidden="true"/>,
      badge: tasksLoaded ? tasks.length : undefined,
      reserveBadge: true,
    },
    {
      id: 'plans',
      label: 'Kế hoạch khảo sát',
      icon: <CalendarClock size={15} aria-hidden="true"/>,
      badge: plansLoaded ? plans.length : undefined,
      reserveBadge: true,
    },
  ];

  const activeLoaded = urlState.tab === 'tasks' ? tasksLoaded : plansLoaded;
  const activeTotalCount = urlState.tab === 'tasks' ? tasks.length : plans.length;
  const activeStatusCounts = urlState.tab === 'tasks' ? taskStatusCounts : planStatusCounts;
  const hasActiveFilters = Boolean(urlState.status || urlState.q.trim());
  const showTaskAction = Boolean(getTaskHref || onSelectTask);
  const showPlanAction = Boolean(getPlanHref || onSelectPlan);

  const handleTabChange = (nextTab: PmSurveyTab) => {
    if (nextTab === urlState.tab) return;
    commitQueryPatch({tab: nextTab, status: '', q: ''}, 'push');
  };

  const handleResetFilters = () => {
    commitQueryPatch({status: '', q: ''}, 'replace');
  };

  if (!projectId.trim()) {
    return (
      <section className="stack pmSurvey" data-route-ready="true">
        <EmptyState title="Chưa chọn dự án.">
          Hãy chọn một dự án trong phạm vi phụ trách để xem nhiệm vụ và kế hoạch khảo sát.
        </EmptyState>
      </section>
    );
  }

  return (
    <section
      className="stack pmSurvey"
      aria-label="Nhiệm vụ và kế hoạch khảo sát"
      data-route-ready={activeSettled ? 'true' : 'false'}
    >
      <header className="pmSurveyHeader">
        <div className="pmSurveyTitleBlock">
          <h1>Khảo sát</h1>
          {projectName?.trim() ? (
            <p className="pmSurveyProjectName">{projectName.trim()}</p>
          ) : (
            <p>
              Theo dõi phân công chuyến bay, hạn nộp dữ liệu và kế hoạch khảo sát thuộc dự án đang chọn.
            </p>
          )}
        </div>
      </header>

      <KpiStrip>
        <KpiCard
          label="Tổng nhiệm vụ"
          value={
            tasksState.error ? (
              <span className="pmSurveyKpiText">Chưa tải được</span>
            ) : tasksLoaded ? (
              <span className="pmSurveyKpiNum">{tasks.length.toLocaleString('vi-VN')}</span>
            ) : (
              <span className="pmSurveyKpiText">—</span>
            )
          }
          hint={
            tasksState.error
              ? 'Không đồng bộ được danh sách nhiệm vụ'
              : tasksLoaded
                ? `${completedTasksCount} đã hoàn tất`
                : 'Đang đồng bộ…'
          }
          tone={tasksState.error ? 'issue' : 'default'}
          icon={<Plane size={18}/>}
        />
        <KpiCard
          label="Chờ bổ sung"
          value={
            tasksState.error ? (
              <span className="pmSurveyKpiText">Chưa tải được</span>
            ) : tasksLoaded ? (
              <span className="pmSurveyKpiNum">{supplementCount.toLocaleString('vi-VN')}</span>
            ) : (
              <span className="pmSurveyKpiText">—</span>
            )
          }
          hint={tasksState.error ? 'Không đồng bộ được dữ liệu' : 'Cần rà soát hoặc bay bổ sung'}
          tone={tasksState.error || (tasksLoaded && supplementCount > 0) ? 'issue' : 'default'}
          icon={<ClipboardList size={18}/>}
        />
        <KpiCard
          label="Gần / quá hạn nộp"
          value={
            tasksState.error ? (
              <span className="pmSurveyKpiText">Chưa tải được</span>
            ) : tasksLoaded ? (
              <span className="pmSurveyKpiNum">{nearOrOverdueCount.toLocaleString('vi-VN')}</span>
            ) : (
              <span className="pmSurveyKpiText">—</span>
            )
          }
          hint={tasksState.error ? 'Không đồng bộ được dữ liệu' : 'Nhiệm vụ chưa nộp trong 72 giờ tới'}
          tone={tasksState.error ? 'issue' : tasksLoaded && nearOrOverdueCount > 0 ? 'wait' : 'default'}
          icon={<CalendarClock size={18}/>}
        />
        <KpiCard
          label="Kế hoạch khảo sát"
          value={
            plansState.error ? (
              <span className="pmSurveyKpiText">Chưa tải được</span>
            ) : plansLoaded ? (
              <span className="pmSurveyKpiNum">{plans.length.toLocaleString('vi-VN')}</span>
            ) : (
              <span className="pmSurveyKpiText">—</span>
            )
          }
          hint={plansState.error ? 'Không đồng bộ được danh sách kế hoạch' : 'Kế hoạch định kỳ của dự án'}
          tone={plansState.error ? 'issue' : plansLoaded && plans.length > 0 ? 'ok' : 'default'}
          icon={<CheckCircle2 size={18}/>}
        />
      </KpiStrip>

      <div className="pmSurveyNavRow">
        <TabBar
          items={tabItems}
          active={urlState.tab}
          onChange={handleTabChange}
          ariaLabel="Chuyển giữa Nhiệm vụ và Kế hoạch khảo sát"
          activationMode="manual"
        />
        <div className="pmSurveyToolbar">
          <div className="pmSurveyControls">
            <SearchInput
              value={urlState.q}
              onChange={q => commitQueryPatch({q}, 'replace')}
              placeholder={
                urlState.tab === 'tasks'
                  ? 'Tìm theo loại khảo sát, người bay, mã…'
                  : 'Tìm theo loại kế hoạch, trạng thái, mã…'
              }
              ariaLabel="Tìm kiếm khảo sát"
            />
            <label className="pmSurveySelect inlineControl">
              <span>Trạng thái</span>
              <select
                value={urlState.status}
                onChange={e => commitQueryPatch({status: e.target.value}, 'replace')}
                aria-label="Lọc theo trạng thái"
              >
                <option value="">
                  {activeLoaded ? `Tất cả (${activeTotalCount})` : 'Tất cả'}
                </option>
                {urlState.tab === 'tasks' && supplementCount > 0 && (
                  <option value="__SUPPLEMENT__">Chờ bổ sung ({supplementCount})</option>
                )}
                {urlState.tab === 'tasks' && nearOrOverdueCount > 0 && (
                  <option value="__OVERDUE__">Gần / quá hạn nộp ({nearOrOverdueCount})</option>
                )}
                {activeStatusCounts.map(([code, count]) => (
                  <option key={code} value={code}>
                    {normalizeStatusText(code)} ({count})
                  </option>
                ))}
              </select>
            </label>
            {hasActiveFilters && (
              <button type="button" className="secondary pmSurveyResetBtn" onClick={handleResetFilters}>
                Xóa bộ lọc
              </button>
            )}
          </div>
        </div>
      </div>

      {urlState.tab === 'tasks' ? (
        <div className="pmSurveyPanel">
          {tasksState.statusCode !== 401 && tasksState.statusCode !== 403 && (
            <div className="pmSurveyActionsRow">
              <SurveyTaskAssign key={projectId} projectId={projectId} onAssigned={tasksState.retry}
                taskHref={getTaskHref ? id => getTaskHref(id, projectId) : undefined}/>
              <SurveyRequestCreate key={'req:' + projectId} projectId={projectId} plans={plans} onCreated={tasksState.retry}/>
            </div>
          )}
          <ResourceState state={tasksState} loading="Đang tải danh sách nhiệm vụ khảo sát…"/>
          {tasksLoaded && tasks.length === 0 && (
            <EmptyState title="Chưa có nhiệm vụ khảo sát trong dự án này.">
              Nhiệm vụ sẽ hiển thị tại đây sau khi Quản lý dự án phân công chuyến bay cho người điều khiển.
            </EmptyState>
          )}
          {tasksLoaded && tasks.length > 0 && filteredTasks.length === 0 && (
            <EmptyState title="Không có nhiệm vụ nào khớp bộ lọc hiện tại.">
              <button type="button" className="secondary" onClick={handleResetFilters}>
                Xem tất cả nhiệm vụ
              </button>
            </EmptyState>
          )}
          {tasksLoaded && filteredTasks.length > 0 && (
            <div className="pmSurveyTableScroll" tabIndex={0} role="region" aria-label="Bảng nhiệm vụ khảo sát">
              <table className="pmSurveyTable" aria-label="Danh sách nhiệm vụ khảo sát">
                <thead>
                  <tr>
                    <th scope="col">Nhiệm vụ</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Hạn nộp</th>
                    <th scope="col">Người điều khiển</th>
                    <th scope="col">Lượt nộp</th>
                    <th scope="col">Phạm vi</th>
                    {showTaskAction && <th scope="col" className="pmSurveyColAction">Thao tác</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredTasks.map(task => {
                    const href = getTaskHref?.(task.id, projectId);
                    const datasetCountKnown =
                      typeof task.datasetCount === 'number' && Number.isFinite(task.datasetCount);
                    return (
                      <tr
                        key={task.id}
                        data-scroll-anchor={`survey-task-${task.id}`}
                        className={onSelectTask ? 'isClickable' : undefined}
                        onClick={e => {
                          if (!onSelectTask || (e.target as HTMLElement).closest('a,button')) return;
                          onSelectTask(task);
                        }}
                      >
                        <td className="pmSurveyPrimaryCell">
                          <span className="pmSurveyPrimaryTitle">{surveyTypeText(task.surveyType)}</span>
                          <div className="pmSurveyPrimarySub">
                            <ShortId
                              value={task.id}
                              label="mã nhiệm vụ"
                              disambiguate={taskDupPrefixes}
                              compact
                            />
                          </div>
                        </td>
                        <td>
                          <StatusPill tone={statusTone(task.status)}>
                            {normalizeStatusText(task.status)}
                          </StatusPill>
                        </td>
                        <td className="pmSurveyMono">
                          {task.dueAt ? (
                            <DeadlinePill at={task.dueAt} status={task.status}/>
                          ) : (
                            <span className="pmSurveyMuted">Chưa đặt hạn</span>
                          )}
                        </td>
                        <td className="pmSurveyWrapCell">
                          {task.operatorDisplayName ? (
                            <span>{task.operatorDisplayName}</span>
                          ) : task.operatorId ? (
                            <ShortId value={task.operatorId} label="mã người điều khiển" compact/>
                          ) : (
                            <span className="pmSurveyMuted">Chưa phân công</span>
                          )}
                        </td>
                        <td className="pmSurveyMono">
                          <span className="pmSurveyCountChip">
                            <Film size={14} aria-hidden="true"/>
                            {datasetCountKnown ? task.datasetCount : '—'}
                          </span>
                        </td>
                        <td>
                          <span className="pmSurveyScopeText">
                            {normalizeScopeAvailability(task.scopeAvailability)}
                          </span>
                        </td>
                        {showTaskAction && (
                          <td className="pmSurveyColAction">
                            {href ? (
                              <a
                                className="secondary pmSurveyOpenLink"
                                href={href}
                                onClick={e => {
                                  if (onSelectTask) {
                                    e.preventDefault();
                                    onSelectTask(task);
                                  }
                                }}
                              >
                                <span>Chi tiết</span>
                                <ArrowRight size={14} aria-hidden="true"/>
                              </a>
                            ) : (
                              <button
                                type="button"
                                className="secondary pmSurveyOpenLink"
                                onClick={() => onSelectTask?.(task)}
                              >
                                <span>Chi tiết</span>
                                <ArrowRight size={14} aria-hidden="true"/>
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="pmSurveyPanel">
          {plansState.statusCode !== 401 && plansState.statusCode !== 403 &&
            <SurveyPlanCreate key={projectId} projectId={projectId} onCreated={plansState.retry}
              planHref={getPlanHref ? id => getPlanHref(id, projectId) : undefined}/>}
          <ResourceState state={plansState} loading="Đang tải danh sách kế hoạch khảo sát…"/>
          {plansLoaded && plans.length === 0 && (
            <EmptyState title="Chưa có kế hoạch khảo sát trong dự án này.">
              Kế hoạch định kỳ sẽ hiển thị tại đây sau khi được tạo cho tuyến đã xác nhận.
            </EmptyState>
          )}
          {plansLoaded && plans.length > 0 && filteredPlans.length === 0 && (
            <EmptyState title="Không có kế hoạch nào khớp bộ lọc hiện tại.">
              <button type="button" className="secondary" onClick={handleResetFilters}>
                Xem tất cả kế hoạch
              </button>
            </EmptyState>
          )}
          {plansLoaded && filteredPlans.length > 0 && (
            <div className="pmSurveyTableScroll" tabIndex={0} role="region" aria-label="Bảng kế hoạch khảo sát">
              <table className="pmSurveyTable" aria-label="Danh sách kế hoạch khảo sát">
                <thead>
                  <tr>
                    <th scope="col">Loại kế hoạch</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Thời gian dự kiến</th>
                    <th scope="col">Kết thúc dự kiến</th>
                    <th scope="col">Phạm vi</th>
                    <th scope="col">Mã</th>
                    {showPlanAction && <th scope="col" className="pmSurveyColAction">Thao tác</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredPlans.map(plan => {
                    const href = getPlanHref?.(plan.id, projectId);
                    return (
                      <tr
                        key={plan.id}
                        data-scroll-anchor={`survey-plan-${plan.id}`}
                        className={onSelectPlan ? 'isClickable' : undefined}
                        onClick={e => {
                          if (!onSelectPlan || (e.target as HTMLElement).closest('a,button')) return;
                          onSelectPlan(plan);
                        }}
                      >
                        <td className="pmSurveyPrimaryCell">
                          <span className="pmSurveyPrimaryTitle">{surveyTypeText(plan.surveyType)}</span>
                        </td>
                        <td>
                          <StatusPill tone={statusTone(plan.status)}>
                            {normalizeStatusText(plan.status)}
                          </StatusPill>
                        </td>
                        <td className="pmSurveyMono">
                          {plan.plannedAt ? formatDateTime(plan.plannedAt) : 'Chưa đặt lịch'}
                        </td>
                        <td className="pmSurveyMono">
                          {plan.plannedEndAt ? formatDateTime(plan.plannedEndAt) : '—'}
                        </td>
                        <td>
                          <span className="pmSurveyScopeText">
                            {normalizeScopeAvailability(plan.scopeAvailability)}
                          </span>
                        </td>
                        <td className="pmSurveyMono">
                          <ShortId
                            value={plan.id}
                            label="mã kế hoạch"
                            disambiguate={planDupPrefixes}
                            compact
                          />
                        </td>
                        {showPlanAction && (
                          <td className="pmSurveyColAction">
                            {href ? (
                              <a
                                className="secondary pmSurveyOpenLink"
                                href={href}
                                onClick={e => {
                                  if (onSelectPlan) {
                                    e.preventDefault();
                                    onSelectPlan(plan);
                                  }
                                }}
                              >
                                <span>Chi tiết</span>
                                <ArrowRight size={14} aria-hidden="true"/>
                              </a>
                            ) : (
                              <button
                                type="button"
                                className="secondary pmSurveyOpenLink"
                                onClick={() => onSelectPlan?.(plan)}
                              >
                                <span>Chi tiết</span>
                                <ArrowRight size={14} aria-hidden="true"/>
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default PmSurveyList;
