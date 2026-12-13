import {useId, useRef, useState, type FormEvent} from 'react';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {assertProjectScope, listProjectMembers, readProjectWorkPackage, readSurveyTask} from './Survey.api';
import {PinnedSurveyScopeOptions, readPinnedSurveyScope, SurveyScopeOptions, SurveyScopeSelectors, SurveyTypeSelect, useSurveyScopeFields} from './SurveyScopeFields';
import type {SurveyPlanDetail, SurveyPlanOccurrence, SurveyTaskDetail} from './Survey.types';
import './SurveyPlanCreate.scss';

type AssignedFrom = {plan: SurveyPlanDetail; occurrence?: SurveyPlanOccurrence};
type Props = {
  projectId: string;
  from?: AssignedFrom;
  taskHref?: (id: string) => string;
  onAssigned?: () => void;
  refreshPlan?: () => Promise<void>;
};

export function SurveyTaskAssign(props: Props) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const {from} = props;
  const label = from?.occurrence ? 'Giao nhiệm vụ cho lượt này' : 'Giao nhiệm vụ khảo sát';
  const plan = from?.plan;
  const slot = from?.occurrence;
  const canAssignFrom = plan && Boolean(plan.scope?.length) &&
    ['BASELINE', 'PERIODIC', 'AD_HOC'].includes(plan.surveyType ?? '') && (slot
      ? (Boolean(slot.surveyPlanId) && slot.status === 'PLANNED') ||
        (!slot.surveyPlanId && slot.status === 'SCHEDULED' && ['COMPLETED', 'CANCELLED'].includes(plan.status))
      : plan.status === 'PLANNED' && (plan.occurrences?.length ?? 0) === 0);

  if (!capabilities.assignSurveyTask || (from && !open && !canAssignFrom)) return null;
  return <section className="pmSurveyCreate">
    <button ref={trigger} type="button" className={from ? 'secondary' : 'primary'} aria-expanded={open} aria-controls={id}
      disabled={open} onClick={() => setOpen(true)}>{label}</button>
    <div id={id} hidden={!open}>
      {open && <AssignForm {...props} title={label} canAssign={!from || Boolean(canAssignFrom)} close={() => {
        setOpen(false);
        requestAnimationFrame(() => trigger.current?.focus({preventScroll: true}));
      }}/>}
    </div>
  </section>;
}

function AssignForm({projectId, from, title, canAssign, taskHref, onAssigned, refreshPlan, close}: Props & {
  title: string; canAssign: boolean; close: () => void;
}) {
  const operators = useResource('pm-survey-assign-operators:' + projectId, async signal => {
    const members = await listProjectMembers(projectId, signal, 'OPERATOR');
    return members.filter(row => row.status === 'ACTIVE' && row.role === 'OPERATOR');
  });
  const roads = useResource('pm-survey-assign-roads:' + projectId + ':' + Boolean(from), async signal =>
    from ? [] : (await readProjectWorkPackage(projectId, signal)).roadSections.filter(road => road.currentVersionId));
  const selection = useSurveyScopeFields(projectId, roads.data ?? []);
  const [accessPoint, setAccessPoint] = useState(false);
  const [operatorId, setOperatorId] = useState('');
  const [validation, setValidation] = useState('');
  const [assigned, setAssigned] = useState<SurveyTaskDetail>();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const notice = useRef<HTMLParagraphElement>(null);
  const verified = useResource('pm-assigned-task:' + (assigned?.id ?? ''), async signal => {
    if (!assigned) return undefined;
    const current = await readSurveyTask(projectId, assigned.id, signal);
    if (current.operatorId !== assigned.operatorId) throw Error('Nhiệm vụ vừa đổi người điều khiển. Hãy kiểm tra lại hồ sơ.');
    return current;
  });
  const command = usePmCommand<SurveyTaskDetail>(task => {
    assertProjectScope(task.projectId, projectId, 'Nhiệm vụ đã giao');
    if (!task.id || task.operatorId !== operatorId) throw Error('Nhiệm vụ trả về chưa khớp với phân công.');
    setAssigned(task);
    onAssigned?.();
    void reloadPlan();
    requestAnimationFrame(() => notice.current?.focus({preventScroll: true}));
  }, () => {
    operators.retry();
    if (from) void reloadPlan();
    else roads.retry();
  }, error => error.status === 409 && ['concurrency_conflict', 'survey_source_scope_invalid', 'survey_plan_state_conflict',
    'survey_task_plan_mismatch'].includes(error.code ?? '') || error.status === 404 && error.code === 'identity_user_not_found');

  const locked = command.busy || command.canReplay || command.denied || Boolean(assigned) || refreshing || refreshFailed || !canAssign;
  const operator = operators.data?.find(row => row.userId === operatorId);

  async function reloadPlan() {
    if (!refreshPlan) return;
    setRefreshing(true);
    setRefreshFailed(false);
    try {
      await refreshPlan();
    } catch {
      setRefreshFailed(true);
    } finally {
      setRefreshing(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !operator) return;
    const fields = new FormData(event.currentTarget);
    const scope = from ? readPinnedSurveyScope(from.plan.scope ?? [], fields) : selection.getScope(fields);
    if (!scope.length) {
      setValidation('Chọn ít nhất một đoạn tuyến và một vị trí khảo sát.');
      return;
    }
    const due = String(fields.get('dueAt') ?? '');
    const dueAt = due ? Date.parse(due + ':00+07:00') : null;
    if (dueAt !== null && !Number.isFinite(dueAt)) {
      setValidation('Hạn nộp chưa hợp lệ.');
      return;
    }
    const longitude = Number(fields.get('longitude'));
    const latitude = Number(fields.get('latitude'));
    if (accessPoint && (!fields.get('longitude') || !fields.get('latitude') || !Number.isFinite(longitude) ||
      !Number.isFinite(latitude) || Math.abs(longitude) > 180 || Math.abs(latitude) > 90)) {
      setValidation('Kiểm tra lại kinh độ và vĩ độ của điểm tiếp cận.');
      return;
    }
    setValidation('');
    const body = JSON.stringify({
      scope, operatorId, surveyType: from ? from.plan.surveyType : fields.get('surveyType'),
      ...(dueAt === null ? {} : {dueAt: new Date(dueAt).toISOString()}),
      ...(accessPoint ? {accessPoint: {point: {longitude, latitude}, source: 'MANUAL'}} : {}),
      ...(from ? {planId: from.plan.id, ...(from.occurrence ? {occurrenceId: from.occurrence.id} : {})} : {}),
    });
    void command.send({path: '/projects/' + projectId + '/survey-tasks', body});
  }

  return <form className="card pmSurveyCreateForm" aria-label={title} onSubmit={submit}>
    <h2>{title}</h2>
    <ResourceState state={operators} loading="Đang tải người điều khiển của dự án…"/>
    {operators.data?.length === 0 && <EmptyState title="Chưa có người điều khiển đủ điều kiện trong dự án."/>}
    {!from && <ResourceState state={roads} loading="Đang tải tuyến hiện hành của dự án…"/>}
    {!from && roads.data?.length === 0 && <EmptyState title="Chưa có tuyến hiện hành để giao nhiệm vụ."/>}
    <fieldset disabled={locked}>
      <div className="pmSurveyCreateFields">
        {!from && Boolean(roads.data?.length) && <SurveyScopeSelectors selection={selection}/>}
        {!from && <SurveyTypeSelect/>}
        {Boolean(operators.data?.length) && <label>Người điều khiển
          <select aria-label="Người điều khiển" required value={operatorId} onChange={event => setOperatorId(event.target.value)}>
            <option value="">Chọn người điều khiển</option>
            {operators.data?.map(row => <option key={row.userId} value={row.userId}>{row.displayName}</option>)}
          </select>
          {operator && <span className="pmSurveySelectedRoad">{operator.displayName}</span>}
        </label>}
        <label>Hạn nộp (Việt Nam)<input type="datetime-local" name="dueAt"/></label>
      </div>
      {from ? <PinnedSurveyScopeOptions scope={from.plan.scope ?? []} source="kế hoạch"/>
        : <SurveyScopeOptions selection={selection}/>}
      <div className="pmSurveyCreateOptions">
        <fieldset><label className="inlineControl">
          <input type="checkbox" checked={accessPoint} onChange={event => setAccessPoint(event.target.checked)}/>
          Thêm điểm tiếp cận
        </label></fieldset>
      </div>
      {accessPoint && <div className="pmSurveyCreateFields">
        <label>Kinh độ<input type="number" required name="longitude" min="-180" max="180" step="any"/></label>
        <label>Vĩ độ<input type="number" required name="latitude" min="-90" max="90" step="any"/></label>
      </div>}
    </fieldset>
    {validation && <p role="alert">{validation}</p>}
    {refreshing && <p role="status">Đang đọc lại kế hoạch…</p>}
    {refreshFailed && <p role="alert">Chưa đọc lại được kế hoạch.</p>}
    {command.error && <p role="alert">{command.error}</p>}
    {!canAssign && !assigned && !refreshing && !refreshFailed && <p>Kế hoạch hiện tại không tiếp nhận phân công.</p>}
    {assigned && <div className="pmSurveyCreateResult">
      <p role="status" ref={notice} tabIndex={-1}>Đã giao nhiệm vụ khảo sát.</p>
      <ResourceState state={verified} loading="Đang đọc lại nhiệm vụ…"/>
      {verified.data && taskHref && <a className="secondary" href={taskHref(verified.data.id)}>Mở nhiệm vụ vừa giao</a>}
    </div>}
    <div className="pmSurveyCreateActions">
      <button type="button" className="secondary" disabled={command.busy || command.canReplay || refreshing}
        onClick={close}>{assigned ? 'Đóng' : 'Hủy'}</button>
      {refreshFailed && <button type="button" className="secondary" onClick={() => void reloadPlan()}>Thử tải lại kế hoạch</button>}
      {command.canReplay && <button type="button" className="primary" onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
      {!assigned && !command.canReplay && <button type="submit" className="primary"
        disabled={locked || !operator || (!from && !selection.ready)}>
        {command.busy ? 'Đang giao…' : 'Xác nhận giao nhiệm vụ'}
      </button>}
    </div>
  </form>;
}
