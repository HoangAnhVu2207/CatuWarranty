import {useRef, useState, type FormEvent} from 'react';
import {errorText} from '../../core/http';
import {usePreviewConfig} from '../../core/preview';
import {useResource, type Resource} from '../../core/resource';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {isPmRowVersion, usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {listProjectMembers, readSurveyTask} from './Survey.api';
import {PinnedSurveyScopeOptions, readPinnedSurveyScope} from './SurveyScopeFields';
import type {SurveyTaskDataset, SurveyTaskDetail} from './Survey.types';
import './SurveyPlanCreate.scss';

const titles = {
  reassign: 'Đổi người điều khiển',
  cancel: 'Hủy nhiệm vụ',
  supplements: 'Yêu cầu khảo sát bổ sung',
} as const;
type Action = keyof typeof titles;
type Props = {
  task: SurveyTaskDetail;
  datasets: Resource<SurveyTaskDataset[]>;
  onUpdated: (task: SurveyTaskDetail) => void;
  getTaskHref?: (taskId: string, projectId: string) => string;
};

const openStatuses = new Set(['NEW_ASSIGNED', 'ASSIGNED', 'REASSIGNED', 'ACCEPTED', 'IN_PROGRESS',
  'REJECTED', 'DECLINED', 'SUPPLEMENT_REQUIRED']);

function canRun(action: Action, task: SurveyTaskDetail, datasets: SurveyTaskDataset[] | undefined) {
  if (!datasets || !isPmRowVersion(task.version)) return false;
  const status = task.status.toUpperCase();
  const open = openStatuses.has(status);
  if (action === 'reassign') return open && datasets.length === 0 && !task.supplementTaskId;
  if (action === 'cancel') return open && !datasets.some(row => row.submittedAt);
  return (open || status === 'SUBMITTED') && datasets.length > 0 &&
    task.scope.some(row => row.segmentSetId && row.segmentIds?.length);
}

export function SurveyTaskActions(props: Props) {
  const {capabilities} = usePreviewConfig();
  const [selected, setSelected] = useState<Action>();
  const buttons = useRef<Partial<Record<Action, HTMLButtonElement | null>>>({});
  const notices = useRef<HTMLHeadingElement>(null);
  const actions = (Object.keys(titles) as Action[]).filter(action => canRun(action, props.task, props.datasets.data));

  if (!capabilities.manageSurveyTask || (!selected && !actions.length)) return null;
  return <article className="pmSurveyDetailCard">
    <h2 ref={notices} tabIndex={-1}>Điều phối nhiệm vụ</h2>
    <div className="pmSurveyCreateActions">
      {actions.map(action => <button key={action} ref={element => {buttons.current[action] = element;}}
        type="button" className="secondary" aria-expanded={selected === action} disabled={Boolean(selected)}
        onClick={() => setSelected(action)}>{titles[action]}</button>)}
    </div>
    {selected && <TaskActionForm {...props} action={selected} close={() => {
      setSelected(undefined);
      requestAnimationFrame(() => (buttons.current[selected] ?? notices.current ??
        document.querySelector<HTMLElement>('.pmSurveyDetailBack'))?.focus({preventScroll: true}));
    }}/>}
  </article>;
}

function TaskActionForm({task, datasets, onUpdated, getTaskHref, action, close}: Props & {action: Action; close: () => void}) {
  const {id, projectId} = task;
  const title = titles[action];
  const withOperator = action !== 'cancel';
  const operators = useResource('pm-survey-task-action-operators:' + projectId + ':' + withOperator, async signal =>
    withOperator ? (await listProjectMembers(projectId, signal, 'OPERATOR'))
      .filter(row => row.role === 'OPERATOR' && row.status === 'ACTIVE') : []);
  const [operatorId, setOperatorId] = useState('');
  const [validation, setValidation] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [receipt, setReceipt] = useState<SurveyTaskDetail>();
  const [result, setResult] = useState<SurveyTaskDetail>();
  const notice = useRef<HTMLParagraphElement>(null);
  const operator = operators.data?.find(row => row.userId === operatorId &&
    (receipt || action !== 'reassign' || row.userId !== task.operatorId));

  async function refresh(saved?: SurveyTaskDetail) {
    setRefreshError('');
    setRefreshing(true);
    try {
      const current = await readSurveyTask(projectId, id);
      onUpdated(current);
      if (!saved) return;
      if (action === 'supplements' && saved.supplementTaskId) {
        const child = await readSurveyTask(projectId, saved.supplementTaskId);
        if (child.parentTaskId !== id || child.operatorId !== savedOperatorId.current) {
          throw Error('Nhiệm vụ bổ sung trả về không khớp với phân công.');
        }
        setResult(child);
      } else {
        if (action === 'reassign' && current.operatorId !== saved.operatorId ||
          action === 'cancel' && !['CANCELLED', 'CANCELED'].includes(current.status)) {
          throw Error('Nhiệm vụ đã đổi trạng thái sau khi lưu. Hãy kiểm tra lại hồ sơ.');
        }
        setResult(current);
      }
      requestAnimationFrame(() => notice.current?.focus({preventScroll: true}));
    } catch (cause) {
      setRefreshError(errorText(cause));
    } finally {
      setRefreshing(false);
    }
  }

  const savedOperatorId = useRef('');
  const command = usePmCommand<SurveyTaskDetail>(saved => {
    if (saved.id !== id || saved.projectId !== projectId || (action === 'supplements' && !saved.supplementTaskId)) {
      throw Error('Kết quả trả về không khớp với nhiệm vụ.');
    }
    setReceipt(saved);
    void refresh(saved);
  }, () => {
    void refresh();
    datasets.retry();
    if (withOperator) operators.retry();
  }, error => error.status === 409 && ['concurrency_conflict','survey_invalid_state_transition'].includes(error.code ?? '')
    || error.status === 404 && error.code === 'identity_user_not_found');

  const allowed = canRun(action, task, datasets.data);
  const locked = command.busy || command.canReplay || command.denied || refreshing ||
    Boolean(refreshError || receipt) || !allowed;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !confirmed || (withOperator && !operator)) return;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get('reason') ?? '').trim();
    if (!reason) {
      setValidation('Nhập lý do thực hiện.');
      return;
    }
    const scope = action === 'supplements' ? readPinnedSurveyScope(task.scope, fields) : undefined;
    if (scope?.length === 0) {
      setValidation('Chọn ít nhất một đoạn cần khảo sát bổ sung.');
      return;
    }
    const date = String(fields.get('dueAt') ?? '');
    const due = date ? Date.parse(date + ':00+07:00') : null;
    if (due !== null && !Number.isFinite(due)) {
      setValidation('Hạn nộp mới chưa hợp lệ.');
      return;
    }
    setValidation('');
    savedOperatorId.current = operatorId;
    const body = JSON.stringify({reason,
      ...(withOperator ? {operatorId} : {}),
      ...(scope ? {scope} : {}),
      ...(due === null ? {} : {dueAt:new Date(due).toISOString()}),
    });
    void command.send({path:'/survey-tasks/' + id + '/' + action, body, version:task.version});
  }

  const successText = action === 'cancel' ? 'Đã hủy nhiệm vụ.' :
    action === 'reassign' ? 'Đã đổi người điều khiển.' : 'Đã giao nhiệm vụ khảo sát bổ sung.';
  const memberOptions = operators.data?.filter(row => receipt || action !== 'reassign' || row.userId !== task.operatorId);

  return <form className="pmSurveyCreateForm pmSurveyPostpone" aria-label={title} onSubmit={submit}>
    <h3>{title}</h3>
    {withOperator && <>
      <ResourceState state={operators} loading="Đang tải người điều khiển của dự án…"/>
      {memberOptions?.length === 0 && <EmptyState title="Chưa có người điều khiển phù hợp trong dự án."/>}
    </>}
    <fieldset disabled={locked}>
      {withOperator && <div className="pmSurveyCreateFields">
        {Boolean(memberOptions?.length) && <label>{action === 'reassign' ? 'Người điều khiển mới' : 'Người điều khiển'}
          <select aria-label={action === 'reassign' ? 'Người điều khiển mới' : 'Người điều khiển'} required
            value={operatorId} onChange={event => setOperatorId(event.target.value)}>
            <option value="">Chọn người điều khiển</option>
            {memberOptions?.map(row => <option key={row.userId} value={row.userId}>{row.displayName}</option>)}
          </select>
          {operator && <span className="pmSurveySelectedRoad">{operator.displayName}</span>}
        </label>}
        {action === 'reassign' && <label>Hạn nộp mới (Việt Nam)<input type="datetime-local" name="dueAt"/></label>}
      </div>}
      {action === 'supplements' && <PinnedSurveyScopeOptions scope={task.scope} source="nhiệm vụ gốc"/>}
      <label>Lý do<textarea autoFocus required rows={3} name="reason" maxLength={2000}/></label>
      <div className="pmSurveyCreateOptions">
        <fieldset><label className="inlineControl">
          <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>
          {action === 'cancel' ? 'Tôi xác nhận hủy nhiệm vụ này' : 'Tôi đã kiểm tra lại thông tin phân công'}
        </label></fieldset>
      </div>
    </fieldset>
    {!allowed && !receipt && <p>Nhiệm vụ hiện tại không còn đủ điều kiện thực hiện.</p>}
    {refreshing && <p role="status">Đang đọc lại nhiệm vụ…</p>}
    {(validation || refreshError || command.error) && <p role="alert">{validation || refreshError || command.error}</p>}
    {result && <div className="pmSurveyCreateResult">
      <p role="status" ref={notice} tabIndex={-1}>{successText}</p>
      {action === 'supplements' && getTaskHref &&
        <a className="secondary" href={getTaskHref(result.id, projectId)}>Mở nhiệm vụ bổ sung</a>}
    </div>}
    <div className="pmSurveyCreateActions">
      <button type="button" className="secondary" onClick={close} disabled={refreshing || command.busy || command.canReplay}>
        {receipt ? 'Đóng' : 'Quay lại'}
      </button>
      {refreshError && <button type="button" className="secondary" onClick={() => void refresh(receipt)}>Thử tải lại nhiệm vụ</button>}
      {command.canReplay && <button type="button" className="primary" onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
      {!receipt && !command.canReplay && <button type="submit" className="primary" disabled={locked || !confirmed || (withOperator && !operator)}>
        {command.busy ? 'Đang xử lý…' : action === 'cancel' ? 'Xác nhận hủy nhiệm vụ' :
          action === 'reassign' ? 'Xác nhận đổi người' : 'Xác nhận yêu cầu bổ sung'}
      </button>}
    </div>
  </form>;
}
