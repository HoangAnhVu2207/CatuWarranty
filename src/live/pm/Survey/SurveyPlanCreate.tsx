import {useRef, useState, type FormEvent} from 'react';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import type {WorkPackageWarranty} from '../../Project/Project.api';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {assertProjectScope, readProjectWorkPackage, readSurveyPlan} from './Survey.api';
import {SurveyScopeOptions, SurveyScopeSelectors, SurveyTypeSelect, useSurveyScopeFields} from './SurveyScopeFields';
import type {SurveyPlanDetail} from './Survey.types';
import './SurveyPlanCreate.scss';

const dateLabel = new Intl.DateTimeFormat('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short'});
const local = (value: string) => Date.parse(value + (value.length === 10 ? 'T00:00' : '') + ':00+07:00');
const warrantyInScope = (row: WorkPackageWarranty, road: string) =>
  ['ACTIVE', 'PLANNED'].includes(row.status.toUpperCase()) && (!row.roadSectionId || row.roadSectionId === road);
const dateOnly = (value: string) => value.slice(0, 10);
const dateText = (value: string) => Number.isFinite(local(dateOnly(value))) ? dateLabel.format(local(dateOnly(value))) : 'Chưa có';

export function SurveyPlanCreate({projectId, onCreated, planHref}: {
  projectId: string; onCreated: () => void; planHref?: (id: string) => string;
}) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  if (!capabilities.createSurveyPlan) return null;
  return <section className="pmSurveyCreate">
    <button ref={trigger} type="button" className="primary" aria-expanded={open} aria-controls="pmSurveyCreateForm"
      onClick={() => setOpen(true)} disabled={open}>Tạo kế hoạch</button>
    <div id="pmSurveyCreateForm" hidden={!open}>
      {open && <CreateForm projectId={projectId} onCreated={onCreated} planHref={planHref}
        close={() => {setOpen(false); requestAnimationFrame(() => trigger.current?.focus({preventScroll: true}));}}/>}
    </div>
  </section>;
}

function CreateForm({projectId, onCreated, planHref, close}: {
  projectId: string; onCreated: () => void; planHref?: (id: string) => string; close: () => void;
}) {
  const refs = useResource('pm-create-plan:' + projectId, async signal => {
    const wp = await readProjectWorkPackage(projectId, signal);
    return {roads: wp.roadSections.filter(road => road.currentVersionId), warranties: wp.warranties ?? []};
  });
  const selection = useSurveyScopeFields(projectId, refs.data?.roads ?? []);
  const {road, roadId} = selection;
  const [validation, setValidation] = useState('');
  const [warrantyId, setWarrantyId] = useState('');
  const [created, setCreated] = useState<SurveyPlanDetail>();
  const outcome = useRef<HTMLParagraphElement>(null);
  const readback = useResource('pm-created-plan:' + (created?.id ?? ''), signal =>
    created ? readSurveyPlan(projectId, created.id, signal) : Promise.resolve(undefined));
  const command = usePmCommand<SurveyPlanDetail>(plan => {
    assertProjectScope(plan.projectId, projectId, 'Kế hoạch đã tạo');
    if (!plan.id) throw Error('Chưa nhận được mã kế hoạch mới.');
    setCreated(plan);
    onCreated();
    requestAnimationFrame(() => outcome.current?.focus({preventScroll: true}));
  }, () => refs.retry(), (error) => error.status === 409 && error.code === 'concurrency_conflict');
  const locked = command.busy || command.canReplay || command.denied || Boolean(created);
  const warranties = refs.data?.warranties.filter(row => warrantyInScope(row, roadId)) ?? [];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selection.ready || locked) return;
    setValidation('');
    const fields = new FormData(event.currentTarget);
    const plannedAt = String(fields.get('plannedAt') ?? '');
    const start = local(plannedAt);
    const warranty = warranties.find(row => row.warrantyId === fields.get('warranty'));
    if (!warranty || !Number.isFinite(start) || start < local(dateOnly(warranty.warrantyStartDate)) ||
      start + 3600_000 > local(dateOnly(warranty.warrantyEndDate)) + 86_400_000) {
      setValidation('Chọn giờ bắt đầu sao cho cả giờ khảo sát nằm trong thời hạn bảo hành.');
      return;
    }
    const scope = selection.getScope(fields);
    if (!scope.length) {
      setValidation('Chọn ít nhất một đoạn tuyến và một vị trí khảo sát.');
      return;
    }
    const frequency = fields.get('frequency');
    const body = JSON.stringify({
      scope, plannedAt: new Date(start).toISOString(), surveyType: fields.get('surveyType'), warrantyId: warranty.warrantyId,
      ...(frequency === 'WEEKLY' || frequency === 'MONTHLY' ? {recurrence: {frequency, untilWarrantyEnd: true}} : {}),
    });
    void command.send({path: `/projects/${projectId}/survey-plans`, body});
  }

  return <form className="card pmSurveyCreateForm" onSubmit={submit}>
    <h2>Tạo kế hoạch khảo sát</h2>
    <ResourceState state={refs} loading="Đang tải tuyến và bảo hành của dự án…"/>
    {refs.data?.roads.length === 0 && <EmptyState title="Chưa có tuyến hiện hành để lập kế hoạch."/>}
    {refs.data && refs.data.roads.length > 0 && <fieldset disabled={locked}>
      <div className="pmSurveyCreateFields">
        <SurveyScopeSelectors selection={selection} autoFocus onRoadChange={() => {setWarrantyId(''); setValidation('');}}/>
        <SurveyTypeSelect/>
        <label>Giờ bắt đầu (Việt Nam)<input type="datetime-local" name="plannedAt" required/></label>
        <label>Tần suất
          <select name="frequency">
            <option value="NONE">Một lần</option><option value="WEEKLY">Hằng tuần đến hết bảo hành</option>
            <option value="MONTHLY">Hằng tháng đến hết bảo hành</option>
          </select>
        </label>
        {road && <label>Thời hạn bảo hành
          <select name="warranty" required value={warrantyId} onChange={event => setWarrantyId(event.target.value)}>
            <option value="">Chọn thời hạn bảo hành</option>
            {warranties.map(row => <option value={row.warrantyId} key={row.warrantyId}>
              {dateText(row.warrantyStartDate)} – {dateText(row.warrantyEndDate)} · {row.roadSectionId ? 'Theo tuyến' : 'Toàn dự án'}
            </option>)}
          </select>
        </label>}
      </div>
      {road && !warranties.length && <p>Tuyến này chưa có thời hạn bảo hành phù hợp.</p>}
      <SurveyScopeOptions selection={selection}/>
    </fieldset>}
    {validation && <p role="alert">{validation}</p>}
    {command.error && <p role="alert">{command.error}</p>}
    {created && <div className="pmSurveyCreateResult">
      <p role="status" tabIndex={-1} ref={outcome}>Đã tạo kế hoạch khảo sát.</p>
      <ResourceState state={readback} loading="Đang đọc lại kế hoạch…"/>
      {readback.data && planHref && <a className="secondary" href={planHref(readback.data.id)}>Mở kế hoạch vừa tạo</a>}
    </div>}
    <div className="pmSurveyCreateActions">
      <button type="button" className="secondary" onClick={close} disabled={command.busy || command.canReplay}>{created ? 'Đóng' : 'Hủy'}</button>
      {command.canReplay && <button type="button" className="primary" onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
      {!created && !command.canReplay && <button type="submit" className="primary"
        disabled={locked || !warranties.length || !selection.ready}>{command.busy ? 'Đang tạo…' : 'Xác nhận tạo kế hoạch'}</button>}
    </div>
  </form>;
}
