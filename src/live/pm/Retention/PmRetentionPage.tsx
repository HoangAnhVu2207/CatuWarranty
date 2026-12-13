import {useState, type FormEvent} from 'react';
import {Archive, FileSearch, Lock, RefreshCw, X} from 'lucide-react';
import {formatDateTime, reasonLabel, statusLabel} from '../../core/labels';
import {useResource} from '../../core/resource';
import {DataTable} from '../../shared/DataTable/DataTable';
import {KpiCard, KpiStrip} from '../../shared/KpiCard/KpiCard';
import {LockHint} from '../../shared/LockHint/LockHint';
import {PageHeader} from '../../shared/PageHeader/PageHeader';
import {ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {
  getRetentionEvaluation,
  getRetentionFile,
  getVisibleRetentionHold,
  listRetentionEvaluations,
  loadVerifiedFileSources,
} from './retention.api';
import {useProjectFiles} from '../shared/useProjectOptions';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ELIGIBILITY_LABELS: Record<string, {label: string; tone: 'ok' | 'wait' | 'issue' | 'neutral'}> = {
  BLOCKED_HOLD: {label: 'Đang bị phong tỏa pháp lý', tone: 'issue'},
  WAITING_RETENTION_BASIS: {label: 'Chờ xác nhận căn cứ lưu giữ', tone: 'wait'},
  RETAIN_UNTIL: {label: 'Còn trong thời hạn lưu giữ', tone: 'neutral'},
  ELIGIBLE_FOR_REVIEW: {label: 'Đủ điều kiện xem xét', tone: 'ok'},
};

const EVAL_STATUS_LABELS: Record<string, {label: string; tone: 'ok' | 'wait' | 'issue' | 'neutral'}> = {
  QUEUED: {label: 'Đang xếp hàng', tone: 'wait'},
  COMPLETE: {label: 'Đã đánh giá', tone: 'ok'},
  FAILED: {label: 'Đánh giá thất bại', tone: 'issue'},
};

function eligibilityBadge(code: string) {
  const mapped = ELIGIBILITY_LABELS[code.toUpperCase()];
  if (mapped) return <StatusPill tone={mapped.tone}>{mapped.label}</StatusPill>;
  return <StatusPill>{statusLabel(code)}</StatusPill>;
}

function evalStatusBadge(code: string) {
  const mapped = EVAL_STATUS_LABELS[code.toUpperCase()];
  if (mapped) return <StatusPill tone={mapped.tone}>{mapped.label}</StatusPill>;
  return <StatusPill>{statusLabel(code)}</StatusPill>;
}

export function PmRetentionPage({projectId}: {projectId: string}) {
  const [refresh, setRefresh] = useState(0);
  const [selectedEvalId, setSelectedEvalId] = useState<string | null>(null);

  const [fileInput, setFileInput] = useState('');
  const [activeFileId, setActiveFileId] = useState<string | null>(null);
  const [fileError, setFileError] = useState('');

  const [holdInput, setHoldInput] = useState('');
  const [activeHoldId, setActiveHoldId] = useState<string | null>(null);
  const [holdError, setHoldError] = useState('');

  const evalsState = useResource(
    `pm-retention-evals/${projectId}/${refresh}`,
    signal => listRetentionEvaluations(projectId, undefined, 20, signal),
  );
  const verifiedFilesState = useResource(
    `pm-retention-sources/${projectId}/${refresh}`,
    signal => loadVerifiedFileSources(projectId, signal),
  );
  const evalDetailState = useResource(
    selectedEvalId ? `pm-retention-eval/${projectId}/${selectedEvalId}/${refresh}` : '',
    signal => selectedEvalId
      ? getRetentionEvaluation(projectId, selectedEvalId, undefined, 20, signal)
      : Promise.resolve(null),
  );
  const fileState = useResource(
    activeFileId ? `pm-retention-file/${projectId}/${activeFileId}/${refresh}` : '',
    signal => activeFileId
      ? getRetentionFile(projectId, activeFileId, signal)
      : Promise.resolve(null),
  );
  const holdState = useResource(
    activeHoldId ? `pm-retention-hold/${projectId}/${activeHoldId}/${refresh}` : '',
    signal => activeHoldId
      ? getVisibleRetentionHold(projectId, activeHoldId, signal)
      : Promise.resolve(null),
  );

  const evaluations = evalsState.data?.items ?? [];
  const verifiedFiles = verifiedFilesState.data ?? [];
  const evalDetail = evalDetailState.data ?? null;
  const fileRecord = fileState.data ?? null;
  const holdRecord = holdState.data ?? null;

  function submitFileLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = fileInput.trim().toLowerCase();
    if (!UUID_RE.test(id)) {
      setFileError('Vui lòng nhập đúng định dạng mã tệp lưu giữ.');
      return;
    }
    setFileError('');
    setActiveFileId(id);
  }

  function submitHoldLookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = holdInput.trim().toLowerCase();
    if (!UUID_RE.test(id)) {
      setHoldError('Vui lòng nhập đúng định dạng mã lệnh phong tỏa.');
      return;
    }
    setHoldError('');
    setActiveHoldId(id);
  }

  const routeReady = Boolean(evalsState.data !== undefined || evalsState.error);

  const {options: projectFileOptions, loading: projectFilesLoading} = useProjectFiles(projectId);
  const allFileChoices = [
    ...verifiedFiles.map(src => ({id: src.fileId, label: src.label})),
    ...projectFileOptions.filter(f => !verifiedFiles.some(v => v.fileId === f.id)),
  ];

  return (
    <section className="stack" aria-label="Lưu giữ hồ sơ dự án" data-route-ready={String(routeReady)}>
      <PageHeader
        title="Lưu giữ hồ sơ & Phong tỏa pháp lý"
        subtitle="Tra cứu lượt đánh giá lưu giữ, tình trạng lưu giữ tệp đã xác minh và lệnh phong tỏa pháp lý trong phạm vi dự án."
        actions={
          <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
            <RefreshCw size={15} aria-hidden="true"/> Làm mới
          </button>
        }
      />

      <LockHint
        title="Thay đổi chính sách lưu giữ và tạo hoặc gỡ lệnh phong tỏa thuộc thẩm quyền Giám sát viên"
        reason="Quản lý dự án chỉ có quyền tra cứu lượt đánh giá, tình trạng lưu giữ tệp và lệnh phong tỏa liên quan trong dự án."
        solution="Liên hệ Giám sát viên khi cần xác nhận căn cứ lưu giữ, khởi chạy lượt đánh giá mới hoặc thiết lập và gỡ bỏ lệnh phong tỏa pháp lý."
      />

      <KpiStrip>
        <KpiCard
          label="Lượt đánh giá lưu giữ"
          value={evalsState.data ? evaluations.length.toLocaleString('vi-VN') : '—'}
          hint="Đã ghi nhận trong dự án"
          icon={<Archive size={18}/>}
        />
        <KpiCard
          label="Tệp nguồn đã xác minh"
          value={verifiedFilesState.data ? verifiedFiles.length.toLocaleString('vi-VN') : '—'}
          hint="Hồ sơ bảo hành và tệp đã xuất"
          icon={<FileSearch size={18}/>}
        />
      </KpiStrip>

      <section className="panel stack" aria-label="Danh sách lượt đánh giá lưu giữ">
        <h2>Lượt đánh giá lưu giữ</h2>
        <ResourceState state={evalsState} loading="Đang tải danh sách lượt đánh giá lưu giữ…"/>
        {evalsState.data && (
          <DataTable
            rows={evaluations}
            rowKey={row => row.id}
            ariaLabel="Danh sách lượt đánh giá lưu giữ"
            emptyTitle="Dự án chưa có lượt đánh giá lưu giữ nào."
            columns={[
              {
                key: 'id',
                header: 'Mã lượt đánh giá',
                mobilePrimary: true,
                render: row => <ShortId value={row.id} label="mã lượt đánh giá" disambiguate/>,
              },
              {
                key: 'status',
                header: 'Trạng thái',
                render: row => evalStatusBadge(row.status),
              },
              {
                key: 'created',
                header: 'Khởi tạo lúc',
                render: row => formatDateTime(row.createdAt),
              },
              {
                key: 'evaluated',
                header: 'Hoàn tất lúc',
                render: row => formatDateTime(row.evaluatedAt),
              },
              {
                key: 'actions',
                header: 'Thao tác',
                render: row => (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setSelectedEvalId(row.id)}
                  >
                    Xem chi tiết
                  </button>
                ),
              },
            ]}
          />
        )}
      </section>

      {selectedEvalId && (
        <section className="panel stack" aria-label="Chi tiết lượt đánh giá lưu giữ">
          <div className="recordActions" style={{justifyContent: 'space-between'}}>
            <div>
              <h3>Chi tiết lượt đánh giá</h3>
              <ShortId value={selectedEvalId} label="mã lượt đánh giá" disambiguate/>
            </div>
            <button type="button" className="secondary" onClick={() => setSelectedEvalId(null)}>
              <X size={15} aria-hidden="true"/> Đóng chi tiết
            </button>
          </div>
          <ResourceState state={evalDetailState} loading="Đang tải chi tiết lượt đánh giá…"/>
          {evalDetail && (
            evalDetail.items.length === 0 ? (
              <EmptyState title="Lượt đánh giá này chưa có tệp nào trong phạm vi."/>
            ) : (
              <DataTable
                rows={evalDetail.items}
                rowKey={row => row.fileId}
                ariaLabel="Danh sách tệp trong lượt đánh giá"
                columns={[
                  {
                    key: 'file',
                    header: 'Mã tệp',
                    mobilePrimary: true,
                    render: row => <ShortId value={row.fileId} label="mã tệp lưu giữ" disambiguate/>,
                  },
                  {
                    key: 'eligibility',
                    header: 'Tình trạng lưu giữ',
                    render: row => eligibilityBadge(row.eligibility),
                  },
                  {
                    key: 'after',
                    header: 'Xem xét sau',
                    render: row => formatDateTime(row.eligibleAfter, 'Chưa xác định'),
                  },
                  {
                    key: 'reasons',
                    header: 'Căn cứ / Ghi chú',
                    render: row => row.reasonCodes.length > 0
                      ? [...new Set(row.reasonCodes.map(reasonLabel))].join(' · ')
                      : 'Đầy đủ căn cứ',
                  },
                  {
                    key: 'actions',
                    header: 'Thao tác',
                    render: row => (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setFileInput(row.fileId);
                          setActiveFileId(row.fileId);
                          setFileError('');
                        }}
                      >
                        Tra cứu tệp
                      </button>
                    ),
                  },
                ]}
              />
            )
          )}
        </section>
      )}

      <section className="panel stack" aria-label="Tra cứu tình trạng lưu giữ tệp">
        <h2><FileSearch size={17} aria-hidden="true"/> Tra cứu tình trạng lưu giữ tệp</h2>
        <form className="recordActions" onSubmit={submitFileLookup} noValidate>
          <label style={{display: 'grid', gap: 4, flex: '1 1 320px', minWidth: 0}}>
            <span>Chọn tệp trong dự án</span>
            <select
              value={allFileChoices.some(f => f.id === fileInput) ? fileInput : ''}
              onChange={e => {
                const next = e.target.value;
                setFileInput(next);
                setFileError('');
                if (next) setActiveFileId(next);
              }}
              disabled={projectFilesLoading && allFileChoices.length === 0}
            >
              <option value="">
                {projectFilesLoading && allFileChoices.length === 0
                  ? 'Đang tải danh sách tệp…'
                  : allFileChoices.length > 0
                    ? `— Chọn từ ${allFileChoices.length} tệp trong dự án —`
                    : '— Chưa có tệp bàn giao / xuất nào trong dự án —'}
              </option>
              {allFileChoices.map(src => (
                <option key={src.id} value={src.id}>{src.label}</option>
              ))}
            </select>
          </label>
        </form>
        {fileError && <p role="alert">{fileError}</p>}

        {activeFileId && (
          <>
            <ResourceState state={fileState} loading="Đang đối chiếu tình trạng lưu giữ tệp…"/>
            {fileRecord && (
              <div className="stack">
                <div className="recordFacts">
                  <ShortId value={fileRecord.fileId} label="mã tệp lưu giữ" disambiguate/>
                  {eligibilityBadge(fileRecord.evaluation.eligibility)}
                  <StatusPill tone={fileRecord.inventoryComplete ? 'ok' : 'wait'}>
                    {fileRecord.inventoryComplete ? 'Đã đối chiếu nguồn' : 'Chưa đủ nguồn đối chiếu'}
                  </StatusPill>
                  <span>{fileRecord.activeHoldCount.toLocaleString('vi-VN')} lệnh phong tỏa đang áp dụng</span>
                </div>
                {fileRecord.applicableObligations.length > 0 && (
                  <p className="recordFacts">
                    Áp dụng {fileRecord.applicableObligations.length.toLocaleString('vi-VN')} nghĩa vụ bảo hành.
                  </p>
                )}
                {fileRecord.evaluation.reasonCodes.length > 0 && (
                  <p className="recordFacts">
                    {[...new Set(fileRecord.evaluation.reasonCodes.map(reasonLabel))].join(' · ')}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </section>

      <section className="panel stack" aria-label="Tra cứu lệnh phong tỏa pháp lý">
        <h2><Lock size={17} aria-hidden="true"/> Tra cứu lệnh phong tỏa pháp lý</h2>
        <form className="recordActions" onSubmit={submitHoldLookup} noValidate>
          <label style={{display: 'grid', gap: 4, flex: '1 1 260px', minWidth: 0}}>
            <span>Mã lệnh phong tỏa</span>
            <input
              value={holdInput}
              onChange={e => {
                setHoldInput(e.target.value);
                if (holdError) setHoldError('');
              }}
              placeholder="Nhập mã lệnh phong tỏa trong phạm vi dự án…"
              autoComplete="off"
            />
          </label>
          <button type="submit" className="primary">Tra cứu lệnh phong tỏa</button>
        </form>
        {holdError && <p role="alert">{holdError}</p>}

        {activeHoldId && (
          <>
            <ResourceState state={holdState} loading="Đang tải thông tin lệnh phong tỏa…"/>
            {holdRecord && (
              <div className="stack">
                <div className="recordFacts">
                  <ShortId value={holdRecord.id} label="mã lệnh phong tỏa" disambiguate/>
                  <StatusPill tone={holdRecord.state === 'ACTIVE' ? 'issue' : 'ok'}>
                    {holdRecord.state === 'ACTIVE' ? 'Đang phong tỏa' : 'Đã gỡ phong tỏa'}
                  </StatusPill>
                  <span>Phạm vi: {holdRecord.scopeType === 'FILE' ? 'Tệp cụ thể' : 'Toàn dự án'}</span>
                  <span>Lập lúc: {formatDateTime(holdRecord.createdAt)}</span>
                  {holdRecord.releasedAt && <span>Gỡ lúc: {formatDateTime(holdRecord.releasedAt)}</span>}
                </div>
                <p>{holdRecord.reason}</p>
              </div>
            )}
          </>
        )}
      </section>
    </section>
  );
}

export default PmRetentionPage;
