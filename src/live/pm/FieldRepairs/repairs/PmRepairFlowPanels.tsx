import {useMemo, useRef, useState, type FormEvent} from 'react';
import {pages, type ApiError} from '../../../core/http';
import {formatDateTime, roleLabel} from '../../../core/labels';
import {usePreviewConfig} from '../../../core/preview';
import {useResource} from '../../../core/resource';
import {workPackage} from '../../../Project/Project.api';
import {
  REPAIR_MEASUREMENT_TYPES,
  isNormalRepair,
  readTaskAssignees,
  repairNextStep,
  repairOwnerHandoff,
  repairPackagePath,
  type RepairAttemptReviewInput,
  type RepairAttemptReviewView,
  type RepairHistoryView,
  type RepairItem,
  type RepairItemAssignInput,
  type RepairTaskBindingView,
} from '../../../Repairs/repairs.api';
import {EvidenceDialog} from '../../../../components/EvidenceDialog/EvidenceDialog';
import {BeforeAfterSlider, type ComparePhoto} from '../../../shared/BeforeAfterSlider/BeforeAfterSlider';
import {ReadOnlyBanner, ShortId, StatusPill} from '../../../shared/RecordMeta/RecordMeta';
import {RecordPreview} from '../../../shared/RecordPreview/RecordPreview';
import {EmptyState, ResourceState} from '../../../shared/ResourceState/ResourceState';
import {isPmRowVersion, usePmCommand} from '../shared/usePmCommand';
import {pmRepairItemPath} from './lateClaims.api';

type CrewMember = {
  membershipId?: string;
  userId: string;
  displayName?: string;
  fullName?: string;
  role: string;
  status: string;
};

type DefectAnchor = {
  id: string;
  projectId: string;
  roadSectionVersionId?: string | null;
  version: string;
};

const NORMAL_STAGES = [
  {id: 'propose', label: 'PM đề xuất'},
  {id: 'approve', label: 'SUP duyệt phương án'},
  {id: 'assign', label: 'PM phân công Crew'},
  {id: 'execute', label: 'Crew thi công & nộp'},
  {id: 'review', label: 'PM xem xét'},
  {id: 'confirm', label: 'SUP xác nhận hoàn tất'},
] as const;

const PHOTO_LABELS: Record<string, string> = {
  BEFORE: 'Ảnh trước sửa chữa',
  AFTER: 'Ảnh sau sửa chữa',
  SAFETY: 'Ảnh kiểm tra an toàn',
};

const DECISION_LABELS: Record<string, string> = {
  APPROVED: 'Giám sát viên đã duyệt phương án',
  CONFIRMED: 'Giám sát viên đã xác nhận hoàn tất',
  RETURNED: 'Yêu cầu bổ sung hồ sơ',
  REJECTED: 'Đã trả lại hồ sơ',
  UNREPAIRED: 'Đính chính: Chưa sửa chữa',
  REPORTED_AWAITING_REVIEW: 'Đính chính: Đã báo cáo, chờ xét lại',
  ACCEPT: 'PM chấp nhận kết quả sửa chữa',
  SUPPLEMENT: 'PM yêu cầu đội sửa chữa bổ sung',
};

const PROVENANCE_LABELS: Record<string, string> = {
  SERVER_VERIFIED: 'Máy chủ xác minh thời điểm',
  DEVICE_ANCHORED: 'Đối chiếu neo thời gian thiết bị',
  ONLINE: 'Ghi nhận trực tuyến',
  OFFLINE_RECONCILED: 'Đối soát từ dữ liệu ngoại tuyến',
  UNCERTAIN: 'Thời điểm cần đối chiếu thêm',
};

const versionConflict = (error: ApiError) =>
  error.status === 409 && (error.code === 'concurrency_conflict' || error.code === 'invalid_state_transition');

function stageIndexFor(state: string): number {
  switch (state) {
    case 'AwaitingApproval': return 1;
    case 'ReadyToAssign': return 2;
    case 'Assigned':
    case 'InProgress':
    case 'CorrectionRequired': return 3;
    case 'Submitted': return 4;
    case 'Reviewed': return 5;
    case 'Confirmed': return 6;
    default: return 0;
  }
}

export function RepairHandoffCard({project, item, taskHref}: {
  project: string;
  item: RepairItem;
  taskHref?: (taskId: string) => string;
}) {
  const handoff = repairOwnerHandoff(item);
  const taskId = item.currentBinding?.taskId;
  const assignees = useResource(
    taskId ? `pm-repair-assignee/${project}/${taskId}` : `pm-repair-assignee/idle/${item.id}`,
    async signal => (taskId ? readTaskAssignees(project, [taskId], signal) : []),
  );
  const crewName = assignees.data?.[0]?.displayName || assignees.data?.[0]?.fullName || item.assigneeDisplayName || '';
  const currentStage = stageIndexFor(item.state);

  return <section className="card pmReviewCard" aria-label="Tiến độ và bàn giao sửa chữa">
    <div className="pmRepairHandoffHead">
      <div>
        <h2>Tiến độ &amp; Bàn giao xử lý</h2>
        <p>{handoff.summary}</p>
      </div>
      <StatusPill tone={handoff.tone}>{`Đang xử lý: ${handoff.owner}`}</StatusPill>
    </div>

    {isNormalRepair(item) && (
      <ol className="pmRepairStepper" aria-label="Các bước sửa chữa thường">
        {NORMAL_STAGES.map((stage, idx) => {
          const status = currentStage > idx ? 'done' : currentStage === idx ? 'current' : 'upcoming';
          return <li key={stage.id} className={`pmRepairStep is-${status}`}>
            <span className="pmRepairStepNum" aria-hidden="true">{idx + 1}</span>
            <span>{stage.label}</span>
          </li>;
        })}
      </ol>
    )}

    <dl className="pmReviewFacts">
      <div>
        <dt>Mã hạng mục</dt>
        <dd><ShortId value={item.id} label="mã hạng mục" disambiguate/></dd>
      </div>
      <div>
        <dt>Bước tiếp theo</dt>
        <dd>{repairNextStep(item)}</dd>
      </div>
      {crewName && (
        <div>
          <dt>Đội sửa chữa phụ trách</dt>
          <dd>{crewName}</dd>
        </div>
      )}
      {item.checklistVersion && (
        <div>
          <dt>Phiên bản checklist</dt>
          <dd>{item.checklistVersion}</dd>
        </div>
      )}
    </dl>

    {item.repairPlan && (
      <div className="pmRepairPlanBox">
        <strong>Phương án sửa chữa</strong>
        <p>{item.repairPlan}</p>
      </div>
    )}

    {taskId && taskHref && (
      <div className="pmReviewControls">
        <a className="primary" href={taskHref(taskId)}>Chi tiết nhiệm vụ</a>
      </div>
    )}
    {!taskId && item.state !== 'ReadyToAssign' && (
      <p>Chưa có nhiệm vụ sửa chữa đang gắn với hạng mục.</p>
    )}
  </section>;
}

async function readAssignSources(project: string, item: RepairItem, signal: AbortSignal) {
  const [members, defects, wp] = await Promise.all([
    pages<CrewMember>(`/projects/${encodeURIComponent(project)}/members?role=REPAIR_CREW`, signal),
    item.sourceContext?.defectVersion ? Promise.resolve([] as DefectAnchor[]) : pages<DefectAnchor>(`/projects/${encodeURIComponent(project)}/defects?pageSize=50`, signal).catch(() => [] as DefectAnchor[]),
    item.sourceContext?.routeVersionId ? Promise.resolve(null) : workPackage(project, signal).catch(() => null),
  ]);
  const crews = members.filter(member => member.status?.toUpperCase() === 'ACTIVE' && member.role?.toUpperCase() === 'REPAIR_CREW');
  const defectRow = defects.find(row => row.id === item.defectId);
  const defectVersion = item.sourceContext?.defectVersion || defectRow?.version || '';
  const routeVersionId = item.sourceContext?.routeVersionId
    || item.sourceContext?.scope?.routeVersionId
    || defectRow?.roadSectionVersionId
    || wp?.roadSections?.[0]?.currentVersionId
    || '';
  const segmentSetId = item.sourceContext?.scope?.segmentSetId ?? null;
  const layoutRevisionId = item.sourceContext?.scope?.layoutRevisionId ?? null;
  const slabId = item.sourceContext?.scope?.slabId ?? null;
  return {crews, defectVersion, routeVersionId, segmentSetId, layoutRevisionId, slabId};
}

export function NormalRepairAssignForm({project, pack, item, onAssigned, taskHref}: {
  project: string;
  pack: string;
  item: RepairItem;
  onAssigned: () => void;
  taskHref: (taskId: string) => string;
}) {
  const {capabilities} = usePreviewConfig();
  const [crewId, setCrewId] = useState('');
  const [measurementType, setMeasurementType] = useState('1');
  const [validation, setValidation] = useState('');
  const [binding, setBinding] = useState<RepairTaskBindingView>();
  const notice = useRef<HTMLParagraphElement>(null);

  const canAssignState = isNormalRepair(item) && item.state === 'ReadyToAssign' && !item.currentBinding?.taskId && isPmRowVersion(item.version);
  const sources = useResource(
    canAssignState && capabilities.assignNormalRepair ? `pm-repair-assign-src/${project}/${item.id}/${item.version}` : `pm-repair-assign-idle/${item.id}`,
    signal => (canAssignState && capabilities.assignNormalRepair ? readAssignSources(project, item, signal) : Promise.resolve(null)),
  );

  const command = usePmCommand<RepairTaskBindingView>(saved => {
    setBinding(saved);
    onAssigned();
    requestAnimationFrame(() => notice.current?.focus({preventScroll: true}));
  }, onAssigned, versionConflict);

  if (!canAssignState && !binding) return null;

  if (!capabilities.assignNormalRepair || command.denied) {
    return <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể phân công đội sửa chữa."/>;
  }

  const locked = command.busy || command.canReplay || Boolean(binding);
  const ready = Boolean(sources.data && sources.data.crews.length > 0 && sources.data.defectVersion && sources.data.routeVersionId);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !sources.data) return;
    const fields = new FormData(event.currentTarget);
    const dueRaw = String(fields.get('dueAt') ?? '').trim();
    const dueMs = dueRaw ? Date.parse(dueRaw + ':00+07:00') : NaN;
    const measurementScope = String(fields.get('measurementScope') ?? '').trim();
    const instructions = String(fields.get('instructions') ?? '').trim();
    const reason = String(fields.get('reason') ?? '').trim();
    const requiredMeasurementType = Number(measurementType);

    if (!crewId) {
      setValidation('Chọn đội sửa chữa phụ trách.');
      return;
    }
    if (!Number.isFinite(dueMs) || dueMs <= Date.now()) {
      setValidation('Hạn hoàn thành phải là thời điểm trong tương lai.');
      return;
    }
    if (!measurementScope || !reason) {
      setValidation('Nhập đủ phạm vi đo đạc và lý do phân công.');
      return;
    }
    if (!sources.data.defectVersion || !sources.data.routeVersionId) {
      setValidation('Thiếu phiên bản khiếm khuyết hoặc tuyến đường để phân công.');
      return;
    }

    setValidation('');
    const payload: RepairItemAssignInput = {
      task: {
        defectId: item.defectId,
        defectVersion: sources.data.defectVersion,
        surveyId: null,
        sourceKind: 'DEFECT',
        routeVersionId: sources.data.routeVersionId,
        segmentSetId: sources.data.segmentSetId,
        layoutRevisionId: sources.data.layoutRevisionId,
        slabId: sources.data.slabId,
        purpose: 'POST_REPAIR',
        requiredMeasurementType,
        measurementScope,
        instructions: instructions || null,
        assignedToUserId: crewId,
        dueAt: new Date(dueMs).toISOString(),
      },
      policyRevisionId: null,
      reason,
    };

    void command.send({
      path: `${repairPackagePath(project, pack)}/items/${encodeURIComponent(item.id)}/assign`,
      body: JSON.stringify(payload),
      version: item.version,
    });
  }

  return <form className="card pmReviewCard pmRepairProducingForm" aria-label="Phân công đội sửa chữa" onSubmit={submit}>
    <h2>Phân công đội sửa chữa</h2>
    <p>Phương án đã được Giám sát viên phê duyệt. Giao nhiệm vụ cho đội hiện trường để bắt đầu thi công.</p>
    {!binding && <ResourceState state={sources} loading="Đang tải danh sách đội sửa chữa và phạm vi tuyến…"/>}
    {sources.data && sources.data.crews.length === 0 && (
      <EmptyState title="Chưa có đội sửa chữa đang hoạt động trong dự án."/>
    )}
    <fieldset disabled={locked || !ready}>
      <div className="pmRepairProducingGrid">
        <label>Đội sửa chữa
          <select aria-label="Đội sửa chữa" required value={crewId} onChange={event => setCrewId(event.target.value)}>
            <option value="">Chọn đội sửa chữa</option>
            {sources.data?.crews.map(member => (
              <option key={member.userId} value={member.userId}>
                {member.displayName || member.fullName || 'Đội sửa chữa'}
              </option>
            ))}
          </select>
        </label>
        <label>Hạn hoàn thành (Việt Nam)
          <input name="dueAt" type="datetime-local" required/>
        </label>
        <label>Loại đo bắt buộc
          <select aria-label="Loại đo bắt buộc" value={measurementType} onChange={event => setMeasurementType(event.target.value)}>
            {REPAIR_MEASUREMENT_TYPES.map(opt => (
              <option key={opt.code} value={String(opt.code)}>{opt.label}</option>
            ))}
          </select>
        </label>
      </div>
      <label>Phạm vi đo đạc
        <input name="measurementScope" required maxLength={500} defaultValue={item.locationLabel || item.stationLabel || 'Toàn bộ phạm vi khiếm khuyết đã duyệt'}/>
      </label>
      <label>Hướng dẫn hiện trường
        <textarea name="instructions" rows={2} maxLength={1000} placeholder="Ghi chú an toàn và yêu cầu ảnh trước/sau sửa chữa"/>
      </label>
      <label>Lý do phân công
        <textarea name="reason" required rows={2} maxLength={2000} placeholder="Nêu căn cứ giao nhiệm vụ sửa chữa"/>
      </label>
    </fieldset>
    {validation && <p role="alert">{validation}</p>}
    {command.error && <p role="alert">{command.error}</p>}
    {binding && (
      <div className="pmRepairProducingResult">
        <p role="status" ref={notice} tabIndex={-1}>Đã phân công đội sửa chữa thành công.</p>
        <a className="secondary" href={taskHref(binding.taskId)}>Mở chi tiết nhiệm vụ</a>
      </div>
    )}
    <div className="pmReviewControls">
      {!binding && !command.canReplay && (
        <button className="primary" type="submit" disabled={locked || !ready}>
          {command.busy ? 'Đang phân công…' : 'Xác nhận phân công'}
        </button>
      )}
      {command.canReplay && (
        <button className="primary" type="button" disabled={command.busy} onClick={() => void command.send()}>
          Gửi lại cùng yêu cầu
        </button>
      )}
    </div>
  </form>;
}

export function NormalRepairAttemptReviewForm({project, pack, item, taskId, history, onReviewed}: {
  project: string;
  pack: string;
  item: RepairItem;
  taskId: string;
  history?: RepairHistoryView;
  onReviewed: () => void;
}) {
  const {capabilities} = usePreviewConfig();
  const [decision, setDecision] = useState<'ACCEPT' | 'SUPPLEMENT' | ''>('');
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');
  const [saved, setSaved] = useState<RepairAttemptReviewView>();
  const notice = useRef<HTMLParagraphElement>(null);

  const effectiveSubmissionId = useMemo(() => {
    const intakes = history?.intakeSubmissions ?? [];
    const matching = intakes.filter(row => row.taskId === taskId);
    const active = matching.find(row => row.effective) ?? matching.at(-1);
    return active?.submissionId ?? '';
  }, [history, taskId]);

  const command = usePmCommand<RepairAttemptReviewView>(result => {
    setSaved(result);
    onReviewed();
    requestAnimationFrame(() => notice.current?.focus({preventScroll: true}));
  }, onReviewed, versionConflict);

  const canReviewState = item.state === 'Submitted' && item.currentBinding?.taskId === taskId && isPmRowVersion(item.version);
  if (!canReviewState && !saved) return null;

  if (!capabilities.reviewNormalRepair || command.denied) {
    return <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể xem xét kết quả sửa chữa."/>;
  }

  const locked = command.busy || command.canReplay || Boolean(saved);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (!effectiveSubmissionId) {
      setValidation('Chưa xác định được lượt nộp hiện hành của đội sửa chữa.');
      return;
    }
    if (!decision || !reason.trim()) {
      setValidation('Chọn quyết định xem xét và nhập lý do.');
      return;
    }
    setValidation('');
    const payload: RepairAttemptReviewInput = {
      fieldSubmissionId: effectiveSubmissionId,
      decision,
      reason: reason.trim(),
    };
    void command.send({
      path: `${pmRepairItemPath(project, pack, item.id)}/tasks/${encodeURIComponent(taskId)}/attempts/reviews`,
      body: JSON.stringify(payload),
      version: item.version,
    });
  }

  return <form className="card pmReviewCard pmReviewForm" aria-label="PM xem xét kết quả sửa chữa" onSubmit={submit}>
    <h2>PM xem xét kết quả sửa chữa</h2>
    <p>Đối chiếu ảnh Trước/Sau và kết quả thi công của Đội sửa chữa trước khi bàn giao Giám sát viên nghiệm thu.</p>
    {!effectiveSubmissionId && !saved && (
      <p role="status">Đang đối chiếu lượt nộp hợp lệ từ lịch sử nhiệm vụ…</p>
    )}
    <label>Quyết định xem xét
      <select value={decision} required disabled={locked || !effectiveSubmissionId} onChange={event => setDecision(event.target.value as 'ACCEPT' | 'SUPPLEMENT' | '')}>
        <option value="">Chọn quyết định</option>
        <option value="ACCEPT">Chấp nhận kết quả · Chuyển Giám sát viên nghiệm thu</option>
        <option value="SUPPLEMENT">Yêu cầu đội sửa chữa bổ sung</option>
      </select>
    </label>
    <label>Nhận xét &amp; Lý do
      <textarea value={reason} required disabled={locked || !effectiveSubmissionId} rows={3} maxLength={2000}
        placeholder="Nêu đánh giá chất lượng thi công, ảnh minh chứng hoặc yêu cầu bổ sung"
        onChange={event => setReason(event.target.value)}/>
    </label>
    {validation && <p role="alert">{validation}</p>}
    {command.error && <p role="alert">{command.error}</p>}
    <div className="pmReviewControls pmReviewDecisionActions">
      {saved ? (
        <p ref={notice} className="pmReviewFeedback" role="status" tabIndex={-1}>
          {saved.decision === 'ACCEPT'
            ? 'Đã chấp nhận kết quả sửa chữa và chuyển Giám sát viên nghiệm thu.'
            : 'Đã gửi yêu cầu bổ sung tới Đội sửa chữa.'}
        </p>
      ) : (
        <button className="primary" type="submit" disabled={locked || !effectiveSubmissionId || !decision || !reason.trim()}>
          {command.busy ? 'Đang gửi…' : 'Xác nhận xem xét'}
        </button>
      )}
      {command.canReplay && (
        <button className="secondary" type="button" disabled={command.busy} onClick={() => void command.send()}>
          Gửi lại cùng yêu cầu
        </button>
      )}
    </div>
  </form>;
}

function RepairEvidenceCard({url, label, capturedAt}: {url: string; label: string; capturedAt?: string | null}) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  return <div className="pmLateClaimPhoto" ref={card} tabIndex={-1} role="group" aria-label={label}>
    <RecordPreview key={attempt} kind="repair" compact src={url} alt={label} onImageError={() => setFailed(true)}/>
    <strong>{label}</strong>
    {capturedAt && <span className="pmReviewNumber">{formatDateTime(capturedAt)}</span>}
    {failed ? (
      <button className="secondary" type="button" onClick={() => {
        card.current?.focus({preventScroll: true});
        setFailed(false);
        setAttempt(value => value + 1);
      }}>Tải lại ảnh</button>
    ) : (
      <a href={url} target="_blank" rel="noreferrer">Mở ảnh gốc</a>
    )}
  </div>;
}

export function RepairMediaAndHistoryPanel({project, pack, itemId, historyState}: {
  project: string;
  pack: string;
  itemId: string;
  historyState: ReturnType<typeof useResource<RepairHistoryView>>;
}) {
  const [lightbox, setLightbox] = useState<ComparePhoto | null>(null);
  const history = historyState.data;
  const timeline = useMemo(() => {
    if (!history) return [];
    const entries: Array<{key: string; at: string; title: string; role?: string; detail?: string}> = [];
    for (const d of history.decisions ?? []) {
      entries.push({
        key: 'dec-' + d.id,
        at: d.at,
        title: DECISION_LABELS[d.result] ?? 'Quyết định hạng mục',
        role: roleLabel(d.role),
        detail: d.reason || d.basis?.text,
      });
    }
    for (const r of history.attemptReviews ?? []) {
      entries.push({
        key: 'rev-' + r.id,
        at: r.at,
        title: DECISION_LABELS[r.decision] ?? 'Xem xét lượt nộp',
        role: roleLabel(r.role),
        detail: r.reason,
      });
    }
    for (const req of history.reviewRequests ?? []) {
      entries.push({
        key: 'req-' + req.id,
        at: req.at,
        title: 'Yêu cầu xem xét lại',
        role: roleLabel(req.role),
        detail: req.reason,
      });
    }
    for (const a of history.attempts ?? []) {
      entries.push({
        key: 'att-' + a.id,
        at: a.serverReceivedAt,
        title: a.performed === false ? 'Báo cáo chưa thể thi công' : 'Đội sửa chữa nộp kết quả thi công',
        role: 'Đội sửa chữa',
        detail: a.unperformedReason || (a.timeProvenance ? PROVENANCE_LABELS[a.timeProvenance] : undefined),
      });
    }
    return entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }, [history]);

  const attempts = history?.attempts ?? [];

  if (historyState.error && historyState.statusCode === 404) {
    return null;
  }

  return <>
    <section className="card pmReviewCard" aria-label="Kết quả thi công và hình ảnh">
      <h2>Kết quả thi công &amp; Hình ảnh minh chứng</h2>
      <ResourceState state={historyState} loading="Đang tải kết quả và hình ảnh sửa chữa…"/>
      {history && attempts.length === 0 && (
        <EmptyState title="Chưa có lượt nộp kết quả sửa chữa từ đội hiện trường."/>
      )}
      {attempts.map((attempt, index) => {
        const photos = (attempt.evidence ?? []).map(ev => {
          const purpose = ev.purpose.toUpperCase();
          return {
            fileId: ev.fileId,
            purpose,
            url: `/api/v1${pmRepairItemPath(project, pack, itemId)}/source-tasks/${encodeURIComponent(attempt.taskId)}/evidence/${encodeURIComponent(ev.fileId)}/content`,
            label: PHOTO_LABELS[purpose] ?? 'Ảnh minh chứng sửa chữa',
            capturedAt: ev.capturedAt,
          };
        });
        const before = photos.find(p => p.purpose === 'BEFORE');
        const after = photos.find(p => p.purpose === 'AFTER');
        return <article key={attempt.id} className="pmRepairAttemptBox">
          <h3>Lượt thi công {index + 1}</h3>
          <dl className="pmReviewFacts">
            {attempt.startedAt && <div><dt>Bắt đầu thi công</dt><dd className="pmReviewNumber">{formatDateTime(attempt.startedAt)}</dd></div>}
            {attempt.finishedAt && <div><dt>Hoàn tất thi công</dt><dd className="pmReviewNumber">{formatDateTime(attempt.finishedAt)}</dd></div>}
            <div><dt>Máy chủ tiếp nhận</dt><dd className="pmReviewNumber">{formatDateTime(attempt.serverReceivedAt)}</dd></div>
            {attempt.timeProvenance && <div><dt>Nguồn xác minh thời gian</dt><dd>{PROVENANCE_LABELS[attempt.timeProvenance] ?? 'Đã ghi nhận'}</dd></div>}
          </dl>
          {before && after && (
            <BeforeAfterSlider
              before={{src: before.url, label: before.label, capturedAt: before.capturedAt ?? undefined}}
              after={{src: after.url, label: after.label, capturedAt: after.capturedAt ?? undefined}}
              onOpen={photo => setLightbox(photo)}
            />
          )}
          {photos.length > 0 ? (
            <div className="pmReviewPhotos">
              {photos.map(photo => (
                <RepairEvidenceCard key={photo.fileId} url={photo.url} label={photo.label} capturedAt={photo.capturedAt}/>
              ))}
            </div>
          ) : (
            <p>Lượt nộp này chưa đính kèm ảnh minh chứng.</p>
          )}
        </article>;
      })}
    </section>

    <section className="card pmReviewCard" aria-label="Lịch sử hạng mục sửa chữa">
      <h2>Lịch sử xử lý &amp; Bàn giao</h2>
      {history && timeline.length === 0 && <EmptyState title="Chưa có sự kiện lịch sử nào được ghi nhận."/>}
      {timeline.length > 0 && (
        <ol className="pmReviewHistory">
          {timeline.map(entry => (
            <li key={entry.key}>
              <strong>{entry.title}</strong>
              {entry.role && <span> · {entry.role}</span>}
              <p className="pmReviewNumber">{formatDateTime(entry.at)}</p>
              {entry.detail && <p>{entry.detail}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
    {lightbox && (
      <EvidenceDialog
        title={lightbox.label}
        subtitle={lightbox.capturedAt ? formatDateTime(lightbox.capturedAt) : undefined}
        onClose={() => setLightbox(null)}
      >
        <img src={lightbox.src} alt={lightbox.label}/>
      </EvidenceDialog>
    )}
  </>;
}
