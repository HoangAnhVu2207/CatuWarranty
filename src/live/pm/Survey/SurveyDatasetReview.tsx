import {useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {errorText, request} from '../../core/http';
import {formatDateTime, reasonLabel} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {ReadOnlyBanner, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {SurveyTaskComplete} from './SurveyTaskComplete';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {loadPinnedDatasetDetail} from '../Datasets/datasets.api';
import {gpsStatusDisplay, integrityStatusDisplay} from '../Datasets/datasets.status';
import type {PmDatasetDetail} from '../Datasets/datasets.types';
import {isPmRowVersion, usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {listProjectMembers, readSurveyTask} from './Survey.api';
import {PinnedSurveyScopeOptions, readPinnedSurveyScope, surveyBands} from './SurveyScopeFields';
import type {SurveyBandScope, SurveyTaskDataset, SurveyTaskDetail} from './Survey.types';
import './SurveyDatasetReview.scss';

const outcomes = [['PASS', 'Đạt'], ['FAIL', 'Không đạt'], ['UNKNOWN', 'Chưa xác định']] as const;
const criteria = [['positionStatus', 'Vị trí'], ['qualityStatus', 'Chất lượng'], ['coverageStatus', 'Độ phủ']] as const;
type AssessmentScope = {routeVersionId: string; segmentSetId: string; segmentId: string; targetBand: string};
type AssessmentItem = AssessmentScope & Record<typeof criteria[number][0], string> & {
  reason: string;
  evidence: {fileId: string}[];
};
export type SurveyAssessment = {id: string; datasetId: string; reviewedAt: string; items: AssessmentItem[]};
const methodVersion = 'pm-evidence-review.v1';

const TERMINAL_TASK_STATUSES = new Set(['COMPLETED', 'CANCELLED', 'CANCELED']);

const scopeKey = ({routeVersionId, segmentSetId, segmentId, targetBand}: AssessmentScope) =>
  [routeVersionId, segmentSetId, segmentId, targetBand].join('/');
const bandName = (code: string) => surveyBands.find(([band]) => band === code)?.[1] ?? 'Dải khảo sát';
const outcomeName = (code: string) => outcomes.find(([value]) => value === code)?.[1] ?? 'Chưa xác định';

function assessmentScopes(scope: ReadonlyArray<{
  routeVersionId: string;
  segmentSetId?: string | null;
  segmentIds?: string[] | null;
  targetBand?: string | null;
}> | null) {
  const rows = new Map<string, AssessmentScope>();
  for (const {routeVersionId, segmentSetId, segmentIds, targetBand} of scope ?? []) {
    if (!segmentSetId || !targetBand || !surveyBands.some(([band]) => band === targetBand)) continue;
    for (const segmentId of segmentIds ?? []) {
      const row = {routeVersionId, segmentSetId, segmentId, targetBand};
      rows.set(scopeKey(row), row);
    }
  }
  return [...rows.values()];
}

function normalizeGpsStatus(status?: string | null): string {
  return (status ?? '').trim().toUpperCase();
}

export async function readSurveyAssessment(datasetId: string, assessmentId: string, signal?: AbortSignal) {
  const result = await request<SurveyAssessment>(`/datasets/${datasetId}/assessments/${assessmentId}`, {signal});
  if (result.id !== assessmentId || result.datasetId !== datasetId || !Array.isArray(result.items)) {
    throw Error('Đánh giá trả về không khớp với lượt nộp.');
  }
  return result;
}

export function coversSurveyTask(task: SurveyTaskDetail, assessment: SurveyAssessment) {
  const scope = assessmentScopes(task.scope);
  if (!scope.length || task.scope.some(row =>
    !row.segmentSetId || !row.segmentIds?.length || !surveyBands.some(([band]) => band === row.targetBand))) return false;
  const passed = new Set(assessment.items
    .filter(item => criteria.every(([key]) => item[key] === 'PASS'))
    .map(scopeKey));
  return scope.every(row => passed.has(scopeKey(row)));
}

function DatasetSupplementForm({
  task,
  datasetScope,
  onTaskChanged,
  getTaskHref,
  onClose,
}: {
  task: SurveyTaskDetail;
  datasetScope: SurveyBandScope[];
  onTaskChanged: (task: SurveyTaskDetail) => void;
  getTaskHref?: (taskId: string, projectId: string) => string;
  onClose: () => void;
}) {
  const {id, projectId} = task;
  const operators = useResource('pm-survey-gps-supplement-operators:' + projectId, async signal =>
    (await listProjectMembers(projectId, signal, 'OPERATOR'))
      .filter(row => row.role === 'OPERATOR' && row.status === 'ACTIVE'));
  const [operatorId, setOperatorId] = useState(task.operatorId ?? '');
  const [validation, setValidation] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [receipt, setReceipt] = useState<SurveyTaskDetail>();
  const [result, setResult] = useState<SurveyTaskDetail>();
  const notice = useRef<HTMLParagraphElement>(null);
  const savedOperatorId = useRef('');

  const activeScope = datasetScope.length > 0 ? datasetScope : task.scope;
  const scopeSource = datasetScope.length > 0 ? 'bộ dữ liệu' as const : 'nhiệm vụ gốc' as const;
  const operator = operators.data?.find(row => row.userId === operatorId);

  async function refresh(saved?: SurveyTaskDetail) {
    setRefreshError('');
    setRefreshing(true);
    try {
      const current = await readSurveyTask(projectId, id);
      onTaskChanged(current);
      if (!saved) return;
      if (saved.supplementTaskId) {
        const child = await readSurveyTask(projectId, saved.supplementTaskId);
        if (child.parentTaskId !== id || child.operatorId !== savedOperatorId.current) {
          throw Error('Nhiệm vụ bay bổ sung trả về không khớp với phân công.');
        }
        setResult(child);
      } else {
        setResult(current);
      }
      requestAnimationFrame(() => notice.current?.focus({preventScroll: true}));
    } catch (cause) {
      setRefreshError(errorText(cause));
    } finally {
      setRefreshing(false);
    }
  }

  const command = usePmCommand<SurveyTaskDetail>(saved => {
    if (saved.id !== id || saved.projectId !== projectId || !saved.supplementTaskId) {
      throw Error('Kết quả trả về không khớp với nhiệm vụ khảo sát.');
    }
    setReceipt(saved);
    void refresh(saved);
  }, () => {
    void refresh();
    operators.retry();
  }, error => (error.status === 409 && ['concurrency_conflict', 'survey_invalid_state_transition'].includes(error.code ?? ''))
    || (error.status === 404 && error.code === 'identity_user_not_found'));

  const canSubmitTask = isPmRowVersion(task.version) && !TERMINAL_TASK_STATUSES.has(task.status.toUpperCase())
    && activeScope.some(row => row.segmentSetId && row.segmentIds?.length);
  const locked = command.busy || command.canReplay || command.denied || refreshing || Boolean(refreshError || receipt) || !canSubmitTask;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !confirmed || !operator) return;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get('reason') ?? '').trim();
    if (!reason) {
      setValidation('Nhập lý do yêu cầu bay bổ sung.');
      return;
    }
    const scope = readPinnedSurveyScope(activeScope, fields);
    if (!scope.length) {
      setValidation('Chọn ít nhất một đoạn tuyến trong phạm vi bộ dữ liệu.');
      return;
    }
    const rawDue = String(fields.get('dueAt') ?? '').trim();
    const dueMs = rawDue ? Date.parse(rawDue + ':00+07:00') : null;
    if (dueMs !== null && (!Number.isFinite(dueMs) || dueMs <= Date.now())) {
      setValidation('Hạn nộp bổ sung phải là thời điểm trong tương lai.');
      return;
    }
    setValidation('');
    savedOperatorId.current = operatorId;
    const body = JSON.stringify({
      operatorId,
      scope,
      reason,
      ...(dueMs === null ? {} : {dueAt: new Date(dueMs).toISOString()}),
    });
    void command.send({path: '/survey-tasks/' + encodeURIComponent(id) + '/supplements', body, version: task.version});
  }

  return <form className="pmSurveyCreateForm pmSurveyPostpone" aria-label="Yêu cầu bay bổ sung từ kiểm tra GPS" onSubmit={submit}>
    <h4>Yêu cầu bay bổ sung theo phạm vi bộ dữ liệu</h4>
    <ResourceState state={operators} loading="Đang tải người điều khiển của dự án…"/>
    {operators.data?.length === 0 && <EmptyState title="Chưa có người điều khiển phù hợp trong dự án."/>}
    <fieldset disabled={locked}>
      <div className="pmSurveyCreateFields">
        {Boolean(operators.data?.length) && <label>Người điều khiển bay bổ sung
          <select aria-label="Người điều khiển bay bổ sung" required value={operatorId} onChange={event => setOperatorId(event.target.value)}>
            <option value="">Chọn người điều khiển</option>
            {operators.data?.map(row => <option key={row.userId} value={row.userId}>{row.displayName}</option>)}
          </select>
        </label>}
        <label>Hạn nộp bổ sung (Việt Nam)<input type="datetime-local" name="dueAt"/></label>
      </div>
      <PinnedSurveyScopeOptions scope={activeScope} source={scopeSource}/>
      <label>Lý do yêu cầu bay bổ sung
        <textarea required rows={3} name="reason" maxLength={2000} defaultValue="Video nguồn không đạt kiểm tra GPS, cần bay bổ sung đúng phạm vi bộ dữ liệu."/>
      </label>
      <div className="pmSurveyCreateOptions">
        <fieldset><label className="inlineControl">
          <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>
          Tôi đã kiểm tra lại phạm vi và phân công bay bổ sung
        </label></fieldset>
      </div>
    </fieldset>
    {!canSubmitTask && !receipt && <p>Nhiệm vụ hiện tại không còn đủ điều kiện tạo lượt bay bổ sung.</p>}
    {refreshing && <p role="status">Đang đọc lại nhiệm vụ…</p>}
    {(validation || refreshError || command.error) && <p role="alert">{validation || refreshError || command.error}</p>}
    {result && <div className="pmSurveyCreateResult">
      <p role="status" ref={notice} tabIndex={-1}>Đã tạo nhiệm vụ bay bổ sung.</p>
      {getTaskHref && <a className="secondary" href={getTaskHref(result.id, projectId)}>Mở nhiệm vụ bổ sung</a>}
    </div>}
    <div className="pmSurveyCreateActions">
      <button type="button" className="secondary" onClick={onClose} disabled={refreshing || command.busy || command.canReplay}>
        {receipt ? 'Đóng' : 'Hủy'}
      </button>
      {refreshError && <button type="button" className="secondary" onClick={() => void refresh(receipt)}>Thử tải lại nhiệm vụ</button>}
      {command.canReplay && <button type="button" className="primary" disabled={command.busy} onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
      {!receipt && !command.canReplay && <button type="submit" className="primary" disabled={locked || !confirmed || !operator}>
        {command.busy ? 'Đang gửi…' : 'Gửi yêu cầu bay bổ sung'}
      </button>}
    </div>
  </form>;
}

export function SurveyDatasetReview({task, dataset, onChanged, onTaskChanged, getTaskHref}: {
  task: SurveyTaskDetail;
  dataset: SurveyTaskDataset;
  onChanged: (assessmentId: string) => void;
  onTaskChanged: (task: SurveyTaskDetail) => void;
  getTaskHref?: (taskId: string, projectId: string) => string;
}) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const [supplementOpen, setSupplementOpen] = useState(false);
  const [validation, setValidation] = useState('');
  const [receipt, setReceipt] = useState<string>();
  const [polledInfo, setPolledInfo] = useState<PmDatasetDetail>();
  const trigger = useRef<HTMLButtonElement>(null);
  const notice = useRef<HTMLHeadingElement>(null);
  const details = useResource(dataset.id, signal => loadPinnedDatasetDetail(task.projectId, task.id, dataset.id, signal));

  useEffect(() => {
    if (details.data) setPolledInfo(details.data);
  }, [details.data]);

  const info = polledInfo?.id === dataset.id ? polledInfo : details.data;
  const gpsChecks = useMemo(() => info?.videoGpsChecks ?? [], [info]);
  const shouldPollGps = gpsChecks.some(check => {
    const code = normalizeGpsStatus(check.status);
    return code === 'PENDING' || code === 'SYSTEM_RETRY';
  });

  useEffect(() => {
    if (!shouldPollGps) return;
    let disposed = false;
    let inFlight = false;
    let activeController: AbortController | null = null;
    const timer = window.setInterval(() => {
      if (disposed || inFlight) return;
      inFlight = true;
      activeController = new AbortController();
      void loadPinnedDatasetDetail(task.projectId, task.id, dataset.id, activeController.signal)
        .then(next => {
          if (!disposed) setPolledInfo(next);
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
          activeController = null;
        });
    }, 5000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      activeController?.abort();
    };
  }, [dataset.id, shouldPollGps, task.id, task.projectId]);

  const assessmentId = receipt ?? dataset.assessmentId;
  const assessment = useResource(`survey-review:${dataset.id}:${assessmentId ?? ''}`, signal =>
    assessmentId ? readSurveyAssessment(dataset.id, assessmentId, signal) : Promise.resolve(null));
  const command = usePmCommand<SurveyAssessment>(saved => {
    if (saved.datasetId !== dataset.id || !saved.id) throw Error('Kết quả trả về không khớp với lượt nộp.');
    setReceipt(saved.id);
    setOpen(false);
    onChanged(saved.id);
    requestAnimationFrame(() => notice.current?.focus({preventScroll: true}));
  }, details.retry, error => error.status === 409 && error.code === 'concurrency_conflict');

  const version = info?.etag?.replace(/^"|"$/g, '') ?? '';
  const scopes = assessmentScopes(info?.scope ?? null);
  const canReview = capabilities.reviewSurveyDataset && !command.denied && Boolean(info?.submittedAt) && scopes.length > 0 && isPmRowVersion(version);
  const files = info?.sourceFiles ?? [];
  const videos = files.filter(file => file.mediaType?.startsWith('video/'));
  const integrity = integrityStatusDisplay(info?.integrityStatus ?? dataset.integrityStatus);

  const needsGpsSupplement = gpsChecks.some(check => normalizeGpsStatus(check.status) === 'SUPPLEMENT_REQUIRED');
  const datasetValidScope: SurveyBandScope[] = (info?.scope ?? []).filter(
    row => Boolean(row.routeVersionId && row.segmentSetId && row.segmentIds?.length),
  );
  const canRequestSupplement = needsGpsSupplement
    && !TERMINAL_TASK_STATUSES.has(task.status.toUpperCase())
    && !task.supplementTaskId
    && isPmRowVersion(task.version)
    && (datasetValidScope.length > 0 || task.scope.some(row => row.segmentSetId && row.segmentIds?.length));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canReview || command.busy || command.canReplay) return;
    const form = new FormData(event.currentTarget);
    const items = scopes.map((row, index): AssessmentItem => {
      const fileId = String(form.get(`evidence-${index}`) ?? '');
      return {
        ...row,
        positionStatus: String(form.get(`positionStatus-${index}`)),
        qualityStatus: String(form.get(`qualityStatus-${index}`)),
        coverageStatus: String(form.get(`coverageStatus-${index}`)),
        reason: String(form.get(`reason-${index}`) ?? '').trim(),
        evidence: files.some(file => file.fileId === fileId) ? [{fileId}] : [],
      };
    });
    if (items.some(item => !item.reason || (criteria.some(([key]) => item[key] === 'PASS') && !item.evidence.length))) {
      setValidation('Nhập nhận xét cho mỗi đoạn và chọn bằng chứng cho các tiêu chí đạt.');
      return;
    }
    setValidation('');
    void command.send({path: `/datasets/${dataset.id}/assessments`, body: JSON.stringify({methodVersion, items}), version});
  }

  return <article className="pmSurveyDetailCard pmSurveyDatasetReview" aria-label="Chi tiết lượt nộp" data-gps-polling={String(shouldPollGps)}>
    <header className="pmSurveyDetailCardHead">
      <h2 ref={notice} tabIndex={-1}>Lượt nộp {dataset.versionNo}</h2>
      <StatusPill tone={integrity.tone}>{integrity.label}</StatusPill>
    </header>
    {!info && <ResourceState state={details} loading="Đang tải dữ liệu và tệp nguồn…"/>}
    {info && <>
      <p>Thời điểm nộp {info.submittedAt ? formatDateTime(info.submittedAt) : 'chưa xác định'}</p>
      {videos.length ? <div className="pmSurveyReviewVideos">
        {videos.map((file, index) => {
          const gps = gpsChecks.find(check => check.videoFileId === file.fileId);
          const normalized = normalizeGpsStatus(gps?.status);
          const status = gpsStatusDisplay(gps?.status);
          const gpsLabel = gps ? status.label : 'Chưa có bản ghi kiểm GPS';
          const gpsTone = gps ? status.tone : 'neutral';
          return <details key={file.fileId} className="pmSurveyVideoCard">
            <summary>
              <span>Video nguồn {index + 1}</span>
              <span className="pmSurveyGpsStatus" data-gps-status={normalized || 'NO_RECORD'} data-video-file-id={file.fileId}>
                <StatusPill tone={gpsTone}>{gpsLabel}</StatusPill>
              </span>
            </summary>
            {gps?.reasonCode && <p className="pmSurveyGpsReason">{reasonLabel(gps.reasonCode)}</p>}
            {normalized === 'SYSTEM_ERROR' && gps?.requestId && (
              <p className="pmSurveyGpsReason">Yêu cầu đối chiếu hệ thống đã được ghi nhận để kiểm tra lại.</p>
            )}
            <video controls preload="none" aria-label={`Video nguồn ${index + 1}`}
              src={`/api/v1/files/${file.fileId}/content`}/>
          </details>;
        })}
      </div> : <EmptyState title="Lượt nộp chưa có video nguồn."/>}
      {needsGpsSupplement && <section className="pmSurveyGpsSupplementBanner" aria-label="Cần bay bổ sung GPS">
        <h3>Phát hiện video cần bay bổ sung GPS</h3>
        <p>Một hoặc nhiều video trong lượt nộp không đạt kiểm tra GPS. Bạn có thể tạo nhiệm vụ bay bổ sung bám theo phạm vi của bộ dữ liệu này.</p>
        {task.supplementTaskId && getTaskHref && !supplementOpen ? (
          <div className="pmSurveyCreateActions">
            <a className="secondary" href={getTaskHref(task.supplementTaskId, task.projectId)}>Mở nhiệm vụ bay bổ sung đã tạo</a>
          </div>
        ) : !capabilities.manageSurveyTask ? (
          <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể gửi yêu cầu bay bổ sung."/>
        ) : canRequestSupplement && !supplementOpen ? (
          <div className="pmSurveyCreateActions">
            <button type="button" className="primary" onClick={() => setSupplementOpen(true)}>
              Yêu cầu bay bổ sung
            </button>
          </div>
        ) : null}
        {capabilities.manageSurveyTask && supplementOpen && (
          <DatasetSupplementForm
            task={task}
            datasetScope={datasetValidScope}
            onTaskChanged={onTaskChanged}
            getTaskHref={getTaskHref}
            onClose={() => setSupplementOpen(false)}
          />
        )}
      </section>}
    </>}
    {assessmentId && <ResourceState state={assessment} loading="Đang tải đánh giá gần nhất…"/>}
    {assessment.data && <section aria-label="Đánh giá gần nhất">
      <h3>Đánh giá gần nhất</h3>
      <p role={receipt ? 'status' : undefined}>{receipt ? 'Đã lưu đánh giá. ' : ''}{formatDateTime(assessment.data.reviewedAt)}</p>
      <ul className="pmSurveyReviewResults">
        {assessment.data.items.map((item, index) => <li key={scopeKey(item)}>
          <strong>Đoạn đánh giá {index + 1} · {bandName(item.targetBand)}</strong>
          <p>{criteria.map(([key, label]) => label + ' ' + outcomeName(item[key]).toLowerCase()).join(' · ')}</p>
          <p>{item.reason}</p>
        </li>)}
      </ul>
    </section>}
    {canReview && !open ? <div className="pmSurveyCreateActions">
      <button ref={trigger} type="button" className="primary" onClick={() => {
        command.reset();
        setOpen(true);
      }}>{assessmentId ? 'Tạo bản đánh giá mới' : 'Đánh giá lượt nộp'}</button>
    </div> : null}
    {!open && info && capabilities.reviewSurveyDataset && !canReview && !command.denied &&
      <p>Chỉ đánh giá được lượt đã nộp có phạm vi đoạn tuyến và phiên bản hồ sơ hợp lệ.</p>}
    {open && <form aria-label="Đánh giá lượt nộp" className="pmSurveyCreateForm" onSubmit={submit}>
      <h3>Đánh giá theo đoạn và dải khảo sát</h3>
      <fieldset disabled={command.busy || command.canReplay || command.denied}>
        {scopes.map((row, index) => <fieldset className="pmSurveyReviewScope" key={scopeKey(row)}>
          <legend>Đoạn nộp {index + 1} · {bandName(row.targetBand)}</legend>
          <div className="pmSurveyCreateFields">
            {criteria.map(([key, label]) => <label key={key}>{label}
              <select required name={`${key}-${index}`} defaultValue="">
                <option value="">Chọn đánh giá</option>
                {outcomes.map(([code, name]) => <option value={code} key={code}>{name}</option>)}
              </select>
            </label>)}
          </div>
          <label>Bằng chứng
            <select name={`evidence-${index}`} defaultValue="">
              <option value="">Chọn tệp trong lượt nộp</option>
              {files.map((file, fileIndex) => <option key={file.fileId} value={file.fileId}>
                {file.mediaType?.startsWith('video/') ? `Video nguồn ${videos.indexOf(file) + 1}` : `Tệp nguồn ${fileIndex + 1}`}
              </option>)}
            </select>
          </label>
          <label>Nhận xét <textarea required rows={2} name={`reason-${index}`}/></label>
        </fieldset>)}
      </fieldset>
      {(validation || command.error) && <p role="alert">{validation || command.error}</p>}
      <div className="pmSurveyCreateActions">
        <button type="submit" disabled={!canReview || command.busy || command.canReplay} className="primary">
          {command.busy ? 'Đang lưu…' : 'Lưu đánh giá'}
        </button>
        {command.canReplay && <button className="secondary" type="button" disabled={command.busy}
          onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
        <button type="button" className="secondary" disabled={command.busy || command.canReplay}
          onClick={() => {
            setValidation('');
            setOpen(false);
            requestAnimationFrame(() => (trigger.current ?? notice.current)?.focus({preventScroll: true}));
          }}>Đóng</button>
      </div>
    </form>}
    {assessmentId && <SurveyTaskComplete task={task} datasetId={dataset.id} assessmentId={assessmentId}
      eligible={Boolean(assessment.data && !open && coversSurveyTask(task, assessment.data))}
      refreshAssessment={assessment.retry} onCompleted={onTaskChanged}/>}
  </article>;
}
