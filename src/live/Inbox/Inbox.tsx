import {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {ArrowUpRight, Bell, Check, CheckCheck, Video} from 'lucide-react';
import {errorText, request, writeJson} from '../core/http';
import {
  getNotificationReadBatchState,
  isNotificationReadBatchInFlight,
  loadNotifications,
  markAllNotificationsRead,
  notifyNotificationsChanged,
  subscribeNotificationReadBatchState,
  subscribeNotificationsChanged,
  type NotificationsPageResult,
} from './notifications.api';
import {useResource} from '../core/resource';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {DeadlinePill, ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {SearchInput} from '../shared/SearchInput/SearchInput';
import {duplicatedPrefixes, formatDateTime, roleLabel} from '../core/labels';
import {DataTable, type Column} from '../shared/DataTable/DataTable';
import {useCardEntrance} from '../core/motion';
import {usePreviewConfig} from '../core/preview';
import {workspaceHref} from '../core/navigation';
import {repairItems, repairItemHref} from '../Repairs/repairs.api';
import {clockPage, isOverdueClock, overdueClocks, type Clock} from './clock.api';
import {canEditClock, ClockActions} from './ClockActions';
import './Inbox.scss';
import '../shared/RecordMeta/Records.scss';

export type NotificationMetadata = {
  eventCode:string|null; senderKind:string|null; projectId:string|null; taskId:string|null;
  taskProjectId:string|null; taskCode:string|null; datasetId:string|null; assessmentId:string|null;
  safetyMeasureId?:string|null; measureId?:string|null;
  repairPackageId?:string|null; repairItemId?:string|null;
  weeklyDigestId?:string|null; digestId?:string|null;
};
type Notification = {
  id:string;
  notificationId?:string;
  title?:string;
  message:string;
  read?:boolean;
  readAt?:string|null;
  occurredAt:string;
  version:string;
  metadata?:NotificationMetadata|null;
};
const notifId = (n: Notification) => n.notificationId || n.id;
const notifIsRead = (n: Notification) => Boolean(n.read || n.readAt);
type Scope = {
  classification:string; title?:string; sourceKind:string; sourceId:string;
  projectId?:string; taskProjectId?:string; taskId?:string; datasetId?:string; eventCode?:string;
  safetyMeasureId?:string; repairPackageId?:string; repairItemId?:string; weeklyDigestId?:string;
};
type SafetyMeasureDetail = {
  id?:string; measureId?:string; status?:string; description?:string; summary?:string;
  measureType?:string; dueAt?:string; implementedAt?:string; verifiedAt?:string; updatedAt?:string;
};
type WeeklyDigestDetail = {
  id?:string; digestId?:string; weekLabel?:string; periodStart?:string; periodEnd?:string;
  generatedAt?:string; summary?:string;
  totalDefects?:number; openDefects?:number; completedRepairs?:number; pendingApprovals?:number;
  highlights?:string[];
};
const clockLabels: Record<string,string> = {
  FastTrackExecution:'Thực hiện xử lý khẩn', DeviceHandover:'Bàn giao thiết bị', FinishedDataSync:'Đồng bộ minh chứng',
  ProjectManagerReview:'Quản lý dự án xem xét', SupervisorInitialApproval:'Giám sát viên duyệt phương án',
  SupervisorFinalConfirmation:'Giám sát viên xác nhận hoàn tất', CrewSupplement:'Đội hiện trường bổ sung',
  SupervisorEscalation:'Giám sát viên tiếp nhận quá hạn', DangerAcknowledgment:'Tiếp nhận cảnh báo an toàn',
  FirstSafetyCheck:'Kiểm tra an toàn lần đầu',
};
export const clockKindLabel = (kind?: string) => clockLabels[kind ?? ''] || 'Nghĩa vụ dự án';
const guid = (value?:string|null): value is string => Boolean(value && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value));

export function Inbox({project,id}: {project:string;id?:string}) {
  if (id) return <NotificationDetails key={id} id={id}/>;
  return <NotificationList project={project}/>;
}

function NotificationList({project}: {project:string}) {
  const {capabilities} = usePreviewConfig();
  const [revision, setRevision] = useState(0);
  const [busyId, setBusyId] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [retained, setRetained] = useState<NotificationsPageResult<Notification>>();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const markAllBtnRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRestore = useRef(false);
  const batchState = useSyncExternalStore(subscribeNotificationReadBatchState, getNotificationReadBatchState);
  const busyAll = batchState.inFlight;
  const state = useResource('notifications/' + revision, signal => loadNotifications<Notification>(signal));
  useEffect(() => {
    if (state.data) setRetained(state.data);
  }, [state.data]);
  useEffect(() => subscribeNotificationsChanged(() => setRevision(v => v + 1)), []);
  const data = state.data ?? retained;
  const staleSnapshot = Boolean(retained && state.data === undefined);
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const allItems = data?.items ?? [];
  const asOf = data?.asOf;
  const asOfValid = data?.asOfValid ?? false;
  const unread = allItems.filter(row => !notifIsRead(row));
  const readItems = allItems.filter(row => notifIsRead(row));
  const q = search.trim().toLowerCase();
  const rows = data
    ? (filter === 'unread' ? unread : filter === 'read' ? readItems : allItems).filter(row =>
        !q || `${row.title ?? ''} ${row.message} ${notifId(row)}`.toLowerCase().includes(q),
      )
    : undefined;
  const scope = useRef<HTMLElement>(null);
  const entranceKey = rows ? `${filter}:${q}:${rows.map(notifId).join(',')}` : '';
  useCardEntrance(scope, entranceKey);

  useEffect(() => {
    if (unread.length === 0 && pendingFocusRestore.current) {
      pendingFocusRestore.current = false;
      headingRef.current?.focus({preventScroll: true});
    }
  }, [unread.length]);

  async function markOne(row: Notification) {
    const id = notifId(row);
    if (!id || busyId || busyAll || staleSnapshot || isNotificationReadBatchInFlight()) return;
    setBusyId(id);
    setNotice('');
    try {
      await writeJson('/notifications/' + encodeURIComponent(id) + '/read', 'POST', '{}', crypto.randomUUID(), row.version);
      notifyNotificationsChanged();
      setNotice('Đã đánh dấu thông báo là đã đọc.');
    } catch (error) {
      setNotice(errorText(error));
    } finally {
      setBusyId('');
    }
  }

  async function markAllRead() {
    if (!unread.length || !asOfValid || !asOf || busyAll || staleSnapshot || isNotificationReadBatchInFlight()) return;
    pendingFocusRestore.current = document.activeElement === markAllBtnRef.current;
    setNotice('');
    try {
      const result = await markAllNotificationsRead({
        through: asOf,
        limit: 100,
      });
      if (result.aborted) {
        pendingFocusRestore.current = false;
        return;
      }
      if (document.activeElement !== markAllBtnRef.current) {
        pendingFocusRestore.current = false;
      }
      setNotice(result.updated > 0
        ? `Đã đánh dấu ${result.updated} thông báo là đã đọc.`
        : 'Đã đánh dấu tất cả thông báo là đã đọc.');
    } catch (error) {
      pendingFocusRestore.current = false;
      setNotice(errorText(error));
    }
  }

  const busyLabel = batchState.updated > 0 ? `Đang xử lý… (${batchState.updated})` : 'Đang xử lý…';
  return <section className="stack supInbox" ref={scope}>
    <header className="supFeatureTitle">
      <div>
        <h1 ref={headingRef} tabIndex={-1}>Thông báo</h1>
        {data && <p>{unread.length} chưa đọc · {readItems.length} đã đọc · Tổng {allItems.length} thông báo</p>}
      </div>
      {capabilities.markNotificationRead && unread.length > 0 && <button ref={markAllBtnRef} type="button" className="secondary"
        data-testid="inbox-mark-all-read"
        aria-disabled={busyAll || staleSnapshot || !asOfValid}
        title={!asOfValid ? 'Thiếu mốc thời gian từ máy chủ, hãy tải lại danh sách' : undefined}
        onBlur={() => { if (busyAll || staleSnapshot) pendingFocusRestore.current = false; }}
        onClick={() => void markAllRead()}>
        <CheckCheck size={16} aria-hidden="true"/>{busyAll ? busyLabel : 'Đánh dấu tất cả đã đọc'}
      </button>}
    </header>
    {data && unread.length > 0 && !asOfValid && (
      <p className="inboxNotice" role="alert">
        Chưa nhận được mốc thời gian hợp lệ từ máy chủ để đánh dấu hàng loạt.{' '}
        <button type="button" className="secondary" onClick={() => setRevision(v => v + 1)}>Thử lại</button>
      </p>
    )}
    {notice && <p className="inboxNotice" role="status">{notice}</p>}
    {Boolean(allItems.length) && <div className="inboxToolbar">
      <div className="inboxFilters" role="group" aria-label="Lọc thông báo">
        <button type="button" className="secondary" aria-pressed={filter === 'all'} onClick={()=>setFilter('all')}>
          Tất cả ({allItems.length})
        </button>
        <button type="button" className="secondary" aria-pressed={filter === 'unread'} onClick={()=>setFilter('unread')}>
          Chưa đọc ({unread.length})
        </button>
        <button type="button" className="secondary" aria-pressed={filter === 'read'} onClick={()=>setFilter('read')}>
          Đã đọc ({readItems.length})
        </button>
      </div>
      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Tìm nội dung hoặc mã thông báo…"
        ariaLabel="Tìm thông báo"
      />
    </div>}
    {!data && <ResourceState state={state} loading="Đang tải thông báo…"/>}
    {data && state.error && (
      <p className="inboxNotice" role="alert">
        {state.error}{' '}
        <button type="button" className="secondary" onClick={() => setRevision(v => v + 1)}>Thử lại</button>
      </p>
    )}
    {rows?.length===0 && (filter === 'unread'
      ? <EmptyState title="Bạn đã đọc tất cả thông báo."><button type="button" className="secondary" onClick={()=>setFilter('all')}>Xem tất cả</button></EmptyState>
      : filter === 'read'
        ? <EmptyState title="Chưa có thông báo đã đọc."><button type="button" className="secondary" onClick={()=>setFilter('all')}>Xem tất cả</button></EmptyState>
        : q
          ? <EmptyState title="Không tìm thấy thông báo khớp từ khóa."><button type="button" className="secondary" onClick={()=>setSearch('')}>Xóa tìm kiếm</button></EmptyState>
          : <EmptyState title="Bạn chưa có thông báo."/>)}
    <div className="inboxList">
      {rows?.map(row => {
        const id = notifId(row);
        const read = notifIsRead(row);
        return <article key={id} data-read={read ? 'true' : 'false'} className={'recordCard inboxCard'+(read?'':' inboxUnread')} data-card-enter>
          <span className="inboxIconWrap"><Bell size={17} aria-hidden="true"/></span>
          <div className="inboxBody">
            <header>
              <h2>{row.title && row.title !== row.message ? `${row.title} — ${row.message}` : row.message}</h2>
              <StatusPill key={read ? 'read' : 'unread'} tone={read?'neutral':'wait'}>{read?'Đã đọc':'Chưa đọc'}</StatusPill>
            </header>
            <div className="inboxFoot">
              <span className="recordFacts">{formatDateTime(row.occurredAt)}</span>
              <div className="inboxRowActions">
                {!read && capabilities.markNotificationRead && (
                  <button type="button" className="secondary" disabled={busyId === id || busyAll || staleSnapshot} onClick={() => void markOne(row)}>
                    <Check size={14} aria-hidden="true"/>Đánh dấu đã đọc
                  </button>
                )}
                <a className="recordLink" href={workspaceHref(project, 'notifications/' + id)}>Mở thông báo <ArrowUpRight size={15} aria-hidden="true"/></a>
              </div>
            </div>
          </div>
        </article>;
      })}
    </div>
  </section>;
}

function NotificationDetails({id}: {id:string}) {
  const {capabilities} = usePreviewConfig();
  const path = '/notifications/'+id;
  const [revision,setRevision] = useState(0);
  const [status,setStatus] = useState('');
  const [saving,setSaving] = useState(false);
  const markIntent = useRef<{version:string;key:string}|null>(null);
  const detail = useResource(path+revision,signal=>request<Notification>(path,{signal}));
  const scope = useResource(path+'/scope',signal=>request<Scope>(path+'/scope',{signal}));
  const source = scope.data;
  const data = detail.data;
  const sourceProject = source?.taskProjectId || source?.projectId || data?.metadata?.taskProjectId || data?.metadata?.projectId;
  const isRepair = source?.sourceKind==='RepairWork' && guid(source.sourceId) && guid(sourceProject);
  const repair = useResource(isRepair ? sourceProject+'/'+source.sourceId : '',async signal=>{
    if (!isRepair) return undefined;
    return (await repairItems(sourceProject,signal)).find(({item})=>item.id===source.sourceId);
  });

  const measureId = source?.safetyMeasureId || data?.metadata?.safetyMeasureId || data?.metadata?.measureId
    || (source?.sourceKind === 'SafetyMeasure' ? source.sourceId : undefined);
  const measurePack = source?.repairPackageId || data?.metadata?.repairPackageId || repair.data?.pack;
  const measureItem = source?.repairItemId || data?.metadata?.repairItemId || repair.data?.item.id;
  const safetyMeasurePath = guid(sourceProject) && guid(measurePack) && guid(measureItem) && guid(measureId)
    ? `/projects/${sourceProject}/repair-packages/${measurePack}/items/${measureItem}/safety-measures/${measureId}`
    : '';
  const safetyMeasure = useResource(safetyMeasurePath, signal =>
    safetyMeasurePath ? request<SafetyMeasureDetail>(safetyMeasurePath, {signal}) : Promise.resolve(null));

  const digestId = source?.weeklyDigestId || data?.metadata?.weeklyDigestId || data?.metadata?.digestId
    || (source?.sourceKind === 'WeeklyDigest' ? source.sourceId : undefined);
  const weeklyDigestPath = guid(sourceProject) && guid(digestId)
    ? `/projects/${sourceProject}/weekly-digests/${digestId}`
    : '';
  const weeklyDigest = useResource(weeklyDigestPath, signal =>
    weeklyDigestPath ? request<WeeklyDigestDetail>(weeklyDigestPath, {signal}) : Promise.resolve(null));
  const destination = (()=>{
    if (!source || !guid(sourceProject)) return;
    if (guid(source.datasetId)) return {href:workspaceHref(sourceProject,'dataset/'+source.datasetId),label:'Xem video & phân tích AI',icon:Video};
    const task = source.taskId ?? source.sourceId;
    if (guid(task) && source.sourceKind==='SurveyTask') return {href:workspaceHref(sourceProject,'surveys/'+task),label:'Mở nhiệm vụ khảo sát'};
    if (guid(task) && ['FieldTask','FieldInspectionTask'].includes(source.sourceKind)) return {href:workspaceHref(sourceProject,'field/'+task),label:'Mở nhiệm vụ hiện trường'};
    if (repair.data) return {href:repairItemHref(sourceProject,repair.data.pack,repair.data.item.id),label:'Mở hạng mục sửa chữa'};
    if (guid(source.sourceId) && ['Case','IncidentCase'].includes(source.sourceKind)) return {href:workspaceHref(sourceProject,'cases/'+source.sourceId),label:'Mở hồ sơ phản ánh'};
    if (['RoadGeometry','RoadGeometryDraft'].includes(source.sourceKind)) return {href:workspaceHref(sourceProject,'geometry'),label:'Mở hồ sơ tuyến'};
    if (['Clock','Obligation'].includes(source.sourceKind)) return {href:workspaceHref(sourceProject,'urgent'),label:'Mở xử lý cấp bách'};
  })();

  async function markRead() {
    if (!data || saving) return;
    setSaving(true);
    setStatus('');
    if (markIntent.current?.version!==data.version) markIntent.current={version:data.version,key:crypto.randomUUID()};
    try {
      const {requestToken} = await request<{requestToken:string}>('/auth/web/csrf');
      await request(path+'/read',{method:'POST',headers:{
        'X-CSRF-TOKEN':requestToken, 'Idempotency-Key':markIntent.current.key,
        'If-Match':'"'+data.version.replaceAll('"','')+'"',
      }});
      setRevision(value=>value+1);
      window.dispatchEvent(new CustomEvent('rg-notifications-changed'));
    } catch (error) {
      setStatus(errorText(error));
    } finally {
      setSaving(false);
    }
  }

  const readState = data ? notifIsRead(data) : false;
  return <section className="stack supInbox">
    <header className="supFeatureTitle"><h1>{source?.title||data?.title||'Chi tiết thông báo'}</h1></header>
    <ResourceState state={detail} loading="Đang tải nội dung thông báo…"/>
    {data && <article className="panel stack inboxDetail" data-read={readState ? 'true' : 'false'}>
      <div className="recordFacts">
        <StatusPill key={readState ? 'read' : 'unread'} tone={readState?'neutral':'wait'}>{readState?'Đã đọc':'Chưa đọc'}</StatusPill>
        <span>{formatDateTime(data.occurredAt)}</span><ShortId value={notifId(data)} label="mã thông báo"/>
      </div>
      <p>{data.message}</p>
      {data.metadata?.taskCode && data.metadata.taskCode.length<=48 && <p className="recordFacts">Mã nhiệm vụ {data.metadata.taskCode}</p>}
      <div className="recordActions">
        {destination && <a className="recordLink" href={destination.href}>{destination.icon && <destination.icon size={16} aria-hidden="true"/>}
          {destination.label} <ArrowUpRight size={16} aria-hidden="true"/></a>}
        {!readState && capabilities.markNotificationRead && <button className="secondary" disabled={saving} onClick={()=>void markRead()}>{saving?'Đang lưu…':'Đánh dấu đã đọc'}</button>}
      </div>
      {status && <p role="alert">{status}</p>}
    </article>}
    {safetyMeasurePath && <section className="panel stack inboxLinkedPanel" aria-label="Chi tiết biện pháp an toàn tạm thời">
      <h2>Biện pháp an toàn tạm thời</h2>
      <ResourceState state={safetyMeasure} loading="Đang tải chi tiết biện pháp an toàn…"/>
      {safetyMeasure.data && <>
        <div className="recordFacts">
          {safetyMeasure.data.status && <StatusPill tone={safetyMeasure.data.status === 'VERIFIED' ? 'ok' : 'wait'}>{safetyMeasure.data.status}</StatusPill>}
          {safetyMeasure.data.measureType && <span>Loại: {safetyMeasure.data.measureType}</span>}
          {safetyMeasure.data.dueAt && <span>Hạn: {formatDateTime(safetyMeasure.data.dueAt)}</span>}
          {safetyMeasure.data.verifiedAt && <span>Xác minh: {formatDateTime(safetyMeasure.data.verifiedAt)}</span>}
        </div>
        {(safetyMeasure.data.description || safetyMeasure.data.summary) && <p>{safetyMeasure.data.description || safetyMeasure.data.summary}</p>}
      </>}
    </section>}
    {weeklyDigestPath && <section className="panel stack inboxLinkedPanel" aria-label="Bản tóm tắt tuần">
      <h2>Bản tóm tắt tuần {weeklyDigest.data?.weekLabel ? `· ${weeklyDigest.data.weekLabel}` : ''}</h2>
      <ResourceState state={weeklyDigest} loading="Đang tải bản tóm tắt tuần…"/>
      {weeklyDigest.data && <>
        <div className="recordFacts">
          {weeklyDigest.data.periodStart && weeklyDigest.data.periodEnd && (
            <span>Kỳ: {formatDateTime(weeklyDigest.data.periodStart)} – {formatDateTime(weeklyDigest.data.periodEnd)}</span>
          )}
          {weeklyDigest.data.generatedAt && <span>Tổng hợp lúc {formatDateTime(weeklyDigest.data.generatedAt)}</span>}
        </div>
        {weeklyDigest.data.summary && <p>{weeklyDigest.data.summary}</p>}
        <div className="inboxDigestStats">
          {typeof weeklyDigest.data.totalDefects === 'number' && <div><span>Tổng khiếm khuyết</span><strong>{weeklyDigest.data.totalDefects}</strong></div>}
          {typeof weeklyDigest.data.openDefects === 'number' && <div><span>Đang mở</span><strong>{weeklyDigest.data.openDefects}</strong></div>}
          {typeof weeklyDigest.data.completedRepairs === 'number' && <div><span>Đã hoàn tất sửa chữa</span><strong>{weeklyDigest.data.completedRepairs}</strong></div>}
          {typeof weeklyDigest.data.pendingApprovals === 'number' && <div><span>Chờ duyệt</span><strong>{weeklyDigest.data.pendingApprovals}</strong></div>}
        </div>
        {weeklyDigest.data.highlights && weeklyDigest.data.highlights.length > 0 && (
          <ul className="inboxDigestList">
            {weeklyDigest.data.highlights.map((item, idx) => <li key={idx}>{item}</li>)}
          </ul>
        )}
      </>}
    </section>}
    {isRepair && <ResourceState state={repair} loading="Đang mở hạng mục sửa chữa…"/>}
    {!detail.error && <ResourceState state={scope} loading="Đang tìm hồ sơ liên quan…"/>}
  </section>;
}

const clockStateKey = (clock: Clock) => clock.completedAt ? 'done' : clock.overdue ? 'overdue' : 'active';
const clockStateOrder = (clock: Clock) => clock.completedAt ? 2 : clock.overdue ? 0 : 1;

export function useDutyList(project: string, refresh = 0, overdueOnly = false) {
  const [cursor,setCursor] = useState<object>();
  const [verified,setVerified] = useState<{refresh: number; rows: Record<string, Clock>}>();
  const [notice,setNotice] = useState('');
  const state = useResource(`${project}/${refresh}/${JSON.stringify(cursor)}`, signal => overdueOnly
    ? overdueClocks(project, signal) : clockPage(project, signal, cursor));
  const clocks = useMemo(() => {
    const changed = verified?.refresh === refresh ? verified.rows : undefined;
    const raw = state.data?.items.map(clock => changed?.[clock.id] ?? clock) ?? [];
    return (overdueOnly ? raw.filter(isOverdueClock) : raw).sort((a, b) => {
      const ord = clockStateOrder(a) - clockStateOrder(b);
      if (ord !== 0) return ord;
      return (Date.parse(a.currentDueAt) || 0) - (Date.parse(b.currentDueAt) || 0);
    });
  }, [state.data, verified, refresh, overdueOnly]);

  function goToPage(next?:object) {
    setVerified(undefined);
    setNotice('');
    setCursor(next);
  }

  function saveClock(updated: Clock, message: string) {
    setVerified(previous => ({refresh, rows: {...(previous?.refresh === refresh ? previous.rows : {}), [updated.id]: updated}}));
    setNotice(message);
  }

  return {state, clocks, cursor, notice, overdueOnly, goToPage, saveClock};
}

export function Duties({project}: {project: string}) {
  const model = useDutyList(project);
  return <DutyList model={model}/>;
}

export function DutyList({model}: {model: ReturnType<typeof useDutyList>}) {
  const {capabilities} = usePreviewConfig();
  const {state, clocks, cursor, notice, overdueOnly, goToPage, saveClock} = model;
  const dupIds = useMemo(() => duplicatedPrefixes(clocks.map(c => c.id)), [clocks]);
  const counts = useMemo(() => ({
    overdue: clocks.filter(isOverdueClock).length,
    active: clocks.filter(c => !c.completedAt && !c.overdue).length,
    done: clocks.filter(c => !!c.completedAt).length,
  }), [clocks]);

  const columns: Column<Clock>[] = [
    {
      key: 'kind',
      header: 'Nghĩa vụ',
      mobilePrimary: true,
      sortValue: c => clockKindLabel(c.kind),
      render: clock => {
        const hasHistory = clock.extensions.length > 0 || (clock.appointments?.length ?? 0) > 0
          || Boolean(clock.acknowledgedAt) || (clock.originalDueAt && clock.originalDueAt !== clock.currentDueAt);
        return <div className="dutyKindCell">
          <strong>{clockKindLabel(clock.kind)}</strong>
          {clock.appointedRole && <span className="dutyRoleMeta">Vai trò: {roleLabel(clock.appointedRole)}</span>}
          {hasHistory && <details className="dutyDetails">
            <summary>Thông tin thời hạn</summary>
            <p>Hạn ban đầu: {formatDateTime(clock.originalDueAt)}</p>
            {clock.acknowledgedAt && <p>Tiếp nhận: {formatDateTime(clock.acknowledgedAt)}</p>}
            {clock.extensions.map(extension => <p key={extension.id}>
              {formatDateTime(extension.at)} · Gia hạn đến {formatDateTime(extension.newDueAt)} · {extension.reason}
            </p>)}
            {clock.appointments?.map(appointment => <p key={appointment.id}>
              {formatDateTime(appointment.effectiveAt)} · {appointment.reason}
            </p>)}
          </details>}
        </div>;
      },
    },
    {
      key: 'due',
      header: 'Hạn xử lý',
      width: '260px',
      sortValue: c => Date.parse(c.currentDueAt) || 0,
      render: clock => <div className="recordFacts"><DeadlinePill at={clock.currentDueAt} status={clock.completedAt ? 'COMPLETED' : undefined}/></div>,
    },
    {
      key: 'status',
      header: 'Trạng thái',
      width: '150px',
      sortValue: c => clockStateOrder(c),
      render: clock => <StatusPill tone={clock.completedAt?'ok':clock.overdue?'issue':'neutral'}>
        {clock.completedAt?'Đã hoàn tất':clock.overdue?'Quá hạn':'Đang theo dõi'}
      </StatusPill>,
    },
    {
      key: 'id',
      header: 'Mã nghĩa vụ',
      width: '145px',
      mobileMeta: true,
      render: clock => <ShortId value={clock.id} label="mã nghĩa vụ" disambiguate={dupIds} compact/>,
    },
    {
      key: 'actions',
      header: 'Thao tác',
      width: '210px',
      render: clock => <ClockActions key={clock.version} clock={clock} saved={saveClock} reload={()=>{goToPage();state.retry();}}/>,
    },
  ];
  if (overdueOnly && !clocks.some(clock => canEditClock(clock, capabilities.manageLifecycle))) columns.pop();

  return <section className="stack supInbox">
    <header className="supFeatureTitle">
      <div>
        {overdueOnly ? <h2>Nghĩa vụ quá hạn</h2> : <h1>Nghĩa vụ và thời hạn</h1>}
        {!overdueOnly && state.data && <p>
          {clocks.length} nghĩa vụ
          {counts.overdue > 0 && <> · <strong className="dutyOverdueText">{counts.overdue} quá hạn</strong></>}
          {counts.active > 0 && <> · {counts.active} đang theo dõi</>}
          {counts.done > 0 && <> · {counts.done} đã hoàn tất</>}
        </p>}
      </div>
    </header>
    {notice && <p className="inboxNotice" role="status">{notice}</p>}
    <ResourceState state={state} loading="Đang tải nghĩa vụ…"/>
    {state.data && !clocks.length && <EmptyState title={overdueOnly ? 'Không có nghĩa vụ quá hạn.' : 'Chưa có thời hạn trong phạm vi của bạn.'}/>}
    {state.statusCode===409 && cursor && <button type="button" className="secondary" onClick={()=>goToPage()}>Tải lại từ trang đầu</button>}
    {clocks.length > 0 && <DataTable
      rows={clocks}
      rowKey={c => c.id}
      columns={columns}
      searchPlaceholder="Tìm theo tên nghĩa vụ, vai trò, mã…"
      searchText={c => `${clockKindLabel(c.kind)} ${c.appointedRole ? roleLabel(c.appointedRole) : ''} ${c.id}`}
      filterLabel="Trạng thái"
      filterOptions={overdueOnly ? undefined : [
        {value: 'overdue', label: 'Quá hạn', count: counts.overdue},
        {value: 'active', label: 'Đang theo dõi', count: counts.active},
        {value: 'done', label: 'Đã hoàn tất', count: counts.done},
      ]}
      filterMatch={(c, val) => clockStateKey(c) === val}
      ariaLabel="Danh sách nghĩa vụ và thời hạn"
    />}
    {(cursor || state.data?.continuation) && <div className="recordActions">
      {cursor && <button className="secondary" onClick={()=>goToPage()}>Về trang đầu</button>}
      {state.data?.continuation && <button className="secondary" onClick={()=>goToPage(state.data?.continuation)}>Trang sau</button>}
    </div>}
  </section>;
}
