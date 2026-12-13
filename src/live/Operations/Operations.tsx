import {lazy,Suspense,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react';
import {
  ArrowRight,BarChart3,CalendarRange,ClipboardList,Download,FileClock,HardHat,
  Inbox,ListChecks,Map as MapIcon,ShieldCheck,SlidersHorizontal,
} from 'lucide-react';
import {Button} from '@/components/arc/button/button';
import {request} from '../core/http';
import {ReportDetails,ReportExportHistory,reportStateLabel} from './ReportDetails';
import {emptyPeriod,guid,number,reportPeriod,reportReason,type Period,type ReportMetric,type ReportSummary} from './reporting.api';
import {geometry,segmentSet,validArea,validLine,type RouteGeometry,type Segment} from '../Geometry/geometry.api';
import {useResource, type Resource} from '../core/resource';
import {measureHeaderBottom, scrollToPosition, scrollToTarget} from '../core/scrollToTarget';
import {EmptyState,LoadingState,ResourceState,type ResourceErrorMessages} from '../shared/ResourceState/ResourceState';
import {ShortId,StatusPill} from '../shared/RecordMeta/RecordMeta';
import {defectName,formatBytes,formatDateTime,metricLabel,reasonLabel,statusLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import {LifecycleActions,type LifecycleView} from '../Lifecycle/LifecycleActions';
import './Operations.scss';
import '../shared/RecordMeta/Records.scss';

import RouteMap, {type RouteMapStatus} from '../shared/RouteMap/RouteMap';

function lifecycleTone(code?: string, ok?: boolean): 'ok' | 'wait' | 'neutral' {
  if (ok) return 'ok';
  const c = code?.toUpperCase() ?? '';
  if (['CONFIRMED', 'COMPLETED', 'ACTIVE', 'CLOSED'].includes(c)) return 'ok';
  if (['DECLARED', 'PENDING', 'IN_PROGRESS', 'ELIGIBLE'].includes(c)) return 'wait';
  return 'neutral';
}

export function Lifecycle({project, embedded = false}: {project:string; embedded?:boolean}) {
  const path = '/projects/'+project+'/lifecycle';
  const state = useResource(path,signal => request<LifecycleView>(path,{signal}));
  const [updated,setUpdated] = useState<LifecycleView>();
  const [notice,setNotice] = useState('');
  const data = updated ?? state.data;
  const steps = data ? [
    {num: 1, title: 'Hoàn thành thi công', icon: HardHat, status: statusLabel(data.constructionCompletion), tone: lifecycleTone(data.constructionCompletion), sub: data.constructionCompletion?.toUpperCase() === 'CONFIRMED' ? 'Đã xác nhận hoàn thành thi công' : 'Chờ PM trình khai báo & Supervisor xác nhận'},
    {num: 2, title: 'Bảo hành', icon: ShieldCheck, status: data.warrantyRecorded ? 'Đã ghi thời hạn' : 'Chưa ghi thời hạn', tone: lifecycleTone(undefined, data.warrantyRecorded), sub: data.warrantyRecorded ? 'Đã có hồ sơ căn cứ bảo hành' : 'Ghi nhận thời hạn tại Hồ sơ dự án'},
    {num: 3, title: 'Tiếp nhận phản ánh', icon: ClipboardList, status: data.acceptsNewReports ? 'Đang tiếp nhận' : 'Ngừng tiếp nhận', tone: lifecycleTone(undefined, data.acceptsNewReports), sub: data.acceptsNewReports ? 'Cho phép điều phối phản ánh vào dự án' : 'Đã ngừng nhận phản ánh mới'},
    {num: 4, title: 'Đóng vận hành', icon: ListChecks, status: statusLabel(data.operationalClosure), tone: lifecycleTone(data.operationalClosure), sub: `${statusLabel(data.operationalClosureEligibility)} để đóng vận hành`},
  ] : [];

  return <section className="stack supLifecycle">
    {!embedded && <header className="supFeatureTitle">
      <h1>Vòng đời dự án</h1>
      <p>Theo dõi tiến trình 4 giai đoạn từ hoàn thành thi công, bảo hành đến đóng vận hành.</p>
    </header>}
    {notice && <p role="status">{notice}</p>}
    <ResourceState state={state} loading="Đang tải vòng đời dự án…"/>
    {data && <>
      <ol className="lifecycleStepper" aria-label="Bốn giai đoạn vòng đời">
        {steps.map(({num, title, icon: Icon, status, tone, sub}, i) => <li key={title} className={'lifecycleStep is-' + tone}>
          <div className="lifecycleStepTop">
            <span className="lifecycleStepNum">Bước {num}</span>
            <span className="lifecycleStepIcon"><Icon size={18} aria-hidden="true"/></span>
          </div>
          <h2>{title}</h2>
          <StatusPill tone={tone}>{status}</StatusPill>
          {sub && <p>{sub}</p>}
          {i < steps.length - 1 && <ArrowRight size={16} aria-hidden="true" className="lifecycleConnector"/>}
        </li>)}
      </ol>
      <LifecycleActions key={project} data={data} onSaved={(saved,message)=>{setUpdated(saved);setNotice(message);}} reload={()=>{
        setNotice('');
        void request<LifecycleView>(path).then(setUpdated).catch(()=>{setUpdated(undefined);state.retry();});
      }}/>
      <div className="lifecycleTwoCol">
        <section className="panel stack lifecycleSupporting">
          <h2>Điều kiện và nghĩa vụ</h2>
          {data.missingReasons.length ? <ul>{data.missingReasons.map(reason => <li key={reason} title={reason}>{reasonLabel(reason)}</li>)}</ul>
            : <p>Chưa ghi nhận điều kiện còn thiếu.</p>}
          <div className="lifecycleCounts">
            <span><strong>{data.outstandingMandatoryObligationIds.length}</strong> nghĩa vụ bắt buộc còn mở</span>
            {Boolean(data.responsibilities?.length) && <span><strong>{data.responsibilities?.filter(row=>row.currentProjectId===project).length}</strong> nghĩa vụ do dự án phụ trách</span>}
          </div>
          <a className="secondary recordLink" href={'#/'+project+'/duties'}>Xem nghĩa vụ và thời hạn <ArrowRight size={15} aria-hidden="true"/></a>
        </section>
        <section className="panel stack lifecycleSupporting">
          <h2>Lịch sử vòng đời</h2>
          {data.history.length === 0 && !data.actions?.some(row=>row.projectId===project) && <EmptyState title="Chưa có thay đổi vòng đời."/>}
          {data.history.map(row => <article className="lifecycleHistoryRow" key={row.id}>
            <strong>{statusLabel(row.kind)}</strong><p>{formatDateTime(row.recordedAtUtc)}{row.reason && ' · '+row.reason}</p>
          </article>)}
          {data.actions?.filter(row=>row.projectId===project).map(row=><article className="lifecycleHistoryRow" key={row.id}>
            <strong>{statusLabel(row.kind)}</strong><p>{formatDateTime(row.at)}</p>
          </article>)}
        </section>
      </div>
    </>}
  </section>;
}

function metricValue(item: ReportMetric) {
  if (item.value == null) return '—';
  if (item.unit === 'percent') return number.format(item.value)+'%';
  if (item.unit === 'bytes') return formatBytes(item.value);
  const units: Record<string,string> = {m:'m',m2:'m²',m3:'m³','m²':'m²','m³':'m³',mm:'mm',kg:'kg',cm:'cm'};
  return number.format(item.value)+(units[item.unit] ? ' '+units[item.unit] : '');
}

const primaryCodes = ['repairItemsByStatus','defectsByStatus','reportsReceived','surveyTasksByStatus'] as const;
const metricTitle = (item:ReportMetric) => {
  const {status,band} = item.dimensions;
  if (status && !guid.test(status)) return reportStateLabel(status);
  if (band) {
    const positions: Record<string,string> = {FULL:'Toàn mặt đường',TOTAL:'Toàn tuyến',EDGE:'Lề đường',CARRIAGEWAY:'Mặt đường'};
    return positions[band] ?? defectName(band);
  }
  return '';
};

function summarizeRows(rows?: ReportMetric[]) {
  if (!rows?.length) return {headline: '—', unavailable: true, breakdown: [] as {label: string; value: string}[]};
  const valid = rows.filter(r => r.value != null);
  if (!valid.length) return {headline: '—', unavailable: true, breakdown: []};
  if (valid.every(r => r.unit === 'count')) {
    const total = valid.reduce((s, r) => s + (r.value ?? 0), 0);
    const breakdown = valid.map(r => ({label: metricTitle(r) || 'Tổng', value: number.format(r.value!)}));
    return {headline: number.format(total), unavailable: false, breakdown};
  }
  return {headline: metricValue(valid[0]), unavailable: false, breakdown: valid.slice(1).map(r => ({label: metricTitle(r), value: metricValue(r)}))};
}

type SummaryLoadStatus = 'loading' | 'ready' | 'empty' | 'error' | 'forbidden';
const emptySegments: Segment[] = [];
const ILLUSTRATIVE_GEOMETRY_LABEL = 'Hình học minh họa · Hệ tọa độ chưa xác thực';

function isUnverifiedCrsStatus(crsStatus: unknown): boolean {
  if (crsStatus === undefined || crsStatus === null) return false;
  if (typeof crsStatus !== 'string') return true;
  const normalized = crsStatus.trim().toUpperCase();
  return !normalized || normalized !== 'APPROVED';
}

function isIllustrativeReportGeometry(
  data: Awaited<ReturnType<typeof geometry>> | undefined,
  segRoute: RouteGeometry | undefined,
): boolean {
  if (!data) return false;
  const meta = data.routeMetadata;
  if (meta?.isSampleOrCandidate || meta?.metadataConflict || data.sampleOnly === true) {
    return true;
  }
  if (segRoute) {
    if (segRoute.sampleOnly === true || isUnverifiedCrsStatus(segRoute.crsStatus)) {
      return true;
    }
    if (meta && typeof segRoute.sampleOnly === 'boolean' && segRoute.sampleOnly !== meta.sampleOnly) {
      return true;
    }
  }
  return false;
}

function ReportRouteOverview({
  project, secondaryCodes, groups, onOpen, summaryStatus, geomMessages, onMapUsableChange, mapColRef,
}: {
  project: string;
  secondaryCodes: string[];
  groups: Map<string, ReportMetric[]>;
  onOpen: (code: string) => void;
  summaryStatus: SummaryLoadStatus;
  geomMessages: ResourceErrorMessages;
  onMapUsableChange: (usable: boolean) => void;
  mapColRef?: RefObject<HTMLElement | null>;
}) {
  const geomState = useResource('report-geom/'+project, signal => geometry(project, signal));
  const data = geomState.data;
  const setId = data?.sets[0]?.id;
  const routeVersionId = data?.submission.confirmedRouteVersionId;
  const roadSectionId = data?.submission.roadSectionId;
  const hasApplicablePackage = Boolean(data?.routePath && setId && routeVersionId && roadSectionId);
  const segState = useResource(
    hasApplicablePackage ? `report-seg/${project}/${routeVersionId}/${setId}` : '',
    signal => hasApplicablePackage
      ? segmentSet(project, roadSectionId!, routeVersionId!, data!.routePath!, setId!, signal) : Promise.resolve(null),
  );
  const [selectedSeg, setSelectedSeg] = useState('');
  const [mapRenderStatus, setMapRenderStatus] = useState<RouteMapStatus>('loading');
  const initialPackagePending = Boolean(hasApplicablePackage && segState.data === undefined && !segState.error);
  const segments = segState.data?.segments ?? emptySegments;
  const segRoute = segState.data?.route;
  const line = validLine(segRoute?.wgs84Centerline) ? segRoute!.wgs84Centerline : data?.line;
  const canMap = validLine(line) || segments.some(s => validLine(s.wgs84Geometry) || validArea(s.wgs84Geometry));
  const canShowMap = Boolean(canMap && !initialPackagePending);
  const illustrativeGeometry = isIllustrativeReportGeometry(data, segRoute);
  const geometryMode = initialPackagePending
    ? 'loading'
    : canShowMap
      ? (illustrativeGeometry ? 'illustrative' : 'standard')
      : 'empty';
  const mapUsable = Boolean(canShowMap && !geomState.error && mapRenderStatus === 'ready');

  useEffect(() => {
    onMapUsableChange(mapUsable);
    return () => onMapUsableChange(false);
  }, [mapUsable, onMapUsableChange]);

  return <div className="reportRouteSplit">
    <section className="panel stack reportSecondaryCol" data-summary-status={summaryStatus}>
      <h2>Chỉ số chi tiết bổ sung</h2>
      {summaryStatus === 'loading' && (
        <p className="reportSecondaryState" data-state="loading">Đang tải chỉ số chi tiết bổ sung…</p>
      )}
      {summaryStatus === 'error' && (
        <p className="reportSecondaryState" data-state="error">Chưa tải được chỉ số bổ sung.</p>
      )}
      {summaryStatus === 'forbidden' && (
        <p className="reportSecondaryState" data-state="forbidden">Chưa có quyền xem chỉ số bổ sung.</p>
      )}
      {(summaryStatus === 'empty' || (summaryStatus === 'ready' && !secondaryCodes.length)) && (
        <EmptyState title="Không có chỉ số bổ sung."/>
      )}
      {summaryStatus === 'ready' && secondaryCodes.length > 0 && <div className="reportSecondaryList">
        {secondaryCodes.map(code => {
          const rows = groups.get(code) ?? [];
          return <div key={code} className="reportSecCard">
            <div className="reportSecHead">
              <h3>{metricLabel(code)}</h3>
              <button type="button" className="reportTextBtn" onClick={() => onOpen(code)}>Đối chiếu</button>
            </div>
            <ul>{rows.slice(0, 5).map((row, idx) => <li key={idx}>
              <span>{row.dimensions.status && guid.test(row.dimensions.status)
                ? <ShortId value={row.dimensions.status} label="mã đoạn" compact/>
                : metricTitle(row) || 'Tổng hợp'}</span>
              <strong className={row.value == null ? 'isMuted' : ''}>{metricValue(row)}</strong>
            </li>)}</ul>
            {rows.length > 5 && <details><summary>Xem thêm {rows.length - 5} dòng</summary>
              <ul>{rows.slice(5).map((row, idx) => <li key={idx}>
                <span>{row.dimensions.status && guid.test(row.dimensions.status)
                  ? <ShortId value={row.dimensions.status} label="mã đoạn" compact/>
                  : metricTitle(row) || 'Tổng hợp'}</span>
                <strong className={row.value == null ? 'isMuted' : ''}>{metricValue(row)}</strong>
              </li>)}</ul>
            </details>}
          </div>;
        })}
      </div>}
    </section>
    <section
      ref={mapColRef}
      className="panel stack reportRouteMapCol"
      data-report-geometry-mode={geometryMode}
    >
      <div className="reportRouteMapHead">
        <h2><MapIcon size={18} aria-hidden="true"/>Phân bố tuyến &amp; đoạn dự án</h2>
        {canShowMap && illustrativeGeometry && (
          <span className="reportMapIllustrativeBadge" role="status" data-report-illustrative-badge="true">
            {ILLUSTRATIVE_GEOMETRY_LABEL}
          </span>
        )}
      </div>
      <ResourceState state={geomState} loading="Đang tải hình học tuyến…" messages={geomMessages}/>
      {initialPackagePending && <LoadingState label="Đang tải dữ liệu tuyến và đoạn…"/>}
      {canShowMap ? <RouteMap project={project} line={line} segments={segments} selected={selectedSeg} onSelect={setSelectedSeg} onStatusChange={setMapRenderStatus} compactSurfacePanLabel/>
        : !initialPackagePending && geomState.data !== undefined && !geomState.error && <EmptyState title="Dự án chưa có dữ liệu tọa độ WGS84 để hiển thị bản đồ."/>}
    </section>
  </div>;
}

function isoDaysAgo(days: number) {
  const now = new Date(Date.now() + 7 * 3600_000);
  const start = new Date(now.getTime() - days * 86400_000);
  return {from: start.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10)};
}

type ReportTab = 'summary' | 'comparison' | 'exports';
const VALID_REPORT_TABS: ReportTab[] = ['summary', 'comparison', 'exports'];

function readReportTab(raw: string | null): ReportTab {
  return raw && VALID_REPORT_TABS.includes(raw as ReportTab) ? (raw as ReportTab) : 'summary';
}

export function Reports({
  project,
  queryString = '',
  onQueryChange,
}: {
  project: string;
  queryString?: string;
  onQueryChange?: (query: string) => void;
}) {
  const initialParams = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const [period,setPeriodState] = useState<Period>(() => ({
    from: initialParams.get('from') ?? '',
    to: initialParams.get('to') ?? '',
  }));
  const [fromInput,setFromInput] = useState(() => initialParams.get('from') ?? '');
  const [toInput,setToInput] = useState(() => initialParams.get('to') ?? '');
  const [error,setError] = useState('');
  const [tab,setTabState] = useState<ReportTab>(() => readReportTab(initialParams.get('tab')));
  const [detail,setDetailState] = useState<string>(() => initialParams.get('metric') || 'timeline');
  const firstDay = useRef<HTMLInputElement>(null);
  const comparison = useRef<HTMLHeadingElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const cancelJump = useRef<(() => void) | null>(null);
  const pendingTokenRef = useRef(0);
  const heldHeightCleanup = useRef<(() => void) | null>(null);
  const cancelShrinkRef = useRef<(() => void) | null>(null);
  const awaitingSwapRef = useRef(false);
  const settleHeldAfterLoadRef = useRef(false);
  const [jumpSeq, setJumpSeq] = useState(0);
  const [settledDetailKey, setSettledDetailKey] = useState('');
  const [exportsReadyKey, setExportsReadyKey] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(queryString);
    const nextFrom = params.get('from') ?? '';
    const nextTo = params.get('to') ?? '';
    setPeriodState({from: nextFrom, to: nextTo});
    setFromInput(nextFrom);
    setToInput(nextTo);
    setTabState(readReportTab(params.get('tab')));
    setDetailState(params.get('metric') || 'timeline');
  }, [queryString]);

  function syncReportUrl(nextTab: ReportTab, nextDetail: string, nextPeriod: Period) {
    const params = new URLSearchParams();
    if (nextTab !== 'summary') params.set('tab', nextTab);
    if (nextDetail && nextDetail !== 'timeline') params.set('metric', nextDetail);
    if (nextPeriod.from && nextPeriod.to) {
      params.set('from', nextPeriod.from);
      params.set('to', nextPeriod.to);
    }
    onQueryChange?.(params.toString());
  }

  function setPeriod(next: Period) {
    setPeriodState(next);
    syncReportUrl(tab, detail, next);
  }

  function measureSectionNaturalHeight(section: HTMLElement): number {
    const sectionRect = section.getBoundingClientRect();
    const lastChild = section.lastElementChild as HTMLElement | null;
    const paddingBottom = parseFloat(getComputedStyle(section).paddingBottom) || 0;
    return lastChild
      ? Math.ceil(lastChild.getBoundingClientRect().bottom - sectionRect.top + paddingBottom)
      : 0;
  }

  function measureNaturalMaxScroll(section: HTMLElement): number {
    const naturalHeight = measureSectionNaturalHeight(section);
    const sectionRect = section.getBoundingClientRect();
    const sectionTopInDoc = window.scrollY + sectionRect.top;
    const sectionBottomInDoc = window.scrollY + sectionRect.bottom;
    const trailingAfterSection = Math.max(0, document.documentElement.scrollHeight - sectionBottomInDoc);
    const naturalDocHeight = Math.ceil(sectionTopInDoc + naturalHeight + trailingAfterSection);
    return Math.max(0, naturalDocHeight - window.innerHeight);
  }

  function stopShrink() {
    cancelShrinkRef.current?.();
    cancelShrinkRef.current = null;
  }

  function releaseHeldHeight() {
    stopShrink();
    awaitingSwapRef.current = false;
    heldHeightCleanup.current?.();
    heldHeightCleanup.current = null;
  }

  function syncHeldHeight() {
    const section = sectionRef.current;
    if (!section || !heldHeightCleanup.current || awaitingSwapRef.current) return;
    const naturalHeight = measureSectionNaturalHeight(section);
    const sectionRect = section.getBoundingClientRect();
    const sectionTopInDoc = window.scrollY + sectionRect.top;
    const sectionBottomInDoc = window.scrollY + sectionRect.bottom;
    const trailingAfterSection = Math.max(0, document.documentElement.scrollHeight - sectionBottomInDoc);
    const neededHeight = Math.ceil(window.scrollY + window.innerHeight - sectionTopInDoc - trailingAfterSection);
    if (neededHeight <= naturalHeight + 1 || window.scrollY <= 0) {
      releaseHeldHeight();
      return;
    }
    const currentMin = parseFloat(section.style.minHeight) || Infinity;
    const nextMin = Math.min(currentMin, neededHeight);
    section.style.minHeight = `${Math.max(naturalHeight, Math.ceil(nextMin))}px`;
  }

  function holdHeightForTabSwap() {
    const section = sectionRef.current;
    if (!section || window.scrollY <= 0) return;
    awaitingSwapRef.current = true;
    // Keep the currently held height intact across consecutive tab swaps so releasing it
    // never clamps scrollY before the next tab panel commits.
    if (heldHeightCleanup.current) return;
    const sectionRect = section.getBoundingClientRect();
    const sectionTopInDoc = window.scrollY + sectionRect.top;
    const sectionBottomInDoc = window.scrollY + sectionRect.bottom;
    const trailingAfterSection = Math.max(0, document.documentElement.scrollHeight - sectionBottomInDoc);
    const needed = Math.ceil(window.scrollY + window.innerHeight - sectionTopInDoc - trailingAfterSection);
    section.style.minHeight = `${Math.max(Math.ceil(sectionRect.height), needed)}px`;
    section.style.alignContent = 'start';

    const onScroll = () => syncHeldHeight();
    window.addEventListener('scroll', onScroll, {passive: true});
    const observer = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => syncHeldHeight())
      : null;
    const panel = section.lastElementChild;
    if (observer && panel) observer.observe(panel);
    const mutObserver = new MutationObserver(() => {
      if (observer) {
        observer.disconnect();
        const latestPanel = section.lastElementChild;
        if (latestPanel) observer.observe(latestPanel);
      }
      syncHeldHeight();
    });
    mutObserver.observe(section, {childList: true});

    heldHeightCleanup.current = () => {
      window.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      mutObserver.disconnect();
      section.style.minHeight = '';
      section.style.alignContent = '';
    };
  }

  function setTab(next: ReportTab) {
    pendingTokenRef.current += 1;
    settleHeldAfterLoadRef.current = false;
    stopShrink();
    cancelJump.current?.();
    cancelJump.current = null;
    if (next !== tab) {
      holdHeightForTabSwap();
    }
    setTabState(next);
    syncReportUrl(next, detail, period);
  }

  function setDetail(next: string) {
    stopShrink();
    // If height is currently held (e.g. user changed metric during a slow load or settle),
    // keep settling active so the newly selected metric's real height cleans up minHeight.
    settleHeldAfterLoadRef.current = Boolean(heldHeightCleanup.current);
    setDetailState(next);
    syncReportUrl(tab, next, period);
  }

  const query = reportPeriod(period);
  const path = '/projects/'+project+'/reports/summary'+(query.size?'?'+query:'');
  const [retrySeq, setRetrySeq] = useState(0);
  const summaryRequestToken = `${path}|${retrySeq}`;
  const state = useResource(path,async signal=>{
    const summary = await request<ReportSummary>(path,{signal});
    if (summary.projectId!==project) throw Error('Báo cáo không khớp với dự án đang mở.');
    return summary;
  });
  const [mapUsable, setMapUsable] = useState(false);
  const mapColRef = useRef<HTMLElement>(null);
  const mapAnchorRef = useRef<{
    el: HTMLElement;
    viewportTop: number;
    scrollYAtArm: number;
    requestToken: string;
  } | null>(null);

  const summaryStatus: SummaryLoadStatus = state.error
    ? (state.statusCode === 403 ? 'forbidden' : 'error')
    : state.data === undefined
      ? 'loading'
      : state.data.metrics.length === 0
        ? 'empty'
        : 'ready';
  const summaryHasMetrics = summaryStatus === 'ready';
  const mapVisibleAndUsable = tab === 'summary' && mapUsable;

  const summaryMessages = useMemo<ResourceErrorMessages>(() => ({
    403: {
      title: 'Bạn chưa được cấp quyền xem báo cáo tổng hợp',
      description: mapVisibleAndUsable
        ? 'Tài khoản hiện tại không có quyền xem báo cáo tổng hợp của dự án này. Bạn vẫn có thể xem bản đồ tuyến bên dưới.'
        : 'Tài khoản hiện tại không có quyền xem báo cáo tổng hợp của dự án này.',
    },
  }), [mapVisibleAndUsable]);

  const geomMessages = useMemo<ResourceErrorMessages>(() => ({
    403: {
      title: 'Bạn chưa được cấp quyền xem bản đồ tuyến',
      description: summaryHasMetrics
        ? 'Tài khoản hiện tại không có quyền xem bản đồ tuyến của dự án này. Bạn vẫn có thể xem các chỉ số báo cáo bên cạnh.'
        : 'Tài khoản hiện tại không có quyền xem bản đồ tuyến của dự án này.',
    },
  }), [summaryHasMetrics]);

  const summaryStatusWrapRef = useRef<HTMLDivElement>(null);
  const firstKpiBtnRef = useRef<HTMLButtonElement>(null);
  const retryFocusOwnedRef = useRef(false);
  const retryPendingRef = useRef(false);
  const summaryRetryFnRef = useRef(state.retry);
  summaryRetryFnRef.current = state.retry;

  const handleSummaryRetry = useCallback(() => {
    mapAnchorRef.current = null;
    setRetrySeq(seq => seq + 1);
    const active = document.activeElement;
    retryFocusOwnedRef.current = Boolean(
      active instanceof HTMLElement && summaryStatusWrapRef.current?.contains(active),
    );
    retryPendingRef.current = true;
    summaryRetryFnRef.current();
  }, []);

  const summaryStateWithRetry = useMemo<Resource<ReportSummary>>(
    () => ({...state, retry: handleSummaryRetry}),
    [state.data, state.error, state.statusCode, handleSummaryRetry],
  );

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (!retryFocusOwnedRef.current) return;
      const target = event.target as Node | null;
      if (target && !summaryStatusWrapRef.current?.contains(target)) {
        retryFocusOwnedRef.current = false;
      }
    };
    document.addEventListener('focusin', onFocusIn, true);
    return () => document.removeEventListener('focusin', onFocusIn, true);
  }, []);

  useLayoutEffect(() => {
    if (!retryPendingRef.current) return;
    if (summaryStatus === 'loading') {
      if (retryFocusOwnedRef.current) {
        summaryStatusWrapRef.current?.focus({preventScroll: true});
      }
      return;
    }
    retryPendingRef.current = false;
    if (!retryFocusOwnedRef.current) return;
    const active = document.activeElement;
    const stillInAnchorOrLost = !active || active === document.body || Boolean(summaryStatusWrapRef.current?.contains(active));
    retryFocusOwnedRef.current = false;
    if (!stillInAnchorOrLost) return;
    if (summaryStatus === 'error') {
      const retryButton = summaryStatusWrapRef.current?.querySelector<HTMLButtonElement>('.resourceRetry');
      (retryButton ?? summaryStatusWrapRef.current)?.focus({preventScroll: true});
    } else if (summaryStatus === 'ready') {
      if (tab === 'summary' && firstKpiBtnRef.current) {
        firstKpiBtnRef.current.focus({preventScroll: true});
      } else if (tab === 'comparison' && comparison.current) {
        comparison.current.focus({preventScroll: true});
      }
    } else {
      summaryStatusWrapRef.current?.focus({preventScroll: true});
    }
  }, [summaryStatus, tab]);

  // R1-B2: Guarded pre-paint viewport anchor for real map interactions on Tổng hợp while summary is loading.
  // Native scroll anchoring remains primary; JS only intervenes once if residual viewport drift exceeds 1px.
  useEffect(() => {
    mapAnchorRef.current = null;
  }, [summaryRequestToken, tab]);

  useEffect(() => {
    if (tab !== 'summary' || summaryStatus !== 'loading') return;

    const disarm = () => { mapAnchorRef.current = null; };
    const resolveControl = (node: EventTarget | null): HTMLElement | null => {
      const mapCol = mapColRef.current;
      if (!mapCol || !(node instanceof Element) || !mapCol.contains(node)) return null;
      const control = node.closest<HTMLElement>('button, a, input, select, textarea, [role="button"], [tabindex], canvas');
      return control && mapCol.contains(control) ? control : (node instanceof HTMLElement ? node : null);
    };
    const armFromControl = (el: HTMLElement | null) => {
      if (!el || !el.isConnected) return;
      const rect = el.getBoundingClientRect();
      const headerBottom = measureHeaderBottom();
      const visibleBeforeCommit = rect.width > 0 && rect.height > 0 && rect.bottom > headerBottom && rect.top < window.innerHeight;
      if (!visibleBeforeCommit) {
        mapAnchorRef.current = null;
        return;
      }
      mapAnchorRef.current = {
        el,
        viewportTop: rect.top,
        scrollYAtArm: window.scrollY,
        requestToken: summaryRequestToken,
      };
    };

    const onPointerDown = (event: PointerEvent) => {
      const mapCol = mapColRef.current;
      if (!mapCol || !(event.target instanceof Node) || !mapCol.contains(event.target)) {
        disarm();
        return;
      }
      if (!event.isTrusted || event.pointerType === 'touch') return;
      armFromControl(resolveControl(event.target));
    };
    const onClick = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      const control = resolveControl(event.target);
      if (control) armFromControl(control);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const inMap = Boolean(target && mapColRef.current?.contains(target));
      if (inMap && (event.key === 'Enter' || event.key === ' ')) {
        if (event.isTrusted) armFromControl(resolveControl(target));
        return;
      }
      const isScrollKey = event.key === 'PageUp' || event.key === 'PageDown'
        || event.key === 'Home' || event.key === 'End'
        || event.key === 'ArrowUp' || event.key === 'ArrowDown'
        || (event.key === ' ' && !(target?.closest('button, input, select, textarea, [role="button"]')));
      if (isScrollKey) disarm();
    };
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) > 0) disarm();
    };
    const onScroll = () => {
      const anchor = mapAnchorRef.current;
      if (anchor && Math.abs(window.scrollY - anchor.scrollYAtArm) > 1) disarm();
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!mapAnchorRef.current) return;
      const target = event.target instanceof Node ? event.target : null;
      if (!target || !mapColRef.current?.contains(target)) disarm();
    };
    const onFocusOut = (event: FocusEvent) => {
      if (!mapAnchorRef.current) return;
      const next = event.relatedTarget instanceof Node ? event.relatedTarget : null;
      if (!next || !mapColRef.current?.contains(next)) disarm();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') disarm();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('wheel', onWheel, {capture: true, passive: true});
    window.addEventListener('scroll', onScroll, {passive: true});
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', disarm);
    window.addEventListener('popstate', disarm);
    window.addEventListener('hashchange', disarm);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', disarm);
      window.removeEventListener('popstate', disarm);
      window.removeEventListener('hashchange', disarm);
    };
  }, [tab, summaryStatus, summaryRequestToken]);

  useLayoutEffect(() => {
    if (summaryStatus === 'loading') return;
    const anchor = mapAnchorRef.current;
    mapAnchorRef.current = null;
    if (!anchor || tab !== 'summary') return;
    if (anchor.requestToken !== summaryRequestToken) return;
    if (document.visibilityState === 'hidden') return;
    const mapCol = mapColRef.current;
    if (!mapCol || !anchor.el.isConnected || !mapCol.contains(anchor.el)) return;

    const residual = anchor.el.getBoundingClientRect().top - anchor.viewportTop;
    if (Math.abs(residual) <= 1) return;

    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = window.scrollY + residual;
    const clampedY = Math.max(0, Math.min(maxScroll, targetY));
    if (Math.abs(clampedY - window.scrollY) <= 0.5) return;

    window.scrollTo({top: clampedY, behavior: 'instant' as ScrollBehavior});
  }, [summaryStatus, summaryRequestToken, tab]);

  const {groups, allCodes, secondaryCodes} = useMemo(() => {
    const map = new Map<string,ReportMetric[]>();
    for (const metric of state.data?.metrics ?? []) {
      const rows = map.get(metric.code) ?? [];
      rows.push(metric);
      map.set(metric.code,rows);
    }
    const ordered = [...new Set([...primaryCodes, ...map.keys()])].filter(code => map.has(code));
    const secondary = ordered.filter(c => !(primaryCodes as readonly string[]).includes(c));
    return {groups: map, allCodes: ordered, secondaryCodes: secondary};
  }, [state.data]);

  useEffect(() => () => {
    pendingTokenRef.current += 1;
    settleHeldAfterLoadRef.current = false;
    cancelJump.current?.();
    cancelJump.current = null;
    releaseHeldHeight();
  }, [project]);

  useLayoutEffect(() => {
    awaitingSwapRef.current = false;
    if (heldHeightCleanup.current) {
      syncHeldHeight();
    }
  }, [tab]);

  useLayoutEffect(() => {
    if (!jumpSeq) return;
    const target = comparison.current;
    const section = sectionRef.current;
    if (!target) {
      syncHeldHeight();
      return;
    }
    syncHeldHeight();
    if (!document.activeElement || document.activeElement === document.body || !section?.contains(document.activeElement)) {
      target.focus({preventScroll: true});
    }
    cancelJump.current = scrollToTarget(target, {
      onComplete: syncHeldHeight,
      onCancel: syncHeldHeight,
    });
  }, [jumpSeq]);

  function computeComparisonDestination() {
    const section = sectionRef.current;
    const tabs = tabsRef.current;
    const headerBottom = measureHeaderBottom();
    const safeTop = headerBottom + 16;
    if (!section || !tabs) return {headerBottom, safeTop, panelViewportTop: safeTop, targetY: 0};
    const rowGap = parseFloat(getComputedStyle(section).rowGap) || 0;
    const panelViewportTop = tabs.getBoundingClientRect().bottom + rowGap;
    const panelDocTop = window.scrollY + panelViewportTop;
    const targetY = Math.max(0, Math.round(panelDocTop - headerBottom));
    return {headerBottom, safeTop, panelViewportTop, targetY};
  }

  const handleComparisonSettled = useCallback((key: string) => {
    setSettledDetailKey(prev => prev === key ? prev : key);
    if (!settleHeldAfterLoadRef.current) return;
    settleHeldAfterLoadRef.current = false;
    stopShrink();
    const section = sectionRef.current;
    if (!section || !heldHeightCleanup.current) return;

    const naturalHeight = measureSectionNaturalHeight(section);
    const currentMin = parseFloat(section.style.minHeight) || 0;
    const naturalMaxScroll = measureNaturalMaxScroll(section);

    if (window.scrollY <= naturalMaxScroll + 1 || currentMin <= naturalHeight + 1) {
      releaseHeldHeight();
      return;
    }

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      releaseHeldHeight();
      return;
    }

    // Reclaim phantom minHeight smoothly without stealing focus or cancelling on Tab/wheel.
    // Interpolating minHeight down by scrollDelta eases scrollY smoothly into naturalMaxScroll
    // (<= 55px/frame at normal cadence), then clears minHeight cleanly with 0px jump.
    const startMin = currentMin;
    const scrollDelta = Math.max(0, window.scrollY - naturalMaxScroll);
    const targetMin = Math.max(naturalHeight, startMin - scrollDelta);
    const duration = Math.min(400, Math.max(240, Math.round(scrollDelta * 0.65)));
    let lastTime = performance.now();
    let elapsed = 0;
    let rafId = 0;
    let stopped = false;

    const cancel = () => {
      if (stopped) return;
      stopped = true;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (cancelShrinkRef.current === cancel) cancelShrinkRef.current = null;
    };
    cancelShrinkRef.current = cancel;

    const step = (now: number) => {
      if (stopped) return;
      if (!heldHeightCleanup.current || !sectionRef.current) {
        cancel();
        return;
      }
      const latestNatural = measureSectionNaturalHeight(section);
      const latestNaturalMax = measureNaturalMaxScroll(section);
      if (window.scrollY <= latestNaturalMax + 1) {
        cancel();
        releaseHeldHeight();
        return;
      }

      elapsed += Math.min(Math.max(0, now - lastTime), 24);
      lastTime = now;
      const progress = Math.min(1, elapsed / duration);
      const eased = progress < 0.5
        ? 4 * progress * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 3) / 2;

      const animatedMin = Math.round(startMin - (startMin - targetMin) * eased);
      const sectionRect = section.getBoundingClientRect();
      const sectionTopInDoc = window.scrollY + sectionRect.top;
      const sectionBottomInDoc = window.scrollY + sectionRect.bottom;
      const trailingAfterSection = Math.max(0, document.documentElement.scrollHeight - sectionBottomInDoc);
      const neededForCurrentScroll = Math.ceil(window.scrollY + window.innerHeight - sectionTopInDoc - trailingAfterSection);
      const nextMin = Math.max(latestNatural, Math.min(animatedMin, neededForCurrentScroll));

      if (progress >= 1 || nextMin <= latestNatural + 1) {
        cancel();
        releaseHeldHeight();
        return;
      }

      section.style.minHeight = `${nextMin}px`;
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  }, []);

  function openDetail(code:string) {
    pendingTokenRef.current += 1;
    settleHeldAfterLoadRef.current = false;
    stopShrink();
    const token = pendingTokenRef.current;
    cancelJump.current?.();
    cancelJump.current = null;

    const commitComparison = (holdHeight: boolean) => {
      if (token !== pendingTokenRef.current) return;
      if (holdHeight && window.scrollY > 0) {
        settleHeldAfterLoadRef.current = true;
        holdHeightForTabSwap();
      }
      setTabState('comparison');
      setDetailState(code);
      syncReportUrl('comparison', code, period);
      setJumpSeq(value => value + 1);
    };

    if (tab === 'comparison') {
      commitComparison(false);
      return;
    }

    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Reduced motion: at most one intentional placement into Comparison without fake minHeight spacer.
      releaseHeldHeight();
      commitComparison(false);
      return;
    }

    const {headerBottom, panelViewportTop, targetY} = computeComparisonDestination();
    // Panel top sits ~20-25px above the heading inside .reportComparison; when panelViewportTop
    // is already near/below headerBottom and well above the viewport bottom, the heading & Chỉ số
    // band will render cleanly visible under the header without needing Phase 1 scroll.
    const destinationVisible = panelViewportTop >= headerBottom - 16 && panelViewportTop <= window.innerHeight - 120;

    if (destinationVisible) {
      // Destination heading & Chỉ số band are already visible under the header:
      // commit immediately, hold height only while loading, then smoothly settle to natural height.
      commitComparison(true);
      return;
    }

    // Two-phase transition (normal motion): scroll on current Summary content until the
    // destination band is in view, then swap to Comparison; any user cancel stays on Summary.
    const activeTrigger = document.activeElement;
    cancelJump.current = scrollToPosition(targetY, {
      ignoreFocusEl: activeTrigger,
      onComplete: () => {
        if (token === pendingTokenRef.current) {
          commitComparison(true);
        }
      },
      onCancel: () => {
        if (token === pendingTokenRef.current) {
          pendingTokenRef.current += 1;
        }
      },
    });
  }

  function applyQuick(days: number | null) {
    setError('');
    if (days === null) { setFromInput(''); setToInput(''); setPeriod(emptyPeriod); return; }
    const range = isoDaysAgo(days);
    setFromInput(range.from);
    setToInput(range.to);
    setPeriod(range);
  }

  const activityHref = useMemo(() => {
    const params = new URLSearchParams();
    if (detail && detail !== 'timeline') params.set('metric', detail);
    if (period.from && period.to) {
      params.set('from', period.from);
      params.set('to', period.to);
    }
    const qs = params.toString();
    return workspaceHref(project, 'activity') + (qs ? '?' + qs : '');
  }, [project, detail, period]);

  const detailKey = `${project}/${query}/${detail}`;
  const exportsScope = `${project}|${queryString}`;
  const onDetailSettled = useCallback(() => handleComparisonSettled(detailKey), [handleComparisonSettled, detailKey]);
  const handleExportsReady = useCallback((ready: boolean) => {
    setExportsReadyKey(prev => ready ? exportsScope : (prev === exportsScope ? '' : prev));
  }, [exportsScope]);
  const summaryReady = state.data !== undefined || Boolean(state.error);
  const routeReady = tab === 'exports'
    ? exportsReadyKey === exportsScope
    : summaryReady && (tab !== 'comparison' || !detail || settledDetailKey === detailKey);

  const verifiedBytes = groups.get('verifiedSourceBytes')?.[0]?.value;
  const acceptanceRate = groups.get('repairAcceptanceRate')?.[0];

  return <section className="stack supReports" ref={sectionRef} data-route-ready={routeReady ? 'true' : 'false'}>
    <header className="reportPageHead">
      <div className="supFeatureTitle">
        <h1>Báo cáo dự án</h1>
      </div>
      <a className="secondary reportSystemLink" href={workspaceHref(project, 'system')}>
        <SlidersHorizontal size={15} aria-hidden="true"/>Danh mục &amp; Lưu giữ
      </a>
    </header>

    <form className="panel reportFilterBar" aria-label="Lọc kỳ báo cáo" onSubmit={event => {
      event.preventDefault();
      if (Boolean(fromInput)!==Boolean(toInput)) {setError('Chọn cả ngày bắt đầu và ngày kết thúc.');return;}
      if (fromInput && toInput && fromInput>toInput) {setError('Ngày kết thúc phải từ ngày bắt đầu trở đi.');return;}
      setError('');
      setPeriod({from: fromInput, to: toInput});
    }}>
      <div className="reportFilterInputs">
        <CalendarRange size={19} className="reportFilterIcon" aria-hidden="true"/>
        <label>Từ ngày<input name="from" type="date" lang="vi-VN" ref={firstDay} value={fromInput}
          aria-invalid={Boolean(error)} onChange={e => { setFromInput(e.target.value); setError(''); }}/></label>
        <label>Đến ngày<input name="to" type="date" lang="vi-VN" value={toInput}
          aria-invalid={Boolean(error)} onChange={e => { setToInput(e.target.value); setError(''); }}/></label>
        <Button variant="primary" size="sm" type="submit">Lọc báo cáo</Button>
        <Button type="button" variant="secondary" size="sm" onClick={()=>{applyQuick(null); firstDay.current?.focus();}}>Đặt lại bộ lọc</Button>
      </div>
      <div className="reportQuickPresets" role="group" aria-label="Chọn nhanh khoảng thời gian">
        <button type="button" onClick={() => applyQuick(7)}>7 ngày</button>
        <button type="button" onClick={() => applyQuick(30)}>30 ngày</button>
        <button type="button" onClick={() => applyQuick(null)}>Toàn kỳ</button>
      </div>
      {error && <p className="reportFilterError" role="alert">{error}</p>}
    </form>

    {period.from && <p className="recordFacts">Kỳ báo cáo từ {period.from.split('-').reverse().join('/')} đến {period.to.split('-').reverse().join('/')} · giờ Việt Nam</p>}

    {/* Tầng 2: 3 tab rõ ràng: Tổng hợp · Đối chiếu · Tệp đã xuất */}
    <div className="reportTabs" ref={tabsRef} role="tablist" aria-label="Nội dung báo cáo">
      <button type="button" role="tab" aria-selected={tab === 'summary'} className={tab === 'summary' ? 'isActive' : ''}
        onClick={() => setTab('summary')}>
        <MapIcon size={15} aria-hidden="true"/>Tổng hợp
      </button>
      <button type="button" role="tab" aria-selected={tab === 'comparison'} className={tab === 'comparison' ? 'isActive' : ''}
        onClick={() => setTab('comparison')}>
        <BarChart3 size={15} aria-hidden="true"/>Đối chiếu
      </button>
      <button type="button" role="tab" aria-selected={tab === 'exports'} className={tab === 'exports' ? 'isActive' : ''}
        onClick={() => setTab('exports')}>
        <Download size={15} aria-hidden="true"/>Tệp đã xuất
      </button>
    </div>

    {tab === 'comparison' && <div ref={summaryStatusWrapRef} tabIndex={-1} className="reportSummaryStatusWrap" data-testid="report-summary-status-wrap" data-summary-status={summaryStatus}>
      <ResourceState state={summaryStateWithRetry} loading="Đang tổng hợp báo cáo…" messages={summaryMessages}/>
      {state.data?.metrics.length === 0 && <EmptyState title="Chưa có chỉ số cho kỳ này.">Thử chọn khoảng thời gian khác.</EmptyState>}
    </div>}

    {tab === 'summary' && <div className="stack" role="tabpanel" aria-label="Tổng hợp báo cáo">
      <div
        ref={summaryStatusWrapRef}
        tabIndex={-1}
        className="reportSummaryBand"
        data-testid="report-summary-status-wrap"
        data-summary-status={summaryStatus}
      >
        {summaryStatus === 'loading' && <>
          <p className="recordFacts reportSummaryLoadingLine" role="status" aria-live="polite" aria-busy="true">
            Đang tổng hợp báo cáo…
          </p>
          <div className="reportKpi4" aria-hidden="true">
            {primaryCodes.map(code => (
              <div key={code} className="reportKpiSkeleton">
                <span className="reportKpiLabel reportKpiSkelLabel">&nbsp;</span>
                <strong className="reportKpiSkelValue">&nbsp;</strong>
                <span className="reportKpiSub reportKpiSkelSub">&nbsp;</span>
              </div>
            ))}
          </div>
        </>}
        {(summaryStatus === 'error' || summaryStatus === 'forbidden') && (
          <ResourceState state={summaryStateWithRetry} messages={summaryMessages}/>
        )}
        {summaryStatus === 'empty' && <>
          {state.data && <p className="recordFacts">Cập nhật lúc {formatDateTime(state.data.readAt)}</p>}
          <div className="panel reportSummaryEmpty">
            <span className="reportSummaryEmptyIcon" aria-hidden="true"><Inbox size={20}/></span>
            <div className="reportSummaryEmptyCopy">
              <h3>Chưa có chỉ số cho kỳ này.</h3>
              <p>Thử chọn khoảng thời gian khác.</p>
            </div>
          </div>
        </>}
        {summaryStatus === 'ready' && state.data && <>
          <p className="recordFacts">Cập nhật lúc {formatDateTime(state.data.readAt)}</p>
          <div className="reportKpi4">
            {primaryCodes.map((code, idx) => {
              const rows = groups.get(code);
              const sum = summarizeRows(rows);
              const extraNote = code === 'repairItemsByStatus' && acceptanceRate?.value != null
                ? `Tỷ lệ nghiệm thu: ${number.format(acceptanceRate.value)}%`
                : code === 'surveyTasksByStatus' && verifiedBytes != null
                ? `Nguồn xác minh: ${formatBytes(verifiedBytes)}`
                : code === 'defectsByStatus' && groups.get('matchedDistinctDefects')?.[0]?.value != null
                ? `Đã đối chiếu: ${number.format(groups.get('matchedDistinctDefects')![0].value!)}`
                : sum.breakdown.slice(0, 2).map(b => `${b.label}: ${b.value}`).join(' · ');
              return <button key={code} ref={idx === 0 ? firstKpiBtnRef : undefined} type="button" className="reportKpiCard"
                aria-label={'Đối chiếu ' + metricLabel(code)} aria-controls="report-comparison"
                onClick={() => openDetail(code)}>
                <span className="reportKpiLabel">{metricLabel(code)}</span>
                <strong className={sum.unavailable ? 'isUnavailable' : ''}>{sum.headline}</strong>
                <span className="reportKpiSub">{extraNote || 'Bấm để xem đối chiếu chi tiết'}</span>
              </button>;
            })}
          </div>
          {state.data.warnings.length>0 && <details className="recordCard reportWarnings"><summary>Lưu ý dữ liệu ({state.data.warnings.length})</summary>
            <ul>{state.data.warnings.map(warning => <li key={warning} title={warning}>{reportReason(warning)}</li>)}</ul>
          </details>}
        </>}
      </div>
      <ReportRouteOverview
        project={project}
        secondaryCodes={secondaryCodes}
        groups={groups}
        onOpen={openDetail}
        summaryStatus={summaryStatus}
        geomMessages={geomMessages}
        onMapUsableChange={setMapUsable}
        mapColRef={mapColRef}
      />
    </div>}

    {tab === 'comparison' && <section className="panel stack reportComparison" id="report-comparison" data-scroll-anchor="report-comparison" role="tabpanel" aria-label="Đối chiếu báo cáo">
      <div className="reportComparisonHead">
        <h2 ref={comparison} tabIndex={-1}>Đối chiếu chi tiết</h2>
        <div className="recordActions">
          <label className="reportMetricSelect">
            <span>Chỉ số</span>
            <select aria-label="Chỉ số" value={detail === 'timeline' ? '' : detail ?? ''} onChange={event => setDetail(event.target.value || 'timeline')}>
              <option value="">Chọn chỉ số cần đối chiếu</option>
              {allCodes.map(code => <option key={code} value={code}>{metricLabel(code)}</option>)}
            </select>
          </label>
          <button type="button" className="secondary reportHistory" aria-pressed={detail==='timeline'} onClick={() => setDetail('timeline')}>
            <FileClock size={16} aria-hidden="true"/>Lịch sử dự án
          </button>
          <a className="secondary recordLink" href={activityHref} data-scroll-focus="true">
            <FileClock size={15} aria-hidden="true"/>Mở Nhật ký theo chỉ số &amp; ngày
          </a>
        </div>
      </div>
      {detail && <ReportDetails key={detailKey} project={project} query={query} detail={detail} onSettled={onDetailSettled}/>}
    </section>}

    {tab === 'exports' && <section className="panel stack" role="tabpanel" aria-label="Tệp đã xuất">
      <h2>Tệp đã xuất</h2>
      <ReportExportHistory key={exportsScope} project={project} routeScope={exportsScope} onReadyChange={handleExportsReady}/>
    </section>}
  </section>;
}
