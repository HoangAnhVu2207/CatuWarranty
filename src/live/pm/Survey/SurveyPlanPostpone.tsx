import {useRef, useState, type FormEvent} from 'react';
import {usePreviewConfig} from '../../core/preview';
import {errorText} from '../../core/http';
import {isPmRowVersion, usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {readSurveyPlan} from './Survey.api';
import type {SurveyPlanDetail, SurveyPlanOccurrence} from './Survey.types';
import './SurveyPlanCreate.scss';

export function SurveyPlanPostpone({plan, occurrence, onUpdated}: {
  plan: SurveyPlanDetail; occurrence?: SurveyPlanOccurrence; onUpdated: (value: SurveyPlanDetail) => void;
}) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const [newDate, setNewDate] = useState(true);
  const [refreshKind, setRefreshKind] = useState<'conflict' | 'saved'>();
  const [checking, setChecking] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [saved, setSaved] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const title = occurrence ? 'Dời lịch lượt khảo sát' : 'Dời lịch kế hoạch';
  const enabled = occurrence ? capabilities.postponeSurveyOccurrence : capabilities.postponeSurveyPlan;
  const canMoveSlot = occurrence || (plan.occurrenceCount ?? plan.occurrences?.length ?? 0) <= 1;
  const needsDate = occurrence || (canMoveSlot && newDate);
  const version = occurrence ? occurrence.version : plan.version;
  const planStatus = plan.status.toUpperCase();
  const editable = isPmRowVersion(version ?? '') && (occurrence
    ? planStatus === 'PLANNED' && !occurrence.surveyPlanId && occurrence.status.toUpperCase() === 'SCHEDULED'
    : ['PLANNED', 'POSTPONED'].includes(planStatus));
  const command = usePmCommand<SurveyPlanDetail | SurveyPlanOccurrence>(result => {
    if (result.id !== (occurrence?.id ?? plan.id) || ('projectId' in result && result.projectId !== plan.projectId)) {
      throw Error('Hồ sơ trả về không khớp.');
    }
    void refresh('saved');
  }, () => {void refresh('conflict');}, error => error.status === 409 && error.code === 'concurrency_conflict');
  const blocked = checking || Boolean(refreshError || saved) || command.busy || command.canReplay || command.denied || !editable;

  async function refresh(kind: 'conflict' | 'saved') {
    setRefreshKind(kind);
    setChecking(true);
    setRefreshError('');
    try {
      const current = await readSurveyPlan(plan.projectId, plan.id);
      onUpdated(current);
      if (kind === 'saved') {
        if (occurrence && !current.occurrences?.some(item => item.id === occurrence.id)) {
          throw Error('Chưa tìm thấy lượt khảo sát sau khi đọc lại kế hoạch.');
        }
        setSaved(occurrence ? 'Đã dời lịch lượt khảo sát.'
          : current.status.toUpperCase() === 'POSTPONED' ? 'Đã hoãn kế hoạch.' : 'Đã dời lịch kế hoạch.');
        requestAnimationFrame(() => notice.current?.focus({preventScroll: true}));
      }
    } catch (error) {
      setRefreshError(errorText(error));
    } finally {
      setChecking(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked || !version) return;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get('reason') ?? '').trim();
    if (!reason) return;
    const plannedAt = needsDate ? Date.parse(String(fields.get('plannedAt')) + ':00+07:00') : undefined;
    if (plannedAt !== undefined && !Number.isFinite(plannedAt)) return;
    const body = JSON.stringify({reason, ...(plannedAt === undefined ? {} : {plannedAt: new Date(plannedAt).toISOString()})});
    const resource = '/survey-plans/' + plan.id + (occurrence ? '/occurrences/' + occurrence.id : '');
    void command.send({path: resource + '/postpone', body, version});
  }

  function close() {
    setOpen(false);
    setNewDate(true);
    setRefreshError('');
    setSaved('');
    command.reset();
    requestAnimationFrame(() => trigger.current?.focus({preventScroll: true}));
  }

  if (!enabled || (!open && (!editable || command.denied))) return null;
  return <div className="pmSurveyPlanActions">
    <button ref={trigger} type="button" className="secondary" aria-expanded={open} disabled={open}
      onClick={() => setOpen(true)}>{title}</button>
    {open && <form className="pmSurveyCreateForm pmSurveyPostpone" aria-label={title} onSubmit={submit}>
      <h3>{title}</h3>
      {canMoveSlot ? <div className="pmSurveyCreateFields">
        {!occurrence && <label>Xử lý lịch
          <select disabled={blocked} value={newDate ? 'date' : 'later'} onChange={e => setNewDate(e.target.value === 'date')}>
            <option value="date">Chọn giờ mới</option>
            <option value="later">Hoãn, chưa chọn lịch</option>
          </select>
        </label>}
        {needsDate && <label>Giờ bắt đầu mới (Việt Nam)<input type="datetime-local" name="plannedAt" required disabled={blocked}/></label>}
      </div> : <p>Kế hoạch có nhiều lượt. Để đổi giờ, mở lượt cần dời trong danh sách bên dưới.</p>}
      <label>Lý do<textarea name="reason" rows={3} required maxLength={2000} disabled={blocked}/></label>
      {checking && <p role="status">Đang đọc lại kế hoạch…</p>}
      {saved && <p role="status" ref={notice} tabIndex={-1}>{saved}</p>}
      {!saved && (refreshError || command.error) && <p role="alert">{refreshError || command.error}</p>}
      <div className="pmSurveyCreateActions">
        <button type="button" className="secondary" disabled={command.busy || command.canReplay || checking}
          onClick={close}>{saved ? 'Đóng' : 'Hủy'}</button>
        {refreshError && refreshKind && <button type="button" className="secondary"
          onClick={() => void refresh(refreshKind)}>Thử tải lại kế hoạch</button>}
        {command.canReplay && <button type="button" className="primary"
          onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
        {!saved && !command.canReplay && <button type="submit" className="primary" disabled={blocked}>
          {needsDate ? 'Xác nhận dời lịch' : 'Xác nhận hoãn kế hoạch'}
        </button>}
      </div>
    </form>}
  </div>;
}
