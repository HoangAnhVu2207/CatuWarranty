import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {ArrowRight, BarChart3, CalendarRange, CheckCircle2, Download, GitCompareArrows, X} from 'lucide-react';
import {request, writeJson} from '../../core/http';
import {cleanProjectCode, metricLabel, statusLabel} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useProjectAllSegments} from '../shared/useProjectOptions';
import {useResource} from '../../core/resource';
import {useCheckedCommand} from '../../core/useCheckedCommand';
import {PageHeader} from '../../shared/PageHeader/PageHeader';
import {ShortId} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, LoadingState, ResourceState, type ResourceErrorMessages} from '../../shared/ResourceState/ResourceState';
import {TabBar, type TabItem} from '../../shared/TabBar/TabBar';
import {PmExportList} from './PmExportList';
import {PmReportDetails, pmReportStateLabel} from './PmReportDetails';
import {
  PM_REPORT_PRIMARY_CODES,
  emptyPeriod,
  formatPmMetricDimension,
  formatPmMetricValue,
  guid,
  isKnownPmReportMetric,
  loadPmProjects,
  loadPmReportSummary,
  loadPmWorkPackage,
  parsePmReportsQuery,
  pmReportSummaryPath,
  resolvePmReportsGate,
  sanitizePmReportReasons,
  serializePmReportsQuery,
  summarizePmMetricRows,
  validatePmReportPeriod,
  type Period,
  type PmReportTab,
  type ReportMetric,
  type ReportSummary,
} from './pmReports.api';
import './PmReports.scss';

export interface PmReportsProjectPickerProps {
  onSelectProject?: (projectId: string) => void;
}

export interface PmReportsProps {
  projectId: string;
  queryString?: string;
  onQueryChange?: (nextQuery: string, mode?: 'push' | 'replace') => void;
}

const REPORT_TABS: TabItem<PmReportTab>[] = [
  {id: 'summary', label: 'Tổng hợp', icon: <BarChart3 size={15} aria-hidden="true"/>},
  {id: 'comparison', label: 'Đối chiếu', icon: <GitCompareArrows size={15} aria-hidden="true"/>},
  {id: 'exports', label: 'Tệp đã xuất', icon: <Download size={15} aria-hidden="true"/>},
];

function isoDaysAgo(days: number): Period {
  const now = new Date(Date.now() + 7 * 3600_000);
  const start = new Date(now.getTime() - days * 86400_000);
  return {from: start.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10)};
}

type DefectStatisticsScopeItem = {
  obligationId?: string;
  scopeHash?: string;
  defectVersion?: string;
  sharedPartId?: string;
  segmentIds?: string[];
};

type DefectStatisticsMeasurementItem = {
  measurementId?: string;
  id?: string;
  sourceVersion?: string;
  version?: string;
  segmentId?: string | null;
};

type DefectStatisticsReadDto = {
  scopes?: DefectStatisticsScopeItem[];
  segments?: Array<{id?: string; segmentId?: string; code?: string}>;
  measurements?: DefectStatisticsMeasurementItem[];
  statistics?: {
    projectId: string;
    projectDistinctDefects: number;
    matchedDistinctDefects: number;
    sharedParts: number;
    unmappedDefects: number;
    missingReasons: string[];
  };
  version?: string | null;
};

type DefectStatisticsConfirmPayload = {
  obligationId: string;
  scopeHash: string;
  defectVersion: string;
  sharedPartId: string;
  segmentIds: string[];
  quantities: Array<{measurementId: string; sourceVersion: string; segmentId: string | null}>;
  provenance: string;
  reason: string;
  version: string;
};

function PmDefectStatisticsDrawer({
  projectId,
  onClose,
  onConfirmed,
}: {
  projectId: string;
  onClose: () => void;
  onConfirmed: () => void;
}) {
  const statsPath = `/projects/${encodeURIComponent(projectId)}/defect-statistics`;
  const statsState = useResource<DefectStatisticsReadDto>(
    `pm-reports-defect-stats/${projectId}`,
    signal => request<DefectStatisticsReadDto>(statsPath, {signal}),
  );

  const firstScope = statsState.data?.scopes?.[0];
  const [obligationId, setObligationId] = useState('');
  const [scopeHash, setScopeHash] = useState('');
  const [defectVersion, setDefectVersion] = useState('');
  const [sharedPartId, setSharedPartId] = useState('');
  const [segmentIdsInput, setSegmentIdsInput] = useState('');
  const [provenance, setProvenance] = useState('REAL_SOURCE');
  const {options: projectSegments, loading: segmentsLoading} = useProjectAllSegments(projectId);
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!firstScope) return;
    setObligationId(prev => prev || firstScope.obligationId || '');
    setScopeHash(prev => prev || firstScope.scopeHash || '');
    setDefectVersion(prev => prev || firstScope.defectVersion || '');
    setSharedPartId(prev => prev || firstScope.sharedPartId || '');
    setSegmentIdsInput(prev => prev || (Array.isArray(firstScope.segmentIds) ? firstScope.segmentIds.join(', ') : ''));
  }, [firstScope]);

  const confirmCmd = useCheckedCommand(
    (input: DefectStatisticsConfirmPayload, key) =>
      writeJson<DefectStatisticsReadDto>(
        statsPath,
        'POST',
        JSON.stringify({
          obligationId: input.obligationId,
          scopeHash: input.scopeHash,
          defectVersion: input.defectVersion,
          sharedPartId: input.sharedPartId,
          segmentIds: input.segmentIds,
          quantities: input.quantities,
          provenance: input.provenance,
          reason: input.reason,
        }),
        key,
        input.version,
      ),
    async () => {
      const updated = await request<DefectStatisticsReadDto>(statsPath);
      if (updated.statistics && updated.statistics.projectId !== projectId) {
        throw Error('Số liệu thống kê trả về không khớp dự án đang mở.');
      }
      return updated;
    },
    () => {
      setReason('');
      setValidation('');
      setNotice('Đã chốt và cập nhật lại số liệu thống kê khiếm khuyết.');
      statsState.retry();
      onConfirmed();
    },
  );

  function submitConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const version = statsState.data?.version?.trim() ?? '';
    if (!version) {
      setValidation('Chưa đọc được phiên bản thống kê hiện hành để đối chiếu.');
      return;
    }
    const cleanObligation = obligationId.trim().toLowerCase();
    const cleanSharedPart = sharedPartId.trim().toLowerCase();
    if (!guid.test(cleanObligation) || !guid.test(cleanSharedPart)) {
      setValidation('Vui lòng nhập đúng định dạng mã nghĩa vụ và mã phần giao nhau.');
      return;
    }
    const segList = segmentIdsInput
      .split(/[\s,;]+/)
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);
    if (segList.some(id => !guid.test(id))) {
      setValidation('Danh sách mã đoạn tuyến có giá trị không đúng định dạng.');
      return;
    }
    if (!reason.trim()) {
      setValidation('Vui lòng nhập lý do chốt thống kê khiếm khuyết.');
      return;
    }
    const quantities = (statsState.data?.measurements ?? [])
      .map(m => ({
        measurementId: String(m.measurementId ?? m.id ?? '').trim(),
        sourceVersion: String(m.sourceVersion ?? m.version ?? '').trim(),
        segmentId: m.segmentId ?? null,
      }))
      .filter(m => guid.test(m.measurementId));

    setValidation('');
    setNotice('');
    void confirmCmd.execute({
      obligationId: cleanObligation,
      scopeHash: scopeHash.trim(),
      defectVersion: defectVersion.trim(),
      sharedPartId: cleanSharedPart,
      segmentIds: segList,
      quantities,
      provenance,
      reason: reason.trim(),
      version,
    });
  }

  const snapshot = statsState.data?.statistics;

  return (
    <section className="panel stack" aria-label="Chốt thống kê khiếm khuyết">
      <div className="pmReportsDetailsHead">
        <h2>
          <CheckCircle2 size={17} aria-hidden="true" /> Chốt thống kê khiếm khuyết
        </h2>
        <button type="button" className="secondary" onClick={onClose}>
          <X size={15} aria-hidden="true" /> Đóng
        </button>
      </div>

      <ResourceState state={statsState} loading="Đang tải dữ liệu thống kê khiếm khuyết…" />

      {snapshot && (
        <div className="pmExportDetailMeta">
          <span>Khiếm khuyết dự án: <strong className="pmReportsNum">{snapshot.projectDistinctDefects.toLocaleString('vi-VN')}</strong></span>
          <span>Đã đối chiếu: <strong className="pmReportsNum">{snapshot.matchedDistinctDefects.toLocaleString('vi-VN')}</strong></span>
          <span>Phần giao nhau: <strong className="pmReportsNum">{snapshot.sharedParts.toLocaleString('vi-VN')}</strong></span>
          <span>Chưa gắn đoạn: <strong className="pmReportsNum">{snapshot.unmappedDefects.toLocaleString('vi-VN')}</strong></span>
        </div>
      )}

      {notice && <p role="status">{notice}</p>}

      {statsState.data && (
        <form className="stack" onSubmit={submitConfirm} noValidate aria-label="Biểu mẫu chốt thống kê khiếm khuyết">
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 10}}>
            <label className="pmReportsField">
              <span>Mã nghĩa vụ khiếm khuyết</span>
              <input value={obligationId} onChange={e => setObligationId(e.target.value)} required />
            </label>
            <label className="pmReportsField">
              <span>Mã phần giao nhau</span>
              <input value={sharedPartId} onChange={e => setSharedPartId(e.target.value)} required />
            </label>
            <label className="pmReportsField">
              <span>Mã băm phạm vi</span>
              <input value={scopeHash} onChange={e => setScopeHash(e.target.value)} />
            </label>
            <label className="pmReportsField">
              <span>Phiên bản khiếm khuyết</span>
              <input value={defectVersion} onChange={e => setDefectVersion(e.target.value)} />
            </label>
            <label className="pmReportsField">
              <span>Đoạn tuyến đối soát</span>
              <select
                value={
                  projectSegments.length > 0 && segmentIdsInput === projectSegments.map(s => s.id).join(', ')
                    ? '__ALL__'
                    : (projectSegments.some(s => s.id === segmentIdsInput.trim()) ? segmentIdsInput.trim() : '')
                }
                onChange={e => {
                  if (e.target.value === '__ALL__') {
                    setSegmentIdsInput(projectSegments.map(s => s.id).join(', '));
                  } else if (e.target.value) {
                    setSegmentIdsInput(e.target.value);
                  }
                }}
                disabled={segmentsLoading}
              >
                <option value="">
                  {segmentsLoading
                    ? 'Đang tải đoạn tuyến…'
                    : projectSegments.length > 0
                      ? `— Chọn đoạn tuyến (${projectSegments.length} đoạn) —`
                      : '— Chưa có đoạn tuyến công bố —'}
                </option>
                {projectSegments.length > 1 && (
                  <option value="__ALL__">{`★ Chọn tất cả ${projectSegments.length} đoạn`}</option>
                )}
                {projectSegments.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            <label className="pmReportsField">
              <span>Nguồn căn cứ</span>
              <select value={provenance} onChange={e => setProvenance(e.target.value)}>
                <option value="REAL_SOURCE">Nguồn thực tế đã xác minh</option>
                <option value="TEST_ONLY">Nguồn kiểm thử</option>
              </select>
            </label>
          </div>
          <label className="pmReportsField">
            <span>Lý do chốt thống kê</span>
            <textarea
              rows={2}
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="Ghi rõ căn cứ đối soát và chốt số liệu thống kê kỳ này…"
              required
            />
          </label>
          {(validation || confirmCmd.status.error) && (
            <p className="pmReportsValidation" role="alert">{validation || confirmCmd.status.error}</p>
          )}
          <div className="pmReportsGateActions">
            <button
              type="submit"
              className="primary"
              disabled={confirmCmd.status.busy || confirmCmd.status.unresolved || confirmCmd.status.stale}
            >
              {confirmCmd.status.busy ? 'Đang chốt thống kê…' : 'Xác nhận chốt thống kê'}
            </button>
            {confirmCmd.status.stale && (
              <button type="button" className="secondary" onClick={() => statsState.retry()}>
                Tải bản mới
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

export function PmReportsProjectPicker({onSelectProject}: PmReportsProjectPickerProps) {
  const projectsState = useResource('pm-reports-projects', loadPmProjects);
  const routeReady = projectsState.data !== undefined || Boolean(projectsState.error);
  const items = projectsState.data ?? [];

  return (
    <section className="stack pmReportsPicker" data-route-ready={String(routeReady)}>
      <PageHeader
        title="Báo cáo dự án"
        subtitle="Chọn một dự án thuộc phạm vi quản lý để xem chỉ số tổng hợp, đối chiếu và dòng thời gian."
      />
      <ResourceState state={projectsState} loading="Đang tải danh sách dự án…" />
      {projectsState.data && items.length === 0 && (
        <EmptyState title="Chưa có dự án nào thuộc phạm vi báo cáo của bạn." />
      )}
      {items.length > 0 && (
        <div className="pmReportsPickerList" role="list" aria-label="Danh sách dự án báo cáo">
          {items.map(project => {
            const href = `#/pm/projects/${encodeURIComponent(project.projectId)}/reports`;
            return (
              <a
                key={project.projectId}
                role="listitem"
                className="pmReportsPickerCard"
                href={href}
                onClick={event => {
                  if (
                    onSelectProject &&
                    !event.defaultPrevented &&
                    event.button === 0 &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.shiftKey &&
                    !event.altKey
                  ) {
                    event.preventDefault();
                    onSelectProject(project.projectId);
                  }
                }}
              >
                <div className="pmReportsPickerMeta">
                  <strong>{project.name}</strong>
                  <span>
                    {cleanProjectCode(project.projectCode)} · {statusLabel(project.status ?? undefined)}
                  </span>
                </div>
                <ArrowRight size={18} aria-hidden="true" />
              </a>
            );
          })}
        </div>
      )}
    </section>
  );
}

function PmReportsAllowedContent({
  projectId,
  projectTitle,
  queryString,
  onQueryChange,
  onReadyChange,
}: {
  projectId: string;
  projectTitle: string;
  queryString: string;
  onQueryChange?: (nextQuery: string, mode?: 'push' | 'replace') => void;
  onReadyChange: (ready: boolean) => void;
}) {
  const {capabilities} = usePreviewConfig();
  const parsed = useMemo(() => parsePmReportsQuery(queryString), [queryString]);
  const [fromInput, setFromInput] = useState(parsed.from);
  const [toInput, setToInput] = useState(parsed.to);
  const [dateError, setDateError] = useState('');
  const [statsDrawerOpen, setStatsDrawerOpen] = useState(false);
  const [settledComparisonKey, setSettledComparisonKey] = useState('');
  const [settledExportsProjectId, setSettledExportsProjectId] = useState('');
  const lastMetricRef = useRef<string>(
    isKnownPmReportMetric(parsed.metric) ? parsed.metric : PM_REPORT_PRIMARY_CODES[0],
  );

  const sectionRef = useRef<HTMLElement>(null);
  const summaryStatusRef = useRef<HTMLDivElement>(null);
  const firstKpiRef = useRef<HTMLButtonElement>(null);
  const retryFocusOwnedRef = useRef(false);
  const retryPendingRef = useRef(false);
  const holdReleaseRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (isKnownPmReportMetric(parsed.metric)) {
      lastMetricRef.current = parsed.metric;
    }
  }, [parsed.metric]);

  useEffect(() => {
    setFromInput(parsed.from);
    setToInput(parsed.to);
    setDateError('');
  }, [parsed.from, parsed.to]);

  const appliedPeriod = useMemo<Period>(
    () => ({from: parsed.from, to: parsed.to}),
    [parsed.from, parsed.to],
  );

  const summaryPath = parsed.tab === 'exports' ? '' : pmReportSummaryPath(projectId, appliedPeriod);
  const summaryState = useResource<ReportSummary>(summaryPath, signal =>
    summaryPath ? loadPmReportSummary(projectId, appliedPeriod, signal) : Promise.resolve({} as ReportSummary),
  );

  // Bounded tab-swap viewport stability: never adds indefinite height; releases on settle or scroll.
  const releaseHeightHold = useCallback(() => {
    holdReleaseRef.current?.();
    holdReleaseRef.current = null;
  }, []);

  const holdHeightBriefly = useCallback(() => {
    const el = sectionRef.current;
    if (!el || window.scrollY <= 0) return;
    releaseHeightHold();
    const rect = el.getBoundingClientRect();
    el.style.minHeight = `${Math.ceil(rect.height)}px`;
    const onScroll = () => releaseHeightHold();
    window.addEventListener('scroll', onScroll, {passive: true, once: true});
    const timer = window.setTimeout(() => releaseHeightHold(), 450);
    holdReleaseRef.current = () => {
      window.removeEventListener('scroll', onScroll);
      window.clearTimeout(timer);
      el.style.minHeight = '';
    };
  }, [releaseHeightHold]);

  useEffect(() => () => releaseHeightHold(), [releaseHeightHold]);

  const comparisonScopeKey = `${projectId}|${parsed.metric}|${appliedPeriod.from}|${appliedPeriod.to}`;
  const summarySettled = summaryState.data !== undefined || Boolean(summaryState.error);
  const activeTabSettled =
    parsed.tab === 'summary'
      ? summarySettled
      : parsed.tab === 'comparison'
        ? summarySettled && settledComparisonKey === comparisonScopeKey
        : settledExportsProjectId === projectId;

  useLayoutEffect(() => {
    onReadyChange(activeTabSettled);
    if (activeTabSettled) releaseHeightHold();
  }, [activeTabSettled, onReadyChange, releaseHeightHold]);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (!retryFocusOwnedRef.current) return;
      const target = event.target as Node | null;
      if (target && !summaryStatusRef.current?.contains(target)) {
        retryFocusOwnedRef.current = false;
      }
    };
    document.addEventListener('focusin', onFocusIn, true);
    return () => document.removeEventListener('focusin', onFocusIn, true);
  }, []);

  const handleSummaryRetry = useCallback(() => {
    const active = document.activeElement;
    retryFocusOwnedRef.current = Boolean(
      active instanceof HTMLElement && summaryStatusRef.current?.contains(active),
    );
    retryPendingRef.current = true;
    summaryState.retry();
  }, [summaryState]);

  useLayoutEffect(() => {
    if (!retryPendingRef.current) return;
    if (!summarySettled) {
      if (retryFocusOwnedRef.current) {
        summaryStatusRef.current?.focus({preventScroll: true});
      }
      return;
    }
    retryPendingRef.current = false;
    if (!retryFocusOwnedRef.current) return;
    const active = document.activeElement;
    const stillOwnedOrLost =
      !active || active === document.body || Boolean(summaryStatusRef.current?.contains(active));
    retryFocusOwnedRef.current = false;
    if (!stillOwnedOrLost) return;
    if (summaryState.error) {
      const retryBtn = summaryStatusRef.current?.querySelector<HTMLButtonElement>('.resourceRetry');
      (retryBtn ?? summaryStatusRef.current)?.focus({preventScroll: true});
    } else if (parsed.tab === 'summary') {
      firstKpiRef.current?.focus({preventScroll: true});
    }
  }, [summarySettled, summaryState.error, parsed.tab]);

  function updateQuery(
    next: {tab?: PmReportTab; metric?: string; from?: string; to?: string},
    mode?: 'push' | 'replace',
  ) {
    const merged = {
      tab: next.tab ?? parsed.tab,
      metric: next.metric ?? parsed.metric,
      from: next.from !== undefined ? next.from : parsed.from,
      to: next.to !== undefined ? next.to : parsed.to,
    };
    const isTabSwitch = merged.tab !== parsed.tab;
    const isComparisonModeSwitch =
      merged.tab === 'comparison' && parsed.tab === 'comparison' && merged.metric !== parsed.metric;
    if (isTabSwitch || isComparisonModeSwitch) {
      holdHeightBriefly();
    }
    const effectiveMode = mode ?? (isTabSwitch ? 'push' : 'replace');
    onQueryChange?.(serializePmReportsQuery(merged), effectiveMode);
  }

  function applyDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const check = validatePmReportPeriod({from: fromInput, to: toInput});
    if (!check.valid) {
      setDateError(check.error);
      return;
    }
    setDateError('');
    updateQuery({from: fromInput.trim(), to: toInput.trim()}, 'replace');
  }

  function applyPreset(nextPeriod: Period) {
    setDateError('');
    setFromInput(nextPeriod.from);
    setToInput(nextPeriod.to);
    updateQuery({from: nextPeriod.from, to: nextPeriod.to}, 'replace');
  }

  function openMetricDrilldown(code: string) {
    if (!isKnownPmReportMetric(code)) return;
    lastMetricRef.current = code;
    updateQuery({tab: 'comparison', metric: code}, parsed.tab === 'comparison' ? 'replace' : 'push');
  }

  const groups = useMemo(() => {
    const map = new Map<string, ReportMetric[]>();
    for (const row of summaryState.data?.metrics ?? []) {
      const list = map.get(row.code) ?? [];
      list.push(row);
      map.set(row.code, list);
    }
    return map;
  }, [summaryState.data]);

  const secondaryCodes = useMemo(
    () =>
      Array.from(groups.keys()).filter(
        code => !(PM_REPORT_PRIMARY_CODES as readonly string[]).includes(code),
      ),
    [groups],
  );

  const sanitizedWarnings = useMemo(
    () => sanitizePmReportReasons(summaryState.data?.warnings),
    [summaryState.data?.warnings],
  );

  const summaryMessages = useMemo<ResourceErrorMessages>(
    () => ({
      403: {
        title: 'Chưa có quyền xem báo cáo tổng hợp',
        description: 'Tài khoản hiện tại không được cấp quyền đọc báo cáo tổng hợp của dự án này.',
      },
    }),
    [],
  );

  const summaryStateWithRetry = useMemo(
    () => ({...summaryState, retry: handleSummaryRetry}),
    [summaryState, handleSummaryRetry],
  );

  return (
    <section ref={sectionRef} className="stack">
      <PageHeader
        title={`Báo cáo · ${projectTitle}`}
        subtitle="Chỉ số tổng hợp, đối chiếu nguồn và dòng thời gian thuộc phạm vi dự án."
        actions={capabilities.manageAncillary ? (
          <button
            type="button"
            className="secondary"
            aria-expanded={statsDrawerOpen}
            onClick={() => setStatsDrawerOpen(prev => !prev)}
          >
            <CheckCircle2 size={15} aria-hidden="true" />
            {statsDrawerOpen ? 'Đóng chốt thống kê' : 'Chốt thống kê khiếm khuyết'}
          </button>
        ) : undefined}
      />

      {capabilities.manageAncillary && statsDrawerOpen && (
        <PmDefectStatisticsDrawer
          projectId={projectId}
          onClose={() => setStatsDrawerOpen(false)}
          onConfirmed={() => summaryState.retry()}
        />
      )}

      <div className="pmReportsNavRow">
        <TabBar
          items={REPORT_TABS}
          active={parsed.tab}
          onChange={nextTab => {
            if (nextTab === parsed.tab) return;
            updateQuery({tab: nextTab}, 'push');
          }}
          ariaLabel="Các mục báo cáo"
          activationMode="manual"
        />
      </div>

      {parsed.tab !== 'exports' && (
        <>
          <form className="panel pmReportsFilterBar" onSubmit={applyDates} noValidate aria-label="Lọc kỳ báo cáo">
            <div className="pmReportsDateFields">
              <label className="pmReportsField">
                <span>Từ ngày</span>
                <input
                  type="date"
                  lang="vi-VN"
                  value={fromInput}
                  onChange={e => {
                    setFromInput(e.target.value);
                    if (dateError) setDateError('');
                  }}
                />
              </label>
              <label className="pmReportsField">
                <span>Đến ngày</span>
                <input
                  type="date"
                  lang="vi-VN"
                  value={toInput}
                  onChange={e => {
                    setToInput(e.target.value);
                    if (dateError) setDateError('');
                  }}
                />
              </label>
              <div className="pmReportsFilterActions">
                <button type="submit" className="primary">
                  <CalendarRange size={15} aria-hidden="true" /> Áp dụng
                </button>
              </div>
            </div>
            <div className="pmReportsPresets" role="group" aria-label="Chọn nhanh kỳ báo cáo">
              <button
                type="button"
                className={`pmReportsPresetBtn${!parsed.from && !parsed.to && !fromInput && !toInput ? ' isActive' : ''}`}
                onClick={() => applyPreset(emptyPeriod)}
              >
                Toàn kỳ
              </button>
              <button type="button" className="pmReportsPresetBtn" onClick={() => applyPreset(isoDaysAgo(7))}>
                7 ngày
              </button>
              <button type="button" className="pmReportsPresetBtn" onClick={() => applyPreset(isoDaysAgo(30))}>
                30 ngày
              </button>
              <button type="button" className="pmReportsPresetBtn" onClick={() => applyPreset(isoDaysAgo(90))}>
                90 ngày
              </button>
            </div>
          </form>

          {dateError && (
            <p className="pmReportsValidation" role="alert">
              {dateError}
            </p>
          )}

          <div ref={summaryStatusRef} className="pmReportsSummaryStatus" tabIndex={-1}>
            <ResourceState state={summaryStateWithRetry} loading="Đang tải báo cáo tổng hợp…" messages={summaryMessages} />
          </div>

          {sanitizedWarnings.length > 0 && (
            <div className="pmReportsWarnings" role="status">
              {sanitizedWarnings.map(warning => (
                <p key={warning}>{warning}</p>
              ))}
            </div>
          )}

          <div className="pmReportsKpiGrid" role="region" aria-label="Bốn chỉ số chính">
            {PM_REPORT_PRIMARY_CODES.map((code, idx) => {
              const summary = summarizePmMetricRows(groups.get(code), pmReportStateLabel);
              const isSelected = parsed.tab === 'comparison' && parsed.metric === code;
              return (
                <button
                  key={code}
                  ref={idx === 0 ? firstKpiRef : undefined}
                  type="button"
                  className={`pmReportsKpiCard${isSelected ? ' isSelected' : ''}`}
                  onClick={() => openMetricDrilldown(code)}
                >
                  <span className="pmReportsKpiLabel">{metricLabel(code)}</span>
                  <strong className={`pmReportsKpiValue${summary.unavailable ? ' isMuted' : ''}`}>
                    {summaryState.data === undefined && !summaryState.error ? '—' : summary.headline}
                  </strong>
                  <span className="pmReportsKpiMeta">
                    {summary.unavailable
                      ? summary.reasonCodes[0] ?? 'Chưa có dữ liệu'
                      : summary.isPartial
                        ? `${statusLabel(summary.availability)} · Bấm để đối chiếu`
                        : 'Bấm để đối chiếu'}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      {parsed.tab === 'summary' && (
        <div
          id="pm-reports-panel-summary"
          role="tabpanel"
          aria-labelledby="pm-reports-tab-summary"
          className="stack"
        >
          {summaryState.data && secondaryCodes.length === 0 && (
            <EmptyState title="Không có chỉ số chi tiết bổ sung trong kỳ đã chọn." />
          )}
          {secondaryCodes.length > 0 && (
            <div className="pmReportsSecondaryGrid">
              {secondaryCodes.map(code => {
                const rows = groups.get(code) ?? [];
                const canDrill = isKnownPmReportMetric(code);
                return (
                  <article key={code} className="pmReportsSecCard">
                    <div className="pmReportsSecHead">
                      <h3>{metricLabel(code)}</h3>
                      {canDrill && (
                        <button
                          type="button"
                          className="pmReportsTextBtn"
                          onClick={() => openMetricDrilldown(code)}
                        >
                          Đối chiếu
                        </button>
                      )}
                    </div>
                    <ul>
                      {rows.slice(0, 5).map((row, idx) => (
                        <li key={idx}>
                          <span>
                            {row.dimensions?.status && guid.test(row.dimensions.status) ? (
                              <ShortId value={row.dimensions.status} label="mã đoạn" compact />
                            ) : (
                              formatPmMetricDimension(row, pmReportStateLabel) || 'Tổng hợp'
                            )}
                          </span>
                          <strong className={`pmReportsNum${row.value == null ? ' isMuted' : ''}`}>
                            {formatPmMetricValue(row)}
                          </strong>
                        </li>
                      ))}
                    </ul>
                    {rows.length > 5 && (
                      <details>
                        <summary>Xem thêm {rows.length - 5} dòng</summary>
                        <ul>
                          {rows.slice(5).map((row, idx) => (
                            <li key={idx}>
                              <span>
                                {row.dimensions?.status && guid.test(row.dimensions.status) ? (
                                  <ShortId value={row.dimensions.status} label="mã đoạn" compact />
                                ) : (
                                  formatPmMetricDimension(row, pmReportStateLabel) || 'Tổng hợp'
                                )}
                              </span>
                              <strong className={`pmReportsNum${row.value == null ? ' isMuted' : ''}`}>
                                {formatPmMetricValue(row)}
                              </strong>
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {parsed.tab === 'comparison' && (
        <div
          id="pm-reports-panel-comparison"
          role="tabpanel"
          aria-labelledby="pm-reports-tab-comparison"
        >
          <PmReportDetails
            key={projectId}
            projectId={projectId}
            period={appliedPeriod}
            metric={parsed.metric}
            scopeKey={comparisonScopeKey}
            onSelectTimeline={() => updateQuery({tab: 'comparison', metric: 'timeline'}, 'replace')}
            onSelectMetric={() => updateQuery({tab: 'comparison', metric: lastMetricRef.current}, 'replace')}
            onSettled={setSettledComparisonKey}
          />
        </div>
      )}

      {parsed.tab === 'exports' && (
        <div
          id="pm-reports-panel-exports"
          role="tabpanel"
          aria-labelledby="pm-reports-tab-exports"
        >
          <PmExportList
            key={projectId}
            projectId={projectId}
            onSettled={setSettledExportsProjectId}
          />
        </div>
      )}
    </section>
  );
}

export function PmReports({projectId, queryString = '', onQueryChange}: PmReportsProps) {
  const workPackageState = useResource(
    `pm-work-package/${projectId}`,
    signal => loadPmWorkPackage(projectId, signal),
  );
  const gate = resolvePmReportsGate(projectId, workPackageState);
  const [contentReady, setContentReady] = useState(false);

  useEffect(() => {
    setContentReady(false);
  }, [projectId]);

  const routeReady = gate === 'allowed' ? contentReady : gate !== 'checking';
  const projectTitle = workPackageState.data?.name || 'Dự án';

  return (
    <section className="stack pmReports" data-route-ready={String(routeReady)}>
      {gate === 'checking' && (
        <>
          <PageHeader title="Báo cáo dự án" subtitle="Đang xác minh quyền truy cập dự án…" />
          <LoadingState label="Đang kiểm tra phạm vi dự án…" />
        </>
      )}

      {gate === 'forbidden' && (
        <>
          <PageHeader title="Không có quyền truy cập báo cáo" />
          <div className="panel stack" role="alert">
            <p>Tài khoản Quản lý dự án hiện tại không có quyền xem báo cáo của dự án này.</p>
            <div className="pmReportsGateActions">
              <a className="primary recordLink" href="#/pm/reports">
                <BarChart3 size={16} aria-hidden="true" /> Chọn dự án khác
              </a>
            </div>
          </div>
        </>
      )}

      {gate === 'error' && (
        <>
          <PageHeader title="Chưa thể mở báo cáo dự án" />
          {workPackageState.error ? (
            <ResourceState
              state={workPackageState}
              loading="Đang kiểm tra phạm vi dự án…"
              messages={{
                404: {
                  title: 'Không tìm thấy dự án',
                  description: 'Dự án không tồn tại hoặc không thuộc phạm vi quản lý của bạn.',
                },
              }}
            />
          ) : (
            <div className="panel stack" role="alert">
              <p>Dữ liệu định danh dự án chưa hợp lệ để mở báo cáo. Vui lòng thử tải lại hoặc chọn dự án khác.</p>
              <div className="pmReportsGateActions">
                <button type="button" className="secondary" onClick={workPackageState.retry}>
                  Thử lại
                </button>
              </div>
            </div>
          )}
          <div className="pmReportsGateActions">
            <a className="secondary recordLink" href="#/pm/reports">
              Về danh sách dự án báo cáo
            </a>
          </div>
        </>
      )}

      {gate === 'allowed' && (
        <PmReportsAllowedContent
          key={projectId}
          projectId={projectId}
          projectTitle={projectTitle}
          queryString={queryString}
          onQueryChange={onQueryChange}
          onReadyChange={setContentReady}
        />
      )}
    </section>
  );
}
