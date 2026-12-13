import {useMemo, useState} from 'react';
import {
  AlertTriangle, ArrowRight, BellRing, CheckCircle2, Clock3, RefreshCw, ShieldAlert, ShieldCheck, UserCheck, Zap,
} from 'lucide-react';
import {errorText, request, writeJson} from '../core/http';
import {directory} from '../Personnel/personnel.api';
import {
  isFastTrack, isNormalRepair, readRepairEligibility, repairItemHref, repairItems, repairRoot, repairStatusLabel,
  type RepairItem,
} from '../Repairs/repairs.api';
import {projectRoot} from '../core/schedule';
import {useResource} from '../core/resource';
import {usePreviewConfig} from '../core/preview';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {LockHint} from '../shared/LockHint/LockHint';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {KpiCard, KpiStrip} from '../shared/KpiCard/KpiCard';
import {TabBar} from '../shared/TabBar/TabBar';
import {clockKindLabel, DutyList, useDutyList} from '../Inbox/Inbox';
import {formatDateTime, reasonLabel, statusLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import './UrgentSafety.scss';

type TempSafetyObligation = {
  id?: string;
  obligationId?: string;
  safetyObligationId?: string;
  measureId?: string;
  status?: string;
  kind?: string;
  dueAtUtc?: string;
  createdAtUtc?: string;
  summary?: string;
  reason?: string;
};

type ReceivingRequest = {
  id: string;
  projectId: string;
  kind?: string;
  sourceKind?: string;
  status?: string;
  responsibleActorId?: string;
  responsibleRole?: string;
  acknowledgmentId?: string | null;
  acknowledgedAt?: string | null;
  acknowledgedAtUtc?: string | null;
  completedAt?: string | null;
  currentDueAt?: string | null;
  dueAtUtc?: string | null;
  version: string;
};

type UrgentTab = 'fast-track' | 'safety' | 'receiving' | 'overdue';

function isUrgentTab(value?: string): value is UrgentTab {
  return value === 'fast-track' || value === 'safety' || value === 'receiving' || value === 'overdue';
}

async function pendingReceivingRequests(project: string, signal: AbortSignal) {
  const items = new Map<string, ReceivingRequest>();
  const seen = new Set<string>();
  let after: string | undefined;
  do {
    const query = new URLSearchParams({limit: '50'});
    if (after) query.set('after', after);
    const page = await request<{items: ReceivingRequest[]; continuation?: string} | ReceivingRequest[]>(
      `${projectRoot(project)}/receiving-requests?${query}`, {signal},
    );
    const rows = Array.isArray(page) ? page : page.items;
    for (const row of rows) {
      if (!row.acknowledgmentId && !row.acknowledgedAt && !row.acknowledgedAtUtc && !row.completedAt) items.set(row.id, row);
    }
    after = Array.isArray(page) ? undefined : page.continuation;
    if (after) {
      if (seen.has(after)) throw Error('Không thể tải đầy đủ danh sách yêu cầu tiếp nhận.');
      seen.add(after);
    }
  } while (after);
  return [...items.values()];
}

const eligibilityPolicy: Record<string, string> = {
  CONFIGURED: 'Đã thiết lập', NOT_CONFIGURED: 'Chưa thiết lập', REVOKED: 'Đã thu hồi', UNAVAILABLE: 'Chưa có dữ liệu',
};

function UrgentRepairCard({project, pack, item}: {project: string; pack: string; item: RepairItem}) {
  const [checks, setChecks] = useState(0);
  const [showAssignment, setShowAssignment] = useState(false);
  const path = `${repairRoot(project)}/${pack}/items/${item.id}`;
  const eligibility = useResource(`${path}/eligibility/${item.version}/${checks}`, async signal =>
    checks ? readRepairEligibility(path, item, signal) : null,
  );
  const checking = checks > 0 && eligibility.data === undefined && !eligibility.error;
  const result = eligibility.data;
  const eligibilityId = `urgent-eligibility-${item.id}`;
  const assignmentId = `urgent-assignment-${item.id}`;

  return <article className="urgentItemCard">
    <div className="urgentItemTop">
      <div className="urgentMeta">
        <strong><Zap size={15} aria-hidden="true"/>Sửa chữa cấp bách</strong>
        <ShortId value={item.id} label="mã hạng mục" compact/>
        <StatusPill tone={item.state === 'Confirmed' ? 'ok' : 'wait'}>{repairStatusLabel(item)}</StatusPill>
      </div>
      <div className="urgentActions">
        <button type="button" className="secondary" disabled={checking} aria-controls={eligibilityId}
          onClick={() => setChecks(value => value + 1)}>Kiểm tra điều kiện</button>
        <button type="button" className="secondary" aria-expanded={showAssignment} aria-controls={assignmentId}
          onClick={() => setShowAssignment(value => !value)}>
          <BellRing size={14} aria-hidden="true"/>Giám sát cảnh báo
        </button>
        <a className="secondary recordLink" href={repairItemHref(project, pack, item.id)}>
          Mở hồ sơ <ArrowRight size={14}/>
        </a>
      </div>
    </div>

    <div className="urgentSubBox" id={eligibilityId} role="status" hidden={checks === 0}>
      {checking && <p>Đang kiểm tra điều kiện…</p>}
      {eligibility.error && <p>{eligibility.error}</p>}
      {result === null && <p>Chưa có phân công đội sửa chữa hiện hành. Hãy kiểm tra lại sau khi Quản lý dự án cập nhật phân công.</p>}
      {result && <>
        <div className="urgentMeta">
          <StatusPill tone={result.eligible ? 'ok' : 'issue'}>
            {result.eligible ? 'Đủ điều kiện xử lý cấp bách' : 'Chưa đủ điều kiện xử lý cấp bách'}
          </StatusPill>
          <span>Chính sách: <b>{eligibilityPolicy[result.policyState] ?? 'Chưa xác định'}</b></span>
          {result.executionExpiresAt && <span>Hạn thi công: <b>{formatDateTime(result.executionExpiresAt)}</b></span>}
        </div>
        {result.missingReasons.length > 0 && <p>{[...new Set(result.missingReasons.map(reasonLabel))].join(' · ')}</p>}
      </>}
    </div>

    <div className="urgentSubBox" id={assignmentId} hidden={!showAssignment}>
      <strong>Phân công nhận cảnh báo</strong>
      <p>Quản lý dự án phụ trách phân công và xác nhận người đang nhận cảnh báo cho hạng mục này.</p>
    </div>
  </article>;
}

function acceptsSupervisorAppointment(request: ReceivingRequest) {
  return request.kind === 'SupervisorEscalation' && request.responsibleRole === 'Supervisor';
}

export default function UrgentSafety({project, userId, initialTab}: {project: string; userId: string; initialTab?: string}) {
  const {capabilities} = usePreviewConfig();
  const [tab, setTab] = useState<UrgentTab>(() => initialTab === 'duties' ? 'receiving'
    : isUrgentTab(initialTab) ? initialTab : 'fast-track');
  const [safetyOpened, setSafetyOpened] = useState(tab === 'safety');
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');

  const [busyId, setBusyId] = useState('');

  // Receiving request appointment inputs
  const [appointAssignee, setAppointAssignee] = useState<Record<string, string>>({});
  const [appointReason, setAppointReason] = useState<Record<string, string>>({});

  const repairsState = useResource(`urgent-repairs/${project}/${refresh}`, signal => repairItems(project, signal));
  const receivingState = useResource(`urgent-receiving/${project}/${refresh}`, signal => pendingReceivingRequests(project, signal));
  const overdue = useDutyList(project, refresh, true);
  const receivingList = receivingState.data ?? [];
  const canAppoint = tab === 'receiving' && capabilities.manageUrgentDuties === true && receivingList.some(acceptsSupervisorAppointment);
  const supervisorsState = useResource(`urgent-sups/${project}/${canAppoint}`, async signal => {
    return canAppoint ? directory('/users?role=SUPERVISOR&status=ACTIVE', signal) : [];
  });

  const fastTrackRows = useMemo(() => repairsState.data?.filter(r => isFastTrack(r.item)) ?? [], [repairsState.data]);
  const normalRows = useMemo(() => repairsState.data?.filter(r => isNormalRepair(r.item)) ?? [], [repairsState.data]);

  // Temporary safety obligations across active Normal items (bounded to first 12 items)
  const safetyState = useResource(
    safetyOpened && repairsState.data ? `urgent-safety/${project}/${refresh}` : '',
    async signal => {
      const out: {pack: string; item: RepairItem; obligations: TempSafetyObligation[]}[] = [];
      if (!safetyOpened || !repairsState.data) return out;
      for (const row of normalRows.slice(0, 12)) {
        try {
          const url = `${repairRoot(project)}/${row.pack}/items/${row.item.id}/temporary-safety-obligations`;
          const res = await request<{items?: TempSafetyObligation[]} | TempSafetyObligation[]>(url, {signal});
          const list = Array.isArray(res) ? res : res.items ?? [];
          if (list.length) out.push({pack: row.pack, item: row.item, obligations: list});
        } catch {
          // Bỏ qua hạng mục không có nghĩa vụ an toàn tạm thời
        }
      }
      return out;
    },
  );

  const supervisors = supervisorsState.data ?? [];

  async function ackReceiving(req: ReceivingRequest) {
    if (!capabilities.manageUrgentDuties || req.responsibleRole !== 'Supervisor' || req.responsibleActorId !== userId) return;
    setBusyId('ack-' + req.id);
    setNotice('');
    try {
      const url = `${projectRoot(project)}/receiving-requests/${req.id}/ack`;
      await writeJson(url, 'POST', JSON.stringify({claimedDeviceAt: new Date().toISOString()}), crypto.randomUUID(), req.version);
      setNotice(`Đã xác nhận tiếp nhận yêu cầu #${req.id.slice(0, 4)}.`);
      setRefresh(v => v + 1);
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusyId('');
    }
  }

  async function appointReceiving(req: ReceivingRequest) {
    if (!canAppoint || !acceptsSupervisorAppointment(req)) return;
    const assigneeId = (appointAssignee[req.id] ?? '').trim();
    const reason = (appointReason[req.id] ?? '').trim();
    if (!assigneeId || !reason) {
      setNotice('Vui lòng chọn người được chỉ định và nhập lý do chỉ định.');
      return;
    }
    setBusyId('app-' + req.id);
    setNotice('');
    try {
      const url = `${projectRoot(project)}/receiving-requests/${req.id}/appointment`;
      await writeJson(url, 'POST', JSON.stringify({assigneeId, reason}), crypto.randomUUID(), req.version);
      setNotice(`Đã chỉ định xử lý cho yêu cầu #${req.id.slice(0, 4)}.`);
      setRefresh(v => v + 1);
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBusyId('');
    }
  }

  return <section className="stack urgentPage">
    <PageHeader
      title="Xử lý cấp bách & An toàn"
      subtitle="Theo dõi sửa chữa cấp bách, an toàn tạm thời, yêu cầu chờ tiếp nhận và nghĩa vụ quá hạn."
      actions={<button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
        <RefreshCw size={15} aria-hidden="true"/>Làm mới
      </button>}
    />

    {notice && <p className="urgentNotice" role="status">{notice}</p>}

    <KpiStrip>
      <KpiCard label="Sửa chữa cấp bách" value={repairsState.data ? String(fastTrackRows.length) : '—'}
        hint={repairsState.error ? 'Chưa tải được danh sách' : repairsState.data ? 'Hạng mục ưu tiên cao' : 'Đang tải số liệu…'}
        tone={fastTrackRows.length > 0 ? 'wait' : 'default'} icon={<Zap size={18}/>}/>
      <KpiCard label="Nghĩa vụ an toàn tạm thời" value={safetyOpened && repairsState.data && safetyState.data ? String(safetyState.data.length) : '—'}
        hint={safetyOpened ? 'Hạng mục tiêu chuẩn cần giám sát' : 'Mở tab để xem số liệu'} icon={<AlertTriangle size={18}/>}/>
      <KpiCard label="Yêu cầu chờ tiếp nhận" value={receivingState.data ? String(receivingList.length) : '—'}
        hint={receivingState.error ? 'Chưa tải được danh sách' : receivingState.data ? 'Chờ xác nhận tiếp nhận' : 'Đang tải số liệu…'}
        tone={receivingList.length > 0 ? 'wait' : 'default'} icon={<UserCheck size={18}/>}/>
      <KpiCard label="Nghĩa vụ quá hạn" value={overdue.state.data ? String(overdue.clocks.length) : '—'}
        hint={overdue.state.error ? 'Chưa tải được danh sách' : overdue.state.data ? 'Cần theo dõi xử lý' : 'Đang tải số liệu…'}
        tone={overdue.clocks.length > 0 ? 'issue' : 'default'} icon={<Clock3 size={18}/>}/>
    </KpiStrip>

    <TabBar
      ariaLabel="Phân mục xử lý cấp bách và an toàn"
      active={tab}
      onChange={next => {
        if (next === 'safety') setSafetyOpened(true);
        setTab(next);
      }}
      items={[
        {id: 'fast-track', label: 'Sửa chữa cấp bách', badge: repairsState.data ? fastTrackRows.length : undefined, reserveBadge: true, icon: <Zap size={15} aria-hidden="true"/>},
        {id: 'safety', label: 'An toàn tạm thời', icon: <AlertTriangle size={15} aria-hidden="true"/>},
        {id: 'receiving', label: 'Chờ tiếp nhận', badge: receivingState.data ? receivingList.length : undefined, reserveBadge: true, icon: <UserCheck size={15} aria-hidden="true"/>},
        {id: 'overdue', label: 'Quá hạn', badge: overdue.state.data ? overdue.clocks.length : undefined, reserveBadge: true, hot: overdue.clocks.length > 0, icon: <Clock3 size={15} aria-hidden="true"/>},
      ]}
    />

    {tab === 'fast-track' && <section className="panel stack">
      <div className="urgentSectionHead">
        <h2>Hạng mục sửa chữa cấp bách</h2>
        <a className="secondary recordLink" href={workspaceHref(project, 'repairs')}>
          Mở toàn bộ Hồ sơ sửa chữa <ArrowRight size={14}/>
        </a>
      </div>
      <LockHint compact
        title="Phạm vi thẩm quyền của Giám sát viên"
        reason="Quản lý dự án phân công người nhận cảnh báo và xác nhận hoàn tất sửa chữa cấp bách."
        solution="Giám sát viên có thể kiểm tra điều kiện xử lý và xem hồ sơ để theo dõi tiến độ."
      />
      <ResourceState state={repairsState} loading="Đang tải hạng mục sửa chữa cấp bách…"/>
      {repairsState.data && !fastTrackRows.length && <EmptyState title="Hiện không có hạng mục sửa chữa cấp bách.">
        Hạng mục đủ điều kiện xử lý cấp bách sẽ xuất hiện tại đây để Giám sát viên theo dõi.
      </EmptyState>}
      {fastTrackRows.length > 0 && <div className="urgentCardList">
        {fastTrackRows.map(({item, pack}) => <UrgentRepairCard key={item.id} project={project} pack={pack} item={item}/>)}
      </div>}
    </section>}

    {tab === 'safety' && <section className="panel stack">
      <h2>Nghĩa vụ &amp; Biện pháp an toàn tạm thời</h2>
      <LockHint compact
        title="Quyền thiết lập biện pháp & xác nhận cảnh báo hiện trường"
        reason="Theo quy trình an toàn BE, PM lập biện pháp an toàn tạm thời và Đội sửa chữa (Repair Crew) xác nhận lắp đặt / cảnh báo tại hiện trường."
        solution="Theo dõi các nghĩa vụ tại đây và dùng tab Quá hạn để đôn đốc xử lý."
      />
      <ResourceState state={safetyState} loading="Đang rà soát nghĩa vụ an toàn tạm thời của các hạng mục…"/>
      {safetyState.data && !safetyState.data.length && <EmptyState title="Không có nghĩa vụ an toàn tạm thời nào đang mở.">
        Tất cả hạng mục sửa chữa tiêu chuẩn hiện hành chưa ghi nhận nghĩa vụ an toàn tạm thời tồn đọng.
      </EmptyState>}
      {Boolean(safetyState.data?.length) && <div className="urgentCardList">
        {safetyState.data!.map(({pack, item, obligations}) => <article key={item.id} className="urgentItemCard">
          <div className="urgentItemTop">
            <div className="urgentMeta">
              <strong><ShieldAlert size={15} aria-hidden="true"/>Hạng mục sửa chữa tiêu chuẩn</strong>
              <ShortId value={item.id} label="mã hạng mục" compact/>
              <StatusPill tone="wait">{`${obligations.length} nghĩa vụ an toàn`}</StatusPill>
            </div>
            <a className="secondary recordLink" href={repairItemHref(project, pack, item.id)}>
              Mở hồ sơ sửa chữa <ArrowRight size={14}/>
            </a>
          </div>
          <ul className="urgentSafetyList">
            {obligations.map((ob, idx) => {
              const obId = ob.id ?? ob.obligationId ?? ob.safetyObligationId ?? '';
              return <li key={obId || `${item.id}-ob-${idx}`}>
                {obId && <ShortId value={obId} label="mã nghĩa vụ" compact/>}
                <span>{ob.summary || ob.reason || statusLabel(ob.kind || 'SAFETY_OBLIGATION')}</span>
                {ob.status && <StatusPill tone={ob.status === 'RESOLVED' ? 'ok' : 'wait'}>{statusLabel(ob.status)}</StatusPill>}
                {ob.dueAtUtc && <span>Hạn: {formatDateTime(ob.dueAtUtc)}</span>}
              </li>;
            })}
          </ul>
        </article>)}
      </div>}
    </section>}

    {tab === 'receiving' && <section className="panel stack">
        <h2>Yêu cầu chờ tiếp nhận</h2>
        <ResourceState state={receivingState} loading="Đang tải danh sách yêu cầu tiếp nhận…"/>
        {receivingState.data && !receivingList.length && <EmptyState title="Không có yêu cầu tiếp nhận xử lý nào đang chờ.">
          Yêu cầu cần Giám sát viên xác nhận tiếp nhận hoặc chỉ định người xử lý sẽ xuất hiện tại đây.
        </EmptyState>}
        {receivingList.length > 0 && <div className="urgentCardList">
            {receivingList.map(req => <article key={req.id} className="urgentItemCard">
            <div className="urgentItemTop">
              <div className="urgentMeta">
                <strong>Yêu cầu tiếp nhận</strong>
                <ShortId value={req.id} label="mã yêu cầu" compact/>
                {req.kind && <StatusPill tone="neutral">{clockKindLabel(req.kind)}</StatusPill>}
                <StatusPill tone="wait">Chờ tiếp nhận</StatusPill>
                {(req.currentDueAt || req.dueAtUtc) && <span>Hạn: <b>{formatDateTime(req.currentDueAt || req.dueAtUtc)}</b></span>}
              </div>
              {req.responsibleRole === 'Supervisor' && req.responsibleActorId === userId && capabilities.manageUrgentDuties ? <button type="button"
                disabled={busyId === 'ack-' + req.id} onClick={() => void ackReceiving(req)}>
                <CheckCircle2 size={14} aria-hidden="true"/>Xác nhận tiếp nhận
              </button> : <p className="urgentReceivingHint">{req.kind === 'CrewSupplement'
                ? 'Yêu cầu này do Đội sửa chữa tiếp nhận.'
                : req.responsibleActorId === userId ? 'Phiên hiện tại chỉ cho phép xem yêu cầu.' : 'Người được phân công xác nhận tiếp nhận yêu cầu.'}</p>}
            </div>
            {canAppoint && acceptsSupervisorAppointment(req) && <>
              <ResourceState state={supervisorsState} loading="Đang tải danh sách Giám sát viên…"/>
              {supervisors.length > 0 && <div className="urgentInlineForm">
              <input aria-label="Lý do chỉ định" value={appointReason[req.id] ?? ''}
                onChange={e => setAppointReason(prev => ({...prev, [req.id]: e.target.value}))}
                placeholder="Lý do chỉ định phụ trách…"/>
              <select aria-label="Người được chỉ định" value={appointAssignee[req.id] ?? ''}
                onChange={e => setAppointAssignee(prev => ({...prev, [req.id]: e.target.value}))}>
                <option value="">Chọn Giám sát viên</option>
                {supervisors.map(u => <option key={u.userId} value={u.userId}>{u.displayName}</option>)}
              </select>
              <button type="button" className="secondary" disabled={busyId === 'app-' + req.id}
                onClick={() => void appointReceiving(req)}>
                <ShieldCheck size={14} aria-hidden="true"/>Chỉ định xử lý
              </button>
              </div>}
              {supervisorsState.data?.length === 0 && <p className="urgentReceivingHint">Chưa có Giám sát viên đang hoạt động để chỉ định.</p>}
            </>}
          </article>)}
        </div>}
    </section>}

    <div hidden={tab !== 'overdue'}><DutyList model={overdue}/></div>
  </section>;
}
