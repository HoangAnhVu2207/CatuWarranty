import {useEffect, useState, type FormEvent} from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileCheck2,
  RefreshCcw,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {defectName} from '../../../core/labels';
import {usePreviewConfig} from '../../../core/preview';
import {useResource} from '../../../core/resource';
import {formatShortId, ReadOnlyBanner} from '../../../shared/RecordMeta/RecordMeta';
import {usePmCommand} from '../shared/usePmCommand';
import {
  useProjectAllTasks,
  useProjectFieldObservations,
  useProjectRouteVersions,
  useProjectSegmentSets,
} from '../../shared/useProjectOptions';
import {
  FIELD_CREATE_PURPOSE_OPTIONS,
  FIELD_HANDOVER_STATE_OPTIONS,
  FIELD_IMPACT_ACTION_OPTIONS,
  FIELD_MEASUREMENT_TYPE_OPTIONS,
  FIELD_REUSE_SOURCE_KIND_OPTIONS,
  FIELD_REVIEW_DECISION_OPTIONS,
  FIELD_SOURCE_KIND_OPTIONS,
  assignFieldTaskCommand,
  cancelFieldTaskCommand,
  createFieldTaskCommand,
  decideFieldLocationImpactCommand,
  readFieldCreateOptions,
  readFieldCrewOptions,
  reassignFieldTaskCommand,
  reuseFieldEvidenceCommand,
  reviewFieldTaskCommand,
  type FieldEvidenceReuseSourceKind,
  type FieldHandoverInput,
  type FieldHandoverState,
  type FieldLocationImpactAction,
  type FieldMeasurementTypeCode,
  type FieldReviewDecision,
  type FieldTaskCreatePurpose,
  type FieldTaskSourceKind,
} from './field.api';
import {normalizeFieldStatus} from './field.labels';
import type {FieldTaskDetail, FieldTaskListItem} from './field.types';
import './FieldTaskActions.scss';

type ActionKind = 'assign' | 'reassign' | 'cancel' | 'review' | 'impact' | 'reuse';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_REGEX = /^[0-9a-f]{64}$/i;

const ACTION_SUCCESS_MESSAGES: Record<ActionKind, string> = {
  assign: 'Đã phân công đội hiện trường cho nhiệm vụ.',
  reassign: 'Đã phân công lại đội hiện trường.',
  cancel: 'Đã hủy nhiệm vụ hiện trường.',
  review: 'Đã ghi nhận kết quả duyệt đo đạc hiện trường.',
  impact: 'Đã áp dụng quyết định xử lý tác động vị trí.',
  reuse: 'Đã cấp phép tái sử dụng minh chứng cho nhiệm vụ.',
};

function parseUuidList(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map(item => item.trim())
    .filter(Boolean);
}

export interface FieldTaskActionsProps {
  projectId: string;
  task: FieldTaskDetail;
  onUpdated: () => void;
}

export function FieldTaskActions({projectId, task, onUpdated}: FieldTaskActionsProps) {
  const {capabilities} = usePreviewConfig();
  const canManage = Boolean(capabilities.manageFieldTasks);

  const [activeAction, setActiveAction] = useState<ActionKind | null>(null);
  const [validation, setValidation] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  // Assign / Reassign / Cancel fields
  const [assigneeId, setAssigneeId] = useState(task.assignedToUserId ?? '');
  const [actionReason, setActionReason] = useState('');

  // Optional handover fields (when task has firstStartOriginId)
  const [includeHandover, setIncludeHandover] = useState(Boolean(task.firstStartOriginId));
  const [handoverState, setHandoverState] = useState<FieldHandoverState>('NONE');
  const [handoverSummary, setHandoverSummary] = useState('');
  const [handoverSubmissionIds, setHandoverSubmissionIds] = useState(task.latestSubmissionId ?? '');

  // Review fields
  const [reviewSubmissionId, setReviewSubmissionId] = useState(task.latestSubmissionId ?? '');
  const [reviewDecision, setReviewDecision] = useState<FieldReviewDecision>('CONFIRM');
  const [reviewReason, setReviewReason] = useState('');

  // Location impact decision fields
  const [impactId, setImpactId] = useState('');
  const [impactAction, setImpactAction] = useState<FieldLocationImpactAction>('CONTINUE');
  const [impactAssigneeId, setImpactAssigneeId] = useState('');
  const [impactReason, setImpactReason] = useState('');

  // Evidence reuse fields
  const [reuseFileId, setReuseFileId] = useState('');
  const [reuseSourceEvidenceId, setReuseSourceEvidenceId] = useState('');
  const [reuseSourceKind, setReuseSourceKind] = useState<FieldEvidenceReuseSourceKind>('REPORTER');
  const [reuseChecksum, setReuseChecksum] = useState('');
  const [reuseReason, setReuseReason] = useState('');

  useEffect(() => {
    if (task.latestSubmissionId && !reviewSubmissionId) {
      setReviewSubmissionId(task.latestSubmissionId);
    }
    if (task.latestSubmissionId && !handoverSubmissionIds) {
      setHandoverSubmissionIds(task.latestSubmissionId);
    }
  }, [task.latestSubmissionId, reviewSubmissionId, handoverSubmissionIds]);

  const needsCrew =
    canManage &&
    (activeAction === 'assign' ||
      activeAction === 'reassign' ||
      (activeAction === 'impact' && impactAction === 'REASSIGN'));

  const crewResource = useResource(
    needsCrew ? `pm-field-crew:${projectId}` : `pm-field-crew:idle:${projectId}`,
    async signal => (needsCrew ? readFieldCrewOptions(projectId, signal) : []),
  );
  const crewOptions = crewResource.data ?? [];

  const command = usePmCommand<unknown>(
    () => {
      if (activeAction) {
        setStatusMessage(ACTION_SUCCESS_MESSAGES[activeAction]);
      } else {
        setStatusMessage('Đã cập nhật nhiệm vụ hiện trường.');
      }
      setValidation('');
      setActiveAction(null);
      setActionReason('');
      setReviewReason('');
      setImpactReason('');
      setReuseReason('');
      onUpdated();
    },
    () => {
      // Reload latest task version on 409/412 conflict while preserving all user inputs.
      onUpdated();
    },
  );

  const canonicalStatus = normalizeFieldStatus(task.status);
  const isTerminal = canonicalStatus === 'Completed' || canonicalStatus === 'Cancelled';
  const locked = command.busy || command.canReplay;
  const hasStartOrigin = Boolean(task.firstStartOriginId?.trim());

  function openAction(kind: ActionKind) {
    command.reset();
    setValidation('');
    setStatusMessage('');
    if (activeAction === kind) {
      setActiveAction(null);
      return;
    }
    if (kind === 'assign' || kind === 'reassign') {
      setIncludeHandover(hasStartOrigin && kind === 'assign');
    } else if (kind === 'cancel') {
      setIncludeHandover(hasStartOrigin);
    }
    if (kind === 'review' && task.latestSubmissionId && !reviewSubmissionId) {
      setReviewSubmissionId(task.latestSubmissionId);
    }
    setActiveAction(kind);
  }

  function buildHandoverIfNeeded(
    required: boolean,
    recipientUserId: string | null,
  ): {handover?: FieldHandoverInput; error?: string} {
    if (!hasStartOrigin || !task.firstStartOriginId) return {};
    if (!required && !includeHandover) return {};
    const summary = handoverSummary.trim();
    if (!summary) {
      return {error: 'Vui lòng nhập tóm tắt bàn giao cho phần đã thực hiện.'};
    }
    const subIds = parseUuidList(handoverSubmissionIds);
    if (subIds.some(id => !UUID_REGEX.test(id))) {
      return {error: 'Danh sách mã lượt nộp bàn giao chứa định dạng không hợp lệ.'};
    }
    if (handoverState === 'CAPTURED_INTAKE' && subIds.length === 0) {
      return {error: 'Cần cung cấp ít nhất một mã lượt nộp khi đã thu thập dữ liệu đo đạc.'};
    }
    return {
      handover: {
        performedPortionState: handoverState,
        summary,
        startOriginId: task.firstStartOriginId.trim(),
        submissionIds: subIds,
        recipientUserId,
      },
    };
  }

  function handleAssignOrReassign(event: FormEvent<HTMLFormElement>, mode: 'assign' | 'reassign') {
    event.preventDefault();
    setValidation('');
    setStatusMessage('');
    const targetCrew = assigneeId.trim();
    const reason = actionReason.trim();
    if (!UUID_REGEX.test(targetCrew)) {
      setValidation('Vui lòng chọn đội phụ trách hợp lệ.');
      return;
    }
    if (!reason) {
      setValidation('Vui lòng nhập lý do phân công.');
      return;
    }
    const handoverRes = buildHandoverIfNeeded(mode === 'assign' && hasStartOrigin, targetCrew);
    if (handoverRes.error) {
      setValidation(handoverRes.error);
      return;
    }
    const cmd =
      mode === 'assign'
        ? assignFieldTaskCommand(
            projectId,
            task.id,
            {reason, assignedToUserId: targetCrew, handover: handoverRes.handover},
            task.version,
          )
        : reassignFieldTaskCommand(
            projectId,
            task.id,
            {reason, assignedToUserId: targetCrew, handover: handoverRes.handover},
            task.version,
          );
    void command.send(cmd);
  }

  function handleCancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    setStatusMessage('');
    const reason = actionReason.trim();
    if (!reason) {
      setValidation('Vui lòng nhập lý do hủy nhiệm vụ.');
      return;
    }
    const handoverRes = buildHandoverIfNeeded(hasStartOrigin, null);
    if (handoverRes.error) {
      setValidation(handoverRes.error);
      return;
    }
    void command.send(
      cancelFieldTaskCommand(projectId, task.id, {reason, handover: handoverRes.handover}, task.version),
    );
  }

  function handleReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    setStatusMessage('');
    const subId = reviewSubmissionId.trim();
    const reason = reviewReason.trim();
    if (!UUID_REGEX.test(subId)) {
      setValidation('Vui lòng nhập mã lượt nộp hợp lệ để duyệt.');
      return;
    }
    if (!reason) {
      setValidation('Vui lòng nhập nhận xét hoặc lý do duyệt.');
      return;
    }
    void command.send(
      reviewFieldTaskCommand(
        projectId,
        task.id,
        {submissionId: subId, decision: reviewDecision, reason},
        task.version,
      ),
    );
  }

  function handleLocationImpact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    setStatusMessage('');
    const cleanImpactId = impactId.trim();
    const reason = impactReason.trim();
    if (!UUID_REGEX.test(cleanImpactId)) {
      setValidation('Vui lòng nhập mã tác động vị trí hợp lệ.');
      return;
    }
    if (!reason) {
      setValidation('Vui lòng nhập lý do quyết định tác động vị trí.');
      return;
    }
    let nextAssignee: string | null | undefined;
    let handover: FieldHandoverInput | undefined;
    if (impactAction === 'REASSIGN') {
      const targetCrew = impactAssigneeId.trim();
      if (!UUID_REGEX.test(targetCrew)) {
        setValidation('Vui lòng chọn đội phụ trách mới khi phân công lại.');
        return;
      }
      nextAssignee = targetCrew;
      const handoverRes = buildHandoverIfNeeded(hasStartOrigin, targetCrew);
      if (handoverRes.error) {
        setValidation(handoverRes.error);
        return;
      }
      handover = handoverRes.handover;
    } else if (impactAction === 'STOP') {
      const handoverRes = buildHandoverIfNeeded(hasStartOrigin, null);
      if (handoverRes.error) {
        setValidation(handoverRes.error);
        return;
      }
      handover = handoverRes.handover;
    }
    void command.send(
      decideFieldLocationImpactCommand(
        projectId,
        task.id,
        {
          impactId: cleanImpactId,
          action: impactAction,
          reason,
          assignedToUserId: nextAssignee,
          handover,
        },
        task.version,
      ),
    );
  }

  function handleEvidenceReuse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    setStatusMessage('');
    const fileId = reuseFileId.trim();
    const sourceEvidenceId = reuseSourceEvidenceId.trim();
    const checksum = reuseChecksum.trim().toLowerCase();
    const reason = reuseReason.trim();
    if (!UUID_REGEX.test(fileId) || !UUID_REGEX.test(sourceEvidenceId)) {
      setValidation('Vui lòng nhập đầy đủ mã tệp và mã minh chứng nguồn hợp lệ.');
      return;
    }
    if (!SHA256_REGEX.test(checksum)) {
      setValidation('Mã kiểm tra toàn vẹn tệp (SHA-256) phải gồm đúng 64 ký tự hệ thập lục phân.');
      return;
    }
    if (!reason) {
      setValidation('Vui lòng nhập lý do tái sử dụng minh chứng.');
      return;
    }
    void command.send(
      reuseFieldEvidenceCommand(
        projectId,
        task.id,
        {
          fileId,
          sourceEvidenceId,
          sourceKind: reuseSourceKind,
          expectedChecksum: checksum,
          reason,
        },
        task.version,
      ),
    );
  }

  const renderHandoverFields = (required: boolean) => {
    if (!hasStartOrigin) return null;
    return (
      <div className="pmFieldHandoverBox">
        <div className="pmFieldHandoverHead">
          <strong>Bàn giao phần đã thực hiện</strong>
          {!required && (
            <label className="inlineControl pmFieldCheckInline">
              <input
                type="checkbox"
                checked={includeHandover}
                onChange={e => setIncludeHandover(e.target.checked)}
              />
              <span>Kèm thông tin bàn giao</span>
            </label>
          )}
        </div>
        {(required || includeHandover) && (
          <div className="pmFieldActionGrid">
            <label>
              Tình trạng phần đã thực hiện
              <select
                value={handoverState}
                onChange={e => setHandoverState(e.target.value as FieldHandoverState)}
              >
                {FIELD_HANDOVER_STATE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Mã lượt nộp liên quan (nếu có)
              <input
                type="text"
                value={handoverSubmissionIds}
                onChange={e => setHandoverSubmissionIds(e.target.value)}
                placeholder="Nhập một hoặc nhiều mã lượt nộp, cách nhau bằng dấu phẩy"
              />
            </label>
            <label className="pmFieldFullSpan">
              Tóm tắt bàn giao
              <textarea
                rows={2}
                maxLength={2000}
                required={required || includeHandover}
                value={handoverSummary}
                onChange={e => setHandoverSummary(e.target.value)}
                placeholder="Mô tả tiến độ đã đo đạc và phạm vi cần bàn giao…"
              />
            </label>
          </div>
        )}
      </div>
    );
  };

  const crewLoading = needsCrew && crewResource.data === undefined && !crewResource.error;

  const renderCrewPicker = (
    labelText: string,
    value: string,
    onChange: (next: string) => void,
    inputId: string,
  ) => (
    <div className="pmFieldCrewField">
      {crewLoading ? (
        <label htmlFor={inputId}>
          {labelText}
          <select id={inputId} value="" disabled aria-busy="true">
            <option value="">Đang tải danh sách đội hiện trường…</option>
          </select>
        </label>
      ) : crewOptions.length > 0 ? (
        <label htmlFor={inputId}>
          {labelText}
          <select id={inputId} value={value} onChange={e => onChange(e.target.value)} required>
            <option value="">Chọn đội hiện trường</option>
            {crewOptions.map(member => (
              <option key={member.userId} value={member.userId}>
                {member.displayName} (#{formatShortId(member.userId)})
              </option>
            ))}
          </select>
        </label>
      ) : (
        <label htmlFor={inputId}>
          {labelText}
          <input
            id={inputId}
            type="text"
            required
            value={value}
            onChange={e => onChange(e.target.value)}
            placeholder="Nhập mã định danh người phụ trách đội hiện trường"
          />
        </label>
      )}
    </div>
  );

  return (
    <section className="fieldDetailCard pmFieldActionsCard" aria-label="Điều hành nhiệm vụ hiện trường">
      <div className="pmFieldActionsHeader">
        <div>
          <h2>Điều hành nhiệm vụ</h2>
          <p className="fieldDetailMuted">
            Phân công đội, duyệt kết quả đo đạc, xử lý tác động vị trí và cấp phép tái sử dụng minh chứng.
          </p>
        </div>
      </div>

      {(!canManage || command.denied) && (
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem chi tiết nhiệm vụ hiện trường. Các thao tác điều hành đã được khóa." />
      )}

      {canManage && !command.denied && (
        <>
          <div className="pmFieldActionButtons" role="toolbar" aria-label="Thao tác nghiệp vụ nhiệm vụ hiện trường">
            <button
              type="button"
              className={activeAction === 'assign' ? 'primary' : 'secondary'}
              disabled={locked || isTerminal}
              aria-expanded={activeAction === 'assign'}
              onClick={() => openAction('assign')}
            >
              <UserPlus size={15} aria-hidden="true" />
              <span>Phân công đội</span>
            </button>

            <button
              type="button"
              className={activeAction === 'reassign' ? 'primary' : 'secondary'}
              disabled={locked || isTerminal}
              aria-expanded={activeAction === 'reassign'}
              onClick={() => openAction('reassign')}
            >
              <RefreshCcw size={15} aria-hidden="true" />
              <span>Phân công lại</span>
            </button>

            <button
              type="button"
              className={activeAction === 'review' ? 'primary' : 'secondary'}
              disabled={locked || isTerminal}
              aria-expanded={activeAction === 'review'}
              onClick={() => openAction('review')}
            >
              <ClipboardCheck size={15} aria-hidden="true" />
              <span>Duyệt kết quả đo đạc</span>
            </button>

            <button
              type="button"
              className={activeAction === 'impact' ? 'primary' : 'secondary'}
              disabled={locked || isTerminal}
              aria-expanded={activeAction === 'impact'}
              onClick={() => openAction('impact')}
            >
              <Compass size={15} aria-hidden="true" />
              <span>Quyết định tác động vị trí</span>
            </button>

            <button
              type="button"
              className={activeAction === 'reuse' ? 'primary' : 'secondary'}
              disabled={locked || isTerminal}
              aria-expanded={activeAction === 'reuse'}
              onClick={() => openAction('reuse')}
            >
              <FileCheck2 size={15} aria-hidden="true" />
              <span>Tái sử dụng minh chứng</span>
            </button>

            <button
              type="button"
              className={activeAction === 'cancel' ? 'primary' : 'secondary'}
              disabled={locked || isTerminal}
              aria-expanded={activeAction === 'cancel'}
              onClick={() => openAction('cancel')}
            >
              <XCircle size={15} aria-hidden="true" />
              <span>Hủy nhiệm vụ</span>
            </button>
          </div>

          {isTerminal && (
            <p className="fieldDetailMuted">
              Nhiệm vụ đã ở trạng thái kết thúc nên các thao tác cập nhật không còn khả dụng.
            </p>
          )}

          {(activeAction === 'assign' || activeAction === 'reassign') && (
            <form
              className="pmFieldActionForm"
              onSubmit={e => handleAssignOrReassign(e, activeAction)}
            >
              <fieldset disabled={locked}>
                <legend>
                  {activeAction === 'assign' ? 'Phân công đội hiện trường' : 'Phân công lại đội hiện trường'}
                </legend>
                <div className="pmFieldActionGrid">
                  {renderCrewPicker('Đội phụ trách', assigneeId, setAssigneeId, 'pm-field-assignee')}
                  <label className="pmFieldFullSpan">
                    Lý do {activeAction === 'assign' ? 'phân công' : 'phân công lại'}
                    <textarea
                      rows={2}
                      maxLength={2000}
                      required
                      value={actionReason}
                      onChange={e => setActionReason(e.target.value)}
                      placeholder="Nêu rõ căn cứ điều phối đội hiện trường…"
                    />
                  </label>
                </div>
                {renderHandoverFields(activeAction === 'assign')}
                <div className="pmFieldActionSubmitRow">
                  <button
                    type="button"
                    className="secondary"
                    disabled={locked}
                    onClick={() => {
                      command.reset();
                      setValidation('');
                      setActiveAction(null);
                    }}
                  >
                    Đóng
                  </button>
                  <button type="submit" className="primary" disabled={locked}>
                    {activeAction === 'assign' ? 'Xác nhận phân công' : 'Xác nhận phân công lại'}
                  </button>
                </div>
              </fieldset>
            </form>
          )}

          {activeAction === 'cancel' && (
            <form className="pmFieldActionForm" onSubmit={handleCancel}>
              <fieldset disabled={locked}>
                <legend>Hủy nhiệm vụ hiện trường</legend>
                <div className="pmFieldActionGrid">
                  <label className="pmFieldFullSpan">
                    Lý do hủy nhiệm vụ
                    <textarea
                      rows={2}
                      maxLength={2000}
                      required
                      value={actionReason}
                      onChange={e => setActionReason(e.target.value)}
                      placeholder="Ghi rõ lý do dừng và hủy nhiệm vụ này…"
                    />
                  </label>
                </div>
                {renderHandoverFields(true)}
                <div className="pmFieldActionSubmitRow">
                  <button
                    type="button"
                    className="secondary"
                    disabled={locked}
                    onClick={() => {
                      command.reset();
                      setValidation('');
                      setActiveAction(null);
                    }}
                  >
                    Đóng
                  </button>
                  <button type="submit" className="primary" disabled={locked}>
                    Xác nhận hủy nhiệm vụ
                  </button>
                </div>
              </fieldset>
            </form>
          )}

          {activeAction === 'review' && (
            <form className="pmFieldActionForm" onSubmit={handleReview}>
              <fieldset disabled={locked}>
                <legend>Duyệt kết quả đo đạc</legend>
                <div className="pmFieldActionGrid">
                  <label>
                    Mã lượt nộp cần duyệt
                    <input
                      type="text"
                      required
                      value={reviewSubmissionId}
                      onChange={e => setReviewSubmissionId(e.target.value)}
                      placeholder="Nhập mã lượt nộp từ đội hiện trường"
                    />
                  </label>
                  <label>
                    Quyết định duyệt
                    <select
                      value={reviewDecision}
                      onChange={e => setReviewDecision(e.target.value as FieldReviewDecision)}
                    >
                      {FIELD_REVIEW_DECISION_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="pmFieldFullSpan">
                    Nhận xét và căn cứ duyệt
                    <textarea
                      rows={3}
                      maxLength={2000}
                      required
                      value={reviewReason}
                      onChange={e => setReviewReason(e.target.value)}
                      placeholder="Ghi rõ kết quả đối chiếu số đo, ảnh hiện trường hoặc yêu cầu bổ sung…"
                    />
                  </label>
                </div>
                <div className="pmFieldActionSubmitRow">
                  <button
                    type="button"
                    className="secondary"
                    disabled={locked}
                    onClick={() => {
                      command.reset();
                      setValidation('');
                      setActiveAction(null);
                    }}
                  >
                    Đóng
                  </button>
                  <button type="submit" className="primary" disabled={locked}>
                    Xác nhận duyệt kết quả
                  </button>
                </div>
              </fieldset>
            </form>
          )}

          {activeAction === 'impact' && (
            <form className="pmFieldActionForm" onSubmit={handleLocationImpact}>
              <fieldset disabled={locked}>
                <legend>Quyết định tác động vị trí</legend>
                <div className="pmFieldActionGrid">
                  <label>
                    Mã tác động vị trí
                    <input
                      type="text"
                      required
                      value={impactId}
                      onChange={e => setImpactId(e.target.value)}
                      placeholder="Nhập mã hồ sơ tác động vị trí"
                    />
                  </label>
                  <label>
                    Hướng xử lý
                    <select
                      value={impactAction}
                      onChange={e => setImpactAction(e.target.value as FieldLocationImpactAction)}
                    >
                      {FIELD_IMPACT_ACTION_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {impactAction === 'REASSIGN' &&
                    renderCrewPicker(
                      'Đội phụ trách mới',
                      impactAssigneeId,
                      setImpactAssigneeId,
                      'pm-field-impact-assignee',
                    )}
                  <label className="pmFieldFullSpan">
                    Lý do quyết định
                    <textarea
                      rows={2}
                      maxLength={2000}
                      required
                      value={impactReason}
                      onChange={e => setImpactReason(e.target.value)}
                      placeholder="Nêu căn cứ tiếp tục, xác minh lại, phân công lại hoặc dừng nhiệm vụ…"
                    />
                  </label>
                </div>
                {(impactAction === 'STOP' || impactAction === 'REASSIGN') && renderHandoverFields(true)}
                <div className="pmFieldActionSubmitRow">
                  <button
                    type="button"
                    className="secondary"
                    disabled={locked}
                    onClick={() => {
                      command.reset();
                      setValidation('');
                      setActiveAction(null);
                    }}
                  >
                    Đóng
                  </button>
                  <button type="submit" className="primary" disabled={locked}>
                    Áp dụng quyết định vị trí
                  </button>
                </div>
              </fieldset>
            </form>
          )}

          {activeAction === 'reuse' && (
            <form className="pmFieldActionForm" onSubmit={handleEvidenceReuse}>
              <fieldset disabled={locked}>
                <legend>Cấp phép tái sử dụng minh chứng</legend>
                <div className="pmFieldActionGrid">
                  <label>
                    Nguồn minh chứng
                    <select
                      value={reuseSourceKind}
                      onChange={e => setReuseSourceKind(e.target.value as FieldEvidenceReuseSourceKind)}
                    >
                      {FIELD_REUSE_SOURCE_KIND_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Mã tệp minh chứng
                    <input
                      type="text"
                      required
                      value={reuseFileId}
                      onChange={e => setReuseFileId(e.target.value)}
                      placeholder="Nhập mã tệp đã xác minh"
                    />
                  </label>
                  <label>
                    Mã bản ghi minh chứng nguồn
                    <input
                      type="text"
                      required
                      value={reuseSourceEvidenceId}
                      onChange={e => setReuseSourceEvidenceId(e.target.value)}
                      placeholder="Nhập mã minh chứng từ phản ánh hoặc khảo sát"
                    />
                  </label>
                  <label>
                    Mã kiểm tra SHA-256
                    <input
                      type="text"
                      required
                      maxLength={64}
                      value={reuseChecksum}
                      onChange={e => setReuseChecksum(e.target.value)}
                      placeholder="64 ký tự hệ thập lục phân"
                    />
                  </label>
                  <label className="pmFieldFullSpan">
                    Lý do cho phép tái sử dụng
                    <textarea
                      rows={2}
                      maxLength={2000}
                      required
                      value={reuseReason}
                      onChange={e => setReuseReason(e.target.value)}
                      placeholder="Nêu rõ vì sao minh chứng nguồn đủ điều kiện dùng làm ảnh trước đo đạc…"
                    />
                  </label>
                </div>
                <div className="pmFieldActionSubmitRow">
                  <button
                    type="button"
                    className="secondary"
                    disabled={locked}
                    onClick={() => {
                      command.reset();
                      setValidation('');
                      setActiveAction(null);
                    }}
                  >
                    Đóng
                  </button>
                  <button type="submit" className="primary" disabled={locked}>
                    Xác nhận tái sử dụng minh chứng
                  </button>
                </div>
              </fieldset>
            </form>
          )}

          {validation && (
            <p className="pmFieldActionAlert" role="alert">
              {validation}
            </p>
          )}
          {command.error && (
            <p className="pmFieldActionAlert" role="alert">
              {command.error}
            </p>
          )}
          {command.canReplay && (
            <div className="pmFieldActionSubmitRow">
              <button
                type="button"
                className="secondary"
                disabled={command.busy}
                onClick={() => void command.send()}
              >
                Gửi lại cùng yêu cầu
              </button>
            </div>
          )}
          {statusMessage && (
            <p className="pmFieldActionStatus" role="status">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{statusMessage}</span>
            </p>
          )}
        </>
      )}
    </section>
  );
}

function defaultDueLocal(): string {
  // Default to +48h in UTC+7 formatted as YYYY-MM-DDTHH:mm
  const ms = Date.now() + 48 * 3600 * 1000 + 7 * 3600 * 1000;
  return new Date(ms).toISOString().slice(0, 16);
}

export interface FieldTaskCreatePanelProps {
  projectId: string;
  onCreated: (task: FieldTaskListItem) => void;
  onClose: () => void;
}

export function FieldTaskCreatePanel({projectId, onCreated, onClose}: FieldTaskCreatePanelProps) {
  const [optionsRev, setOptionsRev] = useState(0);
  const optionsState = useResource(
    `pm-field-create-opts:${projectId}:${optionsRev}`,
    signal => readFieldCreateOptions(projectId, signal),
  );
  const options = optionsState.data;
  const defects = options?.defects ?? [];
  const crewOptions = options?.crew ?? [];

  const [defectId, setDefectId] = useState('');
  const [defectVersion, setDefectVersion] = useState('');
  const [sourceKind, setSourceKind] = useState<FieldTaskSourceKind>('REPORTER');
  const [surveyId, setSurveyId] = useState('');
  const [fieldDiscoveryId, setFieldDiscoveryId] = useState('');
  const [purpose, setPurpose] = useState<FieldTaskCreatePurpose>('PRE_MEASUREMENT');
  const [requiredMeasurementType, setRequiredMeasurementType] = useState<FieldMeasurementTypeCode>(1);
  const [measurementScope, setMeasurementScope] = useState('Đo đạc kiểm tra tại vị trí khiếm khuyết');
  const [assignedToUserId, setAssignedToUserId] = useState('');
  const [dueAtLocal, setDueAtLocal] = useState(defaultDueLocal);
  const [routeVersionId, setRouteVersionId] = useState('');
  const [segmentSetId, setSegmentSetId] = useState('');
  const [instructions, setInstructions] = useState('');
  const [validation, setValidation] = useState('');

  useEffect(() => {
    if (!options) return;
    if (!routeVersionId && options.defaultRouteVersionId) {
      setRouteVersionId(options.defaultRouteVersionId);
    }
    if (!segmentSetId && options.defaultSegmentSetId) {
      setSegmentSetId(options.defaultSegmentSetId);
    }
  }, [options, routeVersionId, segmentSetId]);

  // Keep defectVersion synced when reloading after conflict if a defect from the dropdown is selected
  useEffect(() => {
    if (!defectId || !defects.length) return;
    const matched = defects.find(item => item.id === defectId);
    if (matched?.version && optionsRev > 0) {
      setDefectVersion(matched.version);
    }
  }, [defectId, defects, optionsRev]);

  const command = usePmCommand<FieldTaskListItem>(
    created => {
      setValidation('');
      onCreated(created);
    },
    () => {
      setOptionsRev(v => v + 1);
    },
  );

  const locked = command.busy || command.canReplay;
  const {options: routeOptions, loading: routesLoading} = useProjectRouteVersions(projectId);
  const {options: segmentSetOptions, loading: segSetsLoading} = useProjectSegmentSets(projectId);
  const {options: surveyTaskOptions, loading: surveyTasksLoading} = useProjectAllTasks(projectId);
  const {options: obsOptions, loading: obsLoading} = useProjectFieldObservations(projectId);

  // Auto-pick the first confirmed route if routeVersionId is still empty
  useEffect(() => {
    if (!routeVersionId && routeOptions.length > 0) {
      setRouteVersionId(routeOptions[0].routeVersionId);
    }
  }, [routeVersionId, routeOptions]);

  function handleSelectDefect(nextId: string) {
    setDefectId(nextId);
    const picked = defects.find(item => item.id === nextId);
    if (picked) {
      if (picked.version) setDefectVersion(picked.version);
      if (picked.roadSectionVersionId) setRouteVersionId(picked.roadSectionVersionId);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation('');
    const cleanDefectId = defectId.trim();
    const cleanDefectVersion = defectVersion.trim();
    const cleanRouteId = routeVersionId.trim();
    const cleanSegmentSetId = segmentSetId.trim();
    const cleanCrewId = assignedToUserId.trim();
    const cleanScope = measurementScope.trim();
    const cleanSurveyId = surveyId.trim();
    const cleanDiscoveryId = fieldDiscoveryId.trim();

    if (!UUID_REGEX.test(cleanDefectId)) {
      setValidation('Vui lòng chọn hoặc nhập mã khiếm khuyết hợp lệ.');
      return;
    }
    if (!cleanDefectVersion) {
      setValidation('Thiếu phiên bản hiện hành của khiếm khuyết.');
      return;
    }
    if (!UUID_REGEX.test(cleanRouteId)) {
      setValidation('Vui lòng nhập mã phiên bản tuyến hợp lệ.');
      return;
    }
    if (cleanSegmentSetId && !UUID_REGEX.test(cleanSegmentSetId)) {
      setValidation('Mã bộ đoạn tuyến không đúng định dạng.');
      return;
    }
    if (!UUID_REGEX.test(cleanCrewId)) {
      setValidation('Vui lòng chọn đội phụ trách hợp lệ.');
      return;
    }
    if (!cleanScope) {
      setValidation('Vui lòng nhập phạm vi đo đạc.');
      return;
    }
    if (sourceKind === 'SURVEY' && !UUID_REGEX.test(cleanSurveyId)) {
      setValidation('Vui lòng nhập mã khảo sát hợp lệ khi nguồn là khảo sát thiết bị bay.');
      return;
    }
    if (sourceKind === 'FIELD_OBSERVATION' && !UUID_REGEX.test(cleanDiscoveryId)) {
      setValidation('Vui lòng nhập mã lỗi phát sinh hợp lệ.');
      return;
    }

    const dueDate = new Date(`${dueAtLocal}:00+07:00`);
    if (!Number.isFinite(dueDate.getTime()) || dueDate.getTime() <= Date.now()) {
      setValidation('Hạn nộp phải là một thời điểm trong tương lai.');
      return;
    }

    void command.send(
      createFieldTaskCommand(projectId, {
        defectId: cleanDefectId,
        defectVersion: cleanDefectVersion,
        surveyId: sourceKind === 'SURVEY' ? cleanSurveyId : null,
        sourceKind,
        routeVersionId: cleanRouteId,
        segmentSetId: cleanSegmentSetId || null,
        layoutRevisionId: null,
        slabId: null,
        purpose,
        requiredMeasurementType,
        measurementScope: cleanScope,
        instructions: instructions.trim() || null,
        assignedToUserId: cleanCrewId,
        dueAt: dueDate.toISOString(),
        mapPublicationId: null,
        crsProfileRevisionId: null,
        fieldDiscoveryId: sourceKind === 'FIELD_OBSERVATION' ? cleanDiscoveryId : null,
      }),
    );
  }

  return (
    <section className="pmFieldCreateCard pmFieldActionsCard" aria-label="Tạo nhiệm vụ đo đạc hiện trường">
      <form className="pmFieldActionForm" onSubmit={handleSubmit}>
        <fieldset disabled={locked || command.denied}>
          <legend>Tạo nhiệm vụ đo đạc hiện trường mới</legend>
          <div className="pmFieldActionGrid">
            <label>
              Khiếm khuyết cần đo đạc
              <select
                value={defectId}
                onChange={e => handleSelectDefect(e.target.value)}
                disabled={defects.length === 0}
                required
              >
                <option value="">
                  {defects.length > 0
                    ? `— Chọn khiếm khuyết đang mở (${defects.length}) —`
                    : '— Chưa có khiếm khuyết mở (hãy duyệt từ AI hoặc Phản ánh trước) —'}
                </option>
                {defects.map(item => (
                  <option key={item.id} value={item.id}>
                    {defectName(item.defectTypeCode)} (#{formatShortId(item.id)})
                  </option>
                ))}
              </select>
            </label>

            <label>
              Nguồn tạo nhiệm vụ
              <select
                value={sourceKind}
                onChange={e => setSourceKind(e.target.value as FieldTaskSourceKind)}
              >
                {FIELD_SOURCE_KIND_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {sourceKind === 'SURVEY' && (
              <label>
                Nhiệm vụ khảo sát nguồn
                <select
                  value={surveyId}
                  onChange={e => setSurveyId(e.target.value)}
                  disabled={surveyTasksLoading || surveyTaskOptions.length === 0}
                  required
                >
                  <option value="">
                    {surveyTasksLoading
                      ? 'Đang tải danh sách khảo sát…'
                      : surveyTaskOptions.length > 0
                        ? `— Chọn từ ${surveyTaskOptions.length} nhiệm vụ khảo sát —`
                        : '— Chưa có nhiệm vụ khảo sát nào —'}
                  </option>
                  {surveyTaskOptions.map(opt => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </label>
            )}

            {sourceKind === 'FIELD_OBSERVATION' && (
              <label>
                Lỗi phát sinh hiện trường
                <select
                  value={fieldDiscoveryId}
                  onChange={e => setFieldDiscoveryId(e.target.value)}
                  disabled={obsLoading || obsOptions.length === 0}
                  required
                >
                  <option value="">
                    {obsLoading
                      ? 'Đang tải danh sách lỗi phát sinh…'
                      : obsOptions.length > 0
                        ? `— Chọn từ ${obsOptions.length} lỗi phát sinh —`
                        : '— Chưa có lỗi phát sinh hiện trường nào —'}
                  </option>
                  {obsOptions.map(opt => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </label>
            )}

            <label>
              Mục đích nhiệm vụ
              <select
                value={purpose}
                onChange={e => setPurpose(e.target.value as FieldTaskCreatePurpose)}
              >
                {FIELD_CREATE_PURPOSE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Loại số đo bắt buộc
              <select
                value={String(requiredMeasurementType)}
                onChange={e =>
                  setRequiredMeasurementType(Number(e.target.value) as FieldMeasurementTypeCode)
                }
              >
                {FIELD_MEASUREMENT_TYPE_OPTIONS.map(opt => (
                  <option key={opt.value} value={String(opt.value)}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Đội hiện trường phụ trách
              <select
                value={assignedToUserId}
                onChange={e => setAssignedToUserId(e.target.value)}
                disabled={crewOptions.length === 0}
                required
              >
                <option value="">
                  {crewOptions.length > 0
                    ? `— Chọn đội phụ trách (${crewOptions.length} thành viên) —`
                    : '— Chưa có thành viên Crew trong dự án (thêm ở mục Điều phối) —'}
                </option>
                {crewOptions.map(member => (
                  <option key={member.userId} value={member.userId}>
                    {member.displayName} (#{formatShortId(member.userId)})
                  </option>
                ))}
              </select>
            </label>

            <label>
              Hạn nộp (giờ Việt Nam)
              <input
                type="datetime-local"
                required
                value={dueAtLocal}
                onChange={e => setDueAtLocal(e.target.value)}
              />
            </label>

            <label>
              Tuyến đường áp dụng
              <select
                value={routeVersionId}
                onChange={e => setRouteVersionId(e.target.value)}
                disabled={routesLoading || routeOptions.length === 0}
                required
              >
                <option value="">
                  {routesLoading
                    ? 'Đang tải danh sách tuyến…'
                    : routeOptions.length > 0
                      ? `— Chọn tuyến (${routeOptions.length} tuyến đã xác nhận) —`
                      : '— Dự án chưa có tuyến đã xác nhận —'}
                </option>
                {routeOptions.map(r => (
                  <option key={r.routeVersionId} value={r.routeVersionId}>{r.label}</option>
                ))}
              </select>
            </label>

            <label>
              Bộ đoạn tuyến (tùy chọn)
              <select
                value={segmentSetId}
                onChange={e => setSegmentSetId(e.target.value)}
                disabled={segSetsLoading}
              >
                <option value="">
                  {segSetsLoading
                    ? 'Đang tải bộ đoạn…'
                    : segmentSetOptions.length > 0
                      ? `— Không ghim bộ đoạn (${segmentSetOptions.length} bộ đoạn sẵn có) —`
                      : '— Chưa có bộ đoạn công bố —'}
                </option>
                {segmentSetOptions.map(s => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </select>
            </label>

            <label className="pmFieldFullSpan">
              Phạm vi đo đạc
              <input
                type="text"
                required
                maxLength={500}
                value={measurementScope}
                onChange={e => setMeasurementScope(e.target.value)}
                placeholder="Ví dụ: Đo độ sâu và diện tích ổ gà tại làn xe phải"
              />
            </label>

            <label className="pmFieldFullSpan">
              Hướng dẫn thực hiện (tùy chọn)
              <textarea
                rows={2}
                maxLength={2000}
                value={instructions}
                onChange={e => setInstructions(e.target.value)}
                placeholder="Ghi chú an toàn giao thông, góc chụp ảnh bắt buộc hoặc dụng cụ đo…"
              />
            </label>
          </div>

          {validation && (
            <p className="pmFieldActionAlert" role="alert">
              {validation}
            </p>
          )}
          {command.error && (
            <p className="pmFieldActionAlert" role="alert">
              {command.error}
            </p>
          )}

          <div className="pmFieldActionSubmitRow">
            {command.canReplay && (
              <button
                type="button"
                className="secondary"
                disabled={command.busy}
                onClick={() => void command.send()}
              >
                Gửi lại cùng yêu cầu
              </button>
            )}
            <button type="button" className="secondary" disabled={locked} onClick={onClose}>
              Hủy
            </button>
            <button type="submit" className="primary" disabled={locked || command.denied}>
              Tạo nhiệm vụ
            </button>
          </div>
        </fieldset>
      </form>
    </section>
  );
}
