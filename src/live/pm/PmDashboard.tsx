import {useMemo} from 'react';
import {
  AlertTriangle,
  FolderKanban,
  LayoutGrid,
  List,
  MapPin,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
} from 'lucide-react';
import SegmentedControl from '@/components/arc/segmented-control/segmented-control';
import type {Resource} from '../core/resource';
import {cleanProjectCode, formatDistance} from '../core/labels';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {pmProjectAlignmentHash, pmProjectReportsHash, pmProjectSurveysHash} from './pmNavigation';
import {KpiCard, KpiStrip} from '../shared/KpiCard/KpiCard';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {EmptyState, LoadingState, ResourceState} from '../shared/ResourceState/ResourceState';
import {
  getPmOverviewLength,
  getPmOverviewOpenDefects,
  getPmOverviewWarranty,
  normalizeVietnameseSearch,
} from './pmProjects.api';
import type {
  PmDashboardFilter,
  PmDashboardView,
  PmEnrichedProject,
  PmProjectOverview,
  PmProjectSummary,
} from './pmProjects.types';
import './PmDashboard.scss';

const EMPTY_PROJECTS: PmProjectSummary[] = [];
const NO_DATA_LABEL = 'Chưa có dữ liệu';

type DashboardQuery = {
  query: string;
  filter: PmDashboardFilter;
  view: PmDashboardView;
};

function parseDashboardQuery(queryString: string): DashboardQuery {
  const params = new URLSearchParams(queryString);
  const query = params.get('q') ?? '';
  const rawFilter = params.get('filter');
  const filter: PmDashboardFilter =
    rawFilter === 'defects' || rawFilter === 'warranty' ? rawFilter : 'all';
  const view: PmDashboardView = params.get('view') === 'cards' ? 'cards' : 'list';
  return {query, filter, view};
}

function serializeDashboardQuery(next: DashboardQuery): string {
  const params = new URLSearchParams();
  if (next.filter !== 'all') params.set('filter', next.filter);
  if (next.query.trim()) params.set('q', next.query);
  if (next.view !== 'list') params.set('view', next.view);
  return params.toString();
}

export default function PmDashboard({
  mode,
  queryString,
  onQueryChange,
  projectsState,
  overviewState,
}: {
  mode: 'dashboard' | 'projects' | 'alignment' | 'reports' | 'surveys';
  queryString: string;
  onQueryChange: (nextQuery: string) => void;
  projectsState: Resource<PmProjectSummary[]>;
  overviewState: Resource<{overviews: Map<string, PmProjectOverview>; failed: boolean}>;
}) {
  const {query, filter, view} = parseDashboardQuery(queryString);

  function updateQuery(changes: Partial<DashboardQuery>) {
    const next: DashboardQuery = {query, filter, view, ...changes};
    onQueryChange(serializeDashboardQuery(next));
  }

  const projects = projectsState.data ?? EMPTY_PROJECTS;

  const projectsLoading = !projectsState.data && !projectsState.error;
  const overviewsLoading =
    projectsLoading || (projects.length > 0 && !overviewState.data && !overviewState.error);
  const overviewFailure = Boolean(
    projectsState.error || overviewState.error || overviewState.data?.failed,
  );
  const overviews = overviewState.data?.overviews;

  const enriched: PmEnrichedProject[] = useMemo(
    () =>
      projects.map(project => {
        const ov = overviews?.get(project.projectId);
        return {
          project,
          code: cleanProjectCode(project.projectCode),
          locality: ov?.locality ?? ov?.localityName ?? '',
          pmName: ov?.primaryProjectManagerName ?? project.primaryProjectManagerName ?? '',
          lengthMeters: getPmOverviewLength(ov),
          openDefects: getPmOverviewOpenDefects(ov),
          warranty: getPmOverviewWarranty(ov),
        };
      }),
    [projects, overviews],
  );

  const ready = !overviewsLoading && !projectsState.error;
  const hasProjects = projects.length > 0;
  const projectsWithLength = enriched.filter(item => item.lengthMeters !== null && item.lengthMeters > 0).length;
  const lengthsReady = ready && hasProjects && projectsWithLength > 0;
  const warrantiesReady = ready && hasProjects && enriched.some(item => item.warranty !== null);
  const defectsReady = ready && hasProjects && enriched.some(item => item.openDefects !== null);

  const metrics = useMemo(() => {
    let totalLength = 0;
    let activeWarranties = 0;
    let expiringWarranties = 0;
    let openDefects = 0;
    for (const item of enriched) {
      if (item.lengthMeters !== null) totalLength += item.lengthMeters;
      if (item.warranty?.active) activeWarranties += 1;
      if (item.warranty?.expiring) expiringWarranties += 1;
      if (item.openDefects !== null) openDefects += item.openDefects;
    }
    return {totalLength, activeWarranties, expiringWarranties, openDefects};
  }, [enriched]);

  const filterReady =
    filter === 'all' ||
    (filter === 'defects' ? defectsReady : warrantiesReady);

  const filtered = useMemo(() => {
    const needle = normalizeVietnameseSearch(query);
    return enriched.filter(item => {
      if (filter === 'defects' && !(item.openDefects !== null && item.openDefects > 0)) {
        return false;
      }
      if (filter === 'warranty' && !item.warranty?.active) {
        return false;
      }
      if (!needle) return true;
      const haystack = normalizeVietnameseSearch(
        `${item.project.name} ${item.code} ${item.locality} ${item.pmName} ${item.project.projectId}`,
      );
      return haystack.includes(needle);
    });
  }, [enriched, filter, query]);

  const loadingValue = <span className="pmDashKpiSkeleton" aria-hidden="true"/>;
  const overviewHint = overviewsLoading
    ? 'Đang tải số liệu…'
    : overviewFailure
      ? 'Chưa tải được đầy đủ số liệu'
      : undefined;

  const isDashboard = mode === 'dashboard';
  const content = {
    dashboard: ['Tổng quan Quản lý dự án', 'Theo dõi các dự án được giao, tiến độ bảo hành và tình trạng khiếm khuyết.'],
    projects: ['Danh sách dự án', 'Tìm kiếm, lọc và mở hồ sơ các dự án thuộc phạm vi quản lý của bạn.'],
    alignment: ['Hình học tuyến', 'Chọn dự án để xem tim tuyến và bộ đoạn.'],
    reports: ['Báo cáo dự án', 'Chọn dự án để xem chỉ số, đối chiếu hồ sơ và tải tệp xuất.'],
    surveys: ['Khảo sát', 'Chọn dự án để xem nhiệm vụ và kế hoạch khảo sát.'],
  };
  const [pageTitle, pageSubtitle] = content[mode];
  const projectHref = (projectId: string) => {
    if (mode === 'alignment') return pmProjectAlignmentHash(projectId);
    if (mode === 'reports') return pmProjectReportsHash(projectId);
    if (mode === 'surveys') return pmProjectSurveysHash(projectId);
    return `#/pm/projects/${encodeURIComponent(projectId)}`;
  };

  return (
    <section
      className="stack pmDashboard"
      data-route-ready={String(!projectsLoading && !overviewsLoading)}
    >
      <PageHeader
        title={pageTitle}
        subtitle={pageSubtitle}
        actions={
          <button
            type="button"
            className="secondary"
            onClick={() => projectsState.retry()}
          >
            <RefreshCw size={15} aria-hidden="true"/>
            Làm mới
          </button>
        }
      />

      {isDashboard && (
        <KpiStrip>
          <KpiCard
            label="Dự án được giao"
            value={
              projectsState.data
                ? projects.length.toLocaleString('vi-VN')
                : projectsLoading
                  ? loadingValue
                  : NO_DATA_LABEL
            }
            hint={
              projectsLoading
                ? 'Đang tải danh sách…'
                : projectsState.error
                  ? 'Chưa tải được danh sách'
                  : 'Trong phạm vi quản lý'
            }
            icon={<FolderKanban size={18}/>}
            tone="default"
          />
          <KpiCard
            label="Tổng chiều dài tuyến"
            value={
              lengthsReady
                ? formatDistance(metrics.totalLength)
                : overviewsLoading
                  ? loadingValue
                  : '0 km'
            }
            hint={
              lengthsReady
                ? `${projectsWithLength}/${projects.length} dự án đã có tim tuyến`
                : overviewHint ?? 'Chưa có tim tuyến xác nhận'
            }
            icon={<Route size={18}/>}
            tone="default"
          />
          <KpiCard
            label="Dự án đang bảo hành"
            value={
              warrantiesReady
                ? metrics.activeWarranties.toLocaleString('vi-VN')
                : overviewsLoading
                  ? loadingValue
                  : NO_DATA_LABEL
            }
            hint={
              !warrantiesReady
                ? overviewHint
                : metrics.expiringWarranties > 0
                  ? `${metrics.expiringWarranties.toLocaleString('vi-VN')} dự án sắp hết hạn`
                  : 'Trong kỳ bảo hành'
            }
            icon={<ShieldCheck size={18}/>}
            tone={warrantiesReady && metrics.expiringWarranties > 0 ? 'wait' : 'default'}
          />
          <KpiCard
            label="Khiếm khuyết đang mở"
            value={
              defectsReady
                ? metrics.openDefects.toLocaleString('vi-VN')
                : overviewsLoading
                  ? loadingValue
                  : NO_DATA_LABEL
            }
            hint={
              !defectsReady
                ? overviewHint
                : metrics.openDefects > 0
                  ? 'Cần theo dõi & xử lý'
                  : 'Không có lỗi tồn đọng'
            }
            icon={<AlertTriangle size={18}/>}
            tone={defectsReady && metrics.openDefects > 0 ? 'issue' : 'default'}
          />
        </KpiStrip>
      )}

      <div className="panel pmDashProjects">
        <div className="pmDashToolbar">
          <div className="pmDashToolbarLeft">
            <h2>Danh sách dự án</h2>
            {projectsState.data && (
              <span className="pmDashCountPill">
                {filtered.length.toLocaleString('vi-VN')}/{projects.length.toLocaleString('vi-VN')}
              </span>
            )}
          </div>
          <div className="pmDashToolbarRight">
            <SegmentedControl
              value={filter}
              onValueChange={v => updateQuery({filter: v as PmDashboardFilter})}
              options={[
                {value: 'all', label: 'Tất cả'},
                {value: 'defects', label: 'Có lỗi mở'},
                {value: 'warranty', label: 'Đang bảo hành'},
              ]}
            />
            <div className="pmDashViewToggle" role="group" aria-label="Kiểu hiển thị">
              <button
                type="button"
                className={view === 'list' ? 'isActive' : ''}
                aria-label="Xem dạng danh sách"
                aria-pressed={view === 'list'}
                onClick={() => updateQuery({view: 'list'})}
              >
                <List size={15} aria-hidden="true"/>
              </button>
              <button
                type="button"
                className={view === 'cards' ? 'isActive' : ''}
                aria-label="Xem dạng lưới thẻ"
                aria-pressed={view === 'cards'}
                onClick={() => updateQuery({view: 'cards'})}
              >
                <LayoutGrid size={15} aria-hidden="true"/>
              </button>
            </div>
          </div>
        </div>

        <div className="pmDashSearchRow">
          <label className="pmDashSearch inlineControl">
            <Search size={15} aria-hidden="true"/>
            <input
              type="search"
              value={query}
              onChange={e => updateQuery({query: e.target.value})}
              placeholder="Tìm theo tên, mã dự án hoặc địa bàn…"
              aria-label="Tìm dự án"
            />
          </label>
        </div>

        {!overviewsLoading && !filterReady && filtered.length > 0 && (
          <p role="status" className="pmDashNotice">
            Một số dự án chưa đủ số liệu tổng quan để lọc đầy đủ.
          </p>
        )}

        {!projects.length && !projectsState.data ? (
          <div className="pmDashStateWrap">
            <ResourceState state={projectsState} loading="Đang tải danh sách dự án…"/>
          </div>
        ) : !projects.length ? (
          <div className="pmDashStateWrap">
            <EmptyState title="Chưa có dự án trong phạm vi quản lý của bạn.">
              Liên hệ Giám sát viên để được phân công dự án.
            </EmptyState>
          </div>
        ) : filter !== 'all' && overviewsLoading ? (
          <div className="pmDashStateWrap">
            <LoadingState label="Đang tải số liệu để lọc dự án…"/>
          </div>
        ) : !filtered.length && !filterReady ? (
          <div className="pmDashStateWrap">
            <EmptyState title="Chưa đủ số liệu để lọc dự án.">
              <button
                type="button"
                className="secondary"
                onClick={() => updateQuery({query: '', filter: 'all'})}
              >
                Xóa bộ lọc
              </button>
            </EmptyState>
          </div>
        ) : !filtered.length ? (
          <div className="pmDashStateWrap">
            <EmptyState title="Không tìm thấy dự án phù hợp bộ lọc.">
              <button
                type="button"
                className="secondary"
                onClick={() => updateQuery({query: '', filter: 'all'})}
              >
                Xóa bộ lọc
              </button>
            </EmptyState>
          </div>
        ) : view === 'list' ? (
          <div className="pmDashList" role="list" aria-label="Danh sách dự án">
            {filtered.map(({project, code, locality, pmName, lengthMeters, openDefects, warranty}) => {
              const detailHref = projectHref(project.projectId);
              return (
                <article
                  key={project.projectId}
                  className="pmDashRow"
                  role="listitem"
                  data-scroll-anchor={`project:${project.projectId}`}
                >
                  <div className="pmDashRowMain">
                    <div className="pmDashRowTitleLine">
                      {code && <span className="pmDashCodeBadge">{code}</span>}
                      <h3>
                        <a href={detailHref} data-scroll-focus="true">
                          {project.name}
                        </a>
                      </h3>
                    </div>
                    <div className="pmDashRowSub">
                      <ShortId value={project.projectId} label="mã dự án" compact/>
                      {locality && (
                        <span className="pmDashMetaItem">
                          <MapPin size={12} aria-hidden="true"/>
                          {locality}
                        </span>
                      )}
                      {pmName && <span className="pmDashMetaItem">Quản lý: {pmName}</span>}
                    </div>
                  </div>

                  <div className="pmDashRowMetrics">
                    <div className="pmDashMetricCell">
                      <span>Chiều dài</span>
                      <strong>
                        {lengthMeters !== null ? formatDistance(lengthMeters) : NO_DATA_LABEL}
                      </strong>
                    </div>
                    <div className="pmDashMetricCell pmDashWarrantyMetric">
                      <span>Bảo hành</span>
                      {warranty ? (
                        <StatusPill tone={warranty.expiring ? 'wait' : warranty.active ? 'ok' : 'neutral'}>
                          {warranty.label}
                        </StatusPill>
                      ) : (
                        <strong className="pmDashMuted">
                          {overviewsLoading ? 'Đang tải…' : NO_DATA_LABEL}
                        </strong>
                      )}
                    </div>
                    <div className="pmDashMetricCell isCompact">
                      <span>Lỗi mở</span>
                      {openDefects !== null ? (
                        <StatusPill tone={openDefects > 0 ? 'issue' : 'ok'}>
                          {`${openDefects.toLocaleString('vi-VN')} lỗi`}
                        </StatusPill>
                      ) : (
                        <strong className="pmDashMuted">
                          {overviewsLoading ? 'Đang tải…' : NO_DATA_LABEL}
                        </strong>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="pmDashCards" role="list" aria-label="Danh sách dự án">
            {filtered.map(({project, code, locality, pmName, lengthMeters, openDefects, warranty}) => {
              const detailHref = projectHref(project.projectId);
              return (
                <article
                  key={project.projectId}
                  className="pmDashCard"
                  role="listitem"
                  data-scroll-anchor={`project:${project.projectId}`}
                >
                  <header className="pmDashCardHead">
                    <div className="pmDashCardTopMeta">
                      {code && <span className="pmDashCodeBadge">{code}</span>}
                      <ShortId value={project.projectId} label="mã dự án" compact/>
                    </div>
                    {openDefects !== null ? (
                      <StatusPill tone={openDefects > 0 ? 'issue' : 'ok'}>
                        {openDefects > 0 ? `${openDefects.toLocaleString('vi-VN')} lỗi mở` : 'Ổn định'}
                      </StatusPill>
                    ) : (
                      <span className="pmDashMuted">{NO_DATA_LABEL}</span>
                    )}
                  </header>

                  <h3 className="pmDashCardTitle">
                    <a href={detailHref} data-scroll-focus="true">
                      {project.name}
                    </a>
                  </h3>

                  {(locality || pmName) && (
                    <p className="pmDashCardSub">
                      {locality && (
                        <span>
                          <MapPin size={12} aria-hidden="true"/>
                          {locality}
                        </span>
                      )}
                      {pmName && <span>Quản lý: {pmName}</span>}
                    </p>
                  )}

                  <div className="pmDashCardStats">
                    <div>
                      <span>Chiều dài tuyến</span>
                      <strong>
                        {lengthMeters !== null ? formatDistance(lengthMeters) : NO_DATA_LABEL}
                      </strong>
                    </div>
                    <div>
                      <span>Bảo hành</span>
                      <strong>{warranty?.label ?? NO_DATA_LABEL}</strong>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
