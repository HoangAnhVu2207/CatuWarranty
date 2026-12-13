import {useMemo, useRef, useState} from 'react';
import {ClipboardCheck, FileDown, Package} from 'lucide-react';
import {errorText, pages, request, writeJson} from '../core/http';
import {useResource} from '../core/resource';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {ReadOnlyBanner, ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {duplicatedPrefixes, formatDateTime, reasonLabel, roleLabel} from '../core/labels';
import {DataTable, type Column} from '../shared/DataTable/DataTable';
import {ReportExport} from '../Operations/ReportDetails';
import {EvidenceDialog} from '../../components/EvidenceDialog/EvidenceDialog';
import {BeforeAfterSlider} from '../shared/BeforeAfterSlider/BeforeAfterSlider';
import {RecordPreview} from '../shared/RecordPreview/RecordPreview';
import {
  isFastTrack, isNormalRepair, readPackagePlanning, readRepairEligibility, readSourceDefect, readTaskAssignees,
  repairDisplayName, repairGroup, repairItemHref, repairItems, repairNextStep, repairRoot, repairStatusLabel,
  supervisorDecision, type RepairGroup, type RepairItem,
} from './repairs.api';
import {RepairCorrection} from './RepairCorrection';
import {usePreviewConfig} from '../core/preview';
import './Repairs.scss';

type Evidence = {fileId:string;purpose:string;capturedAt?:string};
type History = {
  decisions:{id:string;at:string;reason:string;role:string;result:string;supersedesDecisionId?:string;basis?:{text:string}}[];
  attempts:{id:string;taskId:string;serverReceivedAt:string;evidence:Evidence[]}[];
  intakeSubmissions?:{attemptId:string;taskId:string;submissionId:string;effective:boolean}[];
};
type Photo = {src:string;label:string;capturedAt?:string};
type MeasurementTask = {id:string;projectId:string;defectId:string;purpose:string;status:string;latestSubmissionId?:string};
type MeasurementSubmission = {evidence:Evidence[];measurements?:{sampleId:string;value:number|null;unit?:string}[]};
type SafetyObligations = {
  itemId:string; packageId:string;
  items:{safetyObligationId:string;mandatory:boolean;resolved:boolean;scope:{routeLabel:string;fromMeters:number;toMeters:number}}[];
};
type QueueRow = {item: RepairItem; pack: string};

const chainage = new Intl.NumberFormat('vi-VN',{maximumFractionDigits:3});
const photoLabels: Record<string,string> = {
  BEFORE:'Trước sửa chữa', AFTER:'Sau sửa chữa', SAFETY:'Kiểm tra an toàn',
};
const decisionLabels: Record<string,string> = {
  APPROVED:'Đã duyệt phương án', CONFIRMED:'Đã xác nhận hoàn tất',
  RETURNED:'Yêu cầu bổ sung', REJECTED:'Đã trả lại',
  UNREPAIRED:'Chưa sửa chữa', REPORTED_AWAITING_REVIEW:'Đã báo cáo, chờ xét lại',
};
const toneFor = (item: RepairItem) => item.state==='CorrectionRequired' ? 'issue'
  : item.state==='Confirmed' ? 'ok' : isNormalRepair(item) && supervisorDecision(item.state) ? 'wait' : 'neutral';

const mappingLabels: Record<string,string> = {
  CONFIRMED:'Đã đối chiếu hồ sơ bàn giao', TEST_ONLY_MAPPING:'Hồ sơ bàn giao mô phỏng',
  UNKNOWN_OWNER_MAPPING:'Chưa xác định phạm vi bàn giao',
};
const policyLabels: Record<string,string> = {
  CONFIGURED:'Có quy định áp dụng', REVOKED:'Quy định đã thu hồi',
  NOT_CONFIGURED:'Chưa thiết lập số đo', UNAVAILABLE:'Chưa có quy định áp dụng',
};
function FastTrackEligibility({item,path}: {item:RepairItem;path:string}) {
  const state = useResource(path+'/eligibility/'+item.version,signal=>readRepairEligibility(path,item,signal));
  const data = state.data;
  const reasons = data ? [...new Set(data.missingReasons.map(reasonLabel))] : [];
  return <section className="panel stack repairEligibility">
    <h2>Điều kiện Fast Track</h2>
    <ResourceState state={state} loading="Đang tải điều kiện thực hiện…"/>
    {data===null && <EmptyState title="Chưa có phân công đang hiệu lực để kiểm tra điều kiện Fast Track."/>}
    {data && <>
      <div><StatusPill tone={data.eligible?'ok':'issue'}>{data.eligible?'Đủ điều kiện thực hiện':'Chưa đủ điều kiện thực hiện'}</StatusPill></div>
      <div className="recordFacts">
        <span>{mappingLabels[data.sourceMapping] || 'Chưa xác định nguồn bàn giao'}</span>
        <span>{policyLabels[data.policyState] || 'Chưa xác định quy định áp dụng'}</span>
        {data.originalVerifiedStart && <span>Bắt đầu xác minh {formatDateTime(data.originalVerifiedStart)}</span>}
        {data.executionExpiresAt && <span><strong>Hạn thực hiện</strong> {formatDateTime(data.executionExpiresAt)}</span>}
      </div>
      {reasons.length>0 && <ul>{reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>}
    </>}
  </section>;
}

function SafetyObligationList({path,itemId}: {path:string;itemId:string}) {
  const url = path+'/temporary-safety-obligations';
  const state = useResource(url,async signal=>{
    const data = await request<SafetyObligations>(url,{signal});
    if (data.itemId!==itemId || data.packageId!==path.split('/').at(-3)) {
      throw new Error('Phạm vi nghĩa vụ an toàn không khớp với hạng mục.');
    }
    return data.items;
  });
  return <>
    <ResourceState state={state} loading="Đang tải nghĩa vụ an toàn…"/>
    {state.data?.length===0 && <EmptyState title="Hạng mục này chưa có nghĩa vụ an toàn tạm thời."/>}
    {state.data?.map(obligation=><div className="repairSafetyRow" key={obligation.safetyObligationId}>
      <strong>{obligation.scope.routeLabel}</strong>
      <span>{chainage.format(obligation.scope.fromMeters)}–{chainage.format(obligation.scope.toMeters)} m</span>
      <StatusPill tone={obligation.resolved?'ok':'wait'}>
        {`${obligation.mandatory?'Bắt buộc':'Theo phương án'} · ${obligation.resolved?'Đã giải quyết':'Chưa giải quyết'}`}
      </StatusPill>
    </div>)}
  </>;
}

function SafetyObligationsPanel({path,itemId}: {path:string;itemId:string}) {
  const [requested,setRequested] = useState(false);
  return <details className="panel repairHistory" onToggle={event=>{
    if (event.currentTarget.open) setRequested(true);
  }}>
    <summary>Nghĩa vụ an toàn tạm thời</summary>
    {requested && <SafetyObligationList path={path} itemId={itemId}/>}
  </details>;
}

function EvidencePhoto({photo,open}: {photo:Photo;open:(photo:Photo)=>void}) {
  const [failedSrc,setFailedSrc] = useState<string>();
  const failed = failedSrc === photo.src;
  return <button type="button" className="secondary repairPhoto" onClick={()=>open(photo)} disabled={failed}>
    <RecordPreview kind="repair" src={photo.src} compact onImageError={()=>setFailedSrc(photo.src)}/>
    <span className="repairPhotoCaption"><strong>{photo.label}</strong>{photo.capturedAt && <small>{formatDateTime(photo.capturedAt)}</small>}</span>
  </button>;
}

function SubmissionPhotos({path,open,repair=false}: {path:string;open:(photo:Photo)=>void;repair?:boolean}) {
  const state = useResource(path,signal=>request<MeasurementSubmission>(path,{signal}));
  const taskPath = path.split('/submissions/')[0];
  const photos = useMemo(() => (state.data?.evidence ?? []).map(evidence => ({
    fileId: evidence.fileId,
    purpose: evidence.purpose.toUpperCase(),
    photo: {
      src: '/api/v1' + taskPath + '/evidence/' + evidence.fileId + '/content',
      label: repair ? photoLabels[evidence.purpose.toUpperCase()] || 'Minh chứng sửa chữa' : 'Minh chứng đo đạc trước sửa chữa',
      capturedAt: evidence.capturedAt,
    },
  })), [state.data, taskPath, repair]);

  const beforePhoto = repair ? photos.find(p => p.purpose === 'BEFORE')?.photo : undefined;
  const afterPhoto = repair ? photos.find(p => p.purpose === 'AFTER')?.photo : undefined;
  const otherPhotos = (beforePhoto && afterPhoto)
    ? photos.filter(p => p.photo !== beforePhoto && p.photo !== afterPhoto)
    : photos;

  return <>
    <ResourceState state={state} loading={repair?'Đang tải ảnh sửa chữa…':'Đang tải ảnh đo đạc…'}/>
    {!repair && state.data?.measurements?.filter(sample=>Number.isFinite(sample.value)).map(sample=><p key={sample.sampleId} className="recordFacts">
      Số đo {sample.value?.toLocaleString('vi-VN')} {sample.unit}
    </p>)}
    {state.data?.evidence.length === 0 && <EmptyState title="Hồ sơ này chưa có ảnh minh chứng."/>}
    {repair && state.data?.evidence.length && !beforePhoto
      ? <p className="recordFacts">Hồ sơ nộp chưa có ảnh trước sửa chữa.</p> : null}
    {beforePhoto && afterPhoto && <BeforeAfterSlider before={beforePhoto} after={afterPhoto} onOpen={open}/>}
    {otherPhotos.length > 0 && <div className="repairPhotos">
      {otherPhotos.map(entry=><EvidencePhoto key={entry.fileId} photo={entry.photo} open={open}/>)}
    </div>}
  </>;
}

function ApprovedMeasurements({project,defect,open}: {project:string;defect:string;open:(photo:Photo)=>void}) {
  const root = '/projects/'+project+'/field-inspection-tasks';
  const state = useResource(project+'/'+defect,signal=>pages<MeasurementTask>(root,signal,'afterId'));
  const rows = state.data?.filter(task=>task.projectId===project && task.defectId===defect &&
    task.purpose==='PreMeasurement' && task.status==='Completed' && task.latestSubmissionId);
  return <>
    <ResourceState state={state} loading="Đang tải hồ sơ đo đạc đã duyệt…"/>
    {rows?.length===0 && <EmptyState title="Chưa có hồ sơ đo đạc liên kết."/>}
    {rows?.map(task=><SubmissionPhotos key={task.id} path={root+'/'+task.id+'/submissions/'+task.latestSubmissionId} open={open}/>)}
  </>;
}

export function Repairs({project,pack,id}: {project:string;pack?:string;id?:string}) {
  if (pack && id) return <ItemDetail key={id} project={project} path={repairRoot(project)+'/'+pack+'/items/'+id}/>;
  return <Queue project={project}/>;
}

function Queue({project}: {project:string}) {
  const {capabilities} = usePreviewConfig();
  const state = useResource(project,signal=>repairItems(project,signal));
  const [groupFilter, setGroupFilter] = useState<'all' | RepairGroup>('all');
  const [packFilter, setPackFilter] = useState('');
  const [exportNotice, setExportNotice] = useState('');
  const [exportingPack, setExportingPack] = useState('');

  const allRows = state.data ?? [];
  const packages = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of allRows) map.set(row.pack, (map.get(row.pack) ?? 0) + 1);
    return [...map.entries()];
  }, [allRows]);

  const groupCounts = useMemo(() => {
    const counts = {all: allRows.length, 'waiting-assign': 0, 'needs-check': 0, completed: 0, cancelled: 0};
    for (const row of allRows) {
      counts[repairGroup(row.item)] += 1;
    }
    return counts;
  }, [allRows]);

  const rows = useMemo(
    () => allRows.filter(r => {
      if (packFilter && r.pack !== packFilter) return false;
      if (groupFilter !== 'all' && repairGroup(r.item) !== groupFilter) return false;
      return true;
    }),
    [allRows, packFilter, groupFilter],
  );

  const dupItemIds = useMemo(() => duplicatedPrefixes(allRows.map(r => r.item.id)), [allRows]);
  const dupDefectIds = useMemo(() => duplicatedPrefixes(allRows.map(r => r.item.defectId)), [allRows]);
  const dupPackIds = useMemo(() => duplicatedPrefixes(packages.map(([p]) => p)), [packages]);

  const statusCounts = useMemo(() => {
    const map = new Map<string, {label: string; count: number}>();
    for (const {item} of rows) {
      const label = repairStatusLabel(item);
      const prev = map.get(item.state);
      map.set(item.state, {label, count: (prev?.count ?? 0) + 1});
    }
    return [...map.entries()].map(([value, info]) => ({value, label: info.label, count: info.count}));
  }, [rows]);

  const waitingCount = useMemo(
    () => allRows.filter(({item}) => isNormalRepair(item) && supervisorDecision(item.state)).length,
    [allRows],
  );

  async function exportPackage(packId: string) {
    if (exportingPack) return;
    setExportingPack(packId);
    setExportNotice('');
    try {
      await writeJson(
        '/projects/' + project + '/exports',
        'POST',
        JSON.stringify({kind: 'DOSSIER', format: 'PDF', includeOriginalFiles: false, repairPackageIds: [packId]}),
        crypto.randomUUID(),
      );
      setExportNotice(`Đã gửi yêu cầu xuất PDF cho gói #${packId.slice(0, 4)}. Xem tệp tải về tại mục Báo cáo dự án.`);
    } catch (error) {
      setExportNotice(errorText(error));
    } finally {
      setExportingPack('');
    }
  }

  const columns: Column<QueueRow>[] = [
    {
      key: 'plan',
      header: 'Hạng mục sửa chữa',
      mobilePrimary: true,
      sortValue: r => repairDisplayName(r.item),
      render: ({item, pack}) => <div className="repairPlanCell">
        <h2 className="repairTitleHeading">
          <a className="repairTitleLink" href={repairItemHref(project, pack, item.id)}>
            {repairDisplayName(item)}
          </a>
        </h2>
        <span className="repairNextStepLine">{repairNextStep(item)}</span>
        <span className="repairPackMeta">
          <Package size={13} aria-hidden="true"/>Gói <ShortId value={pack} label="mã gói sửa chữa" disambiguate={dupPackIds} compact/>
          {item.assigneeDisplayName && <> · Phụ trách: {item.assigneeDisplayName}</>}
        </span>
      </div>,
    },
    {
      key: 'mode',
      header: 'Quy trình',
      width: '125px',
      sortValue: r => isFastTrack(r.item) ? 1 : 0,
      render: ({item}) => isFastTrack(item)
        ? <span className="repairModeBadge isFast">Fast Track</span>
        : <span className="repairModeBadge">Tiêu chuẩn</span>,
    },
    {
      key: 'status',
      header: 'Trạng thái',
      width: '220px',
      sortValue: r => repairStatusLabel(r.item),
      render: ({item}) => <StatusPill tone={toneFor(item)}>{repairStatusLabel(item)}</StatusPill>,
    },
    {
      key: 'ids',
      header: 'Mã hồ sơ',
      width: '210px',
      mobileMeta: true,
      render: ({item}) => <div className="repairIdStack">
        <span>HM <ShortId value={item.id} label="mã hạng mục" disambiguate={dupItemIds} compact/></span>
        <span>KK <ShortId value={item.defectId} label="mã khiếm khuyết" disambiguate={dupDefectIds} compact/></span>
      </div>,
    },
  ];

  return <section className="stack supRepairs">
    <header className="supFeatureTitle">
      <div>
        <h1>Hồ sơ sửa chữa</h1>
        {state.data && <p>
          {state.data.length} hạng mục · {packages.length} gói sửa chữa
          {waitingCount > 0 && <> · <strong>{waitingCount} hạng mục chờ giám sát quyết định</strong></>}
        </p>}
      </div>
    </header>

    {allRows.length > 0 && (
      <div className="repairGroupBar" role="group" aria-label="Nhóm hồ sơ sửa chữa">
        <button type="button" className={'repairPackChip' + (groupFilter === 'all' ? ' isActive' : '')} aria-pressed={groupFilter === 'all'} onClick={() => setGroupFilter('all')}>
          Tất cả ({groupCounts.all})
        </button>
        <button type="button" className={'repairPackChip' + (groupFilter === 'waiting-assign' ? ' isActive' : '')} aria-pressed={groupFilter === 'waiting-assign'} onClick={() => setGroupFilter('waiting-assign')}>
          Chờ phân công ({groupCounts['waiting-assign']})
        </button>
        <button type="button" className={'repairPackChip' + (groupFilter === 'needs-check' ? ' isActive' : '')} aria-pressed={groupFilter === 'needs-check'} onClick={() => setGroupFilter('needs-check')}>
          Cần kiểm tra ({groupCounts['needs-check']})
        </button>
        <button type="button" className={'repairPackChip' + (groupFilter === 'completed' ? ' isActive' : '')} aria-pressed={groupFilter === 'completed'} onClick={() => setGroupFilter('completed')}>
          Đã hoàn tất ({groupCounts.completed})
        </button>
        {groupCounts.cancelled > 0 && (
          <button type="button" className={'repairPackChip' + (groupFilter === 'cancelled' ? ' isActive' : '')} aria-pressed={groupFilter === 'cancelled'} onClick={() => setGroupFilter('cancelled')}>
            Đã hủy ({groupCounts.cancelled})
          </button>
        )}
      </div>
    )}

    {packages.length > 0 && <div className="repairPackBar" role="group" aria-label="Lọc theo gói sửa chữa">
      <button type="button" className={'repairPackChip' + (!packFilter ? ' isActive' : '')} onClick={() => setPackFilter('')}>
        Tất cả gói ({allRows.length})
      </button>
      {packages.map(([packId, count]) => <div key={packId} className="repairPackChipWrap">
        <button type="button" className={'repairPackChip' + (packFilter === packId ? ' isActive' : '')}
          onClick={() => setPackFilter(packFilter === packId ? '' : packId)}>
          <Package size={14} aria-hidden="true"/>Gói #{packId.slice(0, 4)} ({count})
        </button>
        {capabilities.createExport && <button type="button" className="secondary repairExportBtn"
          disabled={exportingPack === packId}
          aria-label={`Xuất PDF gói #${packId.slice(0, 4)}`}
          onClick={() => void exportPackage(packId)}>
          <FileDown size={14} aria-hidden="true"/>{exportingPack === packId ? 'Đang xuất…' : 'Xuất PDF'}
        </button>}
      </div>)}
    </div>}

    {exportNotice && <p className="repairNotice" role="status">{exportNotice}</p>}
    <ResourceState state={state} loading="Đang tải hồ sơ sửa chữa…"/>
    {state.data?.length === 0 && <EmptyState title="Chưa có hồ sơ sửa chữa.">
      Hạng mục sẽ hiện khi quản lý dự án lập phương án sửa chữa.
    </EmptyState>}
    {state.data && state.data.length > 0 && <DataTable
      rows={rows}
      rowKey={r => r.item.id}
      columns={columns}
      searchPlaceholder="Tìm theo phương án, mã hạng mục, mã khiếm khuyết…"
      searchText={r => `${r.item.repairPlan ?? ''} ${r.item.id} ${r.item.defectId} ${r.pack} ${repairStatusLabel(r.item)}`}
      filterLabel="Trạng thái"
      filterOptions={statusCounts}
      filterMatch={(r, val) => r.item.state === val}
      ariaLabel="Danh sách hồ sơ sửa chữa"
    />}
  </section>;
}

function ItemDetail({project,path}: {project:string;path:string}) {
  const [revision,setRevision] = useState(0);
  const [reason,setReason] = useState('');
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState('');
  const [photo,setPhoto] = useState<Photo|null>(null);
  const intent = useRef<{fingerprint:string;key:string}|undefined>(undefined);
  const item = useResource(path+revision,signal=>request<RepairItem>(path,{signal}));
  const sourceDefect = useResource(path+'/source-defect'+revision,signal=>readSourceDefect(path,signal));
  const history = useResource(path+'/history'+revision,signal=>request<History>(path+'/history',{signal}));
  const packId = path.split('/').at(-3) ?? '';
  const planning = useResource(packId ? `repair-planning:${project}:${packId}:${revision}` : '', signal =>
    packId ? readPackagePlanning(project, packId, signal) : Promise.resolve(null));
  const taskIds = useMemo(
    () => [...new Set((history.data?.attempts ?? []).map(a => a.taskId).filter(Boolean))],
    [history.data],
  );
  const assignees = useResource(
    taskIds.length ? `repair-assignees:${project}:${taskIds.join(',')}` : '',
    signal => taskIds.length ? readTaskAssignees(project, taskIds, signal) : Promise.resolve([]),
  );
  const current = item.data;
  const action = current && isNormalRepair(current) && supervisorDecision(current.state);
  const {capabilities} = usePreviewConfig();
  const canDecide = action==='approve' ? capabilities.approveRepair : capabilities.confirmRepair;
  const refresh = () => setRevision(value=>value+1);

  async function decide() {
    if (!action || !current || busy) return;
    setBusy(true);
    setNotice('');
    const fingerprint = JSON.stringify([action,current.version,reason.trim()]);
    if (intent.current?.fingerprint!==fingerprint) intent.current={fingerprint,key:crypto.randomUUID()};
    try {
      await writeJson(path+'/'+action,'POST',JSON.stringify({reason:reason.trim()}),intent.current.key,current.version);
      intent.current=undefined;
      setReason('');
      setNotice('Đã lưu quyết định.');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      refresh();
      setBusy(false);
    }
  }

  return <article className="stack supRepairDetail">
    <header className="panel stack repairHeading">
      <div className="repairHeadingTitle">
        <h1>{current ? repairDisplayName(current, sourceDefect.data) : 'Hạng mục sửa chữa'}</h1>
        {current && <div data-testid="repair-state"><StatusPill tone={toneFor(current)}>{repairStatusLabel(current)}</StatusPill></div>}
      </div>
      <ResourceState state={item} loading="Đang tải hạng mục sửa chữa…"/>
      {current && <>
        {current.repairPlan && current.repairPlan !== repairDisplayName(current, sourceDefect.data) && <h2>{current.repairPlan}</h2>}
        <p className="repairNextStepBanner">
          <strong>Bước tiếp theo:</strong> {repairNextStep(current)}
        </p>
        <div className="recordFacts">
          {isFastTrack(current) && <span className="repairModeBadge isFast">Fast Track</span>}
          <span>Hạng mục <ShortId value={current.id} label="mã hạng mục"/></span>
          <span>Khiếm khuyết <ShortId value={current.defectId} label="mã khiếm khuyết"/></span>
        </div>
      </>}
    </header>
    {action && !canDecide && <ReadOnlyBanner note={`Hạng mục này đang chờ giám sát viên ${action === 'approve' ? 'duyệt phương án' : 'xác nhận hoàn tất'}, nhưng phiên hiện tại đang ở chế độ chỉ đọc.`}/>}
    {(planning.data || (assignees.data && assignees.data.length > 0)) && <section className="panel stack">
      <h2>Kế hoạch gói &amp; Đội phụ trách</h2>
      {planning.data && <div className="recordFacts">
        {(planning.data.title || planning.data.name) && <span><strong>Gói:</strong> {planning.data.title || planning.data.name}</span>}
        {planning.data.status && <span>Trạng thái gói: {planning.data.status}</span>}
        {planning.data.plannedStartAt && <span>Dự kiến bắt đầu {formatDateTime(planning.data.plannedStartAt)}</span>}
        {planning.data.plannedEndAt && <span>Dự kiến hoàn thành {formatDateTime(planning.data.plannedEndAt)}</span>}
        {typeof (planning.data.totalItems ?? planning.data.itemCount) === 'number' && (
          <span>Số hạng mục trong gói: {planning.data.totalItems ?? planning.data.itemCount}</span>
        )}
      </div>}
      {assignees.data && assignees.data.length > 0 && <div className="recordFacts">
        <span><strong>Phụ trách hiện trường:</strong></span>
        {assignees.data.map((person, idx) => (
          <span key={person.taskId + '-' + idx}>
            {person.displayName || person.fullName || person.email || person.userId?.slice(0, 8) || 'Nhân sự'}
            {person.role ? ` (${roleLabel(person.role)})` : ''}
          </span>
        ))}
      </div>}
    </section>}
    {current && isFastTrack(current) && <FastTrackEligibility item={current} path={path}/>}
    <ResourceState state={history} loading="Đang tải minh chứng…"/>
    {history.data && <div className="repairComparison">
      <section className="panel stack">
        <h2>Đo đạc trước sửa chữa</h2>
        {current && <ApprovedMeasurements project={project} defect={current.defectId} open={setPhoto}/>}
      </section>
      <section className="panel stack">
        <h2>Minh chứng sửa chữa</h2>
        {history.data.attempts.map(attempt=>{
          const intake = history.data?.intakeSubmissions?.find(source=>source.attemptId===attempt.id && source.effective);
          const directPhotos = attempt.evidence.map((evidence, index) => ({
            key: evidence.fileId + index,
            purpose: evidence.purpose.toUpperCase(),
            photo: {
              src:'/api/v1'+path+'/source-tasks/'+attempt.taskId+'/evidence/'+evidence.fileId+'/content',
              label:photoLabels[evidence.purpose.toUpperCase()] || 'Minh chứng sửa chữa',
              capturedAt:evidence.capturedAt,
            },
          }));
          const directBefore = directPhotos.find(p => p.purpose === 'BEFORE')?.photo;
          const directAfter = directPhotos.find(p => p.purpose === 'AFTER')?.photo;
          const directOthers = (directBefore && directAfter)
            ? directPhotos.filter(p => p.photo !== directBefore && p.photo !== directAfter)
            : directPhotos;
          return <div key={attempt.id} className="repairAttempt">
            <p>Tiếp nhận {formatDateTime(attempt.serverReceivedAt)}</p>
            {intake ? <SubmissionPhotos path={path+'/source-tasks/'+intake.taskId+'/submissions/'+intake.submissionId} repair open={setPhoto}/>
            : directPhotos.length ? <div className="stack">
              {directBefore && directAfter && <BeforeAfterSlider before={directBefore} after={directAfter} onOpen={setPhoto}/>}
              {directOthers.length > 0 && <div className="repairPhotos">
                {directOthers.map(entry => <EvidencePhoto key={entry.key} photo={entry.photo} open={setPhoto}/>)}
              </div>}
            </div> : <EmptyState title="Lần nộp này chưa có ảnh."/>}
          </div>;
        })}
        {history.data.attempts.length===0 && <EmptyState title="Chưa có báo cáo sửa chữa."/>}
      </section>
    </div>}
    {action && canDecide && <form className="panel stack repairDecision" onSubmit={event=>{event.preventDefault();void decide();}}>
      <h2><ClipboardCheck size={20} aria-hidden="true"/> Quyết định giám sát</h2>
      <div className="recordActions">
        <label>Lý do quyết định<input value={reason} onChange={event=>setReason(event.target.value)} required/></label>
        <button className="primary" disabled={busy||!reason.trim()}>
          {busy ? 'Đang lưu…' : action==='approve' ? 'Duyệt phương án sửa chữa' : 'Xác nhận hoàn tất sửa chữa'}
        </button>
      </div>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {capabilities.correctRepair && <RepairCorrection path={path} item={current} onChanged={refresh}/>}
    {history.data?.decisions.length ? <details className="panel repairHistory">
      <summary>Lịch sử quyết định ({history.data.decisions.length})</summary>
      {history.data.decisions.map(decision=><p key={decision.id}>
        <strong>{decisionLabels[decision.result?.toUpperCase()] || 'Quyết định đã lưu'}</strong>
        <span>{formatDateTime(decision.at)} · {roleLabel(decision.role)}</span>
        {current?.effectiveDecisionId===decision.id && <span>Quyết định hiện hành</span>}
        {decision.reason}
        {decision.supersedesDecisionId && <span>Thay thế quyết định <ShortId value={decision.supersedesDecisionId} label="mã quyết định cũ"/></span>}
        {decision.basis?.text && <span>{decision.basis.text}</span>}
      </p>)}
    </details> : null}
    {current && <SafetyObligationsPanel key={current.version} path={path} itemId={current.id}/>}
    {photo && <EvidenceDialog title={photo.label} subtitle={photo.capturedAt ? formatDateTime(photo.capturedAt) : undefined} onClose={()=>setPhoto(null)}>
      <img src={photo.src} alt={photo.label}/>
    </EvidenceDialog>}
    {current?.state==='Confirmed' && capabilities.createExport && <ReportExport project={project} repairItem={current.id}/>}
  </article>;
}
