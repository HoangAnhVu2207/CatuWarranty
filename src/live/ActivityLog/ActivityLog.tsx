import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  Activity, ArrowUpRight, CalendarRange, RefreshCw,
} from 'lucide-react';
import SegmentedControl from '@/components/arc/segmented-control/segmented-control';
import {Alert} from '@/components/arc/alert/alert';
import {Button} from '@/components/arc/button/button';
import {ApiError, request} from '../core/http';
import {useResource} from '../core/resource';
import {ensureScrollHistoryInit, readEntryContext, writeEntryContext} from '../core/scrollHistory';
import {cancelActiveJump, scrollToPosition, scrollToTarget} from '../core/scrollToTarget';
import {EmptyState, LoadingState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {SearchInput} from '../shared/SearchInput/SearchInput';
import {formatDateTime, metricLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import {guid, type Availability, type Page, type ReportEvent, type SourceRef} from '../Operations/reporting.api';
import {actionLabels, translateAction} from './activityLabels';
import {
  buildFrozenRangeWindow,
  buildPeriodKey,
  buildTimelinePath,
  formatActivitySummary,
  formatActorDisplay,
  metricDefaultType,
  normalizeSearchText,
  normalizeSourceType,
  parseActivityUrl,
  presetLabels,
  serializeActivityUrl,
  sourceTypeLabel,
  type RangePreset,
  type RangeWindow,
} from './activityModel';
import './ActivityLog.scss';

type TimelineResponse = Page<ReportEvent> & {availability?: Availability};
type ActivityPagingContext = {
  project: string;
  periodKey: string;
  cursors: string[];
  window: RangeWindow;
};
type PagingSnapshot = ActivityPagingContext & {entryId: string};
type PageTransition = {
  scopeKey: string;
  direction: 'next' | 'prev';
  targetCursors: string[];
  targetPage: number;
  status: 'loading' | 'error';
  fromError?: boolean;
  errorStatus?: number;
};
const ACTIVITY_PAGING_CTX_KEY = 'activityPaging';

function actionTone(action: string): 'ok' | 'wait' | 'issue' | 'neutral' {
  const lower = action.toLowerCase();
  if (lower.includes('fail') || lower.includes('reject')) return 'issue';
  if (lower.includes('ingested') || lower.includes('succeed') || lower.includes('confirm') || lower.includes('approved')) return 'ok';
  if (lower.includes('running') || lower.includes('pending') || lower.includes('submitted')) return 'wait';
  return 'neutral';
}

function sourceAction(project: string, source?: SourceRef): {href: string; label: string} | undefined {
  if (!source || !guid.test(source.id)) return undefined;
  const canonical = normalizeSourceType(source.type);
  if (canonical === 'case') return {href: workspaceHref(project, 'cases/' + source.id), label: 'Mở hồ sơ phản ánh'};
  if (canonical === 'survey') return {href: workspaceHref(project, 'surveys/' + source.id), label: 'Mở nhiệm vụ khảo sát'};
  if (canonical === 'FieldInspectionTask') return {href: workspaceHref(project, 'field/' + source.id), label: 'Mở nhiệm vụ hiện trường'};
  if (canonical === 'SurveyDataVersion') return {href: workspaceHref(project, 'dataset/' + source.id), label: 'Mở lượt nộp khảo sát'};
  if (canonical === 'RepairItem' || canonical === 'RepairDecision') return {href: workspaceHref(project, 'repairs'), label: 'Mở danh sách sửa chữa'};
  if (canonical === 'RoadSegment' || canonical === 'RoadGeometryDraft') return {href: workspaceHref(project, 'geometry'), label: 'Mở màn Tuyến'};
  if (canonical === 'Project') return {href: workspaceHref(project, 'lifecycle'), label: 'Mở vòng đời dự án'};
  return undefined;
}

export default function ActivityLog({
  project,
  queryString = '',
  onQueryChange,
}: {
  project: string;
  queryString?: string;
  onQueryChange?: (query: string) => void;
}) {
  const [navSeq, setNavSeq] = useState(0);
  useEffect(() => {
    const bump = () => setNavSeq(v => v + 1);
    window.addEventListener('popstate', bump);
    window.addEventListener('hashchange', bump);
    return () => {
      window.removeEventListener('popstate', bump);
      window.removeEventListener('hashchange', bump);
    };
  }, []);

  const currentEntryId = useMemo(() => ensureScrollHistoryInit(), [queryString, navSeq]);
  const parsed = useMemo(() => parseActivityUrl(queryString), [queryString]);
  const rawRangeParam = useMemo(() => new URLSearchParams(queryString).get('range'), [queryString]);
  const preset = parsed.preset;
  const explicitRangeAll = parsed.explicitRangeAll;
  const activePeriod = parsed.period;
  const metricContext = parsed.metric;
  const explicitType = parsed.explicitType;
  const typeFilter = parsed.effectiveType;
  const [query, setQuery] = useState(parsed.q);
  const composingRef = useRef(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (!composingRef.current) setQuery(parsed.q);
  }, [parsed.q, currentEntryId]);

  const periodKey = useMemo(() => buildPeriodKey(preset, activePeriod), [preset, activePeriod]);

  function resolveSnapshotForScope(entryId: string): PagingSnapshot {
    const saved = readEntryContext<ActivityPagingContext>(ACTIVITY_PAGING_CTX_KEY);
    if (saved && saved.project === project && saved.periodKey === periodKey) {
      return {
        entryId,
        project,
        periodKey,
        cursors: Array.isArray(saved.cursors) ? saved.cursors : [],
        window: saved.window ?? buildFrozenRangeWindow(preset, activePeriod),
      };
    }
    return {
      entryId,
      project,
      periodKey,
      cursors: [],
      window: buildFrozenRangeWindow(preset, activePeriod),
    };
  }

  const [paging, setPaging] = useState<PagingSnapshot>(() => resolveSnapshotForScope(currentEntryId));

  // Derive active snapshot synchronously so changing entryId, project, or period NEVER sends
  // a stale cursor/window and NEVER overwrites another history entry's cached page.
  const sameScope = paging.entryId === currentEntryId && paging.project === project && paging.periodKey === periodKey;
  const activeSnapshot = useMemo(
    () => (sameScope ? paging : resolveSnapshotForScope(currentEntryId)),
    [sameScope, paging, currentEntryId, project, periodKey, preset, activePeriod],
  );
  const activeCursors = activeSnapshot.cursors;
  const activeWindow = activeSnapshot.window;

  useEffect(() => {
    if (!sameScope) {
      setPaging(activeSnapshot);
    }
  }, [sameScope, activeSnapshot]);

  function commitPaging(next: ActivityPagingContext) {
    const snap: PagingSnapshot = {...next, entryId: currentEntryId};
    setPaging(snap);
    writeEntryContext<ActivityPagingContext>(ACTIVITY_PAGING_CTX_KEY, next);
  }

  const scopeKey = `${currentEntryId}|${project}|${periodKey}`;
  const cursor = activeCursors.at(-1);
  const path = useMemo(
    () => buildTimelinePath(project, activeWindow, cursor),
    [project, activeWindow, cursor],
  );

  const prefetchedRef = useRef<{path: string; data: TimelineResponse} | null>(null);
  const [prefetched, setPrefetched] = useState<{path: string; data: TimelineResponse} | null>(null);
  const [pageTransition, setPageTransition] = useState<PageTransition | null>(null);
  const [forbiddenOverride, setForbiddenOverride] = useState(false);
  const [cursorMismatchOverride, setCursorMismatchOverride] = useState(false);
  const transitionAbortRef = useRef<AbortController | null>(null);
  const userScrolledDuringTransitionRef = useRef(false);

  const state = useResource(`${path}&r=${refresh}`, signal => {
    if (prefetchedRef.current?.path === path) {
      return Promise.resolve(prefetchedRef.current.data);
    }
    return request<TimelineResponse>(path, {signal});
  });

  const prefetchedHit = prefetched?.path === path ? prefetched.data : undefined;
  const effectiveData = forbiddenOverride ? undefined : (prefetchedHit ?? state.data);
  const items = effectiveData?.items ?? [];
  const isLoading = effectiveData === undefined && !state.error && !forbiddenOverride && !cursorMismatchOverride;
  const isForbidden = forbiddenOverride || state.statusCode === 403;
  const isUnauthorized = !forbiddenOverride && state.statusCode === 401;
  const isNotFound = !forbiddenOverride && state.statusCode === 404;
  const cursorMismatch400 = cursorMismatchOverride || (state.statusCode === 400 && activeCursors.length > 0);
  const isRetryableError = Boolean(state.error && !isForbidden && !isUnauthorized && !isNotFound && !cursorMismatch400);
  const activeTransition = pageTransition && pageTransition.scopeKey === scopeKey ? pageTransition : null;
  const isPagingLoading = activeTransition?.status === 'loading';
  const isPagingError = activeTransition?.status === 'error';
  const routeReady = effectiveData !== undefined || Boolean(state.error) || forbiddenOverride || cursorMismatchOverride;

  const pageRef = useRef<HTMLElement>(null);
  const recordsTopRef = useRef<HTMLDivElement>(null);
  const retryBtnRef = useRef<HTMLButtonElement>(null);
  const pageErrorRetryRef = useRef<HTMLButtonElement>(null);
  const prevBtnRef = useRef<HTMLButtonElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const forbiddenAlertRef = useRef<HTMLDivElement>(null);
  const retryWasFocusedRef = useRef(false);
  const pagerTriggerElRef = useRef<HTMLElement | null>(null);
  const pendingBoundaryFocusRef = useRef<{trigger: HTMLElement; target: 'prev' | 'next' | 'recordsTop'} | null>(null);
  const [retrying, setRetrying] = useState(false);

  const showRetryableAlert = isRetryableError || (retrying && isLoading);

  function abortPageTransition() {
    transitionAbortRef.current?.abort();
    transitionAbortRef.current = null;
    cancelActiveJump();
  }

  function clearTransitionState() {
    abortPageTransition();
    prefetchedRef.current = null;
    setPrefetched(null);
    setPageTransition(null);
    setForbiddenOverride(false);
    setCursorMismatchOverride(false);
  }

  // Clear in-flight pagination & stale prefetched data whenever scope changes (project, period, history entry)
  useEffect(() => {
    clearTransitionState();
    return () => {
      abortPageTransition();
    };
  }, [scopeKey]);

  // Track user manual scroll while a page transition request is in flight so user intent always wins
  useEffect(() => {
    if (!isPagingLoading) return;
    userScrolledDuringTransitionRef.current = false;
    const markUserScroll = () => {
      userScrolledDuringTransitionRef.current = true;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
        const node = event.target as HTMLElement | null;
        if (!node || !node.matches('input, textarea, select, [contenteditable="true"]')) {
          userScrolledDuringTransitionRef.current = true;
        }
      }
    };
    window.addEventListener('wheel', markUserScroll, {passive: true});
    window.addEventListener('touchmove', markUserScroll, {passive: true});
    window.addEventListener('keydown', onKeyDown, {capture: true, passive: true});
    return () => {
      window.removeEventListener('wheel', markUserScroll);
      window.removeEventListener('touchmove', markUserScroll);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [isPagingLoading]);

  useLayoutEffect(() => {
    const pending = pendingBoundaryFocusRef.current;
    if (!pending) return;
    pendingBoundaryFocusRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && active !== pending.trigger) return;
    const candidate = pending.target === 'prev' && prevBtnRef.current && !prevBtnRef.current.disabled
      ? prevBtnRef.current
      : pending.target === 'next' && nextBtnRef.current && !nextBtnRef.current.disabled
        ? nextBtnRef.current
        : (recordsTopRef.current ?? pageRef.current?.querySelector<HTMLHeadingElement>('h1'));
    if (candidate) {
      if (candidate === recordsTopRef.current || candidate.tagName === 'H1') candidate.tabIndex = -1;
      candidate.focus({preventScroll: true});
    }
  }, [activeCursors, effectiveData]);

  useLayoutEffect(() => {
    if (!forbiddenOverride) return;
    if (!pagerTriggerElRef.current) return;
    const trigger = pagerTriggerElRef.current;
    pagerTriggerElRef.current = null;
    const active = document.activeElement;
    if (!active || active === document.body || active === trigger) {
      forbiddenAlertRef.current?.focus({preventScroll: true});
    }
  }, [forbiddenOverride]);

  useLayoutEffect(() => {
    if (!retrying || isLoading) return;
    setRetrying(false);
    if (isRetryableError) {
      retryWasFocusedRef.current = document.activeElement === retryBtnRef.current;
      return;
    }
    if (!retryWasFocusedRef.current) return;
    retryWasFocusedRef.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || active === retryBtnRef.current) {
      if (isForbidden && forbiddenAlertRef.current) {
        forbiddenAlertRef.current.focus({preventScroll: true});
      } else {
        const heading = pageRef.current?.querySelector<HTMLHeadingElement>('h1');
        if (heading) {
          heading.tabIndex = -1;
          heading.focus({preventScroll: true});
        }
      }
    }
  }, [retrying, isLoading, isRetryableError, isForbidden]);

  function handleRetry() {
    if (retrying || isLoading) return;
    retryWasFocusedRef.current = document.activeElement === retryBtnRef.current;
    setRetrying(true);
    state.retry();
  }

  function requestPageChange(direction: 'next' | 'prev', targetCursors: string[], triggerEl?: HTMLElement | null, fromError = false) {
    if (isPagingLoading || isLoading) return;
    const targetPage = targetCursors.length + 1;
    const targetCursor = targetCursors.at(-1);
    const nextPath = buildTimelinePath(project, activeWindow, targetCursor);
    const active = document.activeElement;
    const matchedTrigger = triggerEl && active === triggerEl
      ? triggerEl
      : (active === prevBtnRef.current || active === nextBtnRef.current || active === pageErrorRetryRef.current)
        ? (active as HTMLElement)
        : null;
    pagerTriggerElRef.current = matchedTrigger;
    abortPageTransition();
    const controller = new AbortController();
    transitionAbortRef.current = controller;
    setCursorMismatchOverride(false);
    setPageTransition({
      scopeKey,
      direction,
      targetCursors,
      targetPage,
      status: 'loading',
      fromError,
    });

    request<TimelineResponse>(nextPath, {signal: controller.signal}).then(nextData => {
      if (controller.signal.aborted) return;
      transitionAbortRef.current = null;

      const applyCommittedPage = (moveFocus: boolean) => {
        if (controller.signal.aborted) return;
        const trigger = pagerTriggerElRef.current;
        pagerTriggerElRef.current = null;
        const nowActive = document.activeElement;
        const stillOnTrigger = Boolean(trigger && (!nowActive || nowActive === document.body || nowActive === trigger));

        if (!moveFocus && stillOnTrigger && trigger) {
          const triggerWillDisableOrUnmount =
            (trigger === nextBtnRef.current && !nextData.nextCursor)
            || (trigger === prevBtnRef.current && targetCursors.length === 0)
            || trigger === pageErrorRetryRef.current;
          if (triggerWillDisableOrUnmount) {
            const target: 'prev' | 'next' | 'recordsTop' =
              trigger === nextBtnRef.current && targetCursors.length > 0
                ? 'prev'
                : trigger === prevBtnRef.current && Boolean(nextData.nextCursor)
                  ? 'next'
                  : targetCursors.length > 0
                    ? 'prev'
                    : nextData.nextCursor
                      ? 'next'
                      : 'recordsTop';
            pendingBoundaryFocusRef.current = {trigger, target};
          }
        }

        const entry = {path: nextPath, data: nextData};
        prefetchedRef.current = entry;
        setPrefetched(entry);
        setPageTransition(null);
        commitPaging({project, periodKey, cursors: targetCursors, window: activeWindow});
        if (moveFocus && stillOnTrigger) {
          const focusEl = recordsTopRef.current ?? pageRef.current?.querySelector<HTMLHeadingElement>('h1');
          if (focusEl) {
            focusEl.tabIndex = -1;
            focusEl.focus({preventScroll: true});
          }
        }
      };

      const topEl = recordsTopRef.current;
      if (userScrolledDuringTransitionRef.current || !topEl) {
        applyCommittedPage(false);
        return;
      }

      const rect = topEl.getBoundingClientRect();
      if (rect.top >= 64 && rect.bottom <= window.innerHeight && window.scrollY <= 1) {
        applyCommittedPage(true);
        return;
      }

      // If the incoming page is shorter than the current page, glide all the way to scrollY=0 before swapping
      // so a shorter document never causes a residual 1-frame browser scroll clamp.
      if (nextData.items.length < items.length && window.scrollY > 1) {
        scrollToPosition(0, {
          ignoreFocusEl: pagerTriggerElRef.current,
          onComplete: () => applyCommittedPage(true),
          onCancel: () => applyCommittedPage(false),
        });
        return;
      }

      scrollToTarget(topEl, {
        onComplete: () => applyCommittedPage(true),
        onCancel: () => applyCommittedPage(false),
      });
    }).catch(err => {
      if (controller.signal.aborted) return;
      transitionAbortRef.current = null;
      const status = err instanceof ApiError ? err.status : undefined;
      if (status === 403) {
        prefetchedRef.current = null;
        setPrefetched(null);
        setPageTransition(null);
        setForbiddenOverride(true);
        return;
      }
      if (status === 400) {
        setPageTransition(null);
        setCursorMismatchOverride(true);
        return;
      }
      setPageTransition({
        scopeKey,
        direction,
        targetCursors,
        targetPage,
        status: 'error',
        errorStatus: status,
      });
    });
  }

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.source?.type) set.add(normalizeSourceType(item.source.type));
    }
    if (typeFilter !== 'ALL') set.add(typeFilter);
    return [...set].sort((a, b) => sourceTypeLabel(a).localeCompare(sourceTypeLabel(b), 'vi'));
  }, [items, typeFilter]);

  const filtered = useMemo(() => {
    const q = normalizeSearchText(query.trim());
    return items.filter(item => {
      const canonical = normalizeSourceType(item.source?.type);
      if (typeFilter !== 'ALL' && canonical !== typeFilter) return false;
      if (!q) return true;
      const text = normalizeSearchText([
        item.action,
        actionLabels[item.action] ?? '',
        translateAction(item.action, item.source?.type),
        item.summary,
        formatActivitySummary(item.summary, item.action),
        formatActorDisplay(item.actorDisplay),
        sourceTypeLabel(item.source?.type),
        item.source?.type ?? '',
        guid.test(item.source?.id ?? '') ? item.source!.id : '',
      ].join(' '));
      return text.includes(q);
    });
  }, [items, typeFilter, query]);

  function pushUrl(next: {
    preset?: RangePreset;
    explicitRangeAll?: boolean;
    from?: string;
    to?: string;
    clearRawRange?: boolean;
    metric?: string;
    explicitType?: string | null;
    q?: string;
  }) {
    const defaultFrom = activePeriod.kind === 'valid'
      ? activePeriod.from
      : activePeriod.kind === 'invalid' ? activePeriod.rawFrom : '';
    const defaultTo = activePeriod.kind === 'valid'
      ? activePeriod.to
      : activePeriod.kind === 'invalid' ? activePeriod.rawTo : '';
    const nextFrom = next.from !== undefined ? next.from : defaultFrom;
    const nextTo = next.to !== undefined ? next.to : defaultTo;
    const preserveRawRange = !next.clearRawRange && activePeriod.kind === 'invalid' && (nextFrom || nextTo)
      ? rawRangeParam
      : null;
    const qs = serializeActivityUrl({
      preset: next.preset ?? preset,
      explicitRangeAll: next.explicitRangeAll ?? explicitRangeAll,
      from: nextFrom,
      to: nextTo,
      preserveRawRange,
      metric: next.metric !== undefined ? next.metric : metricContext,
      explicitType: next.explicitType !== undefined ? next.explicitType : explicitType,
      q: next.q !== undefined ? next.q : query,
    });
    onQueryChange?.(qs);
  }

  function changePreset(next: RangePreset) {
    setRetrying(false);
    retryWasFocusedRef.current = false;
    clearTransitionState();
    const nextExplicitAll = next === 'all' && Boolean(metricContext);
    const nextPeriodKey = `preset:${next}`;
    const nextWindow = buildFrozenRangeWindow(next, {kind: 'none'});
    commitPaging({project, periodKey: nextPeriodKey, cursors: [], window: nextWindow});
    pushUrl({preset: next, explicitRangeAll: nextExplicitAll, from: '', to: '', clearRawRange: true});
  }

  function clearInvalidPeriod() {
    setRetrying(false);
    retryWasFocusedRef.current = false;
    clearTransitionState();
    const nextExplicitAll = Boolean(metricContext);
    const nextPeriodKey = 'preset:all';
    const nextWindow = buildFrozenRangeWindow('all', {kind: 'none'});
    commitPaging({project, periodKey: nextPeriodKey, cursors: [], window: nextWindow});
    pushUrl({preset: 'all', explicitRangeAll: nextExplicitAll, from: '', to: '', clearRawRange: true});
  }

  function clearReportContext() {
    setRetrying(false);
    retryWasFocusedRef.current = false;
    clearTransitionState();
    const nextPeriodKey = `preset:${preset}`;
    const nextWindow = buildFrozenRangeWindow(preset, {kind: 'none'});
    commitPaging({project, periodKey: nextPeriodKey, cursors: [], window: nextWindow});
    pushUrl({from: '', to: '', clearRawRange: true, metric: '', explicitRangeAll: false});
  }

  function clearLocalFilters() {
    setQuery('');
    pushUrl({explicitType: metricDefaultType(metricContext) ? 'ALL' : null, q: ''});
  }

  function handleRefresh() {
    if (isForbidden) return;
    setRetrying(false);
    retryWasFocusedRef.current = false;
    clearTransitionState();
    const freshWindow = buildFrozenRangeWindow(preset, activePeriod);
    commitPaging({project, periodKey, cursors: [], window: freshWindow});
    setRefresh(v => v + 1);
  }

  function resetToFirstPage() {
    setRetrying(false);
    retryWasFocusedRef.current = false;
    clearTransitionState();
    commitPaging({project, periodKey, cursors: [], window: activeWindow});
    setRefresh(v => v + 1);
  }

  function handleTypeChange(nextType: string) {
    pushUrl({explicitType: nextType});
  }

  function handleQueryChange(nextVal: string) {
    setQuery(nextVal);
    if (!composingRef.current) {
      pushUrl({q: nextVal});
    }
  }

  const rangeChangedFromReport = Boolean(metricContext && activePeriod.kind !== 'valid' && (preset !== 'all' || explicitRangeAll));
  const segmentedValue = activePeriod.kind === 'valid' ? '' : preset;
  const hasBoundedPeriod = activePeriod.kind === 'valid' || preset !== 'all';

  return <section ref={pageRef} className="stack activityPage" data-route-ready={routeReady ? 'true' : 'false'}>
    <PageHeader
      title="Nhật ký hoạt động"
      subtitle="Truy vết toàn bộ sự kiện nghiệp vụ, quyết định duyệt, khảo sát và cập nhật hồ sơ của dự án theo thời gian thực."
      actions={isForbidden ? undefined : <Button type="button" variant="secondary" size="sm" onClick={handleRefresh}>
        <RefreshCw size={15} aria-hidden="true"/>Làm mới
      </Button>}
    />

    {isForbidden ? (
      <div ref={forbiddenAlertRef} tabIndex={-1} className="activityForbiddenWrap" data-testid="activity-forbidden-alert">
        <Alert tone="danger" title="Bạn chưa được cấp quyền xem nhật ký hoạt động" className="resourceErrorAlert">
          Tài khoản hoặc vai trò hiện tại chưa có quyền truy cập nhật ký hoạt động của dự án này.
        </Alert>
      </div>
    ) : <>
      {activePeriod.kind === 'invalid' && (
        <div className="panel activityContextBanner" role="alert" data-testid="activity-period-warning">
          <span>{activePeriod.message}</span>
          <button type="button" className="secondary" onClick={clearInvalidPeriod}>Đặt lại về Toàn kỳ</button>
        </div>
      )}

      {(metricContext || activePeriod.kind === 'valid') && (
        <div className="panel activityContextBanner" role="status" data-testid="activity-report-context">
          <span>
            Đang lọc theo ngữ cảnh từ Báo cáo
            {metricContext
              ? ` · Chỉ số: ${metricLabel(metricContext)}${!metricDefaultType(metricContext) ? ' (ngữ cảnh tham chiếu)' : ''}`
              : ''}
            {activePeriod.kind === 'valid'
              ? ` · Từ ${activePeriod.from.split('-').reverse().join('/')} đến ${activePeriod.to.split('-').reverse().join('/')}`
              : rangeChangedFromReport
                ? ` · Đã đổi kỳ xem sang ${presetLabels[preset]}`
                : ''}
          </span>
          <button type="button" className="secondary" onClick={clearReportContext}>Xóa bộ lọc từ báo cáo</button>
        </div>
      )}

      <div className="panel stack">
        <div className="activityToolbar">
          <div className="activityPeriodGroup">
            <SegmentedControl
              label="Khoảng thời gian"
              value={segmentedValue}
              onValueChange={v => changePreset(v as RangePreset)}
              options={[
                {value: 'all', label: 'Toàn kỳ'},
                {value: '24h', label: '24 giờ qua'},
                {value: '7d', label: '7 ngày'},
                {value: '30d', label: '30 ngày'},
              ]}
            />
            {activePeriod.kind === 'valid' && (
              <span className="activityActivePeriod" data-testid="activity-active-period">
                <CalendarRange size={14} aria-hidden="true"/>
                <span>
                  Kỳ áp dụng: {activePeriod.from.split('-').reverse().join('/')} – {activePeriod.to.split('-').reverse().join('/')}
                </span>
              </span>
            )}
          </div>

          <div className="activityRightFilters">
            <select value={typeFilter} onChange={e => handleTypeChange(e.target.value)} aria-label="Lọc theo loại đối tượng">
              <option value="ALL">Tất cả đối tượng</option>
              {availableTypes.map(t => <option key={t} value={t}>{sourceTypeLabel(t)}</option>)}
            </select>
            <SearchInput
              value={query}
              onChange={handleQueryChange}
              onCompositionStart={() => { composingRef.current = true; }}
              onCompositionEnd={event => {
                composingRef.current = false;
                const committed = event.currentTarget.value;
                setQuery(committed);
                pushUrl({q: committed});
              }}
              placeholder="Tìm sự kiện, người, mã…"
              ariaLabel="Tìm trong nhật ký hoạt động"
            />
          </div>
        </div>

        <div ref={recordsTopRef} className="activityRecordsTop" tabIndex={-1}>
          {effectiveData && items.length > 0 && (
            <p className="recordFacts activityCountLine" data-testid="activity-count-summary">
              Hiển thị {filtered.length} trên {items.length} bản ghi của trang này · Trang {activeCursors.length + 1}
            </p>
          )}
        </div>

        {cursorMismatch400 ? (
          <div className="panel activityContextBanner" role="alert">
            <span>Trang hiện tại không còn khớp với bộ lọc thời gian. Hãy quay về trang đầu để tải lại danh sách.</span>
            <button type="button" className="secondary" onClick={resetToFirstPage}>Về trang đầu</button>
          </div>
        ) : showRetryableAlert ? (
          <Alert tone="danger" title="Chưa tải được nhật ký hoạt động" className="resourceErrorAlert" data-testid="activity-error-alert">
            <div className="resourceErrorBody">
              <div className="resourceHelp">Không đọc được dữ liệu nhật ký từ máy chủ. Vui lòng thử tải lại.</div>
              <div className="resourceActions">
                <button
                  ref={retryBtnRef}
                  type="button"
                  className="secondary resourceRetry"
                  aria-disabled={retrying ? 'true' : undefined}
                  aria-busy={retrying ? 'true' : undefined}
                  onClick={handleRetry}
                >
                  <RefreshCw size={14} aria-hidden="true" className={retrying ? 'activitySpin' : undefined}/>
                  {retrying ? 'Đang thử tải lại…' : 'Thử tải lại'}
                </button>
              </div>
            </div>
          </Alert>
        ) : isUnauthorized ? (
          <Alert tone="danger" title="Phiên đăng nhập đã hết hạn" className="resourceErrorAlert">
            Tải lại trang để khôi phục phiên hoặc đăng nhập lại.
          </Alert>
        ) : isNotFound ? (
          <Alert tone="danger" title="Không tìm thấy nhật ký hoạt động" className="resourceErrorAlert">
            Dự án hoặc dữ liệu nhật ký không còn tồn tại trong phạm vi hiện tại.
          </Alert>
        ) : isLoading ? (
          <LoadingState label="Đang tải nhật ký hoạt động…"/>
        ) : null}

        {effectiveData && !items.length && (
          <EmptyState title="Chưa có bản ghi nhật ký trong khoảng thời gian đã chọn.">
            {hasBoundedPeriod ? (
              <div className="activityEmptyActions">
                <span>Thử chuyển sang Toàn kỳ để xem toàn bộ lịch sử hoạt động của dự án.</span>
                <button type="button" className="secondary" onClick={() => changePreset('all')}>Xem toàn kỳ</button>
              </div>
            ) : 'Chưa phát sinh sự kiện nào trên dự án này.'}
          </EmptyState>
        )}

        {filtered.length > 0 && <div className={'activityTableWrap' + (isPagingLoading ? ' isPaging' : '')} aria-busy={isPagingLoading ? 'true' : undefined}>
          <table className="activityTable">
            <colgroup>
              <col className="colTime"/>
              <col className="colEvent"/>
              <col className="colType"/>
              <col className="colActor"/>
              <col className="colSummary"/>
              <col className="colSource"/>
            </colgroup>
            <thead>
              <tr>
                <th>Thời gian</th>
                <th>Sự kiện</th>
                <th>Đối tượng</th>
                <th>Người thực hiện</th>
                <th>Tóm tắt</th>
                <th>Hồ sơ nguồn</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(item => {
                const actionLink = sourceAction(project, item.source);
                const eventLabel = translateAction(item.action, item.source?.type);
                const compactEvent = eventLabel.split(/\s+/).length < 6;
                const hasValidId = Boolean(item.source?.id && guid.test(item.source.id));
                return <tr key={item.eventId} data-scroll-anchor={`activity:${item.eventId}`}>
                  <td className="isTime" data-label="Thời gian">{formatDateTime(item.occurredAt)}</td>
                  <td className={compactEvent ? 'isEvent activityEventCompact' : 'isEvent'} data-label="Sự kiện">
                    <StatusPill tone={actionTone(item.action)}>{eventLabel}</StatusPill>
                  </td>
                  <td className="isType" data-label="Đối tượng">{sourceTypeLabel(item.source?.type)}</td>
                  <td className="isActor" data-label="Người thực hiện">{formatActorDisplay(item.actorDisplay)}</td>
                  <td className="isSummary" data-label="Tóm tắt">{formatActivitySummary(item.summary, item.action)}</td>
                  <td className="isSource" data-label="Hồ sơ nguồn">
                    <div className="activitySourceCell">
                      {hasValidId
                        ? <ShortId value={item.source!.id} label="mã hồ sơ nguồn" compact/>
                        : <span className="recordFacts">Không có mã nguồn</span>}
                      {actionLink && <a className="activityJump" href={actionLink.href} data-scroll-focus="true">
                        <span>{actionLink.label}</span>
                        <ArrowUpRight size={14} aria-hidden="true"/>
                      </a>}
                    </div>
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>}

        {effectiveData && items.length > 0 && !filtered.length && (
          <EmptyState title="Không có dòng nhật ký nào trên trang này khớp bộ lọc.">
            <div className="activityEmptyActions">
              <span>Bộ lọc loại đối tượng và từ khóa chỉ áp dụng trên trang hiện tại.</span>
              <button type="button" className="secondary" onClick={clearLocalFilters}>Xóa bộ lọc trang này</button>
            </div>
          </EmptyState>
        )}

        {(isPagingError || (isPagingLoading && activeTransition?.fromError)) && activeTransition && (
          <Alert tone="danger" title={`Chưa tải được Trang ${activeTransition.targetPage}`} className="resourceErrorAlert" data-testid="activity-error-alert">
            <div className="resourceErrorBody">
              <div className="resourceHelp">Không đọc được dữ liệu trang tiếp theo từ máy chủ. Trang hiện tại vẫn được giữ nguyên.</div>
              <div className="resourceActions">
                <button
                  ref={pageErrorRetryRef}
                  type="button"
                  className="secondary resourceRetry"
                  aria-disabled={isPagingLoading ? 'true' : undefined}
                  aria-busy={isPagingLoading ? 'true' : undefined}
                  onClick={() => requestPageChange(activeTransition.direction, activeTransition.targetCursors, pageErrorRetryRef.current, true)}
                >
                  <RefreshCw size={14} aria-hidden="true" className={isPagingLoading ? 'activitySpin' : undefined}/>
                  {isPagingLoading ? `Đang thử tải lại Trang ${activeTransition.targetPage}…` : `Thử tải lại Trang ${activeTransition.targetPage}`}
                </button>
              </div>
            </div>
          </Alert>
        )}

        {(activeCursors.length > 0 || Boolean(effectiveData?.nextCursor)) && <nav className="activityPager" aria-label="Phân trang nhật ký hoạt động">
          {isPagingLoading && activeTransition && (
            <span className="recordFacts activityPagerStatus" role="status" data-testid="activity-pager-loading">
              Đang tải Trang {activeTransition.targetPage}…
            </span>
          )}
          <span className="recordFacts activityPageNum" data-testid="activity-page-num">Trang {activeCursors.length + 1}</span>
          <button
            ref={prevBtnRef}
            type="button"
            className="secondary"
            disabled={!activeCursors.length}
            aria-disabled={isPagingLoading ? 'true' : undefined}
            aria-busy={isPagingLoading && activeTransition?.direction === 'prev' ? 'true' : undefined}
            onClick={() => {
              if (!activeCursors.length || isPagingLoading) return;
              requestPageChange('prev', activeCursors.slice(0, -1), prevBtnRef.current);
            }}
          >
            {isPagingLoading && activeTransition?.direction === 'prev' ? 'Đang tải…' : 'Trang trước'}
          </button>
          <button
            ref={nextBtnRef}
            type="button"
            className="secondary"
            disabled={!effectiveData?.nextCursor}
            aria-disabled={isPagingLoading ? 'true' : undefined}
            aria-busy={isPagingLoading && activeTransition?.direction === 'next' ? 'true' : undefined}
            onClick={() => {
              if (!effectiveData?.nextCursor || isPagingLoading) return;
              requestPageChange('next', [...activeCursors, effectiveData.nextCursor], nextBtnRef.current);
            }}
          >
            {isPagingLoading && activeTransition?.direction === 'next' ? 'Đang tải…' : 'Trang sau'}
          </button>
        </nav>}
      </div>

      <div className="activityFooterNote">
        <Activity size={14} aria-hidden="true"/>
        <span>Bộ lọc loại đối tượng và từ khóa áp dụng trên trang hiện tại (tối đa 40 bản ghi mỗi trang).</span>
      </div>
    </>}
  </section>;
}
