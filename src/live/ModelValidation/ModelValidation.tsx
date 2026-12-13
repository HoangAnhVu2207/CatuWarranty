import {useMemo, useState} from 'react';
import {
  Activity, AlertTriangle, ArrowRight, Cpu, Film, Gauge as GaugeIcon, RefreshCw, ShieldCheck, Target, Wrench,
} from 'lucide-react';
import Gauge from '@/components/arc/gauge/gauge';
import {Button} from '@/components/arc/button/button';
import {pages, request} from '../core/http';
import {projectRoot} from '../core/schedule';
import {useResource} from '../core/resource';
import {usePreviewConfig} from '../core/preview';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {KpiCard, KpiStrip} from '../shared/KpiCard/KpiCard';
import {TabBar} from '../shared/TabBar/TabBar';
import {formatDateTime, statusLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import {reportReason} from '../Operations/reporting.api';
import './ModelValidation.scss';

type ValidationMetricItem = {
  id: string;
  metric: string;
  type: string;
  version: string;
  status?: string;
  unit?: string | null;
  bias?: number | null;
  mae?: number | null;
  rmse?: number | null;
  used?: number | null;
  excluded?: number | null;
  modelVersionId?: string | null;
  splitId?: string | null;
  measurementType?: string | null;
};

type ProcessingJobSummary = {
  id: string;
  projectId?: string;
  jobType?: string;
  status: string;
  attemptNumber?: number;
  createdAt?: string;
  completedAt?: string | null;
};

type MockRunSummary = {
  id: string;
  projectId?: string;
  status: string;
  datasetId?: string;
  createdAt?: string;
  modelVersion?: string;
};

type ValidationTab = 'results' | 'technical';

function fmtMetric(value: number | null | undefined, unit?: string | null) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value).toFixed(3).replace(/\.?0+$/, '');
  return unit ? `${rounded} ${unit}` : rounded;
}

function deviationSummary(bias: number | null | undefined, unit?: string | null): string {
  if (bias === null || bias === undefined || !Number.isFinite(bias)) return 'Chưa có dữ liệu hướng lệch';
  if (Math.abs(bias) < 0.0005) return 'Cân bằng so với số đo đối chiếu';
  const amount = fmtMetric(Math.abs(bias), unit);
  return bias > 0 ? `Đo cao hơn thực tế khoảng ${amount}` : `Đo thấp hơn thực tế khoảng ${amount}`;
}

function measurementLabel(raw?: string | null): string {
  const key = (raw || '').trim().toUpperCase();
  if (!key) return '';
  const map: Record<string, string> = {
    DEPTH: 'độ sâu',
    LENGTH: 'chiều dài',
    WIDTH: 'chiều rộng',
    AREA: 'diện tích',
    VOLUME: 'thể tích',
    DIAMETER: 'đường kính',
  };
  if (map[key]) return map[key];
  const translated = statusLabel(raw ?? undefined);
  return translated === 'Chưa xác định' ? '' : translated.toLowerCase();
}

function jobTypeLabel(raw?: string) {
  const key = (raw || '').trim().toUpperCase();
  if (!key) return 'Phân tích video AI';
  const known: Record<string, string> = {
    AI_DETECT: 'Phát hiện lỗi AI',
    AI_ANALYSIS: 'Phân tích video AI',
    VIDEO_ANALYSIS: 'Phân tích video AI',
    DEFECT_DETECTION: 'Phát hiện khiếm khuyết AI',
    DETECTION: 'Phát hiện khiếm khuyết AI',
    VALIDATION: 'Kiểm định mô hình AI',
    PREVIEW: 'Tạo bản xem video',
  };
  return known[key] ?? (statusLabel(raw) === 'Chưa xác định' ? 'Phân tích video AI' : statusLabel(raw));
}

export default function ModelValidation({
  project,
  queryString = '',
  onQueryChange,
}: {
  project: string;
  queryString?: string;
  onQueryChange?: (query: string) => void;
}) {
  const {capabilities} = usePreviewConfig();
  const [tab, setTabState] = useState<ValidationTab>(() =>
    new URLSearchParams(queryString).get('tab') === 'technical' ? 'technical' : 'results',
  );
  const [refresh, setRefresh] = useState(0);
  const root = projectRoot(project);

  const canInspectTechnical = Boolean(
    capabilities.retryAnalysis ||
    capabilities.retryVideoPreview ||
    capabilities.approveRepair ||
    capabilities.confirmRepair ||
    capabilities.decideRoadGeometry,
  );

  function setTab(next: ValidationTab) {
    setTabState(next);
    onQueryChange?.(next === 'technical' ? 'tab=technical' : '');
  }

  const valState = useResource(`model-val/${project}/${refresh}`, signal =>
    request<{items?: ValidationMetricItem[]; availability?: {availability: string; reasonCodes: string[]}}>(
      `${root}/reports/items?metric=validationMetrics&pageSize=50`,
      {signal},
    ),
  );

  const jobsState = useResource(`model-jobs/${project}/${refresh}`, signal =>
    pages<ProcessingJobSummary>(`${root}/processing-jobs`, signal),
  );

  const mockRunsState = useResource(
    tab === 'technical' ? `model-mockruns/${project}/${refresh}` : '',
    signal => tab === 'technical'
      ? pages<MockRunSummary>(`${root}/ai-mock-runs`, signal)
      : Promise.resolve([] as MockRunSummary[]),
  );

  const runs = valState.data?.items ?? [];
  const jobs = jobsState.data ?? [];
  const mockRuns = mockRunsState.data ?? [];

  const stats = useMemo(() => {
    const validMae = runs.map(r => r.mae).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const validRmse = runs.map(r => r.rmse).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    const avgMae = validMae.length ? validMae.reduce((a, b) => a + b, 0) / validMae.length : null;
    const avgRmse = validRmse.length ? validRmse.reduce((a, b) => a + b, 0) / validRmse.length : null;
    const totalUsed = runs.reduce((sum, r) => sum + (r.used ?? 0), 0);
    const totalExcluded = runs.reduce((sum, r) => sum + (r.excluded ?? 0), 0);
    const succeededJobs = jobs.filter(j => ['SUCCEEDED', 'COMPLETED', 'INGESTED'].includes((j.status || '').toUpperCase())).length;
    const successRate = jobs.length ? Math.round((succeededJobs / jobs.length) * 100) : null;
    return {avgMae, avgRmse, totalUsed, totalExcluded, succeededJobs, successRate};
  }, [runs, jobs]);

  const availability = valState.data?.availability;

  return <section className="stack modelValPage">
    <PageHeader
      title="Kiểm định mô hình AI"
      subtitle="Đánh giá kết quả đối chiếu và độ lệch đo đạc của mô hình AI; chuyển sang Nhật ký kỹ thuật để tra cứu chỉ số chi tiết."
      actions={<>
        <a className="secondary recordLink" href={workspaceHref(project, 'ai')}>
          <Film size={15} aria-hidden="true"/>Phân tích &amp; Video AI <ArrowRight size={14}/>
        </a>
        <Button type="button" variant="secondary" size="sm" onClick={() => setRefresh(v => v + 1)}>
          <RefreshCw size={15} aria-hidden="true"/>Tải lại
        </Button>
      </>}
    />

    <TabBar
      ariaLabel="Chế độ xem kiểm định AI"
      active={tab}
      onChange={setTab}
      items={[
        {id: 'results', label: 'Kết quả kiểm định', badge: valState.data ? runs.length : undefined, icon: <GaugeIcon size={16} aria-hidden="true"/>},
        {id: 'technical', label: 'Nhật ký kỹ thuật', badge: jobsState.data ? jobs.length : undefined, icon: <Wrench size={16} aria-hidden="true"/>},
      ]}
    />

    {tab === 'results' && <div className="stack" role="tabpanel" aria-label="Kết quả kiểm định">
      <KpiStrip>
        <KpiCard
          label="Lượt kiểm định"
          value={valState.data ? runs.length : '—'}
          hint={valState.error ? 'Chưa tải được dữ liệu' : 'Số lần đối chiếu đã ghi nhận'}
          icon={<GaugeIcon size={18}/>}
        />
        <KpiCard
          label="Độ lệch trung bình"
          value={valState.data ? fmtMetric(stats.avgMae, runs[0]?.unit) : '—'}
          hint="Mức sai khác bình quân so với đo thực tế"
          icon={<Target size={18}/>}
        />
        <KpiCard
          label="Mẫu đối chiếu đạt"
          value={valState.data ? stats.totalUsed : '—'}
          hint={valState.data ? `${stats.totalExcluded} mẫu bị loại` : 'Đang tổng hợp mẫu…'}
          icon={<ShieldCheck size={18}/>}
        />
        <KpiCard
          label="Độ ổn định xử lý AI"
          value={jobsState.data ? (stats.successRate === null ? '—' : `${stats.successRate}%`) : '—'}
          hint={jobsState.error ? 'Chưa tải được tiến trình AI' : jobsState.data ? `${stats.succeededJobs} / ${jobs.length} lượt hoàn tất` : 'Đang tải…'}
          tone={stats.successRate === 100 ? 'ok' : stats.successRate !== null && stats.successRate < 80 ? 'issue' : 'default'}
          icon={<Cpu size={18}/>}
        />
      </KpiStrip>

      {stats.successRate !== null && <div className="panel modelValGaugeBar">
        <Gauge
          value={stats.successRate}
          min={0}
          max={100}
          label="Độ ổn định lượt xử lý AI"
          detail={`${stats.succeededJobs} / ${jobs.length} lượt xử lý hoàn tất thành công`}
          thresholds={[
            {from: 0, tone: 'danger', label: 'Cần kiểm tra'},
            {from: 70, tone: 'warning', label: 'Trung bình'},
            {from: 90, tone: 'success', label: 'Ổn định'},
          ]}
        />
      </div>}

      <section className="panel stack">
        <div className="modelValSectionHead">
          <h2><GaugeIcon size={17} aria-hidden="true"/>Kết quả đối chiếu &amp; độ lệch</h2>
          {availability && <StatusPill tone={availability.availability === 'AVAILABLE' ? 'ok' : 'wait'}>
            {statusLabel(availability.availability)}
          </StatusPill>}
        </div>

        <ResourceState state={valState} loading="Đang tải kết quả kiểm định mô hình AI…"/>

        {availability && availability.availability !== 'AVAILABLE' && (
          <div className="modelValAvailNotice" role="status" data-availability={availability.availability}>
            <AlertTriangle size={16} aria-hidden="true"/>
            <span>
              Trạng thái nguồn kiểm định: <strong>{statusLabel(availability.availability)}</strong>
              {availability.reasonCodes.length > 0 ? ` — ${availability.reasonCodes.map(reportReason).join(' · ')}` : ''}
            </span>
          </div>
        )}

        {valState.data && !runs.length && <EmptyState title="Dự án chưa chạy lượt kiểm định mô hình AI nào.">
          Khi có kết quả đối chiếu giữa số đo thực tế và kết quả AI, bản tóm tắt kết quả và độ lệch sẽ hiển thị tại đây.
        </EmptyState>}

        {runs.length > 0 && <div className="modelValResultList">
          {runs.map((run, index) => {
            const used = run.used ?? 0;
            const excluded = run.excluded ?? 0;
            const hasEnough = used > 0;
            const measure = measurementLabel(run.measurementType);
            return (
              <article key={run.id} className="modelValResultCard">
                <div className="modelValResultHead">
                  <strong>
                    {measure ? `Đối chiếu ${measure}` : `Kết quả kiểm định #${index + 1}`}
                  </strong>
                  <StatusPill tone={hasEnough ? 'ok' : 'wait'}>
                    {hasEnough ? 'Có kết quả đối chiếu' : 'Chưa đủ mẫu đạt'}
                  </StatusPill>
                </div>
                <div className="modelValResultFacts">
                  <span>Độ lệch trung bình: <b>{fmtMetric(run.mae, run.unit)}</b></span>
                  <span>Xu hướng lệch: <b>{deviationSummary(run.bias, run.unit)}</b></span>
                  <span>Mẫu đối chiếu: <b>{used}</b> đạt · {excluded} loại</span>
                </div>
              </article>
            );
          })}
        </div>}
      </section>
    </div>}

    {tab === 'technical' && <div className="stack" role="tabpanel" aria-label="Nhật ký kỹ thuật">
      <section className="panel stack">
        <div className="modelValSectionHead">
          <h2><Activity size={17} aria-hidden="true"/>Chỉ số kỹ thuật kiểm định (MAE · RMSE · Bias)</h2>
        </div>
        {!canInspectTechnical ? (
          <EmptyState title="Phiên chỉ đọc chỉ xem được phần tóm tắt kết quả kiểm định.">
            Các chỉ số kỹ thuật chi tiết (MAE, RMSE) và mã lượt kiểm định chỉ mở cho tài khoản có quyền giám sát đầy đủ.
          </EmptyState>
        ) : <>
          <ResourceState state={valState} loading="Đang tải bảng chỉ số kỹ thuật…"/>
          {valState.data && !runs.length && <EmptyState title="Chưa có bản ghi kiểm định kỹ thuật nào trong dự án."/>}
          {runs.length > 0 && <div className="modelValTableWrap">
            <table className="modelValTable">
              <thead>
                <tr>
                  <th>Mã lượt</th>
                  <th>Phiên bản mô hình</th>
                  <th>Tập đối chiếu</th>
                  <th>Loại phép đo</th>
                  <th>MAE</th>
                  <th>RMSE</th>
                  <th>Bias</th>
                  <th>Mẫu đạt / loại</th>
                </tr>
              </thead>
              <tbody>
                {runs.map(run => <tr key={run.id}>
                  <td><ShortId value={run.id} label="mã lượt kiểm định" compact/></td>
                  <td>{run.modelVersionId ? <ShortId value={run.modelVersionId} label="mã phiên bản mô hình" compact/> : '—'}</td>
                  <td>{run.splitId || '—'}</td>
                  <td>{measurementLabel(run.measurementType) || '—'}</td>
                  <td className="isNum"><b>{fmtMetric(run.mae, run.unit)}</b></td>
                  <td className="isNum"><b>{fmtMetric(run.rmse, run.unit)}</b></td>
                  <td className="isNum">{fmtMetric(run.bias, run.unit)}</td>
                  <td className="isNum">
                    <span className="modelValSamples">
                      <b>{run.used ?? 0}</b> đạt · {run.excluded ?? 0} loại
                    </span>
                  </td>
                </tr>)}
              </tbody>
            </table>
          </div>}
        </>}
      </section>

      <div className="modelValTwoCol">
        <section className="panel stack">
          <h2><Cpu size={17} aria-hidden="true"/>Nhật ký tiến trình xử lý AI ({jobsState.data ? jobs.length : '—'})</h2>
          <ResourceState state={jobsState} loading="Đang tải nhật ký tiến trình xử lý AI…"/>
          {jobsState.data && !jobs.length && <EmptyState title="Chưa có tiến trình xử lý AI nào trong dự án."/>}
          {jobs.length > 0 && <div className="modelValTableWrap">
            <table className="modelValTable">
              <thead>
                <tr>
                  <th>Mã tiến trình</th>
                  <th>Loại xử lý</th>
                  <th>Lần thử</th>
                  <th>Trạng thái</th>
                  <th>Thời gian</th>
                </tr>
              </thead>
              <tbody>
                {jobs.slice(0, 20).map(job => <tr key={job.id}>
                  <td><ShortId value={job.id} label="mã tiến trình" compact/></td>
                  <td>{jobTypeLabel(job.jobType)}</td>
                  <td className="isNum">{job.attemptNumber ?? 1}</td>
                  <td>
                    <StatusPill tone={
                      ['SUCCEEDED', 'COMPLETED', 'INGESTED'].includes((job.status || '').toUpperCase()) ? 'ok'
                        : (job.status || '').toUpperCase().includes('FAIL') ? 'issue' : 'wait'
                    }>{statusLabel(job.status)}</StatusPill>
                  </td>
                  <td>{job.createdAt ? formatDateTime(job.createdAt) : '—'}</td>
                </tr>)}
              </tbody>
            </table>
          </div>}
        </section>

        <section className="panel stack">
          <h2><ShieldCheck size={17} aria-hidden="true"/>Lượt chạy đối chiếu kỹ thuật ({mockRunsState.data ? mockRuns.length : '—'})</h2>
          <ResourceState state={mockRunsState} loading="Đang tải lượt chạy đối chiếu kỹ thuật…"/>
          {mockRunsState.data && !mockRuns.length && <EmptyState title="Chưa có lượt chạy đối chiếu kỹ thuật nào.">
            Các lượt chạy đối chiếu được lưu trong dự án sẽ hiển thị tại đây.
          </EmptyState>}
          {mockRuns.length > 0 && <div className="modelValTableWrap">
            <table className="modelValTable">
              <thead>
                <tr>
                  <th>Mã lượt</th>
                  <th>Trạng thái</th>
                  <th>Thời gian</th>
                </tr>
              </thead>
              <tbody>
                {mockRuns.slice(0, 20).map(r => <tr key={r.id}>
                  <td><ShortId value={r.id} label="mã lượt đối chiếu" compact/></td>
                  <td><StatusPill tone={r.status.toUpperCase().includes('FAIL') ? 'issue' : 'ok'}>{statusLabel(r.status)}</StatusPill></td>
                  <td>{r.createdAt ? formatDateTime(r.createdAt) : '—'}</td>
                </tr>)}
              </tbody>
            </table>
          </div>}
        </section>
      </div>
    </div>}
  </section>;
}
