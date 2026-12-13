import {useMemo, useState} from 'react';
import {
  AlertTriangle, ArrowRight, BrainCircuit, CheckCircle2, Clock3, Compass, Film, Gauge, PlayCircle, RefreshCw, Sparkles,
} from 'lucide-react';
import {ChipGroup} from '@/components/arc/chip-group/chip-group';
import SegmentedControl from '@/components/arc/segmented-control/segmented-control';
import {Button} from '@/components/arc/button/button';
import {request} from '../core/http';
import {projectRoot} from '../core/schedule';
import {useResource} from '../core/resource';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {KpiCard, KpiStrip} from '../shared/KpiCard/KpiCard';
import {SearchInput} from '../shared/SearchInput/SearchInput';
import {MediaPreviewCard} from '../shared/MediaPreviewCard/MediaPreviewCard';
import {framePreviewSrc, loadProjectSurfaceFrames, type SurfaceFrame} from '../shared/RouteMap/surface-frames.api';
import {defectName, formatDateTime, statusLabel} from '../core/labels';
import {workspaceHref} from '../core/navigation';
import './AiHub.scss';

type TaskRow = {id: string; taskId?: string; status?: string; operatorDisplayName?: string; createdAt?: string; dueAt?: string};
type DatasetRow = {id: string; datasetId?: string; submittedAt?: string; createdAt?: string; status?: string};
type WorkRow = {workId: string; sourceVideoFileId: string; jobId: string; currentAttemptId: string; state: string; errorCode?: string};

type AiEntry = {
  taskId: string;
  operatorName: string;
  datasetId: string;
  work: WorkRow;
  isBaseline: boolean;
  createdAt?: string;
};

const workLabels: Record<string, string> = {
  Pending: 'Đang chờ phân tích',
  Admitted: 'Đã tiếp nhận',
  Running: 'Đang phân tích',
  ArtifactsReady: 'Đang lưu kết quả',
  Ingested: 'Đã phân tích xong',
  RetryableFailed: 'Thất bại (có thể thử lại)',
  TerminalFailed: 'Phân tích thất bại',
  Cancelled: 'Đã hủy',
};

function workTone(state: string): 'ok' | 'wait' | 'issue' | 'neutral' {
  if (state === 'Ingested') return 'ok';
  if (state === 'RetryableFailed' || state === 'TerminalFailed') return 'issue';
  if (state === 'Cancelled') return 'neutral';
  return 'wait';
}

async function loadProjectAiWorks(project: string, signal: AbortSignal): Promise<AiEntry[]> {
  const root = projectRoot(project);
  const [taskPage, baselineRes] = await Promise.all([
    request<{items?: TaskRow[]}>(root + '/survey-tasks?limit=30', {signal}),
    request<{items?: {datasetId: string}[]}>(root + '/baseline-selections', {signal}).catch(() => ({items: []})),
  ]);
  const baselineIds = new Set((baselineRes.items ?? []).map(b => b.datasetId));
  const tasks = taskPage.items ?? [];
  const entries: AiEntry[] = [];

  for (const task of tasks.slice(0, 15)) {
    const taskId = task.id || task.taskId;
    if (!taskId) continue;
    let datasets: DatasetRow[] = [];
    try {
      const dsRes = await request<{items?: DatasetRow[]} | DatasetRow[]>(`/survey-tasks/${taskId}/datasets`, {signal});
      datasets = Array.isArray(dsRes) ? dsRes : dsRes.items ?? [];
    } catch {
      continue;
    }
    for (const ds of datasets) {
      const datasetId = ds.id || ds.datasetId;
      if (!datasetId) continue;
      try {
        const workRows: WorkRow[] = [];
        for (;;) {
          const workPage = await request<{items?: WorkRow[]; hasMore?: boolean}>(
            `${root}/ai-videos?datasetId=${datasetId}&offset=${workRows.length}&limit=50`,
            {signal},
          );
          const items = workPage.items ?? [];
          workRows.push(...items);
          if (!workPage.hasMore || !items.length) break;
        }
        for (const work of workRows) {
          entries.push({
            taskId,
            operatorName: task.operatorDisplayName || 'Kỹ thuật bay',
            datasetId,
            work,
            isBaseline: baselineIds.has(datasetId),
            createdAt: ds.submittedAt || ds.createdAt || task.createdAt,
          });
        }
      } catch {
        // Bỏ qua lượt nộp chưa có bản ghi video AI
      }
    }
  }
  return entries;
}

export default function AiHub({project}: {project: string}) {
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState<'all' | 'ready' | 'running' | 'failed'>('all');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [query, setQuery] = useState('');

  const state = useResource(`ai-hub/${project}/${refresh}`, signal => loadProjectAiWorks(project, signal));
  const framesState = useResource(`surface-gallery/${project}`, () => loadProjectSurfaceFrames(project));
  const rows = state.data ?? [];
  const framesByWork = useMemo(() => {
    const map = new Map<string, SurfaceFrame[]>();
    for (const f of framesState.data?.frames ?? []) {
      const list = map.get(f.workId) ?? [];
      list.push(f);
      map.set(f.workId, list);
    }
    return map;
  }, [framesState.data]);

  const counts = useMemo(() => ({
    total: rows.length,
    ready: rows.filter(r => r.work.state === 'Ingested').length,
    running: rows.filter(r => ['Pending', 'Admitted', 'Running', 'ArtifactsReady'].includes(r.work.state)).length,
    failed: rows.filter(r => r.work.state === 'RetryableFailed' || r.work.state === 'TerminalFailed').length,
  }), [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(r => {
      if (filter === 'ready' && r.work.state !== 'Ingested') return false;
      if (filter === 'running' && !['Pending', 'Admitted', 'Running', 'ArtifactsReady'].includes(r.work.state)) return false;
      if (filter === 'failed' && r.work.state !== 'RetryableFailed' && r.work.state !== 'TerminalFailed') return false;
      if (!q) return true;
      return [r.work.workId, r.datasetId, r.taskId, r.operatorName, workLabels[r.work.state] ?? r.work.state]
        .join(' ').toLowerCase().includes(q);
    });
  }, [rows, filter, query]);

  return <section className="stack aiHubPage">
    <PageHeader
      title="Phân tích & Video AI"
      subtitle="Theo dõi tiến độ phân tích AI của các chuyến bay và mở trực tiếp Video & Lỗi AI (kèm bản đồ 180°) chỉ với 1 lần nhấp."
      actions={<>
        <a className="secondary recordLink" href={workspaceHref(project, 'ai-models')}>
          <Gauge size={15} aria-hidden="true"/>Kiểm tra Models AI <ArrowRight size={14}/>
        </a>
        <Button type="button" variant="secondary" size="sm" onClick={() => setRefresh(v => v + 1)}>
          <RefreshCw size={15} aria-hidden="true"/>Tải lại
        </Button>
      </>}
    />

    <KpiStrip>
      <KpiCard label="Tổng lượt video AI" value={counts.total} hint="Chuyến bay đã tiếp nhận" icon={<Film size={18}/>}/>
      <KpiCard label="Đã phân tích xong" value={counts.ready} hint="Sẵn sàng xem Video & 180°" tone="ok" icon={<CheckCircle2 size={18}/>}/>
      <KpiCard label="Đang xử lý / Chờ" value={counts.running} hint="Đang chạy trên worker AI" tone="wait" icon={<Clock3 size={18}/>}/>
      <KpiCard label="Thất bại cần kiểm tra" value={counts.failed} hint="Cần rà soát hoặc thử lại" tone={counts.failed > 0 ? 'issue' : 'default'} icon={<AlertTriangle size={18}/>}/>
    </KpiStrip>

    <div className="panel stack">
      <div className="aiHubToolbar">
        <ChipGroup
          label="Lọc trạng thái phân tích AI"
          multiple={false}
          value={filter === 'all' ? [] : [filter]}
          onValueChange={vals => setFilter((vals[0] as typeof filter) || 'all')}
          options={[
            {value: 'ready', label: `Đã phân tích (${counts.ready})`},
            {value: 'running', label: `Đang xử lý (${counts.running})`},
            {value: 'failed', label: `Thất bại (${counts.failed})`},
          ]}
        />
        <div className="aiHubToolbarRight">
          <SearchInput value={query} onChange={setQuery}
            placeholder="Tìm theo mã lượt, dataset hoặc người bay…" ariaLabel="Tìm lượt phân tích AI"/>
          <SegmentedControl
            value={viewMode}
            onValueChange={v => setViewMode(v as 'cards' | 'table')}
            options={[
              {value: 'cards', label: 'Thẻ ảnh AI'},
              {value: 'table', label: 'Bảng chi tiết'},
            ]}
          />
        </div>
      </div>

      <ResourceState state={state} loading="Đang tổng hợp các lượt phân tích và video AI của dự án…"/>
      {state.data && !rows.length && <EmptyState title="Dự án chưa có lượt phân tích video AI nào.">
        Sau khi Kỹ thuật bay (Operator) nộp video khảo sát và hệ thống tiếp nhận xử lý AI, danh sách chuyến bay và nút xem Video &amp; Lỗi AI sẽ xuất hiện tại đây.
      </EmptyState>}

      {filtered.length > 0 && viewMode === 'cards' && <div className="rgMediaGrid">
        {filtered.map(row => {
          const workFrames = framesByWork.get(row.work.workId)?.filter(frame => frame.datasetId === row.datasetId) ?? [];
          const cover = workFrames[0];
          const videoHref = workspaceHref(project, `dataset/${row.datasetId}/${row.work.workId}`);
          const detailHref = workspaceHref(project, `dataset/${row.datasetId}`);
          return <MediaPreviewCard
            key={row.work.workId}
            kind="video"
            href={videoHref}
            imageSrc={framePreviewSrc(cover)}
            pending={['Ingested', 'ArtifactsReady'].includes(row.work.state) && !framesState.data && !framesState.error}
            imageAlt={`Ảnh mặt đường AI lượt #${row.work.workId.slice(0, 4)}`}
            topLeft={<StatusPill tone={workTone(row.work.state)}>
              {workLabels[row.work.state] ?? statusLabel(row.work.state)}
            </StatusPill>}
            topRight={<span className="rgMediaGlassPill isAccent">
              <Compass size={11} aria-hidden="true"/>180° AI
            </span>}
            bottomLeft={<>
              {workFrames.length > 0 && <span className="rgMediaGlassPill">
                <Sparkles size={11} aria-hidden="true"/>{workFrames.length} ảnh lỗi · {defectName(workFrames[0].typeCode)}
              </span>}
              {row.isBaseline && <span className="rgMediaGlassPill">Mốc cơ sở</span>}
            </>}
            title={<><Film size={15} aria-hidden="true"/>Chuyến bay #{row.work.workId.slice(0, 4)}</>}
            subtitle={`Kỹ thuật bay: ${row.operatorName}${row.createdAt ? ' · ' + formatDateTime(row.createdAt) : ''}`}
            meta={<>
              <span>Lượt AI: <ShortId value={row.work.workId} label="mã lượt video AI" compact/></span>
              <span>Lượt nộp: <ShortId value={row.datasetId} label="mã lượt nộp" compact/></span>
            </>}
            actions={<div className="aiHubRowBtns">
              <a className="aiHubPrimaryLink" href={videoHref}>
                <PlayCircle size={14} aria-hidden="true"/>Video &amp; 180°
              </a>
              <a className="secondary recordLink aiHubSubLink" href={detailHref}>
                <Film size={14} aria-hidden="true"/>Chi tiết
              </a>
            </div>}
          />;
        })}
      </div>}

      {filtered.length > 0 && viewMode === 'table' && <div className="aiHubTableWrap">
        <table className="aiHubTable">
          <thead>
            <tr>
              <th>Lượt video AI</th>
              <th>Lượt nộp (Dataset)</th>
              <th>Kỹ thuật bay</th>
              <th>Thời gian</th>
              <th>Trạng thái AI</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(row => <tr key={row.work.workId}>
              <td>
                <div className="aiHubCellStack">
                  <ShortId value={row.work.workId} label="mã lượt video AI" compact/>
                  {row.isBaseline && <StatusPill tone="ok">Mốc cơ sở</StatusPill>}
                </div>
              </td>
              <td><ShortId value={row.datasetId} label="mã lượt nộp" compact/></td>
              <td>{row.operatorName}</td>
              <td>{row.createdAt ? formatDateTime(row.createdAt) : '—'}</td>
              <td>
                <StatusPill tone={workTone(row.work.state)}>
                  {workLabels[row.work.state] ?? statusLabel(row.work.state)}
                </StatusPill>
              </td>
              <td>
                <div className="aiHubRowBtns">
                  <a className="aiHubPrimaryLink" href={workspaceHref(project, `dataset/${row.datasetId}/${row.work.workId}`)}>
                    <PlayCircle size={14} aria-hidden="true"/>Video &amp; 180°
                  </a>
                  <a className="secondary recordLink aiHubSubLink" href={workspaceHref(project, `dataset/${row.datasetId}`)}>
                    <Film size={14} aria-hidden="true"/>Chi tiết
                  </a>
                </div>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>}

      {rows.length > 0 && !filtered.length && <EmptyState title="Không tìm thấy lượt phân tích khớp bộ lọc.">
        Thử đổi bộ lọc trạng thái hoặc xóa từ khóa tìm kiếm.
      </EmptyState>}
    </div>

    <div className="aiHubFooterNote">
      <BrainCircuit size={15} aria-hidden="true"/>
      <span>Mẹo: Khi mở Video &amp; Lỗi AI, toàn bộ phát hiện được sắp tăng dần theo thời gian video và có thể bật chế độ bản đồ 180° để đối chiếu mặt đường.</span>
    </div>
  </section>;
}
