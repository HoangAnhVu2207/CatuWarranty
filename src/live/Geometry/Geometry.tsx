import {Suspense,useCallback,useEffect,useMemo,useRef,useState,type CSSProperties} from 'react';
import {AlertTriangle,ChevronRight,Eye,Map as MapIcon,MapPin,RefreshCw,Route,Search} from 'lucide-react';
import {
  decideRoute,
  loadConfirmedGeometry,
  loadConfirmedSegmentSet,
  loadPavementLayouts,
  previewRouteDraft,
  segmentColors,
  validArea,
  validLine,
  type AuthorizedRoadSection,
  type ConfirmedSegmentSetResult,
  type Line,
  type RoutePreviewResult,
  type Segment,
  type WidthProfile,
  type WorkPackageCurrentRoute,
} from './geometry.api';
import {useResource} from '../core/resource';
import {EmptyState,LoadingState,ResourceState} from '../shared/ResourceState/ResourceState';
import {ReadOnlyBanner,ShortId,StatusPill} from '../shared/RecordMeta/RecordMeta';
import {TabBar} from '../shared/TabBar/TabBar';
import {cleanRouteName,formatDistance,reasonLabel,statusLabel} from '../core/labels';
import {errorText} from '../core/http';
import {usePreviewConfig} from '../core/preview';
import RoadCoverage from '../Coverage/Coverage';
import './Geometry.scss';

import RouteMap from '../shared/RouteMap/RouteMap';
const noSegments:Segment[]=[];
const noWidthProfile:WidthProfile[]=[];
const ROUTE_SCOPED_PARAMS=['segment','segmentSet','layout'] as const;

function station(meters:number|null){
 if(meters==null||!Number.isFinite(meters))return '—';
 const rounded=Math.round(Math.abs(meters));
 return (meters<0?'−':'')+Math.floor(rounded/1000)+'+'+String(rounded%1000).padStart(3,'0');
}
const decisions: Record<string,string> = {
  SUBMITTED: 'Chờ giám sát duyệt', CONFIRMED: 'Đã xác nhận', REJECTED: 'Đã trả về quản lý dự án',
  DRAFT: 'Bản nháp', CHANGES_REQUESTED: 'Yêu cầu chỉnh sửa',
};

type RouteTab = 'map' | 'coverage';

function buildRouteQuery(
  currentQuery: string,
  updates: {
    tab?: RouteTab;
    roadSectionId?: string | null;
    routeVersionId?: string | null;
    segment?: string | null;
    clearRouteScoped?: boolean;
  },
): string {
  const params = new URLSearchParams(currentQuery);
  if (updates.tab !== undefined) {
    if (updates.tab === 'coverage') params.set('tab', 'coverage');
    else params.delete('tab');
  }
  if (updates.clearRouteScoped) {
    for (const key of ROUTE_SCOPED_PARAMS) params.delete(key);
  }
  if (updates.roadSectionId !== undefined) {
    if (updates.roadSectionId) params.set('roadSectionId', updates.roadSectionId);
    else params.delete('roadSectionId');
  }
  if (updates.routeVersionId !== undefined) {
    if (updates.routeVersionId) params.set('routeVersionId', updates.routeVersionId);
    else params.delete('routeVersionId');
  }
  if (updates.segment !== undefined) {
    if (updates.segment) params.set('segment', updates.segment);
    else params.delete('segment');
  }
  return params.toString();
}

function isRetryableStatus(status: string): boolean {
  return status === 'unavailable' || status === 'error';
}

function sectionDisplayTitle(section: Pick<AuthorizedRoadSection | WorkPackageCurrentRoute, 'code' | 'name'>): string {
  return cleanRouteName(section.name || section.code);
}

export function Geometry({
  project,
  initialTab = 'map',
  queryString = '',
  onQueryChange,
}: {
  project: string;
  initialTab?: RouteTab;
  queryString?: string;
  onQueryChange?: (tab: RouteTab, query: string, push?: boolean) => void;
}){
 const {capabilities}=usePreviewConfig();
 const urlParams = useMemo(() => new URLSearchParams(queryString), [queryString]);
 const urlRoadSectionId = urlParams.get('roadSectionId');
 const urlRouteVersionId = urlParams.get('routeVersionId');

 const [activeTab, setActiveTabState] = useState<RouteTab>(() => {
   const fromQuery = urlParams.get('tab');
   if (fromQuery === 'coverage' || fromQuery === 'map') return fromQuery;
   return initialTab;
 });
 const [snapshotRefresh, setSnapshotRefresh] = useState(0);
 const [segmentsRefresh, setSegmentsRefresh] = useState(0);
 const [selected, setSelectedState] = useState(() => urlParams.get('segment') ?? '');
 const [chosenSet, setChosenSet] = useState('');
 const [segQuery, setSegQuery] = useState('');
 const segmentStatusRef = useRef<HTMLDivElement | null>(null);
 const segmentRetryBtnRef = useRef<HTMLButtonElement | null>(null);
 const segmentAsideRef = useRef<HTMLElement | null>(null);
 const pendingSegmentRetryFocusRef = useRef(false);

 useEffect(() => {
   const params = new URLSearchParams(queryString);
   const fromQuery = params.get('tab');
   setActiveTabState(fromQuery === 'coverage' || fromQuery === 'map' ? fromQuery : initialTab);
   setSelectedState(params.get('segment') ?? '');
 }, [initialTab, queryString]);

 function replaceRouteQuery(nextTab: RouteTab, nextQuery: string, push = false) {
   onQueryChange?.(nextTab, nextQuery, push);
 }

 function setActiveTab(nextTab: RouteTab) {
   setActiveTabState(nextTab);
   replaceRouteQuery(nextTab, buildRouteQuery(queryString, {tab: nextTab}), false);
 }

 const urlSyncRef = useRef({activeTab, queryString, onQueryChange});
 urlSyncRef.current = {activeTab, queryString, onQueryChange};

 const setSelected = useCallback((nextSegment: string) => {
   setSelectedState(nextSegment);
   const {activeTab: tab, queryString: qs, onQueryChange: notify} = urlSyncRef.current;
   notify?.(tab, buildRouteQuery(qs, {tab, segment: nextSegment}), false);
 }, []);

 function selectCurrentRoute(nextSectionId: string, nextVersionId: string) {
   setActiveTabState('map');
   setSelectedState('');
   setChosenSet('');
   setSegQuery('');
   const nextQuery = buildRouteQuery(queryString, {
     tab: 'map',
     roadSectionId: nextSectionId,
     routeVersionId: nextVersionId,
     clearRouteScoped: true,
   });
   replaceRouteQuery('map', nextQuery, true);
 }

 function clearRouteReference() {
   setActiveTabState('map');
   setSelectedState('');
   setChosenSet('');
   setSegQuery('');
   const nextQuery = buildRouteQuery(queryString, {
     tab: 'map',
     roadSectionId: null,
     routeVersionId: null,
     clearRouteScoped: true,
   });
   replaceRouteQuery('map', nextQuery, true);
 }

 const [reason,setReason]=useState(''),[date,setDate]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
 const [previewResult,setPreviewResult]=useState<RoutePreviewResult|null>(null);
 const [previewBusy,setPreviewBusy]=useState(false);
 const command=useRef<{signature:string;key:string}>(undefined);

 const snapshotKey = `${project}/${urlRoadSectionId ?? ''}/${urlRouteVersionId ?? ''}/${snapshotRefresh}`;
 const snapshotState = useResource(
   snapshotKey,
   signal => loadConfirmedGeometry(project, signal, {
     roadSectionId: urlRoadSectionId,
     routeVersionId: urlRouteVersionId,
   }),
 );
 const snap = snapshotState.data;
 const draftState = snap?.draftState;
 const routeSelection = snap?.routeSelection;
 const canonicalState = snap?.canonicalState;
 const segmentSetsState = snap?.segmentSetsState;
 const authorizedSections = snap?.authorizedSections ?? [];
 const currentRoutes = snap?.currentRoutes ?? [];

 const draft = draftState?.status === 'ok' ? draftState.draft : undefined;
 const submission = draftState?.status === 'ok'
   ? draftState.submission
   : (snap?.submissionState.status === 'ok' ? snap.submissionState.submission : undefined);
 const readiness = draftState?.status === 'ok' ? draftState.readiness : undefined;
 const draftStatus = (draft?.status ?? submission?.status ?? '').toUpperCase();
 const isPendingDraft = draftStatus === 'DRAFT' || draftStatus === 'SUBMITTED';

 const resolvedTarget = routeSelection?.status === 'resolved' ? routeSelection.target : undefined;
 const roadSectionId = resolvedTarget?.roadSectionId;
 const routeVersionId = resolvedTarget?.routeVersionId;
 const routePath = canonicalState && 'routePath' in canonicalState ? canonicalState.routePath : undefined;
 const activeRouteKey = `${project}:${roadSectionId ?? 'draft'}:${routeVersionId ?? 'none'}`;

 // Xóa segmentSet/filter cục bộ khi đổi tuyến (kể cả khi Back/Forward)
 const prevRouteKeyRef = useRef(activeRouteKey);
 useEffect(() => {
   if (prevRouteKeyRef.current !== activeRouteKey) {
     prevRouteKeyRef.current = activeRouteKey;
     setChosenSet('');
     setSegQuery('');
   }
 }, [activeRouteKey]);

 const sets = segmentSetsState?.status === 'ok' ? segmentSetsState.items : [];
 const setId = (sets.find(set => set.id === chosenSet) ?? sets[0])?.id;
 const canonicalRoute = canonicalState && 'route' in canonicalState ? canonicalState.route : undefined;

 const segmentRequestScope = setId && routePath && roadSectionId && routeVersionId
   ? `${project}:${roadSectionId}:${routeVersionId}:${setId}:${snapshotRefresh}`
   : '';
 const segmentDetailKey = segmentRequestScope
   ? `${segmentRequestScope}/${segmentsRefresh}`
   : `${project}/seg/idle`;
 const segmentDetailState = useResource(
   segmentDetailKey,
   signal => routePath && setId && routeVersionId && roadSectionId
     ? loadConfirmedSegmentSet(project, roadSectionId, routeVersionId, routePath, setId, signal, {
       canonicalRoute,
       sourceDraftId: resolvedTarget?.sourceDraftId,
     })
     : Promise.resolve(null),
 );
 const segmentDetail = segmentDetailState.data;

 type SettledSegmentCache = {
   scope: string;
   settled: boolean;
   latest?: ConfirmedSegmentSetResult | null;
   lastOk?: Extract<ConfirmedSegmentSetResult, {status: 'ok'}>;
 };
 const [segmentCache, setSegmentCache] = useState<SettledSegmentCache>({scope: '', settled: false});

 useEffect(() => {
   if (!segmentRequestScope) {
     setSegmentCache(prev => (prev.scope === '' && !prev.settled ? prev : {scope: '', settled: false}));
     return;
   }
   if (segmentDetailState.data !== undefined) {
     const data = segmentDetailState.data;
     setSegmentCache(prev => ({
       scope: segmentRequestScope,
       settled: true,
       latest: data,
       lastOk: data?.status === 'ok' ? data : (prev.scope === segmentRequestScope ? prev.lastOk : undefined),
     }));
   } else if (segmentDetailState.error) {
     setSegmentCache(prev => ({
       scope: segmentRequestScope,
       settled: true,
       latest: null,
       lastOk: prev.scope === segmentRequestScope ? prev.lastOk : undefined,
     }));
   }
 }, [segmentRequestScope, segmentDetailState.data, segmentDetailState.error]);

 const cacheMatchesScope = Boolean(segmentRequestScope && segmentCache.scope === segmentRequestScope);
 const currentFetchSettled = segmentDetail !== undefined || Boolean(segmentDetailState.error);
 const hasSettledForScope = Boolean(!segmentRequestScope || currentFetchSettled || (cacheMatchesScope && segmentCache.settled));
 const segmentLoading = Boolean(segmentRequestScope && !currentFetchSettled);
 const initialPackagePending = Boolean(segmentRequestScope && !hasSettledForScope);

 const preservedOk = cacheMatchesScope ? segmentCache.lastOk : undefined;
 const effectiveSegmentResult = segmentDetail !== undefined
   ? segmentDetail
   : (cacheMatchesScope ? segmentCache.latest : undefined);
 const activeOkSegments = segmentDetail?.status === 'ok' ? segmentDetail : preservedOk;
 const segments = activeOkSegments?.segments ?? noSegments;

 function retrySegmentPackage() {
   pendingSegmentRetryFocusRef.current = true;
   setSegmentsRefresh(v => v + 1);
 }

 useEffect(() => {
   if (!pendingSegmentRetryFocusRef.current) return;
   if (segmentLoading) {
     segmentStatusRef.current?.focus({preventScroll: true});
     return;
   }
   pendingSegmentRetryFocusRef.current = false;
   const aside = segmentAsideRef.current;
   const active = document.activeElement;
   const stillInRetryFlow = active === segmentStatusRef.current
     || active === document.body
     || Boolean(active && aside?.contains(active));
   if (!stillInRetryFlow) return;
   if (segmentDetailState.error || (segmentDetail && segmentDetail.status !== 'ok')) {
     const retryTarget = segmentRetryBtnRef.current ?? aside?.querySelector<HTMLElement>('h3[tabindex]');
     retryTarget?.focus({preventScroll: true});
   } else {
     const firstSegmentBtn = aside?.querySelector<HTMLButtonElement>('.segmentList button');
     const target = firstSegmentBtn
       ?? aside?.querySelector<HTMLElement>('select, input')
       ?? aside?.querySelector<HTMLElement>('h3[tabindex]');
     target?.focus({preventScroll: true});
   }
 }, [segmentLoading, segmentDetailState.error, segmentDetail]);

 const packageMetadataConflict = Boolean(effectiveSegmentResult?.status === 'ok' && effectiveSegmentResult.metadataConflict);
 const packageSampleBlocked = Boolean(effectiveSegmentResult?.status === 'ok' && effectiveSegmentResult.routeMetadata?.isSampleOrCandidate);
 const officialBlockedByPackage = packageMetadataConflict || packageSampleBlocked;

 const canonicalOk = canonicalState?.status === 'ok';
 const canDrawOfficialMap = Boolean(canonicalOk && !initialPackagePending && !officialBlockedByPackage);

 const pavementKey = canDrawOfficialMap && routePath && setId
   ? `${project}/pavement/${roadSectionId ?? 'none'}/${routeVersionId ?? 'none'}/${setId}/${snapshotRefresh}`
   : `${project}/pavement/idle`;
 const pavement = useResource(
   pavementKey,
   signal => canDrawOfficialMap && routePath && setId
     ? loadPavementLayouts(project, routePath, setId, signal)
     : Promise.resolve([]),
 );
 const pavementGeoJson = useMemo(() => {
   if (!canDrawOfficialMap) return undefined;
   const features: unknown[] = [];
   for (const layout of pavement.data ?? []) {
     if (Array.isArray(layout.slabsGeoJson?.features)) features.push(...layout.slabsGeoJson.features);
     if (Array.isArray(layout.jointsGeoJson?.features)) features.push(...layout.jointsGeoJson.features);
     if (Array.isArray(layout.geoJson?.features)) features.push(...layout.geoJson.features);
   }
   return features.length ? {type: 'FeatureCollection' as const, features} : undefined;
 }, [canDrawOfficialMap, pavement.data]);

 const current = segments.find(s => s.id === selected);
 const totalLengthMeters = segments.reduce((sum, s) => {
   if (s.startStationMeters != null && s.endStationMeters != null) return sum + Math.abs(s.endStationMeters - s.startStationMeters);
   return sum;
 }, 0);
 const filteredSegments = segQuery.trim()
   ? segments.filter(s => `đoạn ${s.sequence} ${station(s.startStationMeters)} ${station(s.endStationMeters)}`.toLowerCase().includes(segQuery.trim().toLowerCase()))
   : segments;

 async function runPreview(){
   if (!draft || !submission?.draftId || previewBusy) return;
   setPreviewBusy(true); setNotice('');
   try {
     const res = await previewRouteDraft(project, submission.draftId, draft.version, reason.trim(), date, submission.roadSectionId ?? undefined);
     setPreviewResult(res);
     setNotice('Đã tạo bản xem trước quyết định.');
   } catch (e) { setNotice(errorText(e)); }
   finally { setPreviewBusy(false); }
 }

 async function decide(action: 'confirm' | 'reject'){
   if (!draft || !submission?.draftId || busy) return;
   if (action === 'confirm' && !readiness?.ready) return;
   const note = reason.trim();
   const signature = JSON.stringify([draft.version, action, note, date]);
   if (command.current?.signature !== signature) command.current = {signature, key: crypto.randomUUID()};
   setBusy(true); setNotice('');
   try {
     await decideRoute(project, submission.draftId, draft.version, action, note, date, command.current.key);
     setNotice(action === 'confirm' ? 'Đã xác nhận tim tuyến.' : 'Đã trả lại tim tuyến.');
   } catch (e) { setNotice(errorText(e)); }
   finally { setSnapshotRefresh(v => v + 1); setBusy(false); }
 }

 const officialLine: Line | undefined = canonicalState?.status === 'ok' ? canonicalState.line : undefined;
 const canonicalWidthProfile = canonicalState?.status === 'ok' ? canonicalState.widthProfile : noWidthProfile;
 const packetWidthProfile = activeOkSegments?.route?.widthProfile;
 const officialWidthProfile = useMemo(() => {
   if (canonicalState?.status !== 'ok') return noWidthProfile;
   if (Array.isArray(packetWidthProfile) && packetWidthProfile.length > 0) return packetWidthProfile;
   return canonicalWidthProfile;
 }, [canonicalState?.status, canonicalWidthProfile, packetWidthProfile]);

 const draftSampleOnly = readiness?.sampleOnly === true || (readiness?.crsStatus?.toUpperCase() === 'CANDIDATE');
 const draftLine: Line | undefined = useMemo(() => {
   if (!draft || draft.sourceCrs !== 4326 || draftSampleOnly || !Array.isArray(draft.editedCoordinates)) return undefined;
   const candidate: Line = {type: 'LineString', coordinates: draft.editedCoordinates.map(point => [point.x, point.y])};
   return validLine(candidate) ? candidate : undefined;
 }, [draft, draftSampleOnly]);

 const isViewingOldCurrent = Boolean(isPendingDraft && routeSelection?.status === 'resolved' && routeSelection.source === 'url');
 const displayedMatchesConfirmedSubmission = Boolean(
   resolvedTarget
   && submission
   && submission.status.toUpperCase() === 'CONFIRMED'
   && submission.roadSectionId === resolvedTarget.roadSectionId
   && submission.confirmedRouteVersionId === resolvedTarget.routeVersionId
 );

 const identityTitle = resolvedTarget
   ? sectionDisplayTitle({
       code: resolvedTarget.code ?? '',
       name: resolvedTarget.name ?? (displayedMatchesConfirmedSubmission ? (draft?.roadName ?? draft?.roadCode) : undefined),
     })
   : draft
     ? cleanRouteName(draft.roadName || draft.roadCode)
     : 'Tuyến dự án';
 const statusTone = draftStatus === 'CONFIRMED' ? 'ok' : draftStatus === 'SUBMITTED' ? 'wait' : draftStatus === 'REJECTED' ? 'issue' : 'neutral';

 const segmentCountDisplay = segmentSetsState?.status !== 'ok'
   ? '—'
   : !setId
     ? '0'
     : activeOkSegments
       ? String(activeOkSegments.segments.length)
       : segmentLoading
         ? '…'
         : '—';

 const selectedSegmentRef = current
   ? {
       id: current.id,
       sequence: current.sequence,
       startMeters: current.startStationMeters,
       endMeters: current.endStationMeters,
       roadSectionId,
     }
   : undefined;

 function renderAuthorizedSectionsList() {
   if (!authorizedSections.length) return null;
   return <div className="routeSectionsBlock" data-authorized-sections={authorizedSections.length}>
     <h4>Danh sách lý trình được cấp quyền ({authorizedSections.length})</h4>
     <ul className="routeSectionsList">
       {authorizedSections.map(sec => <li key={sec.roadSectionId}>
         <strong>{sectionDisplayTitle(sec)}</strong>
         <span className="routeSectionMeta">
           {sec.code && <span>{sec.code}</span>}
           {sec.versionNo != null && <span>Phiên bản {sec.versionNo}</span>}
           <ShortId value={sec.roadSectionId} label="mã đoạn tuyến" compact/>
         </span>
       </li>)}
     </ul>
   </div>;
 }

 function renderRoutePicker(routes: WorkPackageCurrentRoute[], title: string, description: string, mode: 'picker' | 'old-current') {
   if (!routes.length) return null;
   return <section className={'panel stack routePicker' + (mode === 'old-current' ? ' is-oldCurrent' : '')} aria-label={title} data-route-picker={mode}>
     <div className="routePickerHead">
       <h3><Route size={17} aria-hidden="true"/>{title}</h3>
       <p className="sub">{description}</p>
     </div>
     <div className="routePickerList">
       {routes.map(route => {
         const active = route.roadSectionId === roadSectionId && route.routeVersionId === routeVersionId;
         return <button
           key={`${route.roadSectionId}:${route.routeVersionId}`}
           type="button"
           className="routePickerOption"
           aria-pressed={active}
           onClick={() => selectCurrentRoute(route.roadSectionId, route.routeVersionId)}
         >
           <span className="routePickerMain">
             <strong>{sectionDisplayTitle(route)}</strong>
             <small>
               {route.code ? `${route.code} · ` : ''}
               {route.versionNo != null ? `Phiên bản ${route.versionNo}` : 'Phiên bản hiện hành'}
             </small>
           </span>
           <span className="routePickerAction">
             {active ? 'Đang xem' : (mode === 'old-current' ? 'Xem tuyến hiện hành cũ' : 'Chọn tuyến')}
             <ChevronRight size={16} aria-hidden="true"/>
           </span>
         </button>;
       })}
     </div>
   </section>;
 }

 function renderDraftErrorBlock() {
   if (!draftState || draftState.status === 'ok' || draftState.status === 'empty' || draftState.status === 'missing_draft') {
     return null;
   }
   const isForbidden = draftState.status === 'forbidden';
   return <div
     className={'panel routeBanner ' + (isForbidden ? 'is-muted' : 'is-warn')}
     role={isForbidden ? 'status' : 'alert'}
     data-draft-status={draftState.status}
   >
     <div className="routeBannerBody">
       <strong><AlertTriangle size={16} aria-hidden="true"/>Bản trình tim tuyến</strong>
       <p>{draftState.message}</p>
     </div>
     {isRetryableStatus(draftState.status) && <div className="routeBlockActions">
       <button type="button" className="secondary" onClick={() => setSnapshotRefresh(v => v + 1)}>
         <RefreshCw size={14} aria-hidden="true"/>Thử tải lại bản trình
       </button>
     </div>}
   </div>;
 }

 function renderDraftApprovalBlock() {
   if (!draft || !submission?.draftId) return null;
   return <>
     {draftStatus === 'SUBMITTED' && !capabilities.decideRoadGeometry && <ReadOnlyBanner
       note="Bản trình tim tuyến đang chờ giám sát duyệt. Môi trường hiện tại đang ở chế độ chỉ đọc nên chưa bật nút xác nhận hoặc trả lại."/>}
     {capabilities.decideRoadGeometry && draft.status === 'SUBMITTED' && <div className="panel routeForm">
       <h2>Quyết định bản trình</h2>
       <label>Ngày hiệu lực<input type="date" value={date} onChange={event => setDate(event.target.value)}/></label>
       <label>Lý do quyết định<input value={reason} onChange={event => setReason(event.target.value)}/></label>
       {previewResult && <div className="routePreviewBox">
         <strong>Bản xem trước quyết định</strong>
         {previewResult.summary && <p>{previewResult.summary}</p>}
         {previewResult.effectiveFrom && <p>Hiệu lực dự kiến: {previewResult.effectiveFrom}</p>}
         {previewResult.warnings?.map(w => <p key={w}>{reasonLabel(w)}</p>)}
         {previewResult.errors?.map(e => <p key={e}>{reasonLabel(e)}</p>)}
       </div>}
       <div className="actions">
         <button className="secondary" type="button" disabled={previewBusy || busy} onClick={() => void runPreview()}>
           <Eye size={15} aria-hidden="true"/>{previewBusy ? 'Đang xem trước…' : 'Xem trước quyết định'}
         </button>
         <button className="primary" disabled={busy || !date || !reason.trim() || !readiness?.ready} onClick={() => void decide('confirm')}>Xác nhận tim tuyến</button>
         <button className="secondary" disabled={busy || !reason.trim()} onClick={() => void decide('reject')}>Trả lại quản lý dự án</button>
       </div>
     </div>}
   </>;
 }

 function renderReadinessDetails() {
   if (draftState?.status !== 'ok') return null;
   return <>
     {draftState.readinessError && <p className="routeInlineNotice is-warn" role="alert">{draftState.readinessError}</p>}
     {readiness && <details className="routeReadiness">
       <summary>{readiness.ready ? 'Đủ điều kiện trình duyệt' : 'Cần kiểm tra dữ liệu tim tuyến'}</summary>
       <p>Kiểm tra hệ tọa độ · {statusLabel(readiness.crsStatus)}</p>
       {[...new Set([...readiness.missingFields, ...readiness.errors, ...readiness.warnings])].map(issue => <p key={issue} title={issue}>{reasonLabel(issue)}</p>)}
     </details>}
   </>;
 }

 return <section className="stack routeReview">
   <div className="routeSummary">
     <h1>Tuyến &amp; Phạm vi bảo hành</h1>
     <button className="secondary" type="button" onClick={() => { setSnapshotRefresh(v => v + 1); setSegmentsRefresh(v => v + 1); }}>
       <RefreshCw size={16} aria-hidden="true"/>Tải lại
     </button>
   </div>
   <TabBar
     ariaLabel="Chế độ xem tuyến"
     active={activeTab}
     onChange={setActiveTab}
     items={[
       {id: 'map', label: 'Bản đồ', icon: <MapPin size={16} aria-hidden="true"/>},
       {id: 'coverage', label: 'Phạm vi bảo hành', icon: <MapIcon size={16} aria-hidden="true"/>},
     ]}
   />
   {activeTab === 'coverage' ? (
     <div role="tabpanel" aria-label="Phạm vi bảo hành">
       <RoadCoverage
         project={project}
         embedded
         selectedSegment={selectedSegmentRef}
         onClearSegment={() => setSelected('')}
         onBackToMap={() => setActiveTab('map')}
       />
     </div>
   ) : <>
   <ResourceState state={snapshotState} loading="Đang tải dữ liệu hình học tuyến…"/>
   {notice && <p role="status">{notice}</p>}
   {snap && <>
     {renderDraftErrorBlock()}

     {isViewingOldCurrent && <div className="panel routeBanner is-warn" role="status" data-old-current-banner="true">
       <div className="routeBannerBody">
         <strong>Đang xem tuyến hiện hành trước đó</strong>
         <p>Dự án đang có bản trình tim tuyến ở trạng thái chờ xử lý. Tuyến cũ chỉ hiển thị theo lựa chọn của bạn và không thay thế bản trình.</p>
       </div>
       <div className="routeBlockActions">
         <button type="button" className="secondary" onClick={clearRouteReference}>Quay lại bản trình đang chờ duyệt</button>
       </div>
     </div>}

     {routeSelection?.status === 'reference_error' && <>
       <div className="panel routeBanner is-danger" role="alert" data-geometry-status="reference-error">
         <div className="routeBannerBody">
           <strong><AlertTriangle size={16} aria-hidden="true"/>Tham chiếu tuyến trong đường dẫn không hợp lệ</strong>
           <p>{routeSelection.message}</p>
         </div>
         <div className="routeBlockActions">
           <button type="button" className="secondary" onClick={clearRouteReference}>Xóa tham chiếu tuyến trong URL</button>
         </div>
       </div>
       {renderRoutePicker(currentRoutes, 'Chọn tuyến hiện hành hợp lệ', 'Chọn tường minh một tuyến hiện hành thuộc dự án.', 'picker')}
     </>}

     {routeSelection?.status === 'empty' && <EmptyState title={routeSelection.message}>
       Bản trình tim tuyến đã xác nhận sẽ hiển thị tại đây khi dự án có phiên bản tuyến hiện hành.
     </EmptyState>}

     {(routeSelection?.status === 'unverified' || routeSelection?.status === 'conflict' || routeSelection?.status === 'invalid') && <>
       <div className="panel routeBanner is-danger" role="alert" data-geometry-status={routeSelection.status}>
         <div className="routeBannerBody">
           <strong><AlertTriangle size={16} aria-hidden="true"/>Chưa thể xác minh tuyến hiện hành</strong>
           <p>{routeSelection.message}</p>
         </div>
         {routeSelection.status === 'unverified' && isRetryableStatus(routeSelection.reason) && <div className="routeBlockActions">
           <button type="button" className="secondary" onClick={() => setSnapshotRefresh(v => v + 1)}>
             <RefreshCw size={14} aria-hidden="true"/>Thử tải lại
           </button>
         </div>}
       </div>
       {routeSelection.status === 'conflict' && routeSelection.currentRoutes && routeSelection.currentRoutes.length > 0 &&
         renderRoutePicker(routeSelection.currentRoutes, 'Tuyến hiện hành trong gói công việc', 'Chọn tường minh tuyến cần đối chiếu.', 'picker')}
     </>}

     {routeSelection?.status === 'selection_required' && renderRoutePicker(
       routeSelection.options,
       'Chọn tuyến hiện hành',
       'Dự án có nhiều tuyến hiện hành. Hãy chọn rõ một tuyến để xem hình học và bộ đoạn.',
       'picker',
     )}

     {routeSelection?.status === 'draft_priority' && <>
       {draft && <>
         <div className="panel routeSummary routeIdentity">
           <h2><Route size={21} aria-hidden="true"/>{cleanRouteName(draft.roadName || draft.roadCode)}</h2>
           <div className="routeIdentityFacts">
             <StatusPill tone={statusTone}>{decisions[draftStatus] ?? statusLabel(draft.status)}</StatusPill>
             {submission?.draftId && <ShortId value={submission.draftId} label="mã bản trình" compact/>}
           </div>
         </div>
         <article className="panel routePanel stack" data-geometry-status={draftSampleOnly ? 'sample' : (draftLine ? 'draft-ok' : 'missing-wgs84')}>
           <h3><MapPin size={17} aria-hidden="true"/>Bản đồ tim tuyến đang trình</h3>
           {draftLine
             ? <Suspense fallback={<LoadingState label="Đang tải bản đồ…"/>}>
                 <RouteMap key={`${project}:draft:${draft.id}`} project={project} line={draftLine} segments={noSegments} widthProfile={[]} selected="" hasExternalSegmentPicker={false}/>
               </Suspense>
             : <EmptyState title={draftSampleOnly ? 'Hình học minh họa · Hệ tọa độ chưa xác thực' : 'Chưa có tọa độ WGS84.'}>
                 Bản đồ sẽ hiển thị khi bản trình có dữ liệu tọa độ WGS84 phù hợp.
               </EmptyState>}
           {renderReadinessDetails()}
         </article>
         {renderDraftApprovalBlock()}
       </>}
       {routeSelection.currentRoutes.length > 0 && renderRoutePicker(
         routeSelection.currentRoutes,
         'Tuyến hiện hành trước đó',
         'Bản trình đang chờ duyệt vẫn được ưu tiên. Chỉ mở tuyến hiện hành cũ khi cần đối chiếu tường minh.',
         'old-current',
       )}
     </>}

     {routeSelection?.status === 'resolved' && resolvedTarget && <>
       <div className="panel routeSummary routeIdentity">
         <h2><Route size={21} aria-hidden="true"/>{identityTitle}</h2>
         <div className="routeIdentityFacts">
           {totalLengthMeters > 0 && <span className="routeLengthPill">Tổng chiều dài · {formatDistance(totalLengthMeters)}</span>}
           {resolvedTarget.versionNo != null && <span className="routeLengthPill">Phiên bản {resolvedTarget.versionNo}</span>}
           {isViewingOldCurrent
             ? <StatusPill tone="neutral">Tuyến hiện hành cũ</StatusPill>
             : displayedMatchesConfirmedSubmission
               ? <StatusPill tone="ok">{decisions.CONFIRMED}</StatusPill>
               : <StatusPill tone="ok">Tuyến hiện hành</StatusPill>}
           {displayedMatchesConfirmedSubmission && submission?.draftId
             ? <ShortId value={submission.draftId} label="mã bản trình" compact/>
             : <ShortId value={resolvedTarget.routeVersionId} label="mã phiên bản tuyến" compact/>}
         </div>
       </div>

       {currentRoutes.length > 1 && renderRoutePicker(
         currentRoutes,
         'Chuyển tuyến hiện hành',
         'Chuyển tuyến sẽ cập nhật URL và làm mới bộ đoạn theo tuyến mới.',
         isPendingDraft ? 'old-current' : 'picker',
       )}

       <div className="routeReviewGrid" data-route-section={roadSectionId} data-route-version={routeVersionId} data-segment-set={setId} data-pavement-layouts={pavement.data?.length ?? 0}>
        <article className="panel routePanel stack" data-canonical-status={canonicalState?.status ?? 'idle'}>
         <h3><MapPin size={17} aria-hidden="true"/>{isViewingOldCurrent ? 'Bản đồ tuyến hiện hành trước đó' : 'Bản đồ tuyến đã xác nhận'}</h3>

         {canonicalState?.status === 'ok' && (
           initialPackagePending
             ? <LoadingState label="Đang đối chiếu dữ liệu bộ đoạn…"/>
             : officialBlockedByPackage
               ? <div className="stack routeSampleState" data-geometry-status={packageMetadataConflict ? 'conflict' : 'sample'}>
                   <EmptyState title={packageMetadataConflict ? 'Thông tin hệ tọa độ hoặc trạng thái dữ liệu mẫu giữa các nguồn chưa thống nhất.' : 'Hình học minh họa · Hệ tọa độ chưa xác thực'}>
                     Không hiển thị dữ liệu mâu thuẫn hoặc mẫu trong khung tuyến đã xác nhận. Bạn vẫn có thể xem danh sách lý trình bên cạnh.
                   </EmptyState>
                   {renderAuthorizedSectionsList()}
                 </div>
               : <Suspense fallback={<LoadingState label="Đang tải bản đồ…"/>}>
                   <RouteMap
                     key={activeRouteKey}
                     project={project}
                     line={officialLine}
                     segments={segments}
                     widthProfile={officialWidthProfile}
                     pavementGeoJson={pavementGeoJson}
                     selected={current?.id ?? ''}
                     onSelect={setSelected}
                     hasExternalSegmentPicker={segments.length > 0}
                   />
                 </Suspense>
         )}

         {canonicalState?.status === 'sample' && <div className="stack routeSampleState" data-geometry-status="sample">
           <div className="routeSampleCard" role="status">
             <strong>Hình học minh họa · Hệ tọa độ chưa xác thực</strong>
             <p>Dữ liệu tuyến hiện đang ở trạng thái minh họa nên không vẽ trong khung tuyến đã xác nhận.</p>
           </div>
           {renderAuthorizedSectionsList()}
         </div>}

         {canonicalState?.status === 'conflict' && <div className="stack routeSampleState" data-geometry-status="conflict">
           <EmptyState title={canonicalState.message}>
             Không vẽ dữ liệu mâu thuẫn về hệ tọa độ hoặc trạng thái mẫu trong khung tuyến đã xác nhận.
           </EmptyState>
           {renderAuthorizedSectionsList()}
         </div>}

         {canonicalState?.status === 'missing_wgs84' && <EmptyState title={canonicalState.message}>
           {segments.length > 0 ? 'Bạn vẫn có thể xem các đoạn theo lý trình.' : 'Bản đồ sẽ hiển thị khi có dữ liệu vị trí phù hợp.'}
         </EmptyState>}

         {canonicalState?.status === 'invalid' && <div className="routeInlineNotice is-danger" role="alert" data-geometry-status={canonicalState.reason}>
           <p>{canonicalState.message}</p>
           {segments.length > 0 && <p className="sub">Danh sách đoạn đã công bố bên cạnh vẫn có thể tra cứu theo lý trình.</p>}
         </div>}

         {canonicalState && (
           canonicalState.status === 'forbidden'
           || canonicalState.status === 'not_found'
           || canonicalState.status === 'unavailable'
           || canonicalState.status === 'unauthorized'
           || canonicalState.status === 'error'
         ) && <div className="routeInlineNotice is-danger" role="alert" data-geometry-status={canonicalState.status}>
           <p>{canonicalState.message}</p>
           {isRetryableStatus(canonicalState.status) && <div className="routeBlockActions">
             <button type="button" className="secondary" onClick={() => setSnapshotRefresh(v => v + 1)}>
               <RefreshCw size={14} aria-hidden="true"/>Thử tải lại hình học
             </button>
           </div>}
         </div>}

         {canDrawOfficialMap && current && !validLine(current.wgs84Geometry) && !validArea(current.wgs84Geometry) &&
           <p role="status">Chưa có tọa độ WGS84 cho đoạn {current.sequence}.</p>}

         {displayedMatchesConfirmedSubmission && renderReadinessDetails()}
        </article>

        <aside ref={segmentAsideRef} className="panel routeSegments" aria-label="Các đoạn đường">
         <div className="routeSegmentsHead">
           <h3 tabIndex={-1}>Đoạn đã công bố <span data-segment-count={segmentCountDisplay}>{segmentCountDisplay}</span></h3>
           {totalLengthMeters > 0 && <p className="routeSegSummary">{formatDistance(totalLengthMeters)} · Màu viền phân biệt đoạn liên tiếp trên bản đồ</p>}
         </div>

         {segmentSetsState && segmentSetsState.status !== 'ok' && segmentSetsState.status !== 'idle' && <div
           className={'routeInlineNotice ' + (segmentSetsState.status === 'forbidden' ? 'is-muted' : 'is-warn')}
           role={segmentSetsState.status === 'forbidden' ? 'status' : 'alert'}
           data-segment-sets-status={segmentSetsState.status}
         >
           <p>{segmentSetsState.message}</p>
           {isRetryableStatus(segmentSetsState.status) && <div className="routeBlockActions">
             <button type="button" className="secondary" onClick={() => setSnapshotRefresh(v => v + 1)}>
               <RefreshCw size={14} aria-hidden="true"/>Thử tải lại danh sách đoạn
             </button>
           </div>}
         </div>}

         {sets.length > 1 && <label>Bộ đoạn<select value={setId} onChange={event => { setChosenSet(event.target.value); setSelected(''); }}>
           {sets.map(set => <option value={set.id} key={set.id}>#{set.id.slice(0, 4)}</option>)}</select></label>}

         {segmentLoading && <div ref={segmentStatusRef} tabIndex={-1} className="routeSegmentLoadingFocus">
           <LoadingState label={hasSettledForScope ? 'Đang tải lại bộ đoạn…' : 'Đang tải bộ đoạn…'}/>
         </div>}

         {!segmentLoading && setId && segmentDetailState.error && <div className="routeInlineNotice is-warn" role="alert" data-segment-detail-status="error">
           <p>Chưa tải được chi tiết bộ đoạn. Vui lòng thử tải lại.</p>
           <div className="routeBlockActions">
             <button ref={segmentRetryBtnRef} type="button" className="secondary" onClick={retrySegmentPackage}>
               <RefreshCw size={14} aria-hidden="true"/>Thử tải lại bộ đoạn
             </button>
           </div>
         </div>}

         {!segmentLoading && setId && segmentDetail && segmentDetail.status !== 'ok' && <div
           className={'routeInlineNotice ' + (segmentDetail.status === 'forbidden' ? 'is-muted' : 'is-warn')}
           role={segmentDetail.status === 'forbidden' ? 'status' : 'alert'}
           data-segment-detail-status={segmentDetail.status}
         >
           <p>{segmentDetail.message}</p>
           {isRetryableStatus(segmentDetail.status) && <div className="routeBlockActions">
             <button ref={segmentRetryBtnRef} type="button" className="secondary" onClick={retrySegmentPackage}>
               <RefreshCw size={14} aria-hidden="true"/>Thử tải lại bộ đoạn
             </button>
           </div>}
         </div>}

         {activeOkSegments?.warning && <p className="routeInlineNotice is-warn" role="status" data-segment-warning="true">
           {activeOkSegments.warning}
         </p>}

         {segmentSetsState?.status === 'ok' && (!setId || (!segmentLoading && activeOkSegments && activeOkSegments.segments.length === 0)) &&
           <EmptyState title="Tuyến chưa có bộ đoạn công bố."/>}

         {segments.length > 0 && <>
           {segments.length > 5 && <label className="routeSegSearch">
             <Search size={14} aria-hidden="true"/>
             <input type="search" value={segQuery} onChange={e => setSegQuery(e.target.value)} placeholder="Lọc theo số đoạn hoặc lý trình…" aria-label="Lọc đoạn"/>
           </label>}
           <p className="sub segmentSelection" aria-live="polite">{current ? 'Đang xem đoạn ' + current.sequence + ' · Km ' + station(current.startStationMeters) + ' đến Km ' + station(current.endStationMeters) : 'Chọn một đoạn để đối chiếu trên bản đồ.'}</p>
           <div className="segmentRuler" role="group" aria-label="Thước đoạn tuyến">
             {segments.map((segment, index) => <button key={segment.id} type="button"
               className="segmentRulerBar"
               aria-label={'Chọn đoạn ' + segment.sequence + ' trên thước'}
               aria-pressed={current?.id === segment.id}
               title={`Đoạn ${segment.sequence} · Km ${station(segment.startStationMeters)} – ${station(segment.endStationMeters)}`}
               style={{'--segment-color': segmentColors[index % segmentColors.length]} as CSSProperties}
               onClick={() => setSelected(segment.id)}/>)}
           </div>
           <div className="segmentList">{filteredSegments.map((segment) => {
             const colorIndex = segments.findIndex(s => s.id === segment.id);
             return <button type="button" key={segment.id} aria-pressed={current?.id === segment.id}
               style={{'--segment-color': segmentColors[colorIndex % segmentColors.length]} as CSSProperties}
               onClick={() => setSelected(segment.id)}>
               <span><strong>Đoạn {segment.sequence}</strong><small> · Km {station(segment.startStationMeters)} – {station(segment.endStationMeters)}</small></span>
               <ChevronRight size={16} aria-hidden="true"/>
             </button>;
           })}</div>
         </>}
        </aside>
       </div>

       {!isViewingOldCurrent && renderDraftApprovalBlock()}
     </>}
   </>}
   </>}
 </section>;
}
