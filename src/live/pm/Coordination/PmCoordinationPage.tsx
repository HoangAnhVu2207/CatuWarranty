import {useMemo, useState, type FormEvent} from 'react';
import {
  Clock,
  GitBranch,
  MapPin,
  RefreshCw,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  defectName,
  formatDate,
  formatDateTime,
  formatDistance,
  reasonLabel,
  roleLabel,
  statusLabel,
} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {useCheckedCommand} from '../../core/useCheckedCommand';
import {DataTable} from '../../shared/DataTable/DataTable';
import {KpiCard, KpiStrip} from '../../shared/KpiCard/KpiCard';
import {LockHint} from '../../shared/LockHint/LockHint';
import {PageHeader} from '../../shared/PageHeader/PageHeader';
import {ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {TabBar, type TabItem} from '../../shared/TabBar/TabBar';
import {useProjectDefects} from '../shared/useProjectOptions';
import {
  addProjectMember,
  appointProjectClock,
  appointReceivingRequest,
  declareConstructionCompletion,
  extendProjectClock,
  readEligibleMembers,
  readMemberContacts,
  readProjectClocks,
  readProjectLifecycle,
  readProjectMembers,
  readReceivingRequests,
  readRoadCoverage,
  recordLifecycleRecurrence,
} from './Coordination.api';
import type {
  EligibleMemberRole,
  PmClock,
  PmReceivingRequest,
} from './Coordination.types';
import './PmCoordinationPage.scss';

type CoordTab = 'members' | 'clocks' | 'lifecycle';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABS: TabItem<CoordTab>[] = [
  {id: 'members', label: 'Thành viên & Liên hệ', icon: <Users size={15} aria-hidden="true"/>},
  {id: 'clocks', label: 'Đồng hồ SLA & Tiếp nhận', icon: <Clock size={15} aria-hidden="true"/>},
  {id: 'lifecycle', label: 'Vòng đời & Phạm vi tuyến', icon: <GitBranch size={15} aria-hidden="true"/>},
];

const CLOCK_KIND_LABELS: Record<string, string> = {
  ProjectManagerReview: 'Rà soát Quản lý dự án',
  SupervisorInitialApproval: 'Phê duyệt ban đầu Giám sát viên',
  SupervisorFinalConfirmation: 'Xác nhận cuối Giám sát viên',
  SupervisorEscalation: 'Leo thang Giám sát viên',
  CrewSupplement: 'Bổ sung từ Đội sửa chữa',
  FinishedDataSync: 'Đồng bộ dữ liệu hoàn tất',
  UrgentReceiving: 'Tiếp nhận khẩn cấp',
  FieldStart: 'Bắt đầu hiện trường',
  RepairExecution: 'Thi công sửa chữa',
};

const RECEIVING_KIND_LABELS: Record<string, string> = {
  URGENT_DEFECT: 'Khiếm khuyết khẩn cấp',
  REPAIR_HANDOVER: 'Bàn giao sửa chữa',
  FIELD_ESCALATION: 'Leo thang hiện trường',
  SAFETY_DUTY: 'Nghĩa vụ an toàn tạm thời',
  BUSINESS_DUTY: 'Nghĩa vụ tiếp nhận nghiệp vụ',
};

function clockKindLabel(kind?: string): string {
  if (!kind) return 'Thời hạn nghiệp vụ';
  return CLOCK_KIND_LABELS[kind] ?? statusLabel(kind);
}

function receivingKindLabel(kind?: string): string {
  if (!kind) return 'Yêu cầu tiếp nhận';
  return RECEIVING_KIND_LABELS[kind.toUpperCase()] ?? statusLabel(kind);
}

function parseUuidList(raw: string): {valid: string[]; invalid: string[]} {
  const parts = raw
    .split(/[\s,;]+/)
    .map(item => item.trim())
    .filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const part of parts) {
    if (UUID_RE.test(part)) valid.push(part.toLowerCase());
    else invalid.push(part);
  }
  return {valid: [...new Set(valid)], invalid};
}

function MembersTab({projectId}: {projectId: string}) {
  const {capabilities} = usePreviewConfig();
  const [refresh, setRefresh] = useState(0);
  const [eligibleRole, setEligibleRole] = useState<EligibleMemberRole>('OPERATOR');
  const [selectedUserId, setSelectedUserId] = useState('');
  const [manualUserId, setManualUserId] = useState('');
  const [validation, setValidation] = useState('');
  const [notice, setNotice] = useState('');

  const membersState = useResource(
    `pm-coord-members/${projectId}/${refresh}`,
    signal => readProjectMembers(projectId, signal),
  );
  const contactsState = useResource(
    `pm-coord-contacts/${projectId}/${refresh}`,
    signal => readMemberContacts(projectId, signal),
  );
  const eligibleState = useResource(
    capabilities.manageAiAndMembers ? `pm-coord-eligible/${projectId}/${eligibleRole}/${refresh}` : '',
    signal => capabilities.manageAiAndMembers
      ? readEligibleMembers(projectId, eligibleRole, signal)
      : Promise.resolve([]),
  );

  const members = membersState.data ?? [];
  const contacts = contactsState.data ?? [];
  const eligible = eligibleState.data ?? [];

  const contactByUser = useMemo(() => {
    const map = new Map<string, (typeof contacts)[number]>();
    for (const c of contacts) {
      map.set(c.userId, c);
    }
    return map;
  }, [contacts]);

  const activeMembers = useMemo(
    () => members.filter(m => m.status.toUpperCase() === 'ACTIVE').length,
    [members],
  );

  const addMemberCmd = useCheckedCommand(
    (userId: string, key) => addProjectMember(projectId, {userId}, key),
    async receipt => {
      const latest = await readProjectMembers(projectId, AbortSignal.timeout(15_000));
      const found = latest.find(item => item.userId === receipt.userId);
      if (!found) {
        throw Error('Đã gửi phân công thành viên nhưng chưa đọc lại được trong danh sách dự án.');
      }
      return found;
    },
    saved => {
      setSelectedUserId('');
      setManualUserId('');
      setValidation('');
      setNotice(`Đã thêm thành viên ${saved.displayName} vào dự án.`);
      setRefresh(v => v + 1);
    },
  );

  function submitAddMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!capabilities.manageAiAndMembers) return;
    const candidateId = (selectedUserId || manualUserId).trim().toLowerCase();
    if (!UUID_RE.test(candidateId)) {
      setValidation('Vui lòng chọn ứng viên hợp lệ hoặc nhập đúng định dạng mã nhân sự.');
      return;
    }
    setValidation('');
    setNotice('');
    void addMemberCmd.execute(candidateId);
  }

  return (
    <div className="stack">
      <KpiStrip>
        <KpiCard
          label="Thành viên dự án"
          value={membersState.data ? members.length.toLocaleString('vi-VN') : '—'}
          hint={membersState.data ? `${activeMembers.toLocaleString('vi-VN')} đang hoạt động` : undefined}
          icon={<Users size={18}/>}
        />
        <KpiCard
          label="Hồ sơ liên hệ"
          value={contactsState.data ? contacts.length.toLocaleString('vi-VN') : '—'}
          hint="Kênh liên lạc trong dự án"
          icon={<UserPlus size={18}/>}
        />
      </KpiStrip>

      {notice && <p className="pmCoordNotice" role="status">{notice}</p>}

      <section className="pmCoordCard" aria-label="Thêm thành viên dự án">
        <header className="pmCoordHead">
          <h2><UserPlus size={17} aria-hidden="true"/>Thêm thành viên vào dự án</h2>
          <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
            <RefreshCw size={15} aria-hidden="true"/> Làm mới
          </button>
        </header>

        {!capabilities.manageAiAndMembers ? (
          <LockHint
            compact
            title="Phân công thành viên dự án đang khóa"
            reason="Tài khoản hoặc phiên làm việc hiện tại chỉ có quyền tra cứu danh sách thành viên và liên hệ."
            solution="Cần quyền quản lý nhân sự dự án để thêm người điều khiển thiết bị bay hoặc đội hiện trường."
          />
        ) : (
          <form className="pmCoordForm" onSubmit={submitAddMember} noValidate>
            <fieldset disabled={addMemberCmd.status.busy || addMemberCmd.status.unresolved}>
              <label>
                <span>Nhóm vai trò ứng viên</span>
                <select
                  value={eligibleRole}
                  onChange={e => {
                    setEligibleRole(e.target.value as EligibleMemberRole);
                    setSelectedUserId('');
                  }}
                >
                  <option value="OPERATOR">Người điều khiển thiết bị bay</option>
                  <option value="CREW">Đội hiện trường</option>
                </select>
              </label>
              <label>
                <span>Chọn ứng viên đủ điều kiện</span>
                <select
                  value={selectedUserId}
                  onChange={e => {
                    setSelectedUserId(e.target.value);
                    if (e.target.value) setManualUserId('');
                    if (validation) setValidation('');
                  }}
                >
                  <option value="">
                    {eligible.length > 0
                      ? `— Chọn từ ${eligible.length} ứng viên đủ điều kiện —`
                      : '— Không còn ứng viên trống cho vai trò này —'}
                  </option>
                  {eligible.map(person => (
                    <option key={person.userId} value={person.userId}>
                      {person.displayName} ({roleLabel(person.role)})
                    </option>
                  ))}
                </select>
              </label>
            </fieldset>
            {(validation || addMemberCmd.status.error) && (
              <p className="pmCoordError" role="alert">{validation || addMemberCmd.status.error}</p>
            )}
            <div className="pmCoordActions">
              <button
                type="submit"
                className="primary"
                disabled={addMemberCmd.status.busy || addMemberCmd.status.unresolved}
              >
                {addMemberCmd.status.busy ? 'Đang phân công…' : 'Thêm thành viên'}
              </button>
              {addMemberCmd.status.unresolved && (
                <button type="button" className="secondary" onClick={() => void addMemberCmd.execute()}>
                  Kiểm tra lại yêu cầu
                </button>
              )}
            </div>
          </form>
        )}
      </section>

      <section className="pmCoordCard" aria-label="Danh sách thành viên và liên hệ">
        <h2>Danh sách thành viên &amp; thông tin liên hệ</h2>
        <ResourceState state={membersState} loading="Đang tải danh sách thành viên dự án…"/>
        {membersState.data && (
          <DataTable
            rows={members}
            rowKey={row => row.membershipId}
            ariaLabel="Danh sách thành viên dự án"
            emptyTitle="Dự án chưa có thành viên nào được phân công."
            columns={[
              {
                key: 'name',
                header: 'Thành viên',
                mobilePrimary: true,
                render: row => (
                  <div>
                    <strong>{row.displayName}</strong>
                    {row.isPrimary && <> <StatusPill tone="ok">Phụ trách chính</StatusPill></>}
                  </div>
                ),
              },
              {key: 'role', header: 'Vai trò', render: row => roleLabel(row.role)},
              {
                key: 'status',
                header: 'Trạng thái',
                render: row => (
                  <StatusPill tone={row.status.toUpperCase() === 'ACTIVE' ? 'ok' : 'neutral'}>
                    {statusLabel(row.status)}
                  </StatusPill>
                ),
              },
              {
                key: 'contact',
                header: 'Liên hệ',
                render: row => {
                  const info = contactByUser.get(row.userId);
                  if (!info) return 'Chưa cập nhật';
                  const parts = [info.email, info.phoneNumber, info.organization].filter(Boolean);
                  return parts.length ? parts.join(' · ') : 'Chưa cập nhật';
                },
              },
              {
                key: 'valid',
                header: 'Hiệu lực',
                render: row => (
                  <span className="pmCoordMono">
                    {row.validFrom ? formatDate(row.validFrom) : '—'}
                    {row.validTo ? ` – ${formatDate(row.validTo)}` : ''}
                  </span>
                ),
              },
              {
                key: 'id',
                header: 'Mã hồ sơ',
                render: row => <ShortId value={row.userId} label="mã nhân sự" compact/>,
              },
            ]}
          />
        )}
      </section>
    </div>
  );
}

function ClocksAndReceivingTab({projectId}: {projectId: string}) {
  const {capabilities} = usePreviewConfig();
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');

  const [activeClock, setActiveClock] = useState<{clock: PmClock; mode: 'extend' | 'appoint'} | null>(null);
  const [clockDueInput, setClockDueInput] = useState('');
  const [clockAssigneeInput, setClockAssigneeInput] = useState('');
  const [clockReason, setClockReason] = useState('');
  const [clockValidation, setClockValidation] = useState('');

  const [activeRequest, setActiveRequest] = useState<PmReceivingRequest | null>(null);
  const [reqAssigneeInput, setReqAssigneeInput] = useState('');
  const [reqReason, setReqReason] = useState('');
  const [reqValidation, setReqValidation] = useState('');

  const clocksState = useResource(
    `pm-coord-clocks/${projectId}/${refresh}`,
    signal => readProjectClocks(projectId, signal),
  );
  const receivingState = useResource(
    `pm-coord-receiving/${projectId}/${refresh}`,
    signal => readReceivingRequests(projectId, signal),
  );
  const membersState = useResource(
    (activeClock?.mode === 'appoint' || activeRequest) ? `pm-coord-members-pick/${projectId}` : '',
    signal => (activeClock?.mode === 'appoint' || activeRequest)
      ? readProjectMembers(projectId, signal)
      : Promise.resolve([]),
  );

  const clocks = clocksState.data?.items ?? [];
  const requests = receivingState.data ?? [];
  const assignableMembers = useMemo(
    () => (membersState.data ?? []).filter(m => m.status.toUpperCase() === 'ACTIVE'),
    [membersState.data],
  );

  const openClocks = useMemo(() => clocks.filter(c => !c.completedAt).length, [clocks]);
  const pendingRequests = useMemo(() => requests.filter(r => !r.completedAt).length, [requests]);

  const extendCmd = useCheckedCommand(
    (input: {clockId: string; newDueAt: string; reason: string; version: string}, key) =>
      extendProjectClock(projectId, input.clockId, {newDueAt: input.newDueAt, reason: input.reason}, input.version, key),
    async receipt => {
      const latest = await readProjectClocks(projectId, AbortSignal.timeout(15_000));
      const updated = latest.items.find(item => item.id === receipt.id);
      if (!updated || updated.version !== receipt.version) {
        throw Error('Phiên bản đồng hồ sau gia hạn chưa khớp dữ liệu mới nhất.');
      }
      return updated;
    },
    () => {
      setActiveClock(null);
      setClockDueInput('');
      setClockReason('');
      setClockValidation('');
      setNotice('Đã lưu gia hạn đồng hồ thời hạn thành công.');
      setRefresh(v => v + 1);
    },
  );

  const appointClockCmd = useCheckedCommand(
    (input: {clockId: string; assigneeId: string; reason: string; version: string}, key) =>
      appointProjectClock(projectId, input.clockId, {assigneeId: input.assigneeId, reason: input.reason}, input.version, key),
    async receipt => {
      const latest = await readProjectClocks(projectId, AbortSignal.timeout(15_000));
      const updated = latest.items.find(item => item.id === receipt.id);
      if (!updated || updated.version !== receipt.version) {
        throw Error('Phiên bản đồng hồ sau chỉ định chưa khớp dữ liệu mới nhất.');
      }
      return updated;
    },
    () => {
      setActiveClock(null);
      setClockAssigneeInput('');
      setClockReason('');
      setClockValidation('');
      setNotice('Đã chỉ định người phụ trách đồng hồ thời hạn thành công.');
      setRefresh(v => v + 1);
    },
  );

  const appointReqCmd = useCheckedCommand(
    (input: {requestId: string; assigneeId: string; reason: string; version: string}, key) =>
      appointReceivingRequest(projectId, input.requestId, {assigneeId: input.assigneeId, reason: input.reason}, input.version, key),
    async receipt => {
      const latest = await readReceivingRequests(projectId, AbortSignal.timeout(15_000));
      const updated = latest.find(item => item.id === receipt.id);
      if (!updated || updated.version !== receipt.version) {
        throw Error('Phiên bản yêu cầu tiếp nhận sau chỉ định chưa khớp dữ liệu mới nhất.');
      }
      return updated;
    },
    () => {
      setActiveRequest(null);
      setReqAssigneeInput('');
      setReqReason('');
      setReqValidation('');
      setNotice('Đã chỉ định người phụ trách yêu cầu tiếp nhận thành công.');
      setRefresh(v => v + 1);
    },
  );

  function submitClockForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeClock || !capabilities.manageLifecycle) return;
    const reason = clockReason.trim();
    if (!reason) {
      setClockValidation('Vui lòng nhập lý do thực hiện.');
      return;
    }
    if (activeClock.mode === 'extend') {
      if (!clockDueInput) {
        setClockValidation('Vui lòng chọn thời điểm hạn mới.');
        return;
      }
      const newDueAt = clockDueInput.length === 16 ? `${clockDueInput}:00+07:00` : clockDueInput;
      if (Number.isNaN(Date.parse(newDueAt)) || Date.parse(newDueAt) <= Date.parse(activeClock.clock.currentDueAt)) {
        setClockValidation('Hạn mới phải muộn hơn hạn hiện hành của đồng hồ.');
        return;
      }
      setClockValidation('');
      void extendCmd.execute({
        clockId: activeClock.clock.id,
        newDueAt,
        reason,
        version: activeClock.clock.version,
      });
    } else {
      const assigneeId = clockAssigneeInput.trim().toLowerCase();
      if (!UUID_RE.test(assigneeId)) {
        setClockValidation('Vui lòng chọn người phụ trách hợp lệ.');
        return;
      }
      setClockValidation('');
      void appointClockCmd.execute({
        clockId: activeClock.clock.id,
        assigneeId,
        reason,
        version: activeClock.clock.version,
      });
    }
  }

  function submitReceivingForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeRequest || !capabilities.manageUrgentDuties) return;
    const assigneeId = reqAssigneeInput.trim().toLowerCase();
    const reason = reqReason.trim();
    if (!UUID_RE.test(assigneeId)) {
      setReqValidation('Vui lòng chọn người tiếp nhận hợp lệ.');
      return;
    }
    if (!reason) {
      setReqValidation('Vui lòng nhập lý do chỉ định tiếp nhận.');
      return;
    }
    setReqValidation('');
    void appointReqCmd.execute({
      requestId: activeRequest.id,
      assigneeId,
      reason,
      version: activeRequest.version,
    });
  }

  const clockCmdStatus = activeClock?.mode === 'extend' ? extendCmd.status : appointClockCmd.status;

  return (
    <div className="stack">
      <KpiStrip>
        <KpiCard
          label="Đồng hồ thời hạn đang mở"
          value={clocksState.data ? openClocks.toLocaleString('vi-VN') : '—'}
          hint={clocksState.data ? `${clocks.length.toLocaleString('vi-VN')} đồng hồ trong dự án` : undefined}
          icon={<Clock size={18}/>}
        />
        <KpiCard
          label="Yêu cầu tiếp nhận chưa đóng"
          value={receivingState.data ? pendingRequests.toLocaleString('vi-VN') : '—'}
          hint={receivingState.data ? `${requests.length.toLocaleString('vi-VN')} yêu cầu đã ghi nhận` : undefined}
          icon={<Users size={18}/>}
        />
      </KpiStrip>

      {notice && <p className="pmCoordNotice" role="status">{notice}</p>}

      <section className="pmCoordCard" aria-label="Đồng hồ thời hạn SLA">
        <header className="pmCoordHead">
          <h2><Clock size={17} aria-hidden="true"/>Đồng hồ thời hạn SLA</h2>
          <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
            <RefreshCw size={15} aria-hidden="true"/> Làm mới
          </button>
        </header>

        {!capabilities.manageLifecycle && (
          <LockHint
            compact
            title="Gia hạn và chỉ định đồng hồ thời hạn đang khóa"
            reason="Phiên hiện tại không có quyền điều chỉnh vòng đời và đồng hồ thời hạn."
            solution="Sử dụng tài khoản Quản lý dự án có quyền quản trị vòng đời để gia hạn hoặc chỉ định người phụ trách."
          />
        )}

        <ResourceState state={clocksState} loading="Đang tải danh sách đồng hồ thời hạn…"/>

        {clocksState.data && (
          <DataTable
            rows={clocks}
            rowKey={row => row.id}
            ariaLabel="Danh sách đồng hồ thời hạn"
            emptyTitle="Dự án chưa có đồng hồ thời hạn nào cần theo dõi."
            columns={[
              {
                key: 'kind',
                header: 'Loại thời hạn',
                mobilePrimary: true,
                render: row => (
                  <div>
                    <strong>{clockKindLabel(row.kind)}</strong>
                    <div><ShortId value={row.id} label="mã đồng hồ" compact/></div>
                  </div>
                ),
              },
              {
                key: 'due',
                header: 'Hạn hiện hành',
                render: row => <span className="pmCoordMono">{formatDateTime(row.currentDueAt)}</span>,
              },
              {
                key: 'appointed',
                header: 'Người phụ trách',
                render: row => row.appointedActorId
                  ? <ShortId value={row.appointedActorId} label="mã người phụ trách" compact/>
                  : 'Chưa chỉ định',
              },
              {
                key: 'extensions',
                header: 'Số lần gia hạn',
                render: row => <span className="pmCoordMono">{row.extensions.length}</span>,
              },
              {
                key: 'status',
                header: 'Tình trạng',
                render: row => (
                  <StatusPill tone={row.completedAt ? 'ok' : Date.parse(row.currentDueAt) < Date.now() ? 'issue' : 'wait'}>
                    {row.completedAt ? 'Đã hoàn tất' : Date.parse(row.currentDueAt) < Date.now() ? 'Quá hạn' : 'Đang theo dõi'}
                  </StatusPill>
                ),
              },
              ...(capabilities.manageLifecycle ? [{
                key: 'actions',
                header: 'Thao tác',
                render: (row: PmClock) => !row.completedAt ? (
                  <div className="pmCoordActions">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setActiveClock({clock: row, mode: 'extend'});
                        setClockDueInput('');
                        setClockReason('');
                        setClockValidation('');
                        extendCmd.reset();
                      }}
                    >
                      Gia hạn
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => {
                        setActiveClock({clock: row, mode: 'appoint'});
                        setClockAssigneeInput('');
                        setClockReason('');
                        setClockValidation('');
                        appointClockCmd.reset();
                      }}
                    >
                      Chỉ định
                    </button>
                  </div>
                ) : '—',
              }] : []),
            ]}
          />
        )}

        {activeClock && capabilities.manageLifecycle && (
          <div className="pmCoordInlineBox" role="region" aria-label="Biểu mẫu xử lý đồng hồ thời hạn">
            <header className="pmCoordHead">
              <h3>
                {activeClock.mode === 'extend' ? 'Gia hạn đồng hồ thời hạn' : 'Chỉ định người phụ trách đồng hồ'}
                {' · '}
                {clockKindLabel(activeClock.clock.kind)}
              </h3>
              <button type="button" className="secondary" onClick={() => setActiveClock(null)}>
                <X size={15} aria-hidden="true"/> Đóng
              </button>
            </header>
            <form className="pmCoordForm" onSubmit={submitClockForm} noValidate>
              <fieldset disabled={clockCmdStatus.busy || clockCmdStatus.unresolved || clockCmdStatus.stale}>
                {activeClock.mode === 'extend' ? (
                  <label>
                    <span>Hạn mới (giờ Việt Nam)</span>
                    <input
                      type="datetime-local"
                      value={clockDueInput}
                      onChange={e => setClockDueInput(e.target.value)}
                      required
                    />
                  </label>
                ) : (
                  <label>
                    <span>Người phụ trách mới</span>
                    <select
                      value={clockAssigneeInput}
                      onChange={e => setClockAssigneeInput(e.target.value)}
                      required
                    >
                      <option value="">— Chọn thành viên dự án —</option>
                      {assignableMembers.map(member => (
                        <option key={member.userId} value={member.userId}>
                          {member.displayName} ({roleLabel(member.role)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="pmCoordFullSpan">
                  <span>Lý do thực hiện</span>
                  <textarea
                    rows={2}
                    value={clockReason}
                    onChange={e => setClockReason(e.target.value)}
                    placeholder="Ghi rõ căn cứ gia hạn hoặc chỉ định người phụ trách…"
                    required
                  />
                </label>
              </fieldset>
              {(clockValidation || clockCmdStatus.error) && (
                <p className="pmCoordError" role="alert">{clockValidation || clockCmdStatus.error}</p>
              )}
              <div className="pmCoordActions">
                <button
                  type="submit"
                  className="primary"
                  disabled={clockCmdStatus.busy || clockCmdStatus.unresolved || clockCmdStatus.stale}
                >
                  {clockCmdStatus.busy
                    ? 'Đang lưu…'
                    : activeClock.mode === 'extend'
                      ? 'Lưu gia hạn'
                      : 'Lưu chỉ định'}
                </button>
                {clockCmdStatus.stale && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setActiveClock(null);
                      setRefresh(v => v + 1);
                    }}
                  >
                    Tải bản mới
                  </button>
                )}
              </div>
            </form>
          </div>
        )}
      </section>

      <section className="pmCoordCard" aria-label="Yêu cầu tiếp nhận nghiệp vụ">
        <h2>Yêu cầu tiếp nhận nghiệp vụ</h2>
        {!capabilities.manageUrgentDuties && (
          <LockHint
            compact
            title="Chỉ định người tiếp nhận đang khóa"
            reason="Phiên hiện tại chưa có quyền điều phối yêu cầu tiếp nhận khẩn cấp."
            solution="Cần quyền điều phối nhiệm vụ tiếp nhận để chỉ định người phụ trách xử lý."
          />
        )}

        <ResourceState state={receivingState} loading="Đang tải danh sách yêu cầu tiếp nhận…"/>

        {receivingState.data && (
          <DataTable
            rows={requests}
            rowKey={row => row.id}
            ariaLabel="Danh sách yêu cầu tiếp nhận"
            emptyTitle="Dự án chưa có yêu cầu tiếp nhận nào."
            columns={[
              {
                key: 'kind',
                header: 'Yêu cầu',
                mobilePrimary: true,
                render: row => (
                  <div>
                    <strong>{receivingKindLabel(row.kind)}</strong>
                    <div><ShortId value={row.id} label="mã yêu cầu tiếp nhận" compact/></div>
                  </div>
                ),
              },
              {
                key: 'responsible',
                header: 'Người phụ trách',
                render: row => row.responsibleActorId
                  ? <ShortId value={row.responsibleActorId} label="mã người phụ trách" compact/>
                  : 'Chưa chỉ định',
              },
              {
                key: 'due',
                header: 'Hạn xử lý',
                render: row => <span className="pmCoordMono">{formatDateTime(row.currentDueAt ?? row.dueAtUtc)}</span>,
              },
              {
                key: 'status',
                header: 'Trạng thái',
                render: row => (
                  <StatusPill tone={row.completedAt ? 'ok' : row.acknowledgedAt ? 'neutral' : 'wait'}>
                    {row.completedAt ? 'Đã hoàn tất' : row.acknowledgedAt ? 'Đã xác nhận tiếp nhận' : 'Chờ tiếp nhận'}
                  </StatusPill>
                ),
              },
              ...(capabilities.manageUrgentDuties ? [{
                key: 'actions',
                header: 'Thao tác',
                render: (row: PmReceivingRequest) => !row.completedAt ? (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setActiveRequest(row);
                      setReqAssigneeInput('');
                      setReqReason('');
                      setReqValidation('');
                      appointReqCmd.reset();
                    }}
                  >
                    Chỉ định tiếp nhận
                  </button>
                ) : '—',
              }] : []),
            ]}
          />
        )}

        {activeRequest && capabilities.manageUrgentDuties && (
          <div className="pmCoordInlineBox" role="region" aria-label="Chỉ định người tiếp nhận yêu cầu">
            <header className="pmCoordHead">
              <h3>Chỉ định người tiếp nhận · {receivingKindLabel(activeRequest.kind)}</h3>
              <button type="button" className="secondary" onClick={() => setActiveRequest(null)}>
                <X size={15} aria-hidden="true"/> Đóng
              </button>
            </header>
            <form className="pmCoordForm" onSubmit={submitReceivingForm} noValidate>
              <fieldset disabled={appointReqCmd.status.busy || appointReqCmd.status.unresolved || appointReqCmd.status.stale}>
                <label>
                  <span>Người tiếp nhận</span>
                  <select
                    value={reqAssigneeInput}
                    onChange={e => setReqAssigneeInput(e.target.value)}
                    required
                  >
                    <option value="">— Chọn thành viên dự án —</option>
                    {assignableMembers.map(member => (
                      <option key={member.userId} value={member.userId}>
                        {member.displayName} ({roleLabel(member.role)})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="pmCoordFullSpan">
                  <span>Lý do chỉ định</span>
                  <textarea
                    rows={2}
                    value={reqReason}
                    onChange={e => setReqReason(e.target.value)}
                    placeholder="Ghi rõ lý do phân công tiếp nhận yêu cầu…"
                    required
                  />
                </label>
              </fieldset>
              {(reqValidation || appointReqCmd.status.error) && (
                <p className="pmCoordError" role="alert">{reqValidation || appointReqCmd.status.error}</p>
              )}
              <div className="pmCoordActions">
                <button
                  type="submit"
                  className="primary"
                  disabled={appointReqCmd.status.busy || appointReqCmd.status.unresolved || appointReqCmd.status.stale}
                >
                  {appointReqCmd.status.busy ? 'Đang gửi…' : 'Xác nhận chỉ định'}
                </button>
                {appointReqCmd.status.stale && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setActiveRequest(null);
                      setRefresh(v => v + 1);
                    }}
                  >
                    Tải bản mới
                  </button>
                )}
              </div>
            </form>
          </div>
        )}
      </section>
    </div>
  );
}

function LifecycleAndCoverageTab({projectId}: {projectId: string}) {
  const {capabilities} = usePreviewConfig();
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');

  const [declReason, setDeclReason] = useState('');
  const [declFiles, setDeclFiles] = useState('');
  const [declScopeHash, setDeclScopeHash] = useState('');
  const [declValidation, setDeclValidation] = useState('');

  const [recReason, setRecReason] = useState('');
  const [recFiles, setRecFiles] = useState('');
  const [recDefectId, setRecDefectId] = useState('');
  const [recLinkedDefectId, setRecLinkedDefectId] = useState('');
  const [recObligationId, setRecObligationId] = useState('');
  const [recPriorDecisionId, setRecPriorDecisionId] = useState('');
  const [recValidation, setRecValidation] = useState('');

  const lifecycleState = useResource(
    `pm-coord-lifecycle/${projectId}/${refresh}`,
    signal => readProjectLifecycle(projectId, signal),
  );
  const coverageState = useResource(
    `pm-coord-coverage/${projectId}/${refresh}`,
    signal => readRoadCoverage(projectId, signal),
  );

  const lifecycle = lifecycleState.data;
  const coverage = coverageState.data;
  const {options: defectOptions, verifiedOptions: verifiedDefects, loading: defectsLoading} = useProjectDefects(projectId);

  const declareCmd = useCheckedCommand(
    (input: {reason: string; evidenceFileIds: string[]; scopeHash?: string; version: string}, key) =>
      declareConstructionCompletion(
        projectId,
        {reason: input.reason, evidenceFileIds: input.evidenceFileIds, scopeHash: input.scopeHash},
        input.version,
        key,
      ),
    async receipt => {
      const latest = await readProjectLifecycle(projectId, AbortSignal.timeout(15_000));
      if (latest.version !== receipt.version) {
        throw Error('Phiên bản vòng đời sau khai báo chưa khớp dữ liệu mới nhất.');
      }
      return latest;
    },
    () => {
      setDeclReason('');
      setDeclFiles('');
      setDeclScopeHash('');
      setDeclValidation('');
      setNotice('Đã trình hồ sơ hoàn thành thi công thành công.');
      setRefresh(v => v + 1);
    },
  );

  const recurrenceCmd = useCheckedCommand(
    (input: {
      reason: string;
      evidenceFileIds: string[];
      defectId?: string;
      linkedDefectId?: string;
      obligationId?: string;
      priorRepairDecisionId?: string;
      version: string;
    }, key) =>
      recordLifecycleRecurrence(
        projectId,
        {
          reason: input.reason,
          evidenceFileIds: input.evidenceFileIds,
          defectId: input.defectId,
          linkedDefectId: input.linkedDefectId,
          obligationId: input.obligationId,
          priorRepairDecisionId: input.priorRepairDecisionId,
        },
        input.version,
        key,
      ),
    async receipt => {
      const latest = await readProjectLifecycle(projectId, AbortSignal.timeout(15_000));
      if (latest.version !== receipt.version) {
        throw Error('Phiên bản vòng đời sau ghi nhận tái phát chưa khớp dữ liệu mới nhất.');
      }
      return latest;
    },
    () => {
      setRecReason('');
      setRecFiles('');
      setRecDefectId('');
      setRecLinkedDefectId('');
      setRecObligationId('');
      setRecPriorDecisionId('');
      setRecValidation('');
      setNotice('Đã ghi nhận tái phát khiếm khuyết trong hồ sơ vòng đời.');
      setRefresh(v => v + 1);
    },
  );

  function submitDeclaration(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!capabilities.manageLifecycle || !lifecycle) return;
    const reason = declReason.trim();
    const parsedFiles = parseUuidList(declFiles);
    if (!reason) {
      setDeclValidation('Vui lòng nhập lý do trình hồ sơ hoàn thành thi công.');
      return;
    }
    if (parsedFiles.invalid.length > 0) {
      setDeclValidation('Danh sách mã tệp minh chứng có định dạng không hợp lệ.');
      return;
    }
    setDeclValidation('');
    setNotice('');
    void declareCmd.execute({
      reason,
      evidenceFileIds: parsedFiles.valid,
      scopeHash: declScopeHash.trim() || undefined,
      version: lifecycle.version,
    });
  }

  function submitRecurrence(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!capabilities.manageLifecycle || !lifecycle) return;
    const reason = recReason.trim();
    const parsedFiles = parseUuidList(recFiles);
    if (!reason) {
      setRecValidation('Vui lòng nhập lý do ghi nhận tái phát.');
      return;
    }
    if (parsedFiles.invalid.length > 0) {
      setRecValidation('Danh sách mã tệp minh chứng có định dạng không hợp lệ.');
      return;
    }
    for (const [val, label] of [
      [recDefectId, 'mã khiếm khuyết'],
      [recLinkedDefectId, 'mã khiếm khuyết liên kết'],
      [recObligationId, 'mã nghĩa vụ'],
      [recPriorDecisionId, 'mã quyết định sửa chữa trước'],
    ] as const) {
      if (val.trim() && !UUID_RE.test(val.trim())) {
        setRecValidation(`Trường ${label} chưa đúng định dạng mã định danh.`);
        return;
      }
    }
    setRecValidation('');
    setNotice('');
    void recurrenceCmd.execute({
      reason,
      evidenceFileIds: parsedFiles.valid,
      defectId: recDefectId.trim() || undefined,
      linkedDefectId: recLinkedDefectId.trim() || undefined,
      obligationId: recObligationId.trim() || undefined,
      priorRepairDecisionId: recPriorDecisionId.trim() || undefined,
      version: lifecycle.version,
    });
  }

  return (
    <div className="stack">
      {notice && <p className="pmCoordNotice" role="status">{notice}</p>}

      <section className="pmCoordCard" aria-label="Tình trạng vòng đời dự án">
        <header className="pmCoordHead">
          <h2><GitBranch size={17} aria-hidden="true"/>Vòng đời dự án</h2>
          <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
            <RefreshCw size={15} aria-hidden="true"/> Làm mới
          </button>
        </header>

        <ResourceState state={lifecycleState} loading="Đang tải trạng thái vòng đời dự án…"/>

        {lifecycle && (
          <>
            <dl className="pmCoordFacts">
              <div>
                <dt>Hoàn thành thi công</dt>
                <dd><StatusPill>{statusLabel(String(lifecycle.constructionCompletion ?? 'UNKNOWN'))}</StatusPill></dd>
              </div>
              <div>
                <dt>Đóng vận hành</dt>
                <dd><StatusPill>{statusLabel(String(lifecycle.operationalClosure ?? 'UNKNOWN'))}</StatusPill></dd>
              </div>
              <div>
                <dt>Ghi nhận bảo hành</dt>
                <dd>{lifecycle.warrantyRecorded ? 'Đã ghi nhận' : 'Chưa ghi nhận'}</dd>
              </div>
              <div>
                <dt>Tiếp nhận phản ánh mới</dt>
                <dd>{lifecycle.acceptsNewReports ? 'Đang mở tiếp nhận' : 'Đã ngừng tiếp nhận'}</dd>
              </div>
              <div>
                <dt>Nghĩa vụ bắt buộc còn mở</dt>
                <dd className="pmCoordMono">{lifecycle.outstandingMandatoryObligationIds.length.toLocaleString('vi-VN')}</dd>
              </div>
              <div>
                <dt>Nghĩa vụ có thể chuyển giao</dt>
                <dd className="pmCoordMono">{lifecycle.transferableObligations.length.toLocaleString('vi-VN')}</dd>
              </div>
            </dl>

            {lifecycle.missingReasons.length > 0 && (
              <div>
                <h3>Điều kiện còn thiếu</h3>
                <ul className="pmCoordReasonList">
                  {lifecycle.missingReasons.map((code, idx) => (
                    <li key={`${code}-${idx}`}>{reasonLabel(code)}</li>
                  ))}
                </ul>
              </div>
            )}

            {!capabilities.manageLifecycle ? (
              <LockHint
                compact
                title="Thao tác khai báo hoàn thành thi công và ghi nhận tái phát đang khóa"
                reason="Phiên hiện tại không có quyền cập nhật vòng đời dự án."
                solution="Sử dụng tài khoản có quyền quản trị vòng đời để trình hồ sơ hoàn thành thi công hoặc ghi nhận tái phát."
              />
            ) : (
              <div className="stack">
                <div className="pmCoordInlineBox">
                  <h3>Trình hồ sơ hoàn thành thi công</h3>
                  <form className="pmCoordForm" onSubmit={submitDeclaration} noValidate>
                    <fieldset disabled={declareCmd.status.busy || declareCmd.status.unresolved || declareCmd.status.stale}>
                      <label className="pmCoordFullSpan">
                        <span>Lý do / Căn cứ trình hoàn thành thi công</span>
                        <textarea
                          rows={2}
                          value={declReason}
                          onChange={e => setDeclReason(e.target.value)}
                          placeholder="Ví dụ: Đã hoàn thành toàn bộ hạng mục mặt đường và biên bản nghiệm thu nội bộ…"
                          required
                        />
                      </label>
                      <label>
                        <span>Mã tệp minh chứng (cách nhau dấu phẩy)</span>
                        <input
                          value={declFiles}
                          onChange={e => setDeclFiles(e.target.value)}
                          placeholder="Nhập mã tệp minh chứng…"
                        />
                      </label>
                      <label>
                        <span>Mã băm phạm vi (tùy chọn)</span>
                        <input
                          value={declScopeHash}
                          onChange={e => setDeclScopeHash(e.target.value)}
                          placeholder="Để trống nếu áp dụng toàn dự án…"
                        />
                      </label>
                    </fieldset>
                    {(declValidation || declareCmd.status.error) && (
                      <p className="pmCoordError" role="alert">{declValidation || declareCmd.status.error}</p>
                    )}
                    <div className="pmCoordActions">
                      <button
                        type="submit"
                        className="primary"
                        disabled={declareCmd.status.busy || declareCmd.status.unresolved || declareCmd.status.stale}
                      >
                        {declareCmd.status.busy ? 'Đang gửi…' : 'Trình hoàn thành thi công'}
                      </button>
                      {declareCmd.status.stale && (
                        <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
                          Tải bản mới
                        </button>
                      )}
                    </div>
                  </form>
                </div>

                <div className="pmCoordInlineBox">
                  <h3>Ghi nhận tái phát khiếm khuyết</h3>
                  <form className="pmCoordForm" onSubmit={submitRecurrence} noValidate>
                    <fieldset disabled={recurrenceCmd.status.busy || recurrenceCmd.status.unresolved || recurrenceCmd.status.stale}>
                      <label>
                        <span>Khiếm khuyết gốc</span>
                        <select
                          value={defectOptions.some(d => d.id === recDefectId) ? recDefectId : ''}
                          onChange={e => setRecDefectId(e.target.value)}
                          disabled={defectsLoading}
                        >
                          <option value="">
                            {defectsLoading
                              ? 'Đang tải danh sách khiếm khuyết…'
                              : defectOptions.length > 0
                                ? `— Chọn khiếm khuyết gốc (${verifiedDefects.length} đã duyệt / ${defectOptions.length} tổng) —`
                                : '— Chưa có khiếm khuyết nào trong dự án —'}
                          </option>
                          {defectOptions.map(d => (
                            <option key={d.id} value={d.id}>{d.label}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Khiếm khuyết tái phát liên kết</span>
                        <select
                          value={defectOptions.some(d => d.id === recLinkedDefectId) ? recLinkedDefectId : ''}
                          onChange={e => setRecLinkedDefectId(e.target.value)}
                          disabled={defectsLoading}
                        >
                          <option value="">
                            {defectsLoading
                              ? 'Đang tải danh sách khiếm khuyết…'
                              : defectOptions.length > 0
                                ? '— Chọn khiếm khuyết tái phát —'
                                : '— Chưa có khiếm khuyết nào trong dự án —'}
                          </option>
                          {defectOptions.map(d => (
                            <option key={d.id} value={d.id}>{d.label}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        <span>Mã nghĩa vụ liên quan (tùy chọn)</span>
                        <input
                          value={recObligationId}
                          onChange={e => setRecObligationId(e.target.value)}
                          placeholder="Nhập mã nghĩa vụ…"
                        />
                      </label>
                      <label>
                        <span>Mã quyết định sửa chữa trước (tùy chọn)</span>
                        <input
                          value={recPriorDecisionId}
                          onChange={e => setRecPriorDecisionId(e.target.value)}
                          placeholder="Nhập mã quyết định trước…"
                        />
                      </label>
                      <label>
                        <span>Mã tệp minh chứng (cách nhau dấu phẩy)</span>
                        <input
                          value={recFiles}
                          onChange={e => setRecFiles(e.target.value)}
                          placeholder="Nhập mã tệp minh chứng…"
                        />
                      </label>
                      <label className="pmCoordFullSpan">
                        <span>Lý do ghi nhận tái phát</span>
                        <textarea
                          rows={2}
                          value={recReason}
                          onChange={e => setRecReason(e.target.value)}
                          placeholder="Mô tả căn cứ xác định tái phát trên đoạn đã sửa chữa…"
                          required
                        />
                      </label>
                    </fieldset>
                    {(recValidation || recurrenceCmd.status.error) && (
                      <p className="pmCoordError" role="alert">{recValidation || recurrenceCmd.status.error}</p>
                    )}
                    <div className="pmCoordActions">
                      <button
                        type="submit"
                        className="primary"
                        disabled={recurrenceCmd.status.busy || recurrenceCmd.status.unresolved || recurrenceCmd.status.stale}
                      >
                        {recurrenceCmd.status.busy ? 'Đang gửi…' : 'Ghi nhận tái phát'}
                      </button>
                      {recurrenceCmd.status.stale && (
                        <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
                          Tải bản mới
                        </button>
                      )}
                    </div>
                  </form>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section className="pmCoordCard" aria-label="Phạm vi tuyến đường">
        <h2><MapPin size={17} aria-hidden="true"/>Phạm vi tuyến đường dự án</h2>
        <LockHint
          compact
          title="Xác nhận phạm vi bàn giao tuyến thuộc thẩm quyền Giám sát viên"
          reason="Quản lý dự án tra cứu phạm vi đoạn tuyến và danh sách khoảng lý trình đã đối chiếu tại đây."
          solution="Liên hệ Giám sát viên khi cần cập nhật hoặc xác nhận mới phạm vi bàn giao tuyến."
        />
        <ResourceState state={coverageState} loading="Đang tải phạm vi tuyến đường…"/>
        {coverage && (
          coverage.scopes.length === 0 ? (
            <EmptyState title="Dự án chưa có phạm vi tuyến đường nào được ghi nhận."/>
          ) : (
            <DataTable
              rows={coverage.scopes}
              rowKey={row => row.obligationId}
              ariaLabel="Danh sách phạm vi tuyến đường"
              columns={[
                {
                  key: 'route',
                  header: 'Gói / Khiếm khuyết',
                  mobilePrimary: true,
                  render: row => (
                    <div>
                      <strong>{row.packageName || defectName(row.defectTypeCode) || 'Phạm vi tuyến'}</strong>
                      <div><ShortId value={row.obligationId} label="mã nghĩa vụ phạm vi" compact/></div>
                    </div>
                  ),
                },
                {
                  key: 'section',
                  header: 'Đoạn tuyến',
                  render: row => <ShortId value={row.roadSectionId} label="mã đoạn tuyến" compact/>,
                },
                {
                  key: 'range',
                  header: 'Khoảng lý trình',
                  render: row => (
                    <span className="pmCoordMono">
                      {formatDistance(row.from)} – {formatDistance(row.to)}
                    </span>
                  ),
                },
                {
                  key: 'mapped',
                  header: 'Đối chiếu bàn giao',
                  render: row => {
                    const mapped = coverage.history.some(h => h.scopeObligationId === row.obligationId);
                    return (
                      <StatusPill tone={mapped ? 'ok' : 'wait'}>
                        {mapped ? 'Đã đối chiếu' : 'Chưa đối chiếu'}
                      </StatusPill>
                    );
                  },
                },
              ]}
            />
          )
        )}
      </section>
    </div>
  );
}

export function PmCoordinationPage({projectId}: {projectId: string}) {
  const [tab, setTab] = useState<CoordTab>('members');

  return (
    <section className="stack pmCoordPage" aria-label="Điều phối dự án" data-route-ready="true">
      <PageHeader
        title="Điều phối dự án"
        subtitle="Quản lý thành viên, đồng hồ thời hạn SLA, yêu cầu tiếp nhận, vòng đời và phạm vi tuyến đường."
      />
      <TabBar
        items={TABS}
        active={tab}
        ariaLabel="Phân mục điều phối dự án"
        onChange={setTab}
      />
      {tab === 'members' && <MembersTab key={`members-${projectId}`} projectId={projectId}/>}
      {tab === 'clocks' && <ClocksAndReceivingTab key={`clocks-${projectId}`} projectId={projectId}/>}
      {tab === 'lifecycle' && <LifecycleAndCoverageTab key={`lifecycle-${projectId}`} projectId={projectId}/>}
    </section>
  );
}

export default PmCoordinationPage;
