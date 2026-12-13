import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AlertTriangle, Map as MapIcon, MapPin, RefreshCw, Route, Search, ShieldAlert} from 'lucide-react';
import {cleanRouteName} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, LoadingState} from '../../shared/ResourceState/ResourceState';
import RouteMap from '../../shared/RouteMap/RouteMap';
import {
  segmentColors,
  validLine,
  type Line,
  type Segment,
  type WidthProfile,
} from '../../Geometry/geometry.api';
import {
  buildPmAlignmentQuery,
  createPmAlignmentRequestGuard,
  loadPmAlignmentSegmentSet,
  loadPmAlignmentSnapshot,
  parsePmAlignmentQuery,
  type ConfirmedGeometryDeps,
  type ConfirmedSegmentSetResult,
  type PmAlignmentReadResult,
  type WorkPackageCurrentRoute,
} from './pmAlignment.api';
import './PmAlignment.scss';
import {PmAlignmentExtensions} from './PmAlignmentExtensions';
import {PmDraftEditor} from './PmDraftEditor';

const NO_SEGMENTS: Segment[] = [];
const NO_WIDTH_PROFILE: WidthProfile[] = [];

const SUBMISSION_META: Record<string, {label: string; tone: 'neutral' | 'ok' | 'wait' | 'issue'}> = {
  DRAFT: {label: 'Bản nháp', tone: 'neutral'},
  SUBMITTED: {label: 'Chờ giám sát duyệt', tone: 'wait'},
  CONFIRMED: {label: 'Đã xác nhận', tone: 'ok'},
  REJECTED: {label: 'Đã trả về quản lý dự án', tone: 'issue'},
  CHANGES_REQUESTED: {label: 'Yêu cầu chỉnh sửa', tone: 'issue'},
};

type KeyedSnapshot = {
  key: string;
  value: PmAlignmentReadResult;
};

type KeyedSegmentSet = {
  key: string;
  value: ConfirmedSegmentSetResult;
};

function formatStation(meters: number | null): string {
  if (meters == null || !Number.isFinite(meters)) return '—';
  const rounded = Math.round(Math.abs(meters));
  return `${meters < 0 ? '−' : ''}Km ${Math.floor(rounded / 1000)}+${String(rounded % 1000).padStart(3, '0')}`;
}

function isRetryable(status: string): boolean {
  return status === 'unavailable' || status === 'error';
}

function routeDisplayTitle(route: Pick<WorkPackageCurrentRoute, 'code' | 'name'>): string {
  return cleanRouteName(route.name || route.code);
}

export type PmAlignmentProps = {
  projectId: string;
  queryString?: string;
  onQueryChange?: (query: string, push?: boolean) => void;
  deps?: ConfirmedGeometryDeps;
};

export function PmAlignment({
  projectId,
  queryString = '',
  onQueryChange,
  deps,
}: PmAlignmentProps) {
  const {capabilities} = usePreviewConfig();
  const draftQuery = useMemo(() => new URLSearchParams(queryString), [queryString]);
  const draftEditorOpen = draftQuery.get('author') === '1';
  const draftId = draftQuery.get('draft');
  const parsedQuery = useMemo(() => parsePmAlignmentQuery(queryString), [queryString]);
  const snapshotKey = `${projectId}|${parsedQuery.roadSectionId ?? ''}|${parsedQuery.routeVersionId ?? ''}`;

  const [snapshotRefresh, setSnapshotRefresh] = useState(0);
  const [segmentsRefresh, setSegmentsRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [keyedResult, setKeyedResult] = useState<KeyedSnapshot | null>(null);
  const [chosenSetId, setChosenSetId] = useState('');
  const [segQuery, setSegQuery] = useState('');
  const [segmentLoading, setSegmentLoading] = useState(false);
  const [keyedSegmentResult, setKeyedSegmentResult] = useState<KeyedSegmentSet | null>(null);

  const snapshotGuardRef = useRef(createPmAlignmentRequestGuard());
  const segmentGuardRef = useRef(createPmAlignmentRequestGuard());
  const segmentRetryBtnRef = useRef<HTMLButtonElement | null>(null);

  const selectedSegment = parsedQuery.segment ?? '';

  useEffect(() => {
    setChosenSetId('');
    setSegQuery('');
  }, [snapshotKey]);

  useEffect(() => {
    const signal = snapshotGuardRef.current.begin();
    setLoading(true);
    loadPmAlignmentSnapshot(projectId, signal, {
      roadSectionId: parsedQuery.roadSectionId,
      routeVersionId: parsedQuery.routeVersionId,
      deps,
    })
      .then((res) => {
        if (signal.aborted) return;
        setKeyedResult({key: snapshotKey, value: res});
        setLoading(false);
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof Error && error.name === 'AbortError') return;
        setKeyedResult({
          key: snapshotKey,
          value: {
            status: 'blocked',
            projectId,
            gate: {status: 'unavailable', message: 'Hệ thống tạm thời gián đoạn, chưa thể tải dữ liệu hình học.'},
            snapshot: null,
            draftView: null,
            confirmedView: null,
          },
        });
        setLoading(false);
      });

    return () => {
      snapshotGuardRef.current.cancel();
    };
  }, [projectId, parsedQuery.roadSectionId, parsedQuery.routeVersionId, snapshotKey, snapshotRefresh, deps]);

  const activeResult = keyedResult?.key === snapshotKey ? keyedResult.value : null;

  const resolvedView =
    activeResult?.status === 'ready' && activeResult.confirmedView.status === 'resolved'
      ? activeResult.confirmedView
      : null;

  const publishedSets = resolvedView?.segmentSetsState.status === 'ok' ? resolvedView.segmentSetsState.items : [];
  const activeSetId = chosenSetId && publishedSets.some((s) => s.id === chosenSetId)
    ? chosenSetId
    : (publishedSets[0]?.id ?? '');
  const segmentKey = activeSetId ? `${snapshotKey}|${activeSetId}` : '';

  const resolvedRoutePath =
    resolvedView && 'routePath' in resolvedView.canonicalState
      ? resolvedView.canonicalState.routePath
      : '';
  const resolvedCanonicalRoute =
    resolvedView && 'route' in resolvedView.canonicalState
      ? resolvedView.canonicalState.route
      : undefined;

  useEffect(() => {
    if (!resolvedView || !activeSetId || !resolvedRoutePath || !segmentKey) {
      segmentGuardRef.current.cancel();
      setSegmentLoading(false);
      return;
    }
    const signal = segmentGuardRef.current.begin();
    setSegmentLoading(true);
    loadPmAlignmentSegmentSet(
      projectId,
      resolvedView.target.roadSectionId,
      resolvedView.target.routeVersionId,
      resolvedRoutePath,
      activeSetId,
      signal,
      {
        canonicalRoute: resolvedCanonicalRoute,
        sourceDraftId: resolvedView.target.sourceDraftId,
        deps,
      },
    )
      .then((res) => {
        if (signal.aborted) return;
        setKeyedSegmentResult({key: segmentKey, value: res});
        setSegmentLoading(false);
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof Error && error.name === 'AbortError') return;
        setKeyedSegmentResult({
          key: segmentKey,
          value: {
            status: 'unavailable',
            segments: [],
            message: 'Hệ thống tạm thời gián đoạn, chưa thể tải dữ liệu bộ đoạn.',
            discardedPackage: false,
          },
        });
        setSegmentLoading(false);
      });

    return () => {
      segmentGuardRef.current.cancel();
    };
  }, [
    projectId,
    resolvedView?.target.roadSectionId,
    resolvedView?.target.routeVersionId,
    resolvedView?.target.sourceDraftId,
    resolvedRoutePath,
    resolvedCanonicalRoute,
    activeSetId,
    segmentKey,
    segmentsRefresh,
    deps,
  ]);

  const activeSegmentResult =
    segmentKey && keyedSegmentResult?.key === segmentKey ? keyedSegmentResult.value : null;

  const handleSelectRoute = useCallback(
    (route: Pick<WorkPackageCurrentRoute, 'roadSectionId' | 'routeVersionId'>) => {
      const nextQuery = buildPmAlignmentQuery(queryString, {
        roadSectionId: route.roadSectionId,
        routeVersionId: route.routeVersionId,
        clearRouteScoped: true,
      });
      onQueryChange?.(nextQuery, true);
    },
    [queryString, onQueryChange],
  );

  const handleClearRouteSelection = useCallback(() => {
    const nextQuery = buildPmAlignmentQuery(queryString, {
      roadSectionId: null,
      routeVersionId: null,
      clearRouteScoped: true,
    });
    onQueryChange?.(nextQuery, true);
  }, [queryString, onQueryChange]);

  const handleSelectSegment = useCallback(
    (segmentId: string) => {
      const next = segmentId === selectedSegment ? null : segmentId;
      const nextQuery = buildPmAlignmentQuery(queryString, {segment: next});
      onQueryChange?.(nextQuery, true);
    },
    [queryString, selectedSegment, onQueryChange],
  );

  const segments: Segment[] = activeSegmentResult?.status === 'ok' ? activeSegmentResult.segments : NO_SEGMENTS;
  const filteredSegments = useMemo(() => {
    const q = segQuery.trim().toLowerCase();
    if (!q) return segments;
    return segments.filter((seg) => {
      const label = `đoạn ${seg.sequence} ${formatStation(seg.startStationMeters)} ${formatStation(seg.endStationMeters)}`.toLowerCase();
      return label.includes(q);
    });
  }, [segments, segQuery]);

  const readyState: 'loading' | 'ready' = activeResult ? 'ready' : 'loading';
  const viewStatus = !activeResult
    ? 'loading'
    : activeResult.status === 'blocked'
      ? activeResult.gate.status === 'forbidden'
        ? 'forbidden'
        : 'error'
      : activeResult.confirmedView.status === 'resolved'
        ? activeResult.confirmedView.canonicalState.status === 'sample'
          ? 'sample'
          : activeResult.confirmedView.canonicalState.status === 'ok'
            ? 'official'
            : activeResult.confirmedView.canonicalState.status
        : activeResult.confirmedView.status;

  if (!activeResult) {
    return (
      <section
        className="pm-align"
        aria-label="Hình học tuyến PM"
        aria-busy={loading}
        data-pm-alignment-state={readyState}
        data-route-ready={readyState === 'ready'}
        data-pm-alignment-status={viewStatus}
      >
        <LoadingState label="Đang xác minh gói công việc và tải hình học tuyến…" />
      </section>
    );
  }

  if (activeResult.status === 'blocked') {
    const isForbidden = activeResult.gate.status === 'forbidden';
    return (
      <section
        className="pm-align"
        aria-label="Hình học tuyến PM"
        aria-busy={loading}
        data-pm-alignment-state={readyState}
        data-route-ready={readyState === 'ready'}
        data-pm-alignment-status={viewStatus}
      >
        <div
          className={`pm-align-gate-card ${isForbidden ? 'pm-align-gate-card--forbidden' : 'pm-align-gate-card--error'}`}
          role="alert"
        >
          <div className="pm-align-gate-card__icon">
            {isForbidden ? <ShieldAlert size={22} aria-hidden="true" /> : <AlertTriangle size={22} aria-hidden="true" />}
          </div>
          <div className="pm-align-gate-card__body">
            <h2 className="pm-align-gate-card__title">
              {isForbidden ? 'Không có quyền truy cập hình học dự án' : 'Chưa thể xác minh gói công việc'}
            </h2>
            <p className="pm-align-gate-card__text">{activeResult.gate.message}</p>
            {isRetryable(activeResult.gate.status) && (
              <button
                type="button"
                className="pm-align-btn pm-align-btn--primary"
                onClick={() => setSnapshotRefresh((v) => v + 1)}
              >
                <RefreshCw size={15} aria-hidden="true" />
                Thử lại
              </button>
            )}
          </div>
        </div>
      </section>
    );
  }

  const {draftView, confirmedView, snapshot} = activeResult;
  const canOpenDraftEditor = capabilities.editRoadGeometryDrafts === true && !!onQueryChange
    && activeResult.gate.workPackage.status?.toLowerCase() !== 'closed';
  const rawSubmissionStatus =
    draftView.submissionState.status === 'ok' ? draftView.submissionState.submission.status.toUpperCase() : null;
  const submissionMeta = rawSubmissionStatus
    ? (SUBMISSION_META[rawSubmissionStatus] ?? {label: 'Đang xử lý', tone: 'neutral' as const})
    : null;
  const draftRecord = draftView.draftState.status === 'ok' ? draftView.draftState.draft : null;

  const mapLine: Line | undefined =
    resolvedView &&
    (resolvedView.canonicalState.status === 'ok' || resolvedView.canonicalState.status === 'sample') &&
    validLine(resolvedView.canonicalState.line)
      ? resolvedView.canonicalState.line
      : undefined;

  const mapWidthProfile: WidthProfile[] =
    resolvedView &&
    (resolvedView.canonicalState.status === 'ok' || resolvedView.canonicalState.status === 'sample')
      ? resolvedView.canonicalState.widthProfile
      : NO_WIDTH_PROFILE;

  return (
    <section
      className="pm-align"
      aria-label="Hình học tuyến PM"
      aria-busy={loading}
      data-pm-alignment-state={readyState}
      data-route-ready={readyState === 'ready'}
      data-pm-alignment-status={viewStatus}
    >
      <header className="pm-align-header">
        <div className="pm-align-header__title-group">
          <h1 className="pm-align-header__title">
            <Route size={18} aria-hidden="true" />
            Hình học tuyến{canOpenDraftEditor ? '' : ' (Chỉ đọc)'}
          </h1>
          <span className="pm-align-header__project">{activeResult.gate.workPackage.name}</span>
        </div>

        <div className="pm-align-header__meta">
          {submissionMeta && (
            <StatusPill tone={submissionMeta.tone}>
              {`Bản trình: ${submissionMeta.label}`}
            </StatusPill>
          )}
          {draftRecord && <ShortId value={draftRecord.id} label="mã bản nháp" />}
          {canOpenDraftEditor && (
            <button type="button" className="pm-align-btn pm-align-btn--primary" aria-expanded={draftEditorOpen}
              onClick={() => {
                const next = new URLSearchParams(queryString);
                if (draftEditorOpen) next.delete('author');
                else next.set('author', '1');
                onQueryChange(next.toString(), true);
              }}>
              {draftEditorOpen ? 'Đóng bản nháp' : 'Mở bản nháp'}
            </button>
          )}
          <button
            type="button"
            className="pm-align-btn pm-align-btn--ghost"
            onClick={() => setSnapshotRefresh((v) => v + 1)}
            aria-label="Tải lại dữ liệu hình học"
          >
            <RefreshCw size={15} aria-hidden="true" />
            Làm mới
          </button>
        </div>
      </header>

      {canOpenDraftEditor && draftEditorOpen && (
        <PmDraftEditor projectId={projectId} draftId={draftId}
          engineeringSrid={activeResult.gate.workPackage.engineeringUtmSrid}
          canPreview={capabilities.decideRoadGeometry === true}
          onSaved={id => {
            const next = new URLSearchParams(queryString);
            next.set('draft', id);
            onQueryChange(next.toString());
          }}/>
      )}

      {snapshot.currentRoutes.length > 1 && (
        <nav className="pm-align-route-bar" aria-label="Chọn tuyến hiện hành">
          <span className="pm-align-route-bar__label">Tuyến hiện hành:</span>
          <div className="pm-align-route-bar__list">
            {snapshot.currentRoutes.map((route) => {
              const isActive =
                resolvedView?.target.roadSectionId === route.roadSectionId &&
                resolvedView?.target.routeVersionId === route.routeVersionId;
              return (
                <button
                  key={`${route.roadSectionId}:${route.routeVersionId}`}
                  type="button"
                  className={`pm-align-chip ${isActive ? 'pm-align-chip--active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => handleSelectRoute(route)}
                >
                  {routeDisplayTitle(route)}
                  {route.versionNo != null ? ` · v${route.versionNo}` : ''}
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {confirmedView.status === 'empty' && (
        <div className="pm-align-state-panel">
          <EmptyState title="Chưa có tuyến đã xác nhận">
            {confirmedView.message || 'Dự án hiện chưa có hồ sơ tuyến đã xác nhận để hiển thị trên bản đồ.'}
          </EmptyState>
        </div>
      )}

      {confirmedView.status === 'preserved_available' && (
        <div className="pm-align-state-panel pm-align-preserved" role="status">
          <div className="pm-align-preserved__header">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <h2 className="pm-align-preserved__title">Bảo toàn tuyến đã xác nhận hiện hành</h2>
              <p className="pm-align-preserved__desc">{confirmedView.message}</p>
            </div>
          </div>
          <div className="pm-align-preserved__actions">
            {confirmedView.selectableRoutes.map((route) => (
              <button
                key={`${route.roadSectionId}:${route.routeVersionId}`}
                type="button"
                className="pm-align-btn pm-align-btn--primary"
                onClick={() => handleSelectRoute(route)}
              >
                <MapIcon size={15} aria-hidden="true" />
                Mở tuyến đã xác nhận: {routeDisplayTitle(route)}
                {route.versionNo != null ? ` (v${route.versionNo})` : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      {confirmedView.status === 'selection_required' && (
        <div className="pm-align-state-panel pm-align-preserved">
          <h2 className="pm-align-preserved__title">Chọn tuyến đã xác nhận để xem</h2>
          <p className="pm-align-preserved__desc">
            Dự án có nhiều tuyến hiện hành. Hãy chọn một tuyến cụ thể để tải hình học và bộ đoạn.
          </p>
          <div className="pm-align-preserved__actions">
            {confirmedView.options.map((route) => (
              <button
                key={`${route.roadSectionId}:${route.routeVersionId}`}
                type="button"
                className="pm-align-btn pm-align-btn--primary"
                onClick={() => handleSelectRoute(route)}
              >
                <MapIcon size={15} aria-hidden="true" />
                {routeDisplayTitle(route)}
                {route.versionNo != null ? ` (v${route.versionNo})` : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      {(confirmedView.status === 'reference_error' ||
        confirmedView.status === 'conflict' ||
        confirmedView.status === 'unverified' ||
        confirmedView.status === 'invalid') && (
        <div className="pm-align-gate-card pm-align-gate-card--error" role="alert">
          <div className="pm-align-gate-card__icon">
            <AlertTriangle size={20} aria-hidden="true" />
          </div>
          <div className="pm-align-gate-card__body">
            <h2 className="pm-align-gate-card__title">Chưa thể hiển thị tuyến đã chọn</h2>
            <p className="pm-align-gate-card__text">{confirmedView.message}</p>
            <div className="pm-align-preserved__actions">
              {(parsedQuery.roadSectionId || parsedQuery.routeVersionId) && (
                <button
                  type="button"
                  className="pm-align-btn pm-align-btn--ghost"
                  onClick={handleClearRouteSelection}
                >
                  Đặt lại lựa chọn tuyến
                </button>
              )}
              <button
                type="button"
                className="pm-align-btn pm-align-btn--primary"
                onClick={() => setSnapshotRefresh((v) => v + 1)}
              >
                <RefreshCw size={15} aria-hidden="true" />
                Thử lại
              </button>
            </div>
          </div>
        </div>
      )}

      {resolvedView && (
        <div className="pm-align-workspace">
          <div className="pm-align-main">
            {resolvedView.isSampleOnly && (
              <div className="pm-align-sample-banner" role="status">
                <AlertTriangle size={18} aria-hidden="true" />
                <div>
                  <strong>Khu vực dữ liệu mẫu · Không phải tuyến chính thức</strong>
                  <p>
                    Hình học minh họa có hệ tọa độ chưa xác thực. Chỉ dùng để đối chiếu trực quan, không dùng làm chứng cứ nghiệp vụ.
                  </p>
                </div>
              </div>
            )}

            <div className={`pm-align-map-shell ${resolvedView.isSampleOnly ? 'pm-align-map-shell--sample' : ''}`}>
              {resolvedView.canonicalState.status === 'ok' || resolvedView.canonicalState.status === 'sample' ? (
                mapLine ? (
                  <RouteMap
                    line={mapLine}
                    segments={segments}
                    widthProfile={mapWidthProfile}
                    selected={selectedSegment}
                    onSelect={handleSelectSegment}
                    project={projectId}
                    hasExternalSegmentPicker={segments.length > 0}
                  />
                ) : (
                  <div className="pm-align-map-empty">
                    <EmptyState title="Chưa có đường tim tuyến hợp lệ">
                      Bản ghi hình học không có đủ tọa độ để dựng bản đồ.
                    </EmptyState>
                  </div>
                )
              ) : resolvedView.canonicalState.status === 'missing_wgs84' ? (
                <div className="pm-align-map-empty">
                  <EmptyState title="Tuyến đã xác nhận chưa có tọa độ bản đồ">
                    Dữ liệu hiện có tim tuyến theo hệ mét. Cần tọa độ WGS84 để hiển thị trên bản đồ.
                  </EmptyState>
                </div>
              ) : (
                <div className="pm-align-map-empty" role="alert">
                  <AlertTriangle size={20} aria-hidden="true" />
                  <p>
                    {'message' in resolvedView.canonicalState
                      ? resolvedView.canonicalState.message
                      : 'Chưa thể tải hình học tuyến.'}
                  </p>
                  {isRetryable(resolvedView.canonicalState.status) && (
                    <button
                      type="button"
                      className="pm-align-btn pm-align-btn--primary"
                      onClick={() => setSnapshotRefresh((v) => v + 1)}
                    >
                      <RefreshCw size={15} aria-hidden="true" />
                      Thử lại
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          <aside className="pm-align-aside" aria-label="Danh sách phân đoạn tuyến">
            <div className="pm-align-aside__head">
              <h2 className="pm-align-aside__title">
                <MapPin size={16} aria-hidden="true" />
                Phân đoạn tuyến
              </h2>
              <span className="pm-align-aside__count">{segments.length} đoạn</span>
            </div>

            {publishedSets.length > 1 && (
              <label className="pm-align-set-picker">
                <span>Bộ đoạn đã công bố</span>
                <select
                  value={activeSetId}
                  onChange={(e) => setChosenSetId(e.target.value)}
                >
                  {publishedSets.map((set, idx) => (
                    <option key={set.id} value={set.id}>
                      Bộ đoạn #{idx + 1} ({set.id.slice(0, 4)})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {resolvedView.segmentSetsState.status !== 'ok' && resolvedView.segmentSetsState.status !== 'idle' && (
              <div className="pm-align-local-error" role="alert">
                <p>{resolvedView.segmentSetsState.message}</p>
                {isRetryable(resolvedView.segmentSetsState.status) && (
                  <button
                    type="button"
                    className="pm-align-btn pm-align-btn--ghost"
                    onClick={() => setSnapshotRefresh((v) => v + 1)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Thử lại danh sách bộ đoạn
                  </button>
                )}
              </div>
            )}

            {activeSegmentResult && activeSegmentResult.status !== 'ok' && (
              <div className="pm-align-local-error" role="alert">
                <p>{activeSegmentResult.message}</p>
                {isRetryable(activeSegmentResult.status) && (
                  <button
                    ref={segmentRetryBtnRef}
                    type="button"
                    className="pm-align-btn pm-align-btn--primary"
                    onClick={() => setSegmentsRefresh((v) => v + 1)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    Thử lại tải phân đoạn
                  </button>
                )}
              </div>
            )}

            {segments.length > 0 && (
              <div className="pm-align-search">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  value={segQuery}
                  onChange={(e) => setSegQuery(e.target.value)}
                  placeholder="Tìm theo số đoạn hoặc lý trình…"
                  aria-label="Tìm phân đoạn tuyến"
                />
              </div>
            )}

            {segmentLoading && !activeSegmentResult ? (
              <LoadingState label="Đang tải phân đoạn…" />
            ) : filteredSegments.length === 0 ? (
              <p className="pm-align-aside__empty">
                {segments.length === 0
                  ? 'Tuyến hiện chưa có bộ đoạn đã công bố.'
                  : 'Không tìm thấy đoạn phù hợp với từ khóa.'}
              </p>
            ) : (
              <ul className="pm-align-seg-list">
                {filteredSegments.map((seg, idx) => {
                  const active = seg.id === selectedSegment;
                  const swatch = segmentColors[idx % segmentColors.length];
                  return (
                    <li key={seg.id}>
                      <button
                        type="button"
                        className={`pm-align-seg-item ${active ? 'pm-align-seg-item--active' : ''}`}
                        aria-pressed={active}
                        onClick={() => handleSelectSegment(seg.id)}
                      >
                        <span className="pm-align-seg-item__dot" style={{backgroundColor: swatch}} aria-hidden="true" />
                        <span className="pm-align-seg-item__main">
                          <span className="pm-align-seg-item__name">Đoạn {seg.sequence}</span>
                          <span className="pm-align-seg-item__station">
                            {formatStation(seg.startStationMeters)} → {formatStation(seg.endStationMeters)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        </div>
      )}

      <PmAlignmentExtensions
        projectId={projectId}
        roadSections={activeResult.gate.workPackage.roadSections}
        activeRoadSectionId={resolvedView?.target.roadSectionId}
        activeRouteVersionId={resolvedView?.target.routeVersionId}
        activeSegmentSetId={activeSetId || undefined}
        publishedSegmentSets={publishedSets}
        isProjectClosed={activeResult.gate.workPackage.status?.toLowerCase() === 'closed'}
        onGeometryMutated={() => setSnapshotRefresh((v) => v + 1)}
      />
    </section>
  );
}

export default PmAlignment;
