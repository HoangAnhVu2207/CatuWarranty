import {useRef, useState, type FormEvent} from 'react';
import {usePreviewConfig} from '../../core/preview';
import {readSurveyTask} from './Survey.api';
import {isPmRowVersion, usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import type {SurveyTaskDetail} from './Survey.types';

export function SurveyTaskComplete({task, datasetId, assessmentId, eligible, refreshAssessment, onCompleted}: {
  task: SurveyTaskDetail;
  datasetId: string;
  assessmentId: string;
  eligible: boolean;
  refreshAssessment: () => void;
  onCompleted: (task: SurveyTaskDetail) => void;
}) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const [verified, setVerified] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pendingRead, setPendingRead] = useState(false);
  const [reviewedVersion, setReviewedVersion] = useState('');
  const [reason, setReason] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const ready = eligible && task.status === 'SUBMITTED' && isPmRowVersion(task.version);

  async function readBack(received = false) {
    setRefreshing(true);
    try {
      const current = await readSurveyTask(task.projectId, task.id);
      onCompleted(current);
      if (received && (current.status === 'COMPLETED' || current.status === 'CLOSED')) {
        setVerified(true);
        setPendingRead(false);
        requestAnimationFrame(() => heading.current?.focus({preventScroll:true}));
      }
    } finally {
      setRefreshing(false);
    }
  }

  const command = usePmCommand<SurveyTaskDetail>(saved => {
    if (saved.id !== task.id || saved.projectId !== task.projectId ||
      (saved.status !== 'COMPLETED' && saved.status !== 'CLOSED')) {
      throw Error('Kết quả trả về không khớp với nhiệm vụ.');
    }
    setPendingRead(true);
    void readBack(true).catch(() => {});
  }, () => {
    setReviewedVersion('');
    refreshAssessment();
    void readBack().catch(() => {});
  }, error => error.status === 409 && error.code !== 'duplicate_request' || error.status === 422);

  if (!capabilities.completeSurveyTask) return null;
  if (!open && task.status !== 'SUBMITTED') return null;
  const validConfirmation = reviewedVersion === task.version + '/' + assessmentId;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || !validConfirmation || !reason.trim() || command.denied || command.canReplay || refreshing || pendingRead) return;
    void command.send({
      path: `/survey-tasks/${task.id}/complete`, version: task.version,
      body: JSON.stringify({datasetId, assessmentId, reason: reason.trim()}),
    });
  }

  return <section className="pmSurveyReviewComplete" aria-label="Hoàn tất nhiệm vụ">
    <h3 ref={heading} tabIndex={-1}>Hoàn tất nhiệm vụ</h3>
    {verified ? <p role="status">Đã hoàn tất nhiệm vụ khảo sát.</p> :
      pendingRead ? <div className="pmSurveyCreateActions">
        <p role="status">{refreshing ? 'Đang kiểm tra trạng thái nhiệm vụ…' : 'Đã gửi yêu cầu. Hãy tải lại để xác minh trạng thái.'}</p>
        {!refreshing && <button type="button" className="secondary" onClick={() => void readBack(true).catch(() => {})}>Kiểm tra lại</button>}
      </div> : <>
      {!eligible && <p>Mọi đoạn và dải được giao cần có đánh giá đạt về vị trí, chất lượng và độ phủ.</p>}
      {ready && !open && <button type="button" className="primary" ref={trigger} onClick={() => setOpen(true)}>
        Hoàn tất bằng lượt nộp này
      </button>}
      {open && <form aria-label="Xác nhận hoàn tất nhiệm vụ" className="pmSurveyCreateForm" onSubmit={submit}>
        <fieldset disabled={!ready || command.denied || command.busy || command.canReplay || refreshing}>
          <label>Lý do hoàn tất <textarea required maxLength={500} rows={2} value={reason}
            onChange={event => setReason(event.target.value)}/></label>
          <label className="pmSurveyCreateConsent">
            <input type="checkbox" checked={validConfirmation} onChange={event =>
              setReviewedVersion(event.target.checked ? task.version + '/' + assessmentId : '')}/>
            <span>Tôi đã đối chiếu đánh giá với phạm vi nhiệm vụ.</span>
          </label>
        </fieldset>
        {command.error && <p role="alert">{command.error}</p>}
        <div className="pmSurveyCreateActions">
          <button className="primary" type="submit"
            disabled={!ready || !validConfirmation || !reason.trim() || command.denied || command.busy || command.canReplay || refreshing}>
            {command.busy ? 'Đang xác nhận…' : 'Xác nhận hoàn tất'}
          </button>
          {command.canReplay && <button type="button" className="secondary" disabled={command.busy}
            onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
          <button type="button" className="secondary" disabled={command.busy || command.canReplay || refreshing}
            onClick={() => {
              setOpen(false);
              setReviewedVersion('');
              requestAnimationFrame(() => (trigger.current ?? heading.current)?.focus({preventScroll:true}));
            }}>Đóng</button>
        </div>
      </form>}
    </>}
  </section>;
}
