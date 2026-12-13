import {useEffect,useId,useLayoutEffect,useRef,useState,type FormEvent,type ReactNode} from 'react';
import {Alert} from '@/components/arc/alert/alert';
import {request,writeJson} from '../core/http';
import {useCheckedCommand} from '../core/useCheckedCommand';
import {usePreviewConfig} from '../core/preview';
import {dateTime,useResource,type Resource} from '../core/resource';
import {EmptyState,ResourceState,type ResourceErrorMessages} from '../shared/ResourceState/ResourceState';
import {ShortId,StatusPill} from '../shared/RecordMeta/RecordMeta';
import {LockHint} from '../shared/LockHint/LockHint';
import {defectName,formatDateTime,statusLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import {readEntryContext,writeEntryContext} from '../core/scrollHistory';
import {ReportPager} from './ReportDetails';
import {exportStatus,guid,number,reportReason,type Page} from './reporting.api';
import {DefectStatisticsForm} from './DefectStatisticsForm';
import {useProjectFiles} from '../pm/shared/useProjectOptions';

type CatalogEntry = {code:string; name:string; description?:string; isActive:boolean; version:string};
type CatalogInput = {code:string; name:string; description:string; isActive:boolean; reason:string; version?:string};
type EvaluationItem = {fileId:string; eligibility:string; reasonCodes:string[]; eligibleAfter?:string; isCurrent:boolean};
type EvaluationRow = {id:string; projectId:string; status:string; createdAt:string; evaluatedAt?:string};
type Evaluation = EvaluationRow & Page<EvaluationItem>;
type FileView = {
  fileId:string;
  basisHeadId?:string;
  basisVersion:string;
  inventoryVersion:string;
  inventoryComplete:boolean;
  applicableObligations:{id:string; projectId:string; warrantyEndDate:string}[];
  inventoryReasonCodes:string[];
  activeHoldCount:number;
  evaluation:EvaluationItem;
};
type Hold = {id:string; scopeType:'PROJECT' | 'FILE'; scopeId:string; state:'ACTIVE' | 'RELEASED'; reason:string; version:string;
  createdAt:string; releasedAt?:string};
type Statistics = {statistics:{projectId:string; projectDistinctDefects:number; matchedDistinctDefects:number; sharedParts:number;
  unmappedDefects:number; missingReasons:string[]}};

const catalogPath = '/catalog/defect-types/admin';
const retentionPath = (project:string) => '/projects/'+project+'/retention';
const holdsPath = '/retention/holds';
const clean = (form:FormData,name:string) => String(form.get(name) ?? '').trim();
const eligibilityLabel = (state:string) => ({
  BLOCKED_HOLD:'Đang áp dụng lệnh giữ',
  WAITING_RETENTION_BASIS:'Chờ xác nhận căn cứ lưu giữ',
  RETAIN_UNTIL:'Còn trong thời hạn lưu giữ',
  ELIGIBLE_FOR_REVIEW:'Có thể xem xét',
}[state] ?? statusLabel(state));

function Disclosure({title,children}: {title:string; children:ReactNode}) {
  const [open,setOpen] = useState(false);
  return <details className="reportDisclosure" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>{title}</summary>
    {open && children}
  </details>;
}

export function ReportDefectStatistics({project}: {project:string}) {
  return <Disclosure title="Thống kê khiếm khuyết"><StatisticsView project={project}/></Disclosure>;
}

function StatisticsView({project}: {project:string}) {
  const path = '/projects/'+project+'/defect-statistics';
  const state = useResource(path,async signal=>{
    const result = await request<Statistics>(path,{signal});
    if (result.statistics.projectId!==project) throw Error('Thống kê không thuộc dự án đang mở.');
    return result.statistics;
  });
  const data = state.data;
  return <div className="stack reportInner">
    <ResourceState state={state} loading="Đang tải thống kê khiếm khuyết…"/>
    {data && <>
      <p className="recordFacts">Theo phạm vi hiện hành của dự án</p>
      <dl className="reportFacts">
        <div><dt>Khiếm khuyết trong dự án</dt><dd>{number.format(data.projectDistinctDefects)}</dd></div>
        <div><dt>Đã đối chiếu</dt><dd>{number.format(data.matchedDistinctDefects)}</dd></div>
        <div><dt>Chưa gắn đoạn</dt><dd>{number.format(data.unmappedDefects)}</dd></div>
        <div><dt>Phần giao nhau đã ghi nhận</dt><dd>{number.format(data.sharedParts)}</dd></div>
      </dl>
      {data.missingReasons.length>0 && <p className="recordFacts">{data.missingReasons.map(reportReason).join(' · ')}</p>}
    </>}
    <DefectStatisticsForm project={project} onSaved={() => state.retry()}/>
  </div>;
}

function Catalog() {
  const {capabilities} = usePreviewConfig();
  const state = useResource(catalogPath,signal=>request<CatalogEntry[]>(catalogPath,{signal}));
  const [editing,setEditing] = useState<CatalogEntry | 'new'>();
  const [notice,setNotice] = useState('');
  return <section className="stack reportInner">
    <header className="reportSectionHeader"><h3>Loại khiếm khuyết</h3>
      {capabilities.manageAncillary && state.data && <button type="button" className="secondary"
        onClick={()=>{setEditing('new');setNotice('');}}>Thêm loại khiếm khuyết</button>}
    </header>
    <ResourceState state={state} loading="Đang tải danh mục công ty…"/>
    {notice && <p className="reportSuccess" role="status">{notice}</p>}
    {state.data?.length===0 && <EmptyState title="Danh mục chưa có loại khiếm khuyết."/>}
    {!capabilities.manageAncillary && <LockHint compact
      title="Danh mục khiếm khuyết đang ở chế độ chỉ đọc"
      reason="Tài khoản hiện tại chỉ tra cứu danh mục tiếng Việt và mã đối chiếu song ngữ."
      solution="Cần quyền quản trị danh mục để thêm hoặc chỉnh sửa loại khiếm khuyết."/>}
    {state.data?.map(row=>{
      const vi = defectName(row.code);
      const primary = vi && vi !== row.code && vi !== 'Chưa phân loại' ? vi : row.name;
      return <div className="reportTableRow" key={row.code}>
        <div><strong>{primary}</strong>
          <div className="recordFacts">
            <span>Mã chuẩn: <code>{row.code}</code></span>
            {row.name && row.name !== primary && <span>Đối chiếu: {row.name}</span>}
            <StatusPill>{row.isActive?'Đang áp dụng':'Ngừng áp dụng'}</StatusPill>
          </div>
          {row.description && <p className="recordFacts">{row.description}</p>}
        </div>
        {capabilities.manageAncillary && <button type="button" className="secondary" aria-label={'Sửa loại '+row.code}
          onClick={()=>{setEditing(row);setNotice('');}}>Sửa</button>}
      </div>;
    })}
    {capabilities.manageAncillary && editing && <CatalogForm key={editing==='new'?editing:editing.version}
      entry={editing==='new'?undefined:editing} cancel={()=>setEditing(undefined)}
      refresh={()=>{setEditing(undefined);state.retry();}}
      saved={row=>{setEditing(undefined);state.retry();setNotice('Đã đọc lại loại khiếm khuyết '+row.code+'.');}}/>}
  </section>;
}

function CatalogForm({entry,cancel,refresh,saved}: {
  entry?:CatalogEntry; cancel:()=>void; refresh:()=>void; saved:(row:CatalogEntry)=>void;
}) {
  const command = useCheckedCommand(
    (input:CatalogInput,key)=>{
      const {code,version,...fields} = input;
      return writeJson<CatalogEntry>(version?catalogPath+'/'+encodeURIComponent(code):catalogPath,version?'PUT':'POST',
        JSON.stringify(version?fields:{...fields,code}),key,version);
    },
    async (receipt,input)=>{
      const rows = await request<CatalogEntry[]>(catalogPath);
      const current = rows.find(row=>row.code===input.code);
      if (!current || receipt.code!==input.code || current.version!==receipt.version || current.name!==input.name ||
        current.isActive!==input.isActive || (current.description ?? '')!==input.description) {
        throw Error('Danh mục đã thay đổi. Mở lại bản ghi để kiểm tra.');
      }
      return current;
    },saved,
  );
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void command.execute({
      code:entry?.code ?? clean(fields,'code').toUpperCase(),
      name:clean(fields,'name'),description:clean(fields,'description'),isActive:fields.get('active')==='on',
      reason:clean(fields,'reason'),version:entry?.version,
    });
  }
  return <form className="reportForm stack" aria-label={entry?'Sửa loại khiếm khuyết':'Thêm loại khiếm khuyết'} onSubmit={submit}>
    <h4>{entry?'Sửa '+entry.code:'Thêm loại khiếm khuyết'}</h4>
    <fieldset disabled={command.status.busy || command.status.unresolved || command.status.stale}>
      {!entry && <label>Mã loại<input autoFocus name="code" required maxLength={80} pattern="[a-zA-Z0-9_\-]+"/></label>}
      <label>Tên loại<input autoFocus={!!entry} name="name" required maxLength={150} defaultValue={entry?.name}/></label>
      <label>Mô tả<textarea name="description" maxLength={2000} defaultValue={entry?.description}/></label>
      <label>Lý do thay đổi<textarea name="reason" required maxLength={1000}/></label>
      <label className="reportCheck"><input type="checkbox" name="active" defaultChecked={entry?.isActive ?? true}/> Đang áp dụng</label>
    </fieldset>
    <CommandButtons label="Lưu loại khiếm khuyết" status={command.status} retry={()=>void command.execute()} refresh={refresh}>
      <button type="button" className="secondary" onClick={cancel}>Đóng biểu mẫu</button>
    </CommandButtons>
  </form>;
}

function CommandButtons({status,label,retry,refresh,children}: {
  status:{busy?:boolean; error?:string; unresolved?:boolean; stale?:boolean};label:string;retry:()=>void;refresh?:()=>void;children?:ReactNode;
}) {
  return <>
    {status.error && <p className="reportIssue" role="alert">{status.error}</p>}
    <div className="recordActions">
      <button type="submit" className="primary" disabled={status.busy || status.unresolved || status.stale}>{status.busy?'Đang gửi…':label}</button>
      {status.unresolved && <button type="button" className="secondary" onClick={retry}>Kiểm tra yêu cầu</button>}
      {status.stale && refresh && <button type="button" className="secondary" onClick={refresh}>Tải bản mới</button>}
      {children}
    </div>
  </>;
}

function IdLookup({label,button,initial,focusId,onSelect}: {label:string; button:string; initial?:string; focusId?:string; onSelect:(id:string)=>void}) {
  const errorId = useId();
  const [value,setValue] = useState(initial ?? '');
  const [error,setError] = useState('');
  useEffect(() => {
    setValue(initial ?? '');
    setError('');
  }, [initial]);
  return <form className="recordActions reportLookup" noValidate onSubmit={event=>{
    event.preventDefault();
    const id = value.trim().toLowerCase();
    if (!guid.test(id)) {setError('Vui lòng nhập đúng định dạng mã tra cứu.');return;}
    setError('');onSelect(id);
  }}>
    <label>{label}<input name="id" required placeholder="Nhập mã tra cứu…" autoComplete="off" value={value}
      aria-invalid={Boolean(error)} aria-describedby={error ? errorId : undefined}
      onChange={event=>{setValue(event.target.value);if (error) setError('');}}
      data-scroll-focus-id={focusId}/></label>
    <button type="submit" className="secondary">{button}</button>
    {error && <p id={errorId} className="reportIssue" role="alert">{error}</p>}
  </form>;
}

function RetentionInfo({item}: {item:EvaluationItem}) {
  return <div className="stack reportRetentionInfo">
    <div className="recordFacts"><StatusPill>{eligibilityLabel(item.eligibility)}</StatusPill>
      {!item.isCurrent && <span>Cần đánh giá lại</span>}
      {item.eligibleAfter && <span>Xem xét sau <strong className="reportStatValue">{formatDateTime(item.eligibleAfter)}</strong></span>}
    </div>
    {item.reasonCodes.length>0 && <p className="recordFacts reportReasonNote">{[...new Set(item.reasonCodes.map(reportReason))].join(' · ')}</p>}
  </div>;
}

async function readRetentionFile(project:string,id:string,signal?:AbortSignal) {
  const record = await request<FileView>(retentionPath(project)+'/files/'+id,{signal});
  if (record.fileId!==id) throw Error('Kết quả lưu giữ không khớp với tệp đã chọn.');
  return record;
}

function BasisForm({record,project,refresh,saved}: {record:FileView; project:string; refresh:()=>void; saved:(view:FileView)=>void}) {
  const path = retentionPath(project)+'/files/'+record.fileId+'/basis';
  const command = useCheckedCommand(
    (reason:string,key)=>writeJson<{fileId:string; id:string; version:string}>(path,'PUT',JSON.stringify({
      warrantyIds:record.applicableObligations.map(row=>row.id),expectedReferenceInventoryVersion:record.inventoryVersion,reason,
    }),key,record.basisVersion),
    async receipt=>{
      const view = await readRetentionFile(project,record.fileId);
      if (receipt.fileId!==record.fileId || view.basisHeadId!==receipt.id || view.basisVersion!==receipt.version) {
        throw Error('Căn cứ lưu giữ đã thay đổi. Tải bản mới để đối chiếu.');
      }
      return view;
    },saved,
  );
  return <form className="reportForm stack" aria-label="Xác nhận căn cứ lưu giữ" onSubmit={event=>{
    event.preventDefault();void command.execute(clean(new FormData(event.currentTarget),'reason'));
  }}>
    <label>Lý do xác nhận căn cứ<textarea name="reason" required maxLength={2000}
      disabled={command.status.busy || command.status.unresolved || command.status.stale}/></label>
    <CommandButtons label="Xác nhận căn cứ lưu giữ" status={command.status} refresh={refresh} retry={()=>void command.execute()}/>
  </form>;
}

const retentionFileErrorMessages: ResourceErrorMessages = {
  403: {
    title: 'Bạn chưa được cấp quyền xem lưu giữ tệp này',
    description: 'Tệp này nằm ngoài phạm vi dự án hoặc vai trò hiện tại của bạn.',
  },
  404: {
    title: 'Không tìm thấy tệp lưu giữ',
    description: 'Tệp không tồn tại trong dự án đang chọn hoặc đã bị gỡ khỏi danh mục.',
  },
  500: {
    title: 'Chưa tải được tình trạng lưu giữ tệp',
    description: 'Không đọc được dữ liệu lưu giữ từ máy chủ. Vui lòng thử tải lại.',
  },
};

function RetentionFile({project,id,state,refreshed}: {project:string; id:string; state:Resource<FileView | null>; refreshed:number}) {
  const {capabilities} = usePreviewConfig();
  const [verified,setVerified] = useState<{revision:FileView; refreshed:number}>();
  const retryFocusPending = useRef(false);
  const retryAbortCleanup = useRef<(() => void) | null>(null);
  const revision = verified?.refreshed===refreshed ? verified.revision : undefined;
  const record = state.data && (revision ?? state.data);
  const exportsHref = workspaceHref(project, 'reports') + '?tab=exports';

  const clearRetryAbort = () => {
    retryAbortCleanup.current?.();
    retryAbortCleanup.current = null;
  };

  useEffect(() => () => {
    retryFocusPending.current = false;
    clearRetryAbort();
  }, []);

  useLayoutEffect(() => {
    if (!retryFocusPending.current) return;
    if (record === undefined && !state.error) return;
    retryFocusPending.current = false;
    clearRetryAbort();
    if (document.querySelector('[role="dialog"]')) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement) return;
    const target = document.getElementById('report-retention-title');
    if (target && target.getClientRects().length) {
      target.focus({preventScroll: true});
    }
  }, [record, state.error]);

  const handleRetry = () => {
    clearRetryAbort();
    retryFocusPending.current = true;
    const abort = () => {
      retryFocusPending.current = false;
      clearRetryAbort();
    };
    const onWheel = (event: WheelEvent) => { if (event.isTrusted) abort(); };
    const onPointerDown = (event: PointerEvent) => { if (event.isTrusted) abort(); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isTrusted && (event.key === 'Tab' || event.ctrlKey || event.metaKey)) abort();
    };
    window.addEventListener('wheel', onWheel, {passive: true});
    window.addEventListener('pointerdown', onPointerDown, {capture: true, passive: true});
    window.addEventListener('keydown', onKeyDown, {capture: true, passive: true});
    retryAbortCleanup.current = () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
    state.retry();
  };

  return <section className="reportInset stack" aria-label="Tình trạng lưu giữ tệp">
    <ResourceState
      state={{...state, retry: handleRetry}}
      loading="Đang đối chiếu tệp với dự án…"
      backHref={state.statusCode === 404 ? exportsHref : undefined}
      backLabel="Về tệp đã xuất"
      messages={retentionFileErrorMessages}
    />
    {record && <>
      <div className="recordFacts"><ShortId value={id} label="mã tệp"/>
        <StatusPill>{record.inventoryComplete?'Đã đối chiếu nguồn':'Chưa đủ nguồn'}</StatusPill>
        <span><strong className="reportStatValue">{number.format(record.activeHoldCount)}</strong> lệnh giữ đang áp dụng</span>
      </div>
      <RetentionInfo item={record.evaluation}/>
      {!record.inventoryComplete && <p className="recordFacts reportReasonNote">
        Nguồn đối chiếu chưa hoàn chỉnh nên chưa thể xác nhận căn cứ lưu giữ.
      </p>}
      {record.inventoryReasonCodes.length>0 && <p className="recordFacts reportReasonNote">{[...new Set(record.inventoryReasonCodes.map(reportReason))].join(' · ')}</p>}
      {!capabilities.manageAncillary && <LockHint compact
        title="Xác nhận căn cứ lưu giữ đang khóa"
        reason="Phiên hiện tại ở chế độ chỉ đọc nên không thể gửi xác nhận căn cứ lưu giữ."
        solution="Dùng tài khoản có quyền quản trị lưu giữ để xác nhận căn cứ cho tệp này."/>}
      {record.applicableObligations.length>0 && <div className="stack reportObligations"><strong className="reportObligationsHead">Nghĩa vụ bảo hành ({number.format(record.applicableObligations.length)})</strong><ul className="reportList">
        {record.applicableObligations.map(row=><li key={row.id}><ShortId value={row.id} label="mã kỳ bảo hành"/>
          <span className="reportObligationDate">Đến {row.warrantyEndDate.split('-').reverse().join('/')}</span>
        </li>)}
      </ul></div>}
      {revision?.basisHeadId===record.basisHeadId && revision && <p className="reportSuccess" role="status">
        Đã đọc lại căn cứ lưu giữ. {revision.basisHeadId && <ShortId value={revision.basisHeadId} label="mã căn cứ"/>}
      </p>}
      {capabilities.manageAncillary && record.inventoryComplete && <BasisForm key={record.basisVersion} project={project} record={record}
        refresh={()=>{setVerified(undefined);state.retry();}} saved={saved=>setVerified({revision:saved,refreshed})}/>}
    </>}
  </section>;
}

async function readEvaluation(project:string,id:string,signal?:AbortSignal,cursor?:string) {
  const query = new URLSearchParams({pageSize:'20'});
  if (cursor) query.set('cursor',cursor);
  const result = await request<Evaluation>(retentionPath(project)+'/evaluations/'+id+'?'+query,{signal});
  if (result.id!==id || result.projectId!==project) throw Error('Lượt đánh giá không thuộc dự án đang mở.');
  return result;
}

function EvaluationDetail({id,project,onFile}: {id:string; project:string; onFile:(file:string)=>void}) {
  const [cursors,setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const state = useResource(project+'/'+id+'/evaluation/'+(cursor ?? ''),signal=>readEvaluation(project,id,signal,cursor));
  const queued = state.data?.status==='QUEUED';
  useEffect(()=>{
    if (!queued) return;
    const timer = window.setTimeout(state.retry,1800);
    return ()=>window.clearTimeout(timer);
  },[queued,state.retry]);
  return <section className="reportInset stack" aria-label="Kết quả đánh giá lưu giữ">
    <ResourceState state={state} loading="Đang tải lượt đánh giá…"/>
    {state.data && <>
      <div className="recordFacts"><ShortId value={id} label="mã lượt đánh giá"/>
        <strong role="status">{state.data.status==='COMPLETE'?'Đã đánh giá':exportStatus(state.data.status)}</strong>
        {state.data.evaluatedAt && <span>{dateTime(state.data.evaluatedAt)}</span>}
      </div>
      {!queued && state.data.items.length===0 && <EmptyState title="Lượt đánh giá chưa có tệp trong phạm vi."/>}
      {state.data.items.map(item=><div className="reportTableRow" key={item.fileId}>
        <button className="secondary" type="button" onClick={()=>onFile(item.fileId)}>Tra tệp #{item.fileId.slice(0,4)}</button>
        <RetentionInfo item={item}/>
      </div>)}
    </>}
    <ReportPager previous={!!cursor} next={!!state.data?.nextCursor}
      onPrevious={()=>setCursors(values=>values.slice(0,-1))}
      onNext={()=>{if (state.data?.nextCursor) setCursors(values=>[...values,state.data!.nextCursor!]);}}/>
  </section>;
}

function Evaluations({project,file,onFile}: {project:string; file?:string; onFile:(file:string)=>void}) {
  const {capabilities} = usePreviewConfig();
  const [selected,setSelected] = useState<string>();
  const [cursors,setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1);
  const root = retentionPath(project)+'/evaluations';
  const query = new URLSearchParams({limit:'10'});
  if (cursor) query.set('cursor',cursor);
  const path = root+'?'+query;
  const state = useResource(path,async signal=>{
    const rows = await request<Page<EvaluationRow>>(path,{signal});
    return {...rows,items:rows.items.filter(row=>row.projectId===project && guid.test(row.id))};
  });
  const command = useCheckedCommand(
    (fileId:string,key)=>writeJson<EvaluationRow>(root,'POST',JSON.stringify({fileIds:[fileId]}),key),
    receipt=>{
      if (receipt.projectId!==project || !guid.test(receipt.id)) throw Error('Lượt đánh giá không thuộc dự án đang mở.');
      return readEvaluation(project,receipt.id);
    },
    result=>{setSelected(result.id);setCursors([]);state.retry();},
  );
  return <div className="stack reportInner">
    {!capabilities.manageAncillary && file && <LockHint compact
      title="Đánh giá lưu giữ tệp đang khóa"
      reason="Phiên hiện tại đang ở chế độ chỉ đọc nên không thể khởi chạy lượt đánh giá mới."
      solution="Dùng tài khoản có quyền quản trị lưu giữ để chạy đánh giá lưu giữ tệp."/>}
    {capabilities.manageAncillary && file && <form className="recordActions" onSubmit={event=>{
      event.preventDefault();void command.execute(file);
    }}>
      <CommandButtons label="Đánh giá tệp đã chọn" status={command.status} retry={()=>void command.execute()}/>
    </form>}
    <ResourceState state={state} loading="Đang tải các lượt đánh giá lưu giữ…"/>
    {state.data?.items.length===0 && <EmptyState title="Dự án chưa có lượt đánh giá lưu giữ."/>}
    {state.data?.items.map(row=><div className="reportTableRow" key={row.id}>
      <span className="recordFacts"><ShortId value={row.id} label="mã lượt đánh giá"/>{dateTime(row.createdAt)}</span>
      <button type="button" className="secondary" aria-expanded={selected===row.id}
        onClick={()=>setSelected(selected===row.id?undefined:row.id)}>Mở lượt #{row.id.slice(0,4)}</button>
    </div>)}
    <ReportPager previous={!!cursor} next={!!state.data?.nextCursor}
      onPrevious={()=>setCursors(values=>values.slice(0,-1))}
      onNext={()=>{if (state.data?.nextCursor) setCursors(values=>[...values,state.data!.nextCursor!]);}}/>
    {selected && <EvaluationDetail key={selected} id={selected} project={project} onFile={onFile}/>}
  </div>;
}

async function readHold(project:string,id:string,signal?:AbortSignal) {
  const hold = await request<Hold>(holdsPath+'/'+id,{signal});
  if (hold.id!==id || !guid.test(hold.scopeId) || (hold.scopeType==='PROJECT' && hold.scopeId!==project)) {
    throw Error('Lệnh giữ không thuộc dự án đang mở.');
  }
  if (hold.scopeType==='FILE') await readRetentionFile(project,hold.scopeId,signal);
  return hold;
}

function HoldDetails({hold,project,refresh,saved}: {hold:Hold; project:string; refresh:()=>void; saved:(hold:Hold)=>void}) {
  const {capabilities} = usePreviewConfig();
  const command = useCheckedCommand(
    (reason:string,key)=>writeJson<Hold>(holdsPath+'/'+hold.id+'/release','POST',JSON.stringify({reason}),key,hold.version),
    async receipt=>{
      const current = await readHold(project,hold.id);
      if (receipt.id!==current.id || current.version!==receipt.version || current.state!=='RELEASED') {
        throw Error('Chưa đọc lại được trạng thái hủy lệnh giữ.');
      }
      return current;
    },saved,
  );
  return <section className="reportInset stack" aria-label="Chi tiết lệnh giữ">
    <div className="recordFacts"><ShortId value={hold.id} label="mã lệnh giữ"/>
      <StatusPill tone={hold.state==='ACTIVE'?'wait':'ok'}>{hold.state==='ACTIVE'?'Lệnh giữ đang áp dụng':'Đã gỡ lệnh giữ'}</StatusPill>
      <span>{hold.scopeType==='FILE'?'Tệp':'Dự án'}</span><ShortId value={hold.scopeId} label="mã phạm vi"/>
    </div>
    <p>{hold.reason}</p><p className="recordFacts">Lập ngày {dateTime(hold.createdAt)}
      {hold.releasedAt && ' · Gỡ ngày '+dateTime(hold.releasedAt)}</p>
    {!capabilities.manageAncillary && hold.state==='ACTIVE' && <LockHint compact
      title="Gỡ lệnh phong tỏa đang khóa"
      reason="Phiên hiện tại đang ở chế độ chỉ đọc."
      solution="Dùng tài khoản có quyền quản trị lưu giữ để gỡ lệnh phong tỏa."/>}
    {capabilities.manageAncillary && hold.state==='ACTIVE' && <form className="reportForm stack" aria-label="Gỡ lệnh giữ" onSubmit={event=>{
      event.preventDefault();void command.execute(clean(new FormData(event.currentTarget),'reason'));
    }}>
      <label>Lý do gỡ lệnh giữ<textarea name="reason" required maxLength={2000}
        disabled={command.status.busy || command.status.unresolved || command.status.stale}/></label>
      <CommandButtons label="Gỡ lệnh giữ" status={command.status} refresh={refresh} retry={()=>void command.execute()}/>
    </form>}
  </section>;
}

function Holds({project,projectName,file,synced}: {project:string; projectName?:string; file?:string; synced:()=>void}) {
  const {capabilities} = usePreviewConfig();
  const [creating,setCreating] = useState(false);
  const [scopeType,setScopeType] = useState<'PROJECT' | 'FILE'>(file ? 'FILE' : 'PROJECT');
  const [fileInput,setFileInput] = useState(file ?? '');
  const [holdReason,setHoldReason] = useState('');
  const [scopeError,setScopeError] = useState('');
  const [selected,setSelected] = useState<string>();
  const [changed,setChanged] = useState<Hold>();
  const [notice,setNotice] = useState('');
  const {options: projectFiles, loading: filesLoading} = useProjectFiles(project);
  useEffect(() => {
    if (file) { setFileInput(file); setScopeType('FILE'); }
  }, [file]);
  const state = useResource(selected ? project+'/hold/'+selected : '',signal=>selected?readHold(project,selected,signal):Promise.resolve(null));
  const hold = changed?.id===selected ? changed : state.data;
  const resolvedTargetId = scopeType === 'FILE' ? fileInput.trim() : project;
  const command = useCheckedCommand(
    (input:{scopeType:'FILE' | 'PROJECT';scopeId:string;reason:string},key)=>writeJson<Hold>(holdsPath,'POST',JSON.stringify(input),key),
    async (receipt,input)=>{
      if (!guid.test(receipt.id)) throw Error('Chưa xác định được mã lệnh giữ.');
      const current = await readHold(project,receipt.id);
      if (current.scopeId!==input.scopeId || current.scopeType!==input.scopeType || current.version!==receipt.version || current.state!=='ACTIVE') {
        throw Error('Lệnh giữ không khớp với phạm vi đã chọn.');
      }
      return current;
    },
    result=>{setCreating(false);setHoldReason('');setChanged(result);setSelected(result.id);setNotice('Đã đọc lại lệnh giữ đang áp dụng.');synced();},
  );
  return <section className="reportInner stack">
    <IdLookup label="Mã lệnh giữ" button="Tra lệnh giữ" onSelect={id=>{setChanged(undefined);setSelected(id);setNotice('');if (id===selected) state.retry();}}/>
    {selected && !changed && <ResourceState state={state} loading="Đang đối chiếu lệnh giữ…"/>}
    {notice && <p className="reportSuccess" role="status">{notice}</p>}
    {hold && <HoldDetails key={hold.id+'/'+hold.version} hold={hold} project={project}
      refresh={()=>{setChanged(undefined);state.retry();}}
      saved={result=>{setChanged(result);setNotice('Đã đọc lại lệnh giữ sau khi gỡ.');synced();}}/>}
    {capabilities.manageAncillary ? (creating
      ? <form className="reportForm stack" aria-label="Tạo lệnh giữ" onSubmit={event=>{
        event.preventDefault();
        setScopeError('');
        if (scopeType === 'FILE' && !guid.test(resolvedTargetId)) {
          setScopeError('Vui lòng nhập đúng định dạng mã tệp cần áp dụng phong tỏa.');
          return;
        }
        if (resolvedTargetId && holdReason.trim()) {
          void command.execute({scopeType,scopeId:resolvedTargetId,reason:holdReason.trim()});
        }
      }}>
        <fieldset disabled={command.status.busy || command.status.unresolved}>
          <label>Loại đối tượng phong tỏa
            <select name="scope" value={scopeType} onChange={e => { setScopeType(e.target.value === 'FILE' ? 'FILE' : 'PROJECT'); setScopeError(''); }}>
              <option value="PROJECT">Toàn bộ dự án đang mở</option>
              <option value="FILE">Tệp minh chứng cụ thể</option>
            </select>
          </label>
          {scopeType === 'FILE' && (
            <>
              <label>Chọn tệp hợp lệ trong dự án
                <select
                  value={projectFiles.some(f => f.id === fileInput.trim()) ? fileInput.trim() : ''}
                  onChange={e => { setFileInput(e.target.value); setScopeError(''); }}
                  disabled={filesLoading}
                >
                  <option value="">
                    {filesLoading
                      ? 'Đang tải danh sách tệp…'
                      : projectFiles.length > 0
                        ? `— Chọn tệp của dự án (${projectFiles.length} tệp) —`
                        : '— Chưa có tệp bàn giao / xuất nào —'}
                  </option>
                  {projectFiles.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                </select>
              </label>
            </>
          )}
          <label>Căn cứ &amp; lý do áp dụng lệnh phong tỏa
            <textarea name="reason" value={holdReason} onChange={e => setHoldReason(e.target.value)} required maxLength={2000}
              placeholder="Ghi rõ căn cứ thanh tra, tranh chấp hoặc yêu cầu bảo toàn chứng cứ…"/>
          </label>
        </fieldset>
        {scopeError && <p className="projectFieldError" role="alert">{scopeError}</p>}
        <div className="legalHoldConfirmCard" data-scope-type={scopeType} data-target-id={resolvedTargetId || 'missing'} aria-label="Xác nhận đối tượng phong tỏa">
          <strong>Xác nhận phạm vi trước khi áp dụng</strong>
          <dl className="legalHoldConfirmRows">
            <div><dt>Loại đối tượng:</dt><dd>{scopeType === 'PROJECT' ? 'Toàn bộ dự án' : 'Tệp minh chứng cụ thể'}</dd></div>
            <div><dt>Đối tượng đang tác động:</dt><dd>{scopeType === 'PROJECT'
              ? <>{projectName || 'Dự án đang mở'} <ShortId value={project} label="mã dự án" compact/></>
              : guid.test(resolvedTargetId) ? <ShortId value={resolvedTargetId} label="mã tệp" compact/> : 'Chưa nhập mã tệp hợp lệ'}</dd></div>
            <div><dt>Căn cứ áp dụng:</dt><dd>{holdReason.trim() || 'Chưa nhập căn cứ áp dụng'}</dd></div>
            <div><dt>Quyền thực hiện:</dt><dd>Đủ quyền thiết lập và gỡ lệnh phong tỏa pháp lý</dd></div>
          </dl>
        </div>
        <CommandButtons label="Áp dụng lệnh giữ" status={command.status} retry={()=>void command.execute()}>
          <button type="button" className="secondary" onClick={()=>setCreating(false)} disabled={command.status.busy}>Đóng biểu mẫu</button>
        </CommandButtons>
      </form>
      : <button type="button" className="primary recordLink" onClick={()=>setCreating(true)}>Thiết lập lệnh phong tỏa mới</button>)
      : <LockHint compact
          title="Thiết lập / Gỡ lệnh phong tỏa pháp lý đang khóa"
          reason="Phiên hiện tại đang ở chế độ chỉ đọc nên không thể tạo hoặc gỡ lệnh phong tỏa."
          solution="Đăng nhập bằng tài khoản có quyền quản trị lưu giữ để thực hiện thao tác này."
        />}
  </section>;
}

export function LegalHoldPanel({project,projectName,file}: {project:string; projectName?:string; file?:string}) {
  return <div className="stack reportInner">
    <div className="legalHoldIntro">
      <h3>Phong tỏa pháp lý</h3>
      <p className="recordFacts">Thiết lập lệnh giữ để khóa hủy/xóa tệp hoặc toàn bộ hồ sơ dự án khi có thanh tra, tranh chấp hoặc yêu cầu bảo toàn chứng cứ.</p>
    </div>
    <Holds project={project} projectName={projectName} file={file} synced={()=>{}}/>
  </div>;
}

export function DefectCatalogPanel() {
  return <Catalog/>;
}

interface RetentionLookupContext {
  project: string;
  fileId: string;
}

function readScopedRetentionLookup(project: string): string | undefined {
  const ctx = readEntryContext<RetentionLookupContext>('retentionLookup');
  if (!ctx || ctx.project !== project) return undefined;
  return typeof ctx.fileId === 'string' && guid.test(ctx.fileId) ? ctx.fileId : undefined;
}

export function RetentionPanel({
  project,
  initialFile,
  autoFocusHeading = false,
  canAutoFocusHeading,
  onHeadingFocused,
  onFileRouteSync,
  focusSeq = 0,
  hideDuplicateHolds = false,
}: {
  project: string;
  initialFile?: string;
  autoFocusHeading?: boolean;
  canAutoFocusHeading?: () => boolean;
  onHeadingFocused?: () => void;
  onFileRouteSync?: (fileId: string) => void;
  focusSeq?: number;
  hideDuplicateHolds?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const skipNextInitialFocus = useRef(false);
  const normalizedInitial = initialFile?.trim().toLowerCase();
  const initialValid = normalizedInitial && guid.test(normalizedInitial) ? normalizedInitial : undefined;
  const invalidInitial = Boolean(normalizedInitial && !initialValid);
  const resolveInitialFile = () => initialValid ?? (invalidInitial ? undefined : readScopedRetentionLookup(project));
  const [file,setFile] = useState<string|undefined>(resolveInitialFile);
  const [dismissedInvalidUrl,setDismissedInvalidUrl] = useState(false);
  const [refresh,setRefresh] = useState(0);
  useEffect(() => {
    setFile(initialValid ?? (invalidInitial ? undefined : readScopedRetentionLookup(project)));
    setDismissedInvalidUrl(false);
  }, [project, initialFile, initialValid, invalidInitial]);
  const state = useResource(file ? project+'/'+file+'/retention/'+refresh : '',signal=>file?readRetentionFile(project,file,signal):Promise.resolve(null));
  const scopedFile = state.data?.fileId;
  const change = () => setRefresh(value=>value+1);
  const choose = (id:string) => {
    setDismissedInvalidUrl(true);
    setFile(id);
    change();
    writeEntryContext<RetentionLookupContext>('retentionLookup', {project, fileId: id});
    if (onFileRouteSync && normalizedInitial !== id) {
      skipNextInitialFocus.current = true;
      onFileRouteSync(id);
    }
  };
  const showInvalidUrl = invalidInitial && !dismissedInvalidUrl && !file;
  const exportsHref = workspaceHref(project, 'reports') + '?tab=exports';
  useLayoutEffect(() => {
    if (skipNextInitialFocus.current) {
      skipNextInitialFocus.current = false;
      return;
    }
    if (!initialFile || !autoFocusHeading || !heading.current) return;
    if (canAutoFocusHeading && !canAutoFocusHeading()) return;
    if (document.querySelector('[role="dialog"]')) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && active !== heading.current && active.closest('.systemAdminPage')
      && active.matches('a[href], button, input, select, textarea, [role="tab"]')) {
      return;
    }
    heading.current.focus({preventScroll: true});
    onHeadingFocused?.();
  }, [initialFile, autoFocusHeading, focusSeq, canAutoFocusHeading, onHeadingFocused]);
  return <div className="stack reportInner">
    <section className="stack reportInset" aria-labelledby="report-retention-title">
      <h3 ref={heading} id="report-retention-title" data-scroll-focus-id="report-retention-title" tabIndex={-1}>Lưu giữ tệp dự án</h3>
      <RetentionFileQuickPicker project={project} selected={file} onSelect={choose}/>
      <IdLookup label="Hoặc nhập mã tệp" button="Tra lưu giữ" initial={file} focusId="retention-file-input" onSelect={choose}/>
      {showInvalidUrl && <Alert tone="danger" title="Liên kết không hợp lệ" className="resourceErrorAlert">
        <div className="resourceErrorBody">
          <div className="resourceHelp">Liên kết tra lưu giữ không hợp lệ. Hãy nhập mã tệp hoặc mở lại từ Tệp đã xuất.</div>
          <div className="resourceActions">
            <a className="secondary" href={exportsHref}>Về tệp đã xuất</a>
          </div>
        </div>
      </Alert>}
      {!file && !showInvalidUrl && <EmptyState title="Chưa chọn tệp để tra lưu giữ.">
        Nhập mã tệp dự án hoặc mở từ Tệp đã xuất để đối chiếu trạng thái lưu giữ.
      </EmptyState>}
      {file && <RetentionFile key={file} project={project} id={file} state={state} refreshed={refresh}/>}
    </section>
    <Disclosure title="Các lượt đánh giá lưu giữ"><Evaluations project={project} file={scopedFile} onFile={choose}/></Disclosure>
    {!hideDuplicateHolds && <Disclosure title="Lệnh giữ hồ sơ"><Holds project={project} file={scopedFile} synced={change}/></Disclosure>}
  </div>;
}

function RetentionFileQuickPicker({project, selected, onSelect}: {project: string; selected?: string; onSelect: (id: string) => void}) {
  const {options, loading} = useProjectFiles(project);
  return (
    <label className="reportLookupField">
      <span>Chọn tệp dự án để tra nhanh</span>
      <select
        aria-label="Chọn tệp dự án để tra lưu giữ"
        value={selected && options.some(o => o.id === selected) ? selected : ''}
        onChange={e => { if (e.target.value) onSelect(e.target.value); }}
        disabled={loading}
      >
        <option value="">
          {loading
            ? 'Đang tải danh sách tệp…'
            : options.length > 0
              ? `— Chọn từ ${options.length} tệp hợp lệ trong dự án —`
              : '— Chưa có tệp bàn giao / tệp xuất nào —'}
        </option>
        {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
    </label>
  );
}

export function ReportAncillary({project,initialFile}: {project:string; initialFile?:string}) {
  return <div className="stack reportInner">
    <Disclosure title="Danh mục khiếm khuyết của công ty"><Catalog/></Disclosure>
    <RetentionPanel project={project} initialFile={initialFile}/>
  </div>;
}
