import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  FlaskConical,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Tag,
  Video,
  X,
} from 'lucide-react';
import {pmProjectDefectsHash} from '../pmNavigation';
import {defectName, formatDateTime, statusLabel} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {useCheckedCommand} from '../../core/useCheckedCommand';
import {DataTable} from '../../shared/DataTable/DataTable';
import {KpiCard, KpiStrip} from '../../shared/KpiCard/KpiCard';
import {LockHint} from '../../shared/LockHint/LockHint';
import {PageHeader} from '../../shared/PageHeader/PageHeader';
import {ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {TabBar, type TabItem} from '../../shared/TabBar/TabBar';
import {
  useProjectAiDetections,
  useProjectDatasets,
  useProjectRouteVersions,
  useProjectSegmentSets,
  useSegmentSetSegments,
} from '../shared/useProjectOptions';
import {
  appendAiTelemetryRevision,
  createAiMockRun,
  createBaselineSelection,
  createProcessingJob,
  createTrainingLabel,
  createValidationRun,
  discoverAiVideos,
  getAiVideoTelemetry,
  getProcessingJob,
  getTrainingLabel,
  listAiMockRuns,
  listBaselineSelections,
  listTrainingLabels,
  listValidationMetrics,
  reviewTrainingLabel,
  reviseTrainingLabel,
  retryProcessingJob,
  type AiMockRunSummaryDto,
  type AiVideoWorkSummaryDto,
  type BaselineSelectedItemDto,
} from './research.api';
import type {
  LabelSourceKind,
  TrainingLabelViewDto,
  ValidationMetricItemDto,
} from './research.types';
import './PmAiResearchPage.scss';

type ResearchTab = 'pipeline' | 'validation' | 'labels';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABS: TabItem<ResearchTab>[] = [
  {id: 'pipeline', label: 'Video AI & Xử lý', icon: <Video size={15} aria-hidden="true"/>},
  {id: 'validation', label: 'Kiểm định & Mô phỏng', icon: <FlaskConical size={15} aria-hidden="true"/>},
  {id: 'labels', label: 'Nhãn huấn luyện', icon: <Tag size={15} aria-hidden="true"/>},
];

const AI_STATE_LABELS: Record<string, string> = {
  PENDING: 'Đang chờ xử lý',
  QUEUED: 'Đang xếp hàng',
  RUNNING: 'Đang phân tích',
  SUCCEEDED: 'Hoàn tất phân tích',
  COMPLETED: 'Hoàn tất',
  RETRYABLEFAILED: 'Thất bại có thể thử lại',
  RETRYABLE_FAILED: 'Thất bại có thể thử lại',
  FAILED: 'Xử lý thất bại',
  CANCELLED: 'Đã hủy',
  APPROVED: 'Đã phê duyệt',
  REJECTED: 'Đã từ chối',
  PENDING_REVIEW: 'Chờ duyệt nhãn',
  DRAFT: 'Bản nháp',
  VIDEO_ANALYSIS: 'Phân tích video',
  DUPLICATE_MATCHING: 'Đối chiếu trùng lặp',
  MOCK: 'Mô phỏng',
  REAL: 'Chạy thực tế',
  REPORT: 'Phản ánh hiện trường',
  AI_DETECTION: 'Phát hiện lỗi AI',
  FULL: 'Toàn mặt đường',
  SURFACE: 'Mặt đường',
  LEFT_EDGE: 'Lề trái',
  RIGHT_EDGE: 'Lề phải',
};

function aiLabel(raw?: string | null): string {
  if (!raw) return 'Chưa xác định';
  const upper = raw.toUpperCase();
  return AI_STATE_LABELS[upper] ?? statusLabel(raw);
}

function parseUuidList(raw: string): {valid: string[]; invalid: string[]} {
  const parts = raw
    .split(/[\s,;]+/)
    .map(item => item.trim())
    .filter(Boolean);
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const part of parts) {
    if (UUID_RE.test(part)) valid.push(part.toLowerCase());
    else invalid.push(part);
  }
  return {valid: [...new Set(valid)], invalid};
}

function formatMetricNum(value?: number | null, unit?: string | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const formatted = value.toLocaleString('vi-VN', {maximumFractionDigits: 3});
  return unit ? `${formatted} ${unit}` : formatted;
}

/* ========================================================================== */
/* Tab 1: Video AI & Xử lý (AI Pipeline)                                      */
/* ========================================================================== */

function AiPipelineTab({projectId}: {projectId: string}) {
  const {capabilities} = usePreviewConfig();
  const canManage = capabilities.manageAiAndMembers === true;
  const canRetry = capabilities.retryAnalysis === true || canManage;

  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');

  // Video AI discovery by datasetId
  const [datasetInput, setDatasetInput] = useState('');
  const [activeDatasetId, setActiveDatasetId] = useState('');
  const [datasetError, setDatasetError] = useState('');

  // Baseline selection form
  const [bsRouteVersionId, setBsRouteVersionId] = useState('');
  const [bsSegmentSetId, setBsSegmentSetId] = useState('');
  const [bsSegmentId, setBsSegmentId] = useState('');
  const [bsTargetBand, setBsTargetBand] = useState('SURFACE');
  const [bsDatasetId, setBsDatasetId] = useState('');
  const [bsAssessmentId, setBsAssessmentId] = useState('');
  const [bsReason, setBsReason] = useState('');
  const [bsValidation, setBsValidation] = useState('');

  // Telemetry revision form
  const [telWorkId, setTelWorkId] = useState('');
  const [telKind, setTelKind] = useState('SRT_REPLACEMENT');
  const [telOffsetMs, setTelOffsetMs] = useState('0');
  const [telSrtText, setTelSrtText] = useState('');
  const [telReason, setTelReason] = useState('');
  const [telValidation, setTelValidation] = useState('');

  // Processing job create form
  const [jobDatasetId, setJobDatasetId] = useState('');
  const [jobRouteVersionId, setJobRouteVersionId] = useState('');
  const [jobSegmentSetId, setJobSegmentSetId] = useState('');
  const [jobSegmentIds, setJobSegmentIds] = useState('');
  const [jobTargetBand, setJobTargetBand] = useState('SURFACE');
  const [jobModelVersionId, setJobModelVersionId] = useState('');
  const [jobPreproc, setJobPreproc] = useState('v1');
  const [jobConfig, setJobConfig] = useState('v1');
  const [jobMode, setJobMode] = useState<'MOCK' | 'REAL'>('MOCK');
  const [jobValidation, setJobValidation] = useState('');

  // Processing job retry form
  const [retryJobId, setRetryJobId] = useState('');
  const [retryReason, setRetryReason] = useState('');
  const [retryValidation, setRetryValidation] = useState('');

  const baselineState = useResource(
    `pm-research-baselines/${projectId}/${refresh}`,
    async signal => {
      const outcome = await listBaselineSelections(projectId, {signal});
      if (outcome.kind !== 'ok') throw Error(outcome.message);
      return outcome.data.items;
    },
  );

  const videosState = useResource(
    activeDatasetId ? `pm-research-videos/${projectId}/${activeDatasetId}/${refresh}` : '',
    async signal => {
      if (!activeDatasetId) return [] as AiVideoWorkSummaryDto[];
      const outcome = await discoverAiVideos(projectId, activeDatasetId, {signal});
      if (outcome.kind !== 'ok') throw Error(outcome.message);
      return outcome.data.items;
    },
  );

  const baselines: BaselineSelectedItemDto[] = baselineState.data ?? [];
  const videos: AiVideoWorkSummaryDto[] = videosState.data ?? [];
  const {options: datasetOptions, loading: datasetsLoading} = useProjectDatasets(projectId);
  const {options: aiDetectionOptions, loading: aiDetectionsLoading} = useProjectAiDetections(projectId);
  const {options: routeOptions, loading: routesLoading} = useProjectRouteVersions(projectId);
  const {options: segmentSetOptions, loading: segSetsLoading} = useProjectSegmentSets(projectId);
  const {options: bsSegmentOptions, loading: bsSegmentsLoading} = useSegmentSetSegments(
    projectId,
    segmentSetOptions.find(s => s.id === bsSegmentSetId),
  );
  const {options: jobSegmentOptions, loading: jobSegmentsLoading} = useSegmentSetSegments(
    projectId,
    segmentSetOptions.find(s => s.id === jobSegmentSetId),
  );

  // Auto-select the first submitted dataset so AI videos load immediately without manual lookup.
  useEffect(() => {
    if (!activeDatasetId && datasetOptions.length > 0) {
      const firstId = datasetOptions[0].id;
      setDatasetInput(firstId);
      setActiveDatasetId(firstId);
    }
  }, [activeDatasetId, datasetOptions]);

  const [detTypeFilter, setDetTypeFilter] = useState('');
  const [detShowAll, setDetShowAll] = useState(false);
  const detTypeChoices = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of aiDetectionOptions) {
      const key = (d.typeCode ?? 'UNKNOWN').toUpperCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [aiDetectionOptions]);
  const filteredDetections = useMemo(
    () => detTypeFilter
      ? aiDetectionOptions.filter(d => (d.typeCode ?? 'UNKNOWN').toUpperCase() === detTypeFilter)
      : aiDetectionOptions,
    [aiDetectionOptions, detTypeFilter],
  );
  const visibleDetections = detShowAll ? filteredDetections : filteredDetections.slice(0, 12);

  const baselineCmd = useCheckedCommand(
    (input: {
      routeVersionId: string;
      segmentSetId: string;
      segmentId: string;
      targetBand: string;
      datasetId: string;
      assessmentId: string;
      reason: string;
    }, key) =>
      createBaselineSelection(
        projectId,
        {
          items: [{
            routeVersionId: input.routeVersionId,
            segmentSetId: input.segmentSetId,
            segmentId: input.segmentId,
            targetBand: input.targetBand,
            datasetId: input.datasetId,
            assessmentId: input.assessmentId,
            expectedBaselineSelectionId: null,
          }],
          reason: input.reason,
        },
        key,
      ),
    async receipt => {
      const outcome = await listBaselineSelections(projectId, {signal: AbortSignal.timeout(15_000)});
      if (outcome.kind !== 'ok') throw Error(outcome.message);
      return receipt;
    },
    () => {
      setBsReason('');
      setBsValidation('');
      setNotice('Đã lưu lựa chọn bộ dữ liệu cơ sở thành công.');
      setRefresh(v => v + 1);
    },
  );

  const telemetryCmd = useCheckedCommand(
    async (input: {workId: string; kind: string; offsetMs: number; srtText: string; reason: string}, key) => {
      const current = await getAiVideoTelemetry(projectId, input.workId, AbortSignal.timeout(15_000));
      return appendAiTelemetryRevision(
        projectId,
        input.workId,
        {
          kind: input.kind,
          offsetMs: input.offsetMs,
          ...(input.srtText ? {srtText: input.srtText} : {}),
          reason: input.reason,
          correctionReason: input.reason,
        },
        current.headRevisionId,
        key,
      );
    },
    async receipt => receipt,
    () => {
      setTelSrtText('');
      setTelReason('');
      setTelValidation('');
      setNotice('Đã bổ sung phiên bản định vị hành trình video AI thành công.');
      setRefresh(v => v + 1);
    },
  );

  const createJobCmd = useCheckedCommand(
    (input: {
      datasetId: string;
      routeVersionId: string;
      segmentSetId: string;
      segmentIds: string[];
      targetBand: string;
      modelVersionId: string;
      preprocessingVersion: string;
      configVersion: string;
      mode: 'MOCK' | 'REAL';
    }, key) =>
      createProcessingJob(
        {
          datasetId: input.datasetId,
          scope: {
            routeVersionId: input.routeVersionId,
            segmentSetId: input.segmentSetId,
            segmentIds: input.segmentIds,
            targetBand: input.targetBand,
          },
          modelVersionId: input.modelVersionId,
          preprocessingVersion: input.preprocessingVersion,
          configVersion: input.configVersion,
          mode: input.mode,
        },
        key,
      ),
    async receipt => receipt,
    receipt => {
      setJobValidation('');
      setNotice(`Đã khởi tạo tác vụ xử lý AI (trạng thái: ${aiLabel(receipt.status)}).`);
      setRefresh(v => v + 1);
    },
  );

  const retryJobCmd = useCheckedCommand(
    async (input: {jobId: string; reason: string}, key) => {
      const current = await getProcessingJob(input.jobId, AbortSignal.timeout(15_000));
      if (!current.version) throw Error('Không đọc được phiên bản hiện hành của tác vụ xử lý.');
      return retryProcessingJob(input.jobId, input.reason, current.version, key);
    },
    async receipt => receipt,
    receipt => {
      setRetryReason('');
      setRetryValidation('');
      setNotice(`Đã gửi yêu cầu thử lại tác vụ xử lý AI (lần thử ${receipt.attemptNumber}).`);
      setRefresh(v => v + 1);
    },
  );

  function submitVideoSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = datasetInput.trim().toLowerCase();
    if (!UUID_RE.test(id)) {
      setDatasetError('Vui lòng nhập đúng định dạng mã bộ dữ liệu khảo sát.');
      return;
    }
    setDatasetError('');
    setActiveDatasetId(id);
  }

  function submitBaseline(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    const ids = [
      [bsRouteVersionId, 'mã phiên bản tuyến'],
      [bsSegmentSetId, 'mã bộ đoạn'],
      [bsSegmentId, 'mã đoạn tuyến'],
      [bsDatasetId, 'mã bộ dữ liệu'],
      [bsAssessmentId, 'mã đánh giá'],
    ] as const;
    for (const [val, label] of ids) {
      if (!UUID_RE.test(val.trim())) {
        setBsValidation(`Vui lòng nhập đúng định dạng ${label}.`);
        return;
      }
    }
    if (!bsReason.trim()) {
      setBsValidation('Vui lòng nhập lý do chọn bộ dữ liệu cơ sở.');
      return;
    }
    setBsValidation('');
    setNotice('');
    void baselineCmd.execute({
      routeVersionId: bsRouteVersionId.trim().toLowerCase(),
      segmentSetId: bsSegmentSetId.trim().toLowerCase(),
      segmentId: bsSegmentId.trim().toLowerCase(),
      targetBand: bsTargetBand,
      datasetId: bsDatasetId.trim().toLowerCase(),
      assessmentId: bsAssessmentId.trim().toLowerCase(),
      reason: bsReason.trim(),
    });
  }

  function submitTelemetry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    if (!UUID_RE.test(telWorkId.trim())) {
      setTelValidation('Vui lòng nhập đúng định dạng mã công việc video AI.');
      return;
    }
    const offsetMs = Number(telOffsetMs);
    if (!Number.isFinite(offsetMs)) {
      setTelValidation('Độ lệch thời gian (ms) phải là số nguyên hợp lệ.');
      return;
    }
    if (!telReason.trim()) {
      setTelValidation('Vui lòng nhập lý do hiệu chỉnh định vị video.');
      return;
    }
    setTelValidation('');
    setNotice('');
    void telemetryCmd.execute({
      workId: telWorkId.trim().toLowerCase(),
      kind: telKind,
      offsetMs: Math.trunc(offsetMs),
      srtText: telSrtText.trim(),
      reason: telReason.trim(),
    });
  }

  function submitCreateJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    for (const [val, label] of [
      [jobDatasetId, 'mã bộ dữ liệu'],
      [jobRouteVersionId, 'mã phiên bản tuyến'],
      [jobSegmentSetId, 'mã bộ đoạn'],
      [jobModelVersionId, 'mã phiên bản mô hình AI'],
    ] as const) {
      if (!UUID_RE.test(val.trim())) {
        setJobValidation(`Vui lòng nhập đúng định dạng ${label}.`);
        return;
      }
    }
    const segs = parseUuidList(jobSegmentIds);
    if (segs.valid.length === 0 || segs.invalid.length > 0) {
      setJobValidation('Vui lòng nhập ít nhất một mã đoạn tuyến hợp lệ.');
      return;
    }
    if (!jobPreproc.trim() || !jobConfig.trim()) {
      setJobValidation('Vui lòng nhập phiên bản tiền xử lý và cấu hình.');
      return;
    }
    setJobValidation('');
    setNotice('');
    void createJobCmd.execute({
      datasetId: jobDatasetId.trim().toLowerCase(),
      routeVersionId: jobRouteVersionId.trim().toLowerCase(),
      segmentSetId: jobSegmentSetId.trim().toLowerCase(),
      segmentIds: segs.valid,
      targetBand: jobTargetBand,
      modelVersionId: jobModelVersionId.trim().toLowerCase(),
      preprocessingVersion: jobPreproc.trim(),
      configVersion: jobConfig.trim(),
      mode: jobMode,
    });
  }

  function submitRetryJob(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canRetry) return;
    if (!UUID_RE.test(retryJobId.trim())) {
      setRetryValidation('Vui lòng nhập đúng định dạng mã tác vụ xử lý AI.');
      return;
    }
    if (!retryReason.trim()) {
      setRetryValidation('Vui lòng nhập lý do thử lại tác vụ.');
      return;
    }
    setRetryValidation('');
    setNotice('');
    void retryJobCmd.execute({
      jobId: retryJobId.trim().toLowerCase(),
      reason: retryReason.trim(),
    });
  }

  return (
    <div className="stack">
      <KpiStrip>
        <KpiCard
          label="Phát hiện từ AI"
          value={aiDetectionsLoading ? '…' : aiDetectionOptions.length.toLocaleString('vi-VN')}
          hint={aiDetectionOptions.length > 0 ? 'Sẵn sàng rà soát & chuyển khiếm khuyết' : 'Chưa có phát hiện AI nào'}
          icon={<Sparkles size={18}/>}
          tone={aiDetectionOptions.length > 0 ? 'wait' : 'default'}
        />
        <KpiCard
          label="Video AI đã phân tích"
          value={activeDatasetId && videosState.data ? videos.length.toLocaleString('vi-VN') : (datasetsLoading ? '…' : '0')}
          hint={activeDatasetId ? 'Tự động tải theo bộ dữ liệu dự án' : 'Chưa có bộ dữ liệu khảo sát'}
          icon={<Video size={18}/>}
        />
        <KpiCard
          label="Bộ dữ liệu khảo sát"
          value={datasetsLoading ? '…' : datasetOptions.length.toLocaleString('vi-VN')}
          hint="Đã nộp từ nhiệm vụ bay drone"
          icon={<CheckCircle2 size={18}/>}
        />
        <KpiCard
          label="Dải cơ sở đã chọn"
          value={baselineState.data ? baselines.length.toLocaleString('vi-VN') : '—'}
          hint="Phạm vi chuẩn so sánh mặt đường"
          icon={<Cpu size={18}/>}
        />
      </KpiStrip>

      {notice && <p className="pmResearchNotice" role="status">{notice}</p>}

      <section className="pmResearchCard" aria-label="Hộp thư duyệt phát hiện AI">
        <header className="pmResearchHead">
          <h2><Sparkles size={17} aria-hidden="true"/>Hộp thư duyệt phát hiện AI ({filteredDetections.length.toLocaleString('vi-VN')})</h2>
          <div className="pmResearchActions">
            <select
              aria-label="Lọc theo loại phát hiện AI"
              value={detTypeFilter}
              onChange={e => {
                setDetTypeFilter(e.target.value);
                setDetShowAll(false);
              }}
            >
              <option value="">Tất cả loại lỗi ({aiDetectionOptions.length})</option>
              {detTypeChoices.map(([code, count]) => (
                <option key={code} value={code}>
                  {defectName(code)} ({count})
                </option>
              ))}
            </select>
            <a className="primary" href={pmProjectDefectsHash(projectId)}>
              Mở Duyệt ứng viên <ArrowUpRight size={14} aria-hidden="true"/>
            </a>
          </div>
        </header>

        {aiDetectionsLoading ? (
          <p className="pmResearchHint">Đang tự động quét các phát hiện AI từ video khảo sát trong dự án…</p>
        ) : (
          <>
            <DataTable
              rows={visibleDetections}
              rowKey={row => row.id}
              ariaLabel="Danh sách phát hiện lỗi từ AI"
              emptyTitle="Dự án chưa có phát hiện lỗi AI nào từ video drone."
              columns={[
                {
                  key: 'type',
                  header: 'Loại phát hiện',
                  mobilePrimary: true,
                  render: row => <strong>{row.typeCode ? defectName(row.typeCode) : 'Khiếm khuyết AI'}</strong>,
                },
                {
                  key: 'confidence',
                  header: 'Độ tin cậy',
                  render: row => {
                    const pct = typeof row.confidence === 'number'
                      ? Math.round(row.confidence <= 1 ? row.confidence * 100 : row.confidence)
                      : null;
                    return (
                      <StatusPill tone={pct !== null && pct >= 80 ? 'ok' : pct !== null && pct >= 60 ? 'wait' : 'neutral'}>
                        {pct !== null ? `${pct}%` : '—'}
                      </StatusPill>
                    );
                  },
                },
                {
                  key: 'job',
                  header: 'Tác vụ phân tích',
                  render: row => <ShortId value={row.jobId} label="mã tác vụ AI" compact/>,
                },
                {
                  key: 'id',
                  header: 'Mã phát hiện',
                  render: row => <ShortId value={row.id} label="mã phát hiện AI" compact/>,
                },
                {
                  key: 'action',
                  header: 'Xử lý',
                  render: () => (
                    <a className="secondary" href={pmProjectDefectsHash(projectId)}>
                      Duyệt &amp; tạo lỗi <ArrowUpRight size={13} aria-hidden="true"/>
                    </a>
                  ),
                },
              ]}
            />
            {filteredDetections.length > 12 && (
              <div className="pmResearchActions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setDetShowAll(v => !v)}
                >
                  {detShowAll
                    ? 'Thu gọn danh sách'
                    : `Xem toàn bộ ${filteredDetections.length.toLocaleString('vi-VN')} phát hiện AI`}
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <section className="pmResearchCard" aria-label="Tra cứu video AI theo bộ dữ liệu">
        <header className="pmResearchHead">
          <h2><Video size={17} aria-hidden="true"/>Video AI theo bộ dữ liệu khảo sát</h2>
          <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
            <RefreshCw size={15} aria-hidden="true"/> Làm mới
          </button>
        </header>

        <form className="pmResearchForm" onSubmit={submitVideoSearch} noValidate>
          <fieldset>
            <label>
              <span>Chọn bộ dữ liệu khảo sát trong dự án</span>
              <select
                value={datasetOptions.some(o => o.id === datasetInput.trim()) ? datasetInput.trim() : ''}
                onChange={e => {
                  const next = e.target.value;
                  setDatasetInput(next);
                  setDatasetError('');
                  if (next) setActiveDatasetId(next);
                }}
              >
                <option value="">
                  {datasetsLoading
                    ? 'Đang tải danh sách bộ dữ liệu…'
                    : datasetOptions.length > 0
                      ? `— Chọn từ ${datasetOptions.length} bộ dữ liệu đã nộp —`
                      : '— Dự án chưa có bộ dữ liệu khảo sát nào —'}
                </option>
                {datasetOptions.map(opt => (
                  <option key={opt.id} value={opt.id}>{opt.label}</option>
                ))}
              </select>
            </label>
          </fieldset>
          {datasetError && <p className="pmResearchError" role="alert">{datasetError}</p>}
        </form>

        {activeDatasetId && (
          <>
            <ResourceState state={videosState} loading="Đang tải danh sách video AI…"/>
            {videosState.data && (
              <DataTable
                rows={videos}
                rowKey={row => row.workId}
                ariaLabel="Danh sách video AI"
                emptyTitle="Bộ dữ liệu này chưa có video AI nào được lập hàng đợi."
                columns={[
                  {
                    key: 'work',
                    header: 'Mã công việc',
                    mobilePrimary: true,
                    render: row => <ShortId value={row.workId} label="mã công việc video AI" disambiguate/>,
                  },
                  {
                    key: 'video',
                    header: 'Tệp video nguồn',
                    render: row => <ShortId value={row.sourceVideoFileId} label="mã tệp video" compact/>,
                  },
                  {
                    key: 'job',
                    header: 'Tác vụ xử lý',
                    render: row => <ShortId value={row.jobId} label="mã tác vụ xử lý" compact/>,
                  },
                  {
                    key: 'state',
                    header: 'Trạng thái',
                    render: row => (
                      <StatusPill tone={row.state.toUpperCase().includes('FAIL') ? 'issue' : row.state.toUpperCase() === 'SUCCEEDED' ? 'ok' : 'wait'}>
                        {aiLabel(row.state)}
                      </StatusPill>
                    ),
                  },
                  {
                    key: 'actions',
                    header: 'Thao tác nhanh',
                    render: row => (
                      <div className="pmResearchActions">
                        {canManage && (
                          <button type="button" className="secondary" onClick={() => setTelWorkId(row.workId)}>
                            Hiệu chỉnh GPS
                          </button>
                        )}
                        {canRetry && (
                          <button type="button" className="secondary" onClick={() => setRetryJobId(row.jobId)}>
                            <RotateCcw size={14} aria-hidden="true"/> Chọn thử lại
                          </button>
                        )}
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </>
        )}
      </section>

      <section className="pmResearchCard" aria-label="Lựa chọn bộ dữ liệu cơ sở">
        <h2>Bộ dữ liệu cơ sở đã chọn</h2>
        <ResourceState state={baselineState} loading="Đang tải danh sách bộ dữ liệu cơ sở…"/>
        {baselineState.data && (
          <DataTable
            rows={baselines}
            rowKey={row => row.selectionId ?? row.id ?? `${row.segmentId}-${row.datasetId}-${row.targetBand}`}
            ariaLabel="Danh sách bộ dữ liệu cơ sở"
            emptyTitle="Dự án chưa có lựa chọn bộ dữ liệu cơ sở nào."
            columns={[
              {
                key: 'segment',
                header: 'Đoạn tuyến',
                mobilePrimary: true,
                render: row => <ShortId value={row.segmentId} label="mã đoạn tuyến" disambiguate/>,
              },
              {key: 'band', header: 'Dải mặt đường', render: row => aiLabel(row.targetBand)},
              {key: 'dataset', header: 'Bộ dữ liệu', render: row => <ShortId value={row.datasetId} label="mã bộ dữ liệu" compact/>},
              {key: 'assessment', header: 'Đánh giá chất lượng', render: row => <ShortId value={row.assessmentId} label="mã đánh giá" compact/>},
            ]}
          />
        )}
      </section>

      <section className="pmResearchCard" aria-label="Điều khiển đường ống AI">
        <h2>Điều khiển đường ống xử lý AI</h2>
        {!canManage && (
          <LockHint
            compact
            title="Khởi tạo tác vụ AI, chọn dữ liệu cơ sở và hiệu chỉnh định vị đang khóa"
            reason="Phiên hiện tại không có quyền quản trị cấu hình AI và bộ dữ liệu nghiên cứu."
            solution="Sử dụng tài khoản Quản lý dự án có quyền quản trị AI để tạo tác vụ xử lý hoặc cập nhật định vị video."
          />
        )}

        {canManage && (
          <div className="stack">
            <details className="pmResearchDisclosure">
              <summary>Chọn bộ dữ liệu cơ sở mới</summary>
              <form className="pmResearchForm" onSubmit={submitBaseline} noValidate>
                <fieldset disabled={baselineCmd.status.busy || baselineCmd.status.unresolved}>
                  <label>
                    <span>Tuyến & Phiên bản tuyến</span>
                    <select
                      value={routeOptions.some(r => r.routeVersionId === bsRouteVersionId) ? bsRouteVersionId : ''}
                      onChange={e => setBsRouteVersionId(e.target.value)}
                      disabled={routesLoading}
                    >
                      <option value="">
                        {routesLoading ? 'Đang tải tuyến…' : routeOptions.length > 0 ? `— Chọn tuyến (${routeOptions.length} tuyến) —` : '— Chưa có tuyến xác nhận —'}
                      </option>
                      {routeOptions.map(r => <option key={r.routeVersionId} value={r.routeVersionId}>{r.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Bộ đoạn đã công bố</span>
                    <select
                      value={segmentSetOptions.some(s => s.id === bsSegmentSetId) ? bsSegmentSetId : ''}
                      onChange={e => {
                        const picked = segmentSetOptions.find(s => s.id === e.target.value);
                        setBsSegmentSetId(e.target.value);
                        if (picked && !bsRouteVersionId) setBsRouteVersionId(picked.routeVersionId);
                      }}
                      disabled={segSetsLoading}
                    >
                      <option value="">
                        {segSetsLoading ? 'Đang tải bộ đoạn…' : segmentSetOptions.length > 0 ? `— Chọn bộ đoạn (${segmentSetOptions.length}) —` : '— Chưa có bộ đoạn công bố —'}
                      </option>
                      {segmentSetOptions.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Đoạn tuyến</span>
                    <select
                      value={bsSegmentOptions.some(s => s.id === bsSegmentId) ? bsSegmentId : ''}
                      onChange={e => setBsSegmentId(e.target.value)}
                      disabled={bsSegmentsLoading || !bsSegmentSetId}
                    >
                      <option value="">
                        {!bsSegmentSetId
                          ? '— Chọn bộ đoạn trước để tải đoạn tuyến —'
                          : bsSegmentsLoading
                            ? 'Đang tải danh sách đoạn tuyến…'
                            : bsSegmentOptions.length > 0
                              ? `— Chọn đoạn tuyến (${bsSegmentOptions.length} đoạn) —`
                              : '— Bộ đoạn chưa có đoạn tuyến —'}
                      </option>
                      {bsSegmentOptions.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Dải mặt đường</span>
                    <select value={bsTargetBand} onChange={e => setBsTargetBand(e.target.value)}>
                      <option value="SURFACE">Mặt đường</option>
                      <option value="LEFT_EDGE">Lề trái</option>
                      <option value="RIGHT_EDGE">Lề phải</option>
                      <option value="FULL">Toàn mặt đường</option>
                    </select>
                  </label>
                  <label>
                    <span>Bộ dữ liệu khảo sát</span>
                    <select
                      value={datasetOptions.some(d => d.id === bsDatasetId) ? bsDatasetId : ''}
                      onChange={e => setBsDatasetId(e.target.value)}
                      disabled={datasetsLoading}
                    >
                      <option value="">
                        {datasetsLoading ? 'Đang tải bộ dữ liệu…' : datasetOptions.length > 0 ? `— Chọn bộ dữ liệu (${datasetOptions.length}) —` : '— Chưa có bộ dữ liệu —'}
                      </option>
                      {datasetOptions.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Mã đánh giá</span>
                    <input value={bsAssessmentId} onChange={e => setBsAssessmentId(e.target.value)} required/>
                  </label>
                  <label className="pmResearchFullSpan">
                    <span>Lý do chọn cơ sở</span>
                    <textarea rows={2} value={bsReason} onChange={e => setBsReason(e.target.value)} required/>
                  </label>
                </fieldset>
                {(bsValidation || baselineCmd.status.error) && (
                  <p className="pmResearchError" role="alert">{bsValidation || baselineCmd.status.error}</p>
                )}
                <div className="pmResearchActions">
                  <button type="submit" className="primary" disabled={baselineCmd.status.busy}>
                    {baselineCmd.status.busy ? 'Đang lưu…' : 'Lưu bộ dữ liệu cơ sở'}
                  </button>
                </div>
              </form>
            </details>

            <details className="pmResearchDisclosure" open={Boolean(telWorkId)}>
              <summary>Bổ sung bản ghi định vị video AI (SRT / Độ lệch GPS)</summary>
              <form className="pmResearchForm" onSubmit={submitTelemetry} noValidate>
                <fieldset disabled={telemetryCmd.status.busy || telemetryCmd.status.unresolved}>
                  <label>
                    <span>Công việc video AI</span>
                    {videos.length > 0 ? (
                      <select
                        value={videos.some(v => v.workId === telWorkId) ? telWorkId : ''}
                        onChange={e => setTelWorkId(e.target.value)}
                      >
                        <option value="">{`— Chọn video AI đã tra cứu (${videos.length}) —`}</option>
                        {videos.map(v => (
                          <option key={v.workId} value={v.workId}>
                            {`Video #${v.sourceVideoFileId.slice(0, 4)} · Công việc #${v.workId.slice(0, 4)} (${aiLabel(v.state)})`}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input value={telWorkId} onChange={e => setTelWorkId(e.target.value)} placeholder="Chọn bộ dữ liệu ở trên để tải danh sách video AI" required/>
                    )}
                  </label>
                  <label>
                    <span>Loại hiệu chỉnh</span>
                    <select value={telKind} onChange={e => setTelKind(e.target.value)}>
                      <option value="SRT_REPLACEMENT">Thay thế tệp hành trình SRT</option>
                      <option value="OFFSET_ADJUSTMENT">Điều chỉnh độ lệch thời gian</option>
                      <option value="MANUAL_ESTIMATE">Ước lượng thủ công</option>
                    </select>
                  </label>
                  <label>
                    <span>Độ lệch thời gian (ms)</span>
                    <input type="number" value={telOffsetMs} onChange={e => setTelOffsetMs(e.target.value)} required/>
                  </label>
                  <label className="pmResearchFullSpan">
                    <span>Nội dung SRT (tùy chọn)</span>
                    <textarea rows={2} value={telSrtText} onChange={e => setTelSrtText(e.target.value)} placeholder="Dán nội dung SRT nếu thay thế tệp hành trình…"/>
                  </label>
                  <label className="pmResearchFullSpan">
                    <span>Lý do hiệu chỉnh định vị</span>
                    <textarea rows={2} value={telReason} onChange={e => setTelReason(e.target.value)} required/>
                  </label>
                </fieldset>
                {(telValidation || telemetryCmd.status.error) && (
                  <p className="pmResearchError" role="alert">{telValidation || telemetryCmd.status.error}</p>
                )}
                <div className="pmResearchActions">
                  <button type="submit" className="primary" disabled={telemetryCmd.status.busy}>
                    {telemetryCmd.status.busy ? 'Đang gửi…' : 'Gửi phiên bản định vị'}
                  </button>
                </div>
              </form>
            </details>

            <details className="pmResearchDisclosure">
              <summary>Khởi tạo tác vụ xử lý AI mới</summary>
              <form className="pmResearchForm" onSubmit={submitCreateJob} noValidate>
                <fieldset disabled={createJobCmd.status.busy || createJobCmd.status.unresolved}>
                  <label>
                    <span>Bộ dữ liệu khảo sát</span>
                    <select
                      value={datasetOptions.some(d => d.id === jobDatasetId) ? jobDatasetId : ''}
                      onChange={e => setJobDatasetId(e.target.value)}
                      disabled={datasetsLoading}
                    >
                      <option value="">
                        {datasetsLoading ? 'Đang tải bộ dữ liệu…' : datasetOptions.length > 0 ? `— Chọn bộ dữ liệu (${datasetOptions.length}) —` : '— Chưa có bộ dữ liệu —'}
                      </option>
                      {datasetOptions.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Tuyến & Phiên bản tuyến</span>
                    <select
                      value={routeOptions.some(r => r.routeVersionId === jobRouteVersionId) ? jobRouteVersionId : ''}
                      onChange={e => setJobRouteVersionId(e.target.value)}
                      disabled={routesLoading}
                    >
                      <option value="">
                        {routesLoading ? 'Đang tải tuyến…' : routeOptions.length > 0 ? `— Chọn tuyến (${routeOptions.length} tuyến) —` : '— Chưa có tuyến xác nhận —'}
                      </option>
                      {routeOptions.map(r => <option key={r.routeVersionId} value={r.routeVersionId}>{r.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Bộ đoạn đã công bố</span>
                    <select
                      value={segmentSetOptions.some(s => s.id === jobSegmentSetId) ? jobSegmentSetId : ''}
                      onChange={e => {
                        const picked = segmentSetOptions.find(s => s.id === e.target.value);
                        setJobSegmentSetId(e.target.value);
                        if (picked && !jobRouteVersionId) setJobRouteVersionId(picked.routeVersionId);
                      }}
                      disabled={segSetsLoading}
                    >
                      <option value="">
                        {segSetsLoading ? 'Đang tải bộ đoạn…' : segmentSetOptions.length > 0 ? `— Chọn bộ đoạn (${segmentSetOptions.length}) —` : '— Chưa có bộ đoạn công bố —'}
                      </option>
                      {segmentSetOptions.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Chọn đoạn tuyến áp dụng</span>
                    <select
                      value={
                        jobSegmentOptions.length > 0 && jobSegmentIds === jobSegmentOptions.map(s => s.id).join(', ')
                          ? '__ALL__'
                          : (jobSegmentOptions.some(s => s.id === jobSegmentIds.trim()) ? jobSegmentIds.trim() : '')
                      }
                      onChange={e => {
                        if (e.target.value === '__ALL__') {
                          setJobSegmentIds(jobSegmentOptions.map(s => s.id).join(', '));
                        } else if (e.target.value) {
                          setJobSegmentIds(e.target.value);
                        }
                      }}
                      disabled={jobSegmentsLoading || !jobSegmentSetId}
                    >
                      <option value="">
                        {!jobSegmentSetId
                          ? '— Chọn bộ đoạn trước —'
                          : jobSegmentsLoading
                            ? 'Đang tải đoạn tuyến…'
                            : jobSegmentOptions.length > 0
                              ? `— Chọn đoạn (${jobSegmentOptions.length} đoạn) —`
                              : '— Chưa có đoạn —'}
                      </option>
                      {jobSegmentOptions.length > 1 && (
                        <option value="__ALL__">{`★ Chọn tất cả ${jobSegmentOptions.length} đoạn trong bộ đoạn`}</option>
                      )}
                      {jobSegmentOptions.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Dải mặt đường</span>
                    <select value={jobTargetBand} onChange={e => setJobTargetBand(e.target.value)}>
                      <option value="SURFACE">Mặt đường</option>
                      <option value="LEFT_EDGE">Lề trái</option>
                      <option value="RIGHT_EDGE">Lề phải</option>
                      <option value="FULL">Toàn mặt đường</option>
                    </select>
                  </label>
                  <label>
                    <span>Mã phiên bản mô hình AI</span>
                    <input value={jobModelVersionId} onChange={e => setJobModelVersionId(e.target.value)} required/>
                  </label>
                  <label>
                    <span>Phiên bản tiền xử lý</span>
                    <input value={jobPreproc} onChange={e => setJobPreproc(e.target.value)} required/>
                  </label>
                  <label>
                    <span>Phiên bản cấu hình</span>
                    <input value={jobConfig} onChange={e => setJobConfig(e.target.value)} required/>
                  </label>
                  <label>
                    <span>Chế độ chạy</span>
                    <select value={jobMode} onChange={e => setJobMode(e.target.value as 'MOCK' | 'REAL')}>
                      <option value="MOCK">Mô phỏng</option>
                      <option value="REAL">Chạy thực tế</option>
                    </select>
                  </label>
                </fieldset>
                {(jobValidation || createJobCmd.status.error) && (
                  <p className="pmResearchError" role="alert">{jobValidation || createJobCmd.status.error}</p>
                )}
                <div className="pmResearchActions">
                  <button type="submit" className="primary" disabled={createJobCmd.status.busy}>
                    {createJobCmd.status.busy ? 'Đang khởi tạo…' : 'Tạo tác vụ xử lý AI'}
                  </button>
                </div>
              </form>
            </details>
          </div>
        )}

        {canRetry ? (
          <details className="pmResearchDisclosure" open={Boolean(retryJobId)}>
            <summary>Thử lại tác vụ xử lý AI bị lỗi</summary>
            <form className="pmResearchForm" onSubmit={submitRetryJob} noValidate>
              <fieldset disabled={retryJobCmd.status.busy || retryJobCmd.status.unresolved}>
                <label>
                  <span>Mã tác vụ xử lý AI</span>
                  <input value={retryJobId} onChange={e => setRetryJobId(e.target.value)} required/>
                </label>
                <label className="pmResearchFullSpan">
                  <span>Lý do thử lại</span>
                  <textarea rows={2} value={retryReason} onChange={e => setRetryReason(e.target.value)} required/>
                </label>
              </fieldset>
              {(retryValidation || retryJobCmd.status.error) && (
                <p className="pmResearchError" role="alert">{retryValidation || retryJobCmd.status.error}</p>
              )}
              <div className="pmResearchActions">
                <button type="submit" className="primary" disabled={retryJobCmd.status.busy}>
                  {retryJobCmd.status.busy ? 'Đang gửi…' : 'Thử lại tác vụ AI'}
                </button>
              </div>
            </form>
          </details>
        ) : (
          <LockHint
            compact
            title="Thử lại tác vụ phân tích AI đang khóa"
            reason="Tài khoản hiện tại không có quyền gửi yêu cầu chạy lại tác vụ phân tích."
            solution="Liên hệ Quản lý dự án hoặc Giám sát viên có quyền thử lại tác vụ phân tích."
          />
        )}
      </section>
    </div>
  );
}

/* ========================================================================== */
/* Tab 2: Kiểm định & Mô phỏng (Validation & AI Mock Runs)                    */
/* ========================================================================== */

function ValidationAndMockTab({projectId}: {projectId: string}) {
  const {capabilities} = usePreviewConfig();
  const canManage = capabilities.manageAiAndMembers === true;

  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');

  // Validation run create form
  const [valGtId, setValGtId] = useState('');
  const [valDerivedId, setValDerivedId] = useState('');
  const [valModelId, setValModelId] = useState('');
  const [valSplitId, setValSplitId] = useState('');
  const [valMeasureType, setValMeasureType] = useState('CRACK_WIDTH');
  const [valUnit, setValUnit] = useState('mm');
  const [valValidation, setValValidation] = useState('');

  // Mock run create form
  const [mockDatasetId, setMockDatasetId] = useState('');
  const [mockRouteVersionId, setMockRouteVersionId] = useState('');
  const [mockSegmentSetId, setMockSegmentSetId] = useState('');
  const [mockSegmentIds, setMockSegmentIds] = useState('');
  const [mockTargetBand, setMockTargetBand] = useState('SURFACE');
  const [mockModelId, setMockModelId] = useState('');
  const [mockPreproc, setMockPreproc] = useState('v1');
  const [mockConfig, setMockConfig] = useState('v1');
  const [mockFixture, setMockFixture] = useState('v1');
  const [mockStage, setMockStage] = useState<'VIDEO_ANALYSIS' | 'DUPLICATE_MATCHING'>('VIDEO_ANALYSIS');
  const [mockGeoVer, setMockGeoVer] = useState('v1');
  const [mockValidation, setMockValidation] = useState('');

  const metricsState = useResource(
    `pm-research-val-metrics/${projectId}/${refresh}`,
    async signal => {
      const outcome = await listValidationMetrics(projectId, {signal});
      if (outcome.kind !== 'ok') throw Error(outcome.message);
      return outcome.data.items;
    },
  );

  const mockRunsState = useResource(
    `pm-research-mock-runs/${projectId}/${refresh}`,
    async signal => {
      const outcome = await listAiMockRuns(projectId, {signal});
      if (outcome.kind !== 'ok') throw Error(outcome.message);
      return outcome.data.items;
    },
  );

  const metrics: ValidationMetricItemDto[] = metricsState.data ?? [];
  const mockRuns: AiMockRunSummaryDto[] = mockRunsState.data ?? [];
  const {options: mockDatasetOpts, loading: mockDsLoading} = useProjectDatasets(projectId);
  const {options: mockRouteOpts, loading: mockRoutesLoading} = useProjectRouteVersions(projectId);
  const {options: mockSegSetOpts, loading: mockSegSetsLoading} = useProjectSegmentSets(projectId);
  const {options: mockSegOpts, loading: mockSegsLoading} = useSegmentSetSegments(
    projectId,
    mockSegSetOpts.find(s => s.id === mockSegmentSetId),
  );

  const valRunCmd = useCheckedCommand(
    (input: {
      groundTruthId: string;
      derivedMeasurementId: string;
      modelVersionId: string;
      datasetSplitId: string;
      measurementType: string;
      unit: string;
    }, key) =>
      createValidationRun(
        projectId,
        {
          pairs: [{groundTruthId: input.groundTruthId, derivedMeasurementId: input.derivedMeasurementId}],
          modelVersionId: input.modelVersionId,
          datasetSplitId: input.datasetSplitId,
          measurementType: input.measurementType,
          unit: input.unit,
        },
        key,
      ),
    async receipt => receipt,
    () => {
      setValValidation('');
      setNotice('Đã khởi chạy lượt kiểm định sai số đo đạc thành công.');
      setRefresh(v => v + 1);
    },
  );

  const mockRunCmd = useCheckedCommand(
    (input: {
      datasetId: string;
      routeVersionId: string;
      segmentSetId: string;
      segmentIds: string[];
      targetBand: string;
      modelVersionId: string;
      preprocessingVersion: string;
      configVersion: string;
      fixtureVersion: string;
      stage: 'VIDEO_ANALYSIS' | 'DUPLICATE_MATCHING';
      expectedGeometryVersion: string;
    }, key) =>
      createAiMockRun(
        projectId,
        {
          datasetId: input.datasetId,
          scope: {
            routeVersionId: input.routeVersionId,
            segmentSetId: input.segmentSetId,
            segmentIds: input.segmentIds,
            targetBand: input.targetBand,
          },
          modelVersionId: input.modelVersionId,
          preprocessingVersion: input.preprocessingVersion,
          configVersion: input.configVersion,
          fixtureVersion: input.fixtureVersion,
          stage: input.stage,
          expectedGeometryVersion: input.expectedGeometryVersion,
        },
        key,
      ),
    async receipt => receipt,
    () => {
      setMockValidation('');
      setNotice('Đã tạo lượt chạy mô phỏng AI thành công.');
      setRefresh(v => v + 1);
    },
  );

  function submitValidationRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    for (const [val, label] of [
      [valGtId, 'mã chuẩn đối chiếu'],
      [valDerivedId, 'mã số đo suy diễn'],
      [valModelId, 'mã phiên bản mô hình'],
      [valSplitId, 'mã phân tập dữ liệu'],
    ] as const) {
      if (!UUID_RE.test(val.trim())) {
        setValValidation(`Vui lòng nhập đúng định dạng ${label}.`);
        return;
      }
    }
    setValValidation('');
    setNotice('');
    void valRunCmd.execute({
      groundTruthId: valGtId.trim().toLowerCase(),
      derivedMeasurementId: valDerivedId.trim().toLowerCase(),
      modelVersionId: valModelId.trim().toLowerCase(),
      datasetSplitId: valSplitId.trim().toLowerCase(),
      measurementType: valMeasureType,
      unit: valUnit,
    });
  }

  function submitMockRun(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    for (const [val, label] of [
      [mockDatasetId, 'mã bộ dữ liệu'],
      [mockRouteVersionId, 'mã phiên bản tuyến'],
      [mockSegmentSetId, 'mã bộ đoạn'],
      [mockModelId, 'mã phiên bản mô hình'],
    ] as const) {
      if (!UUID_RE.test(val.trim())) {
        setMockValidation(`Vui lòng nhập đúng định dạng ${label}.`);
        return;
      }
    }
    const segs = parseUuidList(mockSegmentIds);
    if (segs.valid.length === 0 || segs.invalid.length > 0) {
      setMockValidation('Vui lòng nhập ít nhất một mã đoạn tuyến hợp lệ.');
      return;
    }
    setMockValidation('');
    setNotice('');
    void mockRunCmd.execute({
      datasetId: mockDatasetId.trim().toLowerCase(),
      routeVersionId: mockRouteVersionId.trim().toLowerCase(),
      segmentSetId: mockSegmentSetId.trim().toLowerCase(),
      segmentIds: segs.valid,
      targetBand: mockTargetBand,
      modelVersionId: mockModelId.trim().toLowerCase(),
      preprocessingVersion: mockPreproc.trim(),
      configVersion: mockConfig.trim(),
      fixtureVersion: mockFixture.trim(),
      stage: mockStage,
      expectedGeometryVersion: mockGeoVer.trim(),
    });
  }

  return (
    <div className="stack">
      <KpiStrip>
        <KpiCard
          label="Lượt kiểm định đo đạc"
          value={metricsState.data ? metrics.length.toLocaleString('vi-VN') : '—'}
          hint="Chỉ số sai số trung bình & chuẩn"
          icon={<FlaskConical size={18}/>}
        />
        <KpiCard
          label="Lượt chạy mô phỏng AI"
          value={mockRunsState.data ? mockRuns.length.toLocaleString('vi-VN') : '—'}
          hint="Chạy thử trên bộ dữ liệu mẫu"
          icon={<Cpu size={18}/>}
        />
      </KpiStrip>

      {notice && <p className="pmResearchNotice" role="status">{notice}</p>}

      <section className="pmResearchCard" aria-label="Kết quả kiểm định mô hình">
        <header className="pmResearchHead">
          <h2><FlaskConical size={17} aria-hidden="true"/>Chỉ số kiểm định đo đạc</h2>
          <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
            <RefreshCw size={15} aria-hidden="true"/> Làm mới
          </button>
        </header>

        <ResourceState state={metricsState} loading="Đang tải chỉ số kiểm định đo đạc…"/>
        {metricsState.data && (
          <DataTable
            rows={metrics}
            rowKey={row => row.id}
            ariaLabel="Danh sách chỉ số kiểm định"
            emptyTitle="Dự án chưa có lượt kiểm định đo đạc nào."
            columns={[
              {
                key: 'id',
                header: 'Lượt kiểm định',
                mobilePrimary: true,
                render: row => <ShortId value={row.id} label="mã lượt kiểm định" disambiguate/>,
              },
              {
                key: 'type',
                header: 'Chỉ tiêu đo',
                render: row => statusLabel(row.measurementType ?? row.type),
              },
              {key: 'mae', header: 'Sai số tuyệt đối (MAE)', render: row => <span className="pmResearchMono">{formatMetricNum(row.mae, row.unit)}</span>},
              {key: 'rmse', header: 'Sai số toàn phương (RMSE)', render: row => <span className="pmResearchMono">{formatMetricNum(row.rmse, row.unit)}</span>},
              {key: 'used', header: 'Mẫu hợp lệ', render: row => <span className="pmResearchMono">{row.used ?? '—'}</span>},
            ]}
          />
        )}

        {!canManage ? (
          <LockHint
            compact
            title="Khởi chạy kiểm định và mô phỏng AI đang khóa"
            reason="Phiên hiện tại không có quyền tạo lượt kiểm định hoặc lượt chạy mô phỏng AI."
            solution="Cần quyền quản trị AI để khởi chạy kiểm định đo đạc và mô phỏng AI."
          />
        ) : (
          <details className="pmResearchDisclosure">
            <summary>Khởi chạy lượt kiểm định đo đạc mới</summary>
            <form className="pmResearchForm" onSubmit={submitValidationRun} noValidate>
              <fieldset disabled={valRunCmd.status.busy || valRunCmd.status.unresolved}>
                <label>
                  <span>Mã mẫu chuẩn hiện trường</span>
                  <input value={valGtId} onChange={e => setValGtId(e.target.value)} required/>
                </label>
                <label>
                  <span>Mã số đo suy diễn AI</span>
                  <input value={valDerivedId} onChange={e => setValDerivedId(e.target.value)} required/>
                </label>
                <label>
                  <span>Mã phiên bản mô hình</span>
                  <input value={valModelId} onChange={e => setValModelId(e.target.value)} required/>
                </label>
                <label>
                  <span>Mã phân tập dữ liệu</span>
                  <input value={valSplitId} onChange={e => setValSplitId(e.target.value)} required/>
                </label>
                <label>
                  <span>Loại chỉ tiêu đo</span>
                  <select value={valMeasureType} onChange={e => setValMeasureType(e.target.value)}>
                    <option value="CRACK_WIDTH">Bề rộng vết nứt</option>
                    <option value="CRACK_LENGTH">Chiều dài vết nứt</option>
                    <option value="POTHOLE_AREA">Diện tích ổ gà</option>
                    <option value="POTHOLE_DEPTH">Độ sâu ổ gà</option>
                  </select>
                </label>
                <label>
                  <span>Đơn vị đo</span>
                  <select value={valUnit} onChange={e => setValUnit(e.target.value)}>
                    <option value="mm">mm</option>
                    <option value="cm">cm</option>
                    <option value="m">m</option>
                    <option value="m2">m²</option>
                  </select>
                </label>
              </fieldset>
              {(valValidation || valRunCmd.status.error) && (
                <p className="pmResearchError" role="alert">{valValidation || valRunCmd.status.error}</p>
              )}
              <div className="pmResearchActions">
                <button type="submit" className="primary" disabled={valRunCmd.status.busy}>
                  {valRunCmd.status.busy ? 'Đang khởi chạy…' : 'Khởi chạy kiểm định'}
                </button>
              </div>
            </form>
          </details>
        )}
      </section>

      <section className="pmResearchCard" aria-label="Danh sách lượt chạy mô phỏng AI">
        <h2>Lượt chạy mô phỏng AI</h2>
        <ResourceState state={mockRunsState} loading="Đang tải danh sách lượt chạy mô phỏng AI…"/>
        {mockRunsState.data && (
          <DataTable
            rows={mockRuns}
            rowKey={row => row.id}
            ariaLabel="Danh sách lượt chạy mô phỏng AI"
            emptyTitle="Dự án chưa có lượt chạy mô phỏng AI nào."
            columns={[
              {
                key: 'id',
                header: 'Mã lượt chạy',
                mobilePrimary: true,
                render: row => <ShortId value={row.id} label="mã lượt chạy mô phỏng" disambiguate/>,
              },
              {key: 'stage', header: 'Giai đoạn', render: row => aiLabel(row.stage)},
              {key: 'mode', header: 'Chế độ', render: row => aiLabel(row.mode)},
              {
                key: 'status',
                header: 'Trạng thái',
                render: row => (
                  <StatusPill tone={row.status?.toUpperCase() === 'SUCCEEDED' ? 'ok' : row.status?.toUpperCase().includes('FAIL') ? 'issue' : 'wait'}>
                    {aiLabel(row.status)}
                  </StatusPill>
                ),
              },
              {
                key: 'created',
                header: 'Thời điểm tạo',
                render: row => <span className="pmResearchMono">{formatDateTime(row.createdAt)}</span>,
              },
            ]}
          />
        )}

        {canManage && (
          <details className="pmResearchDisclosure">
            <summary>Tạo lượt chạy mô phỏng AI mới</summary>
            <form className="pmResearchForm" onSubmit={submitMockRun} noValidate>
              <fieldset disabled={mockRunCmd.status.busy || mockRunCmd.status.unresolved}>
                <label>
                  <span>Bộ dữ liệu khảo sát</span>
                  <select
                    value={mockDatasetOpts.some(d => d.id === mockDatasetId) ? mockDatasetId : ''}
                    onChange={e => setMockDatasetId(e.target.value)}
                    disabled={mockDsLoading}
                  >
                    <option value="">
                      {mockDsLoading ? 'Đang tải bộ dữ liệu…' : mockDatasetOpts.length > 0 ? `— Chọn bộ dữ liệu (${mockDatasetOpts.length}) —` : '— Chưa có bộ dữ liệu —'}
                    </option>
                    {mockDatasetOpts.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                  </select>
                </label>
                <label>
                  <span>Tuyến & Phiên bản tuyến</span>
                  <select
                    value={mockRouteOpts.some(r => r.routeVersionId === mockRouteVersionId) ? mockRouteVersionId : ''}
                    onChange={e => setMockRouteVersionId(e.target.value)}
                    disabled={mockRoutesLoading}
                  >
                    <option value="">
                      {mockRoutesLoading ? 'Đang tải tuyến…' : mockRouteOpts.length > 0 ? `— Chọn tuyến (${mockRouteOpts.length} tuyến) —` : '— Chưa có tuyến xác nhận —'}
                    </option>
                    {mockRouteOpts.map(r => <option key={r.routeVersionId} value={r.routeVersionId}>{r.label}</option>)}
                  </select>
                </label>
                <label>
                  <span>Bộ đoạn đã công bố</span>
                  <select
                    value={mockSegSetOpts.some(s => s.id === mockSegmentSetId) ? mockSegmentSetId : ''}
                    onChange={e => {
                      const picked = mockSegSetOpts.find(s => s.id === e.target.value);
                      setMockSegmentSetId(e.target.value);
                      if (picked && !mockRouteVersionId) setMockRouteVersionId(picked.routeVersionId);
                    }}
                    disabled={mockSegSetsLoading}
                  >
                    <option value="">
                      {mockSegSetsLoading ? 'Đang tải bộ đoạn…' : mockSegSetOpts.length > 0 ? `— Chọn bộ đoạn (${mockSegSetOpts.length}) —` : '— Chưa có bộ đoạn công bố —'}
                    </option>
                    {mockSegSetOpts.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
                <label>
                  <span>Đoạn tuyến áp dụng</span>
                  <select
                    value={
                      mockSegOpts.length > 0 && mockSegmentIds === mockSegOpts.map(s => s.id).join(', ')
                        ? '__ALL__'
                        : (mockSegOpts.some(s => s.id === mockSegmentIds.trim()) ? mockSegmentIds.trim() : '')
                    }
                    onChange={e => {
                      if (e.target.value === '__ALL__') {
                        setMockSegmentIds(mockSegOpts.map(s => s.id).join(', '));
                      } else if (e.target.value) {
                        setMockSegmentIds(e.target.value);
                      }
                    }}
                    disabled={mockSegsLoading || !mockSegmentSetId}
                  >
                    <option value="">
                      {!mockSegmentSetId
                        ? '— Chọn bộ đoạn trước —'
                        : mockSegsLoading
                          ? 'Đang tải đoạn tuyến…'
                          : mockSegOpts.length > 0
                            ? `— Chọn đoạn (${mockSegOpts.length} đoạn) —`
                            : '— Chưa có đoạn —'}
                    </option>
                    {mockSegOpts.length > 1 && (
                      <option value="__ALL__">{`★ Chọn tất cả ${mockSegOpts.length} đoạn trong bộ đoạn`}</option>
                    )}
                    {mockSegOpts.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </label>
                <label>
                  <span>Dải mặt đường</span>
                  <select value={mockTargetBand} onChange={e => setMockTargetBand(e.target.value)}>
                    <option value="SURFACE">Mặt đường</option>
                    <option value="LEFT_EDGE">Lề trái</option>
                    <option value="RIGHT_EDGE">Lề phải</option>
                    <option value="FULL">Toàn mặt đường</option>
                  </select>
                </label>
                <label>
                  <span>Mã phiên bản mô hình</span>
                  <input value={mockModelId} onChange={e => setMockModelId(e.target.value)} required/>
                </label>
                <label>
                  <span>Giai đoạn chạy</span>
                  <select value={mockStage} onChange={e => setMockStage(e.target.value as 'VIDEO_ANALYSIS' | 'DUPLICATE_MATCHING')}>
                    <option value="VIDEO_ANALYSIS">Phân tích video</option>
                    <option value="DUPLICATE_MATCHING">Đối chiếu trùng lặp</option>
                  </select>
                </label>
                <label>
                  <span>Phiên bản tiền xử lý</span>
                  <input value={mockPreproc} onChange={e => setMockPreproc(e.target.value)} required/>
                </label>
                <label>
                  <span>Phiên bản cấu hình</span>
                  <input value={mockConfig} onChange={e => setMockConfig(e.target.value)} required/>
                </label>
                <label>
                  <span>Phiên bản bộ mẫu</span>
                  <input value={mockFixture} onChange={e => setMockFixture(e.target.value)} required/>
                </label>
                <label>
                  <span>Phiên bản hình học kỳ vọng</span>
                  <input value={mockGeoVer} onChange={e => setMockGeoVer(e.target.value)} required/>
                </label>
              </fieldset>
              {(mockValidation || mockRunCmd.status.error) && (
                <p className="pmResearchError" role="alert">{mockValidation || mockRunCmd.status.error}</p>
              )}
              <div className="pmResearchActions">
                <button type="submit" className="primary" disabled={mockRunCmd.status.busy}>
                  {mockRunCmd.status.busy ? 'Đang khởi tạo…' : 'Tạo lượt mô phỏng AI'}
                </button>
              </div>
            </form>
          </details>
        )}
      </section>
    </div>
  );
}

/* ========================================================================== */
/* Tab 3: Nhãn huấn luyện (Training Labels)                                   */
/* ========================================================================== */

function TrainingLabelsTab({projectId}: {projectId: string}) {
  const {capabilities} = usePreviewConfig();
  const canManage = capabilities.manageAiAndMembers === true;

  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);

  // Create label form
  const [sourceKind, setSourceKind] = useState<LabelSourceKind>('AI_DETECTION');
  const [sourceId, setSourceId] = useState('');
  const [fileId, setFileId] = useState('');
  const [defectTypeCode, setDefectTypeCode] = useState('POTHOLE');
  const [boxX, setBoxX] = useState('0.1');
  const [boxY, setBoxY] = useState('0.1');
  const [boxW, setBoxW] = useState('0.2');
  const [boxH, setBoxH] = useState('0.2');
  const [createReason, setCreateReason] = useState('');
  const [createValidation, setCreateValidation] = useState('');

  // Revise label form
  const [revDefectCode, setRevDefectCode] = useState('POTHOLE');
  const [revReason, setRevReason] = useState('');
  const [revValidation, setRevValidation] = useState('');

  // Review label form
  const [reviewDecision, setReviewDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [reviewReason, setReviewReason] = useState('');
  const [reviewValidation, setReviewValidation] = useState('');

  const labelsState = useResource(
    `pm-research-labels/${projectId}/${refresh}`,
    async signal => {
      const outcome = await listTrainingLabels(projectId, {signal});
      if (outcome.kind !== 'ok') throw Error(outcome.message);
      return outcome.data.items;
    },
  );

  const detailState = useResource(
    selectedLabelId ? `pm-research-label/${projectId}/${selectedLabelId}/${refresh}` : '',
    async signal => {
      if (!selectedLabelId) return null;
      const outcome = await getTrainingLabel(projectId, selectedLabelId, signal);
      if (outcome.kind !== 'ok') throw Error(outcome.message);
      return outcome.data;
    },
  );

  const labels: TrainingLabelViewDto[] = labelsState.data ?? [];
  const selectedLabel = detailState.data ?? null;
  const {options: aiDetectionOpts, loading: aiDetLoading} = useProjectAiDetections(projectId);

  const createCmd = useCheckedCommand(
    (input: {
      sourceKind: LabelSourceKind;
      sourceId: string;
      fileId: string;
      defectTypeCode: string;
      x: number;
      y: number;
      width: number;
      height: number;
      reason: string;
    }, key) =>
      createTrainingLabel(
        projectId,
        {
          sourceKind: input.sourceKind,
          sourceId: input.sourceId,
          fileId: input.fileId,
          defectTypeCode: input.defectTypeCode,
          annotation: {
            kind: 'BBOX',
            coordinateSpace: 'NORMALIZED',
            x: input.x,
            y: input.y,
            width: input.width,
            height: input.height,
          },
          reason: input.reason,
        },
        key,
      ),
    async receipt => receipt,
    saved => {
      setSourceId('');
      setFileId('');
      setCreateReason('');
      setCreateValidation('');
      setSelectedLabelId(saved.id);
      setNotice('Đã tạo nhãn huấn luyện mới thành công.');
      setRefresh(v => v + 1);
    },
  );

  const reviseCmd = useCheckedCommand(
    (input: {label: TrainingLabelViewDto; defectTypeCode: string; reason: string}, key) =>
      reviseTrainingLabel(
        projectId,
        input.label.id,
        {
          fileId: input.label.fileId,
          annotation: input.label.annotation,
          defectTypeCode: input.defectTypeCode,
          reason: input.reason,
        },
        input.label.version,
        key,
      ),
    async receipt => receipt,
    () => {
      setRevReason('');
      setRevValidation('');
      setNotice('Đã lưu phiên bản chỉnh sửa của nhãn huấn luyện.');
      setRefresh(v => v + 1);
    },
  );

  const reviewCmd = useCheckedCommand(
    (input: {label: TrainingLabelViewDto; decision: 'APPROVE' | 'REJECT'; reason: string}, key) =>
      reviewTrainingLabel(
        input.label.id,
        {decision: input.decision, reason: input.reason},
        input.label.version,
        key,
      ),
    async (receipt, input) => ({receipt, decision: input.decision}),
    ({decision}) => {
      setReviewReason('');
      setReviewValidation('');
      setNotice(
        decision === 'APPROVE'
          ? 'Đã phê duyệt nhãn huấn luyện.'
          : 'Đã từ chối nhãn huấn luyện.',
      );
      setRefresh(v => v + 1);
    },
  );

  function submitCreateLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage) return;
    if (!UUID_RE.test(sourceId.trim()) || !UUID_RE.test(fileId.trim())) {
      setCreateValidation('Vui lòng nhập đúng định dạng mã nguồn và mã tệp ảnh.');
      return;
    }
    const x = Number(boxX);
    const y = Number(boxY);
    const width = Number(boxW);
    const height = Number(boxH);
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
      setCreateValidation('Tọa độ khung khoanh nhãn chưa hợp lệ.');
      return;
    }
    setCreateValidation('');
    setNotice('');
    void createCmd.execute({
      sourceKind,
      sourceId: sourceId.trim().toLowerCase(),
      fileId: fileId.trim().toLowerCase(),
      defectTypeCode,
      x,
      y,
      width,
      height,
      reason: createReason.trim(),
    });
  }

  function submitReviseLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !selectedLabel) return;
    if (!revReason.trim()) {
      setRevValidation('Vui lòng nhập lý do cập nhật phiên bản nhãn.');
      return;
    }
    setRevValidation('');
    setNotice('');
    void reviseCmd.execute({
      label: selectedLabel,
      defectTypeCode: revDefectCode,
      reason: revReason.trim(),
    });
  }

  function submitReviewLabel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !selectedLabel) return;
    if (!reviewReason.trim()) {
      setReviewValidation('Vui lòng nhập nhận xét duyệt nhãn.');
      return;
    }
    setReviewValidation('');
    setNotice('');
    void reviewCmd.execute({
      label: selectedLabel,
      decision: reviewDecision,
      reason: reviewReason.trim(),
    });
  }

  return (
    <div className="stack">
      <KpiStrip>
        <KpiCard
          label="Nhãn huấn luyện"
          value={labelsState.data ? labels.length.toLocaleString('vi-VN') : '—'}
          hint="Tổng số mẫu nhãn trong dự án"
          icon={<Tag size={18}/>}
        />
      </KpiStrip>

      {notice && <p className="pmResearchNotice" role="status">{notice}</p>}

      <section className="pmResearchCard" aria-label="Danh sách nhãn huấn luyện">
        <header className="pmResearchHead">
          <h2><Tag size={17} aria-hidden="true"/>Danh sách nhãn huấn luyện</h2>
          <button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
            <RefreshCw size={15} aria-hidden="true"/> Làm mới
          </button>
        </header>

        {!canManage && (
          <LockHint
            compact
            title="Tạo, chỉnh sửa và duyệt nhãn huấn luyện đang khóa"
            reason="Phiên hiện tại chỉ có quyền tra cứu danh sách nhãn huấn luyện."
            solution="Sử dụng tài khoản có quyền quản trị dữ liệu AI để tạo mới, chỉnh sửa hoặc phê duyệt nhãn."
          />
        )}

        <ResourceState state={labelsState} loading="Đang tải danh sách nhãn huấn luyện…"/>
        {labelsState.data && (
          <DataTable
            rows={labels}
            rowKey={row => row.id}
            ariaLabel="Danh sách nhãn huấn luyện"
            emptyTitle="Dự án chưa có nhãn huấn luyện nào."
            columns={[
              {
                key: 'defect',
                header: 'Loại khiếm khuyết',
                mobilePrimary: true,
                render: row => (
                  <div>
                    <strong>{defectName(row.defectTypeCode)}</strong>
                    <div><ShortId value={row.id} label="mã nhãn huấn luyện" compact/></div>
                  </div>
                ),
              },
              {key: 'source', header: 'Nguồn mẫu', render: row => aiLabel(row.sourceKind)},
              {key: 'rev', header: 'Phiên bản', render: row => <span className="pmResearchMono">v{row.revision}</span>},
              {
                key: 'status',
                header: 'Trạng thái',
                render: row => (
                  <StatusPill tone={row.status.toUpperCase() === 'APPROVED' ? 'ok' : row.status.toUpperCase() === 'REJECTED' ? 'issue' : 'wait'}>
                    {aiLabel(row.status)}
                  </StatusPill>
                ),
              },
              {
                key: 'actions',
                header: 'Thao tác',
                render: row => (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setSelectedLabelId(row.id);
                      setRevDefectCode(row.defectTypeCode || 'POTHOLE');
                      setRevValidation('');
                      setReviewValidation('');
                    }}
                  >
                    Xem chi tiết
                  </button>
                ),
              },
            ]}
          />
        )}

        {canManage && (
          <details className="pmResearchDisclosure">
            <summary>Tạo nhãn huấn luyện mới</summary>
            <form className="pmResearchForm" onSubmit={submitCreateLabel} noValidate>
              <fieldset disabled={createCmd.status.busy || createCmd.status.unresolved}>
                <label>
                  <span>Nguồn mẫu</span>
                  <select value={sourceKind} onChange={e => setSourceKind(e.target.value as LabelSourceKind)}>
                    <option value="AI_DETECTION">Phát hiện lỗi AI</option>
                    <option value="REPORT">Phản ánh hiện trường</option>
                  </select>
                </label>
                {sourceKind === 'AI_DETECTION' && (
                  <label className="pmResearchFullSpan">
                    <span>Chọn nhanh phát hiện từ AI (tự điền mã nguồn &amp; ảnh khung hình)</span>
                    <select
                      value={aiDetectionOpts.some(d => d.id === sourceId) ? sourceId : ''}
                      onChange={e => {
                        const picked = aiDetectionOpts.find(d => d.id === e.target.value);
                        if (!picked) return;
                        setSourceId(picked.id);
                        if (picked.frameFileId) setFileId(picked.frameFileId);
                        if (picked.typeCode) setDefectTypeCode(picked.typeCode);
                      }}
                      disabled={aiDetLoading}
                    >
                      <option value="">
                        {aiDetLoading
                          ? 'Đang tải phát hiện AI…'
                          : aiDetectionOpts.length > 0
                            ? `— Chọn từ ${aiDetectionOpts.length} phát hiện AI trong dự án —`
                            : '— Chưa có phát hiện AI nào —'}
                      </option>
                      {aiDetectionOpts.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                    </select>
                  </label>
                )}
                <label>
                  <span>Mã bản ghi nguồn</span>
                  <input value={sourceId} onChange={e => setSourceId(e.target.value)} placeholder="Tự điền khi chọn phát hiện AI ở trên" required/>
                </label>
                <label>
                  <span>Mã tệp ảnh khung hình</span>
                  <input value={fileId} onChange={e => setFileId(e.target.value)} placeholder="Tự điền khi chọn phát hiện AI ở trên" required/>
                </label>
                <label>
                  <span>Loại khiếm khuyết</span>
                  <select value={defectTypeCode} onChange={e => setDefectTypeCode(e.target.value)}>
                    <option value="POTHOLE">Ổ gà</option>
                    <option value="ALLIGATOR_CRACK">Nứt da cá sấu</option>
                    <option value="LONGITUDINAL_CRACK">Nứt dọc mặt đường</option>
                    <option value="TRANSVERSE_CRACK">Nứt ngang mặt đường</option>
                  </select>
                </label>
                <label>
                  <span>Tọa độ X</span>
                  <input type="number" step="0.01" value={boxX} onChange={e => setBoxX(e.target.value)} required/>
                </label>
                <label>
                  <span>Tọa độ Y</span>
                  <input type="number" step="0.01" value={boxY} onChange={e => setBoxY(e.target.value)} required/>
                </label>
                <label>
                  <span>Chiều rộng</span>
                  <input type="number" step="0.01" value={boxW} onChange={e => setBoxW(e.target.value)} required/>
                </label>
                <label>
                  <span>Chiều cao</span>
                  <input type="number" step="0.01" value={boxH} onChange={e => setBoxH(e.target.value)} required/>
                </label>
                <label className="pmResearchFullSpan">
                  <span>Ghi chú tạo nhãn</span>
                  <textarea rows={2} value={createReason} onChange={e => setCreateReason(e.target.value)}/>
                </label>
              </fieldset>
              {(createValidation || createCmd.status.error) && (
                <p className="pmResearchError" role="alert">{createValidation || createCmd.status.error}</p>
              )}
              <div className="pmResearchActions">
                <button type="submit" className="primary" disabled={createCmd.status.busy}>
                  {createCmd.status.busy ? 'Đang tạo…' : 'Tạo nhãn huấn luyện'}
                </button>
              </div>
            </form>
          </details>
        )}
      </section>

      {selectedLabelId && (
        <section className="pmResearchCard" aria-label="Chi tiết nhãn huấn luyện">
          <header className="pmResearchHead">
            <div>
              <h2>Chi tiết nhãn huấn luyện</h2>
              <ShortId value={selectedLabelId} label="mã nhãn huấn luyện" disambiguate/>
            </div>
            <button type="button" className="secondary" onClick={() => setSelectedLabelId(null)}>
              <X size={15} aria-hidden="true"/> Đóng chi tiết
            </button>
          </header>

          <ResourceState state={detailState} loading="Đang tải chi tiết nhãn huấn luyện…"/>

          {selectedLabel && (
            <>
              <dl className="pmResearchFacts">
                <div><dt>Loại khiếm khuyết</dt><dd>{defectName(selectedLabel.defectTypeCode)}</dd></div>
                <div><dt>Trạng thái</dt><dd><StatusPill>{aiLabel(selectedLabel.status)}</StatusPill></dd></div>
                <div><dt>Nguồn mẫu</dt><dd>{aiLabel(selectedLabel.sourceKind)}</dd></div>
                <div><dt>Phiên bản</dt><dd className="pmResearchMono">v{selectedLabel.revision}</dd></div>
                <div><dt>Tệp khung hình</dt><dd><ShortId value={selectedLabel.fileId} label="mã tệp ảnh" compact/></dd></div>
                {selectedLabel.reviewedAt && (
                  <div><dt>Duyệt lúc</dt><dd className="pmResearchMono">{formatDateTime(selectedLabel.reviewedAt)}</dd></div>
                )}
              </dl>

              {canManage && (
                <div className="stack">
                  <details className="pmResearchDisclosure">
                    <summary>Cập nhật phiên bản nhãn mới</summary>
                    <form className="pmResearchForm" onSubmit={submitReviseLabel} noValidate>
                      <fieldset disabled={reviseCmd.status.busy || reviseCmd.status.unresolved || reviseCmd.status.stale}>
                        <label>
                          <span>Loại khiếm khuyết cập nhật</span>
                          <select value={revDefectCode} onChange={e => setRevDefectCode(e.target.value)}>
                            <option value="POTHOLE">Ổ gà</option>
                            <option value="ALLIGATOR_CRACK">Nứt da cá sấu</option>
                            <option value="LONGITUDINAL_CRACK">Nứt dọc mặt đường</option>
                            <option value="TRANSVERSE_CRACK">Nứt ngang mặt đường</option>
                          </select>
                        </label>
                        <label className="pmResearchFullSpan">
                          <span>Lý do chỉnh sửa nhãn</span>
                          <textarea rows={2} value={revReason} onChange={e => setRevReason(e.target.value)} required/>
                        </label>
                      </fieldset>
                      {(revValidation || reviseCmd.status.error) && (
                        <p className="pmResearchError" role="alert">{revValidation || reviseCmd.status.error}</p>
                      )}
                      <div className="pmResearchActions">
                        <button type="submit" className="primary" disabled={reviseCmd.status.busy}>
                          {reviseCmd.status.busy ? 'Đang lưu…' : 'Lưu phiên bản nhãn'}
                        </button>
                      </div>
                    </form>
                  </details>

                  <details className="pmResearchDisclosure">
                    <summary>Phê duyệt hoặc từ chối nhãn</summary>
                    <form className="pmResearchForm" onSubmit={submitReviewLabel} noValidate>
                      <fieldset disabled={reviewCmd.status.busy || reviewCmd.status.unresolved || reviewCmd.status.stale}>
                        <label>
                          <span>Quyết định duyệt</span>
                          <select value={reviewDecision} onChange={e => setReviewDecision(e.target.value as 'APPROVE' | 'REJECT')}>
                            <option value="APPROVE">Phê duyệt nhãn</option>
                            <option value="REJECT">Từ chối nhãn</option>
                          </select>
                        </label>
                        <label className="pmResearchFullSpan">
                          <span>Nhận xét duyệt nhãn</span>
                          <textarea rows={2} value={reviewReason} onChange={e => setReviewReason(e.target.value)} required/>
                        </label>
                      </fieldset>
                      {(reviewValidation || reviewCmd.status.error) && (
                        <p className="pmResearchError" role="alert">{reviewValidation || reviewCmd.status.error}</p>
                      )}
                      <div className="pmResearchActions">
                        <button type="submit" className="primary" disabled={reviewCmd.status.busy}>
                          {reviewCmd.status.busy ? 'Đang gửi…' : 'Gửi quyết định duyệt'}
                        </button>
                      </div>
                    </form>
                  </details>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

export function PmAiResearchPage({projectId}: {projectId: string}) {
  const [tab, setTab] = useState<ResearchTab>('pipeline');

  return (
    <section className="stack pmResearchPage" aria-label="Nghiên cứu và phân tích AI" data-route-ready="true">
      <PageHeader
        title="Nghiên cứu & Phân tích AI"
        subtitle="Theo dõi video AI, bộ dữ liệu cơ sở, kiểm định sai số đo đạc, mô phỏng và nhãn huấn luyện của dự án."
      />
      <TabBar
        items={TABS}
        active={tab}
        ariaLabel="Phân mục nghiên cứu AI"
        onChange={setTab}
      />
      {tab === 'pipeline' && <AiPipelineTab key={`pipeline-${projectId}`} projectId={projectId}/>}
      {tab === 'validation' && <ValidationAndMockTab key={`validation-${projectId}`} projectId={projectId}/>}
      {tab === 'labels' && <TrainingLabelsTab key={`labels-${projectId}`} projectId={projectId}/>}
    </section>
  );
}

export default PmAiResearchPage;
