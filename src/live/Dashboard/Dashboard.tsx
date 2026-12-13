import {useMemo, useState} from 'react';
import {
  Activity, AlertTriangle, CalendarDays, FolderKanban, LayoutGrid, List, MapPin,
  MoreHorizontal, Plus, RefreshCw, Route, Search, ShieldCheck,
} from 'lucide-react';
import SegmentedControl from '@/components/arc/segmented-control/segmented-control';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '@/components/ui/dropdown-menu';
import {type Project} from '../core/schedule';
import {type Resource, useResource} from '../core/resource';
import {usePreviewConfig} from '../core/preview';
import {workspaceHref} from '../core/navigation';
import {isRestoringHistory} from '../core/scrollHistory';
import {cleanProjectCode, formatDateTime, formatDistance} from '../core/labels';
import {EmptyState, LoadingState, ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {ProjectRoutePreview} from '../shared/RecordPreview/ProjectRoutePreview';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {KpiCard, KpiStrip} from '../shared/KpiCard/KpiCard';
import {
  getOverviewLength, getOverviewOpenDefects, getOverviewWarranty, loadDashboardEvents, loadDashboardOverviews,
} from './dashboard.api';
import './Dashboard.scss';

type FilterKind = 'all' | 'defects' | 'warranty';
type ViewMode = 'list' | 'cards';
type DashboardQuery = {query: string; filter: FilterKind; view: ViewMode};
const emptyProjects: Project[] = [];

function ProjectShortcuts({project}: {project: Project}) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button type="button" className="supDashMenuBtn" aria-label={`Lối tắt dự án ${project.name}`}>
        <MoreHorizontal size={18} aria-hidden="true"/>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem asChild><a href={workspaceHref(project.projectId, 'geometry')}><MapPin size={15} aria-hidden="true"/>Bản đồ tuyến</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href={workspaceHref(project.projectId, 'approvals')}><ShieldCheck size={15} aria-hidden="true"/>Nghiệm thu</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href={workspaceHref(project.projectId)}><CalendarDays size={15} aria-hidden="true"/>Lịch giám sát</a></DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export default function Dashboard({projects = emptyProjects, projectState, queryString, onQueryChange, onRefresh}: {
  projects?: Project[];
  projectState: Resource<Project[]>;
  queryString: string;
  onQueryChange: (query: string) => void;
  onRefresh: () => void;
}) {
  const {capabilities} = usePreviewConfig();
  const [rev, setRev] = useState(0);
  const params = new URLSearchParams(queryString);
  const query = params.get('q') ?? '';
  const rawFilter = params.get('filter');
  const filter: FilterKind = rawFilter === 'defects' || rawFilter === 'warranty' ? rawFilter : 'all';
  const view: ViewMode = params.get('view') === 'cards' ? 'cards' : 'list';
  function updateQuery(changes: Partial<DashboardQuery>) {
    const next = {query, filter, view, ...changes};
    const search = new URLSearchParams();
    if (next.filter !== 'all') search.set('filter', next.filter);
    if (next.query) search.set('q', next.query);
    if (next.view !== 'list') search.set('view', next.view);
    onQueryChange(search.toString());
  }
  const key = projects.map(p => p.projectId).join(',') + '/' + rev;
  const overviewState = useResource(key, signal => loadDashboardOverviews(projects, signal));
  const activityState = useResource(key, signal => loadDashboardEvents(projects, signal));
  const overviews = overviewState.data?.overviews;
  const events = activityState.data?.events ?? [];
  const projectsLoading = !projectState.data && !projectState.error;
  const overviewsLoading = projectsLoading || (projects.length > 0 && !overviewState.data && !overviewState.error);
  const overviewFailure = Boolean(projectState.error || overviewState.error || overviewState.data?.failed);
  const loadingValue = <span className="supDashKpiSkeleton" aria-hidden="true"/>;
  const overviewHint = overviewsLoading ? 'Đang tải số liệu…' : overviewFailure ? 'Chưa tải được số liệu' : 'Chưa đủ số liệu';

  const enriched = useMemo(() => projects.map(p => {
    const ov = overviews?.get(p.projectId);
    const lengthMeters = getOverviewLength(ov);
    const openDefects = getOverviewOpenDefects(ov);
    const warranty = getOverviewWarranty(ov);
    const locality = ov?.locality ?? ov?.localityName ?? '';
    const pm = ov?.primaryProjectManagerName ?? p.primaryProjectManagerName ?? '';
    const code = cleanProjectCode(p.projectCode);
    return {project: p, overviewLoaded: Boolean(ov), lengthMeters, openDefects, warranty, locality, pm, code};
  }), [projects, overviews]);

  const metrics = useMemo(() => {
    let totalLength = 0;
    let openDefects = 0;
    let activeWarranties = 0;
    let expiringWarranties = 0;
    for (const item of enriched) {
      totalLength += item.lengthMeters;
      if (typeof item.openDefects === 'number') openDefects += item.openDefects;
      if (item.warranty?.active) activeWarranties += 1;
      if (item.warranty?.expiring) expiringWarranties += 1;
    }
    return {totalLength, openDefects, activeWarranties, expiringWarranties};
  }, [enriched]);
  const ready = !overviewsLoading && !projectState.error;
  const defectsReady = ready && enriched.every(item => item.openDefects !== null);
  const warrantiesReady = ready && enriched.every(item => item.warranty !== null);
  const lengthsReady = ready && enriched.every(item => item.overviewLoaded);
  const filterReady = filter === 'all' || (filter === 'defects' ? defectsReady : warrantiesReady);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enriched.filter(item => {
      if (filter === 'defects' && !(item.openDefects && item.openDefects > 0)) return false;
      if (filter === 'warranty' && !item.warranty?.active) return false;
      if (!q) return true;
      return `${item.project.name} ${item.code} ${item.locality} ${item.pm} ${item.project.projectId}`
        .toLowerCase().includes(q);
    });
  }, [enriched, filter, query]);

  const warrantyStateLabel = overviewsLoading ? 'Đang tải…' : 'Chưa có số liệu';

  return <section className="stack supDashboard" data-route-ready={String(!projectsLoading && !overviewsLoading)}>
    <PageHeader
      title="Tổng quan đa dự án"
      subtitle="Giám sát tiến độ tuyến đường, kỳ bảo hành, khiếm khuyết đang mở và hoạt động gần đây."
      actions={<>
        <button type="button" className="secondary" onClick={() => { setRev(v => v + 1); onRefresh(); }}>
          <RefreshCw size={15} aria-hidden="true"/>Làm mới
        </button>
        {capabilities.createProject && <a className="supDashCreateBtn" href="#/projects/new">
          <Plus size={16} aria-hidden="true"/>Tạo dự án mới
        </a>}
      </>}
    />

    <KpiStrip>
      <KpiCard
        label="Dự án đang quản lý"
        value={projectState.data ? projects.length.toLocaleString('vi-VN') : projectsLoading ? loadingValue : '—'}
        hint={projectsLoading ? 'Đang tải số liệu…' : projectState.error ? 'Chưa tải được danh sách' : 'Trong phạm vi giám sát'}
        icon={<FolderKanban size={18}/>}
        tone="default"
      />
      <KpiCard
        label="Tổng chiều dài tuyến"
        value={lengthsReady && metrics.totalLength > 0 ? formatDistance(metrics.totalLength) : overviewsLoading ? loadingValue : '—'}
        hint={!lengthsReady ? overviewHint : metrics.totalLength > 0 ? 'Tổng tim tuyến đã công bố' : 'Chưa có số liệu tim tuyến'}
        icon={<Route size={18}/>}
        tone="default"
      />
      <KpiCard
        label="Dự án đang bảo hành"
        value={warrantiesReady ? metrics.activeWarranties.toLocaleString('vi-VN') : overviewsLoading ? loadingValue : '—'}
        hint={!warrantiesReady ? overviewHint : metrics.expiringWarranties > 0 ? `${metrics.expiringWarranties} dự án sắp hết hạn` : 'Trong kỳ bảo hành'}
        icon={<ShieldCheck size={18}/>}
        tone={warrantiesReady && metrics.expiringWarranties > 0 ? 'wait' : 'default'}
      />
      <KpiCard
        label="Khiếm khuyết đang mở"
        value={defectsReady ? metrics.openDefects.toLocaleString('vi-VN') : overviewsLoading ? loadingValue : '—'}
        hint={!defectsReady ? overviewHint : metrics.openDefects > 0 ? 'Cần theo dõi & nghiệm thu' : 'Không có lỗi tồn đọng'}
        icon={<AlertTriangle size={18}/>}
        tone={defectsReady && metrics.openDefects > 0 ? 'issue' : 'default'}
      />
    </KpiStrip>

    <div className="supDashGrid">
      <div className="panel supDashProjects">
        <div className="supDashToolbar">
          <div className="supDashToolbarLeft">
            <h2>Danh sách dự án</h2>
            {projectState.data && filterReady && <span className="supDashCountPill">{filtered.length}/{projects.length}</span>}
          </div>
          <div className="supDashToolbarRight">
            <SegmentedControl
              value={filter}
              onValueChange={v => updateQuery({filter: v as FilterKind})}
              options={[
                {value: 'all', label: 'Tất cả'},
                {value: 'defects', label: 'Có lỗi mở'},
                {value: 'warranty', label: 'Đang bảo hành'},
              ]}
            />
            <div className="supDashViewToggle" role="group" aria-label="Kiểu hiển thị">
              <button type="button" className={view === 'list' ? 'isActive' : ''} aria-label="Xem dạng danh sách"
                aria-pressed={view === 'list'} onClick={() => updateQuery({view: 'list'})}><List size={15}/></button>
              <button type="button" className={view === 'cards' ? 'isActive' : ''} aria-label="Xem dạng lưới thẻ"
                aria-pressed={view === 'cards'} onClick={() => updateQuery({view: 'cards'})}><LayoutGrid size={15}/></button>
            </div>
          </div>
        </div>

        <div className="supDashSearchRow">
          <label className="supDashSearch inlineControl">
            <Search size={15} aria-hidden="true"/>
            <input
              type="search"
              value={query}
              onChange={e => updateQuery({query: e.target.value})}
              placeholder="Tìm theo tên, mã dự án, địa bàn hoặc quản lý dự án…"
              aria-label="Tìm dự án"
            />
          </label>
        </div>

        {!overviewsLoading && !filterReady && filtered.length > 0 && (
          <p role="status" className="supDashFilterNotice">Một số dự án chưa đủ số liệu để lọc. Dùng nút Làm mới để thử lại.</p>
        )}
        {(!projects.length && !projectState.data) ? <div className="supDashEmptyWrap">
          <ResourceState state={projectState} loading="Đang tải danh sách dự án…"/>
        </div> : !projects.length ? <div className="supDashEmptyWrap">
          <EmptyState title="Chưa có dự án trong phạm vi Giám sát.">
            {capabilities.createProject
              ? 'Dùng nút Tạo dự án mới ở góc trên bên phải để bắt đầu.'
              : 'Liên hệ quản trị viên để được phân công dự án.'}
          </EmptyState>
        </div> : (filter !== 'all' || isRestoringHistory()) && overviewsLoading ? <div className="supDashEmptyWrap">
          <LoadingState label={filter !== 'all' ? 'Đang tải số liệu để lọc dự án…' : 'Đang khôi phục danh sách dự án…'}/>
        </div> : !filtered.length && !filterReady ? <div className="supDashEmptyWrap">
          <EmptyState title="Chưa đủ số liệu để lọc dự án.">Dùng nút Làm mới để tải lại số liệu.</EmptyState>
        </div> : !filtered.length ? <div className="supDashEmptyWrap">
          <EmptyState title="Không tìm thấy dự án phù hợp bộ lọc.">
            <button type="button" className="secondary" onClick={() => updateQuery({query: '', filter: 'all'})}>Xóa bộ lọc</button>
          </EmptyState>
        </div> : view === 'list' ? (
          <div className="supDashList" role="list" aria-label="Danh sách dự án">
            {filtered.map(({project: p, lengthMeters, openDefects, warranty, locality, pm, code}) => (
              <article key={p.projectId} className="supDashRow" role="listitem" data-scroll-anchor={`project:${p.projectId}`}>
                <div className="supDashRowMain">
                  <div className="supDashRowTitleLine">
                    {code && <span className="supDashCodeBadge">{code}</span>}
                    <h3><a href={workspaceHref(p.projectId, 'project')} data-scroll-focus="true">{p.name}</a></h3>
                  </div>
                  <div className="supDashRowSub">
                    <ShortId value={p.projectId} label="mã dự án" compact/>
                    {locality && <span className="supDashMetaItem"><MapPin size={12} aria-hidden="true"/>{locality}</span>}
                    {pm && <span className="supDashMetaItem">Quản lý: {pm}</span>}
                  </div>
                </div>

                <div className="supDashRowMetrics">
                  <div className="supDashMetricCell">
                    <span>Chiều dài</span>
                    <strong>{lengthMeters > 0 ? formatDistance(lengthMeters) : '—'}</strong>
                  </div>
                  <div className="supDashMetricCell">
                    <span>Bảo hành</span>
                    {warranty ? <StatusPill tone={warranty.expiring ? 'wait' : warranty.active ? 'ok' : 'neutral'}>
                      {warranty.label}
                    </StatusPill> : <strong className="supDashMuted">{warrantyStateLabel}</strong>}
                  </div>
                  <div className="supDashMetricCell isCompact">
                    <span>Lỗi mở</span>
                    {typeof openDefects === 'number'
                      ? <StatusPill tone={openDefects > 0 ? 'issue' : 'ok'}>{openDefects > 0 ? `${openDefects} lỗi` : '0 lỗi'}</StatusPill>
                      : <strong className="supDashMuted">—</strong>}
                  </div>
                </div>

                <div className="supDashRowActions">
                  <ProjectShortcuts project={p}/>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="supDashCards">
            {filtered.map(({project: p, lengthMeters, openDefects, warranty, locality, pm, code}) => (
              <article key={p.projectId} className="supDashCard" data-scroll-anchor={`project:${p.projectId}`}>
                <header className="supDashCardHead">
                  <div className="supDashCardTopMeta">
                    {code && <span className="supDashCodeBadge">{code}</span>}
                    <ShortId value={p.projectId} label="mã dự án" compact/>
                  </div>
                  {typeof openDefects === 'number' && (
                    <StatusPill tone={openDefects > 0 ? 'issue' : 'ok'}>
                      {openDefects > 0 ? `${openDefects} lỗi mở` : 'Ổn định'}
                    </StatusPill>
                  )}
                </header>

                <h3 className="supDashCardTitle">
                  <a href={workspaceHref(p.projectId, 'project')} data-scroll-focus="true">{p.name}</a>
                </h3>
                {(locality || pm) && <p className="supDashCardSub">
                  {locality && <span><MapPin size={12} aria-hidden="true"/>{locality}</span>}
                  {pm && <span>Quản lý: {pm}</span>}
                </p>}

                <ProjectRoutePreview project={p.projectId} hasPublishedRoute={lengthMeters > 0}/>
                <div className="supDashCardStats">
                  <div>
                    <span>Chiều dài tuyến</span>
                    <strong>{lengthMeters > 0 ? formatDistance(lengthMeters) : '—'}</strong>
                  </div>
                  <div>
                    <span>Bảo hành</span>
                    <strong>{warranty?.label ?? warrantyStateLabel}</strong>
                  </div>
                </div>

                <footer className="supDashCardFoot">
                  <ProjectShortcuts project={p}/>
                </footer>
              </article>
            ))}
          </div>
        )}
      </div>

      <aside className="panel supDashTimeline" aria-label="Hoạt động gần đây">
        <header className="supDashTimelineHead">
          <h2><Activity size={16} aria-hidden="true"/>Hoạt động gần đây</h2>
          {events.length > 0 && <span className="supDashCountPill">{events.length}</span>}
        </header>
        {activityState.data?.incomplete && <p role="status" className="supDashMuted">Chưa tải được toàn bộ hoạt động gần đây.</p>}
        {projectsLoading || !activityState.data || projectState.error ? (
          <ResourceState state={projectState.data ? activityState : projectState} loading="Đang tải hoạt động gần đây…"/>
        ) : !events.length && !activityState.data.incomplete ? (
          <div className="supDashTimelineEmpty">
            <Activity size={20} aria-hidden="true"/>
            <p>Chưa ghi nhận hoạt động trong 30 ngày qua.</p>
          </div>
        ) : events.length > 0 && (
          <ol className="supDashEventList">
            {events.map(ev => (
              <li key={ev.id} data-scroll-anchor={`event:${ev.id}`}>
                <span className="supDashEventDot" aria-hidden="true"/>
                <a href={workspaceHref(ev.projectId, 'activity')} data-scroll-focus="true">
                  <span className="supDashEventProj">{ev.projectName}</span>
                  <strong className="supDashEventTitle">{ev.title}</strong>
                  {ev.occurredAt && <time>{formatDateTime(ev.occurredAt)}</time>}
                </a>
              </li>
            ))}
          </ol>
        )}
      </aside>
    </div>
  </section>;
}
