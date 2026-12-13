import {useId, useRef, useState, type FormEvent} from 'react';
import {cleanRouteName, formatDateTime, statusLabel} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {formatShortId, ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {assertProjectScope, readProjectWorkPackage} from './Survey.api';
import type {SurveyPlanSummary} from './Survey.types';
import './SurveyPlanCreate.scss';

type CreateSurveyRequestResponse = {
  requestId: string;
  projectId: string;
  roadSectionId: string;
  roadSectionVersionId?: string | null;
  surveyPlanId?: string | null;
  requestedByUserId: string;
  surveyType: number | string;
  status: number | string;
  requestedAt: string;
  dueAt: string;
  outputRequirements?: string | null;
};

const SURVEY_REQUEST_STATUS_BY_CODE: Record<number, string> = {
  1: 'Mới tạo',
  2: 'Đã tiếp nhận',
  3: 'Đã từ chối',
  4: 'Đã phân công lại',
  5: 'Đang thực hiện',
  6: 'Đã nộp dữ liệu',
  7: 'Yêu cầu bổ sung',
  8: 'Hoàn tất',
  9: 'Đã hủy',
};

function surveyRequestStatusText(status: number | string | null | undefined): string {
  if (typeof status === 'number') {
    return SURVEY_REQUEST_STATUS_BY_CODE[status] ?? 'Đã tiếp nhận';
  }
  if (typeof status === 'string' && status.trim()) {
    const num = Number(status);
    if (Number.isInteger(num) && SURVEY_REQUEST_STATUS_BY_CODE[num]) {
      return SURVEY_REQUEST_STATUS_BY_CODE[num];
    }
    return statusLabel(status);
  }
  return 'Đã tạo';
}

function planOptionLabel(plan: SurveyPlanSummary): string {
  const kind =
    (plan.surveyType ?? '').toUpperCase() === 'BASELINE'
      ? 'Khảo sát cơ sở'
      : (plan.surveyType ?? '').toUpperCase() === 'PERIODIC'
        ? 'Khảo sát định kỳ'
        : (plan.surveyType ?? '').toUpperCase() === 'AD_HOC'
          ? 'Khảo sát bổ sung'
          : 'Kế hoạch khảo sát';
  const short = formatShortId(plan.id);
  const when = plan.plannedAt ? ` · ${formatDateTime(plan.plannedAt)}` : '';
  return `${kind} (#${short})${when}`;
}

function vnDateTimeToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const full = trimmed.length === 16 ? `${trimmed}:00+07:00` : `${trimmed}+07:00`;
  const ms = Date.parse(full);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

export function SurveyRequestCreate({
  projectId,
  plans = [],
  onCreated,
}: {
  projectId: string;
  plans?: SurveyPlanSummary[];
  onCreated?: () => void;
}) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const formId = useId();

  if (!capabilities.createSurveyPlan) return null;

  return (
    <section className="pmSurveyCreate">
      <button
        ref={trigger}
        type="button"
        className="secondary"
        aria-expanded={open}
        aria-controls={formId}
        onClick={() => setOpen(true)}
        disabled={open}
      >
        Tạo yêu cầu khảo sát
      </button>
      <div id={formId} hidden={!open}>
        {open && (
          <RequestForm
            projectId={projectId}
            plans={plans}
            onCreated={onCreated}
            close={() => {
              setOpen(false);
              requestAnimationFrame(() => trigger.current?.focus({preventScroll: true}));
            }}
          />
        )}
      </div>
    </section>
  );
}

function RequestForm({
  projectId,
  plans,
  onCreated,
  close,
}: {
  projectId: string;
  plans: SurveyPlanSummary[];
  onCreated?: () => void;
  close: () => void;
}) {
  const refs = useResource('pm-create-survey-request-roads:' + projectId, async (signal) => {
    const wp = await readProjectWorkPackage(projectId, signal);
    return wp.roadSections.filter((road) => Boolean(road.currentVersionId));
  });

  const [roadId, setRoadId] = useState('');
  const [surveyPlanId, setSurveyPlanId] = useState('');
  const [surveyType, setSurveyType] = useState<'1' | '2' | '3'>('2');
  const [dueAt, setDueAt] = useState('');
  const [outputRequirements, setOutputRequirements] = useState('');
  const [validation, setValidation] = useState('');
  const [created, setCreated] = useState<CreateSurveyRequestResponse>();
  const outcome = useRef<HTMLParagraphElement>(null);

  const roads = refs.data ?? [];
  const selectedRoad = roads.find((row) => row.roadSectionId === roadId);

  const command = usePmCommand<CreateSurveyRequestResponse>(
    (res) => {
      assertProjectScope(res.projectId, projectId, 'Yêu cầu khảo sát đã tạo');
      if (!res.requestId || res.roadSectionId !== roadId) {
        throw new Error('Phản hồi yêu cầu khảo sát chưa khớp đoạn tuyến đã chọn.');
      }
      setCreated(res);
      onCreated?.();
      requestAnimationFrame(() => outcome.current?.focus({preventScroll: true}));
    },
    () => refs.retry(),
    (error) =>
      error.status === 409 &&
      ['concurrency_conflict', 'survey_invalid_state_transition', 'duplicate_request'].includes(error.code ?? ''),
  );

  const locked = command.busy || command.canReplay || command.denied || Boolean(created);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    setValidation('');
    if (!selectedRoad || !selectedRoad.currentVersionId) {
      setValidation('Vui lòng chọn một đoạn tuyến hiện hành để tạo yêu cầu khảo sát.');
      return;
    }
    const cleanRequirements = outputRequirements.trim();
    if (!cleanRequirements) {
      setValidation('Vui lòng mô tả yêu cầu đầu ra dữ liệu khảo sát.');
      return;
    }
    let dueIso: string | null = null;
    if (dueAt.trim()) {
      dueIso = vnDateTimeToIso(dueAt);
      if (!dueIso) {
        setValidation('Hạn hoàn thành chưa đúng định dạng thời gian.');
        return;
      }
    }
    const body = JSON.stringify({
      surveyPlanId: surveyPlanId.trim() || null,
      roadSectionVersionId: selectedRoad.currentVersionId,
      surveyType: Number(surveyType),
      dueAt: dueIso,
      outputRequirements: cleanRequirements,
      operationId: crypto.randomUUID(),
    });
    void command.send({
      path: `/projects/${encodeURIComponent(projectId)}/road-sections/${encodeURIComponent(selectedRoad.roadSectionId)}/survey-requests`,
      body,
    });
  }

  return (
    <form className="card pmSurveyCreateForm" aria-label="Tạo yêu cầu khảo sát theo đoạn tuyến" onSubmit={submit} noValidate>
      <h2>Tạo yêu cầu khảo sát theo đoạn tuyến</h2>
      <ResourceState state={refs} loading="Đang tải danh sách đoạn tuyến của dự án…" />
      {refs.data?.length === 0 && (
        <EmptyState title="Chưa có đoạn tuyến hiện hành để tạo yêu cầu khảo sát." />
      )}
      {roads.length > 0 && (
        <fieldset disabled={locked}>
          <div className="pmSurveyCreateFields">
            <label>
              Đoạn tuyến khảo sát
              <select
                name="roadSectionId"
                required
                autoFocus
                value={roadId}
                onChange={(e) => {
                  setRoadId(e.target.value);
                  setValidation('');
                }}
              >
                <option value="">Chọn đoạn tuyến</option>
                {roads.map((row) => (
                  <option key={row.roadSectionId} value={row.roadSectionId}>
                    {cleanRouteName(row.name || row.code)}
                  </option>
                ))}
              </select>
              {selectedRoad && (
                <span className="pmSurveySelectedRoad">
                  {cleanRouteName(selectedRoad.name || selectedRoad.code)}
                </span>
              )}
            </label>

            <label>
              Loại khảo sát
              <select
                name="surveyType"
                value={surveyType}
                onChange={(e) => setSurveyType(e.target.value as '1' | '2' | '3')}
              >
                <option value="1">Khảo sát cơ sở</option>
                <option value="2">Khảo sát định kỳ</option>
                <option value="3">Khảo sát bổ sung</option>
              </select>
            </label>

            <label>
              Hạn hoàn thành (Việt Nam, tùy chọn)
              <input
                type="datetime-local"
                name="dueAt"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
              />
            </label>

            <label>
              Kế hoạch liên kết (tùy chọn)
              <select
                name="surveyPlanId"
                value={surveyPlanId}
                onChange={(e) => setSurveyPlanId(e.target.value)}
              >
                <option value="">Không gắn kế hoạch</option>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {planOptionLabel(plan)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label style={{display: 'grid', gap: 6, marginTop: 12, fontWeight: 550}}>
            Yêu cầu đầu ra dữ liệu
            <textarea
              name="outputRequirements"
              rows={3}
              required
              value={outputRequirements}
              onChange={(e) => setOutputRequirements(e.target.value)}
              placeholder="Ví dụ: Video mặt đường toàn đoạn tuyến kèm tệp tọa độ GPS đồng bộ"
            />
          </label>
        </fieldset>
      )}

      {validation && <p role="alert">{validation}</p>}
      {command.error && <p role="alert">{command.error}</p>}

      {created && (
        <div className="pmSurveyCreateResult">
          <p role="status" tabIndex={-1} ref={outcome}>
            Đã gửi yêu cầu khảo sát thành công.
          </p>
          <StatusPill tone="ok">{surveyRequestStatusText(created.status)}</StatusPill>
          <ShortId value={created.requestId} label="mã yêu cầu khảo sát" compact />
          {created.dueAt && <span>Hạn: {formatDateTime(created.dueAt)}</span>}
        </div>
      )}

      <div className="pmSurveyCreateActions">
        <button
          type="button"
          className="secondary"
          onClick={close}
          disabled={command.busy || command.canReplay}
        >
          {created ? 'Đóng' : 'Hủy'}
        </button>
        {command.canReplay && (
          <button type="button" className="primary" onClick={() => void command.send()}>
            Gửi lại cùng yêu cầu
          </button>
        )}
        {!created && !command.canReplay && (
          <button
            type="submit"
            className="primary"
            disabled={locked || !roads.length}
          >
            {command.busy ? 'Đang gửi…' : 'Xác nhận gửi yêu cầu'}
          </button>
        )}
      </div>
    </form>
  );
}

export default SurveyRequestCreate;
