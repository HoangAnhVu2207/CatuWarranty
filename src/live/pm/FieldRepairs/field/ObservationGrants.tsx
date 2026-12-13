import {useLayoutEffect, useRef, useState, type FormEvent} from 'react';
import {defectName} from '../../../core/labels';
import {usePreviewConfig} from '../../../core/preview';
import {dateTime, useResource} from '../../../core/resource';
import {ReadOnlyBanner, ShortId, StatusPill} from '../../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../../shared/ResourceState/ResourceState';
import {DataTable} from '../../../shared/DataTable/DataTable';
import {isPmRowVersion, usePmCommand, type PmCommand} from '../shared/usePmCommand';
import {readFieldTaskDetail} from './field.api';
import type {FieldTaskDetail} from './field.types';
import {canPrepareGrant, grantRoot, readGrantAssignees, readGrantOptions, readGrants, readGrantSegments, type ObservationGrant} from './observationGrants.api';
import './ObservationGrants.scss';

const meters = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 3});
const calendarMessage = 'Thời gian phải nằm trong khoảng phân công và trước hạn nộp của nhiệm vụ.';

function formatKmStation(value: number): string {
  const rounded = Math.round(Math.abs(value));
  const km = Math.floor(rounded / 1000);
  const rem = String(rounded % 1000).padStart(3, '0');
  return `Km ${value < 0 ? '−' : ''}${km}+${rem}`;
}
const messages = {
  403: {title: 'Bạn chưa được cấp quyền xem quyền xử lý nhanh', description: 'Hãy kiểm tra quyền của bạn trong dự án.'},
  404: {title: 'Chưa truy cập được quyền xử lý nhanh', description: 'Kiểm tra nhiệm vụ và khả năng hỗ trợ của máy chủ.'},
};

function grantStatus(row: ObservationGrant) {
  if (row.revokedAt) return {text: 'Đã thu hồi', tone: 'neutral' as const};
  if (Date.parse(row.endsAt) <= Date.now()) return {text: 'Hết hiệu lực', tone: 'neutral' as const};
  if (Date.parse(row.startsAt) > Date.now()) return {text: 'Chưa đến hạn', tone: 'wait' as const};
  return {text: 'Đang hiệu lực', tone: 'ok' as const};
}

function GrantForm({project, task, submit, disabled, revision}: {
  project: string; task: FieldTaskDetail; submit: (body: string) => void; disabled: boolean; revision: number;
}) {
  const options = useResource(`grant-options:${project}:${task.id}:${task.assignmentId}:${task.version}:${revision}`, signal => readGrantOptions(project, task, signal));
  const [segmentId, setSegmentId] = useState('');
  const [validation, setValidation] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const data = options.data;
  if (!data) return <ResourceState state={options} loading="Đang tải đội, đoạn tuyến và chính sách…"/>;
  if (!data.crew || !data.physicalRoadId || !data.segments.length || !data.policies.length) {
    return <EmptyState title="Chưa đủ dữ liệu để cấp quyền.">
      Kiểm tra phân công hiện hành, đoạn tuyến đã công bố và chính sách áp dụng.
    </EmptyState>;
  }
  const crew = data.crew;
  const segment = data.segments.find(row => row.id === segmentId);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = new FormData(event.currentTarget);
    const text = (field: string) => String(draft.get(field) ?? '').trim();
    const policyRevisionId = text('policy');
    const fromMeters = Number(text('from'));
    const toMeters = Number(text('to'));
    const offsetFromMeters = Number(text('offsetFrom'));
    const offsetToMeters = Number(text('offsetTo'));
    const startsAt = new Date(text('startsAt') + ':00+07:00');
    const endsAt = new Date(text('endsAt') + ':00+07:00');
    const repairPlan = text('repairPlan');
    setValidation('');
    if (!segment || !data?.policies.some(row => row.id === policyRevisionId) || !task.routeVersionId || !task.segmentSetId) return;
    if (fromMeters < segment.fromOffsetMeters || toMeters > segment.toOffsetMeters || fromMeters >= toMeters || offsetFromMeters >= offsetToMeters) {
      setValidation('Mốc dọc phải nằm trong đoạn đã chọn. Mỗi mốc cuối phải lớn hơn mốc đầu.');
      return;
    }
    if (!Number.isFinite(+startsAt) || !Number.isFinite(+endsAt) || +startsAt < Date.parse(crew.assignedAt)
      || +endsAt <= Date.now() || +endsAt <= +startsAt || +endsAt > Date.parse(task.dueAt ?? '')) {
      setValidation(calendarMessage);
      return;
    }
    if (!repairPlan) {
      setValidation('Nhập phương án xử lý trước khi cấp quyền.');
      return;
    }
    submit(JSON.stringify({
      assignmentId: crew.assignmentId, policyRevisionId, segmentId, repairPlan,
      startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(),
      scope: {physicalRoadId: data.physicalRoadId, routeVersionId: task.routeVersionId, segmentSetId: task.segmentSetId,
        layoutRevisionId: task.layoutRevisionId ?? null, slabId: null, fromMeters, toMeters, offsetFromMeters, offsetToMeters},
    }));
  }

  return <form className="pmGrantForm" onSubmit={onSubmit} onChange={event => { const input = event.target; if ((input instanceof HTMLInputElement || input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement) && input.name) setValues(previous => ({...previous, [input.name]: input.value})); }}>
    <fieldset disabled={disabled}>
      <legend>Cấp quyền cho chuyến hiện trường</legend>
      <p>Đội được cấp <strong>{crew.displayName || 'Đội được phân công hiện tại'}</strong></p>
      <div className="pmGrantInputs">
        <label>Chính sách đã công bố
          <select name="policy" required defaultValue={values.policy ?? ""}>
            <option value="" disabled>Chọn chính sách</option>
            {data.policies.map(row => <option key={row.id} value={row.id}>{defectName(row.defectTypeCode)} · Bản {row.revision ?? 'hiện hành'}</option>)}
          </select>
        </label>
        <label>Đoạn tuyến
          <select value={segmentId} onChange={e => setSegmentId(e.target.value)} required>
            <option value="" disabled>Chọn đoạn tuyến</option>
            {data.segments.map(row => <option key={row.id} value={row.id}>Đoạn {row.sequence} · {meters.format(row.fromOffsetMeters)}–{meters.format(row.toOffsetMeters)} m</option>)}
          </select>
        </label>
        <label>Từ mốc (m)<input name="from" defaultValue={values.from} type="number" step="0.001" min={0} required/></label>
        <label>Đến mốc (m)<input name="to" defaultValue={values.to} type="number" step="0.001" min={0} required/></label>
        <label>Từ độ lệch ngang (m)<input name="offsetFrom" defaultValue={values.offsetFrom} type="number" step="0.001" required/></label>
        <label>Đến độ lệch ngang (m)<input name="offsetTo" defaultValue={values.offsetTo} type="number" step="0.001" required/></label>
        <label>Bắt đầu hiệu lực<input name="startsAt" defaultValue={values.startsAt} type="datetime-local" required/></label>
        <label>Hết hiệu lực<input name="endsAt" defaultValue={values.endsAt} type="datetime-local" required/></label>
      </div>
      <p className="fieldDetailMuted">Giờ Việt Nam (UTC+7) · Hạn nhiệm vụ {dateTime(task.dueAt ?? undefined)}</p>
      <label>Phương án xử lý<textarea name="repairPlan" defaultValue={values.repairPlan} maxLength={1000} required rows={3}/></label>
      {validation && <p role="alert">{validation}</p>}
      <div className="pmGrantActions"><button className="primary" type="submit">Xác nhận cấp quyền</button></div>
    </fieldset>
  </form>;
}

function GrantPanel({project, task}: {project: string; task: FieldTaskDetail}) {
  const {capabilities} = usePreviewConfig();
  const list = useResource(`grants:${project}:${task.id}`, signal => readGrants(project, task.id, signal));
  const assignees = useResource(`grant-crew:${project}:${task.id}:${task.assignmentId}`, signal => readGrantAssignees(project, task.id, signal));
  const segments = useResource(`grant-segments:${project}:${task.id}:${task.routeVersionId ?? ''}:${task.segmentSetId ?? ''}`, signal => readGrantSegments(project, task, signal));
  const [creating, setCreating] = useState(false);
  const [revision, setRevision] = useState(0);

  const latestTask = useResource(`grant-task:${project}:${task.id}:${revision}`, async signal => revision ? readFieldTaskDetail(project, task.id, signal) : task);
  const effectiveTask = latestTask.data ?? task;
  const [revokeId, setRevokeId] = useState('');
  const [reason, setReason] = useState('');
  const [result, setResult] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef('');
  const path = grantRoot(project, task.id);
  const command = usePmCommand<ObservationGrant>(row => {
    pendingFocus.current = row.id;
    setResult(creating ? 'Đã cấp quyền xử lý nhanh.' : 'Đã thu hồi quyền xử lý nhanh.');
    setCreating(false);
    setRevokeId('');
    setReason('');
    list.retry();
  }, () => {
    list.retry();
    if (creating) { setRevision(value => value + 1); }
  });
  useLayoutEffect(() => {
    if (!list.data || !pendingFocus.current) return;
    const id = pendingFocus.current;
    pendingFocus.current = '';
    const statuses = panel.current?.querySelectorAll<HTMLElement>('[data-grant-status]');
    const status = Array.from(statuses ?? []).find(node => node.dataset.grantStatus === id && node.getClientRects().length > 0);
    if (!status) return;
    status.focus({preventScroll: true});
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    status.scrollIntoView({block: 'nearest', inline: 'nearest', behavior: reduceMotion ? 'instant' : 'smooth'});
  }, [list.data]);
  const revokeRow = list.data?.find(row => row.id === revokeId);
  const locked = command.busy || command.canReplay;
  const disabled = locked || command.denied || !list.data;
  const allowCreate = capabilities.manageObservationGrants && canPrepareGrant(effectiveTask) && !command.denied;

  function submit(request: PmCommand) {
    setResult('');
    void command.send(request);
  }

  return <div className="pmGrantPanel" ref={panel}>
    <ResourceState state={list} messages={messages} loading="Đang tải quyền xử lý nhanh…"/>
    {list.data && <>
      {list.data.length === 0 && <EmptyState title="Chưa cấp quyền xử lý nhanh cho nhiệm vụ này."/>}
      {list.data.length > 0 && <DataTable rows={list.data} rowKey={row => row.id} ariaLabel="Các quyền xử lý nhanh" columns={[
        {key: 'crew', header: 'Đội được cấp', mobilePrimary: true, render: row => assignees.data?.find(crew => crew.assignmentId === row.parentAssignmentId && crew.userId === row.crewId)?.displayName || 'Chưa có tên đội'},
        {key: 'segment', header: 'Đoạn tuyến', render: row => {
          const seg = segments.data?.find(item => item.id === row.segmentId);
          return seg ? <span className="pmGrantNumber">Đoạn {seg.sequence}</span> : <ShortId value={row.segmentId} label="mã đoạn" compact/>;
        }},
        {key: 'scope', header: 'Phạm vi mốc km', render: row => <span className="pmGrantNumber">{formatKmStation(row.scope.fromMeters)} – {formatKmStation(row.scope.toMeters)}<br/><small>{meters.format(row.scope.fromMeters)}–{meters.format(row.scope.toMeters)} m</small></span>},
        {key: 'time', header: 'Thời hạn', render: row => <span className="pmGrantNumber">{dateTime(row.startsAt)}<br/>{dateTime(row.endsAt)}</span>},
        {key: 'status', header: 'Hiệu lực', render: row => {
          const status = grantStatus(row);
          return <span className="pmGrantStatus" data-grant-status={row.id} tabIndex={-1}>
            <StatusPill tone={status.tone}>{status.text}</StatusPill>
          </span>;
        }},
        {key: 'actions', header: 'Thao tác', render: row => !row.revokedAt && isPmRowVersion(row.version) && capabilities.manageObservationGrants && !command.denied
          ? <button className="secondary" type="button" disabled={locked || creating || Boolean(revokeId)}
              onClick={() => { command.reset(); setRevokeId(row.id); setResult(''); }}>Thu hồi</button> : null},
      ]}/>}
      {(!capabilities.manageObservationGrants || command.denied) && (
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem quyền xử lý nhanh."/>
      )}
      {allowCreate && !creating && !revokeId && <div className="pmGrantActions">
        <button className="primary" type="button" disabled={locked} onClick={() => { command.reset(); setCreating(true); setResult(''); }}>
          Cấp quyền mới
        </button>
      </div>}
      {!allowCreate && capabilities.manageObservationGrants && !command.denied && <p className="fieldDetailMuted">Có thể cấp quyền khi nhiệm vụ còn hạn, đã phân công và có đoạn tuyến phù hợp.</p>}
    </>}
    {creating && <>
      {revision > 0 && !latestTask.data && <ResourceState state={latestTask} loading="Đang đọc lại nhiệm vụ…"/>}
      <GrantForm project={project} task={effectiveTask} revision={revision} disabled={disabled || !allowCreate || (revision > 0 && !latestTask.data)} submit={body => submit({path, body})}/>
      <button className="secondary" type="button" disabled={locked} onClick={() => { command.reset(); setCreating(false); }}>Đóng biểu mẫu cấp quyền</button>
    </>}
    {revokeId && <form className="pmGrantForm" onSubmit={e => {
      e.preventDefault();
      if (revokeRow && !revokeRow.revokedAt && isPmRowVersion(revokeRow.version) && reason.trim()) {
        submit({path: path + '/' + encodeURIComponent(revokeId) + '/revoke', body: JSON.stringify({reason: reason.trim()}), version: revokeRow.version});
      }
    }}>
      <fieldset disabled={disabled}>
        <legend>Thu hồi quyền xử lý nhanh</legend>
        <label>Lý do thu hồi<textarea required rows={2} maxLength={1000} value={reason} onChange={e => setReason(e.target.value)}/></label>
        {list.data && (!revokeRow || revokeRow.revokedAt) && <p>Quyền này không còn khả dụng để thu hồi.</p>}
        <div className="pmGrantActions">
          <button type="button" className="secondary" onClick={() => { command.reset(); setRevokeId(''); setReason(''); }}>Hủy</button>
          <button type="submit" className="primary" disabled={!revokeRow || Boolean(revokeRow.revokedAt) || !isPmRowVersion(revokeRow.version) || !reason.trim()}>
            Xác nhận thu hồi
          </button>
        </div>
      </fieldset>
    </form>}
    {command.error && <p role="alert">{command.error}</p>}
    {command.canReplay && <button type="button" className="secondary" disabled={command.busy} onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
    {result && <p role="status">{result}</p>}
  </div>;
}

export function ObservationGrants({project, task}: {project: string; task: FieldTaskDetail}) {
  const [opened, setOpened] = useState(false);
  return <section className="fieldDetailCard pmGrantCard" aria-label="Quyền xử lý nhanh">
    <h2><button type="button" className="secondary" aria-expanded={opened} aria-controls="pmGrantPanel"
      onClick={() => setOpened(value => !value)}>Quyền xử lý nhanh</button></h2>
    <div id="pmGrantPanel" hidden={!opened}>
      <GrantPanelMount opened={opened} project={project} task={task}/>
    </div>
  </section>;
}

function GrantPanelMount({opened, project, task}: {opened: boolean; project: string; task: FieldTaskDetail}) {
  const [hasOpened, setHasOpened] = useState(opened);
  if (opened && !hasOpened) setHasOpened(true);
  return hasOpened ? <GrantPanel project={project} task={task}/> : null;
}
