import {useEffect, useRef, useState} from 'react';
import {ArrowLeft} from 'lucide-react';
import {formatDateTime, reasonLabel} from '../../../core/labels';
import {usePreviewConfig} from '../../../core/preview';
import {useResource} from '../../../core/resource';
import {DataTable} from '../../../shared/DataTable/DataTable';
import {PageHeader} from '../../../shared/PageHeader/PageHeader';
import {ReadOnlyBanner, ShortId, StatusPill} from '../../../shared/RecordMeta/RecordMeta';
import {RecordPreview} from '../../../shared/RecordPreview/RecordPreview';
import {ResourceState} from '../../../shared/ResourceState/ResourceState';
import {isPmRowVersion, usePmCommand} from '../shared/usePmCommand';
import {pmRepairItemPath, lateClaimPath, lateClaimRoot, readLateClaim, readLateClaims, type LateClaim, type LateClaimEntry, type RepairTaskScope} from './lateClaims.api';
import '../shared/PmReview.scss';

const states: Record<string, string> = {
  DRAFT: 'Bản nháp',
  PENDING_PM: 'Chờ PM xem xét',
  SUPPLEMENT_REQUIRED: 'Chờ bổ sung',
  REJECTED: 'Đã từ chối',
  ACCEPTED_RESULT_ONLY: 'Đã ghi nhận kết quả ngoại lệ',
};
const decisions = {
  REQUEST_SUPPLEMENT: 'Yêu cầu bổ sung',
  REJECT: 'Từ chối',
  ACCEPT_RESULT: 'Ghi nhận kết quả ngoại lệ',
} as const;
type Decision = keyof typeof decisions;

const acknowledgements = {
  evidenceReviewed: 'Tôi đã kiểm tra giải trình và bằng chứng.',
  originalTimeUnverifiedAcknowledged: 'Tôi xác nhận thời điểm thi công ban đầu chưa được xác minh.',
  noRetroactiveAuthorityAcknowledged: 'Tôi hiểu quyết định này không cấp quyền thi công hồi tố.',
} as const;
type Acknowledgement = keyof typeof acknowledgements;
const emptyChecks = {evidenceReviewed: false, originalTimeUnverifiedAcknowledged: false, noRetroactiveAuthorityAcknowledged: false};

function ClaimStatus({state}: {state: string}) {
  return <StatusPill tone={state === 'ACCEPTED_RESULT_ONLY' ? 'ok' : state === 'REJECTED' ? 'issue'
    : state === 'PENDING_PM' || state === 'SUPPLEMENT_REQUIRED' ? 'wait' : 'neutral'}>{states[state] ?? 'Chưa xác định'}</StatusPill>;
}

export function PmLateClaimList({scope, afterId, updateCursor, detailHref}: {
  scope: RepairTaskScope; afterId: string; updateCursor: (cursor: string) => void; detailHref: (id: string) => string;
}) {
  const list = useResource(lateClaimRoot(scope) + '/' + afterId, signal => readLateClaims(scope, afterId, signal));
  return <section className="card pmReviewCard" aria-label="Hồ sơ khai báo muộn">
    <ResourceState state={list} loading="Đang tải hồ sơ khai báo muộn…" messages={{
      404: {title: 'Chưa tải được hồ sơ khai báo muộn', description: 'Máy chủ chưa trả danh sách hồ sơ cho nhiệm vụ này.'},
    }}/>
    {list.data && <DataTable rows={list.data.items} rowKey={x => x.id} ariaLabel="Danh sách hồ sơ khai báo muộn"
      emptyTitle="Nhiệm vụ chưa có hồ sơ khai báo muộn."
      columns={[
        {key: 'id', header: 'Hồ sơ', mobilePrimary: true, render: x => <ShortId value={x.id} disambiguate/>},
        {key: 'state', header: 'Trạng thái', render: x => <ClaimStatus state={x.state}/>},
        {key: 'time', header: 'Tiếp nhận hồ sơ', render: x => <span className="pmReviewNumber">{formatDateTime(x.createdAt)}</span>},
        {key: 'actions', header: 'Thao tác', render: x => <a className="secondary" href={detailHref(x.id)}>Mở hồ sơ</a>},
      ]}/>}
    {(afterId || list.data?.nextAfterId) && <div className="pmReviewControls">
      {afterId && <button className="secondary" type="button" onClick={() => updateCursor('')}>Về trang đầu</button>}
      {list.data?.nextAfterId && <button className="secondary" type="button" onClick={() => updateCursor(list.data?.nextAfterId ?? '')}>Trang sau</button>}
    </div>}
  </section>;
}

function LateClaimPhoto({url, number, capturedAt}: {url: string; number: number; capturedAt: string}) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  return <div className="pmLateClaimPhoto" ref={card} tabIndex={-1} role="group" aria-label={'Ảnh sau sửa ' + number}>
    <div aria-live="polite">
      <RecordPreview key={attempt} kind="repair" compact src={url} alt={'Ảnh sau sửa ' + number}
        onImageError={() => setFailed(true)}/>
    </div>
    {failed ? <button className="secondary" type="button" onClick={() => {
      card.current?.focus({preventScroll: true});
      setFailed(false);
      setAttempt(value => value + 1);
    }}>Tải lại ảnh {number}</button> :
      <a href={url} target="_blank" rel="noreferrer">Mở ảnh {number}</a>}
    <span className="pmReviewNumber">{formatDateTime(capturedAt)}</span>
  </div>;
}

function Submission({entry, scope}: {entry: LateClaimEntry; scope: RepairTaskScope}) {
  const {source} = entry;
  return <section className="card pmReviewCard">
    <h2>Lần nộp đang xét</h2>
    <p>{entry.reason || 'Chưa có giải trình.'}</p>
    <dl className="pmReviewFacts">
      <div><dt>Giờ đội hiện trường khai báo</dt><dd>
        <span className="pmReviewNumber">Bắt đầu {formatDateTime(source.claimedStartAt)}</span><br/>
        <span className="pmReviewNumber">Kết thúc {formatDateTime(source.claimedFinishAt)}</span>
      </dd></div>
      <div><dt>Giờ máy chủ nhận</dt><dd className="pmReviewNumber">{formatDateTime(source.startReceivedAt)}</dd></div>
      <div><dt>Cửa sổ quyền gốc</dt><dd>
        <span className="pmReviewNumber">Từ {formatDateTime(source.originalWindowStart)}</span><br/>
        <span className="pmReviewNumber">Đến {formatDateTime(source.originalWindowEnd)}</span>
      </dd></div>
    </dl>
    <div>
      <strong>Ảnh sau sửa</strong>
      {!entry.evidence.length && <p>Hồ sơ chưa có ảnh sau sửa.</p>}
      <div className="pmReviewPhotos">{entry.evidence.map((photo, index) => {
        const url = '/api/v1' + pmRepairItemPath(scope.projectId, scope.packageId, scope.itemId) +
          '/source-tasks/' + encodeURIComponent(scope.taskId) + '/evidence/' + encodeURIComponent(photo.fileId) + '/content';
        return <LateClaimPhoto key={entry.id + '/' + photo.fileId} url={url} number={index + 1}
          capturedAt={photo.claimedCapturedAt}/>;
      })}</div>
    </div>
    {entry.missingReasons.length > 0 && <div><strong>Bằng chứng còn thiếu</strong>
      <ul>{[...new Set(entry.missingReasons.map(reasonLabel))].map(label => <li key={label}>{label}</li>)}</ul>
    </div>}
  </section>;
}

export function PmLateClaimDetail({scope, id, backHref, onChange}: {
  scope: RepairTaskScope; id: string; backHref: string; onChange: () => void;
}) {
  const {capabilities} = usePreviewConfig();
  const resource = useResource(lateClaimPath(scope, id), signal => readLateClaim(scope, id, signal));
  const [result, setResult] = useState<LateClaim>();
  const outcome = useRef<HTMLParagraphElement>(null);
  const [retained, setRetained] = useState<LateClaim>();
  if (resource.data && retained !== resource.data) setRetained(resource.data);
  useEffect(() => { if (result) outcome.current?.focus({preventScroll: true}); }, [result]);
  const [choice, setChoice] = useState<Decision | ''>('');
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(emptyChecks);
  const command = usePmCommand<LateClaim>(data => {
    setResult(data);
    resource.retry();
    onChange();
  }, () => {
    setResult(undefined);
    setChecked(emptyChecks);
    resource.retry();
    onChange();
  });
  const row = resource.data ?? (!resource.error ? result ?? retained : undefined);
  const canReview = capabilities.reviewLateClaims && !command.denied && row?.state === 'PENDING_PM';
  const locked = command.busy || command.canReplay || Boolean(result);
  const ready = Boolean(resource.data && isPmRowVersion(resource.data.version) && choice && reason.trim() &&
    (choice !== 'ACCEPT_RESULT' || Object.values(checked).every(Boolean)));
  const submission = row?.history.find(entry => entry.id === row.latestSubmissionId);
  return <div className="stack pmReview">
    <a className="supBack" href={backHref}><ArrowLeft size={16} aria-hidden="true"/> Danh sách hồ sơ khai báo muộn</a>
    <PageHeader title="Hồ sơ khai báo muộn" actions={row && <ClaimStatus state={row.state}/>}/>
    {!row && <ResourceState state={resource} loading="Đang tải hồ sơ khai báo muộn…"/>}
    {row && <>
      {submission && <Submission entry={submission} scope={scope}/>}
      {(canReview || result) && <form className="card pmReviewCard pmReviewForm" onSubmit={event => {
        event.preventDefault();
        if (!ready || !resource.data) return;
        const confirmations = choice === 'ACCEPT_RESULT' ? checked : {};
        void command.send({path: lateClaimPath(scope, id) + '/decisions', version: resource.data.version,
          body: JSON.stringify({decision: choice, reason: reason.trim(), ...confirmations})});
      }}>
        <h2>Quyết định hồ sơ ngoại lệ</h2>
        <label>Quyết định của PM
          <select value={choice} required disabled={locked} onChange={event => {
            setChoice(event.target.value as Decision | '');
            setChecked(emptyChecks);
          }}>
            <option value="">Chọn quyết định</option>
            {Object.entries(decisions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Lý do quyết định<textarea value={reason} required disabled={locked} maxLength={2000}
          onChange={event => setReason(event.target.value)}/></label>
        {choice === 'ACCEPT_RESULT' && <fieldset disabled={locked}>
          <legend>Xác nhận trước khi ghi nhận kết quả</legend>
          {(Object.keys(acknowledgements) as Acknowledgement[]).map(key => <label key={key}>
            <input type="checkbox" checked={checked[key]} onChange={event => setChecked(prev => ({...prev, [key]: event.target.checked}))}/>
            {acknowledgements[key]}
          </label>)}
        </fieldset>}
        <div className="pmReviewControls pmReviewDecisionActions">
          {result ? <p ref={outcome} className="pmReviewFeedback" role="status" tabIndex={-1}>Đã lưu quyết định.</p>
            : <button className="primary" type="submit" disabled={!ready || locked}>{command.busy ? 'Đang xử lý…' : 'Xác nhận quyết định'}</button>}
          {command.canReplay && <button className="secondary" type="button" disabled={command.busy} onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
        </div>
      </form>}
      {command.error && <p className="card" role="alert">{command.error}</p>}
      {row.state === 'PENDING_PM' && (!capabilities.reviewLateClaims || command.denied) &&
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem hồ sơ khai báo muộn."/>}
      <section className="card pmReviewCard">
        <h2>Lịch sử</h2>
        <ol className="pmReviewHistory">{[...row.history].reverse().map(entry => <li key={entry.id}>
          <strong>{entry.kind === 'SUBMITTED' ? 'Đội gửi giải trình' : entry.kind === 'CREATED' ? 'Tạo hồ sơ'
            : decisions[entry.kind as Decision] ?? 'Cập nhật hồ sơ'}</strong>
          <p className="pmReviewNumber">{formatDateTime(entry.recordedAt)}</p>
          {entry.reason && <p>{entry.reason}</p>}
        </li>)}</ol>
      </section>
    </>}
  </div>;
}
