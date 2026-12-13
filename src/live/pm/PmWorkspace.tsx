import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle, Archive, ArrowLeft, ChartNoAxesColumn, ChevronDown, ChevronRight, Cpu, FileText,
  FolderKanban, LayoutDashboard, LogOut, MapPin, MessageSquareWarning, PanelLeftClose, PanelLeftOpen,
  Plane, Plus, Route, UserCircle, Users, WifiOff, Wrench,
} from 'lucide-react';
import {ToastStack, ToastStackProvider} from '@/components/arc/toast-stack/toast-stack';
import ThemeSwitch from '@/components/arc/theme-switch/theme-switch';
import Tooltip from '@/components/arc/tooltip/tooltip';
import {Button} from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {cn} from '@/lib/utils';
import {useTheme} from '../core/theme';
import {useResource} from '../core/resource';
import type {Project} from '../core/schedule';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {ProjectPicker, type ProjectOverviewRow} from '../shared/ProjectPicker/ProjectPicker';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {StatusPill} from '../shared/RecordMeta/RecordMeta';
import {
  PM_DASHBOARD_HASH,
  PM_NOTIFICATIONS_HASH,
  PM_PROFILE_HASH,
  PM_PROJECTS_HASH,
  getPmRouteProjectId,
  isPmAliasRoute,
  pmProjectAlignmentHash,
  pmProjectCasesHash,
  pmProjectCoordinationHash,
  pmProjectDefectsHash,
  pmProjectDetailHash,
  pmProjectFieldHash,
  pmProjectFieldTaskHash,
  pmProjectObservationHash,
  pmProjectOfflineHash,
  pmNotificationHash,
  pmProjectRepairsHash,
  pmProjectRepairItemHash,
  pmProjectRepairTaskHash,
  pmProjectHashForAlias,
  pmProjectReportsHash,
  pmProjectResearchHash,
  pmProjectRetentionHash,
  pmProjectSurveyPlanHash,
  pmProjectSurveyTaskHash,
  pmProjectSurveysHash,
  pmProjectSwitchHash,
  readPmRoute,
  readReturnQuery,
  type PmAliasKind,
  type PmQueryMode,
} from './pmNavigation';
import {
  clearPmScrollStore,
  ensurePmEntryId,
  getPmEntryIdFromHistory,
  loadPmSnapshot,
  replacePmHashPreservingEntry,
  restorePmScrollAndFocus,
  savePmSnapshot,
  type PmScrollSnapshot,
} from './pmScrollRestore';
import PmDashboard from './PmDashboard';
import PmProjectDetail from './PmProjectDetail';
import PmAlignment from './Alignment/PmAlignment';
import {PmReports} from './Reports/PmReports';
import {PmSurveyList} from './Survey/Survey';
import {PmSurveyPlanDetail, PmSurveyTaskDetail} from './Survey/SurveyDetail';
import {
  FieldTaskDetailPage,
  PmFieldListPage,
  buildFieldListQuery,
  parseFieldListQuery,
} from './FieldRepairs';
import {
  getPmOverviewLength,
  getPmOverviewOpenDefects,
  loadPmProjectOverviews,
  loadPmProjects,
  loadPmWorkPackage,
} from './pmProjects.api';
import {TabBar} from '../shared/TabBar/TabBar';
import {FieldObservationDetail, FieldObservationList} from './FieldRepairs/field/FieldObservations';
import {NotificationBell} from '../shared/NotificationBell/NotificationBell';
import {CasesPanel} from './Casework/CasesPanel';
import {PmDefectsPage} from './Defects/PmDefectsPage';
import {PmCoordinationPage} from './Coordination/PmCoordinationPage';
import {PmAiResearchPage} from './Research/PmAiResearchPage';
import {PmRetentionPage} from './Retention/PmRetentionPage';
import Profile from '../Profile/Profile';
import {PmNotificationsInbox} from './Notifications/PmNotificationsInbox';
import {PmNotificationSource} from './Notifications/PmNotificationSource';
import {PmOfflinePage} from './Offline/PmOfflinePage';
import {PmRepairItem, PmRepairList, PmRepairTask} from './FieldRepairs/repairs/PmRepairWorkspace';
import type {PmProjectOverview} from './pmProjects.types';
import '../shell/Workspace/Workspace.scss';
import '../shell/SupervisorNav/SupervisorNav.scss';
import './PmWorkspace.scss';

const ALIAS_LABELS: Record<PmAliasKind, string> = {
  alignment: 'Hình học tuyến',
  surveys: 'Khảo sát',
  field: 'Hiện trường',
  cases: 'Phản ánh',
  defects: 'Khiếm khuyết',
  coordination: 'Điều phối dự án',
  research: 'Nghiên cứu & AI',
  retention: 'Lưu giữ & Phong tỏa',
  reports: 'Báo cáo',
  offline: 'Điều phối ngoại tuyến',
};

function formatProjectsError(statusCode?: number, error?: string): string {
  if (!error) return '';
  if (statusCode === 403 || /\b403\b|forbidden/i.test(error)) {
    return 'Bạn không có quyền truy cập danh sách dự án này.';
  }
  return 'Không tải được danh sách dự án. Vui lòng thử lại.';
}

function toPickerOverviewRow(ov: PmProjectOverview): ProjectOverviewRow {
  const openDefectsCount = getPmOverviewOpenDefects(ov);
  const warranties = Array.isArray(ov.warranties)
    ? ov.warranties.map(w => ({
        startDate: w.startDate ?? undefined,
        endDate: w.endDate ?? undefined,
        status: w.status ?? undefined,
      }))
    : ov.warranties ?? null;
  return {
    projectId: ov.projectId,
    locality: ov.locality ?? ov.localityName ?? null,
    warranties,
    openDefects: openDefectsCount !== null
      ? {value: openDefectsCount, availability: 'AVAILABLE'}
      : ov.openDefects
        ? {value: ov.openDefects.value ?? null, availability: ov.openDefects.availability ?? undefined}
        : undefined,
    totalLengthMeters: getPmOverviewLength(ov),
  };
}

function PmProjectSurveys({projectId, queryString, onQueryChange}: {
  projectId: string;
  queryString: string;
  onQueryChange: (query: string, mode?: PmQueryMode) => void;
}) {
  const {data} = useResource(projectId, signal => loadPmWorkPackage(projectId, signal));
  return <PmSurveyList
    projectId={projectId}
    projectName={data?.projectId === projectId ? data.name : undefined}
    queryString={queryString}
    onQueryChange={onQueryChange}
    getTaskHref={(taskId, pid) => pmProjectSurveyTaskHash(pid, taskId, queryString)}
    getPlanHref={(planId, pid) => pmProjectSurveyPlanHash(pid, planId, undefined, queryString)}
  />;
}

function PmProjectSurveyTaskHost({projectId, taskId, queryString}: {
  projectId: string;
  taskId: string;
  queryString: string;
}) {
  const wpState = useResource(`pm-work-package/${projectId}`, signal => loadPmWorkPackage(projectId, signal));
  const returnQuery = readReturnQuery(queryString);
  const backHref = pmProjectSurveysHash(projectId, returnQuery);
  if (!wpState.data) {
    return (
      <section className="stack" data-route-ready={String(Boolean(wpState.error))}>
        <ResourceState
          state={wpState}
          loading="Đang xác minh phạm vi dự án…"
          backHref={backHref}
          backLabel="Quay lại danh sách khảo sát"
          messages={{
            403: {
              title: 'Dự án nằm ngoài phạm vi quản lý của bạn',
              description: 'Bạn không có quyền truy cập nhiệm vụ khảo sát của dự án này.',
            },
            404: {
              title: 'Không tìm thấy dự án',
              description: 'Dự án không tồn tại hoặc không thuộc phạm vi quản lý hiện tại của bạn.',
            },
          }}
        />
      </section>
    );
  }
  return (
    <PmSurveyTaskDetail
      projectId={projectId}
      taskId={taskId}
      projectName={wpState.data.name}
      backHref={backHref}
      getTaskHref={(relatedTaskId, pid) => pmProjectSurveyTaskHash(pid, relatedTaskId, returnQuery)}
      datasetId={new URLSearchParams(queryString).get('dataset') ?? undefined}
      datasetBackHref={pmProjectSurveyTaskHash(projectId, taskId, returnQuery)}
      getDatasetHref={datasetId => pmProjectSurveyTaskHash(projectId, taskId, returnQuery, datasetId)}
    />
  );
}

/** `from` carries only status/search/afterId of this project's Field list. */
function fieldReturnQuery(query: string): string {
  return buildFieldListQuery('', parseFieldListQuery(readReturnQuery(query)));
}

function PmProjectFieldHome({projectId, query, onChange}: {
  projectId: string; query: string; onChange: (query: string, mode?: PmQueryMode) => void;
}) {
  const params = new URLSearchParams(query);
  const selected = params.get('tab') === 'observations' ? 'observations' : 'tasks';
  return <>
    <TabBar items={[{id: 'tasks', label: 'Nhiệm vụ'}, {id: 'observations', label: 'Lỗi phát sinh'}]}
      active={selected} ariaLabel="Công việc hiện trường" onChange={tab => {
        if (tab === 'observations') params.set('tab', tab);
        else params.delete('tab');
        onChange(params.toString(), 'push');
      }}/>
    {selected === 'observations'
      ? <FieldObservationList project={projectId} query={query} onChange={next => onChange(next, 'push')}
          detailHref={id => pmProjectObservationHash(projectId, id, query)}/>
      : <PmFieldListPage projectId={projectId} queryString={query} onQueryChange={onChange}
          getTaskHref={(id, pid) => pmProjectFieldTaskHash(pid, id, query)}/>}
  </>;
}

function PmProjectFieldTaskHost({projectId, taskId, queryString}: {
  projectId: string;
  taskId: string;
  queryString: string;
}) {
  const wpState = useResource(`pm-work-package/${projectId}`, signal => loadPmWorkPackage(projectId, signal));
  const backHref = pmProjectFieldHash(projectId, fieldReturnQuery(queryString));
  const wpValid = Boolean(wpState.data && wpState.data.projectId?.toLowerCase() === projectId.toLowerCase());
  if (!wpState.data || !wpValid) {
    const wrongIdentity = Boolean(wpState.data) && !wpValid;
    return (
      <section className="stack" data-route-ready={String(Boolean(wpState.error) || wrongIdentity)}>
        <ResourceState
          state={wrongIdentity ? {error: 'Gói công việc không khớp dự án đang mở.', retry: wpState.retry} : wpState}
          loading="Đang xác minh phạm vi dự án…"
          backHref={backHref}
          backLabel="Quay lại danh sách hiện trường"
          messages={{
            403: {title: 'Không xem được nhiệm vụ này', description: 'Nhiệm vụ không khả dụng với tài khoản hoặc dự án hiện tại.'},
            404: {title: 'Không xem được nhiệm vụ này', description: 'Nhiệm vụ không khả dụng với tài khoản hoặc dự án hiện tại.'},
          }}
        />
      </section>
    );
  }
  return (
    <FieldTaskDetailPage
      projectId={projectId}
      taskId={taskId}
      projectName={wpState.data.name}
      backHref={backHref}
    />
  );
}

function PmProjectSurveyPlanHost({projectId, planId, occurrenceId, queryString}: {
  projectId: string;
  planId: string;
  occurrenceId?: string;
  queryString: string;
}) {
  const wpState = useResource(`pm-work-package/${projectId}`, signal => loadPmWorkPackage(projectId, signal));
  const returnQuery = readReturnQuery(queryString) || 'tab=plans';
  const backHref = pmProjectSurveysHash(projectId, returnQuery);
  if (!wpState.data) {
    return (
      <section className="stack" data-route-ready={String(Boolean(wpState.error))}>
        <ResourceState
          state={wpState}
          loading="Đang xác minh phạm vi dự án…"
          backHref={backHref}
          backLabel="Quay lại danh sách khảo sát"
          messages={{
            403: {
              title: 'Dự án nằm ngoài phạm vi quản lý của bạn',
              description: 'Bạn không có quyền truy cập kế hoạch khảo sát của dự án này.',
            },
            404: {
              title: 'Không tìm thấy dự án',
              description: 'Dự án không tồn tại hoặc không thuộc phạm vi quản lý hiện tại của bạn.',
            },
          }}
        />
      </section>
    );
  }
  return (
    <PmSurveyPlanDetail
      projectId={projectId}
      planId={planId}
      occurrenceId={occurrenceId}
      projectName={wpState.data.name}
      backHref={backHref}
      getOccurrenceHref={(occId, pidPlan, pid) => pmProjectSurveyPlanHash(pid, pidPlan, occId, returnQuery)}
      getTaskHref={(taskId, pid) => pmProjectSurveyTaskHash(pid, taskId, 'tab=tasks')}
    />
  );
}

export default function PmWorkspace({
  userId,
  displayName,
  signOut,
  error,
}: {
  userId: string;
  displayName: string;
  signOut: () => void;
  error: string;
}) {
  const {theme, changeTheme} = useTheme();
  const [hash, setHash] = useState(() => location.hash || PM_DASHBOARD_HASH);
  const [navSeq, setNavSeq] = useState(0);
  const [sessionProjectId, setSessionProjectId] = useState<string | null>(null);
  const [projectsRefreshGen, setProjectsRefreshGen] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [overviewsArmedGen, setOverviewsArmedGen] = useState('');
  const mainRef = useRef<HTMLElement>(null);
  const pickerHostRef = useRef<HTMLDivElement>(null);
  const currentEntryId = useRef<string>('');
  const pendingRestore = useRef<PmScrollSnapshot | null>(null);
  const lastHandledHash = useRef<string>(location.hash || PM_DASHBOARD_HASH);
  const route = readPmRoute(hash);
  const urlProjectId = getPmRouteProjectId(route);
  const activeProjectId = urlProjectId ?? sessionProjectId;

  const projectsRes = useResource(`pm-projects/${userId}`, signal => loadPmProjects(signal));
  function refreshProjects() {
    setProjectsRefreshGen(v => v + 1);
    projectsRes.retry();
  }
  const sharedProjectsState = {...projectsRes, retry: refreshProjects};
  const projectsLoading = projectsRes.data === undefined && !projectsRes.error;
  const projectsList = projectsRes.data ?? [];
  const projectIdsKey = useMemo(
    () => projectsList.map(p => p.projectId).join(','),
    [projectsList],
  );
  const currentGenToken = `${userId}/${projectsRefreshGen}`;
  const routeNeedsOverviews = route.kind === 'dashboard' || route.kind === 'projects';
  const shouldLoadOverviews = Boolean(
    projectsRes.data &&
    projectsList.length > 0 &&
    (routeNeedsOverviews || pickerOpen || overviewsArmedGen === currentGenToken),
  );

  useEffect(() => {
    if ((routeNeedsOverviews || pickerOpen) && overviewsArmedGen !== currentGenToken) {
      setOverviewsArmedGen(currentGenToken);
    }
  }, [routeNeedsOverviews, pickerOpen, overviewsArmedGen, currentGenToken]);

  const overviewKey = shouldLoadOverviews
    ? `pm-overviews/${currentGenToken}/${projectIdsKey}`
    : `pm-overviews/idle/${currentGenToken}`;

  const overviewRes = useResource(overviewKey, signal =>
    shouldLoadOverviews
      ? loadPmProjectOverviews(projectsList, signal)
      : Promise.resolve({overviews: new Map<string, PmProjectOverview>(), failed: false}),
  );

  const pickerOverviews = useMemo(() => {
    const map = new Map<string, ProjectOverviewRow>();
    const raw = overviewRes.data?.overviews;
    if (raw) {
      for (const [id, ov] of raw.entries()) {
        map.set(id, toPickerOverviewRow(ov));
      }
    }
    return map;
  }, [overviewRes.data]);

  const pickerProjects = useMemo<Project[]>(
    () => (projectsRes.data ?? []).map(p => ({
      projectId: p.projectId,
      projectCode: p.projectCode ?? '',
      name: p.name ?? '',
      status: p.status ?? '',
    })),
    [projectsRes.data],
  );
  const knownProjectIds = useMemo(
    () => new Set(pickerProjects.map(p => p.projectId.toLowerCase())),
    [pickerProjects],
  );
  const projectsEmpty = !projectsLoading && !projectsRes.error && pickerProjects.length === 0;
  const projectsErrorText = projectsRes.error ? formatProjectsError(projectsRes.statusCode, projectsRes.error) : '';

  useEffect(() => {
    setSessionProjectId(null);
    setProjectsRefreshGen(0);
    setPickerOpen(false);
    setOverviewsArmedGen('');
  }, [userId]);

  useEffect(() => {
    if (urlProjectId && knownProjectIds.has(urlProjectId.toLowerCase())) {
      setSessionProjectId(urlProjectId);
    }
  }, [urlProjectId, knownProjectIds]);

  useEffect(() => {
    if (!isPmAliasRoute(route) || !sessionProjectId) return;
    const targetHash = pmProjectHashForAlias(sessionProjectId, route.kind, route.query);
    if (targetHash === lastHandledHash.current) return;
    replacePmHashPreservingEntry(userId, targetHash);
    lastHandledHash.current = targetHash;
    setHash(targetHash);
  }, [route, sessionProjectId, userId]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'RoadGuard · Quản lý dự án';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  useEffect(() => {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    currentEntryId.current = ensurePmEntryId();
    lastHandledHash.current = location.hash || PM_DASHBOARD_HASH;

    let scrollRaf = 0;
    const onScroll = () => {
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        if (!currentEntryId.current) return;
        const existing = loadPmSnapshot(userId, currentEntryId.current);
        savePmSnapshot(userId, currentEntryId.current, {
          scrollY: window.scrollY,
          routeHash: location.hash || PM_DASHBOARD_HASH,
          anchorKey: existing?.anchorKey,
          anchorTop: existing?.anchorTop,
          focusHref: existing?.focusHref,
        });
      });
    };

    const onClickCapture = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      const link = target?.closest<HTMLAnchorElement>('a[href^="#/pm/"]');
      if (!link || !mainRef.current?.contains(link)) return;
      const anchorEl = link.closest<HTMLElement>('[data-scroll-anchor]');
      const measureEl = anchorEl ?? link;
      const rect = measureEl.getBoundingClientRect();
      savePmSnapshot(userId, currentEntryId.current, {
        scrollY: window.scrollY,
        routeHash: location.hash || PM_DASHBOARD_HASH,
        anchorKey: anchorEl?.getAttribute('data-scroll-anchor') ?? undefined,
        anchorTop: rect.top,
        focusHref: link.getAttribute('href') ?? undefined,
      });
    };

    const syncHash = () => {
      const nextHash = location.hash || PM_DASHBOARD_HASH;
      const incomingId = getPmEntryIdFromHistory();
      if (incomingId && incomingId === currentEntryId.current && nextHash === lastHandledHash.current) {
        return;
      }

      const restored = loadPmSnapshot(userId, incomingId);
      if (incomingId && restored && restored.routeHash === nextHash) {
        currentEntryId.current = incomingId;
        pendingRestore.current = restored;
      } else {
        const nextId = incomingId ?? ensurePmEntryId();
        currentEntryId.current = nextId;
        pendingRestore.current = null;
        window.scrollTo({top: 0, left: window.scrollX, behavior: 'instant' as ScrollBehavior});
      }

      lastHandledHash.current = nextHash;
      setHash(nextHash);
      setNavSeq(v => v + 1);
    };

    window.addEventListener('scroll', onScroll, {passive: true});
    document.addEventListener('click', onClickCapture, true);
    window.addEventListener('popstate', syncHash);
    window.addEventListener('hashchange', syncHash);
    return () => {
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('click', onClickCapture, true);
      window.removeEventListener('popstate', syncHash);
      window.removeEventListener('hashchange', syncHash);
    };
  }, [userId]);

  const routeKey = 'projectId' in route ? `${route.kind}:${route.projectId}` : route.kind;

  useLayoutEffect(() => {
    const content = mainRef.current;
    if (!content) return;
    const snap = pendingRestore.current;
    if (snap) {
      pendingRestore.current = null;
      return restorePmScrollAndFocus(content, snap);
    }

    const heading = content.querySelector<HTMLElement>('h1');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({preventScroll: true});
    }
  }, [routeKey, navSeq]);

  function replaceCurrentQuery(baseHash: string, nextQuery: string) {
    const nextHash = baseHash + (nextQuery ? '?' + nextQuery : '');
    replacePmHashPreservingEntry(userId, nextHash);
    lastHandledHash.current = nextHash;
    setHash(nextHash);
  }

  function updateModuleQuery(baseHash: string, nextQuery: string, modeOrPush: boolean | PmQueryMode = false) {
    const shouldPush = modeOrPush === true || modeOrPush === 'push';
    if (!shouldPush) return replaceCurrentQuery(baseHash, nextQuery);
    const nextHash = baseHash + (nextQuery ? '?' + nextQuery : '');
    if (nextHash === lastHandledHash.current) return;
    const scrollY = window.scrollY;
    savePmSnapshot(userId, currentEntryId.current, {scrollY, routeHash: lastHandledHash.current});
    history.pushState(null, '', nextHash);
    currentEntryId.current = ensurePmEntryId();
    savePmSnapshot(userId, currentEntryId.current, {scrollY, routeHash: nextHash});
    lastHandledHash.current = nextHash;
    setHash(nextHash);
  }

  function handleSelectProject(nextProjectId: string) {
    if (!nextProjectId) return;
    setSessionProjectId(nextProjectId);
    const targetHash = pmProjectSwitchHash(route, nextProjectId);
    if (targetHash === lastHandledHash.current) return;
    if (isPmAliasRoute(route)) {
      replacePmHashPreservingEntry(userId, targetHash);
      lastHandledHash.current = targetHash;
      setHash(targetHash);
      setNavSeq(v => v + 1);
      return;
    }
    const scrollY = window.scrollY;
    savePmSnapshot(userId, currentEntryId.current, {scrollY, routeHash: lastHandledHash.current});
    history.pushState(null, '', targetHash);
    currentEntryId.current = ensurePmEntryId();
    pendingRestore.current = null;
    window.scrollTo({top: 0, left: window.scrollX, behavior: 'instant' as ScrollBehavior});
    lastHandledHash.current = targetHash;
    setHash(targetHash);
    setNavSeq(v => v + 1);
  }

  function focusProjectPicker() {
    const trigger = pickerHostRef.current?.querySelector<HTMLButtonElement>('.supPickerTrigger');
    trigger?.focus();
    trigger?.click();
  }

  function handleSignOut() {
    setSessionProjectId(null);
    setProjectsRefreshGen(0);
    setPickerOpen(false);
    setOverviewsArmedGen('');
    clearPmScrollStore(userId);
    signOut();
  }

  const [railCompact, setRailCompact] = useState<boolean>(() => {
    try {
      return localStorage.getItem('rg.pm.railCompact') === '1';
    } catch {
      return false;
    }
  });
  function toggleRailCompact(next: boolean) {
    setRailCompact(next);
    try {
      localStorage.setItem('rg.pm.railCompact', next ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }

  const navGroups = useMemo(() => {
    const pid = activeProjectId;
    const overviewItems: Array<{key: string; label: string; href: string; active: boolean; icon: typeof LayoutDashboard}> = [
      {key: 'dashboard', label: 'Tổng quan dự án', href: PM_DASHBOARD_HASH, active: route.kind === 'dashboard', icon: LayoutDashboard},
      {key: 'projects', label: 'Danh sách dự án', href: PM_PROJECTS_HASH, active: route.kind === 'projects', icon: FolderKanban},
    ];
    if (pid) {
      overviewItems.push({
        key: 'project-detail',
        label: 'Hồ sơ dự án',
        href: pmProjectDetailHash(pid),
        active: route.kind === 'project-detail',
        icon: FileText,
      });
    }
    const groups: Array<{id: string; title: string; icon: typeof LayoutDashboard; items: typeof overviewItems}> = [
      {id: 'overview', title: 'Tổng quan & Hồ sơ', icon: LayoutDashboard, items: overviewItems},
    ];
    if (pid) {
      groups.push(
        {
          id: 'alignment-survey',
          title: 'Tuyến & Khảo sát',
          icon: Route,
          items: [
            {key: 'alignment', label: 'Hình học tuyến', href: pmProjectAlignmentHash(pid), active: route.kind === 'project-alignment', icon: Route},
            {
              key: 'surveys',
              label: 'Khảo sát drone',
              href: pmProjectSurveysHash(pid),
              active: route.kind === 'project-surveys' || route.kind === 'project-survey-task' || route.kind === 'project-survey-plan',
              icon: Plane,
            },
            {
              key: 'field',
              label: 'Hiện trường & Đo đạc',
              href: pmProjectFieldHash(pid),
              active: route.kind === 'project-field' || route.kind === 'project-field-task' || route.kind === 'project-field-observation',
              icon: MapPin,
            },
          ],
        },
        {
          id: 'defects-repairs',
          title: 'Xử lý & Sửa chữa',
          icon: Wrench,
          items: [
            {key: 'cases', label: 'Tiếp nhận phản ánh', href: pmProjectCasesHash(pid), active: route.kind === 'project-cases', icon: MessageSquareWarning},
            {key: 'defects', label: 'Khiếm khuyết & Ứng viên', href: pmProjectDefectsHash(pid), active: route.kind === 'project-defects', icon: AlertTriangle},
            {
              key: 'repairs',
              label: 'Gói sửa chữa',
              href: pmProjectRepairsHash(pid),
              active: route.kind === 'project-repairs' || route.kind === 'project-repair-item' || route.kind === 'project-repair-task',
              icon: Wrench,
            },
          ],
        },
        {
          id: 'ai-ops',
          title: 'AI, Điều phối & Dữ liệu',
          icon: Cpu,
          items: [
            {key: 'research', label: 'Phân tích & Duyệt AI', href: pmProjectResearchHash(pid), active: route.kind === 'project-research', icon: Cpu},
            {key: 'coordination', label: 'Điều phối & Nhân sự', href: pmProjectCoordinationHash(pid), active: route.kind === 'project-coordination', icon: Users},
            {key: 'reports', label: 'Báo cáo & Xuất hồ sơ', href: pmProjectReportsHash(pid), active: route.kind === 'project-reports', icon: ChartNoAxesColumn},
            {key: 'retention', label: 'Lưu giữ & Phong tỏa', href: pmProjectRetentionHash(pid), active: route.kind === 'project-retention', icon: Archive},
            {key: 'offline', label: 'Điều phối ngoại tuyến', href: pmProjectOfflineHash(pid), active: route.kind === 'project-offline', icon: WifiOff},
          ],
        },
      );
    }
    return groups;
  }, [activeProjectId, route.kind]);

  const activeGroupIndex = Math.max(0, navGroups.findIndex(g => g.items.some(i => i.active)));
  const [expandedGroup, setExpandedGroup] = useState<number | null>(activeGroupIndex);
  const [flyoutGroup, setFlyoutGroup] = useState<number | null>(null);
  const [prevActiveGroup, setPrevActiveGroup] = useState(activeGroupIndex);
  const navRef = useRef<HTMLElement | null>(null);

  if (prevActiveGroup !== activeGroupIndex) {
    setPrevActiveGroup(activeGroupIndex);
    setExpandedGroup(activeGroupIndex);
  }

  useEffect(() => {
    if (!railCompact || flyoutGroup === null) return;
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && !navRef.current?.contains(e.target)) setFlyoutGroup(null);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFlyoutGroup(null); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [railCompact, flyoutGroup]);

  return (
    <ToastStackProvider>
      <div className={cn('supWorkspace pmWorkspace', railCompact && 'railCompact')} data-role="PM" data-route-kind={route.kind}>
        <a
          href="#sup-main"
          className="supSkip"
          onClick={event => {
            event.preventDefault();
            mainRef.current?.focus();
          }}
        >
          Đến nội dung chính
        </a>

        <aside id="pm-rail" className="supRail" aria-label="Điều hướng Quản lý dự án">
          <div className="flex flex-col gap-3">
            <a
              href={PM_DASHBOARD_HASH}
              className="supWordmark"
              aria-label="RoadGuard – Tổng quan Quản lý dự án"
              title="RoadGuard – Tổng quan Quản lý dự án"
            >
              <span>
                <Route size={19} aria-hidden="true"/>
              </span>
              <strong>RoadGuard</strong>
            </a>

            <div className="px-0.5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="fab"
                    size={railCompact ? 'icon' : 'fab'}
                    className={cn(
                      'w-full justify-start gap-2.5 border-border/90 bg-card text-foreground shadow-sm hover:border-primary/40 hover:bg-accent/60',
                      railCompact && 'mx-auto h-11 w-11 justify-center rounded-2xl p-0',
                    )}
                    aria-label="Thao tác nhanh"
                  >
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-xs">
                      <Plus className="h-4 w-4" aria-hidden="true"/>
                    </span>
                    {!railCompact && <span className="flex-1 text-left text-[0.9375rem] leading-[1.35] font-semibold">Thao tác nhanh</span>}
                    {!railCompact && <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true"/>}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" side={railCompact ? 'right' : 'bottom'} className="w-64">
                  <DropdownMenuLabel>{activeProjectId ? 'Thao tác trong dự án' : 'Chọn dự án trước'}</DropdownMenuLabel>
                  {activeProjectId ? (
                    <>
                      <DropdownMenuItem onSelect={() => { location.hash = `${pmProjectAlignmentHash(activeProjectId)}?author=1`; }}>
                        <Route className="h-4 w-4 text-primary"/>
                        <span>Soạn bản nháp tim tuyến</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => { location.hash = pmProjectSurveysHash(activeProjectId); }}>
                        <Plane className="h-4 w-4 text-primary"/>
                        <span>Giao nhiệm vụ khảo sát</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => { location.hash = pmProjectResearchHash(activeProjectId); }}>
                        <Cpu className="h-4 w-4 text-primary"/>
                        <span>Duyệt phát hiện AI</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => { location.hash = pmProjectFieldHash(activeProjectId); }}>
                        <MapPin className="h-4 w-4 text-primary"/>
                        <span>Giao đo đạc hiện trường</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => { location.hash = pmProjectRepairsHash(activeProjectId); }}>
                        <Wrench className="h-4 w-4 text-primary"/>
                        <span>Tạo gói sửa chữa trình SUP</span>
                      </DropdownMenuItem>
                    </>
                  ) : (
                    <DropdownMenuItem onSelect={focusProjectPicker}>
                      <FolderKanban className="h-4 w-4 text-primary"/>
                      <span>Chọn dự án để thao tác</span>
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          <nav ref={navRef} className="supNavGroups" aria-label="Danh mục Quản lý dự án">
            {navGroups.map((group, index) => {
              const Icon = group.icon;
              const groupId = `pm-rail-${group.id}`;
              const open = railCompact ? flyoutGroup === index : expandedGroup === index;
              const isActive = activeGroupIndex === index;
              const groupButton = (
                <button
                  type="button"
                  className="supNavGroupButton"
                  aria-expanded={open}
                  aria-controls={groupId}
                  aria-label={group.title}
                  title={railCompact ? undefined : group.title}
                  data-active={isActive}
                  onClick={() => {
                    if (railCompact) setFlyoutGroup(v => (v === index ? null : index));
                    else setExpandedGroup(!open ? index : null);
                  }}
                >
                  <Icon size={18} aria-hidden="true"/>
                  {!railCompact && <span>{group.title}</span>}
                  {!railCompact && (open
                    ? <ChevronDown className="supChevron" size={15} aria-hidden="true"/>
                    : <ChevronRight className="supChevron" size={15} aria-hidden="true"/>)}
                </button>
              );
              return (
                <div className={cn('supNavGroup', railCompact && open && 'hasFlyout')} key={group.id}>
                  {railCompact && !open ? <Tooltip content={group.title} side="right">{groupButton}</Tooltip> : groupButton}
                  <div className={cn('supNavLinks', railCompact && 'isFlyout')} id={groupId} hidden={!open}>
                    {railCompact && <div className="supFlyoutTitle">{group.title}</div>}
                    {group.items.map(item => {
                      const ItemIcon = item.icon;
                      return (
                        <a
                          key={item.key}
                          href={item.href}
                          title={item.label}
                          aria-label={item.label}
                          aria-current={item.active ? 'page' : undefined}
                          onClick={() => setFlyoutGroup(null)}
                        >
                          <ItemIcon size={16} aria-hidden="true"/>
                          <span>{item.label}</span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {!activeProjectId && !railCompact && (
              <p className="pmNavScopeHint">
                Chọn dự án ở thanh trên để mở Hình học tuyến, Khảo sát, Hiện trường, Khiếm khuyết, Sửa chữa và AI.
              </p>
            )}
          </nav>

          <button
            type="button"
            className="supCollapse"
            onClick={() => toggleRailCompact(!railCompact)}
            aria-label={railCompact ? 'Mở thanh điều hướng' : 'Thu gọn thanh điều hướng'}
            title={railCompact ? 'Mở thanh điều hướng' : 'Thu gọn thanh điều hướng'}
          >
            {railCompact ? <PanelLeftOpen size={19} aria-hidden="true"/> : <PanelLeftClose size={19} aria-hidden="true"/>}
            <span>Thu gọn</span>
          </button>
        </aside>

        <div className="supWorkspaceBody">
          <header className="supAccountBar">
            <div className="supHeaderStart">
              <div className="pmTopPickerHost" ref={pickerHostRef}>
                <ProjectPicker
                  projects={pickerProjects}
                  value={activeProjectId ?? ''}
                  onChange={handleSelectProject}
                  externalOverviews={pickerOverviews}
                  onOpenChange={setPickerOpen}
                />
              </div>
              <StatusPill tone="ok">Quản lý dự án</StatusPill>
              {projectsErrorText && (
                <button type="button" className="secondary pmTopRetryBtn" onClick={refreshProjects}>
                  Thử lại tải dự án
                </button>
              )}
            </div>
            <div className="supAccount">
              <NotificationBell project={activeProjectId ?? ''} active={route.kind === 'notification' || route.kind === 'notifications'} noticeHref={pmNotificationHash} viewAllHref={PM_NOTIFICATIONS_HASH}/>
              <Tooltip content={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}>
                <span>
                  <ThemeSwitch
                    theme={theme}
                    variant="rise"
                    iconOnly
                    label="Đổi giao diện Sáng / Tối"
                    onThemeChange={changeTheme}
                  />
                </span>
              </Tooltip>
              <span className="supAccountDivider" aria-hidden="true"/>
              <a
                href={PM_PROFILE_HASH}
                className="supAccountName pmAccountLabel"
                aria-current={route.kind === 'profile' ? 'page' : undefined}
                title="Hồ sơ cá nhân & đổi mật khẩu"
              >
                <UserCircle size={17} aria-hidden="true"/>
                <span>{displayName}</span>
              </a>
              <Tooltip content="Đăng xuất">
                <button
                  type="button"
                  className="supIconButton supSignOut"
                  aria-label="Đăng xuất"
                  onClick={handleSignOut}
                >
                  <LogOut size={18} aria-hidden="true"/>
                </button>
              </Tooltip>
            </div>
          </header>

          {error && (
            <p className="supShellError" role="alert">
              {error}
            </p>
          )}

          <main id="sup-main" tabIndex={-1} ref={mainRef} className="page liveWork">
            {route.kind === 'profile' ? (
              <div className="stack" key="pm-profile">
                <a className="supBack" href={PM_DASHBOARD_HASH}>
                  <ArrowLeft size={16} aria-hidden="true"/> Tổng quan Quản lý dự án
                </a>
                <Profile userId={userId} displayName={displayName} role="PM"/>
              </div>
            ) : route.kind === 'notifications' ? (
              <PmNotificationsInbox
                queryString={route.query}
                onQueryChange={(q, mode) => updateModuleQuery(PM_NOTIFICATIONS_HASH, q, mode ?? 'replace')}
              />
            ) : route.kind === 'notification' ? (
              <PmNotificationSource key={route.id} id={route.id} backHref={PM_DASHBOARD_HASH}
                onNavigate={nextHash => replaceCurrentQuery(nextHash, '')}/>
            ) : route.kind === 'dashboard' ? (
              <PmDashboard
                mode="dashboard"
                queryString={route.query}
                onQueryChange={q => replaceCurrentQuery(PM_DASHBOARD_HASH, q)}
                projectsState={sharedProjectsState}
                overviewState={overviewRes}
              />
            ) : route.kind === 'projects' ? (
              <PmDashboard
                mode="projects"
                queryString={route.query}
                onQueryChange={q => replaceCurrentQuery(PM_PROJECTS_HASH, q)}
                projectsState={sharedProjectsState}
                overviewState={overviewRes}
              />
            ) : route.kind === 'project-detail' ? (
              <PmProjectDetail key={route.projectId} projectId={route.projectId}/>
            ) : isPmAliasRoute(route) ? (
              <section className="stack pmAliasPickerPrompt" data-route-ready="true">
                <PageHeader
                  title={ALIAS_LABELS[route.kind]}
                  subtitle="Chọn dự án cụ thể để mở đúng không gian làm việc."
                />
                {projectsLoading ? (
                  <EmptyState title="Đang tải danh sách dự án…">
                    <p>Vui lòng chờ trong giây lát để chọn dự án trong phạm vi phân công.</p>
                  </EmptyState>
                ) : projectsErrorText ? (
                  <EmptyState title={projectsErrorText}>
                    <button type="button" className="primary" onClick={refreshProjects}>
                      Thử lại
                    </button>
                    <a className="secondary" href={PM_PROJECTS_HASH}>
                      Mở danh sách dự án
                    </a>
                  </EmptyState>
                ) : projectsEmpty ? (
                  <EmptyState title="Chưa có dự án nào trong phạm vi phân công.">
                    <a className="secondary" href={PM_DASHBOARD_HASH}>
                      Về Tổng quan Quản lý dự án
                    </a>
                  </EmptyState>
                ) : (
                  <EmptyState title={`Chưa chọn dự án cho mục ${ALIAS_LABELS[route.kind]}.`}>
                    <p>Dùng bộ chọn dự án ở thanh bên trái hoặc mở danh sách dự án để chọn dự án bạn muốn làm việc.</p>
                    <button type="button" className="primary" onClick={focusProjectPicker}>
                      Chọn dự án
                    </button>
                    <a className="secondary" href={PM_PROJECTS_HASH}>
                      Mở danh sách dự án
                    </a>
                  </EmptyState>
                )}
              </section>
            ) : route.kind === 'project-alignment' ? (
              <div className="stack" key={routeKey}>
                <PmAlignment projectId={route.projectId} queryString={route.query}
                  onQueryChange={(q, push) => updateModuleQuery(pmProjectAlignmentHash(route.projectId), q, push)}/>
              </div>
            ) : route.kind === 'project-reports' ? (
              <div className="stack" key={routeKey}>
                <PmReports projectId={route.projectId} queryString={route.query}
                  onQueryChange={(q, mode?: PmQueryMode) => updateModuleQuery(pmProjectReportsHash(route.projectId), q, mode ?? 'push')}/>
              </div>
            ) : route.kind === 'project-offline' ? (
              <div className="stack" key={routeKey}>
                <PmOfflinePage projectId={route.projectId} queryString={route.query}
                  onQueryChange={(q, mode) => updateModuleQuery(pmProjectOfflineHash(route.projectId), q, mode ?? 'push')}/>
              </div>
            ) : route.kind === 'project-surveys' ? (
              <div className="stack" key={routeKey}>
                <PmProjectSurveys projectId={route.projectId} queryString={route.query}
                  onQueryChange={(q, mode) => updateModuleQuery(pmProjectSurveysHash(route.projectId), q, mode ?? 'replace')}/>
              </div>
            ) : route.kind === 'project-field' ? (
              <div className="stack" key={routeKey}>
                <PmProjectFieldHome projectId={route.projectId} query={route.query}
                  onChange={(q, mode) => updateModuleQuery(pmProjectFieldHash(route.projectId), q, mode ?? 'replace')}/>
              </div>
            ) : route.kind === 'project-cases' ? (
              <div className="stack" key={routeKey}>
                <CasesPanel
                  projectId={route.projectId}
                  queryString={route.query}
                  navigate={(href, replace) => {
                    const [base, nextQ = ''] = href.split('?');
                    updateModuleQuery(base, nextQ, replace ? 'replace' : 'push');
                  }}
                />
              </div>
            ) : route.kind === 'project-defects' ? (
              <div className="stack" key={routeKey}>
                <PmDefectsPage projectId={route.projectId}/>
              </div>
            ) : route.kind === 'project-coordination' ? (
              <div className="stack" key={routeKey}>
                <PmCoordinationPage projectId={route.projectId}/>
              </div>
            ) : route.kind === 'project-research' ? (
              <div className="stack" key={routeKey}>
                <PmAiResearchPage projectId={route.projectId}/>
              </div>
            ) : route.kind === 'project-retention' ? (
              <div className="stack" key={routeKey}>
                <PmRetentionPage projectId={route.projectId}/>
              </div>
            ) : route.kind === 'project-repairs' ? (
              <div className="stack" key={userId + ':' + routeKey}>
                <PmRepairList project={route.projectId} userId={userId}
                  query={route.query}
                  onQueryChange={(q, mode) => updateModuleQuery(pmProjectRepairsHash(route.projectId), q, mode ?? 'replace')}
                  href={(pack, item) => pmProjectRepairItemHash(route.projectId, pack, item)}/>
              </div>
            ) : route.kind === 'project-repair-item' ? (
              <PmRepairItem key={routeKey + ':' + route.itemId} project={route.projectId} pack={route.packageId} item={route.itemId}
                backHref={pmProjectRepairsHash(route.projectId)}
                taskHref={task => pmProjectRepairTaskHash(route.projectId, route.packageId, route.itemId, task)}/>
            ) : route.kind === 'project-repair-task' ? (
              <PmRepairTask key={[routeKey, route.packageId, route.itemId, route.taskId, route.claimId].join(':')}
                scope={route} query={route.query} claimId={route.claimId}
                itemHref={pmProjectRepairItemHash(route.projectId, route.packageId, route.itemId)}
                listHref={pmProjectRepairTaskHash(route.projectId, route.packageId, route.itemId, route.taskId) + '?' + (route.query || 'tab=late-claims')}
                changeQuery={query => updateModuleQuery(pmProjectRepairTaskHash(route.projectId, route.packageId, route.itemId, route.taskId), query, 'push')}
                claimHref={id => pmProjectRepairTaskHash(route.projectId, route.packageId, route.itemId, route.taskId, id) + '?' + (route.query || 'tab=late-claims')}/>
            ) : route.kind === 'project-field-observation' ? (
              <FieldObservationDetail key={`${routeKey}:${route.observationId}`} project={route.projectId} id={route.observationId}
                backHref={pmProjectFieldHash(route.projectId, readReturnQuery(route.query) || 'tab=observations')}/>
            ) : route.kind === 'project-field-task' ? (
              <div className="stack" key={`${routeKey}:${route.taskId}`}>
                <PmProjectFieldTaskHost
                  projectId={route.projectId}
                  taskId={route.taskId}
                  queryString={route.query}
                />
              </div>
            ) : route.kind === 'project-survey-task' ? (
              <div className="stack" key={`${routeKey}:${route.taskId}`}>
                <PmProjectSurveyTaskHost
                  projectId={route.projectId}
                  taskId={route.taskId}
                  queryString={route.query}
                />
              </div>
            ) : route.kind === 'project-survey-plan' ? (
              <div className="stack" key={`${routeKey}:${route.planId}:${route.occurrenceId ?? ''}`}>
                <PmProjectSurveyPlanHost
                  projectId={route.projectId}
                  planId={route.planId}
                  occurrenceId={route.occurrenceId}
                  queryString={route.query}
                />
              </div>
            ) : (
              <section className="stack pmDeepLinkNotice" data-route-ready="true">
                <PageHeader title="Đường dẫn không hợp lệ"/>
                <EmptyState title="Đường dẫn không hợp lệ hoặc chưa khả dụng trong không gian Quản lý dự án.">
                  <a className="secondary" href={PM_DASHBOARD_HASH}>
                    Về Tổng quan Quản lý dự án
                  </a>
                </EmptyState>
              </section>
            )}
          </main>
        </div>
      </div>
      <ToastStack/>
    </ToastStackProvider>
  );
}
