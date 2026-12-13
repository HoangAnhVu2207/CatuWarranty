import {useMemo, useRef, useState, type FormEvent} from 'react';
import {ApiError, pages} from '../../../core/http';
import {defectName, formatDateTime, statusLabel} from '../../../core/labels';
import {usePreviewConfig} from '../../../core/preview';
import {useResource} from '../../../core/resource';
import {
  cancelRepairItem,
  confirmFinalRepair,
  correctRepair,
  correctionResults,
  createNormalRepairSuccessor,
  createRepairPolicyDraft,
  createSafetyMeasure,
  createTemporarySafetyObligation,
  publishRepairPolicyDraft,
  readItemPlanning,
  readNotificationSupervisor,
  readPackagePlanningDetail,
  readRepairPackages,
  readRepairPolicies,
  readRepairPolicyDraft,
  readSafetyMeasure,
  readSafetyMeasureIds,
  readTemporarySafetyObligations,
  requestRepairReview,
  resolveSafetyMeasure,
  revokeNotificationSupervisor,
  revokeRepairPolicyRevision,
  setNotificationSupervisor,
  updateItemPlanning,
  updatePackagePlanning,
  updateRepairPolicyDraft,
  type CorrectionInput,
  type ItemPlanningInput,
  type NotificationSupervisorView,
  type PackagePlanningInput,
  type PolicyDiscoveryItem,
  type RepairCancellationInput,
  type RepairItem,
  type RepairLifecycleHandoverInput,
  type RepairLifecycleView,
  type RepairMeasurementRule,
  type RepairNormalContinuationInput,
  type RepairPolicyDefinitionInput,
  type RepairPolicyView,
  type RepairReviewRequestView,
  type RepairSafetyCreateInput,
  type RepairSafetyResolveInput,
  type RepairSafetyView,
  type TemporarySafetyObligationInput,
  type TemporarySafetyObligationSourcesView,
} from '../../../Repairs/repairs.api';
import {DataTable} from '../../../shared/DataTable/DataTable';
import {ReadOnlyBanner, ShortId, StatusPill} from '../../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../../shared/ResourceState/ResourceState';
import {pmRepairItemPath} from './lateClaims.api';
import './PmRepairAdvancedPanels.scss';

type ProjectMember = {
  membershipId?: string;
  userId: string;
  displayName?: string;
  fullName?: string;
  role: string;
  status: string;
};

const POLICY_DEFECT_TYPES = [
  {code: 'POTHOLE', label: 'Ổ gà'},
  {code: 'ALLIGATOR_CRACK', label: 'Nứt da cá sấu'},
  {code: 'LONGITUDINAL_CRACK', label: 'Nứt dọc mặt đường'},
  {code: 'TRANSVERSE_CRACK', label: 'Nứt ngang mặt đường'},
  {code: 'OBLIQUE_CRACK', label: 'Nứt xiên mặt đường'},
  {code: 'REPAIR_PATCH', label: 'Vết vá'},
] as const;

const MEASUREMENT_CODE_OPTIONS = [
  {code: 'POTHOLE_DEPTH', label: 'Độ sâu ổ gà'},
  {code: 'POTHOLE_AREA', label: 'Diện tích ổ gà'},
  {code: 'CRACK_WIDTH', label: 'Bề rộng vết nứt'},
  {code: 'CRACK_LENGTH', label: 'Chiều dài vết nứt'},
] as const;

export function isFastTrackMode(item: RepairItem): boolean {
  const normalized = item.mode.toUpperCase();
  return normalized === 'FASTTRACK' || normalized === 'FAST_TRACK';
}

function shortToken(id: string): string {
  return id.length > 8 ? `${id.slice(0, 4)}…${id.slice(-4)}` : id;
}

function policyStateLabel(state?: string | null): string {
  switch (state?.toUpperCase()) {
    case 'DRAFT': return 'Bản nháp';
    case 'PUBLISHED': return 'Đã ban hành';
    case 'REVOKED': return 'Đã thu hồi';
    default: return statusLabel(state ?? undefined);
  }
}

function policyStateTone(state?: string | null): 'ok' | 'wait' | 'issue' | 'neutral' {
  switch (state?.toUpperCase()) {
    case 'PUBLISHED': return 'ok';
    case 'DRAFT': return 'wait';
    case 'REVOKED': return 'issue';
    default: return 'neutral';
  }
}

function safetyCheckResultLabel(result?: string | null): string {
  switch (result?.toUpperCase()) {
    case 'SAFE': return 'An toàn';
    case 'NEEDSREPLACEMENT':
    case 'NEEDS_REPLACEMENT': return 'Cần thay thế';
    case 'DANGER': return 'Nguy hiểm';
    default: return 'Đã ghi nhận';
  }
}

function safetyOutcomeLabel(outcome?: string | null): string {
  switch (outcome?.toUpperCase()) {
    case 'REMOVED': return 'Đã gỡ bỏ biện pháp tạm';
    case 'REPLACED': return 'Đã thay thế biện pháp mới';
    default: return 'Đã kết thúc';
  }
}

function toVietnamLocalInput(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const formatter = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
    timeZone: 'Asia/Ho_Chi_Minh',
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map(p => [p.type, p.value]));
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hour}:${parts.minute}`;
}

function fromVietnamLocalInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed + ':00+07:00');
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function usePmMutation<TResult>(
  onSuccess: (result: TResult) => void,
  onConflict?: () => void,
) {
  const intent = useRef<{run: (key: string) => Promise<TResult>; key: string} | null>(null);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [canReplay, setCanReplay] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState('');

  async function execute(run?: (key: string) => Promise<TResult>) {
    if (locked.current || denied || (!run && !intent.current) || (run && intent.current)) return;
    const next = run ? {run, key: crypto.randomUUID()} : intent.current;
    if (!next) return;
    intent.current = next;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await next.run(next.key);
      intent.current = null;
      setCanReplay(false);
      onSuccess(result);
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : null;
      const retryable = status === null || status >= 500 || status === 429;
      const stale = status === 409 || status === 412 || status === 428;
      setCanReplay(retryable);
      if (!retryable) intent.current = null;
      if (stale) onConflict?.();
      if (status === 401 || status === 403) setDenied(true);
      setError(
        stale ? 'Hồ sơ vừa thay đổi. Hệ thống đã tải lại dữ liệu mới, vui lòng kiểm tra và thực hiện lại.'
          : retryable ? 'Chưa xác minh được phản hồi từ máy chủ. Hãy bấm gửi lại cùng yêu cầu.'
          : cause instanceof ApiError ? cause.message : 'Chưa xử lý được yêu cầu.',
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function reset() {
    if (locked.current || intent.current) return;
    setError('');
    setCanReplay(false);
  }

  return {execute, reset, busy, canReplay, denied, error};
}

// ---------------------------------------------------------------------------
// A1. Repair Policies Panel (on PmRepairList)
// ---------------------------------------------------------------------------

type RuleRowDraft = {code: string; unit: string; minimum: string; maximum: string};

function emptyRule(): RuleRowDraft {
  return {code: 'POTHOLE_DEPTH', unit: 'mm', minimum: '10', maximum: '80'};
}

function PolicyDraftForm({
  mode,
  project,
  initial,
  onSaved,
  onClose,
}: {
  mode: 'create' | 'edit';
  project: string;
  initial?: RepairPolicyView;
  onSaved: (policy: RepairPolicyView) => void;
  onClose: () => void;
}) {
  const [defectTypeCode, setDefectTypeCode] = useState(initial?.defectTypeCode || 'POTHOLE');
  const [checklistVersion, setChecklistVersion] = useState(initial?.checklistVersion || 'checklist-2026.12');
  const [rules, setRules] = useState<RuleRowDraft[]>(() =>
    initial?.measurements?.length
      ? initial.measurements.map(m => ({code: m.code, unit: m.unit, minimum: String(m.minimum), maximum: String(m.maximum)}))
      : [emptyRule()],
  );
  const [stopConditionsText, setStopConditionsText] = useState(() => (initial?.stopConditions ?? []).join('\n'));
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');

  const mutation = usePmMutation<RepairPolicyView>(saved => {
    setReason('');
    onSaved(saved);
  }, () => {
    if (mode === 'edit' && initial) onSaved(initial);
  });

  const locked = mutation.busy || mutation.canReplay || mutation.denied;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    const cleanChecklist = checklistVersion.trim();
    const cleanReason = reason.trim();
    if (!defectTypeCode || !cleanChecklist || !cleanReason) {
      setValidation('Nhập đủ loại khiếm khuyết, phiên bản checklist và lý do.');
      return;
    }
    const parsedRules: RepairMeasurementRule[] = [];
    for (const row of rules) {
      const min = Number(row.minimum);
      const max = Number(row.maximum);
      if (!row.code.trim() || !row.unit.trim() || !Number.isFinite(min) || !Number.isFinite(max) || max < min) {
        setValidation('Kiểm tra lại thông số đo đạc: giá trị lớn nhất phải lớn hơn hoặc bằng giá trị nhỏ nhất.');
        return;
      }
      parsedRules.push({code: row.code.trim(), unit: row.unit.trim(), minimum: min, maximum: max});
    }
    const stopConditions = stopConditionsText
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    setValidation('');
    const input: RepairPolicyDefinitionInput = {
      defectTypeCode,
      checklistVersion: cleanChecklist,
      measurements: parsedRules,
      stopConditions,
      reason: cleanReason,
    };
    if (mode === 'create') {
      void mutation.execute(key => createRepairPolicyDraft(project, input, key));
    } else if (initial) {
      void mutation.execute(key => updateRepairPolicyDraft(project, initial.id, input, key, initial.version));
    }
  }

  return <form className="card pmReviewCard pmRepairProducingForm"
    aria-label={mode === 'create' ? 'Tạo bản nháp chính sách sửa chữa' : 'Cập nhật bản nháp chính sách sửa chữa'}
    onSubmit={submit}>
    <div className="pmAdvHead">
      <div>
        <h3>{mode === 'create' ? 'Tạo bản nháp chính sách sửa chữa' : 'Chỉnh sửa bản nháp chính sách'}</h3>
        <p>Thiết lập ngưỡng đo đạc và điều kiện dừng thi công theo từng loại khiếm khuyết.</p>
      </div>
      {initial && <ShortId value={initial.id} label="mã bản nháp" disambiguate/>}
    </div>
    <fieldset disabled={locked}>
      <div className="pmRepairProducingGrid">
        <label>Loại khiếm khuyết
          <select value={defectTypeCode} onChange={e => setDefectTypeCode(e.target.value)}>
            {POLICY_DEFECT_TYPES.map(opt => (
              <option key={opt.code} value={opt.code}>{opt.label}</option>
            ))}
          </select>
        </label>
        <label>Phiên bản checklist
          <input value={checklistVersion} required maxLength={200} onChange={e => setChecklistVersion(e.target.value)}
            placeholder="Ví dụ: checklist-2026.12"/>
        </label>
      </div>
      <div className="pmAdvRuleList">
        <strong>Quy tắc đo đạc kiểm chuẩn</strong>
        {rules.map((row, idx) => (
          <div key={idx} className="pmAdvRuleRow">
            <label>Chỉ tiêu đo
              <select aria-label={`Chỉ tiêu đo ${idx + 1}`} value={row.code}
                onChange={e => setRules(prev => prev.map((r, i) => i === idx ? {...r, code: e.target.value} : r))}>
                {MEASUREMENT_CODE_OPTIONS.map(opt => (
                  <option key={opt.code} value={opt.code}>{opt.label}</option>
                ))}
              </select>
            </label>
            <label>Đơn vị
              <input aria-label={`Đơn vị đo ${idx + 1}`} value={row.unit} maxLength={80} required
                onChange={e => setRules(prev => prev.map((r, i) => i === idx ? {...r, unit: e.target.value} : r))}/>
            </label>
            <label>Ngưỡng tối thiểu
              <input aria-label={`Ngưỡng tối thiểu ${idx + 1}`} type="number" step="0.01" required value={row.minimum}
                onChange={e => setRules(prev => prev.map((r, i) => i === idx ? {...r, minimum: e.target.value} : r))}/>
            </label>
            <label>Ngưỡng tối đa
              <input aria-label={`Ngưỡng tối đa ${idx + 1}`} type="number" step="0.01" required value={row.maximum}
                onChange={e => setRules(prev => prev.map((r, i) => i === idx ? {...r, maximum: e.target.value} : r))}/>
            </label>
            {rules.length > 1 && (
              <button type="button" className="secondary"
                onClick={() => setRules(prev => prev.filter((_, i) => i !== idx))}>
                Xóa dòng
              </button>
            )}
          </div>
        ))}
        <div>
          <button type="button" className="secondary" onClick={() => setRules(prev => [...prev, emptyRule()])}>
            Thêm chỉ tiêu đo
          </button>
        </div>
      </div>
      <label>Điều kiện dừng thi công (mỗi dòng một điều kiện)
        <textarea rows={2} value={stopConditionsText} onChange={e => setStopConditionsText(e.target.value)}
          placeholder="Ví dụ: Mưa lớn gây ngập đáy hố&#10;Mất an toàn phân luồng giao thông"/>
      </label>
      <label>{mode === 'create' ? 'Lý do tạo bản nháp' : 'Lý do cập nhật bản nháp'}
        <textarea rows={2} required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)}
          placeholder="Nêu căn cứ xây dựng hoặc cập nhật chính sách"/>
      </label>
    </fieldset>
    {validation && <p role="alert">{validation}</p>}
    {mutation.error && <p role="alert">{mutation.error}</p>}
    <div className="pmReviewControls">
      {!mutation.canReplay && (
        <button className="primary" type="submit" disabled={locked}>
          {mutation.busy ? 'Đang lưu…' : mode === 'create' ? 'Lưu bản nháp chính sách' : 'Cập nhật bản nháp'}
        </button>
      )}
      {mutation.canReplay && (
        <button className="primary" type="button" disabled={mutation.busy} onClick={() => void mutation.execute()}>
          Gửi lại cùng yêu cầu
        </button>
      )}
      <button className="secondary" type="button" disabled={mutation.busy} onClick={onClose}>Đóng</button>
    </div>
  </form>;
}

function PolicyDraftInspector({
  project,
  draftId,
  canWrite,
  onChanged,
  onClose,
}: {
  project: string;
  draftId: string;
  canWrite: boolean;
  onChanged: (notice: string) => void;
  onClose: () => void;
}) {
  const draftState = useResource(`pm-policy-draft/${project}/${draftId}`, signal => readRepairPolicyDraft(project, draftId, signal));
  const [editing, setEditing] = useState(false);
  const [publishReason, setPublishReason] = useState('');
  const [validation, setValidation] = useState('');

  const publishMutation = usePmMutation<RepairPolicyView>(() => {
    setPublishReason('');
    onChanged('Đã ban hành chính sách sửa chữa thành công.');
  }, draftState.retry);

  const draft = draftState.data;
  const locked = publishMutation.busy || publishMutation.canReplay || publishMutation.denied;

  function submitPublish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || locked) return;
    if (!publishReason.trim()) {
      setValidation('Nhập lý do ban hành chính sách.');
      return;
    }
    setValidation('');
    void publishMutation.execute(key =>
      publishRepairPolicyDraft(project, draft.id, {reason: publishReason.trim()}, key, draft.version),
    );
  }

  return <section className="card pmReviewCard" aria-label="Chi tiết bản nháp chính sách">
    <div className="pmAdvHead">
      <div>
        <h3>Chi tiết bản nháp chính sách</h3>
        {draft && <p>{defectName(draft.defectTypeCode)} · Phiên bản checklist {draft.checklistVersion}</p>}
      </div>
      <div className="pmReviewControls">
        {draft && <StatusPill tone={policyStateTone(draft.state)}>{policyStateLabel(draft.state)}</StatusPill>}
        <button type="button" className="secondary" onClick={onClose}>Đóng chi tiết</button>
      </div>
    </div>
    <ResourceState state={draftState} loading="Đang tải chi tiết bản nháp chính sách…"/>
    {draft && !editing && <>
      <dl className="pmReviewFacts">
        <div><dt>Mã bản nháp</dt><dd><ShortId value={draft.id} label="mã bản nháp" disambiguate/></dd></div>
        <div><dt>Loại khiếm khuyết</dt><dd>{defectName(draft.defectTypeCode)}</dd></div>
        <div><dt>Checklist áp dụng</dt><dd>{draft.checklistVersion}</dd></div>
        <div><dt>Cập nhật gần nhất</dt><dd className="pmReviewNumber">{formatDateTime(draft.at)}</dd></div>
      </dl>
      {draft.measurements.length > 0 && (
        <div className="pmAdvSubCard">
          <h3>Ngưỡng đo đạc ({draft.measurements.length})</h3>
          <ul className="pmAdvChecklist">
            {draft.measurements.map((m, idx) => {
              const preset = MEASUREMENT_CODE_OPTIONS.find(opt => opt.code === m.code)?.label;
              const mapped = statusLabel(m.code);
              const label = preset ?? (mapped !== 'Chưa xác định' ? mapped : 'Chỉ tiêu đo');
              return <li key={idx}>
                <strong>{label}</strong>: từ{' '}
                <span className="pmReviewNumber">{m.minimum}</span> đến <span className="pmReviewNumber">{m.maximum}</span> {m.unit}
              </li>;
            })}
          </ul>
        </div>
      )}
      {draft.stopConditions.length > 0 && (
        <div className="pmAdvSubCard">
          <h3>Điều kiện dừng thi công</h3>
          <ul className="pmAdvChecklist">
            {draft.stopConditions.map((cond, idx) => <li key={idx}>• {cond}</li>)}
          </ul>
        </div>
      )}
      {canWrite && draft.state.toUpperCase() === 'DRAFT' && (
        <div className="pmAdvActionGrid">
          <div className="pmReviewControls">
            <button type="button" className="secondary" onClick={() => setEditing(true)}>Chỉnh sửa bản nháp</button>
          </div>
          <form className="pmAdvSubCard pmRepairProducingForm" aria-label="Ban hành chính sách sửa chữa" onSubmit={submitPublish}>
            <h3>Ban hành chính sách</h3>
            <label>Lý do ban hành
              <textarea rows={2} required maxLength={2000} disabled={locked} value={publishReason}
                onChange={e => setPublishReason(e.target.value)}
                placeholder="Nêu căn cứ áp dụng chính sách chính thức cho dự án"/>
            </label>
            {validation && <p role="alert">{validation}</p>}
            {publishMutation.error && <p role="alert">{publishMutation.error}</p>}
            <div className="pmReviewControls">
              {!publishMutation.canReplay && (
                <button className="primary" type="submit" disabled={locked}>
                  {publishMutation.busy ? 'Đang ban hành…' : 'Ban hành chính sách'}
                </button>
              )}
              {publishMutation.canReplay && (
                <button className="primary" type="button" disabled={publishMutation.busy}
                  onClick={() => void publishMutation.execute()}>
                  Gửi lại cùng yêu cầu
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </>}
    {draft && editing && (
      <PolicyDraftForm
        mode="edit"
        project={project}
        initial={draft}
        onSaved={() => {
          setEditing(false);
          draftState.retry();
          onChanged('Đã cập nhật bản nháp chính sách.');
        }}
        onClose={() => setEditing(false)}
      />
    )}
  </section>;
}

export function PmRepairPoliciesPanel({project}: {project: string}) {
  const {capabilities} = usePreviewConfig();
  const canWrite = Boolean(capabilities.manageRepairOperations);
  const [kind, setKind] = useState<'REVISION' | 'DRAFT'>('REVISION');
  const [defectFilter, setDefectFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [selectedDraftId, setSelectedDraftId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<PolicyDiscoveryItem | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [notice, setNotice] = useState('');

  const policies = useResource(
    `pm-repair-policies/${project}/${kind}/${defectFilter}`,
    signal => readRepairPolicies(project, kind, signal, {defectTypeCode: defectFilter || undefined}),
  );

  const revokeMutation = usePmMutation<RepairPolicyView>(() => {
    setRevokeTarget(null);
    setRevokeReason('');
    setNotice('Đã thu hồi phiên bản chính sách sửa chữa.');
    policies.retry();
  }, policies.retry);

  function submitRevoke(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!revokeTarget || !revokeReason.trim() || revokeMutation.busy || revokeMutation.canReplay) return;
    void revokeMutation.execute(key =>
      revokeRepairPolicyRevision(project, revokeTarget.id, {reason: revokeReason.trim()}, key, revokeTarget.version),
    );
  }

  return <div className="pmAdvSection">
    <section className="card pmReviewCard" aria-label="Chính sách sửa chữa">
      <div className="pmAdvHead">
        <div>
          <h2>Chính sách sửa chữa</h2>
          <p>Quản lý bản nháp, ban hành và thu hồi quy chuẩn đo đạc sửa chữa cho dự án.</p>
        </div>
        {canWrite && !showCreate && (
          <button type="button" className="primary" onClick={() => {setShowCreate(true); setNotice('');}}>
            Tạo bản nháp chính sách
          </button>
        )}
      </div>

      {!canWrite && (
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể tạo hoặc thay đổi chính sách sửa chữa."/>
      )}

      <div className="pmReviewControls">
        <label>Phạm vi hiển thị
          <select aria-label="Loại danh sách chính sách" value={kind}
            onChange={e => {setKind(e.target.value as 'REVISION' | 'DRAFT'); setSelectedDraftId(null); setRevokeTarget(null);}}>
            <option value="REVISION">Phiên bản đã ban hành</option>
            <option value="DRAFT">Bản nháp chính sách</option>
          </select>
        </label>
        <label>Loại khiếm khuyết
          <select aria-label="Lọc chính sách theo loại khiếm khuyết" value={defectFilter}
            onChange={e => setDefectFilter(e.target.value)}>
            <option value="">Tất cả loại khiếm khuyết</option>
            {POLICY_DEFECT_TYPES.map(opt => (
              <option key={opt.code} value={opt.code}>{opt.label}</option>
            ))}
          </select>
        </label>
      </div>

      {notice && <p role="status" className="pmRepairProducingResult">{notice}</p>}
      <ResourceState state={policies} loading="Đang tải danh sách chính sách sửa chữa…"/>

      {policies.data && (
        <DataTable
          rows={policies.data}
          rowKey={row => row.id}
          ariaLabel="Danh sách chính sách sửa chữa"
          emptyTitle={kind === 'DRAFT' ? 'Chưa có bản nháp chính sách nào.' : 'Chưa có phiên bản chính sách nào được ban hành.'}
          columns={[
            {key: 'defect', header: 'Loại khiếm khuyết', mobilePrimary: true, render: row => defectName(row.defectTypeCode)},
            {key: 'id', header: 'Mã', render: row => <ShortId value={row.id} label="mã chính sách" disambiguate/>},
            {key: 'checklist', header: 'Checklist', render: row => row.checklistVersion},
            {key: 'rev', header: 'Phiên bản', render: row => row.revision != null ? `Phiên bản ${row.revision}` : 'Bản nháp'},
            {key: 'state', header: 'Trạng thái', render: row => (
              <StatusPill tone={policyStateTone(row.state)}>{policyStateLabel(row.state)}</StatusPill>
            )},
            {key: 'at', header: 'Cập nhật', render: row => <span className="pmReviewNumber">{formatDateTime(row.at)}</span>},
            {key: 'action', header: 'Thao tác', render: row => (
              kind === 'DRAFT' ? (
                <button type="button" className="secondary" onClick={() => {setSelectedDraftId(row.id); setNotice('');}}>
                  Xem &amp; Sửa nháp
                </button>
              ) : (
                canWrite && row.state.toUpperCase() === 'PUBLISHED' ? (
                  <button type="button" className="secondary" onClick={() => {setRevokeTarget(row); setRevokeReason(''); revokeMutation.reset();}}>
                    Thu hồi phiên bản
                  </button>
                ) : <span>{row.applicable ? 'Đang áp dụng' : 'Không áp dụng'}</span>
              )
            )},
          ]}
        />
      )}
    </section>

    {canWrite && showCreate && (
      <PolicyDraftForm
        mode="create"
        project={project}
        onSaved={created => {
          setShowCreate(false);
          setKind('DRAFT');
          setSelectedDraftId(created.id);
          setNotice('Đã tạo bản nháp chính sách sửa chữa mới.');
          policies.retry();
        }}
        onClose={() => setShowCreate(false)}
      />
    )}

    {selectedDraftId && (
      <PolicyDraftInspector
        project={project}
        draftId={selectedDraftId}
        canWrite={canWrite}
        onChanged={msg => {
          setNotice(msg);
          policies.retry();
          if (msg.includes('ban hành')) {
            setSelectedDraftId(null);
            setKind('REVISION');
          }
        }}
        onClose={() => setSelectedDraftId(null)}
      />
    )}

    {canWrite && revokeTarget && (
      <form className="card pmReviewCard pmRepairProducingForm" aria-label="Thu hồi phiên bản chính sách" onSubmit={submitRevoke}>
        <div className="pmAdvHead">
          <div>
            <h3>Thu hồi phiên bản chính sách</h3>
            <p>{defectName(revokeTarget.defectTypeCode)} · Phiên bản {revokeTarget.revision ?? 1}</p>
          </div>
          <ShortId value={revokeTarget.id} label="mã phiên bản" disambiguate/>
        </div>
        <label>Lý do thu hồi
          <textarea rows={2} required maxLength={2000} disabled={revokeMutation.busy || revokeMutation.canReplay}
            value={revokeReason} onChange={e => setRevokeReason(e.target.value)}
            placeholder="Nêu lý do ngừng áp dụng phiên bản chính sách này"/>
        </label>
        {revokeMutation.error && <p role="alert">{revokeMutation.error}</p>}
        <div className="pmReviewControls">
          {!revokeMutation.canReplay && (
            <button className="primary" type="submit" disabled={revokeMutation.busy || !revokeReason.trim()}>
              {revokeMutation.busy ? 'Đang thu hồi…' : 'Xác nhận thu hồi'}
            </button>
          )}
          {revokeMutation.canReplay && (
            <button className="primary" type="button" disabled={revokeMutation.busy} onClick={() => void revokeMutation.execute()}>
              Gửi lại cùng yêu cầu
            </button>
          )}
          <button className="secondary" type="button" disabled={revokeMutation.busy} onClick={() => setRevokeTarget(null)}>Hủy</button>
        </div>
      </form>
    )}
  </div>;
}

// ---------------------------------------------------------------------------
// A2. Package Planning Panel (on PmRepairList)
// ---------------------------------------------------------------------------

export function PmPackagePlanningPanel({project}: {project: string}) {
  const {capabilities} = usePreviewConfig();
  const canWrite = Boolean(capabilities.manageRepairOperations);
  const packagesState = useResource(`pm-repair-packages/${project}`, signal => readRepairPackages(project, signal));
  const [selectedPackId, setSelectedPackId] = useState('');
  const effectivePackId = selectedPackId || packagesState.data?.[0]?.id || '';

  const planningState = useResource(
    effectivePackId ? `pm-package-planning/${project}/${effectivePackId}` : `pm-package-planning-idle/${project}`,
    signal => (effectivePackId ? readPackagePlanningDetail(project, effectivePackId, signal) : Promise.resolve(null)),
  );

  const [notice, setNotice] = useState('');
  const [validation, setValidation] = useState('');

  const saveMutation = usePmMutation<{version: string}>(() => {
    setNotice('Đã cập nhật kế hoạch gói sửa chữa.');
    planningState.retry();
  }, planningState.retry);

  const planning = planningState.data;
  const locked = saveMutation.busy || saveMutation.canReplay || saveMutation.denied;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!effectivePackId || !planning || locked) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get('name') ?? '').trim();
    const description = String(fields.get('description') ?? '').trim();
    const dueRaw = String(fields.get('plannedDueAt') ?? '').trim();
    const reason = String(fields.get('reason') ?? '').trim();
    if (!reason) {
      setValidation('Nhập lý do cập nhật kế hoạch gói.');
      return;
    }
    const plannedDueAt = dueRaw ? fromVietnamLocalInput(dueRaw) : null;
    if (dueRaw && !plannedDueAt) {
      setValidation('Thời hạn dự kiến chưa hợp lệ.');
      return;
    }
    setValidation('');
    setNotice('');
    const input: PackagePlanningInput = {
      name: name || null,
      description: description || null,
      plannedDueAt,
      reason,
    };
    void saveMutation.execute(key => updatePackagePlanning(project, effectivePackId, input, key, planning.version));
  }

  return <section className="card pmReviewCard" aria-label="Kế hoạch gói sửa chữa">
    <div className="pmAdvHead">
      <div>
        <h2>Kế hoạch gói sửa chữa</h2>
        <p>Cập nhật tên gói, mô tả phạm vi và hạn hoàn thành dự kiến cho từng gói sửa chữa.</p>
      </div>
    </div>

    <ResourceState state={packagesState} loading="Đang tải danh sách gói sửa chữa…"/>
    {packagesState.data && packagesState.data.length === 0 && (
      <EmptyState title="Dự án chưa có gói sửa chữa để lập kế hoạch."/>
    )}

    {packagesState.data && packagesState.data.length > 0 && <>
      <div className="pmReviewControls">
        <label>Chọn gói sửa chữa
          <select aria-label="Chọn gói sửa chữa" value={effectivePackId}
            onChange={e => {setSelectedPackId(e.target.value); setNotice(''); saveMutation.reset();}}>
            {packagesState.data.map((pack, idx) => (
              <option key={pack.id} value={pack.id}>
                {`Gói sửa chữa ${idx + 1} · ${shortToken(pack.id)}`}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ResourceState state={planningState} loading="Đang tải kế hoạch gói sửa chữa…"/>

      {planning && <>
        <dl className="pmReviewFacts">
          <div><dt>Mã gói</dt><dd><ShortId value={planning.id} label="mã gói sửa chữa" disambiguate/></dd></div>
          <div><dt>Tên gói hiện tại</dt><dd>{planning.name || 'Chưa đặt tên gói'}</dd></div>
          <div><dt>Hạn dự kiến</dt><dd className="pmReviewNumber">{formatDateTime(planning.plannedDueAt, 'Chưa thiết lập')}</dd></div>
          <div><dt>Ngày tạo gói</dt><dd className="pmReviewNumber">{formatDateTime(planning.createdAt, 'Chưa ghi nhận')}</dd></div>
        </dl>

        {!canWrite ? (
          <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể cập nhật kế hoạch gói sửa chữa."/>
        ) : (
          <form key={`${planning.id}:${planning.version}`} className="pmAdvSubCard pmRepairProducingForm"
            aria-label="Cập nhật kế hoạch gói sửa chữa" onSubmit={submit}>
            <h3>Cập nhật kế hoạch gói</h3>
            <fieldset disabled={locked}>
              <div className="pmRepairProducingGrid">
                <label>Tên gói sửa chữa
                  <input name="name" maxLength={255} defaultValue={planning.name ?? ''} placeholder="Ví dụ: Gói vá mặt đường Km 1+200"/>
                </label>
                <label>Hạn hoàn thành dự kiến (Việt Nam)
                  <input name="plannedDueAt" type="datetime-local" defaultValue={toVietnamLocalInput(planning.plannedDueAt)}/>
                </label>
              </div>
              <label>Mô tả phạm vi gói
                <textarea name="description" rows={2} maxLength={4000} defaultValue={planning.description ?? ''}
                  placeholder="Ghi chú hạng mục ưu tiên, phương án phân luồng hoặc điều phối vật tư"/>
              </label>
              <label>Lý do cập nhật
                <textarea name="reason" required rows={2} maxLength={1000} placeholder="Nêu căn cứ điều chỉnh kế hoạch gói"/>
              </label>
            </fieldset>
            {validation && <p role="alert">{validation}</p>}
            {saveMutation.error && <p role="alert">{saveMutation.error}</p>}
            {notice && <p role="status" className="pmRepairProducingResult">{notice}</p>}
            <div className="pmReviewControls">
              {!saveMutation.canReplay && (
                <button className="primary" type="submit" disabled={locked}>
                  {saveMutation.busy ? 'Đang lưu…' : 'Lưu kế hoạch gói'}
                </button>
              )}
              {saveMutation.canReplay && (
                <button className="primary" type="button" disabled={saveMutation.busy} onClick={() => void saveMutation.execute()}>
                  Gửi lại cùng yêu cầu
                </button>
              )}
            </div>
          </form>
        )}
      </>}
    </>}
  </section>;
}

// ---------------------------------------------------------------------------
// B1. Operations & Planning Tab (on PmRepairItem)
// ---------------------------------------------------------------------------

function FastTrackConfirmCard({path, item, onChanged}: {path: string; item: RepairItem; onChanged: () => void}) {
  const {capabilities} = usePreviewConfig();
  const [reason, setReason] = useState('');
  const [done, setDone] = useState(false);

  const mutation = usePmMutation<RepairItem>(() => {
    setDone(true);
    setReason('');
    onChanged();
  }, onChanged);

  if (!isFastTrackMode(item) || (item.state !== 'Reviewed' && !done)) return null;
  if (!capabilities.confirmRepair || mutation.denied) {
    return <ReadOnlyBanner note="Phiên này không có quyền xác nhận hoàn tất Fast Track."/>;
  }

  const locked = mutation.busy || mutation.canReplay || done;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !reason.trim()) return;
    void mutation.execute(key => confirmFinalRepair(path, reason.trim(), key, item.version));
  }

  return <form className="card pmReviewCard pmRepairProducingForm" aria-label="Xác nhận hoàn tất Fast Track" onSubmit={submit}>
    <h2>Xác nhận hoàn tất Fast Track</h2>
    <p>Hạng mục xử lý cấp bách đã qua bước rà soát. Quản lý dự án xác nhận hoàn tất để đóng nghĩa vụ sửa chữa.</p>
    <label>Lý do xác nhận hoàn tất
      <textarea rows={2} required maxLength={2000} disabled={locked} value={reason}
        onChange={e => setReason(e.target.value)} placeholder="Xác nhận chất lượng thi công và minh chứng đạt yêu cầu"/>
    </label>
    {mutation.error && <p role="alert">{mutation.error}</p>}
    {done && <p role="status" className="pmRepairProducingResult">Đã xác nhận hoàn tất hạng mục Fast Track.</p>}
    <div className="pmReviewControls">
      {!done && !mutation.canReplay && (
        <button className="primary" type="submit" disabled={locked || !reason.trim()}>
          {mutation.busy ? 'Đang xác nhận…' : 'Xác nhận hoàn tất'}
        </button>
      )}
      {mutation.canReplay && (
        <button className="primary" type="button" disabled={mutation.busy} onClick={() => void mutation.execute()}>
          Gửi lại cùng yêu cầu
        </button>
      )}
    </div>
  </form>;
}

function FastTrackCorrectionCard({path, item, onChanged}: {path: string; item: RepairItem; onChanged: () => void}) {
  const {capabilities} = usePreviewConfig();
  const [result, setResult] = useState<CorrectionInput['result'] | ''>('');
  const [reason, setReason] = useState('');
  const [basisText, setBasisText] = useState('');
  const [done, setDone] = useState(false);

  const mutation = usePmMutation<{id: string; itemId: string; supersedesDecisionId: string; itemState: string}>(() => {
    setDone(true);
    setResult('');
    setReason('');
    setBasisText('');
    onChanged();
  }, onChanged);

  const head = isFastTrackMode(item) && ['Confirmed', 'CorrectionRequired'].includes(item.state)
    ? item.effectiveDecisionId : undefined;
  if (!head && !done) return null;
  if (!capabilities.correctRepair || mutation.denied) {
    return <ReadOnlyBanner note="Phiên này không có quyền đính chính quyết định Fast Track."/>;
  }

  const locked = mutation.busy || mutation.canReplay || done;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!head || locked || !result || !reason.trim() || !basisText.trim()) return;
    const input: CorrectionInput = {
      supersedesDecisionId: head,
      result,
      reason: reason.trim(),
      basis: {text: basisText.trim(), evidenceReferenceIds: []},
    };
    void mutation.execute(key => correctRepair(path, input, key, item.version));
  }

  return <form className="card pmReviewCard pmRepairProducingForm" aria-label="Đính chính quyết định Fast Track" onSubmit={submit}>
    <h2>Đính chính quyết định Fast Track</h2>
    {head && <p>Quyết định hiện hành: <ShortId value={head} label="mã quyết định" disambiguate/></p>}
    <fieldset disabled={locked}>
      <label>Kết quả điều chỉnh
        <select value={result} required onChange={e => setResult(e.target.value as CorrectionInput['result'] | '')}>
          <option value="">Chọn kết quả điều chỉnh</option>
          {Object.entries(correctionResults).map(([code, label]) => (
            <option key={code} value={code}>{label}</option>
          ))}
        </select>
      </label>
      <label>Lý do đính chính
        <textarea rows={2} required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)}
          placeholder="Nêu lý do điều chỉnh quyết định trước đó"/>
      </label>
      <label>Căn cứ đính chính
        <textarea rows={2} required maxLength={2000} value={basisText} onChange={e => setBasisText(e.target.value)}
          placeholder="Nêu căn cứ kiểm tra lại tại hiện trường hoặc hồ sơ đối chiếu"/>
      </label>
    </fieldset>
    {mutation.error && <p role="alert">{mutation.error}</p>}
    {done && <p role="status" className="pmRepairProducingResult">Đã ghi nhận đính chính quyết định Fast Track.</p>}
    <div className="pmReviewControls">
      {!done && !mutation.canReplay && (
        <button className="primary" type="submit" disabled={locked || !result || !reason.trim() || !basisText.trim()}>
          {mutation.busy ? 'Đang gửi…' : 'Gửi đính chính quyết định'}
        </button>
      )}
      {mutation.canReplay && (
        <button className="primary" type="button" disabled={mutation.busy} onClick={() => void mutation.execute()}>
          Gửi lại cùng yêu cầu
        </button>
      )}
    </div>
  </form>;
}

function ItemPlanningCard({project, pack, itemId}: {project: string; pack: string; itemId: string}) {
  const {capabilities} = usePreviewConfig();
  const canWrite = Boolean(capabilities.manageRepairOperations);
  const planningState = useResource(
    `pm-item-planning/${project}/${pack}/${itemId}`,
    signal => readItemPlanning(project, pack, itemId, signal),
  );
  const [notice, setNotice] = useState('');
  const [validation, setValidation] = useState('');

  const mutation = usePmMutation<{version: string}>(() => {
    setNotice('Đã cập nhật kế hoạch hạng mục sửa chữa.');
    planningState.retry();
  }, planningState.retry);

  const planning = planningState.data;
  const locked = mutation.busy || mutation.canReplay || mutation.denied;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!planning || locked) return;
    const fields = new FormData(event.currentTarget);
    const qtyRaw = String(fields.get('plannedQuantity') ?? '').trim();
    const unit = String(fields.get('plannedUnit') ?? '').trim();
    const materials = String(fields.get('plannedMaterials') ?? '').trim();
    const reason = String(fields.get('reason') ?? '').trim();

    const hasQty = qtyRaw !== '';
    const hasUnit = unit !== '';
    if (hasQty !== hasUnit) {
      setValidation('Khi nhập khối lượng dự kiến, cần điền đầy đủ cả số lượng và đơn vị tính.');
      return;
    }
    const qty = hasQty ? Number(qtyRaw) : null;
    if (qty !== null && (!Number.isFinite(qty) || qty <= 0)) {
      setValidation('Khối lượng dự kiến phải là số dương.');
      return;
    }
    if (!reason) {
      setValidation('Nhập lý do cập nhật kế hoạch hạng mục.');
      return;
    }
    setValidation('');
    setNotice('');
    const input: ItemPlanningInput = {
      plannedQuantity: qty,
      plannedUnit: hasUnit ? unit : null,
      plannedMaterials: materials || null,
      reason,
    };
    void mutation.execute(key => updateItemPlanning(project, pack, itemId, input, key, planning.version));
  }

  return <section className="card pmReviewCard" aria-label="Kế hoạch hạng mục sửa chữa">
    <h2>Kế hoạch khối lượng &amp; vật tư hạng mục</h2>
    <ResourceState state={planningState} loading="Đang tải kế hoạch hạng mục…"/>
    {planning && <>
      <dl className="pmReviewFacts">
        <div>
          <dt>Khối lượng dự kiến</dt>
          <dd className="pmReviewNumber">
            {planning.plannedQuantity != null ? `${planning.plannedQuantity.toLocaleString('vi-VN')} ${planning.plannedUnit ?? ''}`.trim() : 'Chưa thiết lập'}
          </dd>
        </div>
        <div>
          <dt>Vật tư dự kiến</dt>
          <dd>{planning.plannedMaterials || 'Chưa ghi nhận'}</dd>
        </div>
      </dl>

      {!canWrite ? (
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể cập nhật kế hoạch hạng mục."/>
      ) : (
        <form key={`${planning.id}:${planning.version}`} className="pmAdvSubCard pmRepairProducingForm"
          aria-label="Cập nhật kế hoạch hạng mục" onSubmit={submit}>
          <h3>Cập nhật kế hoạch hạng mục</h3>
          <fieldset disabled={locked}>
            <div className="pmRepairProducingGrid">
              <label>Khối lượng dự kiến
                <input name="plannedQuantity" type="number" min="0.001" step="0.001"
                  defaultValue={planning.plannedQuantity ?? ''} placeholder="Ví dụ: 12.5"/>
              </label>
              <label>Đơn vị tính
                <input name="plannedUnit" maxLength={32} defaultValue={planning.plannedUnit ?? ''} placeholder="Ví dụ: m2, m3, tấn"/>
              </label>
            </div>
            <label>Vật tư dự kiến
              <textarea name="plannedMaterials" rows={2} maxLength={4000} defaultValue={planning.plannedMaterials ?? ''}
                placeholder="Bê tông nhựa nóng hạt mịn, nhũ tương dính bám…"/>
            </label>
            <label>Lý do cập nhật
              <textarea name="reason" required rows={2} maxLength={1000} placeholder="Nêu căn cứ cập nhật khối lượng và vật tư"/>
            </label>
          </fieldset>
          {validation && <p role="alert">{validation}</p>}
          {mutation.error && <p role="alert">{mutation.error}</p>}
          {notice && <p role="status" className="pmRepairProducingResult">{notice}</p>}
          <div className="pmReviewControls">
            {!mutation.canReplay && (
              <button className="primary" type="submit" disabled={locked}>
                {mutation.busy ? 'Đang lưu…' : 'Lưu kế hoạch hạng mục'}
              </button>
            )}
            {mutation.canReplay && (
              <button className="primary" type="button" disabled={mutation.busy} onClick={() => void mutation.execute()}>
                Gửi lại cùng yêu cầu
              </button>
            )}
          </div>
        </form>
      )}
    </>}
  </section>;
}

function HandoverFields({
  project,
  enabled,
  onToggle,
  recipientId,
  onRecipientChange,
  firstStartId,
  onFirstStartChange,
  performedPortion,
  onPortionChange,
  safetyState,
  onSafetyChange,
}: {
  project: string;
  enabled: boolean;
  onToggle: (next: boolean) => void;
  recipientId: string;
  onRecipientChange: (v: string) => void;
  firstStartId: string;
  onFirstStartChange: (v: string) => void;
  performedPortion: string;
  onPortionChange: (v: string) => void;
  safetyState: string;
  onSafetyChange: (v: string) => void;
}) {
  const membersState = useResource(
    enabled ? `pm-handover-members/${project}` : `pm-handover-members-idle/${project}`,
    signal => (enabled ? pages<ProjectMember>(`/projects/${encodeURIComponent(project)}/members`, signal) : Promise.resolve([])),
  );
  const activeMembers = (membersState.data ?? []).filter(m => m.status?.toUpperCase() === 'ACTIVE');

  return <div className="pmAdvSubCard">
    <label className="pmAdvCheckRow">
      <input type="checkbox" checked={enabled} onChange={e => onToggle(e.target.checked)}/>
      <span>Kèm biên bản bàn giao hiện trường (nếu đội đã bắt đầu thi công)</span>
    </label>
    {enabled && <>
      <ResourceState state={membersState} loading="Đang tải nhân sự nhận bàn giao…"/>
      <div className="pmRepairProducingGrid">
        <label>Người nhận bàn giao
          <select value={recipientId} required onChange={e => onRecipientChange(e.target.value)}>
            <option value="">Chọn người nhận bàn giao</option>
            {activeMembers.map(m => (
              <option key={m.userId} value={m.userId}>
                {m.displayName || m.fullName || 'Thành viên dự án'}
              </option>
            ))}
          </select>
        </label>
        <label>Mã sự kiện bắt đầu hiện trường
          <input value={firstStartId} required onChange={e => onFirstStartChange(e.target.value)}
            placeholder="Nhập mã mốc bắt đầu nếu đã thi công"/>
        </label>
      </div>
      <label>Phần việc đã thực hiện
        <textarea rows={2} required maxLength={2000} value={performedPortion} onChange={e => onPortionChange(e.target.value)}
          placeholder="Mô tả khối lượng đã thi công trước khi chuyển tiếp hoặc hủy"/>
      </label>
      <label>Tình trạng an toàn hiện trường
        <textarea rows={2} required maxLength={2000} value={safetyState} onChange={e => onSafetyChange(e.target.value)}
          placeholder="Mô tả rào chắn, biển báo và điều kiện an toàn giao thông hiện tại"/>
      </label>
    </>}
  </div>;
}

export function PmRepairOperationsTab({
  project,
  pack,
  item,
  onChanged,
}: {
  project: string;
  pack: string;
  item: RepairItem;
  onChanged: () => void;
}) {
  const {capabilities} = usePreviewConfig();
  const canOperate = Boolean(capabilities.manageRepairOperations);
  const itemPath = pmRepairItemPath(project, pack, item.id);

  // Review request state
  const [reviewReason, setReviewReason] = useState('');
  const [reviewReceipt, setReviewReceipt] = useState<RepairReviewRequestView>();
  const reviewMutation = usePmMutation<RepairReviewRequestView>(saved => {
    setReviewReceipt(saved);
    setReviewReason('');
    onChanged();
  }, onChanged);

  // Cancellation state
  const [cancelReason, setCancelReason] = useState('');
  const [cancelHandover, setCancelHandover] = useState(false);
  const [cancelRecipient, setCancelRecipient] = useState('');
  const [cancelFirstStart, setCancelFirstStart] = useState('');
  const [cancelPortion, setCancelPortion] = useState('');
  const [cancelSafety, setCancelSafety] = useState('');
  const [cancelValidation, setCancelValidation] = useState('');
  const [cancelReceipt, setCancelReceipt] = useState<RepairLifecycleView>();
  const cancelMutation = usePmMutation<RepairLifecycleView>(saved => {
    setCancelReceipt(saved);
    setCancelReason('');
    onChanged();
  }, onChanged);

  // Normal successor state
  const [succPlan, setSuccPlan] = useState(item.repairPlan ?? '');
  const [succChecklist, setSuccChecklist] = useState(item.checklistVersion ?? 'checklist-2026.12');
  const [succReason, setSuccReason] = useState('');
  const [succHandover, setSuccHandover] = useState(false);
  const [succRecipient, setSuccRecipient] = useState('');
  const [succFirstStart, setSuccFirstStart] = useState('');
  const [succPortion, setSuccPortion] = useState('');
  const [succSafety, setSuccSafety] = useState('');
  const [succValidation, setSuccValidation] = useState('');
  const [succReceipt, setSuccReceipt] = useState<RepairLifecycleView>();
  const succMutation = usePmMutation<RepairLifecycleView>(saved => {
    setSuccReceipt(saved);
    setSuccReason('');
    onChanged();
  }, onChanged);

  function buildHandover(
    enabled: boolean,
    firstStartId: string,
    recipientUserId: string,
    performedPortion: string,
    safetyState: string,
  ): RepairLifecycleHandoverInput | null | 'invalid' {
    if (!enabled) return null;
    if (!firstStartId.trim() || !recipientUserId || !performedPortion.trim() || !safetyState.trim()) return 'invalid';
    return {
      firstStartId: firstStartId.trim(),
      recipientUserId,
      performedPortion: performedPortion.trim(),
      safetyState: safetyState.trim(),
    };
  }

  function submitReviewRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (reviewMutation.busy || reviewMutation.canReplay || !reviewReason.trim()) return;
    void reviewMutation.execute(key =>
      requestRepairReview(itemPath, {reason: reviewReason.trim()}, key, item.version),
    );
  }

  function submitCancel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cancelMutation.busy || cancelMutation.canReplay) return;
    if (!cancelReason.trim()) {
      setCancelValidation('Nhập lý do hủy hạng mục sửa chữa.');
      return;
    }
    const handover = buildHandover(cancelHandover, cancelFirstStart, cancelRecipient, cancelPortion, cancelSafety);
    if (handover === 'invalid') {
      setCancelValidation('Điền đủ thông tin bàn giao hiện trường hoặc bỏ chọn mục bàn giao.');
      return;
    }
    setCancelValidation('');
    const input: RepairCancellationInput = {reason: cancelReason.trim(), handover};
    void cancelMutation.execute(key => cancelRepairItem(itemPath, input, key, item.version));
  }

  function submitSuccessor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (succMutation.busy || succMutation.canReplay) return;
    if (!succPlan.trim() || !succChecklist.trim() || !succReason.trim()) {
      setSuccValidation('Nhập đủ phương án sửa chữa mới, phiên bản checklist và lý do chuyển tiếp.');
      return;
    }
    const handover = buildHandover(succHandover, succFirstStart, succRecipient, succPortion, succSafety);
    if (handover === 'invalid') {
      setSuccValidation('Điền đủ thông tin bàn giao hiện trường hoặc bỏ chọn mục bàn giao.');
      return;
    }
    setSuccValidation('');
    const input: RepairNormalContinuationInput = {
      repairPlan: succPlan.trim(),
      checklistVersion: succChecklist.trim(),
      reason: succReason.trim(),
      handover,
    };
    void succMutation.execute(key => createNormalRepairSuccessor(itemPath, input, key, item.version));
  }

  return <div className="pmAdvSection">
    <FastTrackConfirmCard path={itemPath} item={item} onChanged={onChanged}/>
    <FastTrackCorrectionCard path={itemPath} item={item} onChanged={onChanged}/>
    <ItemPlanningCard project={project} pack={pack} itemId={item.id}/>

    <section className="card pmReviewCard" aria-label="Vòng đời và chuyển đổi hạng mục">
      <h2>Vòng đời &amp; Chuyển đổi hạng mục</h2>
      {!canOperate ? (
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể thực hiện thao tác vòng đời hạng mục."/>
      ) : (
        <div className="pmAdvActionGrid">
          {/* 1. Review Request */}
          <form className="pmAdvSubCard pmRepairProducingForm" aria-label="Yêu cầu rà soát lại" onSubmit={submitReviewRequest}>
            <h3>Yêu cầu rà soát lại</h3>
            <p>Gửi đề nghị xem xét lại quyết định hoặc hồ sơ hiện hành của hạng mục sửa chữa.</p>
            <label>Lý do yêu cầu rà soát lại
              <textarea rows={2} required maxLength={2000} disabled={reviewMutation.busy || reviewMutation.canReplay}
                value={reviewReason} onChange={e => setReviewReason(e.target.value)}
                placeholder="Nêu rõ nội dung cần rà soát lại"/>
            </label>
            {reviewMutation.error && <p role="alert">{reviewMutation.error}</p>}
            {reviewReceipt && (
              <p role="status" className="pmRepairProducingResult">
                Đã gửi yêu cầu rà soát lại (<ShortId value={reviewReceipt.id} label="mã yêu cầu" disambiguate/>).
              </p>
            )}
            <div className="pmReviewControls">
              {!reviewMutation.canReplay && (
                <button className="primary" type="submit" disabled={reviewMutation.busy || !reviewReason.trim()}>
                  {reviewMutation.busy ? 'Đang gửi…' : 'Gửi yêu cầu rà soát lại'}
                </button>
              )}
              {reviewMutation.canReplay && (
                <button className="primary" type="button" disabled={reviewMutation.busy} onClick={() => void reviewMutation.execute()}>
                  Gửi lại cùng yêu cầu
                </button>
              )}
            </div>
          </form>

          {/* 2. Normal Successor */}
          {item.state !== 'Confirmed' && (
            <form className="pmAdvSubCard pmRepairProducingForm" aria-label="Tạo hạng mục kế tiếp quy trình thường" onSubmit={submitSuccessor}>
              <h3>Tạo hạng mục kế tiếp quy trình thường</h3>
              <p>Chuyển tiếp nghĩa vụ sang hạng mục sửa chữa thường mới khi cần lập lại phương án hoặc chuyển từ cấp bách sang thường.</p>
              <fieldset disabled={succMutation.busy || succMutation.canReplay}>
                <label>Phương án sửa chữa mới
                  <textarea rows={2} required maxLength={2000} value={succPlan} onChange={e => setSuccPlan(e.target.value)}
                    placeholder="Mô tả phương án thi công quy trình thường"/>
                </label>
                <div className="pmRepairProducingGrid">
                  <label>Phiên bản checklist
                    <input required maxLength={200} value={succChecklist} onChange={e => setSuccChecklist(e.target.value)}/>
                  </label>
                  <label>Lý do chuyển tiếp
                    <input required maxLength={2000} value={succReason} onChange={e => setSuccReason(e.target.value)}
                      placeholder="Nêu lý do tạo hạng mục kế tiếp"/>
                  </label>
                </div>
                <HandoverFields
                  project={project}
                  enabled={succHandover}
                  onToggle={setSuccHandover}
                  recipientId={succRecipient}
                  onRecipientChange={setSuccRecipient}
                  firstStartId={succFirstStart}
                  onFirstStartChange={setSuccFirstStart}
                  performedPortion={succPortion}
                  onPortionChange={setSuccPortion}
                  safetyState={succSafety}
                  onSafetyChange={setSuccSafety}
                />
              </fieldset>
              {succValidation && <p role="alert">{succValidation}</p>}
              {succMutation.error && <p role="alert">{succMutation.error}</p>}
              {succReceipt && (
                <p role="status" className="pmRepairProducingResult">
                  Đã tạo hạng mục kế tiếp quy trình thường
                  {succReceipt.successorItemId && <> (<ShortId value={succReceipt.successorItemId} label="mã hạng mục kế tiếp" disambiguate/>)</>}.
                </p>
              )}
              <div className="pmReviewControls">
                {!succMutation.canReplay && (
                  <button className="primary" type="submit" disabled={succMutation.busy}>
                    {succMutation.busy ? 'Đang tạo…' : 'Tạo hạng mục kế tiếp'}
                  </button>
                )}
                {succMutation.canReplay && (
                  <button className="primary" type="button" disabled={succMutation.busy} onClick={() => void succMutation.execute()}>
                    Gửi lại cùng yêu cầu
                  </button>
                )}
              </div>
            </form>
          )}

          {/* 3. Cancel Item */}
          {cancelReceipt && (item.state === 'Cancelled' || item.state === 'Confirmed') && (
            <p role="status" className="pmRepairProducingResult">Đã hủy hạng mục sửa chữa.</p>
          )}
          {item.state !== 'Cancelled' && item.state !== 'Confirmed' && (
            <form className="pmAdvSubCard pmRepairProducingForm" aria-label="Hủy hạng mục sửa chữa" onSubmit={submitCancel}>
              <h3>Hủy hạng mục sửa chữa</h3>
              <p className="pmAdvDangerNote">Hủy hạng mục không làm hoàn tất nghĩa vụ sửa chữa. Chỉ thực hiện khi phương án không thể tiếp tục.</p>
              <fieldset disabled={cancelMutation.busy || cancelMutation.canReplay}>
                <label>Lý do hủy hạng mục
                  <textarea rows={2} required maxLength={2000} value={cancelReason} onChange={e => setCancelReason(e.target.value)}
                    placeholder="Nêu rõ nguyên nhân hủy hạng mục sửa chữa"/>
                </label>
                <HandoverFields
                  project={project}
                  enabled={cancelHandover}
                  onToggle={setCancelHandover}
                  recipientId={cancelRecipient}
                  onRecipientChange={setCancelRecipient}
                  firstStartId={cancelFirstStart}
                  onFirstStartChange={setCancelFirstStart}
                  performedPortion={cancelPortion}
                  onPortionChange={setCancelPortion}
                  safetyState={cancelSafety}
                  onSafetyChange={setCancelSafety}
                />
              </fieldset>
              {cancelValidation && <p role="alert">{cancelValidation}</p>}
              {cancelMutation.error && <p role="alert">{cancelMutation.error}</p>}
              {cancelReceipt && (
                <p role="status" className="pmRepairProducingResult">Đã hủy hạng mục sửa chữa.</p>
              )}
              <div className="pmReviewControls">
                {!cancelMutation.canReplay && (
                  <button className="primary" type="submit" disabled={cancelMutation.busy}>
                    {cancelMutation.busy ? 'Đang hủy…' : 'Xác nhận hủy hạng mục'}
                  </button>
                )}
                {cancelMutation.canReplay && (
                  <button className="primary" type="button" disabled={cancelMutation.busy} onClick={() => void cancelMutation.execute()}>
                    Gửi lại cùng yêu cầu
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  </div>;
}

// ---------------------------------------------------------------------------
// B2. Notification Supervisor Tab (FastTrack, on PmRepairItem)
// ---------------------------------------------------------------------------

export function PmNotificationSupervisorTab({
  project,
  pack,
  item,
}: {
  project: string;
  pack: string;
  item: RepairItem;
}) {
  const {capabilities} = usePreviewConfig();
  const canManage = Boolean(capabilities.manageNotificationSupervisor);
  const itemPath = pmRepairItemPath(project, pack, item.id);

  const assignmentState = useResource(
    `pm-notif-sup/${project}/${pack}/${item.id}`,
    signal => readNotificationSupervisor(itemPath, signal),
  );
  const supervisorsState = useResource(
    `pm-supervisors/${project}`,
    signal => pages<ProjectMember>(`/projects/${encodeURIComponent(project)}/members?role=SUPERVISOR`, signal),
  );

  const activeSupervisors = useMemo(
    () => (supervisorsState.data ?? []).filter(m => m.status?.toUpperCase() === 'ACTIVE' && m.role?.toUpperCase() === 'SUPERVISOR'),
    [supervisorsState.data],
  );

  const [selectedSupId, setSelectedSupId] = useState('');
  const [notice, setNotice] = useState('');

  const saveMutation = usePmMutation<NotificationSupervisorView>(() => {
    setNotice('Đã cập nhật Giám sát viên nhận thông báo Fast Track.');
    assignmentState.retry();
  }, assignmentState.retry);

  const revokeMutation = usePmMutation<void>(() => {
    setNotice('Đã gỡ Giám sát viên nhận thông báo Fast Track.');
    assignmentState.retry();
  }, assignmentState.retry);

  const current = assignmentState.data;
  const currentName = useMemo(() => {
    if (!current) return '';
    const match = (supervisorsState.data ?? []).find(m => m.userId === current.supervisorId);
    return match?.displayName || match?.fullName || '';
  }, [current, supervisorsState.data]);

  const isActive = Boolean(current && !current.revokedAt && current.status?.toUpperCase() !== 'REVOKED');
  const busy = saveMutation.busy || revokeMutation.busy;

  function submitAssign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || saveMutation.canReplay || !selectedSupId) return;
    setNotice('');
    void saveMutation.execute(key =>
      setNotificationSupervisor(itemPath, selectedSupId, key, current?.version ?? null),
    );
  }

  function handleRevoke() {
    if (!current || !isActive || busy || revokeMutation.canReplay) return;
    setNotice('');
    void revokeMutation.execute(key => revokeNotificationSupervisor(itemPath, key, current.version));
  }

  return <section className="card pmReviewCard" aria-label="Giám sát viên nhận cảnh báo Fast Track">
    <div className="pmAdvHead">
      <div>
        <h2>Giám sát viên nhận cảnh báo Fast Track</h2>
        <p>Chỉ định hoặc gỡ Giám sát viên nhận thông báo khi đội hiện trường triển khai sửa chữa cấp bách.</p>
      </div>
      {current && (
        <StatusPill tone={isActive ? 'ok' : 'neutral'}>{isActive ? 'Đang hoạt động' : 'Đã gỡ phân công'}</StatusPill>
      )}
    </div>

    <ResourceState state={assignmentState} loading="Đang tải thông tin Giám sát viên nhận cảnh báo…"/>

    {assignmentState.data !== undefined && !assignmentState.error && (
      current ? (
        <dl className="pmReviewFacts">
          <div><dt>Mã phân công</dt><dd><ShortId value={current.assignmentId} label="mã phân công" disambiguate/></dd></div>
          <div>
            <dt>Giám sát viên</dt>
            <dd>{currentName || <ShortId value={current.supervisorId} label="mã giám sát viên" disambiguate/>}</dd>
          </div>
          <div><dt>Phân công lúc</dt><dd className="pmReviewNumber">{formatDateTime(current.assignedAt)}</dd></div>
          {current.revokedAt && (
            <div><dt>Đã gỡ lúc</dt><dd className="pmReviewNumber">{formatDateTime(current.revokedAt)}</dd></div>
          )}
        </dl>
      ) : (
        <EmptyState title="Chưa phân công Giám sát viên nhận thông báo Fast Track cho hạng mục này."/>
      )
    )}

    {!canManage || saveMutation.denied || revokeMutation.denied ? (
      <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể thay đổi Giám sát viên nhận cảnh báo."/>
    ) : (
      <form className="pmAdvSubCard pmRepairProducingForm" aria-label="Cập nhật Giám sát viên nhận cảnh báo" onSubmit={submitAssign}>
        <h3>{current ? 'Đổi Giám sát viên nhận cảnh báo' : 'Chọn Giám sát viên nhận cảnh báo'}</h3>
        <ResourceState state={supervisorsState} loading="Đang tải danh sách Giám sát viên…"/>
        <label>Giám sát viên dự án
          <select aria-label="Giám sát viên dự án" value={selectedSupId} disabled={busy || saveMutation.canReplay}
            onChange={e => setSelectedSupId(e.target.value)}>
            <option value="">Chọn Giám sát viên</option>
            {activeSupervisors.map(sup => (
              <option key={sup.userId} value={sup.userId}>
                {sup.displayName || sup.fullName || 'Giám sát viên'}
              </option>
            ))}
          </select>
        </label>
        {saveMutation.error && <p role="alert">{saveMutation.error}</p>}
        {revokeMutation.error && <p role="alert">{revokeMutation.error}</p>}
        {notice && <p role="status" className="pmRepairProducingResult">{notice}</p>}
        <div className="pmReviewControls">
          {!saveMutation.canReplay && (
            <button className="primary" type="submit" disabled={busy || !selectedSupId}>
              {saveMutation.busy ? 'Đang lưu…' : 'Lưu Giám sát viên nhận cảnh báo'}
            </button>
          )}
          {saveMutation.canReplay && (
            <button className="primary" type="button" disabled={busy} onClick={() => void saveMutation.execute()}>
              Gửi lại cùng yêu cầu
            </button>
          )}
          {isActive && !revokeMutation.canReplay && (
            <button className="secondary" type="button" disabled={busy} onClick={handleRevoke}>
              {revokeMutation.busy ? 'Đang gỡ…' : 'Gỡ Giám sát viên'}
            </button>
          )}
          {revokeMutation.canReplay && (
            <button className="secondary" type="button" disabled={busy} onClick={() => void revokeMutation.execute()}>
              Gửi lại yêu cầu gỡ
            </button>
          )}
        </div>
      </form>
    )}
  </section>;
}

// ---------------------------------------------------------------------------
// B3. Temporary Safety Obligations & Safety Measures Tab (on PmRepairItem)
// ---------------------------------------------------------------------------

function SafetyMeasureResolveForm({
  itemPath,
  measure,
  fallbackObligationVersion,
  onResolved,
  onClose,
}: {
  itemPath: string;
  measure: RepairSafetyView;
  fallbackObligationVersion?: string;
  onResolved: () => void;
  onClose: () => void;
}) {
  const checks = measure.checks ?? [];
  const defaultCheckId = measure.currentCheckId || checks[checks.length - 1]?.id || '';
  const [checkId, setCheckId] = useState(defaultCheckId);
  const [outcome, setOutcome] = useState<'REMOVED' | 'REPLACED'>('REMOVED');
  const [conditionSatisfied, setConditionSatisfied] = useState(false);
  const [checklistConfirmation, setChecklistConfirmation] = useState('');
  const [reason, setReason] = useState('');
  const selectedCheck = checks.find(c => c.id === checkId);
  const candidateEvidenceIds = useMemo(() => {
    const fromCheck = selectedCheck?.evidenceLinkIds ?? [];
    if (fromCheck.length > 0) return fromCheck;
    return (measure.eligibleEvidenceLinks ?? []).map(link => link.evidenceLinkId);
  }, [selectedCheck, measure.eligibleEvidenceLinks]);

  const [selectedEvidence, setSelectedEvidence] = useState<string[]>(() => candidateEvidenceIds.slice(0, 1));
  const [validation, setValidation] = useState('');

  const mutation = usePmMutation<RepairSafetyView>(() => {
    onResolved();
  }, onResolved);

  const locked = mutation.busy || mutation.canReplay || mutation.denied;
  const obligationVersion = measure.obligation?.version || fallbackObligationVersion || '';

  function toggleEvidence(id: string) {
    setSelectedEvidence(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (!checkId) {
      setValidation('Cần có ít nhất một lượt kiểm tra an toàn để xác nhận kết thúc.');
      return;
    }
    if (!conditionSatisfied) {
      setValidation('Cần đánh dấu xác nhận đã đáp ứng đủ điều kiện gỡ bỏ hoặc thay thế.');
      return;
    }
    if (!checklistConfirmation.trim() || !reason.trim()) {
      setValidation('Nhập đủ nội dung xác nhận checklist và lý do kết thúc.');
      return;
    }
    const evidenceIds = selectedEvidence.filter(id => candidateEvidenceIds.includes(id));
    if (evidenceIds.length === 0) {
      setValidation('Chọn ít nhất một minh chứng đối chiếu từ lượt kiểm tra.');
      return;
    }
    if (!obligationVersion) {
      setValidation('Chưa xác định được phiên bản nghĩa vụ an toàn. Hãy tải lại.');
      return;
    }
    setValidation('');
    const input: RepairSafetyResolveInput = {
      checkId,
      outcome,
      conditionSatisfied,
      checklistConfirmation: checklistConfirmation.trim(),
      reason: reason.trim(),
      evidenceIds,
      obligationVersion,
    };
    void mutation.execute(key => resolveSafetyMeasure(itemPath, measure.id, input, key, measure.version));
  }

  return <form className="pmAdvSubCard pmRepairProducingForm" aria-label="Xác nhận kết thúc biện pháp an toàn" onSubmit={submit}>
    <h3>Xác nhận gỡ bỏ / kết thúc biện pháp an toàn</h3>
    <fieldset disabled={locked}>
      <div className="pmRepairProducingGrid">
        <label>Lượt kiểm tra căn cứ
          <select value={checkId} required onChange={e => {
            const nextId = e.target.value;
            setCheckId(nextId);
            const nextCheck = checks.find(c => c.id === nextId);
            setSelectedEvidence(nextCheck?.evidenceLinkIds?.slice(0, 1) ?? []);
          }}>
            {checks.length === 0 && <option value="">Chưa có lượt kiểm tra</option>}
            {checks.map((c, idx) => (
              <option key={c.id} value={c.id}>
                {`Lượt kiểm tra ${idx + 1} · ${formatDateTime(c.at)} · ${safetyCheckResultLabel(c.result)}`}
              </option>
            ))}
          </select>
        </label>
        <label>Kết quả xử lý
          <select value={outcome} onChange={e => setOutcome(e.target.value as 'REMOVED' | 'REPLACED')}>
            <option value="REMOVED">Đã gỡ bỏ biện pháp tạm</option>
            <option value="REPLACED">Đã thay thế biện pháp mới</option>
          </select>
        </label>
      </div>
      <label className="pmAdvCheckRow">
        <input type="checkbox" checked={conditionSatisfied} onChange={e => setConditionSatisfied(e.target.checked)}/>
        <span>Xác nhận đã đáp ứng đủ điều kiện gỡ bỏ / thay thế theo quy định</span>
      </label>
      <label>Xác nhận checklist an toàn
        <input required maxLength={2000} value={checklistConfirmation} onChange={e => setChecklistConfirmation(e.target.value)}
          placeholder="Ví dụ: Đã đối chiếu ảnh hoàn trả mặt đường và thu hồi rào chắn"/>
      </label>
      <div>
        <strong>Minh chứng đối chiếu</strong>
        {candidateEvidenceIds.length === 0 ? (
          <p>Chưa có minh chứng gắn với lượt kiểm tra này.</p>
        ) : (
          <div className="pmAdvEvidenceChecks">
            {candidateEvidenceIds.map((evId, idx) => (
              <label key={evId} className="pmAdvCheckRow">
                <input type="checkbox" checked={selectedEvidence.includes(evId)} onChange={() => toggleEvidence(evId)}/>
                <span>{`Minh chứng ${idx + 1} · ${shortToken(evId)}`}</span>
              </label>
            ))}
          </div>
        )}
      </div>
      <label>Lý do kết thúc biện pháp
        <textarea rows={2} required maxLength={2000} value={reason} onChange={e => setReason(e.target.value)}
          placeholder="Nêu căn cứ kết thúc nghĩa vụ an toàn tạm thời"/>
      </label>
    </fieldset>
    {validation && <p role="alert">{validation}</p>}
    {mutation.error && <p role="alert">{mutation.error}</p>}
    <div className="pmReviewControls">
      {!mutation.canReplay && (
        <button className="primary" type="submit" disabled={locked}>
          {mutation.busy ? 'Đang xác nhận…' : 'Xác nhận kết thúc biện pháp'}
        </button>
      )}
      {mutation.canReplay && (
        <button className="primary" type="button" disabled={mutation.busy} onClick={() => void mutation.execute()}>
          Gửi lại cùng yêu cầu
        </button>
      )}
      <button className="secondary" type="button" disabled={mutation.busy} onClick={onClose}>Đóng</button>
    </div>
  </form>;
}

async function readSafetyMeasuresBundle(itemPath: string, signal: AbortSignal): Promise<RepairSafetyView[]> {
  const list = await readSafetyMeasureIds(itemPath, signal);
  const ids = list.measureIds ?? [];
  if (ids.length === 0) return [];
  return Promise.all(ids.map(id => readSafetyMeasure(itemPath, id, signal)));
}

export function PmRepairSafetyTab({
  project,
  pack,
  item,
  onChanged,
}: {
  project: string;
  pack: string;
  item: RepairItem;
  onChanged: () => void;
}) {
  const {capabilities} = usePreviewConfig();
  const canOperate = Boolean(capabilities.manageRepairOperations);
  const itemPath = pmRepairItemPath(project, pack, item.id);

  const obligationsState = useResource(
    `pm-temp-safety/${project}/${pack}/${item.id}`,
    signal => readTemporarySafetyObligations(itemPath, signal),
  );
  const measuresState = useResource(
    `pm-safety-measures/${project}/${pack}/${item.id}`,
    signal => readSafetyMeasuresBundle(itemPath, signal),
  );
  const crewsState = useResource(
    canOperate ? `pm-safety-crews/${project}` : `pm-safety-crews-idle/${project}`,
    signal => (canOperate ? pages<ProjectMember>(`/projects/${encodeURIComponent(project)}/members?role=REPAIR_CREW`, signal) : Promise.resolve([])),
  );

  const [notice, setNotice] = useState('');
  const [obValidation, setObValidation] = useState('');
  const [measureValidation, setMeasureValidation] = useState('');
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [selectedObligationId, setSelectedObligationId] = useState('');
  const [selectedActorId, setSelectedActorId] = useState('');

  function refreshAll() {
    obligationsState.retry();
    measuresState.retry();
    onChanged();
  }

  const addObligationMutation = usePmMutation<TemporarySafetyObligationSourcesView>(() => {
    setNotice('Đã ghi nhận nghĩa vụ an toàn tạm thời.');
    refreshAll();
  }, refreshAll);

  const createMeasureMutation = usePmMutation<RepairSafetyView>(() => {
    setNotice('Đã lập biện pháp an toàn tạm thời.');
    refreshAll();
  }, refreshAll);

  const sources = obligationsState.data;
  const unresolvedObligations = useMemo(
    () => (sources?.items ?? []).filter(ob => !ob.resolved),
    [sources],
  );
  const activeCrews = useMemo(
    () => (crewsState.data ?? []).filter(m => m.status?.toUpperCase() === 'ACTIVE' && m.role?.toUpperCase() === 'REPAIR_CREW'),
    [crewsState.data],
  );
  const effectiveObligationId = selectedObligationId || unresolvedObligations[0]?.safetyObligationId || '';
  const effectiveActorId = selectedActorId || sources?.binding?.crewId || activeCrews[0]?.userId || '';

  function submitObligation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sources || addObligationMutation.busy || addObligationMutation.canReplay) return;
    const fields = new FormData(event.currentTarget);
    const fromMeters = Number(fields.get('fromMeters') || NaN);
    const toMeters = Number(fields.get('toMeters') || NaN);
    const offsetFromMeters = Number(fields.get('offsetFromMeters') || NaN);
    const offsetToMeters = Number(fields.get('offsetToMeters') || NaN);
    const mandatory = fields.get('mandatory') === 'on';
    const reason = String(fields.get('reason') ?? '').trim();

    if (![fromMeters, toMeters, offsetFromMeters, offsetToMeters].every(Number.isFinite) ||
        fromMeters < 0 || toMeters <= fromMeters || offsetToMeters <= offsetFromMeters) {
      setObValidation('Mốc cuối phải lớn hơn mốc đầu và độ lệch cuối phải lớn hơn độ lệch đầu.');
      return;
    }
    if (!reason) {
      setObValidation('Nhập lý do ghi nhận nghĩa vụ an toàn tạm thời.');
      return;
    }
    const routeVersionId = sources.binding?.routeVersionId
      || item.sourceContext?.scope?.routeVersionId
      || item.sourceContext?.routeVersionId
      || '';
    if (!routeVersionId || !sources.formalScope.physicalRoadId) {
      setObValidation('Thiếu thông tin tuyến đường gốc để gắn nghĩa vụ an toàn.');
      return;
    }
    setObValidation('');
    setNotice('');
    const input: TemporarySafetyObligationInput = {
      mandatory,
      reason,
      scope: {
        physicalRoadId: sources.formalScope.physicalRoadId,
        routeVersionId,
        segmentSetId: sources.binding?.segmentSetId ?? item.sourceContext?.scope?.segmentSetId ?? null,
        layoutRevisionId: sources.binding?.layoutRevisionId ?? item.sourceContext?.scope?.layoutRevisionId ?? null,
        slabId: sources.binding?.slabId ?? item.sourceContext?.scope?.slabId ?? null,
        fromMeters,
        toMeters,
        offsetFromMeters,
        offsetToMeters,
      },
    };
    void addObligationMutation.execute(key =>
      createTemporarySafetyObligation(itemPath, input, key, sources.packageVersion),
    );
  }

  function submitMeasure(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sources || createMeasureMutation.busy || createMeasureMutation.canReplay) return;
    const fields = new FormData(event.currentTarget);
    const checkSchedule = String(fields.get('checkSchedule') ?? '').trim();
    const replacementCondition = String(fields.get('replacementCondition') ?? '').trim();
    const removalCondition = String(fields.get('removalCondition') ?? '').trim();
    const reason = String(fields.get('reason') ?? '').trim();

    if (!effectiveObligationId || !effectiveActorId) {
      setMeasureValidation('Chọn nghĩa vụ an toàn tạm thời và người phụ trách hiện trường.');
      return;
    }
    if (!checkSchedule || !replacementCondition || !removalCondition || !reason) {
      setMeasureValidation('Điền đủ lịch kiểm tra, điều kiện thay thế, điều kiện gỡ bỏ và lý do.');
      return;
    }
    setMeasureValidation('');
    setNotice('');
    const input: RepairSafetyCreateInput = {
      formalRepairObligationId: sources.formalObligationId || item.obligationId || '',
      safetyObligationId: effectiveObligationId,
      responsibleActorId: effectiveActorId,
      checkSchedule,
      replacementCondition,
      removalCondition,
      reason,
    };
    void createMeasureMutation.execute(key =>
      createSafetyMeasure(itemPath, input, key, sources.itemVersion || item.version),
    );
  }

  return <div className="pmAdvSection">
    {notice && <p role="status" className="pmRepairProducingResult">{notice}</p>}

    {/* 1. Temporary Safety Obligations */}
    <section className="card pmReviewCard" aria-label="Nghĩa vụ an toàn tạm thời">
      <h2>Nghĩa vụ an toàn tạm thời</h2>
      <p>Ghi nhận và theo dõi nghĩa vụ đặt rào chắn, biển cảnh báo tạm trong thời gian chờ hoặc triển khai sửa chữa.</p>
      <ResourceState state={obligationsState} loading="Đang tải danh sách nghĩa vụ an toàn tạm thời…"/>

      {sources && <>
        <dl className="pmReviewFacts">
          <div><dt>Tuyến áp dụng</dt><dd>{sources.formalScope.routeLabel || 'Tuyến dự án'}</dd></div>
          <div>
            <dt>Phạm vi mốc</dt>
            <dd className="pmReviewNumber">{`${sources.formalScope.fromMeters} m – ${sources.formalScope.toMeters} m`}</dd>
          </div>
          <div>
            <dt>Độ lệch ngang</dt>
            <dd className="pmReviewNumber">{`${sources.formalScope.offsetFromMeters} m – ${sources.formalScope.offsetToMeters} m`}</dd>
          </div>
        </dl>

        {sources.items.length === 0 ? (
          <EmptyState title="Chưa có nghĩa vụ an toàn tạm thời nào cho hạng mục này."/>
        ) : (
          <DataTable
            rows={sources.items}
            rowKey={row => row.safetyObligationId}
            ariaLabel="Danh sách nghĩa vụ an toàn tạm thời"
            emptyTitle="Chưa có nghĩa vụ an toàn tạm thời."
            columns={[
              {key: 'id', header: 'Mã nghĩa vụ', mobilePrimary: true, render: row => <ShortId value={row.safetyObligationId} label="mã nghĩa vụ an toàn" disambiguate/>},
              {key: 'mandatory', header: 'Tính chất', render: row => row.mandatory ? 'Bắt buộc' : 'Bổ sung'},
              {key: 'scope', header: 'Phạm vi', render: row => <span className="pmReviewNumber">{`${row.scope.fromMeters}–${row.scope.toMeters} m`}</span>},
              {key: 'resolved', header: 'Trạng thái', render: row => <StatusPill tone={row.resolved ? 'ok' : 'wait'}>{row.resolved ? 'Đã xử lý' : 'Đang theo dõi'}</StatusPill>},
            ]}
          />
        )}

        {!canOperate ? (
          <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể ghi nhận nghĩa vụ hoặc biện pháp an toàn tạm thời."/>
        ) : (
          <form className="pmAdvSubCard pmRepairProducingForm" aria-label="Ghi nhận nghĩa vụ an toàn tạm thời" onSubmit={submitObligation}>
            <h3>Ghi nhận nghĩa vụ an toàn tạm thời</h3>
            <fieldset disabled={addObligationMutation.busy || addObligationMutation.canReplay}>
              <div className="pmRepairProducingGrid">
                <label>Mốc đầu (m)
                  <input name="fromMeters" type="number" min="0" step="0.001" required defaultValue={sources.formalScope.fromMeters}/>
                </label>
                <label>Mốc cuối (m)
                  <input name="toMeters" type="number" min="0" step="0.001" required defaultValue={sources.formalScope.toMeters}/>
                </label>
                <label>Lệch đầu (m)
                  <input name="offsetFromMeters" type="number" step="0.001" required defaultValue={sources.formalScope.offsetFromMeters}/>
                </label>
                <label>Lệch cuối (m)
                  <input name="offsetToMeters" type="number" step="0.001" required defaultValue={sources.formalScope.offsetToMeters}/>
                </label>
              </div>
              <label className="pmAdvCheckRow">
                <input name="mandatory" type="checkbox" defaultChecked/>
                <span>Nghĩa vụ an toàn bắt buộc trước khi đóng gói sửa chữa</span>
              </label>
              <label>Lý do ghi nhận
                <textarea name="reason" rows={2} required maxLength={2000}
                  placeholder="Nêu rủi ro an toàn giao thông cần che chắn tạm thời"/>
              </label>
            </fieldset>
            {obValidation && <p role="alert">{obValidation}</p>}
            {addObligationMutation.error && <p role="alert">{addObligationMutation.error}</p>}
            <div className="pmReviewControls">
              {!addObligationMutation.canReplay && (
                <button className="primary" type="submit" disabled={addObligationMutation.busy}>
                  {addObligationMutation.busy ? 'Đang ghi nhận…' : 'Ghi nhận nghĩa vụ an toàn'}
                </button>
              )}
              {addObligationMutation.canReplay && (
                <button className="primary" type="button" disabled={addObligationMutation.busy}
                  onClick={() => void addObligationMutation.execute()}>
                  Gửi lại cùng yêu cầu
                </button>
              )}
            </div>
          </form>
        )}
      </>}
    </section>

    {/* 2. Safety Measures & Resolution */}
    <section className="card pmReviewCard" aria-label="Biện pháp an toàn tạm thời">
      <h2>Biện pháp an toàn &amp; Xác nhận kết thúc</h2>
      <ResourceState state={measuresState} loading="Đang tải danh sách biện pháp an toàn…"/>

      {measuresState.data && measuresState.data.length === 0 && (
        <EmptyState title="Chưa có biện pháp an toàn nào được lập cho hạng mục này."/>
      )}

      {measuresState.data && measuresState.data.map((measure, index) => {
        const resolved = Boolean(measure.resolution || measure.obligation?.resolved);
        const matchedObligation = sources?.items.find(ob => ob.safetyObligationId === measure.safetyObligationId);
        return <article key={measure.id} className="pmAdvSubCard">
          <div className="pmAdvHead">
            <div>
              <h3>{`Biện pháp an toàn ${index + 1}`}</h3>
              <p>Mã biện pháp: <ShortId value={measure.id} label="mã biện pháp an toàn" disambiguate/></p>
            </div>
            <StatusPill tone={resolved ? 'ok' : measure.installedAt ? 'wait' : 'neutral'}>
              {resolved ? 'Đã kết thúc' : measure.installedAt ? 'Đang triển khai' : 'Chờ lắp đặt'}
            </StatusPill>
          </div>

          <dl className="pmReviewFacts">
            <div><dt>Lắp đặt lúc</dt><dd className="pmReviewNumber">{formatDateTime(measure.installedAt, 'Chưa lắp đặt')}</dd></div>
            <div><dt>Hạn kiểm tra đầu tiên</dt><dd className="pmReviewNumber">{formatDateTime(measure.firstCheckDueAt, 'Chưa thiết lập')}</dd></div>
            <div><dt>Số lượt kiểm tra</dt><dd className="pmReviewNumber">{(measure.checks ?? []).length}</dd></div>
            <div><dt>Số cảnh báo</dt><dd className="pmReviewNumber">{(measure.warnings ?? []).length}</dd></div>
          </dl>

          {measure.checks.length > 0 && (
            <ul className="pmAdvChecklist">
              {measure.checks.map((chk, cIdx) => (
                <li key={chk.id}>
                  <strong>{`Lượt kiểm tra ${cIdx + 1}`}</strong> · {safetyCheckResultLabel(chk.result)} ·{' '}
                  <span className="pmReviewNumber">{formatDateTime(chk.at)}</span>
                  {chk.findings ? ` — ${chk.findings}` : ''}
                </li>
              ))}
            </ul>
          )}

          {measure.resolution && (
            <p className="pmRepairProducingResult">
              <strong>{safetyOutcomeLabel(measure.resolution.outcome)}</strong> ·{' '}
              <span className="pmReviewNumber">{formatDateTime(measure.resolution.at)}</span> — {measure.resolution.reason}
            </p>
          )}

          {canOperate && !resolved && resolvingId !== measure.id && (
            <div className="pmReviewControls">
              <button type="button" className="secondary" onClick={() => setResolvingId(measure.id)}>
                Xác nhận gỡ bỏ / thay thế
              </button>
            </div>
          )}

          {canOperate && !resolved && resolvingId === measure.id && (
            <SafetyMeasureResolveForm
              itemPath={itemPath}
              measure={measure}
              fallbackObligationVersion={matchedObligation?.version}
              onResolved={() => {
                setResolvingId(null);
                setNotice('Đã xác nhận kết thúc biện pháp an toàn tạm thời.');
                refreshAll();
              }}
              onClose={() => setResolvingId(null)}
            />
          )}
        </article>;
      })}

      {canOperate && sources && unresolvedObligations.length > 0 && (
        <form className="pmAdvSubCard pmRepairProducingForm" aria-label="Lập biện pháp an toàn" onSubmit={submitMeasure}>
          <h3>Lập biện pháp an toàn mới</h3>
          <fieldset disabled={createMeasureMutation.busy || createMeasureMutation.canReplay}>
            <div className="pmRepairProducingGrid">
              <label>Nghĩa vụ an toàn tạm thời
                <select aria-label="Nghĩa vụ an toàn tạm thời" value={effectiveObligationId}
                  onChange={e => setSelectedObligationId(e.target.value)}>
                  {unresolvedObligations.map((ob, idx) => (
                    <option key={ob.safetyObligationId} value={ob.safetyObligationId}>
                      {`Nghĩa vụ an toàn ${idx + 1} · ${shortToken(ob.safetyObligationId)}`}
                    </option>
                  ))}
                </select>
              </label>
              <label>Đội phụ trách an toàn
                <select aria-label="Đội phụ trách an toàn" value={effectiveActorId}
                  onChange={e => setSelectedActorId(e.target.value)}>
                  <option value="">Chọn đội phụ trách</option>
                  {activeCrews.map(crew => (
                    <option key={crew.userId} value={crew.userId}>
                      {crew.displayName || crew.fullName || 'Đội sửa chữa'}
                    </option>
                  ))}
                  {sources.binding?.crewId && !activeCrews.some(c => c.userId === sources.binding?.crewId) && (
                    <option value={sources.binding.crewId}>Đội đang được phân công hiện hành</option>
                  )}
                </select>
              </label>
            </div>
            <label>Lịch kiểm tra định kỳ
              <input name="checkSchedule" required maxLength={2000} placeholder="Ví dụ: Kiểm tra rào chắn và đèn cảnh báo mỗi 24 giờ"/>
            </label>
            <div className="pmRepairProducingGrid">
              <label>Điều kiện thay thế
                <input name="replacementCondition" required maxLength={2000} placeholder="Thay mới ngay khi rào chắn nghiêng đổ hoặc mờ phản quang"/>
              </label>
              <label>Điều kiện gỡ bỏ
                <input name="removalCondition" required maxLength={2000} placeholder="Chỉ gỡ bỏ sau khi hoàn tất vá mặt đường và nghiệm thu an toàn"/>
              </label>
            </div>
            <label>Lý do lập biện pháp
              <textarea name="reason" rows={2} required maxLength={2000} placeholder="Nêu mục tiêu đảm bảo an toàn giao thông khu vực thi công"/>
            </label>
          </fieldset>
          {measureValidation && <p role="alert">{measureValidation}</p>}
          {createMeasureMutation.error && <p role="alert">{createMeasureMutation.error}</p>}
          <div className="pmReviewControls">
            {!createMeasureMutation.canReplay && (
              <button className="primary" type="submit" disabled={createMeasureMutation.busy}>
                {createMeasureMutation.busy ? 'Đang lập…' : 'Lập biện pháp an toàn'}
              </button>
            )}
            {createMeasureMutation.canReplay && (
              <button className="primary" type="button" disabled={createMeasureMutation.busy}
                onClick={() => void createMeasureMutation.execute()}>
                Gửi lại cùng yêu cầu
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  </div>;
}
