import {useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {ArrowUpRight, Plane, Plus, Search, X} from 'lucide-react';
import {gsap} from 'gsap';
import {useGSAP} from '@gsap/react';
import {ApiError, errorText, pages, request, writeJson} from '../core/http';
import {useResource} from '../core/resource';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {LockHint} from '../shared/LockHint/LockHint';
import {duplicatedPrefixes, statusLabel} from '../core/labels';
import {usePreviewConfig} from '../core/preview';
import {useCheckedCommand} from '../core/useCheckedCommand';
import '../shared/RecordMeta/Records.scss';
import '../shared/DataTable/DataTable.scss';
import './DroneRegistry.scss';

type Drone = {id:string; serialNo:string; model:string | null; status:string; checklistVersion:string | null; version:string};
const statuses: Record<string,string> = {ACTIVE:'Đang sử dụng', MAINTENANCE:'Bảo trì', RETIRED:'Ngừng sử dụng'};
const creating = 'new';
const dronePath = (id:string) => '/drones/'+encodeURIComponent(id);
const statusText = (status:string) => statuses[status] ?? statusLabel(status);

async function readDrone(id:string,signal?:AbortSignal) {
  const result = await request<Drone>(dronePath(id),{signal});
  if (result.id !== id) throw Error('Thiết bị trả về không khớp mã đã chọn.');
  return result;
}

export default function DroneRegistry() {
  const {capabilities} = usePreviewConfig();
  const editable = capabilities.manageDrones === true;
  const [status,setStatus] = useState('');
  const [query,setQuery] = useState('');
  const [selected,setSelected] = useState('');
  const [revision,setRevision] = useState(0);
  const [checked,setChecked] = useState<Drone>();
  const [updates,setUpdates] = useState<Drone[]>([]);
  const [notice,setNotice] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const listPath = '/drones'+(status ? '?status='+status : '');
  const list = useResource(listPath,signal=>pages<Drone>(listPath,signal));
  const detail = useResource(selected+'/'+revision,signal=>selected && selected !== creating && selected !== checked?.id
    ? readDrone(selected,signal) : Promise.resolve(null));
  const current = checked?.id === selected ? checked : detail.data ?? undefined;
  const needle = query.trim().toLowerCase();
  const available = list.data && new Map([...list.data,...updates].map(row=>[row.id,row]));
  const allRows = useMemo(() => available ? [...available.values()] : [], [available]);
  const filtered = available && allRows.filter(row=>
    (!status || row.status === status) && (
      row.serialNo.toLowerCase().includes(needle)
      || (row.model?.toLowerCase().includes(needle) ?? false)
      || row.id.toLowerCase().includes(needle)
    ));
  const dupIds = useMemo(() => duplicatedPrefixes(allRows.map(d => d.id)), [allRows]);

  function open(id:string,button:HTMLButtonElement) {
    trigger.current = button;
    setSelected(id);
    setChecked(undefined);
    setNotice('');
  }
  function close() {
    setSelected('');
    setChecked(undefined);
  }
  function restoreFocus() {
    const button = trigger.current;
    (button?.isConnected ? button : search.current)?.focus({preventScroll:true});
  }
  function save(item:Drone) {
    setNotice('Đã lưu thiết bị '+item.serialNo);
    setChecked(item);
    setSelected(item.id);
    setUpdates(values=>[...values.filter(row=>row.id !== item.id),item]);
  }
  function refresh() {
    setChecked(undefined);
    setNotice('');
    setRevision(value=>value+1);
  }

  const drawerTitle = selected === creating
    ? 'Thiết bị mới'
    : current ? (editable ? 'Cập nhật thiết bị ' + current.serialNo : current.model || 'Chi tiết thiết bị')
    : 'Chi tiết thiết bị';

  return <section className="stack droneRegistry">
    <header className="supFeatureTitle droneHeader">
      <div>
        <h1>Thiết bị bay</h1>
        {filtered && <p>{filtered.length} thiết bị</p>}
      </div>
      {editable && <button type="button" className="primary recordLink"
        title="Đăng ký thiết bị bay mới"
        onClick={event => open(creating, event.currentTarget)}>
        <Plus size={17} aria-hidden="true"/>Thêm thiết bị
      </button>}
    </header>
    {!editable && <LockHint compact
      title="Đăng ký và cập nhật thiết bị bay đang khóa"
      reason="Phiên hiện tại đang ở chế độ chỉ đọc nên không thể thêm mới hoặc chỉnh sửa thiết bị bay."
      solution="Đăng nhập bằng tài khoản có quyền quản lý thiết bị bay để thực hiện thao tác này."
    />}
    <div className="panel droneTools">
      <label><span>Tìm thiết bị</span><span className="droneSearch"><Search size={17} aria-hidden="true"/>
        <input type="search" ref={search} value={query} onChange={event=>setQuery(event.target.value)} placeholder="Số sê-ri hoặc mẫu thiết bị"/>
      </span></label>
      <label>Trạng thái<select value={status} onChange={event=>setStatus(event.target.value)}>
        <option value="">Tất cả</option>
        {Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
    {notice && !selected && <p className="droneNotice" role="status">{notice}</p>}
    <ResourceState state={list} loading="Đang tải danh sách thiết bị…"/>
    {filtered?.length === 0 && <EmptyState title={status || needle ? 'Chưa có thiết bị trong bộ lọc.' : 'Chưa có thiết bị.'}>
      {(status || needle) && <button type="button" className="secondary" onClick={()=>{setStatus('');setQuery('');search.current?.focus();}}>Xóa bộ lọc</button>}
    </EmptyState>}

    {filtered && filtered.length > 0 && <div className="rgTableWrap">
      <div className="rgTableScroll">
        <table className="rgTable" aria-label="Danh sách thiết bị bay">
          <thead>
            <tr>
              <th>Mẫu thiết bị</th>
              <th style={{width: '220px'}}>Số sê-ri</th>
              <th style={{width: '150px'}}>Trạng thái</th>
              <th style={{width: '195px'}} className="rgAlign-right">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(row => <tr key={row.id}>
              <td>
                <h2 className="droneModelTitle">
                  <Plane size={15} aria-hidden="true"/>
                  <span>{row.model || 'Thiết bị bay'}</span>
                </h2>
              </td>
              <td><span><span className="supSrOnly">Số sê-ri </span><code className="droneSerial">{row.serialNo}</code></span></td>
              <td><StatusPill tone={row.status === 'ACTIVE' ? 'ok' : row.status === 'MAINTENANCE' ? 'wait' : 'neutral'}>{statusText(row.status)}</StatusPill></td>
              <td className="rgAlign-right">
                <button type="button" className="secondary droneRowBtn"
                  aria-label={(editable ? 'Cập nhật ' : 'Xem thiết bị ') + row.serialNo}
                  onClick={event=>open(row.id, event.currentTarget)}>
                  {editable ? 'Cập nhật thiết bị' : 'Xem thiết bị'} <ArrowUpRight size={14} aria-hidden="true"/>
                </button>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>

      <div className="rgMobileCards" aria-label="Danh sách thiết bị bay">
        {filtered.map(row => <article key={row.id} className="recordCard stack">
          <header>
            <h2>{row.model || 'Thiết bị bay'}</h2>
            <StatusPill tone={row.status === 'ACTIVE' ? 'ok' : row.status === 'MAINTENANCE' ? 'wait' : 'neutral'}>{statusText(row.status)}</StatusPill>
          </header>
          <DroneFacts drone={row} dupIds={dupIds}/>
          <button type="button" className="secondary droneEdit" aria-label={(editable ? 'Cập nhật ' : 'Xem thiết bị ')+row.serialNo}
            onClick={event=>open(row.id,event.currentTarget)}>{editable ? 'Cập nhật thiết bị' : 'Xem thiết bị'}</button>
        </article>)}
      </div>
    </div>}

    {selected && <DroneDrawer title={drawerTitle} onClose={close} restoreFocus={restoreFocus}>
      {notice && <p className="droneNotice" role="status">{notice}</p>}
      {selected !== creating && !current && <div className="stack">
        <ResourceState state={detail} loading="Đang tải thiết bị…"/>
        {detail.error && <button type="button" className="secondary recordLink" onClick={close}>Đóng chi tiết</button>}
      </div>}
      {editable && (selected === creating || current) && <DroneForm
        key={selected+'/'+revision+'/'+(current?.version ?? '')} drone={current} done={save} cancel={close} refresh={refresh}/>}
      {!editable && current && <div className="stack droneDetailView">
        <StatusPill tone={current.status === 'ACTIVE' ? 'ok' : current.status === 'MAINTENANCE' ? 'wait' : 'neutral'}>{statusText(current.status)}</StatusPill>
        <dl className="droneDetailList">
          <dt>Mẫu thiết bị</dt><dd>{current.model || 'Thiết bị bay'}</dd>
          <dt>Số sê-ri</dt><dd><code className="droneSerial">{current.serialNo}</code></dd>
          <dt>Mã thiết bị</dt><dd><ShortId value={current.id} label="mã thiết bị"/></dd>
          <dt>Danh mục kiểm tra</dt><dd>{current.checklistVersion || 'Chưa có danh mục kiểm tra'}</dd>
        </dl>
        <button type="button" className="secondary recordLink" onClick={close}>Đóng chi tiết</button>
      </div>}
    </DroneDrawer>}
  </section>;
}

function DroneDrawer({title, children, onClose, restoreFocus}: {
  title:string; children:ReactNode; onClose:()=>void; restoreFocus:()=>void;
}) {
  const scope = useRef<HTMLDialogElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = scope.current;
    dialog?.showModal();
    closeBtn.current?.focus({preventScroll: true});
    return () => { dialog?.close(); restoreFocus(); };
  }, []);
  useGSAP(() => {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.from(scope.current, {x: 18, opacity: 0.85, duration: 0.2, ease: 'power2.out'});
    }
  }, {scope});
  return <dialog className="droneDrawer" ref={scope} aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <article className="stack">
      <header>
        <h2 id={heading}>{title}</h2>
        <button type="button" className="supIconButton" ref={closeBtn} aria-label="Đóng ngăn thiết bị" onClick={onClose}>
          <X size={20}/>
        </button>
      </header>
      {children}
    </article>
  </dialog>;
}

function DroneFacts({drone, dupIds}: {drone:Drone; dupIds?:Set<string>}) {
  return <>
    <div className="recordFacts"><span>Sê-ri: {drone.serialNo}</span><ShortId value={drone.id} label="mã thiết bị" disambiguate={dupIds} compact/></div>
    <p className="recordFacts">{drone.checklistVersion ? 'Danh mục kiểm tra '+drone.checklistVersion : 'Chưa có danh mục kiểm tra'}</p>
  </>;
}

type DroneCommand = {id?:string; serialNo?:string; version?:string; body:string; status:string; model:string | null; checklistVersion:string | null};
function DroneForm({drone,done,cancel,refresh}: {drone?:Drone; done:(drone:Drone)=>void; cancel:()=>void; refresh:()=>void}) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(()=>{
    form.current?.querySelector<HTMLInputElement>('input')?.focus({preventScroll:true});
  },[]);
  const command = useCheckedCommand(
    (input:DroneCommand,key) => writeJson<Drone>(input.id ? dronePath(input.id) : '/drones',input.id ? 'PATCH' : 'POST',input.body,key,input.version),
    async (receipt,input) => {
      const updated = await readDrone(input.id ?? receipt.id);
      if (updated.id !== receipt.id || (input.serialNo && updated.serialNo !== input.serialNo) || updated.status !== input.status ||
        updated.model !== input.model || updated.checklistVersion !== input.checklistVersion) {
        throw Error('Thiết bị vừa lưu chưa đọc lại được.');
      }
      return updated;
    },done,error=>error instanceof ApiError && error.code === 'drone_serial_conflict' ? 'Số sê-ri này đã được đăng ký.' : errorText(error),
  );
  const {status} = command;
  const locked = status.busy || status.unresolved || status.stale;
  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const data = new FormData(event.currentTarget);
    const read = (key:string) => String(data.get(key) ?? '').trim();
    const reason = read('reason');
    const serialNo = drone ? undefined : read('serialNo');
    if (!reason || (!drone && !serialNo)) return;
    const next = {serialNo, model:read('model') || null, status:read('status'), checklistVersion:read('checklist') || null};
    void command.execute({...next,id:drone?.id,version:drone?.version,body:JSON.stringify({...next,reason})});
  }
  return <form ref={form} className="stack droneForm" onSubmit={save}>
    {drone && <div className="recordFacts"><span>Mã thiết bị</span><ShortId value={drone.id} label="mã thiết bị đang mở"/></div>}
    <fieldset disabled={locked}>
      {!drone && <label>Số sê-ri<input name="serialNo" required maxLength={120}/></label>}
      <label>Mẫu thiết bị<input name="model" defaultValue={drone?.model ?? ''} maxLength={120}/></label>
      <label>Tình trạng<select name="status" defaultValue={drone?.status ?? 'ACTIVE'}>
        {Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select></label>
      <label>Phiên bản danh mục kiểm tra<input name="checklist" defaultValue={drone?.checklistVersion ?? ''} maxLength={50}/></label>
      <label>Lý do thay đổi<input name="reason" required maxLength={1000}/></label>
    </fieldset>
    {status.error && <p role="alert">{status.error}</p>}
    <div className="recordActions">
      {status.unresolved ? <button className="secondary" type="button" onClick={()=>void command.execute()}>Kiểm tra lại kết quả</button>
        : status.stale ? <button className="secondary" type="button" onClick={refresh}>Tải bản mới</button>
        : <button className="primary" disabled={status.busy}>{status.busy ? 'Đang lưu…' : 'Lưu thiết bị'}</button>}
      <button className="secondary" type="button" disabled={status.busy || status.unresolved} onClick={cancel}>Đóng biểu mẫu</button>
    </div>
  </form>;
}
