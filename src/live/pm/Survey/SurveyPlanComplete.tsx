import {useRef, useState, type FormEvent} from 'react';
import {errorText} from '../../core/http';
import {reasonLabel} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {ReadOnlyBanner} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {isPmRowVersion, usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {listProjectSurveyTasks, listSurveyTaskDatasets, readSurveyPlan} from './Survey.api';
import type {SurveyPlanDetail} from './Survey.types';

type CompletionSource = {
  taskId: string;
  datasetId: string;
  assessmentId: string;
  label: string;
};

const BLOCKED_REASONS: Record<string, string> = {
  plan_scope_not_covered: 'Chưa đủ lượt đánh giá đạt cho toàn bộ phạm vi kế hoạch.',
  task_not_completed: 'Còn nhiệm vụ khảo sát thuộc kế hoạch chưa hoàn tất.',
  assessment_not_passed: 'Còn đánh giá bộ dữ liệu chưa đạt yêu cầu.',
  gps_validation_required: 'Còn video nguồn chưa đạt kiểm tra GPS.',
};

async function readPlanCompletionSources(projectId: string, planId: string, signal: AbortSignal): Promise<CompletionSource[]> {
  const tasks = await listProjectSurveyTasks(projectId, signal);
  const matching = tasks.filter(task => task.planId === planId && task.status.toUpperCase() === 'COMPLETED');
  const sources: CompletionSource[] = [];
  for (const task of matching) {
    const datasets = await listSurveyTaskDatasets(projectId, task.id, signal);
    const assessed = datasets.filter(ds => Boolean(ds.assessmentId));
    const latest = assessed.at(-1);
    if (latest?.assessmentId) {
      sources.push({
        taskId: task.id,
        datasetId: latest.id,
        assessmentId: latest.assessmentId,
        label: `Nhiệm vụ #${task.id.slice(0, 4)} · Lượt nộp ${latest.versionNo}`,
      });
    }
  }
  return sources;
}

export function SurveyPlanComplete({
  projectId,
  plan,
  onCompleted,
}: {
  projectId: string;
  plan: SurveyPlanDetail;
  onCompleted: (updated: SurveyPlanDetail) => void;
}) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');
  const [done, setDone] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const notice = useRef<HTMLParagraphElement>(null);

  const statusUpper = (plan.status ?? '').toUpperCase();
  const canCompleteState = statusUpper !== 'COMPLETED' && statusUpper !== 'CANCELLED' && statusUpper !== 'CANCELED'
    && isPmRowVersion(plan.version ?? '');

  const sourcesState = useResource(
    open && canCompleteState ? `pm-plan-complete-sources/${projectId}/${plan.id}` : `pm-plan-complete-idle/${plan.id}`,
    signal => (open && canCompleteState ? readPlanCompletionSources(projectId, plan.id, signal) : Promise.resolve([])),
  );

  async function refreshPlan() {
    setRefreshing(true);
    setRefreshError('');
    try {
      const latest = await readSurveyPlan(projectId, plan.id);
      onCompleted(latest);
    } catch (cause) {
      setRefreshError(errorText(cause));
    } finally {
      setRefreshing(false);
    }
  }

  const command = usePmCommand<SurveyPlanDetail>(saved => {
    if (saved.id !== plan.id || saved.projectId !== projectId) {
      throw Error('Kế hoạch trả về không khớp với hồ sơ đang xem.');
    }
    setDone(true);
    setOpen(false);
    onCompleted(saved);
    requestAnimationFrame(() => notice.current?.focus({preventScroll: true}));
  }, () => {
    void refreshPlan();
  }, error => error.status === 409 && error.code === 'concurrency_conflict');

  if (!canCompleteState && !done) return null;

  const sources = sourcesState.data ?? [];
  const blockedMessage = command.errorCode && command.errorCode !== 'survey_plan_completion_blocked'
    ? BLOCKED_REASONS[command.errorCode] ?? reasonLabel(command.errorCode)
    : '';
  const locked = command.busy || command.canReplay || command.denied || refreshing;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !sources.length) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setValidation('Nhập lý do hoàn tất kế hoạch khảo sát.');
      return;
    }
    setValidation('');
    const body = JSON.stringify({
      sources: sources.map(({taskId, datasetId, assessmentId}) => ({taskId, datasetId, assessmentId})),
      reason: trimmed,
    });
    void command.send({
      path: `/survey-plans/${encodeURIComponent(plan.id)}/complete`,
      body,
      version: plan.version ?? undefined,
    });
  }

  return <article className="pmSurveyDetailCard" aria-label="Hoàn tất kế hoạch khảo sát">
    <h2>Hoàn tất kế hoạch khảo sát</h2>
    {done && <p role="status" ref={notice} tabIndex={-1}>Đã xác nhận hoàn tất kế hoạch khảo sát.</p>}
    {!done && (!capabilities.completeSurveyPlan || command.denied) && (
      <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể xác nhận hoàn tất kế hoạch khảo sát."/>
    )}
    {!done && capabilities.completeSurveyPlan && !command.denied && !open && (
      <div className="pmSurveyCreateActions">
        <button type="button" className="primary" onClick={() => { command.reset(); setOpen(true); }}>
          Hoàn tất kế hoạch
        </button>
      </div>
    )}
    {!done && capabilities.completeSurveyPlan && !command.denied && open && (
      <form className="pmSurveyCreateForm" aria-label="Biểu mẫu hoàn tất kế hoạch khảo sát" onSubmit={submit}>
        <ResourceState state={sourcesState} loading="Đang đối chiếu nhiệm vụ và bộ dữ liệu đã hoàn tất…"/>
        {sourcesState.data && sources.length === 0 && (
          <EmptyState title="Chưa có nhiệm vụ hoàn tất kèm đánh giá đạt để chốt kế hoạch."/>
        )}
        {sources.length > 0 && (
          <div>
            <strong>Căn cứ hoàn tất ({sources.length} nguồn)</strong>
            <ul>{sources.map(src => <li key={src.datasetId}>{src.label}</li>)}</ul>
          </div>
        )}
        <label>Lý do hoàn tất kế hoạch
          <textarea required rows={2} maxLength={1000} disabled={locked || !sources.length}
            value={reason} onChange={event => setReason(event.target.value)}
            placeholder="Nêu tóm tắt kết quả hoàn thành kế hoạch khảo sát"/>
        </label>
        {(validation || refreshError || blockedMessage || command.error) && (
          <p role="alert">{validation || refreshError || blockedMessage || command.error}</p>
        )}
        <div className="pmSurveyCreateActions">
          <button type="button" className="secondary" disabled={locked} onClick={() => setOpen(false)}>Đóng</button>
          {command.canReplay && (
            <button type="button" className="primary" disabled={command.busy} onClick={() => void command.send()}>
              Gửi lại cùng yêu cầu
            </button>
          )}
          {!command.canReplay && (
            <button type="submit" className="primary" disabled={locked || !sources.length || !reason.trim()}>
              {command.busy ? 'Đang xác nhận…' : 'Xác nhận hoàn tất kế hoạch'}
            </button>
          )}
        </div>
      </form>
    )}
  </article>;
}
