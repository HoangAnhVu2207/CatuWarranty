import {lazy,Suspense,useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {
  ArrowLeft,ArrowRight,Clock,Eye,EyeOff,Filter,Map as MapIcon,Maximize2,
  MapPin,Minimize2,RefreshCw,Tag,Video,
} from 'lucide-react';
import {request,writeJson} from '../core/http';
import {projectRoot} from '../core/schedule';
import {useResource} from '../core/resource';
import {EmptyState,LoadingState,ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId,StatusPill} from '../shared/RecordMeta/RecordMeta';
import {defectName,reasonLabel,statusLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import {DatasetCoverageView} from '../Coverage/Coverage';
import {EvidenceDialog} from '../../components/EvidenceDialog/EvidenceDialog';
import {AnalysisPlayer,validBox,type BoundingBox,type OverlayDetection,type ScrubberMarker} from './AnalysisPlayer';
import {useCheckedCommand} from '../core/useCheckedCommand';
import {usePreviewConfig} from '../core/preview';
import './Analysis.scss';

import PositionMap from '../shared/RouteMap/RouteMap';
type Work = {workId:string;sourceVideoFileId:string;jobId:string;currentAttemptId:string;state:string;errorCode?:string};
type Job = {id:string;jobType:string;status:string;attemptNumber:number;version?:string;error?:string};
type Preview = {sourceVideoFileId:string;status:string;contentPath?:string;errorCode?:string};
type Detection = {detectionId:string;frameFileId?:string;typeCode:string|null;confidence?:number;timestampMs?:number};
type Candidate = Detection & {frameFileId:string;projectId:string;jobId:string;runId:string;attemptId:string;sourceVideoFileId:string;timestampMs:number;confidence:number;boundingBox?:BoundingBox};
type Track = {workId:string;attemptId:string;sourceVideoFileId:string;positionMeaning:string;measuredTelemetryStatus:string;
  intervals:{startMs:number;endMs:number;latitude:number;longitude:number}[]};
const pageSize = 50;
const workLabels: Record<string,string> = {
  Pending:'Đang chờ phân tích', Admitted:'Đã tiếp nhận phân tích', Running:'Đang phân tích',
  ArtifactsReady:'Đang lưu kết quả phân tích', Ingested:'Đã phân tích',
  RetryableFailed:'Phân tích thất bại', TerminalFailed:'Phân tích thất bại', Cancelled:'Đã hủy phân tích',
};
const previewLabels: Record<string,string> = {
  PENDING:'Đang chuẩn bị bản xem video.', PROCESSING:'Bản xem video đang được tạo.',
  FAILED:'Tạo bản xem video thất bại.', ABSENT:'Chưa có nguồn để tạo bản xem video.',
};

function WorkStatus({work}: {work:Work}) {
  const tone = work.state === 'Ingested' ? 'ok' : work.state === 'Cancelled' ? 'neutral'
    : work.state === 'RetryableFailed' || work.state === 'TerminalFailed' ? 'issue' : 'wait';
  return <StatusPill tone={tone}>{workLabels[work.state] ?? statusLabel(work.state)}</StatusPill>;
}

function RefreshAnalysis({refresh}: {refresh:() => void}) {
  return <button type="button" className="secondary analysisRefresh" onClick={refresh}>
    <RefreshCw size={15} aria-hidden="true"/>Kiểm tra lại phân tích
  </button>;
}

async function works(project:string,dataset:string,signal:AbortSignal) {
  const submission = await request<{projectId:string;surveyTaskId:string}>('/datasets/'+dataset,{signal});
  if (submission.projectId !== project) throw Error('Lượt nộp thuộc dự án khác.');
  const rows: Work[] = [];
  const path = projectRoot(project)+'/ai-videos?datasetId='+dataset;
  for (;;) {
    const page = await request<{items:Work[];hasMore:boolean}>(path+'&offset='+rows.length+'&limit='+pageSize,{signal});
    rows.push(...page.items);
    if (!page.hasMore) break;
    if (!page.items.length) throw Error('Danh sách lượt phân tích chưa tải đầy đủ.');
  }
  return {taskId:submission.surveyTaskId,rows};
}

function coordinatesAtMs(track:Track | undefined, work:Work, ms:number | undefined): {text:string; position?:[number,number]} {
  if (ms === undefined || !Number.isFinite(ms) ||
      track?.workId !== work.workId || track.attemptId !== work.currentAttemptId || track.sourceVideoFileId !== work.sourceVideoFileId ||
      track.positionMeaning !== 'DRONE_REFERENCE_NOT_GROUND_LOCATION' ||
      !['PAIRED_SRT','EMBEDDED_SRT','EXTERNAL_SRT'].includes(track.measuredTelemetryStatus)) {
    return {text:'Chưa có GPS đo được cho lượt này'};
  }
  const cue = track.intervals?.find(row => row.startMs <= ms && row.endMs > ms);
  if (!cue || !Number.isFinite(cue.latitude) || Math.abs(cue.latitude)>90 ||
      !Number.isFinite(cue.longitude) || Math.abs(cue.longitude)>180) return {text:'Chưa có GPS tại khung hình'};
  return {text:cue.latitude.toFixed(6)+', '+cue.longitude.toFixed(6), position:[cue.longitude,cue.latitude]};
}

function coordinates(track:Track | undefined,candidate:Candidate): {text:string; position?:[number,number]} {
  if (track?.workId !== candidate.runId || track.attemptId !== candidate.attemptId || track.sourceVideoFileId !== candidate.sourceVideoFileId ||
      track.positionMeaning !== 'DRONE_REFERENCE_NOT_GROUND_LOCATION' ||
      !['PAIRED_SRT','EMBEDDED_SRT','EXTERNAL_SRT'].includes(track.measuredTelemetryStatus)) {
    return {text:'Chưa có GPS đo được cho lượt này'};
  }
  const cue = track.intervals?.find(row => row.startMs <= candidate.timestampMs && row.endMs > candidate.timestampMs);
  if (!cue || !Number.isFinite(cue.latitude) || Math.abs(cue.latitude)>90 ||
      !Number.isFinite(cue.longitude) || Math.abs(cue.longitude)>180) return {text:'Chưa có GPS tại khung hình'};
  return {text:cue.latitude.toFixed(6)+', '+cue.longitude.toFixed(6), position:[cue.longitude,cue.latitude]};
}

function timestamp(value?: number) {
  if (value === undefined || !Number.isFinite(value) || value < 0) return 'Chưa có mốc video';
  const seconds = Math.floor(value/1000);
  const units = [Math.floor(seconds/60), seconds%60].map(unit => String(unit).padStart(2,'0'));
  return units.join(':') + ',' + String(value%1000).padStart(3,'0');
}

function shortClock(value?: number) {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '--:--';
  const seconds = Math.floor(value/1000);
  return String(Math.floor(seconds/60)).padStart(2,'0') + ':' + String(seconds%60).padStart(2,'0');
}

export function Analysis({
  project,
  dataset,
  workId,
  onSelectWork,
}: {
  project: string;
  dataset: string;
  workId?: string;
  onSelectWork?: (nextWorkId: string, replace?: boolean) => void;
}) {
  const list = useResource(project + '/' + dataset, signal => works(project, dataset, signal));
  const baseline = useResource(project + '/baseline/' + dataset, async signal => {
    try {
      const res = await request<{items?: {datasetId: string}[]}>(projectRoot(project) + '/baseline-selections', {signal});
      return Boolean(res?.items?.some(r => r.datasetId === dataset));
    } catch { return false; }
  });

  const rows = list.data?.rows ?? [];
  // BE GET /ai-videos sorts CreatedAt asc, Id asc before Skip/Take and omits CreatedAt in DTO.
  // After reading all pages, the last row is guaranteed to be the latest run.
  const latestWork = rows.length ? rows[rows.length - 1] : undefined;
  const activeWork = workId ? rows.find(row => row.workId === workId) : latestWork;

  useEffect(() => {
    if (!workId && latestWork && onSelectWork) {
      onSelectWork(latestWork.workId, true);
    }
  }, [workId, latestWork?.workId, onSelectWork]);

  const taskId = list.data?.taskId;

  if (activeWork) {
    return (
      <Player
        key={activeWork.workId + '/' + activeWork.currentAttemptId}
        project={project}
        dataset={dataset}
        taskId={taskId}
        work={activeWork}
        runs={rows}
        latestWorkId={latestWork?.workId}
        isBaseline={Boolean(baseline.data)}
        refresh={list.retry}
        onSelectRun={nextId => onSelectWork?.(nextId, false)}
      />
    );
  }

  return <section className="stack analysisRuns">
    <a className="supBack" href={workspaceHref(project, taskId ? 'surveys/' + taskId : 'surveys')}>
      <ArrowLeft size={17} aria-hidden="true"/>{taskId ? 'Về nhiệm vụ khảo sát' : 'Về danh sách nhiệm vụ khảo sát'}
    </a>
    <header className="supFeatureTitle analysisHead">
      <div>
        <h1>Video khảo sát</h1>
        <p>
          {list.data ? 'Theo dõi trạng thái xử lý AI của lượt nộp' : 'Đang kiểm tra các lượt phân tích video…'}
          {baseline.data ? ' · Mốc tham chiếu cơ sở' : ''}
        </p>
      </div>
      {list.data && <RefreshAnalysis refresh={list.retry}/>}
    </header>
    <ResourceState state={list} loading="Đang tải lượt phân tích…"/>
    {workId && list.data && (
      <EmptyState title="Lượt phân tích này không nằm trong lượt nộp đã chọn.">
        {latestWork ? (
          <a className="primary recordLink" href={workspaceHref(project, 'dataset/' + dataset + '/' + latestWork.workId)}>
            Mở lượt phân tích mới nhất <ArrowRight size={15} aria-hidden="true"/>
          </a>
        ) : 'Lượt nộp này chưa có lượt phân tích hợp lệ.'}
      </EmptyState>
    )}
    {!workId && list.data?.rows.length === 0 && (
      <EmptyState title="Chưa có lượt phân tích cho video đã nộp.">
        Hệ thống sẽ tự hiển thị video và khung phát hiện ngay khi lượt phân tích AI được tạo.
      </EmptyState>
    )}
    {list.data && <div className="panel"><DatasetCoverageView key={dataset} dataset={dataset}/></div>}
  </section>;
}

function Player({
  project,
  dataset,
  taskId,
  work,
  runs,
  latestWorkId,
  isBaseline,
  refresh,
  onSelectRun,
}: {
  project: string;
  dataset: string;
  taskId?: string;
  work: Work;
  runs: Work[];
  latestWorkId?: string;
  isBaseline: boolean;
  refresh: () => void;
  onSelectRun: (workId: string) => void;
}) {
  const [selectedId,setSelectedId] = useState<string>('');
  const [pageIndex,setPageIndex] = useState(0);
  const [videoError,setVideoError] = useState(false);
  const [videoRetry,setVideoRetry] = useState(0);
  const [large,setLarge] = useState(false);
  const [viewMode,setViewMode] = useState<'video'|'map'>('video');
  const [showOverlay,setShowOverlay] = useState(true);
  const [showLabels,setShowLabels] = useState(true);
  const [liveMs,setLiveMs] = useState<number>();
  const [playbackRate,setPlaybackRate] = useState(1);
  const [pauseAtDetection,setPauseAtDetection] = useState(false);
  const [fullscreen,setFullscreen] = useState(false);
  const [typeFilter,setTypeFilter] = useState('');
  const [minConfidence,setMinConfidence] = useState(0);
  const [jobReason,setJobReason] = useState('');
  const [candidateCache,setCandidateCache] = useState<Record<string,Candidate>>({});
  const [prefetchDone,setPrefetchDone] = useState(0);
  const {capabilities} = usePreviewConfig();
  const list = useRef<HTMLDivElement>(null);
  const root = projectRoot(project);
  const offset = pageIndex * pageSize;
  const previewResource = '/files/'+work.sourceVideoFileId+'/preview';
  const previewPath = '/api/v1'+previewResource+'/content';
  const jobPath = '/processing-jobs/'+work.jobId;

  const readPreview = async (signal?:AbortSignal) => {
    const result = await request<Preview>(previewResource,{signal});
    if (result.sourceVideoFileId !== work.sourceVideoFileId || (result.status === 'READY' && result.contentPath !== previewPath)) {
      throw Error('Nguồn bản xem video không khớp.');
    }
    return result;
  };
  const readJob = async (signal?:AbortSignal) => {
    const result = await request<Job>(jobPath,{signal});
    if (result.id !== work.jobId || result.jobType !== 'AI_ANALYSIS' || !Number.isSafeInteger(result.attemptNumber) || result.attemptNumber < 1) {
      throw Error('Thông tin công việc phân tích không khớp.');
    }
    return result;
  };
  const preview = useResource(work.sourceVideoFileId,readPreview);
  const job = useResource(work.jobId+'/'+work.currentAttemptId,readJob);
  const retryPreview = useCheckedCommand(
    (_:true,key)=>writeJson<Preview>(previewResource+'/retry','POST','{}',key),
    async receipt=>{
      if (receipt.sourceVideoFileId!==work.sourceVideoFileId) throw Error('Phản hồi tạo lại bản xem không khớp video.');
      return readPreview();
    },
    ()=>{setVideoError(false);preview.retry();},
  );
  const retryJob = useCheckedCommand(
    (input:{version:string;reason:string;attempt:number},key)=>writeJson<Job>(jobPath+'/retry','POST',JSON.stringify({reason:input.reason}),key,input.version),
    async (receipt,input)=>{
      if (receipt.id!==work.jobId || receipt.attemptNumber!==input.attempt+1) throw Error('Phản hồi phân tích lại không khớp công việc.');
      const fresh = await readJob();
      if (fresh.attemptNumber<receipt.attemptNumber) throw Error('Chưa đọc được lần xử lý mới.');
      return fresh;
    },
    ()=>{setJobReason('');refresh();},
  );
  const track = useResource(work.workId,signal => request<Track>(root+'/ai-videos/'+work.workId+'/telemetry',{signal}));
  const page = useResource(work.jobId+'/'+offset,async signal => {
    if (work.state !== 'Ingested') return {items:[] as Detection[],hasMore:false};
    const result = await request<{jobId:string;attemptId:string;items:Detection[];hasMore:boolean}>(
      root+'/ai-jobs/'+work.jobId+'/detections?offset='+offset+'&limit='+pageSize,{signal});
    if (result.jobId !== work.jobId || result.attemptId !== work.currentAttemptId) {
      throw Error('Lượt phân tích đã thay đổi. Hãy kiểm tra lại phân tích.');
    }
    return result;
  });

  // Prefetch song song có giới hạn (8 req/lượt) để lấy timestampMs và sắp xếp danh sách theo thời gian video tăng dần
  useEffect(() => {
    const items = page.data?.items ?? [];
    if (!items.length) { setPrefetchDone(0); return; }
    const controller = new AbortController();
    let completed = 0;
    const queue = items.filter(item => {
      if (candidateCache[item.detectionId]) { completed++; return false; }
      return true;
    });
    setPrefetchDone(completed);
    if (!queue.length) return () => controller.abort();

    const fetched: Record<string, Candidate> = {};
    let cursor = 0;
    async function worker() {
      while (!controller.signal.aborted && cursor < queue.length) {
        const item = queue[cursor++];
        try {
          const detail = await request<Candidate>(root+'/ai-candidates/'+item.detectionId,{signal:controller.signal});
          if (!controller.signal.aborted && detail.detectionId === item.detectionId && detail.projectId === project &&
              detail.sourceVideoFileId === work.sourceVideoFileId && detail.attemptId === work.currentAttemptId &&
              detail.jobId === work.jobId && detail.runId === work.workId) {
            fetched[detail.detectionId] = detail;
          }
        } catch {
          // Bỏ qua lỗi từng item khi prefetch; khi người dùng chọn trực tiếp sẽ tải lại có báo lỗi rõ
        } finally {
          if (!controller.signal.aborted) {
            completed++;
            setPrefetchDone(completed);
          }
        }
      }
    }
    const workers = Array.from({length: Math.min(12, queue.length)}, () => worker());
    void Promise.all(workers).then(() => {
      if (!controller.signal.aborted && Object.keys(fetched).length > 0) {
        setCandidateCache(prev => ({...prev, ...fetched}));
      }
    });
    return () => controller.abort();
  }, [page.data, project, root, work.currentAttemptId, work.jobId, work.sourceVideoFileId, work.workId]);

  const rawItems = page.data?.items ?? [];
  const enrichedItems = useMemo(() => {
    const mapped = rawItems.map((item, idx) => {
      const cached = candidateCache[item.detectionId];
      const ts = cached?.timestampMs ?? item.timestampMs;
      const conf = cached?.confidence ?? item.confidence;
      return {item, cached, ts, conf, origIdx: idx};
    });
    // Sắp xếp tăng dần theo thời gian video (timestampMs ASC); mục chưa tải xong xếp sau theo thứ tự gốc
    return mapped.sort((a, b) => {
      const aHas = typeof a.ts === 'number' && Number.isFinite(a.ts);
      const bHas = typeof b.ts === 'number' && Number.isFinite(b.ts);
      if (aHas && bHas) return (a.ts! - b.ts!) || (a.origIdx - b.origIdx);
      if (aHas) return -1;
      if (bHas) return 1;
      return a.origIdx - b.origIdx;
    });
  }, [rawItems, candidateCache]);

  const defectOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of enrichedItems) {
      const code = row.item.typeCode ?? 'UNKNOWN';
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return [...counts.entries()];
  }, [enrichedItems]);

  const visibleItems = useMemo(() => enrichedItems.filter(row => {
    if (typeFilter && (row.item.typeCode ?? 'UNKNOWN') !== typeFilter) return false;
    if (minConfidence > 0 && (row.conf ?? 0) * 100 < minConfidence) return false;
    return true;
  }), [enrichedItems, typeFilter, minConfidence]);

  const edgeRef = useRef<'first' | 'last'>('first');

  // Bảo đảm luôn giữ phát hiện hợp lệ khi đổi trang hoặc lọc
  const activePos = useMemo(() => {
    if (!visibleItems.length) return -1;
    const found = selectedId ? visibleItems.findIndex(r => r.item.detectionId === selectedId) : -1;
    if (found >= 0) return found;
    return edgeRef.current === 'last' ? visibleItems.length - 1 : 0;
  }, [visibleItems, selectedId]);

  const activeEntry = activePos >= 0 ? visibleItems[activePos] : undefined;
  const row = activeEntry?.item;

  const candidate = useResource(row && !activeEntry?.cached ? row.detectionId : 'cached-or-none', async signal => {
    if (!row || activeEntry?.cached) return activeEntry?.cached ?? null;
    const result = await request<Candidate>(root+'/ai-candidates/'+row.detectionId,{signal});
    if (result.detectionId !== row.detectionId || result.projectId !== project ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(result.frameFileId) ||
        (row.frameFileId && result.frameFileId !== row.frameFileId) || result.sourceVideoFileId !== work.sourceVideoFileId ||
        result.attemptId !== work.currentAttemptId || result.jobId !== work.jobId || result.runId !== work.workId) {
      throw Error('Nguồn ảnh và lượt phân tích không khớp.');
    }
    setCandidateCache(prev => ({...prev, [result.detectionId]: result}));
    return result;
  });

  const detection = activeEntry?.cached ?? (row ? candidate.data ?? undefined : undefined);
  const liveGps = liveMs !== undefined ? coordinatesAtMs(track.data, work, liveMs) : undefined;
  const detectionGps = detection ? coordinates(track.data,detection) : undefined;
  const gps = liveGps?.position ? liveGps : detectionGps;
  const confidence = detection && Number.isFinite(detection.confidence)
    ? (100*detection.confidence).toLocaleString('vi-VN',{maximumFractionDigits:1})+'%' : '';
  const playable = !videoError && preview.data?.status === 'READY';
  const failed = work.state === 'RetryableFailed' || work.state === 'TerminalFailed';
  const canRetryJob = capabilities.retryAnalysis && work.state==='RetryableFailed' && job.data?.status==='FAILED' && job.data.version;
  const errorCode = work.errorCode ?? (failed && job.data?.status === 'FAILED' ? job.data.error : undefined);

  const hasPrev = activePos > 0 || pageIndex > 0;
  const hasNext = (activePos >= 0 && activePos + 1 < visibleItems.length) || Boolean(page.data?.hasMore);
  const hasSelection = Boolean(row);

  const selectById = useCallback((id: string) => {
    setLarge(false);
    edgeRef.current = 'first';
    setSelectedId(id);
  }, []);

  const goPrev = useCallback(() => {
    if (activePos > 0) selectById(visibleItems[activePos - 1].item.detectionId);
    else if (pageIndex > 0) { setLarge(false); edgeRef.current = 'last'; setSelectedId(''); setPageIndex(p => p - 1); }
  }, [activePos, pageIndex, selectById, visibleItems]);

  const goNext = useCallback(() => {
    if (activePos >= 0 && activePos + 1 < visibleItems.length) selectById(visibleItems[activePos + 1].item.detectionId);
    else if (page.data?.hasMore) { setLarge(false); edgeRef.current = 'first'; setSelectedId(''); setPageIndex(p => p + 1); }
  }, [activePos, page.data?.hasMore, selectById, visibleItems]);

  // Phím tắt desktop: ArrowLeft / ArrowRight để chuyển lỗi khi không nhập liệu
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (large) return;
      const t = e.target as HTMLElement | null;
      if (t && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'VIDEO'].includes(t.tagName)) return;
      if (e.key === 'ArrowLeft' && hasPrev) { e.preventDefault(); goPrev(); }
      else if (e.key === 'ArrowRight' && hasNext) { e.preventDefault(); goNext(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, hasNext, hasPrev, large]);

  useLayoutEffect(() => {
    const panel = list.current;
    const active = panel?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!panel || !active) return;
    const panelTop = panel.getBoundingClientRect().top;
    const itemTop = active.getBoundingClientRect().top-panelTop;
    if (itemTop < 0) panel.scrollTop += itemTop;
    else if (itemTop+active.offsetHeight > panel.clientHeight) panel.scrollTop += itemTop+active.offsetHeight-panel.clientHeight;
  },[activePos, page.data]);

  const markers: ScrubberMarker[] = useMemo(() =>
    visibleItems.filter(r => typeof r.ts === 'number' && Number.isFinite(r.ts)).map(r => ({
      id: r.item.detectionId,
      timestampMs: r.ts!,
      confidence: r.conf,
      label: defectName(r.item.typeCode),
      active: r.item.detectionId === row?.detectionId,
    })), [visibleItems, row?.detectionId]);

  const overlayDetections: OverlayDetection[] = useMemo(() =>
    visibleItems.flatMap(r => {
      const box = r.cached?.boundingBox;
      if (!validBox(box) || typeof r.ts !== 'number' || !Number.isFinite(r.ts)) return [];
      const confPct = r.conf !== undefined && Number.isFinite(r.conf)
        ? `${Math.round(r.conf * 100)}%` : '';
      return [{
        detectionId: r.item.detectionId,
        timestampMs: r.ts,
        boundingBox: box,
        confidence: r.conf,
        label: [defectName(r.item.typeCode), confPct].filter(Boolean).join(' · '),
        active: r.item.detectionId === row?.detectionId,
      }];
    }), [visibleItems, row?.detectionId]);

  const name = detection ? defectName(detection.typeCode) : row ? defectName(row.typeCode) : '';
  const retryMedia = () => {
    setVideoError(false);
    setVideoRetry(value => value+1);
    preview.retry();
  };
  const totalLabel = visibleItems.length ? `${offset + activePos + 1} / ${page.data?.hasMore ? offset + visibleItems.length + '+' : offset + visibleItems.length}` : '—';
  const sortingProgress = rawItems.length > 0 && prefetchDone < rawItems.length;

  return <section className={'stack analysisScreen' + (fullscreen ? ' isFullscreen' : '')} data-active-work={work.workId}>
    <a className="supBack" href={workspaceHref(project, taskId ? 'surveys/' + taskId : 'surveys')}>
      <ArrowLeft size={17} aria-hidden="true"/>{taskId ? 'Về nhiệm vụ khảo sát' : 'Về danh sách nhiệm vụ khảo sát'}
    </a>
    <header className="analysisHead">
      <div className="analysisHeadLeft">
        <h1>Video khảo sát</h1>
        <div className="analysisRunFacts">
          <WorkStatus work={work}/>
          {isBaseline && <StatusPill tone="ok">Mốc cơ sở</StatusPill>}
          {latestWorkId === work.workId && runs.length > 1 && <StatusPill tone="ok">Lượt mới nhất</StatusPill>}
          <ShortId value={work.workId} label="mã lượt phân tích" compact/>
          {job.data && <span>Lần xử lý {job.data.attemptNumber}</span>}
          {job.error && <span title={job.error}>Chưa đọc được số lần xử lý</span>}
          {errorCode && <span title={errorCode}>{reasonLabel(errorCode)}</span>}
        </div>
      </div>
      <div className="analysisHeadActions">
        {runs.length > 1 && (
          <label className="analysisRunPicker">
            <span>Lượt phân tích</span>
            <select
              aria-label="Chọn lượt phân tích video"
              value={work.workId}
              onChange={event => onSelectRun(event.target.value)}
            >
              {runs.map((run, idx) => {
                const isLatest = idx === runs.length - 1;
                const stateText = workLabels[run.state] ?? statusLabel(run.state);
                return (
                  <option key={run.workId} value={run.workId}>
                    {`Lượt #${idx + 1} · #${run.workId.slice(0, 4)} · ${stateText}${isLatest ? ' (Mới nhất)' : ''}`}
                  </option>
                );
              })}
            </select>
          </label>
        )}
        <RefreshAnalysis refresh={refresh}/>
        <button type="button" className="secondary" onClick={() => setFullscreen(v => !v)}
          aria-label={fullscreen ? 'Thu nhỏ màn hình' : 'Phóng toàn màn hình'}>
          {fullscreen ? <Minimize2 size={15} aria-hidden="true"/> : <Maximize2 size={15} aria-hidden="true"/>}
        </button>
      </div>
    </header>

    {capabilities.retryAnalysis && (canRetryJob || retryJob.status.busy || retryJob.status.stale || retryJob.status.unresolved) &&
      <form className="panel analysisRetry" onSubmit={event=>{
        event.preventDefault();
        if (canRetryJob && job.data?.version && jobReason.trim()) {
          void retryJob.execute({version:job.data.version,reason:jobReason.trim(),attempt:job.data.attemptNumber});
        }
      }}>
        <label>Lý do phân tích lại<input value={jobReason} onChange={event=>setJobReason(event.target.value)}
          required maxLength={1000} disabled={retryJob.status.busy||retryJob.status.unresolved}/></label>
        <button type="submit" className="secondary" disabled={!canRetryJob||!jobReason.trim()||retryJob.status.busy||retryJob.status.stale||retryJob.status.unresolved}>
          {retryJob.status.busy?'Đang gửi…':'Phân tích lại'}
        </button>
        {retryJob.status.error && <p role="status">{retryJob.status.error}</p>}
        {retryJob.status.stale && <button className="secondary" type="button" onClick={()=>{retryJob.reset();job.retry();}}>Tải lại phiên bản công việc</button>}
        {retryJob.status.unresolved && <button className="secondary" type="button" onClick={()=>void retryJob.execute()}>Kiểm tra lệnh phân tích lại</button>}
      </form>}

    <div className="analysisWorkspace">
      <div className="panel analysisVideoCol">
        <div className="analysisModeBar">
          <div className="analysisModeTabs" role="group" aria-label="Chế độ xem">
            <button type="button" aria-pressed={viewMode === 'video'} onClick={() => setViewMode('video')}>
              <Video size={15} aria-hidden="true"/>Video &amp; Khung AI
            </button>
            <button type="button" aria-pressed={viewMode === 'map'} onClick={() => setViewMode('map')}>
              <MapIcon size={15} aria-hidden="true"/>Bản đồ GIS
            </button>
          </div>
          <div className="analysisQuickTools">
            <button type="button" className={'secondary analysisToggleBtn' + (showOverlay ? ' isOn' : '')}
              aria-pressed={showOverlay} onClick={() => setShowOverlay(v => !v)}>
              {showOverlay ? <Eye size={14} aria-hidden="true"/> : <EyeOff size={14} aria-hidden="true"/>}
              Khung AI
            </button>
            <button type="button" className={'secondary analysisToggleBtn' + (showLabels && showOverlay ? ' isOn' : '')}
              aria-pressed={showLabels} disabled={!showOverlay} onClick={() => setShowLabels(v => !v)}>
              <Tag size={14} aria-hidden="true"/>
              Nhãn lỗi
            </button>
            <label className="analysisSpeed">
              <span>Tốc độ</span>
              <select value={playbackRate} onChange={e => setPlaybackRate(Number(e.target.value))} aria-label="Tốc độ phát video">
                <option value={0.5}>0.5x</option>
                <option value={1}>1x</option>
                <option value={1.5}>1.5x</option>
                <option value={2}>2x</option>
              </select>
            </label>
            <label className="analysisPauseCheck">
              <input type="checkbox" checked={pauseAtDetection} onChange={e => setPauseAtDetection(e.target.checked)}/>
              <span>Dừng tại lỗi</span>
            </label>
          </div>
        </div>

        {viewMode === 'map' ? <div className="analysisGisPane">
          {gps?.position ? <Suspense fallback={<LoadingState label="Đang tải bản đồ GIS…"/>}>
            <PositionMap project={project} position={gps.position}/>
          </Suspense> : <EmptyState title="Chưa có tọa độ GPS tại khung hình này.">
            {gps?.text || 'Bản đồ GIS sẽ hiển thị khi video có telemetry SRT đã xác minh.'}
          </EmptyState>}
        </div> : playable
          ? <AnalysisPlayer key={videoRetry} src={previewPath} detection={detection}
              detections={overlayDetections}
              showOverlay={showOverlay} showLabels={showLabels} playbackRate={playbackRate} pauseAtDetection={pauseAtDetection}
              markers={markers} onSelectMarker={selectById} onTimeUpdateMs={setLiveMs}
              label={detection ? [name,confidence].filter(Boolean).join(' · ') : undefined}
              onError={() => setVideoError(true)}/>
          : <div className="analysisPlaceholder">
              {preview.data === undefined ? <ResourceState state={preview} loading="Đang tải video khảo sát…"/>
                : <EmptyState title={videoError ? 'Chưa phát được video.' : previewLabels[preview.data.status] ?? 'Bản xem video chưa sẵn sàng.'}>
                  {preview.data.status === 'FAILED' && preview.data.errorCode &&
                    <p className="analysisPreviewCode" title={preview.data.errorCode}>{reasonLabel(preview.data.errorCode)}</p>}
                  <div className="analysisPreviewActions">
                    <button className="secondary" type="button" onClick={retryMedia}>Kiểm tra lại video</button>
                    {capabilities.retryVideoPreview && preview.data.status==='FAILED' && !retryPreview.status.unresolved &&
                      <button className="secondary" type="button" disabled={retryPreview.status.busy} onClick={()=>void retryPreview.execute(true)}>
                        {retryPreview.status.busy?'Đang gửi…':'Tạo lại bản xem'}
                      </button>}
                  </div>
                </EmptyState>}
            </div>}
        {retryPreview.status.error && <p role="status">{retryPreview.status.error}</p>}
        {retryPreview.status.unresolved && <button type="button" className="secondary" onClick={()=>void retryPreview.execute()}>Kiểm tra lệnh tạo bản xem</button>}

        <div className="analysisNav" aria-label="Chuyển phát hiện">
          <button className="secondary" aria-disabled={!hasPrev} onClick={() => {if (hasPrev) goPrev();}}>
            <ArrowLeft size={16} aria-hidden="true"/>Lỗi trước
          </button>
          <span className="analysisNavCount" aria-live="polite">
            <strong>{hasSelection ? `Lỗi ${offset + activePos + 1}` : '—'}</strong>
            {hasSelection && visibleItems.length > 0 && <small> / {offset + visibleItems.length}{page.data?.hasMore ? '+' : ''}</small>}
          </span>
          <button className="secondary" aria-disabled={!hasNext} onClick={() => {if (hasNext) goNext();}}>
            Lỗi sau<ArrowRight size={16} aria-hidden="true"/>
          </button>
        </div>

        {/* Thanh Minh chứng & GPS gọn ngay dưới player (khớp trọn trong 100vh 24 inch) */}
        {(hasSelection || (!page.data && !page.error)) && <article className="analysisCompactProof">
          {detection ? <CompactEvidenceBar key={detection.detectionId} detection={detection} name={name}
            confidence={confidence} gpsText={gps?.text} track={track} hasGpsMap={Boolean(gps?.position)}
            mapOpen={viewMode === 'map'}
            onToggleMap={() => setViewMode(m => m === 'map' ? 'video' : 'map')} onOpenLarge={() => setLarge(true)}/>
            : <div className="analysisProofLoading">
              {row ? <ResourceState state={candidate} loading="Đang tải minh chứng phát hiện…"/>
                : page.error ? <EmptyState title="Chưa mở được phát hiện."/>
                : <LoadingState label="Đang chọn phát hiện…"/>}
            </div>}
        </article>}
      </div>

      <aside className="panel analysisDetectionsCol" aria-label="Danh sách phát hiện AI">
        <div className="analysisDetectionsHead">
          <div>
            <h2>Phát hiện AI {rawItems.length > 0 && <span className="analysisBadgeCount">{visibleItems.length}</span>}</h2>
            <p className="analysisSortNote">
              <Clock size={12} aria-hidden="true"/>
              {!page.data ? 'Đang tải danh sách phát hiện…'
                : sortingProgress ? `Đang sắp xếp theo thời gian (${prefetchDone}/${rawItems.length})…`
                : 'Đã sắp tăng dần theo thời gian video'}
            </p>
          </div>
        </div>

        {rawItems.length > 0 && <div className="analysisFilters">
          <label className="analysisFilterSelect">
            <Filter size={13} aria-hidden="true"/>
            <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="Lọc loại lỗi">
              <option value="">Tất cả loại ({rawItems.length})</option>
              {defectOptions.map(([code, count]) => <option key={code} value={code}>
                {defectName(code === 'UNKNOWN' ? null : code)} ({count})
              </option>)}
            </select>
          </label>
          <select value={minConfidence} onChange={e => setMinConfidence(Number(e.target.value))} aria-label="Ngưỡng độ tin cậy">
            <option value={0}>Mọi độ tin cậy</option>
            <option value={50}>≥ 50%</option>
            <option value={70}>≥ 70%</option>
          </select>
        </div>}

        <ResourceState state={page} loading="Đang tải danh sách phát hiện…"/>
        {page.data?.items.length === 0 && <EmptyState title={work.state === 'Ingested' ? 'Không có phát hiện.'
          : failed || work.state === 'Cancelled' ? 'Lượt này không có kết quả.' : 'Lượt này chưa có kết quả.'}/>}
        {rawItems.length > 0 && !visibleItems.length && <EmptyState title="Không có phát hiện khớp bộ lọc.">
          <button type="button" className="secondary" onClick={() => { setTypeFilter(''); setMinConfidence(0); }}>Xóa bộ lọc</button>
        </EmptyState>}

        <div ref={list} className={'analysisList'+(hasSelection && !page.data ? ' analysisListPending' : '')}>
          {visibleItems.map((entry, localIndex) => {
            const isCurrent = entry.item.detectionId === row?.detectionId;
            const confText = entry.conf !== undefined && Number.isFinite(entry.conf)
              ? `${Math.round(entry.conf * 100)}%` : '';
            const confTone = (entry.conf ?? 0) >= 0.7 ? 'isHigh' : (entry.conf ?? 0) >= 0.45 ? 'isMid' : 'isLow';
            return <button className="analysisItemBtn" type="button" key={entry.item.detectionId}
              aria-current={isCurrent ? 'true' : undefined} onClick={() => selectById(entry.item.detectionId)}>
              <span className="analysisItemTime">{shortClock(entry.ts)}</span>
              <span className="analysisItemBody">
                <strong>{defectName(entry.item.typeCode)}</strong>
                {confText && <span className={'analysisItemConf ' + confTone}>{confText}</span>}
              </span>
              <small className="analysisItemIdx">Lỗi {offset + localIndex + 1}</small>
            </button>;
          })}
        </div>
      </aside>
    </div>

    <div className="panel"><DatasetCoverageView key={dataset} dataset={dataset}/></div>

    {large && detection && <EvidenceDialog
      title="Ảnh phát hiện AI"
      subtitle={`${name} · Lỗi ${totalLabel} · Mốc ${timestamp(detection.timestampMs)}${confidence ? ' · Độ tin cậy ' + confidence : ''}`}
      hasPrev={hasPrev} hasNext={hasNext} onPrev={goPrev} onNext={goNext}
      onClose={() => setLarge(false)}>
      <FrameImage source={detection} alt="Ảnh phát hiện AI phóng lớn"/>
    </EvidenceDialog>}
  </section>;
}

function FrameImage({source,alt,onLoad,onError}: {source:Candidate;alt:string;onLoad?:()=>void;onError?:()=>void}) {
  const box = source.boundingBox;
  const [size,setSize] = useState<{width:number;height:number}>();
  return <div className="sourceFrame">
    <img data-detection={source.detectionId} src={'/api/v1/files/'+source.frameFileId+'/content'} alt={alt}
      onLoad={event => {
        const {naturalWidth:width,naturalHeight:height} = event.currentTarget;
        if (width && height) setSize({width,height});
        onLoad?.();
      }} onError={onError}/>
    {size && validBox(box) && <svg className="sourceFrameBox" data-testid="frame-detection-box"
      viewBox={'0 0 '+size.width+' '+size.height} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <rect x={box.x*size.width} y={box.y*size.height} width={box.width*size.width} height={box.height*size.height}
        vectorEffect="non-scaling-stroke"/>
    </svg>}
  </div>;
}

function CompactEvidenceBar({detection,name,confidence,gpsText,track,hasGpsMap,mapOpen,onToggleMap,onOpenLarge}: {
  detection:Candidate; name:string; confidence:string; gpsText?:string;
  track:ReturnType<typeof useResource<Track>>; hasGpsMap:boolean; mapOpen:boolean;
  onToggleMap:()=>void; onOpenLarge:()=>void;
}) {
  const [attempt,setAttempt] = useState(0);
  const [status,setStatus] = useState<'loading'|'ready'|'error'>('loading');
  return <div className="analysisProofBar">
    <button type="button" className="analysisThumbBtn analysisFrameStage" disabled={status === 'error'} onClick={onOpenLarge}
      aria-label="Phóng to khung hình" title="Bấm để phóng to và thu phóng ảnh gốc">
      {status !== 'error' ? <FrameImage key={attempt} source={detection} alt="Ảnh phát hiện AI"
        onLoad={() => setStatus('ready')} onError={() => setStatus('error')}/>
        : <span className="analysisThumbErr">Lỗi ảnh</span>}
      <span className="analysisThumbZoom"><Maximize2 size={13} aria-hidden="true"/></span>
    </button>
    <div className="analysisProofMeta">
      <div className="analysisProofTop">
        <h3>{name}</h3>
        <span className="analysisProofClock">Mốc {timestamp(detection.timestampMs)}{confidence && ` · Độ tin cậy ${confidence}`}</span>
      </div>
      <div className="analysisProofGps">
        <strong><MapPin size={13} aria-hidden="true"/>Vị trí thiết bị bay (GPS):</strong>
        {track.data ? <span data-testid="detection-gps">{gpsText}</span>
          : track.error ? <span>Chưa đọc được telemetry GPS</span> : <span>Đang đối chiếu GPS…</span>}
      </div>
    </div>
    <div className="analysisProofActions">
      {status === 'error' ? <button className="secondary" type="button" onClick={() => {setStatus('loading');setAttempt(v => v+1);}}>Thử tải lại ảnh</button>
        : <button type="button" className="secondary" disabled={status !== 'ready'} onClick={onOpenLarge}>
          <Maximize2 size={15} aria-hidden="true"/>Mở ảnh lớn
        </button>}
      {hasGpsMap && <button type="button" className="secondary"
        aria-label={mapOpen ? 'Đóng bản đồ' : 'Xem vị trí thiết bị bay trên bản đồ'}
        onClick={onToggleMap}>
        <MapPin size={15} aria-hidden="true"/>{mapOpen ? 'Đóng bản đồ' : 'Xem bản đồ'}
      </button>}
    </div>
  </div>;
}
