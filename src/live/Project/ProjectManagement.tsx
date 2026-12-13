import {useState,type FormEvent} from 'react';
import {Building2,CalendarRange,UserRound} from 'lucide-react';
import {activeManagers,primaryManager,projectOverview,workPackage,type Handover,type Manager,type Overview,type WorkPackage} from './Project.api';
import {EmptyState,ResourceState} from '../shared/ResourceState/ResourceState';
import {useResource} from '../core/resource';
import {writeJson} from '../core/http';
import {useCheckedCommand} from '../core/useCheckedCommand';
import {usePreviewConfig} from '../core/preview';
import {projectRoot} from '../core/schedule';
import {StatusPill} from '../shared/RecordMeta/RecordMeta';
import {statusLabel} from '../core/labels';
import './ProjectManagement.scss';

const dateOnly = (value?:string|null) => value?.split('-').reverse().join('/') || 'Chưa ghi';
const assignmentDate = () => new Date().toISOString().slice(0,10);
const value = (form:FormData,name:string) => String(form.get(name) ?? '').trim();
type Saved = {name?:string; manager?:string};

export function ProjectManagement({project,documents,onSaved,section='all',onWarrantyChange}:{
  project:string; documents?:Handover[]; onSaved:(value:Saved)=>void; section?:'all'|'info'|'warranty'; onWarrantyChange?:()=>void;
}) {
  const {capabilities} = usePreviewConfig();
  const [message,setMessage] = useState('');
  const core = useResource(project,signal=>workPackage(project,signal));
  const overview = useResource(project,signal=>projectOverview(project,signal));
  const manager = useResource(project,signal=>primaryManager(project,signal));
  const mutable = capabilities.manageProject && core.data?.status?.toUpperCase()!=='CLOSED' && Boolean(core.data);
  const saved = (text:string, change?:Saved) => {
    if (change) onSaved(change);
    setMessage(text);
  };
  return <div className="stack supProjectManagement">
    {message && <p className="projectSaved" role="status">{message}</p>}
    {(section === 'all' || section === 'info') && <>
    <section className="panel stack projectManagementSection" aria-label="Thông tin công trình">
      <h2><Building2 size={18} aria-hidden="true"/> Thông tin công trình</h2>
      <ResourceState state={core} loading="Đang tải thông tin công trình…"/>
      <ResourceState state={overview} loading="Đang tải địa bàn công trình…"/>
      {core.data && <dl className="projectFacts">
        <div><dt>Địa bàn</dt><dd>{overview.data?.locality || 'Chưa ghi'}</dd></div>
        <div><dt>Ngày bắt đầu</dt><dd>{dateOnly(core.data.startDate)}</dd></div>
        <div><dt>Ngày kết thúc</dt><dd>{dateOnly(core.data.endDate)}</dd></div>
        <div><dt>Trạng thái</dt><dd>{statusLabel(core.data.status)}</dd></div>
        {core.data.description && <div className="projectWide"><dt>Mô tả</dt><dd>{core.data.description}</dd></div>}
      </dl>}
      {mutable && core.data && <ProjectEdit key={'project/'+core.data.rowVersion} data={core.data} reload={core.retry} onSaved={name=>{
        core.retry(); overview.retry(); saved('Đã lưu thông tin công trình.',{name});
      }}/>}
      {mutable && overview.data && <LocalityEdit key={'locality/'+overview.data.version} data={overview.data} reload={overview.retry} onSaved={()=>{
        overview.retry(); core.retry(); saved('Đã cập nhật địa bàn.');
      }}/>}
    </section>
    <section className="panel stack projectManagementSection" aria-label="Quản lý dự án chính">
      <h2><UserRound size={18} aria-hidden="true"/> Quản lý dự án chính</h2>
      <ResourceState state={manager} loading="Đang tải phân công…"/>
      {manager.data?.primaryProjectManager && <p>
        <strong>{manager.data.primaryProjectManager.displayName}</strong> · Phụ trách từ {dateOnly(manager.data.primaryProjectManager.validFrom)}
      </p>}
      {manager.data && !manager.data.primaryProjectManager && <EmptyState title="Chưa có quản lý dự án chính."/>}
      {mutable && manager.data?.primaryProjectManager && <ManagerEdit key={manager.data.primaryProjectManager.membershipVersion}
        project={project} data={manager.data.primaryProjectManager} reload={manager.retry}
        onSaved={name=>{manager.retry(); saved('Đã đổi quản lý dự án chính.',{manager:name});}}/>}
    </section>
    </>}
    {(section === 'all' || section === 'warranty') && <section className="panel stack projectManagementSection" aria-label="Kỳ bảo hành">
      <h2><CalendarRange size={18} aria-hidden="true"/> Kỳ bảo hành</h2>
      {overview.data?.warranties.length===0 && <EmptyState title="Chưa ghi nhận kỳ bảo hành."/>}
      {overview.data?.warranties.map(row=><div className="warrantyRow" key={row.id}>
        <div><strong>{row.roadSectionId ? core.data?.roadSections.find(road=>road.roadSectionId===row.roadSectionId)?.name ||
          core.data?.roadSections.find(road=>road.roadSectionId===row.roadSectionId)?.code || 'Đoạn tuyến' : 'Toàn dự án'}</strong>
          <p>{dateOnly(row.startDate)} – {dateOnly(row.endDate)}</p></div>
        <StatusPill>{statusLabel(row.status)}</StatusPill>
      </div>)}
      {mutable && core.data && overview.data && documents && <WarrantyEdit key={overview.data.warranties.length}
        data={core.data} documents={documents} reload={overview.retry}
        onSaved={()=>{overview.retry(); onWarrantyChange?.(); saved('Đã ghi nhận kỳ bảo hành.');}}/>}
    </section>}
  </div>;
}

function CommandFeedback({status,retry,reload}:{
  status:{busy?:boolean;error?:string;unresolved?:boolean;stale?:boolean}; retry:()=>void; reload:()=>void;
}) {
  return <div className="projectWide projectCommandFeedback">
    {status.error && <p role="alert">{status.error}</p>}
    {status.unresolved && <button type="button" className="secondary" onClick={retry}>Kiểm tra lại kết quả</button>}
    {status.stale && <button type="button" className="secondary" onClick={reload}>Tải dữ liệu mới</button>}
  </div>;
}

type ProjectInput = {name:string;description:string|null;engineeringUtmSrid:number|null;startDate:string|null;endDate:string|null};
function ProjectEdit({data,reload,onSaved}:{data:WorkPackage;reload:()=>void;onSaved:(name:string)=>void}) {
  const path = projectRoot(data.projectId);
  const [validation,setValidation] = useState('');
  const command = useCheckedCommand(
    (input:ProjectInput,key)=>writeJson(path,'PUT',JSON.stringify({...input,expectedRowVersion:data.rowVersion,operationId:key}),key),
    async (_,input)=>{
      const read = await workPackage(data.projectId);
      if (read.name!==input.name || (read.description || null)!==input.description || (read.startDate || null)!==input.startDate ||
          (read.endDate || null)!==input.endDate || (read.engineeringUtmSrid ?? null)!==input.engineeringUtmSrid)
        throw Error('Thông tin đã lưu chưa xuất hiện trong hồ sơ.');
      return read.name;
    },
    onSaved,
  );
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = value(form,'name');
    const startDate = value(form,'start') || null;
    const endDate = value(form,'end') || null;
    if (!name || (startDate && endDate && endDate < startDate)) {
      setValidation(name ? 'Ngày kết thúc phải từ ngày bắt đầu trở đi.' : 'Nhập tên công trình.');
      return;
    }
    setValidation('');
    void command.execute({name,startDate,endDate,description:value(form,'description')||null,engineeringUtmSrid:data.engineeringUtmSrid ?? null});
  }
  return <details className="projectEdit">
    <summary>Chỉnh thông tin công trình</summary>
    <form className="projectEditForm" onSubmit={submit}>
      <label className="projectWide">Tên công trình<input name="name" defaultValue={data.name} required maxLength={255}/></label>
      <label>Bắt đầu<input name="start" type="date" defaultValue={data.startDate}/></label>
      <label>Kết thúc<input name="end" type="date" defaultValue={data.endDate}/></label>
      <label className="projectWide">Mô tả<textarea name="description" defaultValue={data.description} rows={2}/></label>
      {validation && <p className="projectWide" role="alert">{validation}</p>}
      <div className="projectWide"><button className="primary" disabled={command.status.busy || command.status.stale || command.status.unresolved}>Lưu thông tin</button></div>
      {command.status.error && <CommandFeedback status={command.status} retry={()=>void command.execute()} reload={reload}/>}
    </form>
  </details>;
}

function LocalityEdit({data,reload,onSaved}:{data:Overview;reload:()=>void;onSaved:()=>void}) {
  const command = useCheckedCommand(
    (input:{locality:string|null;reason:string},key)=>writeJson(projectRoot(data.projectId)+'/locality','PUT',JSON.stringify(input),key,data.version),
    async (_,input)=>{
      const read = await projectOverview(data.projectId);
      if ((read.locality || null)!==input.locality) throw Error('Địa bàn đã lưu chưa xuất hiện trong hồ sơ.');
    },
    onSaved,
  );
  return <details className="projectEdit">
    <summary>Cập nhật địa bàn</summary>
    <form className="projectEditForm" onSubmit={event=>{
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const reason = value(form,'reason');
      if (reason) void command.execute({locality:value(form,'locality') || null,reason});
    }}>
      <label>Địa bàn<input name="locality" maxLength={200} defaultValue={data.locality}/></label>
      <label>Lý do<input name="reason" maxLength={1000} required/></label>
      <div className="projectWide"><button className="primary" disabled={command.status.busy || command.status.stale || command.status.unresolved}>Lưu địa bàn</button></div>
      {command.status.error && <CommandFeedback status={command.status} retry={()=>void command.execute()} reload={reload}/>}
    </form>
  </details>;
}

function ManagerEdit({project,data,reload,onSaved}:{project:string;data:Manager;reload:()=>void;onSaved:(name:string)=>void}) {
  const today = assignmentDate();
  const [open,setOpen] = useState(false);
  const candidates = useResource(open && today>data.validFrom ? 'available-managers' : '',signal=>open && today>data.validFrom ? activeManagers(signal) : Promise.resolve([]));
  const others = candidates.data?.filter(candidate=>candidate.userId!==data.userId) ?? [];
  const command = useCheckedCommand(
    (input:{primaryProjectManagerUserId:string;reason:string;effectiveFrom:string},key)=>writeJson(
      projectRoot(project)+'/primary-project-manager','PUT',JSON.stringify({...input,expectedCurrentMembershipRowVersion:data.membershipVersion,operationId:key}),key),
    async (_,input)=>{
      const {primaryProjectManager:read} = await primaryManager(project);
      if (read?.userId!==input.primaryProjectManagerUserId || read.validFrom!==input.effectiveFrom)
        throw Error('Phân công đã lưu chưa xuất hiện trong hồ sơ.');
      return read.displayName;
    },
    onSaved,
  );
  return <details className="projectEdit" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Đổi quản lý dự án chính</summary>
    {today<=data.validFrom ? <p>Chỉ có thể đổi sau ngày bắt đầu phân công hiện tại.</p> : <>
      <p>Ngày hiệu lực {dateOnly(today)}.</p>
      {open && <ResourceState state={candidates} loading="Đang tải danh sách quản lý dự án…"/>}
      {open && candidates.data && others.length===0 && <p>Chưa có quản lý dự án khác đang hoạt động.</p>}
      <form className="projectEditForm" onSubmit={event=>{
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const reason = value(form,'reason');
        const primaryProjectManagerUserId = value(form,'user');
        if (reason && others.some(row=>row.userId===primaryProjectManagerUserId))
          void command.execute({primaryProjectManagerUserId,reason,effectiveFrom:assignmentDate()});
      }}>
        <label>Quản lý dự án mới<select name="user" required>
          <option value="">Chọn người phụ trách</option>
          {others.map(row=><option key={row.userId} value={row.userId}>{row.displayName}</option>)}
        </select></label>
        <label>Lý do<input name="reason" maxLength={1000} required/></label>
        <div className="projectWide"><button className="primary" disabled={!others.length || command.status.busy || command.status.stale || command.status.unresolved}>Lưu phân công</button></div>
        {command.status.error && <CommandFeedback status={command.status} retry={()=>void command.execute()} reload={reload}/>}
      </form>
    </>}
  </details>;
}

type WarrantyInput = {
  roadSectionId:string|null;handoverDocumentId:string|null;handoverDate:string;
  warrantyStartDate:string;warrantyEndDate:string;scope:'ROAD_SECTION'|'PROJECT';status:'ACTIVE'|'PLANNED';
};
function WarrantyEdit({data,documents,reload,onSaved}:{data:WorkPackage;documents:Handover[];reload:()=>void;onSaved:()=>void}) {
  const [handoverId,setHandoverId] = useState('');
  const [validation,setValidation] = useState('');
  const command = useCheckedCommand(
    (input:WarrantyInput,key)=>writeJson<{warrantyId:string}>(projectRoot(data.projectId)+'/warranties','POST',
      JSON.stringify({...input,retainedValue:null,terms:null,sourceDocumentId:null,operationId:key}),key),
    async (receipt,input)=>{
      const read = await projectOverview(data.projectId);
      if (!read.warranties.some(row=>row.id===receipt.warrantyId && row.startDate===input.warrantyStartDate && row.endDate===input.warrantyEndDate))
        throw Error('Kỳ bảo hành đã lưu chưa xuất hiện trong hồ sơ.');
    },
    onSaved,
  );
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const roadSectionId = value(form,'road') || null;
    const handoverDate = value(form,'handoverDate');
    const warrantyStartDate = value(form,'start');
    const warrantyEndDate = value(form,'end');
    if (warrantyEndDate < warrantyStartDate) {
      setValidation('Ngày kết thúc bảo hành phải từ ngày bắt đầu bảo hành trở đi.');
      return;
    }
    setValidation('');
    void command.execute({
      roadSectionId,handoverDocumentId:handoverId || null,handoverDate,warrantyStartDate,warrantyEndDate,
      scope:roadSectionId ? 'ROAD_SECTION' : 'PROJECT',status:value(form,'status')==='ACTIVE' ? 'ACTIVE' : 'PLANNED',
    });
  }
  const handover = documents.find(document=>document.id===handoverId);
  return <details className="projectEdit">
    <summary>Thêm kỳ bảo hành</summary>
    <form className="projectEditForm" onSubmit={submit}>
      <label>Phạm vi bảo hành<select name="road">
        <option value="">Toàn dự án</option>
        {data.roadSections.map(road=><option value={road.roadSectionId} key={road.roadSectionId}>{road.name || road.code}</option>)}
      </select></label>
      <label>Hồ sơ bàn giao<select value={handoverId} onChange={event=>setHandoverId(event.target.value)}>
        <option value="">Nhập ngày bàn giao</option>
        {documents.map(document=><option key={document.id} value={document.id}>{document.documentNo}</option>)}
      </select></label>
      <label>Ngày bàn giao<input key={handover?.id ?? 'manual'} name="handoverDate" type="date" defaultValue={handover?.handoverDate} readOnly={Boolean(handover)} required/></label>
      <label>Trạng thái<select name="status"><option value="PLANNED">Dự kiến</option><option value="ACTIVE">Đang bảo hành</option></select></label>
      <label>Bắt đầu bảo hành<input name="start" type="date" required/></label>
      <label>Kết thúc bảo hành<input name="end" type="date" required/></label>
      {validation && <p role="alert" className="projectWide">{validation}</p>}
      <div className="projectWide"><button className="primary" disabled={command.status.busy || command.status.stale || command.status.unresolved}>Lưu kỳ bảo hành</button></div>
      {command.status.error && <CommandFeedback status={command.status} retry={()=>void command.execute()} reload={reload}/>}
    </form>
  </details>;
}
