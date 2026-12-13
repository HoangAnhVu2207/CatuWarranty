import {useEffect, useRef, useState} from 'react';
import {ArrowLeft} from 'lucide-react';
import {defectName, formatDateTime, formatDistance, reasonLabel} from '../../../core/labels';
import {usePreviewConfig} from '../../../core/preview';
import {useResource} from '../../../core/resource';
import {DataTable} from '../../../shared/DataTable/DataTable';
import {PageHeader} from '../../../shared/PageHeader/PageHeader';
import {formatShortId, ReadOnlyBanner, ShortId, StatusPill} from '../../../shared/RecordMeta/RecordMeta';
import {RecordPreview} from '../../../shared/RecordPreview/RecordPreview';
import {ResourceState} from '../../../shared/ResourceState/ResourceState';
import {isPmRowVersion, usePmCommand} from '../shared/usePmCommand';

import {
  observationPath, observationStates, readDefectsPage, readObservation, readObservations, verifyDefectSource,
  type ObservationDetail,
} from './fieldObservations.api';
import '../shared/PmReview.scss';

const decisions = {
  REQUEST_SUPPLEMENT: 'Yêu cầu bổ sung',
  KEEP_NEW: 'Ghi nhận lỗi mới',
  LINK_EXISTING: 'Liên kết lỗi đã có',
  REJECT: 'Từ chối',
} as const;
type Decision = keyof typeof decisions;
const missingBeforePhoto = 'field_observation_before_photo_required';

export function observationQuery(query: string) {
  const params = new URLSearchParams(query);
  const selected = params.get('state');
  const state = selected === '' || (selected && Object.hasOwn(observationStates, selected)) ? selected : 'PENDING_PM';
  const afterId = params.get('observationAfterId') ?? '';
  return {state, afterId};
}

function ObservationStatus({state}: {state: string}) {
  return <StatusPill tone={state === 'PENDING_PM' || state === 'SUPPLEMENT_REQUIRED' ? 'wait'
    : state === 'REJECT' ? 'issue' : Object.hasOwn(observationStates, state) ? 'ok' : 'neutral'}>
    {observationStates[state as keyof typeof observationStates] ?? 'Chưa xác định'}
  </StatusPill>;
}

export function FieldObservationList({project, query, onChange, detailHref}: {
  project: string; query: string; onChange: (query: string) => void; detailHref: (id: string) => string;
}) {
  const {state, afterId} = observationQuery(query);
  const list = useResource(['observations', project, state, afterId].join('/'),
    signal => readObservations(project, state, afterId, signal));

  function update(nextState: string, cursor = '') {
    const params = new URLSearchParams(query);
    params.set('tab', 'observations');
    params.set('state', nextState);
    params.delete('observationAfterId');
    if (cursor) params.set('observationAfterId', cursor);
    onChange(params.toString());
  }

  return <section className="stack pmReview" aria-label="Lỗi phát sinh">
    <PageHeader title="Lỗi phát sinh"/>
    <div className="card pmReviewCard">
      <div className="pmReviewControls">
        <label>Trạng thái
          <select value={state} aria-label="Lọc trạng thái lỗi phát sinh" onChange={event => update(event.target.value)}>
            <option value="">Tất cả</option>
            {Object.entries(observationStates).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
      </div>
      <ResourceState state={list} loading="Đang tải lỗi phát sinh…"
        messages={{404: {title: 'Chưa tải được lỗi phát sinh', description: 'Máy chủ chưa trả danh sách lỗi phát sinh cho dự án này.'}}}/>
      {list.data && <DataTable rows={list.data.items} rowKey={row => row.id} ariaLabel="Danh sách lỗi phát sinh"
        emptyTitle="Chưa có lỗi phát sinh ở trạng thái đã chọn."
        columns={[
          {key: 'record', header: 'Hồ sơ', mobilePrimary: true, render: row => <ShortId value={row.id} disambiguate/>},
          {key: 'state', header: 'Trạng thái', render: row => <ObservationStatus state={row.state}/>},
          {key: 'received', header: 'Giờ tiếp nhận', render: row => <span className="pmReviewNumber">{formatDateTime(row.createdAt)}</span>},
          {key: 'action', header: 'Thao tác', render: row => <a className="secondary" href={detailHref(row.id)}>Mở hồ sơ</a>},
        ]}/>}
      {(afterId || list.data?.nextAfterId) && <div className="pmReviewControls">
        {afterId && <button className="secondary" type="button" onClick={() => update(state)}>Về trang đầu</button>}
        {list.data?.nextAfterId && <button className="secondary" type="button" onClick={() => update(state, list.data?.nextAfterId)}>Trang sau</button>}
      </div>}
    </div>
  </section>;
}

function DefectPicker({project, value, onChange, disabled}: {
  project: string; value: string; onChange: (id: string) => void; disabled: boolean;
}) {
  const [cursors, setCursors] = useState(['']);
  const cursor = cursors.at(-1) ?? '';
  const defects = useResource('pm-link-defects/' + project + '/' + cursor, signal => readDefectsPage(project, cursor, signal));
  const options = defects.data?.items.filter(x => !['rejected', 'unknown'].includes(x.status.toLowerCase())) ?? [];
  return <div className="stack">
    <ResourceState state={defects} loading="Đang tải lỗi trong dự án…"/>
    <label>Lỗi trong dự án
      <select disabled={disabled || !defects.data} value={value} onChange={event => onChange(event.target.value)}>
        <option value="">Chọn lỗi cần liên kết</option>
        {value && !options.some(x => x.id === value) && <option value={value}>Hồ sơ #{formatShortId(value, true)} đã chọn</option>}
        {options.map(x => <option key={x.id} value={x.id}>{defectName(x.defectTypeCode)} · #{formatShortId(x.id, true)}</option>)}
      </select>
    </label>
    {defects.data && !options.length && <p>Trang này chưa có lỗi phù hợp để liên kết.</p>}
    <div className="pmReviewControls">
      {cursors.length > 1 && <button type="button" className="secondary" disabled={disabled} onClick={() => setCursors(prev => prev.slice(0, -1))}>Trang lỗi trước</button>}
      {defects.data?.nextCursor && !cursors.includes(defects.data.nextCursor) && <button type="button" className="secondary"
        disabled={disabled} onClick={() => setCursors(prev => [...prev, defects.data?.nextCursor ?? ''])}>Trang lỗi sau</button>}
    </div>
  </div>;
}

function LinkedSource({project, defect, observation}: {project: string; defect: string; observation: string}) {
  const state = useResource('pm-defect-source/' + defect + '/' + observation,
    signal => verifyDefectSource(project, defect, observation, signal));
  return <section className="card pmReviewCard">
    <h2>Lỗi đã liên kết</h2>
    <ShortId value={defect} label="mã lỗi" disambiguate/>
    <ResourceState state={state} loading="Đang đối chiếu nguồn hồ sơ…"/>
    {state.data !== undefined && <p>{state.data ? 'Hồ sơ xuất hiện trong danh sách nguồn của lỗi.'
      : 'Danh sách nguồn của lỗi chưa trả về hồ sơ này.'}</p>}
  </section>;
}

function observationLocation(payload: ObservationDetail['history'][number]['payload']) {
  const point = payload.locationProof;
  if (Number.isFinite(point?.observedChainageMeters)) return formatDistance(point?.observedChainageMeters);
  if (typeof point?.latitude === 'number' && typeof point.longitude === 'number') {
    return [point.latitude, point.longitude].map(value => value.toLocaleString('vi-VN', {maximumFractionDigits: 6})).join(' · ');
  }
  return 'Chưa có vị trí';
}

const severityNames: Record<string, string> = {
  '1': 'Nhẹ', '2': 'Trung bình', '3': 'Cao', '4': 'Nghiêm trọng',
  LOW: 'Nhẹ', MEDIUM: 'Trung bình', HIGH: 'Cao', CRITICAL: 'Nghiêm trọng',
  MINOR: 'Nhẹ', MODERATE: 'Trung bình', MAJOR: 'Cao',
};

const fieldReasonNames: Record<string, string> = {
  FIELD_CURRENT_AUTHORITY_REQUIRED: 'Chưa xác nhận quyền của đội tại thời điểm ghi nhận.',
  FIELD_COVERAGE_UNVERIFIED: 'Chưa xác minh phạm vi được phép xử lý.',
  FIELD_LOCATION_UNVERIFIED: 'Chưa xác minh vị trí lỗi.',
  FIELD_BEFORE_EVIDENCE_REQUIRED: 'Cần ảnh trước sửa đã được xác minh.',
  FIELD_SCOPE_CONFLICT: 'Phạm vi lỗi trùng với công việc đang xử lý.',
  FIELD_GRANT_REQUIRED: 'Chưa có quyền xử lý nhanh cho lỗi này.',
  FIELD_GRANT_NOT_ACTIVE: 'Quyền xử lý nhanh nằm ngoài thời hạn hiệu lực hoặc đã bị thu hồi.',
  FIELD_GRANT_SCOPE_MISMATCH: 'Hồ sơ nằm ngoài phạm vi quyền xử lý nhanh đã cấp.',
};

function ObservationPhoto({url, index}: {url: string; index: number}) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const card = useRef<HTMLDivElement>(null);
  return <div className="pmLateClaimPhoto" ref={card} tabIndex={-1} role="group" aria-label={`Ảnh hiện trường ${index + 1}`}>
    <RecordPreview key={attempt} kind="field" compact src={url} alt={`Ảnh hiện trường ${index + 1}`} onImageError={() => setFailed(true)}/>
    {failed ? <button className="secondary" type="button" onClick={() => {
      card.current?.focus({preventScroll: true});
      setFailed(false);
      setAttempt(v => v + 1);
    }}>Tải lại ảnh {index + 1}</button> : <a href={url} target="_blank" rel="noreferrer">Mở ảnh {index + 1}</a>}
  </div>;
}

export function FieldObservationDetail({project, id, backHref}: {project: string; id: string; backHref: string}) {
  const {capabilities} = usePreviewConfig();
  const resource = useResource('pm-observation/' + project + '/' + id, signal => readObservation(project, id, signal));
  const [decision, setDecision] = useState<Decision | ''>('');
  const [reason, setReason] = useState('');
  const [defect, setDefect] = useState('');
  const [result, setResult] = useState<ObservationDetail>();
  const outcome = useRef<HTMLParagraphElement>(null);
  const [retained, setRetained] = useState<ObservationDetail>();
  if (resource.data && retained !== resource.data) setRetained(resource.data);
  useEffect(() => { if (result) outcome.current?.focus({preventScroll: true}); }, [result]);
  const command = usePmCommand<ObservationDetail>(data => {
    setResult(data);
    resource.retry();
  }, () => {
    setResult(undefined);
    resource.retry();
  }, error => error.status === 409 && !(decision === 'KEEP_NEW' && error.code === missingBeforePhoto));
  const row = resource.data ?? (!resource.error ? result ?? retained : undefined);
  const canReview = capabilities.reviewFieldObservations && !command.denied && row?.state === 'PENDING_PM';
  const locked = command.busy || command.canReplay || Boolean(result);
  const needsBeforePhoto = decision === 'KEEP_NEW' && command.errorCode === missingBeforePhoto;
  const canSend = Boolean(resource.data && isPmRowVersion(resource.data.version) && decision && reason.trim() &&
    (decision !== 'LINK_EXISTING' || defect));
  const submitted = row?.history.filter(entry => entry.kind === 'SUBMISSION').at(-1)?.payload;
  return <div className="stack pmReview">
    <a className="supBack" href={backHref}><ArrowLeft size={16} aria-hidden="true"/> Lỗi phát sinh</a>
    <PageHeader title="Hồ sơ lỗi phát sinh" actions={row && <ObservationStatus key={row.state} state={row.state}/>}/>
    {!row && <ResourceState state={resource} loading="Đang tải hồ sơ lỗi phát sinh…"/>}
    {row && <>
      <section className="card pmReviewCard">
        <h2>Ghi nhận của đội hiện trường</h2>
        <p>{submitted?.description || 'Chưa có mô tả.'}</p>
        <dl className="pmReviewFacts">
          <div><dt>Loại lỗi</dt><dd>{defectName(submitted?.defectTypeCode)}</dd></div>
          <div><dt>Mức độ</dt><dd>{severityNames[String(submitted?.severity).toUpperCase()] ?? 'Chưa xác định'}</dd></div>
          <div><dt>Vị trí</dt><dd className="pmReviewNumber">{observationLocation(submitted ?? {})}</dd></div>
          <div><dt>Giờ ghi nhận</dt><dd className="pmReviewNumber">{formatDateTime(submitted?.observedAt)}</dd></div>
        </dl>
        {row.reasonCodes.length > 0 && <div><strong>Lý do chuyển PM xem xét</strong>
          <ul>{[...new Set(row.reasonCodes.map(code => fieldReasonNames[code] ?? reasonLabel(code)))].map(label => <li key={label}>{label}</li>)}</ul>
        </div>}
        <div className="pmReviewPhotos">{submitted?.evidence?.map((photo, index) => {
          const url = '/api/v1/files/' + encodeURIComponent(photo.fileId) + '/content';
          return <ObservationPhoto key={photo.fileId} url={url} index={index}/>;
        })}</div>
      </section>
      {(canReview || result) && <form className="card pmReviewCard pmReviewForm" onSubmit={event => {
        event.preventDefault();
        if (!canSend || !resource.data) return;
        void command.send({path: observationPath(project, id) + '/decisions', version: resource.data.version,
          body: JSON.stringify({originId: crypto.randomUUID(), decision, reason: reason.trim(), defectId: decision === 'LINK_EXISTING' ? defect : null})});
      }}>
        <h2>Xử lý hồ sơ</h2>
        <label>Quyết định của PM
          <select value={decision} disabled={locked} required onChange={event => {
            if (needsBeforePhoto) command.reset();
            setDecision(event.target.value as Decision | '');
          }}>
            <option value="">Chọn quyết định</option>
            {Object.entries(decisions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {decision === 'LINK_EXISTING' && <DefectPicker project={project} disabled={locked} value={defect} onChange={setDefect}/>}
        <label>Lý do quyết định<textarea value={reason} required disabled={locked} maxLength={1000}
          onChange={event => setReason(event.target.value)}/></label>
        {needsBeforePhoto && <p id="pm-observation-photo-error" role="alert">
          Chưa có ảnh trước sửa đã được xác minh. Chọn Yêu cầu bổ sung để đội hiện trường gửi ảnh.
        </p>}
        <div className="pmReviewControls pmReviewDecisionActions">
          {result ? <p ref={outcome} className="pmReviewFeedback" role="status" tabIndex={-1}>Đã lưu quyết định.</p>
            : <button className="primary" type="submit" disabled={!canSend || locked}
              aria-describedby={needsBeforePhoto ? 'pm-observation-photo-error' : undefined}>
              {command.busy ? 'Đang xử lý…' : 'Xác nhận quyết định'}</button>}
          {command.canReplay && <button className="secondary" type="button" disabled={command.busy} onClick={() => void command.send()}>Gửi lại cùng yêu cầu</button>}
        </div>
      </form>}
      {command.error && !needsBeforePhoto && <p className="card" role="alert">{command.error}</p>}
      {row.state === 'PENDING_PM' && (!capabilities.reviewFieldObservations || command.denied) &&
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem hồ sơ lỗi phát sinh."/>}
      {row.defectId && <LinkedSource project={project} defect={row.defectId} observation={id}/>}
      {row.history.length > 0 && <section className="card pmReviewCard">
        <h2>Lịch sử</h2>
        <ol className="pmReviewHistory">{[...row.history].reverse().map(entry => <li key={entry.id}>
          <strong>{entry.kind === 'SUBMISSION' ? 'Đội gửi hồ sơ' : decisions[entry.payload.decision as Decision] ?? 'Cập nhật hồ sơ'}</strong>
          <p className="pmReviewNumber">{formatDateTime(entry.recordedAt)}</p>
          {entry.payload.reason && <p>{entry.payload.reason}</p>}
        </li>)}</ol>
      </section>}
    </>}
  </div>;
}
