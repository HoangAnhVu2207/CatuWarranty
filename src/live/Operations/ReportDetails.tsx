import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ArrowUpRight,Download,FileText} from 'lucide-react';
import {ApiError,errorText,request,writeJson} from '../core/http';
import {dateTime,useResource} from '../core/resource';
import {EmptyState,ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId,StatusPill} from '../shared/RecordMeta/RecordMeta';
import {defectName,formatDateTime,metricLabel,statusLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import {readEntryContext,writeEntryContext} from '../core/scrollHistory';
import {normalRepairs,repairItemHref} from '../Repairs/repairs.api';
import {useCheckedCommand} from '../core/useCheckedCommand';
import {usePreviewConfig} from '../core/preview';
import {
  downloadExport,exportPending,exportStatus,getExport,getManifest,guid,reportReason,
  type Availability,type ExportJob,type ExportRow,type Page,type ReportEvent,type ReportItem,type SourceRef,
} from './reporting.api';
import '../shared/RecordMeta/Records.scss';
import './ReportDetails.scss';

const sourceTypes: Record<string,string> = {
  RepairItem:'Hạng mục sửa chữa', Case:'Hồ sơ phản ánh', Report:'Phản ánh',
  Defect:'Khiếm khuyết', SurveyTask:'Nhiệm vụ khảo sát', SurveyRequest:'Nhiệm vụ khảo sát',
  FieldInspectionTask:'Nhiệm vụ hiện trường', SurveyDataVersion:'Phiên bản dữ liệu khảo sát',
  RoadSegment:'Đoạn tuyến', DatasetAssessment:'Đánh giá dữ liệu', RepairDecision:'Quyết định sửa chữa',
  DossierContent:'Nội dung hồ sơ xuất',
};
const eventLabels: Record<string,string> = {
  survey_task_created:'Đã tạo nhiệm vụ khảo sát', survey_task_accept:'Đã nhận nhiệm vụ khảo sát',
  survey_dataset_submitted:'Đã nộp dữ liệu khảo sát', 'AI_ATTEMPT.Ingested':'Đã ghi kết quả phân tích AI',
  'REPAIR.PROPOSED':'Đã lập phương án sửa chữa', 'REPAIR.APPROVED':'Đã duyệt phương án',
  'REPAIR.ASSIGNED':'Đã giao sửa chữa', 'REPAIR.PM_REVIEWED':'Quản lý dự án đã xem báo cáo sửa chữa',
  'REPAIR.SUBMITTED':'Đã nộp báo cáo sửa chữa', repair_attempt_intake:'Đã tiếp nhận minh chứng sửa chữa',
  repair_attempt_reviewed:'Đã xem xét minh chứng sửa chữa', repair_final_confirmed:'Đã xác nhận hoàn tất sửa chữa',
  repair_execution_start:'Đã bắt đầu sửa chữa', repair_execution_finish:'Đã hoàn thành thi công sửa chữa',
  repair_assessment:'Đã ghi nhận đánh giá sửa chữa', 'FIELD.ASSIGNED':'Đã giao nhiệm vụ hiện trường',
  'FIELD.ACCEPTED':'Đã nhận nhiệm vụ hiện trường', 'FIELD.STARTED':'Đã bắt đầu nhiệm vụ hiện trường',
  'FIELD.SUBMITTED':'Đã nộp kết quả hiện trường', 'FIELD.REVIEWED':'Đã xem xét kết quả hiện trường',
};
export const reportStateLabel = (value:string) => ({
  UNREPAIRED:'Chưa sửa chữa', REPORTED_AWAITING_REVIEW:'Đã nộp, chờ xem xét',
}[value] ?? statusLabel(value));

function SourceLink({source,project,repairPacks}: {source:SourceRef; project:string; repairPacks?:Map<string,string>}) {
  if (!guid.test(source.id)) return null;
  let href: string | undefined;
  if (source.type==='RepairItem') {
    const pack = repairPacks?.get(source.id);
    if (pack) href = repairItemHref(project,pack,source.id);
  }
  if (source.type==='Case') href = workspaceHref(project,'cases/'+source.id);
  if (source.type==='SurveyTask' || source.type==='SurveyRequest') href = workspaceHref(project,'surveys/'+source.id);
  if (source.type==='FieldInspectionTask') href = workspaceHref(project,'field/'+source.id);
  const label = sourceTypes[source.type] ?? 'Hồ sơ nguồn';
  const linkLabel = 'Mở '+label.toLocaleLowerCase('vi');
  return <span className="reportSource">
    {href ? <a className="reportTextLink" href={href} aria-label={linkLabel+' #'+source.id.slice(0,4)}>
      {linkLabel} <ArrowUpRight size={15} aria-hidden="true"/>
    </a> : label}
    <ShortId value={source.id} label={'mã '+label.toLocaleLowerCase('vi')}/>
  </span>;
}

export function ReportPager({previous,next,onPrevious,onNext}: {
  previous:boolean; next:boolean; onPrevious:()=>void; onNext:()=>void;
}) {
  if (!previous && !next) return null;
  return <nav className="recordActions" aria-label="Phân trang kết quả">
    <button className="secondary" type="button" disabled={!previous} onClick={onPrevious}>Trang trước</button>
    <button className="secondary" type="button" disabled={!next} onClick={onNext}>Trang sau</button>
  </nav>;
}

type Rows = Page<ReportItem|ReportEvent> & {metric?:string; availability:Availability};

export function ReportDetails({project,query,detail,onSettled}: {project:string; query:URLSearchParams; detail:string; onSettled?:()=>void}) {
  const [cursors,setCursors] = useState<string[]>([]);
  const timeline = detail==='timeline';
  const args = new URLSearchParams(query);
  args.set('pageSize','25');
  const cursor = cursors.at(-1);
  if (cursor) args.set('cursor',cursor);
  if (timeline) {
    args.set('aggregateType','Project');
    args.set('aggregateId',project);
  } else args.set('metric',detail);
  const path = '/projects/'+project+'/reports/'+(timeline?'timeline':'items')+'?'+args;
  const state = useResource(path,async signal=>{
    const result = await request<Rows>(path,{signal});
    if (!timeline && (result.metric!==detail || result.items.some(row=>!('metric' in row) || row.metric!==detail))) {
      throw Error('Hồ sơ nguồn không khớp với chỉ số đã chọn.');
    }
    return result;
  });
  const rows = state.data?.items;
  const hasRepairs = rows?.some(row=>('eventId' in row ? row.source : row)?.type==='RepairItem');
  const packs = useResource(hasRepairs ? project+'/report-repairs' : '',async signal=>hasRepairs
    ? new Map((await normalRepairs(project,signal)).filter(row=>row.item.projectId===project).map(row=>[row.item.id,row.pack]))
    : null);
  const settled = (state.data !== undefined || Boolean(state.error))
    && (!hasRepairs || packs.data !== undefined || Boolean(packs.error));
  useLayoutEffect(() => {
    if (settled) onSettled?.();
  }, [settled, onSettled]);
  return <section className="reportDetails stack">
    <h3>{timeline?'Dòng thời gian':metricLabel(detail)}</h3>
    <ResourceState state={state} loading="Đang tải dữ liệu đối chiếu…"/>
    {state.data?.availability.reasonCodes.length ? <p className="recordFacts">{state.data.availability.reasonCodes.map(reportReason).join(' · ')}</p> : null}
    {rows?.length===0 && <EmptyState title={timeline?'Chưa có sự kiện trong kỳ đã chọn.':'Chưa có mục trong kỳ đã chọn.'}/>}
    {hasRepairs && <ResourceState state={packs} loading="Đang xác minh liên kết đến hạng mục sửa chữa…"/>}
    {!!rows?.length && (timeline ? <div className="reportTimelineWrap">
      <table className="reportTimelineTable" aria-label="Dòng thời gian lịch sử dự án">
        <thead><tr><th scope="col">Thời gian</th><th scope="col">Người thực hiện</th><th scope="col">Sự kiện</th><th scope="col">Hồ sơ nguồn</th></tr></thead>
        <tbody>{rows.map(row => 'eventId' in row && <tr key={row.source?.type+'/'+row.eventId}>
          <td className="reportTimeCell"><time dateTime={row.occurredAt}>{formatDateTime(row.occurredAt)}</time></td>
          <td>{row.actorDisplay || 'Hệ thống'}</td>
          <td><strong>{eventLabels[row.action] ?? 'Đã ghi nhận thay đổi'}</strong></td>
          <td>{row.source ? <SourceLink source={row.source} project={project} repairPacks={packs.data ?? undefined}/> : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div> : <table className="reportTable">
      <thead><tr><th scope="col">Hồ sơ nguồn</th><th scope="col">Trạng thái</th></tr></thead>
      <tbody>{rows.map(row=>!('eventId' in row) && <tr key={row.id}>
        <td><SourceLink source={row} project={project} repairPacks={packs.data ?? undefined}/>
          {row.band && <span className="recordFacts">{defectName(row.band)}</span>}
        </td>
        <td>{row.status ? <StatusPill>{reportStateLabel(row.status)}</StatusPill> : '—'}</td>
      </tr>)}</tbody>
    </table>)}
    <ReportPager previous={!!cursor} next={!!state.data?.nextCursor}
      onPrevious={()=>setCursors(values=>values.slice(0,-1))}
      onNext={()=>{if (state.data?.nextCursor) setCursors(values=>[...values,state.data!.nextCursor!]);}}/>
  </section>;
}

function Manifest({
  project,
  job,
  path,
  repairItem,
  manifestOpen = false,
  onManifestOpenChange,
  onSettled,
}: {
  project:string;
  job:ExportJob;
  path:string;
  repairItem?:string;
  manifestOpen?:boolean;
  onManifestOpenChange?:(open:boolean)=>void;
  onSettled?:(settled:boolean)=>void;
}) {
  const state = useResource(path+'/manifest/'+job.snapshotHash,signal=>getManifest(path+'/manifest',job,repairItem,signal));
  const [download,setDownload] = useState({busy:false,error:''});
  const started = useRef(false);
  const content = '/api/v1'+path+'/content';
  const manifest = state.data;
  const settled = state.data !== undefined || Boolean(state.error);
  useLayoutEffect(()=>{
    onSettled?.(settled);
    return ()=>onSettled?.(false);
  },[settled,onSettled]);
  async function save() {
    if (started.current) return;
    started.current = true;
    setDownload({busy:true,error:''});
    try {
      await downloadExport(content,job);
      setDownload({busy:false,error:''});
    } catch (problem) {
      setDownload({busy:false,error:errorText(problem)});
    } finally {started.current = false;}
  }
  return <>
    <ResourceState state={state} loading="Đang đối chiếu danh mục của tệp xuất…"/>
    {manifest && <>
      <div className="recordActions">
        <a className="primary reportDownload" href={content} download aria-busy={download.busy}
          onClick={event=>{event.preventDefault();void save();}}><Download size={17} aria-hidden="true"/>Tải {job.format}</a>
        <a className="secondary recordLink" href={'/api/v1'+path+'/manifest'} target="_blank" rel="noreferrer">Xem danh mục tệp</a>
      </div>
      {download.busy && <p role="status">Đang tải và kiểm tra nội dung…</p>}
      {download.error && <div className="reportIssue" role="alert"><strong>Chưa lấy được nội dung tệp.</strong><p>{download.error}</p></div>}
      <details className="reportManifest" open={manifestOpen}
        onToggle={event=>{
          const nextOpen = event.currentTarget.open;
          if (nextOpen !== manifestOpen) onManifestOpenChange?.(nextOpen);
        }}>
        <summary>Hồ sơ và tệp nguồn</summary>
        <div className="reportManifestMeta recordFacts"><span>Chụp dữ liệu {dateTime(manifest.snapshotAt)}</span>
          <ShortId value={manifest.snapshotId} label="mã bản chụp"/><ShortId value={manifest.snapshotHash} label="mã kiểm tra bản chụp"/>
        </div>
        {manifest.sourceRevisions.length>0 && <ul>
          {manifest.sourceRevisions.map(source=><li key={source.kind+source.id+source.version}>
            <span>{sourceTypes[source.kind] ?? 'Hồ sơ nguồn'}</span><ShortId value={source.id} label="mã nguồn"/>
          </li>)}
        </ul>}
        {manifest.files.length>0 && <ul>
          {manifest.files.map(file=><li key={file.fileId} data-scroll-anchor={`export-file:${job.id}:${file.fileId}`}>
            <ShortId value={file.fileId} label="mã tệp nguồn"/>
            <span>{file.included?'Có trong bản xuất':'Có trong danh mục nguồn'}</span>
            <a className="reportTextLink"
              href={workspaceHref(project,'reports/retention/'+file.fileId)}
              data-scroll-focus="true"
              data-scroll-focus-id={`export-retention-link:${job.id}:${file.fileId}`}>Tra lưu giữ</a>
          </li>)}
        </ul>}
        {manifest.sections.filter(section=>section.availability!=='AVAILABLE').map(section=><p key={section.name} className="recordFacts">
          {section.reasonCodes.length ? section.reasonCodes.map(reportReason).join(' · ') : 'Một phần hồ sơ chưa có đủ dữ liệu'}
        </p>)}
      </details>
    </>}
  </>;
}

function TrackedExport({project,root,id,repairItem,initial,onPending,onStatus,manifestOpen,onManifestOpenChange,onSettled}: {
  project:string; root:string; id:string; repairItem?:string; initial?:ExportJob; onPending?:(pending:boolean)=>void;
  onStatus?:(id:string,status:string)=>void;
  manifestOpen?:boolean;
  onManifestOpenChange?:(open:boolean)=>void;
  onSettled?:(id:string,settled:boolean)=>void;
}) {
  const path = root+'/'+id;
  const [last,setLast] = useState(initial);
  const state = useResource(path,async signal=>initial ?? getExport(root,project,id,signal));
  const [poll,setPoll] = useState(0);
  const [failure,setFailure] = useState('');
  const [expired,setExpired] = useState(false);
  const [manifestSettled,setManifestSettled] = useState(false);
  const job = state.data && (last ?? state.data);
  const status = job?.status;
  const expiresAt = job?.expiresAt;

  useEffect(()=>{
    if (status) onPending?.(exportPending(status));
  },[status,onPending]);

  useEffect(()=>{
    if (!status || !exportPending(status)) return;
    const control = new AbortController();
    let timer:number;
    async function check() {
      try {
        const latest = await getExport(root,project,id,control.signal);
        if (control.signal.aborted) return;
        setLast(latest);
        if (exportPending(latest.status)) timer = window.setTimeout(check,1500);
      } catch (error) {
        if (!control.signal.aborted) setFailure(errorText(error));
      }
    }
    timer = window.setTimeout(check,1200);
    return ()=>{control.abort();window.clearTimeout(timer);};
  },[root,project,id,status,poll]);

  useEffect(()=>{
    if (status!=='SUCCEEDED' || !expiresAt) return;
    const expiration = Date.parse(expiresAt);
    if (!Number.isFinite(expiration)) return;
    let timer:number;
    const schedule = () => {
      const remaining = expiration-Date.now();
      if (remaining <= 0) {setExpired(true);return;}
      timer = window.setTimeout(schedule,Math.min(remaining,2_147_483_647));
    };
    schedule();
    return ()=>window.clearTimeout(timer);
  },[status,expiresAt]);

  const isExpired = expired || !!(expiresAt && Date.parse(expiresAt)<=Date.now());
  const visibleStatus = isExpired && status==='SUCCEEDED' ? 'EXPIRED' : status;
  const showsManifest = Boolean(job && status==='SUCCEEDED' && !isExpired);
  const settled = Boolean(state.error) || (Boolean(job) && (!showsManifest || manifestSettled));
  useLayoutEffect(()=>{
    onSettled?.(id,settled);
    return ()=>onSettled?.(id,false);
  },[id,settled,onSettled]);
  useEffect(()=>{
    if (visibleStatus) onStatus?.(id,visibleStatus);
  },[id,onStatus,visibleStatus]);

  return <div className="reportExportState stack">
    <ResourceState state={state} loading="Đang kiểm tra tệp xuất…"/>
    {job && <>
      <div className="reportExportStatus">
        <strong role="status">{exportStatus(visibleStatus ?? job.status)}</strong>
        <ShortId value={id} label="mã tệp xuất"/>
        <StatusPill>{statusLabel(job.completeness)}</StatusPill>
      </div>
      {job.errorCode && <p className="reportIssue" role="alert">{reportReason(job.errorCode)}</p>}
      {failure && <div className="reportIssue" role="alert"><p>{failure}</p>
        <button type="button" className="secondary" onClick={()=>{setFailure('');setPoll(value=>value+1);}}>Kiểm tra lại</button>
      </div>}
      {job.expiresAt && <p className="recordFacts">Hết hạn {dateTime(job.expiresAt)}</p>}
      {showsManifest && <Manifest project={project} job={job} path={path} repairItem={repairItem}
        manifestOpen={manifestOpen} onManifestOpenChange={onManifestOpenChange} onSettled={setManifestSettled}/>}
    </>}
  </div>;
}

export function ReportExport({project,repairItem}: {project:string; repairItem:string}) {
  const {capabilities} = usePreviewConfig();
  const root = '/projects/'+project+'/exports';
  const [job,setJob] = useState<ExportJob>();
  const [pending,setPending] = useState(false);
  const command = useCheckedCommand(
    (body:string,key)=>writeJson<ExportJob>(root,'POST',body,key),
    async receipt=>{
      if (receipt.projectId!==project || !guid.test(receipt.id)) throw Error('Mã tệp không thuộc dự án đang mở.');
      const result = await getExport(root,project,receipt.id);
      if (result.snapshotId!==receipt.snapshotId || result.snapshotHash!==receipt.snapshotHash) {
        throw Error('Bản chụp của tệp xuất đã thay đổi.');
      }
      return result;
    },
    result=>{setJob(result);setPending(exportPending(result.status));},
    problem=>problem instanceof ApiError && problem.code ? errorText(problem)+' · '+reportReason(problem.code) : errorText(problem),
  );
  const saving = command.status.busy;
  if (!capabilities.createExport) return null;
  return <section className="recordCard stack reportExport">
    <h2><FileText size={19} aria-hidden="true"/>Xuất hồ sơ PDF</h2>
    <div className="recordActions">
      <button type="button" className="primary" disabled={saving || pending} onClick={()=>void command.execute(JSON.stringify({
        kind:'DOSSIER',format:'PDF',repairItemIds:[repairItem],
      }))}>{saving?'Đang gửi…':command.status.unresolved?'Kiểm tra yêu cầu':'Tạo bản PDF'}</button>
    </div>
    {command.status.error && <p className="reportIssue" role="alert">{command.status.error}</p>}
    {job && <TrackedExport key={job.id} project={project} root={root} id={job.id} repairItem={repairItem} initial={job} onPending={setPending}/>}
  </section>;
}

interface ExportsViewContext {
  project: string;
  routeScope: string;
  cursors: string[];
  expandedExportId?: string;
  manifestOpen?: boolean;
}

function readScopedExportsContext(project: string, routeScope: string) {
  const ctx = readEntryContext<ExportsViewContext>('exports');
  if (!ctx || ctx.project !== project || ctx.routeScope !== routeScope) {
    return {cursors: [] as string[], expandedExportId: undefined as string | undefined, manifestOpen: false};
  }
  const cursors = Array.isArray(ctx.cursors) ? ctx.cursors.filter((c): c is string => typeof c === 'string' && c.length > 0) : [];
  const expandedExportId = typeof ctx.expandedExportId === 'string' && guid.test(ctx.expandedExportId) ? ctx.expandedExportId : undefined;
  return {cursors, expandedExportId, manifestOpen: Boolean(expandedExportId && ctx.manifestOpen)};
}

export function ReportExportHistory({
  project,
  routeScope = '',
  onReadyChange,
}: {
  project:string;
  routeScope?:string;
  onReadyChange?:(ready:boolean)=>void;
}) {
  const root = '/projects/'+project+'/exports';
  const initialCtx = readScopedExportsContext(project, routeScope);
  const [id,setId] = useState<string | undefined>(() => initialCtx.expandedExportId);
  const [manifestOpen,setManifestOpen] = useState<boolean>(() => initialCtx.manifestOpen);
  const [statuses,setStatuses] = useState<Record<string,string>>({});
  const [cursors,setCursors] = useState<string[]>(() => initialCtx.cursors);
  const [settledExportId,setSettledExportId] = useState('');

  const persistCtx = useCallback((nextCursors: string[], nextId: string | undefined, nextManifestOpen: boolean) => {
    writeEntryContext<ExportsViewContext>('exports', {
      project,
      routeScope,
      cursors: nextCursors,
      expandedExportId: nextId,
      manifestOpen: Boolean(nextId && nextManifestOpen),
    });
  }, [project, routeScope]);

  const cursor = cursors.at(-1);
  const query = new URLSearchParams({limit:'10'});
  if (cursor) query.set('cursor',cursor);
  const path = root+'?'+query;
  const state = useResource(path,async signal=>{
    const result = await request<Page<ExportRow>>(path,{signal});
    return {...result,items:result.items.filter(row=>row.projectId===project && guid.test(row.id))};
  });

  const invalidCursor = cursors.length > 0 && (
    (Boolean(state.error) && [400, 404, 410, 422].includes(state.statusCode ?? 0))
    || (state.data !== undefined && state.data.items.length === 0)
  );

  useEffect(() => {
    if (!invalidCursor) return;
    setCursors([]);
    setId(undefined);
    setManifestOpen(false);
    setSettledExportId('');
    persistCtx([], undefined, false);
  }, [invalidCursor, persistCtx]);

  const hasExpandedRow = Boolean(id && state.data?.items.some(row => row.id === id));

  useEffect(() => {
    if (state.data === undefined || !id || hasExpandedRow) return;
    setId(undefined);
    setManifestOpen(false);
    setSettledExportId('');
    persistCtx(cursors, undefined, false);
  }, [state.data, id, hasExpandedRow, cursors, persistCtx]);

  const remember = useCallback((exportId:string,status:string)=>setStatuses(values=>
    values[exportId]===status ? values : {...values,[exportId]:status}),[]);

  const handleTrackedSettled = useCallback((exportId: string, settled: boolean) => {
    setSettledExportId(prev => settled ? exportId : (prev === exportId ? '' : prev));
  }, []);

  const handleManifestOpenChange = useCallback((nextOpen: boolean) => {
    setManifestOpen(nextOpen);
    persistCtx(cursors, id, nextOpen);
  }, [cursors, id, persistCtx]);

  const listSettled = !invalidCursor && (state.data !== undefined || Boolean(state.error));
  const exportsReady = listSettled && (!hasExpandedRow || settledExportId === id);

  useLayoutEffect(() => {
    onReadyChange?.(exportsReady);
  }, [exportsReady, onReadyChange]);

  useLayoutEffect(() => () => {
    onReadyChange?.(false);
  }, [onReadyChange]);

  return <div className="reportExportList stack">
    <ResourceState state={state} loading="Đang tải các tệp đã xuất…"/>
    {state.data?.items.length===0 && !invalidCursor && <EmptyState title="Dự án chưa có tệp đã xuất."/>}
    {state.data?.items.map(row=><div className="reportTableRow" key={row.id} data-scroll-anchor={`export-row:${row.id}`}>
      <div><strong>{row.kind==='TRAINING'?'Dữ liệu huấn luyện':'Hồ sơ dự án'} · {row.format}</strong>
        <div className="recordFacts"><ShortId value={row.id} label="mã tệp xuất"/><span>{dateTime(row.createdAt)}</span>
          {id!==row.id && <StatusPill>{exportStatus(statuses[row.id] ??
            (row.expiresAt && Date.parse(row.expiresAt)<=Date.now() && row.status==='SUCCEEDED'?'EXPIRED':row.status))}</StatusPill>}
        </div>
      </div>
      <button type="button" className="secondary" aria-expanded={id===row.id} data-scroll-focus="true"
        onClick={()=>{
          const nextId = id===row.id ? undefined : row.id;
          setId(nextId);
          setManifestOpen(false);
          setSettledExportId('');
          persistCtx(cursors, nextId, false);
        }}>Xem tệp #{row.id.slice(0,4)}</button>
      {id===row.id && <TrackedExport key={id} project={project} root={root} id={id} onStatus={remember}
        manifestOpen={manifestOpen} onManifestOpenChange={handleManifestOpenChange} onSettled={handleTrackedSettled}/>}
    </div>)}
    <ReportPager previous={!!cursor} next={!!state.data?.nextCursor}
      onPrevious={()=>{
        const nextCursors = cursors.slice(0,-1);
        setCursors(nextCursors);
        setId(undefined);
        setManifestOpen(false);
        setSettledExportId('');
        persistCtx(nextCursors, undefined, false);
      }}
      onNext={()=>{
        if (!state.data?.nextCursor) return;
        const nextCursors = [...cursors, state.data.nextCursor];
        setCursors(nextCursors);
        setId(undefined);
        setManifestOpen(false);
        setSettledExportId('');
        persistCtx(nextCursors, undefined, false);
      }}/>
  </div>;
}
