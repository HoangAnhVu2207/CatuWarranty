import {useState,type FormEvent} from 'react';
import {clockPath,readClock,type Clock} from './clock.api';
import {writeJson} from '../core/http';
import {directory} from '../Personnel/personnel.api';
import {usePreviewConfig} from '../core/preview';
import {useResource} from '../core/resource';
import {ResourceState} from '../shared/ResourceState/ResourceState';
import {projectRoot} from '../core/schedule';
import {useCheckedCommand} from '../core/useCheckedCommand';
import './ClockActions.scss';

const allowedKinds = ['ProjectManagerReview','SupervisorInitialApproval','SupervisorFinalConfirmation','SupervisorEscalation'];
export const canEditClock = (clock: Clock, manageLifecycle?: boolean) =>
  manageLifecycle === true && !!clock.version && !clock.completedAt && allowedKinds.includes(clock.kind);
const vietnamDate = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'});
type Extension = {newDueAt:string;reason:string};
type Appointment = {assigneeId:string;reason:string};
type ClockCommand = {path:'extensions';input:Extension} | {path:'appointments';input:Appointment};

export function ClockActions({clock,saved,reload}:{
  clock:Clock;saved:(clock:Clock,message:string)=>void;reload:()=>void;
}) {
  const {capabilities} = usePreviewConfig();
  const {id,projectId,kind,version} = clock;
  const [open,setOpen] = useState<ClockCommand['path']>();
  const [validation,setValidation] = useState('');
  const canEdit = canEditClock(clock, capabilities.manageLifecycle);
  const canAppoint = canEdit && kind!=='SupervisorEscalation';
  const role = kind==='ProjectManagerReview' ? 'PM' : 'SUPERVISOR';
  const today = vietnamDate.format(new Date());
  const lists = role==='PM' ? projectRoot(projectId)+'/members' : '/users?role=SUPERVISOR&status=ACTIVE';
  const loadPeople = canAppoint && open==='appointments';
  const people = useResource(loadPeople ? lists : '',signal=>loadPeople ? directory(lists,signal) : Promise.resolve([]));
  const options = people.data?.filter(row=>row.role===role && row.status==='ACTIVE' &&
    (!row.validFrom || row.validFrom<=today) && (!row.validTo || row.validTo>=today) && row.userId!==clock.appointedActorId) ?? [];

  const command = useCheckedCommand(
    (action:ClockCommand,key)=>writeJson<{id:string;projectId:string;version:string}>(
      clockPath(projectId)+'/'+id+'/'+action.path,'POST',JSON.stringify(action.input),key,version),
    async (receipt,action)=>{
      const updated = await readClock(projectId,id);
      if (receipt.projectId!==projectId || receipt.id!==id || updated.version!==receipt.version)
        throw Error('Kết quả thời hạn chưa khớp phiên bản được lưu.');
      if (action.path==='extensions'
        ? Date.parse(updated.currentDueAt)!==Date.parse(action.input.newDueAt)
        : updated.appointedActorId!==action.input.assigneeId)
        throw Error('Thay đổi thời hạn chưa xuất hiện trong hồ sơ.');
      return {updated,message:action.path==='extensions'?'Đã lưu gia hạn.':'Đã lưu chỉ định.'};
    },
    ({updated,message})=>{setOpen(undefined);saved(updated,message);},
  );
  if (!canEdit) return null;
  const disabled = command.status.busy || command.status.stale || command.status.unresolved;

  function choose(action:ClockCommand['path']) {
    if (disabled) return;
    setOpen(previous=>previous===action ? undefined : action);
    setValidation('');
    command.reset();
  }
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get('reason') ?? '').trim();
    if (!reason) {
      setValidation('Nhập lý do thay đổi.');
      return;
    }
    setValidation('');
    if (open==='extensions') {
      const newDueAt = String(fields.get('due') ?? '')+':00+07:00';
      if (!(Date.parse(newDueAt)>Math.max(Date.parse(clock.currentDueAt),Date.now()))) {
        setValidation('Chọn hạn mới muộn hơn thời điểm hiện tại và hạn đang áp dụng.');
        return;
      }
      void command.execute({path:open,input:{newDueAt,reason}});
    } else if (open==='appointments') {
      const assigneeId = String(fields.get('assignee') ?? '');
      if (options.some(row=>row.userId===assigneeId)) void command.execute({path:open,input:{assigneeId,reason}});
    }
  }

  return <div className="clockActions">
    {(['extensions','appointments'] as const).filter(path=>path==='extensions'||canAppoint).map(path=><details
      key={path} open={open===path}>
      <summary onClick={event=>{event.preventDefault();choose(path);}}>
        {path==='extensions'?'Gia hạn':'Chỉ định người phụ trách'}
      </summary>
      {open===path && <form onSubmit={submit}>
        {path==='extensions' ? <label>Hạn mới, giờ Việt Nam<input name="due" type="datetime-local" required/></label>
          : <>
            <ResourceState state={people} loading="Đang tải người phụ trách…"/>
            {people.data && !options.length && <p>Chưa có người khác đủ điều kiện tiếp nhận.</p>}
            <label>Người phụ trách<select name="assignee" required><option value="">Chọn người phụ trách</option>
              {options.map(row=><option value={row.userId} key={row.userId}>{row.displayName}</option>)}
            </select></label>
          </>}
        <label>Lý do<textarea name="reason" maxLength={2000} rows={2} required/></label>
        <div className="recordActions">
          <button className="primary" disabled={disabled || (path==='appointments' && !options.length)}>
            {path==='extensions'?'Lưu gia hạn':'Lưu chỉ định'}
          </button>
          {command.status.stale && <button type="button" className="secondary" onClick={reload}>Tải dữ liệu mới</button>}
          {command.status.unresolved && <button type="button" className="secondary" onClick={()=>void command.execute()}>Kiểm tra lại kết quả</button>}
        </div>
        {(validation||command.status.error) && <p role="alert">{validation||command.status.error}</p>}
      </form>}
    </details>)}
  </div>;
}
