import {ArrowLeft, CheckCircle2, ClipboardList, Clock3, Wrench} from 'lucide-react';
import {useMemo, useState, type FormEvent} from 'react';
import {pages, type ApiError} from '../../../core/http';
import {defectName} from '../../../core/labels';
import {usePreviewConfig} from '../../../core/preview';
import {useResource} from '../../../core/resource';
import {type SegmentSet} from '../../../Geometry/geometry.api';
import {workPackage} from '../../../Project/Project.api';
import {
  readRepairHistory, readRepairPackage, repairDisplayName, repairItems, repairNextStep, repairOwnerHandoff,
  repairPackagePath, repairRoot, repairStatus, repairStatusLabel,
  type RepairItem, type RepairItemProposeInput, type RepairPackageCreateInput, type RepairPackageView,
} from '../../../Repairs/repairs.api';
import {DataTable} from '../../../shared/DataTable/DataTable';
import {KpiCard, KpiStrip} from '../../../shared/KpiCard/KpiCard';
import {PageHeader} from '../../../shared/PageHeader/PageHeader';
import {ShortId, StatusPill} from '../../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../../shared/ResourceState/ResourceState';
import {SearchInput} from '../../../shared/SearchInput/SearchInput';
import {TabBar} from '../../../shared/TabBar/TabBar';
import {PmLateClaimDetail, PmLateClaimList} from './PmLateClaims';
import {
  NormalRepairAssignForm,
  NormalRepairAttemptReviewForm,
  RepairHandoffCard,
  RepairMediaAndHistoryPanel,
} from './PmRepairFlowPanels';
import {
  PmNotificationSupervisorTab,
  PmPackagePlanningPanel,
  PmRepairOperationsTab,
  PmRepairPoliciesPanel,
  PmRepairSafetyTab,
  isFastTrackMode,
} from './PmRepairAdvancedPanels';
import {readPmRepairItem, type RepairTaskScope} from './lateClaims.api';
import {isPmRowVersion, usePmCommand} from '../shared/usePmCommand';

type RepairAnchor = {id: string; projectId: string; roadSectionVersionId: string; defectTypeCode: string; status: string; version: string};
type PendingRepairPackage = Pick<RepairPackageView, 'id' | 'unresolvedMandatoryObligationIds'>;

function pendingRepairPackage(key: string): PendingRepairPackage | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null') as PendingRepairPackage | null;
    return value && typeof value.id === 'string' && Array.isArray(value.unresolvedMandatoryObligationIds) &&
      value.unresolvedMandatoryObligationIds.every(id => typeof id === 'string') ? value : null;
  } catch {
    return null;
  }
}

function savePendingRepairPackage(key: string, value?: PendingRepairPackage) {
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify({id: value.id, unresolvedMandatoryObligationIds: value.unresolvedMandatoryObligationIds}));
    else sessionStorage.removeItem(key);
  } catch { /* The active form remains usable when the browser blocks storage. */ }
}

function mergePackageVersions(previous: PendingRepairPackage, latest: NonNullable<Awaited<ReturnType<typeof readRepairPackage>>>): RepairPackageView {
  return {...latest, unresolvedMandatoryObligationIds: latest.allMandatoryResolved ? [] : previous.unresolvedMandatoryObligationIds
    .filter(id => !latest.items.some(item => item.obligationId === id))};
}

const versionConflict = (error: ApiError) => error.status === 409 && error.code === 'concurrency_conflict';

async function readRepairAnchors(project: string, signal: AbortSignal) {
  const [defects, work] = await Promise.all([
    pages<RepairAnchor>(`/projects/${project}/defects?pageSize=50`, signal),
    workPackage(project, signal),
  ]);
  if (work.projectId !== project) throw new Error('Thông tin tuyến trả về không khớp dự án.');
  const roads = work.roadSections;
  return {
    active: work.status.toUpperCase() === 'ACTIVE',
    defects: defects.filter(defect => defect.projectId === project && defect.roadSectionVersionId
      && ['OPEN', 'VERIFIED'].includes(defect.status.toUpperCase()) && isPmRowVersion(defect.version)),
    roads,
  };
}

function RepairPackageCreateForm({project, onCreated, onClose}: {
  project: string; onCreated: (value: RepairPackageView) => void; onClose: () => void;
}) {
  const [validation, setValidation] = useState('');
  const [defectId, setDefectId] = useState('');
  const [selectedSet, setSelectedSet] = useState('');
  const anchors = useResource('pm-repair-anchors/' + project, signal => readRepairAnchors(project, signal));
  const anchor = anchors.data?.defects.find(defect => defect.id === defectId);
  const routeVersionId = anchor?.roadSectionVersionId;
  const road = anchor && anchors.data?.roads.find(section => section.currentVersionId === anchor.roadSectionVersionId);
  const routePath = road && `/projects/${project}/road-sections/${road.roadSectionId}/versions/${routeVersionId}`;
  const sets = useResource(routePath ?? 'pm-repair-no-route', signal => routePath
    ? pages<SegmentSet>(routePath + '/segment-sets?status=PUBLISHED&pageSize=50', signal)
    : Promise.resolve([]));
  const published = sets.data?.filter(row => row.routeVersionId === routeVersionId && row.status === 'PUBLISHED');
  const command = usePmCommand<RepairPackageView>(onCreated, anchors.retry, versionConflict);
  const locked = command.busy || command.canReplay || command.denied;
  const ready = Boolean(anchors.data?.active && anchor && road && published && !sets.error);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !ready || !anchor || !road) return;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get('reason') ?? '').trim();
    if (!reason || (selectedSet && !published?.some(set => set.id === selectedSet))) {
      setValidation('Kiểm tra lại bộ đoạn và lý do tạo gói.');
      return;
    }
    const fromMeters = Number(fields.get('fromMeters') || NaN);
    const toMeters = Number(fields.get('toMeters') || NaN);
    const offsetFromMeters = Number(fields.get('offsetFromMeters') || NaN);
    const offsetToMeters = Number(fields.get('offsetToMeters') || NaN);
    if (![fromMeters, toMeters, offsetFromMeters, offsetToMeters].every(Number.isFinite) ||
        fromMeters < 0 || toMeters <= fromMeters || offsetToMeters <= offsetFromMeters) {
      setValidation('Kiểm tra lại các mốc và độ lệch. Mốc cuối phải lớn hơn mốc đầu.');
      return;
    }
    setValidation('');
    const input: RepairPackageCreateInput = {
      defectId: anchor.id, defectVersion: anchor.version, reason,
      obligations: [{kind: 'FORMAL_REPAIR', mandatory: true, reason, scope: {
        physicalRoadId: road.roadSectionId, routeVersionId: anchor.roadSectionVersionId,
        segmentSetId: selectedSet || null, layoutRevisionId: null, slabId: null,
        fromMeters, toMeters, offsetFromMeters, offsetToMeters,
      }}],
    };
    void command.send({path: repairRoot(project), body: JSON.stringify(input), version: anchor.version});
  }

  return <form className="card pmReviewCard pmRepairProducingForm" aria-label="Tạo gói sửa chữa" onSubmit={submit}>
    <h2>Tạo gói sửa chữa</h2>
    <p>Chọn khiếm khuyết và phạm vi đã được xác minh để bắt đầu hồ sơ sửa chữa thường.</p>
    <ResourceState state={anchors} loading="Đang tải khiếm khuyết và tuyến…"/>
    {anchors.data && !anchors.data.active && <p>Dự án cần hoạt động để tạo gói sửa chữa.</p>}
    {anchors.data?.active && !anchors.data.defects.length && <p>Chưa có khiếm khuyết mở hoặc đã xác minh gắn với tuyến.</p>}
    {defectId && anchors.data && !anchor && <p role="status">Khiếm khuyết đã chọn không còn đủ điều kiện. Hãy chọn hồ sơ khác.</p>}
    <fieldset disabled={locked}>
      <label>Khiếm khuyết<select value={defectId} disabled={!anchors.data?.active || !anchors.data.defects.length}
        onChange={event => {setDefectId(event.target.value); setSelectedSet(''); setValidation(''); command.reset();}}>
        <option value="">Chọn khiếm khuyết</option>
        {anchors.data?.defects.map(defect => <option key={defect.id} value={defect.id}>
          {defectName(defect.defectTypeCode)} · {defect.status.toUpperCase() === 'VERIFIED' ? 'Đã xác minh' : 'Đang mở'} · {defect.id.slice(0, 4)}…{defect.id.slice(-4)}
        </option>)}
      </select></label>
      {anchor && !road && <p role="status">Chưa đối chiếu được phiên bản tuyến của khiếm khuyết với gói công việc.</p>}
      {road && <p>Tuyến <strong>{road.name || road.code || 'Tuyến đã xác nhận'}</strong></p>}
      {road && <ResourceState state={sets} loading="Đang tải bộ đoạn công bố…"/>}
      {published && road && <label>Bộ đoạn công bố<select value={selectedSet} onChange={event => setSelectedSet(event.target.value)}>
        <option value="">Phạm vi theo tuyến</option>
        {published.map((set, index) => <option key={set.id} value={set.id}>Bộ đoạn {index + 1} · {set.id.slice(0, 4)}…{set.id.slice(-4)}</option>)}
      </select></label>}
      <div className="pmRepairProducingGrid">
        <label>Mốc đầu (m)<input name="fromMeters" type="number" min="0" step="0.001" required/></label>
        <label>Mốc cuối (m)<input name="toMeters" type="number" min="0" step="0.001" required/></label>
        <label>Lệch đầu (m)<input name="offsetFromMeters" type="number" step="0.001" required/></label>
        <label>Lệch cuối (m)<input name="offsetToMeters" type="number" step="0.001" required/></label>
      </div>
      <label>Lý do tạo gói<textarea name="reason" required rows={3} maxLength={2000} placeholder="Nêu căn cứ nghiệp vụ"/></label>
    </fieldset>
    {validation && <p role="alert">{validation}</p>}
    {command.error && <p role="alert">{command.error}</p>}
    <div className="pmReviewControls">
      {!command.canReplay && <button className="primary" type="submit" disabled={locked || !ready}>{command.busy ? 'Đang tạo…' : 'Tạo gói sửa chữa'}</button>}
      {command.canReplay && <button className="primary" type="button" disabled={command.busy} onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
      {!command.canReplay && <button className="secondary" type="button" disabled={command.busy} onClick={onClose}>Đóng biểu mẫu</button>}
    </div>
  </form>;
}

function NormalItemProposalForm({project, packageView, onProposed}: {
  project: string; packageView: RepairPackageView; onProposed: () => void;
}) {
  const pack = packageView.id;
  const [validation, setValidation] = useState('');
  const [saved, setSaved] = useState<RepairItem>();
  const [currentPackage, setCurrentPackage] = useState(packageView);
  const [refresh, setRefresh] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle');
  const [selectedObligation, setSelectedObligation] = useState('');
  const available = currentPackage.unresolvedMandatoryObligationIds;
  async function refreshPackage() {
    setRefresh('loading');
    try {
      const latest = await readRepairPackage(project, pack, AbortSignal.timeout(10_000));
      if (!latest || !isPmRowVersion(latest.version)) {
        setRefresh('failed');
        return;
      }
      setCurrentPackage(previous => mergePackageVersions(previous, latest));
      setRefresh('ready');
    } catch {
      setRefresh('failed');
    }
  }
  const command = usePmCommand<RepairItem>(value => {
    setSaved(value);
    setRefresh('idle');
    onProposed();
  }, () => { void refreshPackage(); }, versionConflict);
  const locked = command.busy || command.canReplay || command.denied || refresh === 'loading' || refresh === 'failed' || Boolean(saved);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const obligationId = selectedObligation;
    const fields = new FormData(event.currentTarget);
    const repairPlan = String(fields.get('repairPlan') ?? '').trim();
    const checklistVersion = String(fields.get('checklistVersion') ?? '').trim();
    const reason = String(fields.get('reason') ?? '').trim();
    if (!available.includes(obligationId) || !repairPlan || !checklistVersion || !reason) {
      setValidation('Chọn nghĩa vụ và điền đủ phương án, phiên bản checklist, lý do.');
      return;
    }
    setValidation('');
    setRefresh('idle');
    const input: RepairItemProposeInput = {obligationId, mode: 'NORMAL', repairPlan, checklistVersion, reason};
    void command.send({path: `${repairPackagePath(project, pack)}/items`,
      body: JSON.stringify(input), version: currentPackage.version});
  }
  if (saved) return <p role="status" className="pmRepairProducingResult">Đã đề xuất hạng mục. <strong>{repairStatusLabel(saved)}</strong>.</p>;
  if (!available.length && refresh === 'idle') return <p className="pmRepairProducingResult">Gói này không còn nghĩa vụ bắt buộc chờ đề xuất.</p>;
  const selectedWasUsed = selectedObligation !== '' && !available.includes(selectedObligation);
  return <form className="card pmReviewCard pmRepairProducingForm" aria-label="Đề xuất hạng mục sửa chữa thường" onSubmit={submit}>
    <h2>Đề xuất hạng mục sửa chữa thường</h2>
    <fieldset disabled={locked}>
      <label>Nghĩa vụ bắt buộc<select value={selectedWasUsed ? '' : selectedObligation} onChange={event => setSelectedObligation(event.target.value)}>
        <option value="">Chọn nghĩa vụ</option>
        {available.map(id => <option key={id} value={id}>Nghĩa vụ bắt buộc {packageView.unresolvedMandatoryObligationIds.indexOf(id) + 1}</option>)}
      </select></label>
      <label>Phương án sửa chữa<textarea name="repairPlan" required rows={3} maxLength={2000} placeholder="Mô tả phương án và phạm vi thi công"/></label>
      <div className="pmRepairProducingGrid">
        <label>Phiên bản checklist<input name="checklistVersion" required maxLength={2000} placeholder="Ví dụ: checklist-2026.12"/></label>
        <label>Lý do đề xuất<input name="reason" required maxLength={2000} placeholder="Căn cứ đề xuất"/></label>
      </div>
    </fieldset>
    {validation && <p role="alert">{validation}</p>}
    {command.error && <p role="alert">{command.error}</p>}
    {refresh === 'loading' && <p role="status">Đang tải phiên bản gói mới…</p>}
    {refresh === 'ready' && <p role="status">{selectedWasUsed
      ? 'Nghĩa vụ đã có hạng mục. Thông tin bạn nhập vẫn được giữ.'
      : 'Đã cập nhật phiên bản gói từ máy chủ. Kiểm tra lại thông tin rồi gửi lại.'}</p>}
    {refresh === 'failed' && <p role="status">Chưa tải được phiên bản gói. Hãy thử tải lại trước khi gửi.</p>}
    <div className="pmReviewControls">
      {!command.canReplay && <button className="primary" type="submit" disabled={locked || selectedWasUsed || !available.length}>{command.busy ? 'Đang gửi…' : 'Đề xuất hạng mục'}</button>}
      {command.canReplay && <button className="primary" type="button" disabled={command.busy} onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
      {refresh === 'failed' && <button className="secondary" type="button" onClick={() => void refreshPackage()}>Tải lại gói</button>}
    </div>
  </form>;
}

export function PmRepairList({project, userId, query = '', onQueryChange, href}: {
  project: string;
  userId: string;
  query?: string;
  onQueryChange?: (next: string, mode?: 'push' | 'replace') => void;
  href: (pack: string, item: string) => string;
}) {
  const {capabilities} = usePreviewConfig();
  const list = useResource('pm-repairs/' + project, signal => repairItems(project, signal));
  const canWrite = capabilities.produceRepairs && list.statusCode !== 401 && list.statusCode !== 403;
  const storageKey = `roadguard:pm:repair-proposal/${userId}/${project}`;
  const [pending] = useState(() => pendingRepairPackage(storageKey));
  const [usePending, setUsePending] = useState(Boolean(pending));
  const resumed = useResource(`${storageKey}/${Boolean(canWrite)}`, async signal => {
    if (!pending || !canWrite) return null;
    const latest = await readRepairPackage(project, pending.id, signal);
    if (!latest || !isPmRowVersion(latest.version)) throw new Error('Chưa đọc được phiên bản mới nhất của gói sửa chữa.');
    return mergePackageVersions(pending, latest);
  });
  const [priorRows, setPriorRows] = useState<typeof list.data>();
  if (list.data && list.data !== priorRows) setPriorRows(list.data);
  const rows = list.data ?? (!list.error && priorRows?.length ? priorRows : undefined);
  const [showCreate, setShowCreate] = useState(false);
  const [createdPackage, setCreatedPackage] = useState<RepairPackageView>();
  const [proposalComplete, setProposalComplete] = useState(false);
  const currentPackage = createdPackage ?? (usePending ? resumed.data : undefined);
  const pendingCanStartNew = usePending && resumed.data?.unresolvedMandatoryObligationIds.length === 0;

  const params = new URLSearchParams(query);
  const statusFilter = params.get('status') ?? '';
  const searchQuery = params.get('q') ?? '';
  const queryView = params.get('view');
  const [localView, setLocalView] = useState<'items' | 'policies' | 'planning'>('items');
  const activeView: 'items' | 'policies' | 'planning' = onQueryChange
    ? (queryView === 'policies' || queryView === 'planning' ? queryView : 'items')
    : localView;

  function changeListView(nextView: 'items' | 'policies' | 'planning') {
    if (!onQueryChange) {
      setLocalView(nextView);
      return;
    }
    const next = new URLSearchParams(query);
    if (nextView === 'items') next.delete('view');
    else next.set('view', nextView);
    onQueryChange(next.toString(), 'push');
  }

  function updateListFilter(nextStatus: string, nextSearch: string, mode: 'push' | 'replace' = 'replace') {
    const next = new URLSearchParams(query);
    if (nextStatus) next.set('status', nextStatus);
    else next.delete('status');
    if (nextSearch.trim()) next.set('q', nextSearch);
    else next.delete('q');
    onQueryChange?.(next.toString(), mode);
  }

  const summary = useMemo(() => {
    const source = rows ?? [];
    return {
      total: source.length,
      waitingAssignOrApproval: source.filter(r => r.item.state === 'AwaitingApproval' || r.item.state === 'ReadyToAssign').length,
      waitingReviewOrActive: source.filter(r => ['Assigned', 'InProgress', 'Submitted', 'Reviewed', 'CorrectionRequired'].includes(r.item.state)).length,
      confirmed: source.filter(r => r.item.state === 'Confirmed').length,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    if (!rows) return undefined;
    const needle = searchQuery.trim().toLowerCase();
    return rows.filter(row => {
      if (statusFilter && row.item.state !== statusFilter) return false;
      if (!needle) return true;
      const hay = `${repairDisplayName(row.item)} ${repairStatusLabel(row.item)} ${repairNextStep(row.item)} ${row.item.id}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [rows, statusFilter, searchQuery]);

  return <div className="stack pmReview">
    <PageHeader title="Sửa chữa" subtitle="Tạo gói, đề xuất sửa chữa thường, phân công, xem xét kết quả và bàn giao nghiệm thu."
      actions={activeView === 'items' && canWrite && ((!showCreate && (!usePending || pendingCanStartNew)) || proposalComplete) && <button className="primary" type="button"
        onClick={() => {setUsePending(false); setCreatedPackage(undefined); setProposalComplete(false); setShowCreate(true);}}>
        Mở biểu mẫu tạo gói
      </button>}/>
    <TabBar
      items={[
        {id: 'items', label: 'Danh sách hạng mục'},
        {id: 'policies', label: 'Chính sách sửa chữa'},
        {id: 'planning', label: 'Kế hoạch gói sửa chữa'},
      ]}
      active={activeView}
      ariaLabel="Phân khu sửa chữa"
      onChange={changeListView}
    />
    {activeView === 'policies' && <PmRepairPoliciesPanel project={project}/>}
    {activeView === 'planning' && <PmPackagePlanningPanel project={project}/>}
    {activeView === 'items' && <>
    <KpiStrip>
      <KpiCard
        label="Tổng hạng mục sửa chữa"
        value={rows ? summary.total.toLocaleString('vi-VN') : '—'}
        hint="Thuộc tất cả gói sửa chữa dự án"
        icon={<ClipboardList size={18}/>}
        tone="default"
      />
      <KpiCard
        label="Chờ SUP duyệt & phân công"
        value={rows ? summary.waitingAssignOrApproval.toLocaleString('vi-VN') : '—'}
        hint="Chờ Giám sát duyệt hoặc giao Crew"
        icon={<Clock3 size={18}/>}
        tone={summary.waitingAssignOrApproval > 0 ? 'wait' : 'default'}
      />
      <KpiCard
        label="Đang thi công & kiểm tra"
        value={rows ? summary.waitingReviewOrActive.toLocaleString('vi-VN') : '—'}
        hint="Crew đang sửa hoặc chờ PM rà ảnh"
        icon={<Wrench size={18}/>}
        tone={summary.waitingReviewOrActive > 0 ? 'wait' : 'default'}
      />
      <KpiCard
        label="Đã nghiệm thu & đóng"
        value={rows ? summary.confirmed.toLocaleString('vi-VN') : '—'}
        hint="Hoàn tất bởi Giám sát"
        icon={<CheckCircle2 size={18}/>}
        tone={summary.confirmed > 0 ? 'ok' : 'default'}
      />
    </KpiStrip>
    <ol className="pmRepairPipeline" aria-label="Quy trình sửa chữa và nghiệm thu">
      <li><span>1</span><strong>Gom lỗi tạo gói</strong></li>
      <li><span>2</span><strong>Trình SUP duyệt</strong></li>
      <li><span>3</span><strong>Giao đội thi công</strong></li>
      <li><span>4</span><strong>PM rà ảnh sau sửa</strong></li>
      <li><span>5</span><strong>SUP nghiệm thu đóng</strong></li>
    </ol>
    {canWrite && showCreate && !currentPackage && <RepairPackageCreateForm project={project} onCreated={value => {
      setCreatedPackage(value);
      savePendingRepairPackage(storageKey, value);
    }} onClose={() => setShowCreate(false)}/>}
    {canWrite && usePending && <ResourceState state={resumed} loading="Đang tải lại gói sửa chữa…"/>}
    {canWrite && currentPackage && <>
      {!proposalComplete && currentPackage.unresolvedMandatoryObligationIds.length > 0 && <p role="status" className="pmRepairProducingResult">
        {usePending ? 'Đã tải lại gói sửa chữa.' : 'Đã tạo gói sửa chữa.'} Có {currentPackage.unresolvedMandatoryObligationIds.length} nghĩa vụ bắt buộc đang chờ đề xuất hạng mục.
      </p>}
      <NormalItemProposalForm key={currentPackage.id} project={project} packageView={currentPackage} onProposed={() => {
        setCreatedPackage(currentPackage);
        setUsePending(false);
        savePendingRepairPackage(storageKey);
        setProposalComplete(true);
        list.retry();
      }}/>
    </>}
    <section className="card pmReviewCard">
      {rows && rows.length > 0 && onQueryChange && (
        <div className="pmReviewControls">
          <label>Trạng thái
            <select aria-label="Lọc trạng thái hạng mục sửa chữa" value={statusFilter}
              onChange={event => updateListFilter(event.target.value, searchQuery, 'push')}>
              <option value="">Tất cả trạng thái</option>
              {Object.entries(repairStatus).map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
          </label>
          <SearchInput
            ariaLabel="Tìm hạng mục sửa chữa"
            placeholder="Tìm theo loại lỗi, phương án hoặc vị trí…"
            value={searchQuery}
            onChange={value => updateListFilter(statusFilter, value, 'replace')}
          />
        </div>
      )}
      <ResourceState state={list} loading="Đang tải hạng mục sửa chữa…"/>
      {filteredRows && <DataTable rows={filteredRows} rowKey={row => row.pack + '/' + row.item.id}
        ariaLabel="Hạng mục sửa chữa" emptyTitle={statusFilter || searchQuery ? 'Không tìm thấy hạng mục sửa chữa phù hợp bộ lọc.' : 'Dự án chưa có hạng mục sửa chữa.'} columns={[
          {key: 'item', header: 'Hạng mục', mobilePrimary: true, render: row => repairDisplayName(row.item)},
          {key: 'id', header: 'Mã', render: row => <ShortId value={row.item.id} label="mã hạng mục" disambiguate/>},
          {key: 'status', header: 'Trạng thái chính thức', render: row => <StatusPill tone={row.item.state === 'Confirmed' ? 'ok' : row.item.state === 'CorrectionRequired' ? 'issue' : 'wait'}>{repairStatusLabel(row.item)}</StatusPill>},
          {key: 'owner', header: 'Bàn giao xử lý', render: row => {
            const handoff = repairOwnerHandoff(row.item);
            return <span><strong>{handoff.owner}</strong></span>;
          }},
          {key: 'next', header: 'Bước tiếp theo', render: row => repairNextStep(row.item)},
          {key: 'open', header: 'Thao tác', render: row => <a className="secondary" href={href(row.pack, row.item.id)}>Mở hạng mục</a>},
        ]}/>}
    </section>
    </>}
  </div>;
}

export function PmRepairItem({project, pack, item, backHref, taskHref}: {
  project: string; pack: string; item: string; backHref: string; taskHref: (task: string) => string;
}) {
  const state = useResource('pm-repair-item/' + item, signal => readPmRepairItem(project, pack, item, signal));
  const [retained, setRetained] = useState<typeof state.data>();
  if (state.data && retained !== state.data) setRetained(state.data);
  const current = state.data ?? (!state.error ? retained : undefined);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'operations' | 'safety' | 'supervisor'>('overview');
  const fastTrack = Boolean(current && isFastTrackMode(current));
  const effectiveTab = activeTab === 'supervisor' && !fastTrack ? 'overview' : activeTab;
  const shouldLoadHistory = Boolean(current && (current.state !== 'AwaitingApproval' || current.currentBinding?.taskId || historyExpanded));
  const historyState = useResource(
    shouldLoadHistory && current ? `pm-repair-history/${project}/${pack}/${item}/${current.version}` : `pm-repair-history-idle/${item}`,
    signal => (shouldLoadHistory && current ? readRepairHistory(project, pack, item, signal) : Promise.resolve(undefined as never)),
  );
  const itemTabs: Array<{id: 'overview' | 'operations' | 'safety' | 'supervisor'; label: string}> = [
    {id: 'overview', label: 'Tổng quan & Thi công'},
    {id: 'operations', label: 'Vận hành & Kế hoạch'},
    {id: 'safety', label: 'An toàn tạm thời'},
    ...(fastTrack ? [{id: 'supervisor' as const, label: 'Giám sát cảnh báo'}] : []),
  ];
  return <div className="stack pmReview">
    <a className="supBack" href={backHref}><ArrowLeft size={16} aria-hidden="true"/> Sửa chữa</a>
    <PageHeader title={current ? repairDisplayName(current) : 'Hạng mục sửa chữa'}
      actions={current && <StatusPill tone={current.state === 'Confirmed' ? 'ok' : current.state === 'CorrectionRequired' ? 'issue' : 'wait'}>{repairStatusLabel(current)}</StatusPill>}/>
    {!current && <ResourceState state={state} loading="Đang tải hạng mục sửa chữa…"/>}
    {current && <>
      <TabBar items={itemTabs} active={effectiveTab} ariaLabel="Chi tiết hạng mục sửa chữa" onChange={setActiveTab}/>
      {effectiveTab === 'overview' && <>
        <RepairHandoffCard project={project} item={current} taskHref={taskHref}/>
        <NormalRepairAssignForm project={project} pack={pack} item={current} onAssigned={state.retry} taskHref={taskHref}/>
        {shouldLoadHistory ? (
          <RepairMediaAndHistoryPanel project={project} pack={pack} itemId={item} historyState={historyState}/>
        ) : (
          <section className="card pmReviewCard">
            <div className="pmReviewControls">
              <button type="button" className="secondary" onClick={() => setHistoryExpanded(true)}>
                Xem lịch sử &amp; minh chứng
              </button>
            </div>
          </section>
        )}
      </>}
      {effectiveTab === 'operations' && (
        <PmRepairOperationsTab
          project={project}
          pack={pack}
          item={current}
          onChanged={() => {
            state.retry();
            if (shouldLoadHistory) historyState.retry();
          }}
        />
      )}
      {effectiveTab === 'safety' && (
        <PmRepairSafetyTab
          project={project}
          pack={pack}
          item={current}
          onChanged={() => {
            state.retry();
            if (shouldLoadHistory) historyState.retry();
          }}
        />
      )}
      {effectiveTab === 'supervisor' && fastTrack && (
        <PmNotificationSupervisorTab project={project} pack={pack} item={current}/>
      )}
    </>}
  </div>;
}

export function PmRepairTask({scope, query, claimId, itemHref, changeQuery, claimHref, listHref}: {
  scope: RepairTaskScope; query: string; claimId?: string; itemHref: string;
  changeQuery: (query: string) => void; claimHref: (id: string) => string; listHref: string;
}) {
  const {projectId, packageId, itemId, taskId} = scope;
  const official = useResource('pm-repair-official/' + projectId + '/' + packageId + '/' + itemId,
    signal => readPmRepairItem(projectId, packageId, itemId, signal));
  const [previousOfficial, setPreviousOfficial] = useState<typeof official.data>();
  if (official.data && previousOfficial !== official.data) setPreviousOfficial(official.data);
  const item = official.data ?? (!official.error ? previousOfficial : undefined);
  const historyState = useResource(
    item ? `pm-repair-task-history/${projectId}/${packageId}/${itemId}/${item.version}` : `pm-repair-task-history-idle/${itemId}`,
    signal => (item ? readRepairHistory(projectId, packageId, itemId, signal) : Promise.resolve(undefined as never)),
  );
  const params = new URLSearchParams(query);
  const tab = params.get('tab') === 'late-claims' ? 'late-claims' : 'task';
  const afterId = params.get('afterId') ?? '';
  const authorizedScope = item?.currentBinding?.taskId === taskId;

  function refreshAll() {
    official.retry();
    historyState.retry();
  }

  if (claimId && authorizedScope) return <div className="stack pmReview">
    <section className="card pmReviewCard" aria-label="Tiến độ sửa chữa">
      <div className="pmReviewControls">
        <strong>Trạng thái sửa chữa chính thức</strong> <StatusPill>{repairStatusLabel(item)}</StatusPill>
      </div>
    </section>
    <PmLateClaimDetail scope={scope} id={claimId} backHref={listHref} onChange={official.retry}/>
  </div>;

  return <div className="stack pmReview">
    <a className="supBack" href={itemHref}><ArrowLeft size={16} aria-hidden="true"/> Hạng mục sửa chữa</a>
    <PageHeader title="Chi tiết nhiệm vụ" subtitle={item && repairDisplayName(item)}
      actions={item && <StatusPill tone={item.state === 'Confirmed' ? 'ok' : item.state === 'CorrectionRequired' ? 'issue' : 'wait'}>{repairStatusLabel(item)}</StatusPill>}/>
    <ResourceState state={official} loading="Đang tải nhiệm vụ sửa chữa…"/>
    {item && !authorizedScope && <EmptyState title="Nhiệm vụ không thuộc liên kết hiện tại của hạng mục."/>}
    {authorizedScope && <>
      <TabBar items={[{id: 'task', label: 'Tổng quan'}, {id: 'late-claims', label: 'Hồ sơ khai báo muộn'}]}
        active={tab} ariaLabel="Nhiệm vụ sửa chữa" onChange={value => {
          if (value === 'task') params.delete('tab');
          else params.set('tab', value);
          changeQuery(params.toString());
        }}/>
      {tab === 'task' ? <>
        <RepairHandoffCard project={projectId} item={item}/>
        <section className="card pmReviewCard">
          <h2>Mã nhiệm vụ hiện trường</h2>
          <ShortId value={taskId} label="mã nhiệm vụ" disambiguate/>
        </section>
        <NormalRepairAttemptReviewForm
          project={projectId}
          pack={packageId}
          item={item}
          taskId={taskId}
          history={historyState.data}
          onReviewed={refreshAll}
        />
        <RepairMediaAndHistoryPanel project={projectId} pack={packageId} itemId={itemId} historyState={historyState}/>
      </> : <PmLateClaimList scope={scope} afterId={afterId} detailHref={claimHref}
        updateCursor={cursor => {
          if (cursor) params.set('afterId', cursor);
          else params.delete('afterId');
          changeQuery(params.toString());
        }}/>}
    </>}
  </div>;
}
