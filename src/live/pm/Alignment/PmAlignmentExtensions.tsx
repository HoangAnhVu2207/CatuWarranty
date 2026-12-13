import {useCallback, useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  GitBranch,
  Layers,
  Map as MapIcon,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import {ApiError} from '../../core/http';
import {cleanRouteName, formatDateTime} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import type {WorkPackageRoadSection} from '../../Project/Project.api';
import {formatShortId, ReadOnlyBanner, ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, LoadingState} from '../../shared/ResourceState/ResourceState';
import {TabBar, type TabItem} from '../../shared/TabBar/TabBar';
import {
  affectedRefKindLabel,
  chainageStatusLabel,
  computeSha256Hex,
  createAsBuiltPavementLayout,
  createCrsProfile,
  createGeometryLocationImpact,
  createPavementPlan,
  createRoadSection,
  createRoadSectionVersion,
  createRouteSystem,
  crsStatusLabel,
  decideGeometryLocationImpact,
  executionStatusLabel,
  formatExtError,
  getCrsProfile,
  getGeometryLocationImpact,
  getGeometryMapLayerPage,
  getGeometryMapPublication,
  impactActionLabel,
  isValidHex64,
  listCrsProfiles,
  listGeometryLocationImpacts,
  listPavementLayouts,
  listRouteSystems,
  mapLayerLabel,
  mapLayerStatusLabel,
  parseCoordinateLines,
  parseWidthIntervals,
  pavementKindLabel,
  publishGeometryMap,
  readinessStatusLabel,
  type CrsProfileView,
  type GeometryImpactDecisionView,
  type GeometryImpactView,
  type GeometryMapManifest,
  type GeometryMapPage,
  type PavementLayoutReference,
  type PavementLayoutView,
  type RoadSectionVersionResponse,
  type RouteSystemView,
} from './pmAlignmentExtensions.api';
import './PmAlignmentExtensions.scss';

type ExtTab = 'crs_routes' | 'pavement' | 'publications' | 'impacts';

export type KnownLayoutItem = {
  id: string;
  kind: string;
  contentHash: string;
  routeVersionId: string;
  segmentSetId: string;
  createdAt?: string;
};

export type PmAlignmentExtensionsProps = {
  projectId: string;
  roadSections: WorkPackageRoadSection[];
  activeRoadSectionId?: string;
  activeRouteVersionId?: string;
  activeSegmentSetId?: string;
  publishedSegmentSets?: Array<{id: string; routeVersionId: string; status: string}>;
  isProjectClosed?: boolean;
  onGeometryMutated?: () => void;
};

function useReplayKey() {
  const keyRef = useRef<string | null>(null);
  return {
    currentOrNew(): string {
      if (!keyRef.current) keyRef.current = crypto.randomUUID();
      return keyRef.current;
    },
    clear() {
      keyRef.current = null;
    },
    isRetryable(err: unknown): boolean {
      if (err instanceof ApiError) return err.status >= 500 || err.status === 429;
      return true;
    },
  };
}

function defaultEffectiveLocal(): string {
  const now = new Date();
  const tzOffsetMs = 7 * 60 * 60 * 1000;
  const vn = new Date(now.getTime() + tzOffsetMs);
  return vn.toISOString().slice(0, 16);
}

function vnLocalToIso(value: string): string | null {
  if (!value.trim()) return null;
  const normalized = value.length === 16 ? `${value}:00+07:00` : `${value}+07:00`;
  const parsed = Date.parse(normalized);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function sectionOptionLabel(row: WorkPackageRoadSection): string {
  const base = cleanRouteName(row.name || row.code || 'Đoạn tuyến');
  return row.versionNo != null ? `${base} (v${row.versionNo})` : base;
}

export function PmAlignmentExtensions({
  projectId,
  roadSections,
  activeRoadSectionId,
  activeRouteVersionId,
  activeSegmentSetId,
  publishedSegmentSets = [],
  isProjectClosed = false,
  onGeometryMutated,
}: PmAlignmentExtensionsProps) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ExtTab>('crs_routes');
  const [knownLayouts, setKnownLayouts] = useState<KnownLayoutItem[]>([]);
  const [recentPublications, setRecentPublications] = useState<GeometryMapManifest[]>([]);
  const bodyId = useId();

  const canWrite = capabilities.editRoadGeometryDrafts === true && !isProjectClosed;

  const rememberLayouts = useCallback((items: KnownLayoutItem[]) => {
    setKnownLayouts((prev) => {
      const map = new Map<string, KnownLayoutItem>();
      for (const item of prev) map.set(item.id, item);
      for (const item of items) {
        if (item.id) map.set(item.id, item);
      }
      return Array.from(map.values());
    });
  }, []);

  const rememberPublication = useCallback((manifest: GeometryMapManifest) => {
    setRecentPublications((prev) => {
      const rest = prev.filter((item) => item.publicationId !== manifest.publicationId);
      return [manifest, ...rest];
    });
  }, []);

  const tabs: TabItem<ExtTab>[] = [
    {id: 'crs_routes', label: 'Hệ tọa độ & Hệ thống tuyến', icon: <Compass size={14} aria-hidden="true" />},
    {id: 'pavement', label: 'Tấm bê tông & Hoàn công', icon: <Layers size={14} aria-hidden="true" />},
    {id: 'publications', label: 'Công bố bản đồ', icon: <MapIcon size={14} aria-hidden="true" />},
    {id: 'impacts', label: 'Tác động vị trí', icon: <GitBranch size={14} aria-hidden="true" />},
  ];

  return (
    <section className="pm-align-ext" aria-label="Công cụ hình học nâng cao">
      <div className="pm-align-ext__bar">
        <div className="pm-align-ext__heading">
          <h2>
            <SlidersHorizontal size={17} aria-hidden="true" />
            Công cụ hình học nâng cao
          </h2>
          <p>
            Quản lý hồ sơ hệ tọa độ, hệ thống tuyến, bố trí tấm bê tông hoàn công, công bố bản đồ và đánh giá tác động vị trí.
          </p>
        </div>
        <button
          type="button"
          className="secondary"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
          {open ? 'Thu gọn' : 'Mở công cụ nâng cao'}
        </button>
      </div>

      {open && (
        <div id={bodyId} className="pm-align-ext__body">
          {!canWrite && (
            <ReadOnlyBanner
              note={
                isProjectClosed
                  ? 'Dự án đã đóng nên chỉ cho phép tra cứu dữ liệu hình học nâng cao, không thể tạo mới hoặc ghi nhận thay đổi.'
                  : 'Phiên hiện tại ở chế độ chỉ đọc nên chưa bật các thao tác ghi dữ liệu hình học nâng cao.'
              }
            />
          )}

          <TabBar
            items={tabs}
            active={activeTab}
            onChange={setActiveTab}
            ariaLabel="Danh mục công cụ hình học nâng cao"
          />

          {activeTab === 'crs_routes' && (
            <CrsAndRoutesTab
              projectId={projectId}
              roadSections={roadSections}
              canWrite={canWrite}
              onGeometryMutated={onGeometryMutated}
            />
          )}

          {activeTab === 'pavement' && (
            <PavementTab
              projectId={projectId}
              roadSections={roadSections}
              activeRoadSectionId={activeRoadSectionId}
              activeRouteVersionId={activeRouteVersionId}
              activeSegmentSetId={activeSegmentSetId}
              publishedSegmentSets={publishedSegmentSets}
              canWrite={canWrite}
              knownLayouts={knownLayouts}
              onRememberLayouts={rememberLayouts}
            />
          )}

          {activeTab === 'publications' && (
            <MapPublicationsTab
              projectId={projectId}
              canWrite={canWrite}
              knownLayouts={knownLayouts}
              recentPublications={recentPublications}
              onRememberPublication={rememberPublication}
            />
          )}

          {activeTab === 'impacts' && (
            <LocationImpactsTab
              projectId={projectId}
              roadSections={roadSections}
              activeRouteVersionId={activeRouteVersionId}
              canWrite={canWrite}
            />
          )}
        </div>
      )}
    </section>
  );
}

// ============================================================================
// Sub-tab 1: Hệ tọa độ & Hệ thống tuyến
// ============================================================================

function CrsAndRoutesTab({
  projectId,
  roadSections,
  canWrite,
  onGeometryMutated,
}: {
  projectId: string;
  roadSections: WorkPackageRoadSection[];
  canWrite: boolean;
  onGeometryMutated?: () => void;
}) {
  const [profiles, setProfiles] = useState<CrsProfileView[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(true);
  const [profilesError, setProfilesError] = useState('');
  const [selectedProfile, setSelectedProfile] = useState<CrsProfileView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [systems, setSystems] = useState<RouteSystemView[]>([]);
  const [systemsLoading, setSystemsLoading] = useState(true);
  const [systemsError, setSystemsError] = useState('');

  // CRS form state
  const [crsCode, setCrsCode] = useState('');
  const [crsSrid, setCrsSrid] = useState('32648');
  const [crsDatum, setCrsDatum] = useState('WGS 84');
  const [crsProjection, setCrsProjection] = useState('UTM Zone 48N');
  const [crsAxis, setCrsAxis] = useState<'EN' | 'NE'>('EN');
  const [crsMeters, setCrsMeters] = useState('1');
  const [crsRef, setCrsRef] = useState('');
  const [crsChecksum, setCrsChecksum] = useState('');
  const [crsSampleOnly, setCrsSampleOnly] = useState(true);
  const [crsBusy, setCrsBusy] = useState(false);
  const [crsMsg, setCrsMsg] = useState('');
  const [crsErr, setCrsErr] = useState('');
  const crsKey = useReplayKey();

  // Route system form state
  const [sysCode, setSysCode] = useState('');
  const [sysName, setSysName] = useState('');
  const [sysBusy, setSysBusy] = useState(false);
  const [sysMsg, setSysMsg] = useState('');
  const [sysErr, setSysErr] = useState('');
  const sysKey = useReplayKey();

  // Create road section state
  const [secCode, setSecCode] = useState('');
  const [secName, setSecName] = useState('');
  const [secSrid, setSecSrid] = useState<'32648' | '32649'>('32648');
  const [secCoords, setSecCoords] = useState('680100, 1205100\n680250, 1205250');
  const [secEffective, setSecEffective] = useState(defaultEffectiveLocal);
  const [secReason, setSecReason] = useState('');
  const [secBusy, setSecBusy] = useState(false);
  const [secResult, setSecResult] = useState<RoadSectionVersionResponse | null>(null);
  const [secErr, setSecErr] = useState('');
  const secKey = useReplayKey();
  const secOpRef = useRef<string | null>(null);

  // Create road section version state
  const versionableSections = roadSections.filter((r) => Boolean(r.currentVersionId));
  const [verSectionId, setVerSectionId] = useState(versionableSections[0]?.roadSectionId ?? '');
  const [verSrid, setVerSrid] = useState<'32648' | '32649'>('32648');
  const [verCoords, setVerCoords] = useState('680100, 1205100\n680300, 1205300');
  const [verEffective, setVerEffective] = useState(defaultEffectiveLocal);
  const [verReason, setVerReason] = useState('');
  const [verBusy, setVerBusy] = useState(false);
  const [verResult, setVerResult] = useState<RoadSectionVersionResponse | null>(null);
  const [verErr, setVerErr] = useState('');
  const verKey = useReplayKey();
  const verOpRef = useRef<string | null>(null);

  const loadProfiles = useCallback(
    async (signal?: AbortSignal) => {
      setProfilesLoading(true);
      setProfilesError('');
      try {
        const list = await listCrsProfiles(projectId, signal);
        if (signal?.aborted) return;
        setProfiles(Array.isArray(list) ? list : []);
      } catch (err) {
        if (signal?.aborted) return;
        setProfilesError(formatExtError(err));
      } finally {
        if (!signal?.aborted) setProfilesLoading(false);
      }
    },
    [projectId],
  );

  const loadSystems = useCallback(
    async (signal?: AbortSignal) => {
      setSystemsLoading(true);
      setSystemsError('');
      try {
        const list = await listRouteSystems(projectId, signal);
        if (signal?.aborted) return;
        setSystems(Array.isArray(list) ? list : []);
      } catch (err) {
        if (signal?.aborted) return;
        setSystemsError(formatExtError(err));
      } finally {
        if (!signal?.aborted) setSystemsLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadProfiles(controller.signal);
    void loadSystems(controller.signal);
    return () => controller.abort();
  }, [loadProfiles, loadSystems]);

  async function handleInspectProfile(profileId: string) {
    setDetailLoading(true);
    setProfilesError('');
    try {
      const detail = await getCrsProfile(projectId, profileId);
      setSelectedProfile(detail);
    } catch (err) {
      setProfilesError(formatExtError(err));
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleGenerateChecksum() {
    const seed = crsRef.trim() || crsCode.trim() || `crs-${Date.now()}`;
    const hash = await computeSha256Hex(seed);
    setCrsChecksum(hash);
  }

  async function handleCreateCrs(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || crsBusy) return;
    setCrsErr('');
    setCrsMsg('');
    const srid = Number(crsSrid);
    const metres = Number(crsMeters);
    if (!crsCode.trim() || !crsDatum.trim() || !crsProjection.trim() || !crsRef.trim()) {
      setCrsErr('Vui lòng nhập đầy đủ mã hồ sơ, hệ quy chiếu, phép chiếu và nguồn tham chiếu.');
      return;
    }
    if (!Number.isInteger(srid) || srid < 0 || !Number.isFinite(metres) || metres <= 0) {
      setCrsErr('Mã SRID phải là số nguyên không âm và hệ số quy đổi mét phải lớn hơn 0.');
      return;
    }
    if (!isValidHex64(crsChecksum)) {
      setCrsErr('Mã kiểm tra nguồn phải gồm đúng 64 ký tự thập lục phân (có thể bấm "Tạo mã băm").');
      return;
    }
    setCrsBusy(true);
    try {
      const created = await createCrsProfile(
        projectId,
        {
          code: crsCode.trim(),
          sourceSrid: srid,
          datum: crsDatum.trim(),
          projection: crsProjection.trim(),
          axisOrder: crsAxis,
          metresPerUnit: metres,
          sourceReference: crsRef.trim(),
          sourceChecksum: crsChecksum.trim().toLowerCase(),
          sampleOnly: crsSampleOnly,
        },
        crsKey.currentOrNew(),
      );
      crsKey.clear();
      setCrsMsg(`Đã tạo hồ sơ hệ tọa độ ${created.code} (phiên bản ${created.revision}).`);
      setCrsCode('');
      setCrsRef('');
      setCrsChecksum('');
      await loadProfiles();
      const verified = await getCrsProfile(projectId, created.id);
      setSelectedProfile(verified);
    } catch (err) {
      if (!crsKey.isRetryable(err)) crsKey.clear();
      setCrsErr(formatExtError(err));
    } finally {
      setCrsBusy(false);
    }
  }

  async function handleCreateSystem(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || sysBusy) return;
    setSysErr('');
    setSysMsg('');
    if (!sysCode.trim() || !sysName.trim()) {
      setSysErr('Vui lòng nhập mã và tên hệ thống tuyến.');
      return;
    }
    setSysBusy(true);
    try {
      const created = await createRouteSystem(
        projectId,
        {code: sysCode.trim(), name: sysName.trim()},
        sysKey.currentOrNew(),
      );
      sysKey.clear();
      setSysMsg(`Đã tạo hệ thống tuyến ${created.name}.`);
      setSysCode('');
      setSysName('');
      await loadSystems();
    } catch (err) {
      if (!sysKey.isRetryable(err)) sysKey.clear();
      setSysErr(formatExtError(err));
    } finally {
      setSysBusy(false);
    }
  }

  async function handleCreateRoadSection(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || secBusy) return;
    setSecErr('');
    setSecResult(null);
    const coords = parseCoordinateLines(secCoords, 2);
    const effectiveIso = vnLocalToIso(secEffective);
    if (!secCode.trim() || !secReason.trim()) {
      setSecErr('Vui lòng nhập mã đoạn tuyến và lý do tạo mới.');
      return;
    }
    if (!coords) {
      setSecErr('Cần nhập tối thiểu 2 cặp tọa độ dạng "X, Y" trên từng dòng.');
      return;
    }
    if (!effectiveIso) {
      setSecErr('Thời điểm hiệu lực chưa hợp lệ.');
      return;
    }
    setSecBusy(true);
    if (!secOpRef.current) secOpRef.current = crypto.randomUUID();
    try {
      const created = await createRoadSection(
        projectId,
        {
          code: secCode.trim(),
          name: secName.trim() || null,
          srid: Number(secSrid) as 32648 | 32649,
          coordinates: coords,
          effectiveFrom: effectiveIso,
          changeReason: secReason.trim(),
          operationId: secOpRef.current,
        },
        secKey.currentOrNew(),
      );
      secKey.clear();
      secOpRef.current = null;
      setSecResult(created);
      setSecCode('');
      setSecName('');
      setSecReason('');
      onGeometryMutated?.();
    } catch (err) {
      if (!secKey.isRetryable(err)) {
        secKey.clear();
        secOpRef.current = null;
      }
      setSecErr(formatExtError(err));
    } finally {
      setSecBusy(false);
    }
  }

  async function handleCreateRoadVersion(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || verBusy) return;
    setVerErr('');
    setVerResult(null);
    const target = versionableSections.find((r) => r.roadSectionId === verSectionId);
    const coords = parseCoordinateLines(verCoords, 2);
    const effectiveIso = vnLocalToIso(verEffective);
    if (!target || !target.currentVersionId) {
      setVerErr('Hãy chọn một đoạn tuyến đã có phiên bản hiện hành.');
      return;
    }
    if (!coords) {
      setVerErr('Cần nhập tối thiểu 2 cặp tọa độ dạng "X, Y" trên từng dòng.');
      return;
    }
    if (!verReason.trim() || !effectiveIso) {
      setVerErr('Vui lòng nhập lý do cập nhật và thời điểm hiệu lực hợp lệ.');
      return;
    }
    setVerBusy(true);
    if (!verOpRef.current) verOpRef.current = crypto.randomUUID();
    try {
      const created = await createRoadSectionVersion(
        projectId,
        target.roadSectionId,
        {
          srid: Number(verSrid) as 32648 | 32649,
          coordinates: coords,
          effectiveFrom: effectiveIso,
          changeReason: verReason.trim(),
          expectedCurrentVersionId: target.currentVersionId,
          operationId: verOpRef.current,
        },
        verKey.currentOrNew(),
      );
      verKey.clear();
      verOpRef.current = null;
      setVerResult(created);
      setVerReason('');
      onGeometryMutated?.();
    } catch (err) {
      if (!verKey.isRetryable(err)) {
        verKey.clear();
        verOpRef.current = null;
      }
      setVerErr(formatExtError(err));
    } finally {
      setVerBusy(false);
    }
  }

  return (
    <div className="pm-align-ext__panel">
      <div className="pm-align-ext__grid">
        {/* Card 1: CRS Profiles */}
        <article className="pm-align-ext__card">
          <div className="pm-align-ext__card-head">
            <h3>Hồ sơ hệ tọa độ</h3>
            <button type="button" className="secondary" onClick={() => void loadProfiles()} disabled={profilesLoading}>
              <RefreshCw size={14} aria-hidden="true" />
              Làm mới
            </button>
          </div>

          {profilesError && (
            <p className="pm-align-ext__alert" role="alert">
              {profilesError}
            </p>
          )}

          {profilesLoading ? (
            <LoadingState label="Đang tải danh sách hồ sơ hệ tọa độ…" />
          ) : profiles.length === 0 ? (
            <EmptyState title="Chưa có hồ sơ hệ tọa độ">
              Tạo hồ sơ hệ tọa độ nguồn để chuẩn hóa chuyển đổi tim tuyến cho dự án.
            </EmptyState>
          ) : (
            <div className="rgTableScroll pm-align-ext__table-wrap">
              <table className="pm-align-ext__table" aria-label="Danh sách hồ sơ hệ tọa độ">
                <thead>
                  <tr>
                    <th scope="col">Mã hồ sơ</th>
                    <th scope="col">SRID</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Mã</th>
                    <th scope="col">Chi tiết</th>
                  </tr>
                </thead>
                <tbody>
                  {profiles.map((row) => {
                    const meta = crsStatusLabel(row.status);
                    return (
                      <tr key={row.id}>
                        <td>
                          <strong>{row.code}</strong> · v{row.revision}
                        </td>
                        <td className="pm-align-ext__mono">{row.definition?.sourceSrid ?? '—'}</td>
                        <td>
                          <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                        </td>
                        <td>
                          <ShortId value={row.id} label="mã hồ sơ hệ tọa độ" compact />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => void handleInspectProfile(row.id)}
                            disabled={detailLoading}
                          >
                            Xem chi tiết
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedProfile && (
            <div className="pm-align-ext__detail-box" role="region" aria-label="Chi tiết hồ sơ hệ tọa độ">
              <div className="pm-align-ext__card-head">
                <h4>
                  Hồ sơ {selectedProfile.code} (phiên bản {selectedProfile.revision})
                </h4>
                <ShortId value={selectedProfile.id} label="mã hồ sơ hệ tọa độ" compact />
              </div>
              <dl className="pm-align-ext__kv">
                <div>
                  <dt>Hệ quy chiếu</dt>
                  <dd>{selectedProfile.definition?.datum || '—'}</dd>
                </div>
                <div>
                  <dt>Phép chiếu</dt>
                  <dd>{selectedProfile.definition?.projection || '—'}</dd>
                </div>
                <div>
                  <dt>Thứ tự trục</dt>
                  <dd>{selectedProfile.definition?.axisOrder === 'NE' ? 'Bắc - Đông (NE)' : 'Đông - Bắc (EN)'}</dd>
                </div>
                <div>
                  <dt>Phạm vi áp dụng</dt>
                  <dd>{selectedProfile.definition?.sampleOnly ? 'Chỉ dùng cho mẫu' : 'Hồ sơ chính thức'}</dd>
                </div>
                <div>
                  <dt>Nguồn tham chiếu</dt>
                  <dd>{selectedProfile.definition?.sourceReference || '—'}</dd>
                </div>
                <div>
                  <dt>Thời điểm tạo</dt>
                  <dd>{formatDateTime(selectedProfile.createdAt)}</dd>
                </div>
              </dl>
            </div>
          )}

          {canWrite && (
            <form className="pm-align-ext__panel" onSubmit={handleCreateCrs}>
              <h4>Thêm hồ sơ hệ tọa độ mới</h4>
              <div className="pm-align-ext__fields">
                <label>
                  Mã hồ sơ
                  <input
                    value={crsCode}
                    onChange={(e) => setCrsCode(e.target.value)}
                    placeholder="Ví dụ: VN2000-HCM-48N"
                    required
                  />
                </label>
                <label>
                  Mã SRID nguồn
                  <input
                    type="number"
                    min={0}
                    value={crsSrid}
                    onChange={(e) => setCrsSrid(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Hệ quy chiếu (Datum)
                  <input value={crsDatum} onChange={(e) => setCrsDatum(e.target.value)} required />
                </label>
                <label>
                  Phép chiếu
                  <input value={crsProjection} onChange={(e) => setCrsProjection(e.target.value)} required />
                </label>
                <label>
                  Thứ tự trục
                  <select value={crsAxis} onChange={(e) => setCrsAxis(e.target.value as 'EN' | 'NE')}>
                    <option value="EN">Đông - Bắc (EN)</option>
                    <option value="NE">Bắc - Đông (NE)</option>
                  </select>
                </label>
                <label>
                  Mét trên đơn vị
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    value={crsMeters}
                    onChange={(e) => setCrsMeters(e.target.value)}
                    required
                  />
                </label>
                <label className="pm-align-ext__field-full">
                  Tài liệu tham chiếu nguồn
                  <input
                    value={crsRef}
                    onChange={(e) => setCrsRef(e.target.value)}
                    placeholder="Ví dụ: Hồ sơ khảo sát địa hình số 12/2026"
                    required
                  />
                </label>
                <label className="pm-align-ext__field-full">
                  Mã băm kiểm chứng nguồn (SHA-256)
                  <div className="pm-align-ext__inline-row">
                    <input
                      value={crsChecksum}
                      onChange={(e) => setCrsChecksum(e.target.value)}
                      placeholder="64 ký tự thập lục phân"
                      required
                    />
                    <button type="button" className="secondary" onClick={() => void handleGenerateChecksum()}>
                      Tạo mã băm
                    </button>
                  </div>
                </label>
              </div>
              <label className="pm-align-ext__check inlineControl">
                <input
                  type="checkbox"
                  checked={crsSampleOnly}
                  onChange={(e) => setCrsSampleOnly(e.target.checked)}
                />
                Chỉ áp dụng cho chế độ dữ liệu mẫu
              </label>
              {crsErr && (
                <p className="pm-align-ext__alert" role="alert">
                  {crsErr}
                </p>
              )}
              {crsMsg && (
                <p className="pm-align-ext__status" role="status">
                  {crsMsg}
                </p>
              )}
              <div className="pm-align-ext__actions">
                <button type="submit" className="primary" disabled={crsBusy}>
                  {crsBusy ? 'Đang lưu…' : 'Tạo hồ sơ hệ tọa độ'}
                </button>
              </div>
            </form>
          )}
        </article>

        {/* Card 2: Route Systems */}
        <article className="pm-align-ext__card">
          <div className="pm-align-ext__card-head">
            <h3>Hệ thống tuyến</h3>
            <button type="button" className="secondary" onClick={() => void loadSystems()} disabled={systemsLoading}>
              <RefreshCw size={14} aria-hidden="true" />
              Làm mới
            </button>
          </div>

          {systemsError && (
            <p className="pm-align-ext__alert" role="alert">
              {systemsError}
            </p>
          )}

          {systemsLoading ? (
            <LoadingState label="Đang tải danh sách hệ thống tuyến…" />
          ) : systems.length === 0 ? (
            <EmptyState title="Chưa có hệ thống tuyến">
              Tạo hệ thống tuyến để phân nhóm tuyến chính và tuyến nhánh trong dự án.
            </EmptyState>
          ) : (
            <div className="rgTableScroll pm-align-ext__table-wrap">
              <table className="pm-align-ext__table" aria-label="Danh sách hệ thống tuyến">
                <thead>
                  <tr>
                    <th scope="col">Mã hệ thống</th>
                    <th scope="col">Tên hệ thống tuyến</th>
                    <th scope="col">Mã định danh</th>
                  </tr>
                </thead>
                <tbody>
                  {systems.map((sys) => (
                    <tr key={sys.id}>
                      <td className="pm-align-ext__mono">{sys.code}</td>
                      <td>{sys.name}</td>
                      <td>
                        <ShortId value={sys.id} label="mã hệ thống tuyến" compact />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {canWrite && (
            <form className="pm-align-ext__panel" onSubmit={handleCreateSystem}>
              <h4>Thêm hệ thống tuyến mới</h4>
              <div className="pm-align-ext__fields">
                <label>
                  Mã hệ thống
                  <input
                    value={sysCode}
                    onChange={(e) => setSysCode(e.target.value)}
                    placeholder="Ví dụ: HT-KD-01"
                    required
                  />
                </label>
                <label>
                  Tên hệ thống tuyến
                  <input
                    value={sysName}
                    onChange={(e) => setSysName(e.target.value)}
                    placeholder="Ví dụ: Hệ thống đường Kênh Đông"
                    required
                  />
                </label>
              </div>
              {sysErr && (
                <p className="pm-align-ext__alert" role="alert">
                  {sysErr}
                </p>
              )}
              {sysMsg && (
                <p className="pm-align-ext__status" role="status">
                  {sysMsg}
                </p>
              )}
              <div className="pm-align-ext__actions">
                <button type="submit" className="primary" disabled={sysBusy}>
                  {sysBusy ? 'Đang tạo…' : 'Tạo hệ thống tuyến'}
                </button>
              </div>
            </form>
          )}
        </article>
      </div>

      {/* Row 2: Road Sections & Road Section Versions */}
      {canWrite && (
        <div className="pm-align-ext__grid">
          <article className="pm-align-ext__card">
            <h3>Tạo đoạn tuyến mới</h3>
            <form className="pm-align-ext__panel" onSubmit={handleCreateRoadSection}>
              <div className="pm-align-ext__fields">
                <label>
                  Mã đoạn tuyến
                  <input
                    value={secCode}
                    onChange={(e) => setSecCode(e.target.value)}
                    placeholder="Ví dụ: KD-NHANH-02"
                    required
                  />
                </label>
                <label>
                  Tên đoạn tuyến
                  <input
                    value={secName}
                    onChange={(e) => setSecName(e.target.value)}
                    placeholder="Ví dụ: Tuyến nhánh phía Bắc"
                  />
                </label>
                <label>
                  Hệ tọa độ phẳng UTM
                  <select value={secSrid} onChange={(e) => setSecSrid(e.target.value as '32648' | '32649')}>
                    <option value="32648">WGS 84 / UTM múi 48N (32648)</option>
                    <option value="32649">WGS 84 / UTM múi 49N (32649)</option>
                  </select>
                </label>
                <label>
                  Hiệu lực từ (giờ Việt Nam)
                  <input
                    type="datetime-local"
                    value={secEffective}
                    onChange={(e) => setSecEffective(e.target.value)}
                    required
                  />
                </label>
                <label className="pm-align-ext__field-full">
                  Danh sách tọa độ (mỗi dòng một cặp X, Y)
                  <textarea value={secCoords} onChange={(e) => setSecCoords(e.target.value)} required />
                </label>
                <label className="pm-align-ext__field-full">
                  Lý do khởi tạo đoạn tuyến
                  <input
                    value={secReason}
                    onChange={(e) => setSecReason(e.target.value)}
                    placeholder="Ví dụ: Bổ sung đoạn tuyến bàn giao giai đoạn 2"
                    required
                  />
                </label>
              </div>
              {secErr && (
                <p className="pm-align-ext__alert" role="alert">
                  {secErr}
                </p>
              )}
              {secResult && (
                <div className="pm-align-ext__status" role="status">
                  <span>
                    Đã tạo đoạn tuyến <strong>{secResult.code}</strong> (phiên bản v{secResult.versionNo}).
                  </span>
                  <ShortId value={secResult.roadSectionId} label="mã đoạn tuyến" compact />
                </div>
              )}
              <div className="pm-align-ext__actions">
                <button type="submit" className="primary" disabled={secBusy}>
                  {secBusy ? 'Đang khởi tạo…' : 'Tạo đoạn tuyến'}
                </button>
              </div>
            </form>
          </article>

          <article className="pm-align-ext__card">
            <h3>Tạo phiên bản mới cho đoạn tuyến</h3>
            {versionableSections.length === 0 ? (
              <EmptyState title="Chưa có đoạn tuyến hiện hành">
                Cần có ít nhất một đoạn tuyến hiện hành trong gói công việc để tạo phiên bản cập nhật.
              </EmptyState>
            ) : (
              <form className="pm-align-ext__panel" onSubmit={handleCreateRoadVersion}>
                <div className="pm-align-ext__fields">
                  <label className="pm-align-ext__field-full">
                    Chọn đoạn tuyến cần cập nhật
                    <select value={verSectionId} onChange={(e) => setVerSectionId(e.target.value)} required>
                      {versionableSections.map((row) => (
                        <option key={row.roadSectionId} value={row.roadSectionId}>
                          {sectionOptionLabel(row)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Hệ tọa độ phẳng UTM
                    <select value={verSrid} onChange={(e) => setVerSrid(e.target.value as '32648' | '32649')}>
                      <option value="32648">WGS 84 / UTM múi 48N (32648)</option>
                      <option value="32649">WGS 84 / UTM múi 49N (32649)</option>
                    </select>
                  </label>
                  <label>
                    Hiệu lực từ (giờ Việt Nam)
                    <input
                      type="datetime-local"
                      value={verEffective}
                      onChange={(e) => setVerEffective(e.target.value)}
                      required
                    />
                  </label>
                  <label className="pm-align-ext__field-full">
                    Danh sách tọa độ cập nhật (mỗi dòng một cặp X, Y)
                    <textarea value={verCoords} onChange={(e) => setVerCoords(e.target.value)} required />
                  </label>
                  <label className="pm-align-ext__field-full">
                    Lý do ban hành phiên bản mới
                    <input
                      value={verReason}
                      onChange={(e) => setVerReason(e.target.value)}
                      placeholder="Ví dụ: Điều chỉnh tim tuyến theo hồ sơ đo đạc hoàn công"
                      required
                    />
                  </label>
                </div>
                {verErr && (
                  <p className="pm-align-ext__alert" role="alert">
                    {verErr}
                  </p>
                )}
                {verResult && (
                  <div className="pm-align-ext__status" role="status">
                    <span>
                      Đã ban hành phiên bản <strong>v{verResult.versionNo}</strong> cho đoạn tuyến {verResult.code}.
                    </span>
                    <ShortId value={verResult.roadSectionVersionId} label="mã phiên bản tuyến" compact />
                  </div>
                )}
                <div className="pm-align-ext__actions">
                  <button type="submit" className="primary" disabled={verBusy}>
                    {verBusy ? 'Đang cập nhật…' : 'Tạo phiên bản tuyến'}
                  </button>
                </div>
              </form>
            )}
          </article>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Sub-tab 2: Tấm bê tông & Hoàn công (Pavement Plans & As-Built)
// ============================================================================

function PavementTab({
  projectId,
  roadSections,
  activeRoadSectionId,
  activeRouteVersionId,
  activeSegmentSetId,
  publishedSegmentSets,
  canWrite,
  knownLayouts,
  onRememberLayouts,
}: {
  projectId: string;
  roadSections: WorkPackageRoadSection[];
  activeRoadSectionId?: string;
  activeRouteVersionId?: string;
  activeSegmentSetId?: string;
  publishedSegmentSets: Array<{id: string; routeVersionId: string; status: string}>;
  canWrite: boolean;
  knownLayouts: KnownLayoutItem[];
  onRememberLayouts: (items: KnownLayoutItem[]) => void;
}) {
  const defaultRoad =
    roadSections.find((r) => r.roadSectionId === activeRoadSectionId) ??
    roadSections.find((r) => Boolean(r.currentVersionId));

  const [targetRoadId, setTargetRoadId] = useState(defaultRoad?.roadSectionId ?? '');
  const [targetRouteVersionId, setTargetRouteVersionId] = useState(
    activeRouteVersionId ?? defaultRoad?.currentVersionId ?? '',
  );
  const [targetSegmentSetId, setTargetSegmentSetId] = useState(
    activeSegmentSetId ?? publishedSegmentSets[0]?.id ?? '',
  );

  const [layouts, setLayouts] = useState<PavementLayoutReference[]>([]);
  const [layoutsLoading, setLayoutsLoading] = useState(false);
  const [layoutsError, setLayoutsError] = useState('');

  // Pavement Plan form state
  const [stripWidth, setStripWidth] = useState('4');
  const [slabLength, setSlabLength] = useState('10');
  const [widthProfileText, setWidthProfileText] = useState('0, 20, 8');
  const [slabThickness, setSlabThickness] = useState('24');
  const [contractionSpacing, setContractionSpacing] = useState('5');
  const [expansionSpacing, setExpansionSpacing] = useState('40');
  const [expansionGap, setExpansionGap] = useState('12');
  const [displayTolerance, setDisplayTolerance] = useState('0.1');
  const [planBusy, setPlanBusy] = useState(false);
  const [planErr, setPlanErr] = useState('');
  const [createdPlan, setCreatedPlan] = useState<PavementLayoutView | null>(null);
  const planKey = useReplayKey();

  // As-Built form state
  const [sourcePlanId, setSourcePlanId] = useState('');
  const [sourceContentHash, setSourceContentHash] = useState('');
  const [slabKey, setSlabKey] = useState('TAM-HC-01');
  const [plannedSeq, setPlannedSeq] = useState('1');
  const [slabFootprint, setSlabFootprint] = useState('0, 0\n5, 0\n5, 4\n0, 4\n0, 0');
  const [slabLen, setSlabLen] = useState('5');
  const [slabWid, setSlabWid] = useState('4');
  const [dimUnknownReason, setDimUnknownReason] = useState('');
  const [slabSource, setSlabSource] = useState('Đo đạc hoàn công thực địa');
  const [asBuiltReason, setAsBuiltReason] = useState('');
  const [asBuiltBusy, setAsBuiltBusy] = useState(false);
  const [asBuiltErr, setAsBuiltErr] = useState('');
  const [createdAsBuilt, setCreatedAsBuilt] = useState<PavementLayoutView | null>(null);
  const asBuiltKey = useReplayKey();

  const loadLayouts = useCallback(
    async (signal?: AbortSignal) => {
      if (!targetRoadId.trim() || !targetRouteVersionId.trim() || !targetSegmentSetId.trim()) return;
      setLayoutsLoading(true);
      setLayoutsError('');
      try {
        const items = await listPavementLayouts(
          projectId,
          targetRoadId,
          targetRouteVersionId,
          targetSegmentSetId,
          signal,
        );
        if (signal?.aborted) return;
        setLayouts(items);
        onRememberLayouts(
          items.map((row) => ({
            id: row.layoutId,
            kind: row.kind,
            contentHash: row.contentHash,
            routeVersionId: row.routeVersionId,
            segmentSetId: row.segmentSetId,
            createdAt: row.createdAt,
          })),
        );
        if (items.length > 0 && !sourcePlanId) {
          const firstPlan = items.find((item) => item.kind.toUpperCase() === 'PLANNED') ?? items[0];
          setSourcePlanId(firstPlan.layoutId);
          setSourceContentHash(firstPlan.contentHash);
        }
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof ApiError && err.status === 404) {
          setLayouts([]);
        } else {
          setLayoutsError(formatExtError(err));
        }
      } finally {
        if (!signal?.aborted) setLayoutsLoading(false);
      }
    },
    [projectId, targetRoadId, targetRouteVersionId, targetSegmentSetId, onRememberLayouts, sourcePlanId],
  );

  useEffect(() => {
    if (!targetRoadId || !targetRouteVersionId || !targetSegmentSetId) return;
    const controller = new AbortController();
    void loadLayouts(controller.signal);
    return () => controller.abort();
  }, [targetRoadId, targetRouteVersionId, targetSegmentSetId, loadLayouts]);

  const selectablePlans = knownLayouts.filter((item) => item.kind.toUpperCase() !== 'AS_BUILT');

  function handleSelectSourcePlan(nextId: string) {
    setSourcePlanId(nextId);
    const match = knownLayouts.find((item) => item.id === nextId);
    if (match?.contentHash) setSourceContentHash(match.contentHash);
  }

  async function handleCreatePavementPlan(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || planBusy) return;
    setPlanErr('');
    setCreatedPlan(null);
    if (!targetRouteVersionId.trim() || !targetSegmentSetId.trim()) {
      setPlanErr('Vui lòng chọn hoặc nhập phiên bản tuyến và bộ đoạn công bố.');
      return;
    }
    const strip = Number(stripWidth);
    const slabLenNum = Number(slabLength);
    const tol = Number(displayTolerance);
    const intervals = parseWidthIntervals(widthProfileText);
    if (!Number.isFinite(strip) || strip <= 0 || !Number.isFinite(slabLenNum) || slabLenNum <= 0) {
      setPlanErr('Bề rộng dải và chiều dài tấm phải lớn hơn 0.');
      return;
    }
    if (!Number.isFinite(tol) || tol <= 0) {
      setPlanErr('Dung sai hiển thị phải lớn hơn 0.');
      return;
    }
    if (!intervals) {
      setPlanErr('Mặt cắt bề rộng chưa đúng định dạng "từ (m), đến (m), bề rộng (m)" trên từng dòng.');
      return;
    }
    setPlanBusy(true);
    try {
      const result = await createPavementPlan(
        projectId,
        targetRouteVersionId,
        targetSegmentSetId,
        {
          layout: {
            stripWidthMeters: strip,
            slabLengthMeters: slabLenNum,
            widthProfile: intervals,
            slabThicknessCentimeters: slabThickness.trim() ? Number(slabThickness) : null,
            contractionJointSpacingMeters: contractionSpacing.trim() ? Number(contractionSpacing) : null,
            expansionJointSpacingMeters: expansionSpacing.trim() ? Number(expansionSpacing) : null,
            expansionJointGapMillimeters: expansionGap.trim() ? Number(expansionGap) : null,
          },
          displayToleranceMeters: tol,
        },
        planKey.currentOrNew(),
      );
      planKey.clear();
      setCreatedPlan(result);
      if (result.id && result.contentHash) {
        onRememberLayouts([
          {
            id: result.id,
            kind: result.kind ?? 'PLANNED',
            contentHash: result.contentHash,
            routeVersionId: result.routeVersionId,
            segmentSetId: result.segmentSetId,
            createdAt: result.createdAt,
          },
        ]);
        setSourcePlanId(result.id);
        setSourceContentHash(result.contentHash);
      }
      void loadLayouts();
    } catch (err) {
      if (!planKey.isRetryable(err)) planKey.clear();
      setPlanErr(formatExtError(err));
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleCreateAsBuilt(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || asBuiltBusy) return;
    setAsBuiltErr('');
    setCreatedAsBuilt(null);
    const footprint = parseCoordinateLines(slabFootprint, 4);
    if (!sourcePlanId.trim()) {
      setAsBuiltErr('Vui lòng chọn hoặc nhập mã kế hoạch tấm gốc.');
      return;
    }
    if (!isValidHex64(sourceContentHash)) {
      setAsBuiltErr('Cần mã băm nội dung hợp lệ (64 ký tự thập lục phân) của kế hoạch tấm gốc.');
      return;
    }
    if (!slabKey.trim() || !slabSource.trim() || !asBuiltReason.trim()) {
      setAsBuiltErr('Vui lòng nhập ký hiệu tấm, nguồn đo đạc và lý do ghi nhận hoàn công.');
      return;
    }
    if (!footprint) {
      setAsBuiltErr('Đường bao tấm hoàn công cần tối thiểu 4 cặp tọa độ dạng "X, Y" tạo thành đa giác khép kín.');
      return;
    }
    const lenVal = slabLen.trim() ? Number(slabLen) : null;
    const widVal = slabWid.trim() ? Number(slabWid) : null;
    if ((lenVal === null || widVal === null) && !dimUnknownReason.trim()) {
      setAsBuiltErr('Khi để trống chiều dài hoặc chiều rộng, cần nhập lý do chưa đo được kích thước.');
      return;
    }
    setAsBuiltBusy(true);
    try {
      const result = await createAsBuiltPavementLayout(
        projectId,
        {
          sourcePlanId: sourcePlanId.trim(),
          slabs: [
            {
              key: slabKey.trim(),
              plannedSequence: plannedSeq.trim() ? Number(plannedSeq) : null,
              footprint,
              lengthMeters: lenVal,
              widthMeters: widVal,
              dimensionUnknownReason: dimUnknownReason.trim() || null,
              source: slabSource.trim(),
            },
          ],
          reason: asBuiltReason.trim(),
        },
        sourceContentHash.trim(),
        asBuiltKey.currentOrNew(),
      );
      asBuiltKey.clear();
      setCreatedAsBuilt(result);
      if (result.id && result.contentHash) {
        onRememberLayouts([
          {
            id: result.id,
            kind: result.kind ?? 'AS_BUILT',
            contentHash: result.contentHash,
            routeVersionId: result.routeVersionId,
            segmentSetId: result.segmentSetId,
            createdAt: result.createdAt,
          },
        ]);
      }
      setAsBuiltReason('');
      void loadLayouts();
    } catch (err) {
      if (!asBuiltKey.isRetryable(err)) asBuiltKey.clear();
      setAsBuiltErr(formatExtError(err));
    } finally {
      setAsBuiltBusy(false);
    }
  }

  return (
    <div className="pm-align-ext__panel">
      {/* Scope selector & existing layouts */}
      <article className="pm-align-ext__card">
        <div className="pm-align-ext__card-head">
          <h3>Phạm vi bố trí mặt đường</h3>
          <button
            type="button"
            className="secondary"
            onClick={() => void loadLayouts()}
            disabled={layoutsLoading || !targetRoadId || !targetRouteVersionId || !targetSegmentSetId}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Tải danh sách bố trí
          </button>
        </div>

        <div className="pm-align-ext__fields">
          {roadSections.length > 0 && (
            <label>
              Đoạn tuyến hiện hành
              <select
                value={targetRoadId}
                onChange={(e) => {
                  const id = e.target.value;
                  setTargetRoadId(id);
                  const found = roadSections.find((r) => r.roadSectionId === id);
                  if (found?.currentVersionId) setTargetRouteVersionId(found.currentVersionId);
                }}
              >
                <option value="">Chọn đoạn tuyến</option>
                {roadSections.map((row) => (
                  <option key={row.roadSectionId} value={row.roadSectionId}>
                    {sectionOptionLabel(row)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Mã phiên bản tuyến
            <input
              value={targetRouteVersionId}
              onChange={(e) => setTargetRouteVersionId(e.target.value)}
              placeholder="Tự điền theo tuyến đang chọn"
            />
          </label>
          <label>
            Bộ đoạn công bố
            {publishedSegmentSets.length > 0 ? (
              <select value={targetSegmentSetId} onChange={(e) => setTargetSegmentSetId(e.target.value)}>
                <option value="">Chọn bộ đoạn</option>
                {publishedSegmentSets.map((set, idx) => (
                  <option key={set.id} value={set.id}>
                    Bộ đoạn #{idx + 1} ({formatShortId(set.id)})
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={targetSegmentSetId}
                onChange={(e) => setTargetSegmentSetId(e.target.value)}
                placeholder="Nhập mã bộ đoạn đã công bố"
              />
            )}
          </label>
        </div>

        {layoutsError && (
          <p className="pm-align-ext__alert" role="alert">
            {layoutsError}
          </p>
        )}

        {layoutsLoading ? (
          <LoadingState label="Đang tải danh sách bố trí tấm bê tông…" />
        ) : layouts.length > 0 ? (
          <div className="rgTableScroll pm-align-ext__table-wrap">
            <table className="pm-align-ext__table" aria-label="Danh sách bố trí tấm bê tông">
              <thead>
                <tr>
                  <th scope="col">Loại bố trí</th>
                  <th scope="col">Mã bố trí</th>
                  <th scope="col">Mã băm nội dung</th>
                  <th scope="col">Thời điểm tạo</th>
                  <th scope="col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {layouts.map((row) => (
                  <tr key={row.layoutId}>
                    <td>
                      <StatusPill tone={row.kind.toUpperCase() === 'AS_BUILT' ? 'ok' : 'neutral'}>
                        {pavementKindLabel(row.kind)}
                      </StatusPill>
                    </td>
                    <td>
                      <ShortId value={row.layoutId} label="mã bố trí" compact />
                    </td>
                    <td>
                      <ShortId value={row.contentHash} label="mã băm nội dung" compact />
                    </td>
                    <td>{formatDateTime(row.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => handleSelectSourcePlan(row.layoutId)}
                      >
                        Dùng làm gốc
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="pm-align-ext__hint">
            Chưa có bố trí tấm bê tông nào cho bộ đoạn đang chọn. Bạn có thể tạo mới kế hoạch tấm bên dưới.
          </p>
        )}
      </article>

      {canWrite && (
        <div className="pm-align-ext__grid">
          {/* Form A: Pavement Plan */}
          <article className="pm-align-ext__card">
            <h3>Tạo kế hoạch bố trí tấm bê tông</h3>
            <form className="pm-align-ext__panel" onSubmit={handleCreatePavementPlan}>
              <div className="pm-align-ext__fields">
                <label>
                  Bề rộng dải (m)
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={stripWidth}
                    onChange={(e) => setStripWidth(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Chiều dài tấm (m)
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={slabLength}
                    onChange={(e) => setSlabLength(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Dung sai hiển thị (m)
                  <input
                    type="number"
                    step="any"
                    min="0.001"
                    value={displayTolerance}
                    onChange={(e) => setDisplayTolerance(e.target.value)}
                    required
                  />
                </label>
                <label>
                  Chiều dày tấm (cm)
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={slabThickness}
                    onChange={(e) => setSlabThickness(e.target.value)}
                  />
                </label>
                <label>
                  Khoảng cách khe co (m)
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={contractionSpacing}
                    onChange={(e) => setContractionSpacing(e.target.value)}
                  />
                </label>
                <label>
                  Khoảng cách khe giãn (m)
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={expansionSpacing}
                    onChange={(e) => setExpansionSpacing(e.target.value)}
                  />
                </label>
                <label>
                  Độ rộng khe giãn (mm)
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={expansionGap}
                    onChange={(e) => setExpansionGap(e.target.value)}
                  />
                </label>
                <label className="pm-align-ext__field-full">
                  Mặt cắt bề rộng (mỗi dòng: từ m, đến m, bề rộng m)
                  <textarea
                    value={widthProfileText}
                    onChange={(e) => setWidthProfileText(e.target.value)}
                    required
                  />
                </label>
              </div>
              {planErr && (
                <p className="pm-align-ext__alert" role="alert">
                  {planErr}
                </p>
              )}
              {createdPlan && (
                <div className="pm-align-ext__status" role="status">
                  <span>
                    Đã tạo {pavementKindLabel(createdPlan.kind)} ({createdPlan.geometry?.slabs?.length ?? 0} tấm).
                  </span>
                  <ShortId value={createdPlan.id} label="mã bố trí tấm" compact />
                  {createdPlan.contentHash && (
                    <ShortId value={createdPlan.contentHash} label="mã băm nội dung" compact />
                  )}
                </div>
              )}
              <div className="pm-align-ext__actions">
                <button type="submit" className="primary" disabled={planBusy}>
                  {planBusy ? 'Đang tạo…' : 'Tạo kế hoạch tấm'}
                </button>
              </div>
            </form>
          </article>

          {/* Form B: As-Built Layout */}
          <article className="pm-align-ext__card">
            <h3>Ghi nhận hoàn công tấm bê tông</h3>
            <form className="pm-align-ext__panel" onSubmit={handleCreateAsBuilt}>
              <div className="pm-align-ext__fields">
                {selectablePlans.length > 0 && (
                  <label className="pm-align-ext__field-full">
                    Chọn nhanh kế hoạch tấm gốc
                    <select
                      value={selectablePlans.some((p) => p.id === sourcePlanId) ? sourcePlanId : ''}
                      onChange={(e) => handleSelectSourcePlan(e.target.value)}
                    >
                      <option value="">Chọn bố trí đã có</option>
                      {selectablePlans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {pavementKindLabel(plan.kind)} (#{formatShortId(plan.id)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Mã kế hoạch tấm gốc
                  <input
                    value={sourcePlanId}
                    onChange={(e) => setSourcePlanId(e.target.value)}
                    placeholder="Nhập hoặc chọn kế hoạch gốc"
                    required
                  />
                </label>
                <label>
                  Mã băm phiên bản gốc
                  <input
                    value={sourceContentHash}
                    onChange={(e) => setSourceContentHash(e.target.value)}
                    placeholder="64 ký tự thập lục phân"
                    required
                  />
                </label>
                <label>
                  Ký hiệu tấm hoàn công
                  <input value={slabKey} onChange={(e) => setSlabKey(e.target.value)} required />
                </label>
                <label>
                  Thứ tự tấm dự kiến
                  <input
                    type="number"
                    min={1}
                    value={plannedSeq}
                    onChange={(e) => setPlannedSeq(e.target.value)}
                  />
                </label>
                <label>
                  Chiều dài đo được (m)
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={slabLen}
                    onChange={(e) => setSlabLen(e.target.value)}
                  />
                </label>
                <label>
                  Chiều rộng đo được (m)
                  <input
                    type="number"
                    step="any"
                    min="0.1"
                    value={slabWid}
                    onChange={(e) => setSlabWid(e.target.value)}
                  />
                </label>
                <label className="pm-align-ext__field-full">
                  Lý do chưa đo được kích thước (nếu để trống dài/rộng)
                  <input
                    value={dimUnknownReason}
                    onChange={(e) => setDimUnknownReason(e.target.value)}
                    placeholder="Ví dụ: Khu vực bị che khuất khi đo thực địa"
                  />
                </label>
                <label className="pm-align-ext__field-full">
                  Nguồn đo đạc
                  <input value={slabSource} onChange={(e) => setSlabSource(e.target.value)} required />
                </label>
                <label className="pm-align-ext__field-full">
                  Đường bao hoàn công (mỗi dòng một cặp X, Y, khép kín)
                  <textarea value={slabFootprint} onChange={(e) => setSlabFootprint(e.target.value)} required />
                </label>
                <label className="pm-align-ext__field-full">
                  Lý do ghi nhận hoàn công
                  <input
                    value={asBuiltReason}
                    onChange={(e) => setAsBuiltReason(e.target.value)}
                    placeholder="Ví dụ: Cập nhật kích thước tấm sau thi công thực tế"
                    required
                  />
                </label>
              </div>
              {asBuiltErr && (
                <p className="pm-align-ext__alert" role="alert">
                  {asBuiltErr}
                </p>
              )}
              {createdAsBuilt && (
                <div className="pm-align-ext__status" role="status">
                  <span>
                    Đã lưu bố trí hoàn công ({createdAsBuilt.geometry?.slabs?.length ?? 0} tấm).
                  </span>
                  <ShortId value={createdAsBuilt.id} label="mã bố trí hoàn công" compact />
                  {createdAsBuilt.contentHash && (
                    <ShortId value={createdAsBuilt.contentHash} label="mã băm nội dung" compact />
                  )}
                </div>
              )}
              <div className="pm-align-ext__actions">
                <button type="submit" className="primary" disabled={asBuiltBusy}>
                  {asBuiltBusy ? 'Đang ghi nhận…' : 'Lưu bố trí hoàn công'}
                </button>
              </div>
            </form>
          </article>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Sub-tab 3: Công bố bản đồ hình học (Geometry Map Publications)
// ============================================================================

function MapPublicationsTab({
  projectId,
  canWrite,
  knownLayouts,
  recentPublications,
  onRememberPublication,
}: {
  projectId: string;
  canWrite: boolean;
  knownLayouts: KnownLayoutItem[];
  recentPublications: GeometryMapManifest[];
  onRememberPublication: (manifest: GeometryMapManifest) => void;
}) {
  const [layoutRevisionId, setLayoutRevisionId] = useState(knownLayouts[0]?.id ?? '');
  const [layoutHash, setLayoutHash] = useState(knownLayouts[0]?.contentHash ?? '');
  const [pubMode, setPubMode] = useState<'SAMPLE' | 'OFFICIAL'>('SAMPLE');
  const [pubReason, setPubReason] = useState('');
  const [pubBusy, setPubBusy] = useState(false);
  const [pubErr, setPubErr] = useState('');
  const pubKey = useReplayKey();

  const [lookupId, setLookupId] = useState(recentPublications[0]?.publicationId ?? '');
  const [manifest, setManifest] = useState<GeometryMapManifest | null>(recentPublications[0] ?? null);
  const [manifestLoading, setManifestLoading] = useState(false);
  const [manifestErr, setManifestErr] = useState('');

  const [layerPage, setLayerPage] = useState<GeometryMapPage | null>(null);
  const [layerLoading, setLayerLoading] = useState(false);
  const [layerErr, setLayerErr] = useState('');

  function handleSelectLayout(nextId: string) {
    setLayoutRevisionId(nextId);
    const match = knownLayouts.find((item) => item.id === nextId);
    if (match?.contentHash) setLayoutHash(match.contentHash);
  }

  async function handlePublish(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || pubBusy) return;
    setPubErr('');
    if (!layoutRevisionId.trim()) {
      setPubErr('Vui lòng chọn hoặc nhập mã bố trí mặt đường cần công bố.');
      return;
    }
    if (!isValidHex64(layoutHash)) {
      setPubErr('Cần mã băm nội dung hợp lệ (64 ký tự thập lục phân) của bố trí mặt đường.');
      return;
    }
    if (!pubReason.trim()) {
      setPubErr('Vui lòng nhập lý do công bố bản đồ hình học.');
      return;
    }
    setPubBusy(true);
    try {
      const published = await publishGeometryMap(
        projectId,
        {
          layoutRevisionId: layoutRevisionId.trim(),
          publicationMode: pubMode,
          reason: pubReason.trim(),
        },
        layoutHash.trim(),
        pubKey.currentOrNew(),
      );
      pubKey.clear();
      setPubReason('');
      setLookupId(published.publicationId);
      const verified = await getGeometryMapPublication(projectId, published.publicationId);
      setManifest(verified);
      onRememberPublication(verified);
      setLayerPage(null);
    } catch (err) {
      if (!pubKey.isRetryable(err)) pubKey.clear();
      setPubErr(formatExtError(err));
    } finally {
      setPubBusy(false);
    }
  }

  async function handleLoadManifest(targetId: string) {
    const clean = targetId.trim();
    if (!clean) {
      setManifestErr('Vui lòng nhập mã bản công bố bản đồ.');
      return;
    }
    setManifestLoading(true);
    setManifestErr('');
    setLayerPage(null);
    setLayerErr('');
    try {
      const result = await getGeometryMapPublication(projectId, clean);
      setManifest(result);
      onRememberPublication(result);
    } catch (err) {
      setManifestErr(formatExtError(err));
    } finally {
      setManifestLoading(false);
    }
  }

  async function handleLoadLayer(layerKey: string, cursor?: string) {
    if (!manifest || !manifest.contentHash) {
      setLayerErr('Bản công bố chưa có mã băm nội dung để đọc lớp bản đồ.');
      return;
    }
    setLayerLoading(true);
    setLayerErr('');
    try {
      const page = await getGeometryMapLayerPage(
        projectId,
        manifest.publicationId,
        layerKey,
        manifest.contentHash,
        {limit: 25, cursor},
      );
      setLayerPage((prev) =>
        cursor && prev && prev.layer === page.layer
          ? {...page, features: [...prev.features, ...page.features]}
          : page,
      );
    } catch (err) {
      setLayerErr(formatExtError(err));
    } finally {
      setLayerLoading(false);
    }
  }

  return (
    <div className="pm-align-ext__panel">
      <div className="pm-align-ext__grid">
        {canWrite && (
          <article className="pm-align-ext__card">
            <h3>Công bố bản đồ hình học</h3>
            <form className="pm-align-ext__panel" onSubmit={handlePublish}>
              <div className="pm-align-ext__fields">
                {knownLayouts.length > 0 && (
                  <label className="pm-align-ext__field-full">
                    Chọn nhanh bố trí mặt đường
                    <select
                      value={knownLayouts.some((l) => l.id === layoutRevisionId) ? layoutRevisionId : ''}
                      onChange={(e) => handleSelectLayout(e.target.value)}
                    >
                      <option value="">Chọn bố trí đã tải</option>
                      {knownLayouts.map((item) => (
                        <option key={item.id} value={item.id}>
                          {pavementKindLabel(item.kind)} (#{formatShortId(item.id)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Mã bố trí mặt đường
                  <input
                    value={layoutRevisionId}
                    onChange={(e) => setLayoutRevisionId(e.target.value)}
                    placeholder="Nhập mã bố trí mặt đường"
                    required
                  />
                </label>
                <label>
                  Mã băm phiên bản bố trí
                  <input
                    value={layoutHash}
                    onChange={(e) => setLayoutHash(e.target.value)}
                    placeholder="64 ký tự thập lục phân"
                    required
                  />
                </label>
                <label>
                  Chế độ công bố
                  <select
                    value={pubMode}
                    onChange={(e) => setPubMode(e.target.value as 'SAMPLE' | 'OFFICIAL')}
                  >
                    <option value="SAMPLE">Dữ liệu mẫu</option>
                    <option value="OFFICIAL">Chính thức</option>
                  </select>
                </label>
                <label className="pm-align-ext__field-full">
                  Lý do công bố
                  <input
                    value={pubReason}
                    onChange={(e) => setPubReason(e.target.value)}
                    placeholder="Ví dụ: Công bố bản đồ lớp tấm phục vụ kiểm tra hiện trường"
                    required
                  />
                </label>
              </div>
              {pubErr && (
                <p className="pm-align-ext__alert" role="alert">
                  {pubErr}
                </p>
              )}
              <div className="pm-align-ext__actions">
                <button type="submit" className="primary" disabled={pubBusy}>
                  {pubBusy ? 'Đang công bố…' : 'Công bố bản đồ'}
                </button>
              </div>
            </form>
          </article>
        )}

        <article className="pm-align-ext__card">
          <h3>Tra cứu hồ sơ công bố bản đồ</h3>
          <form
            className="pm-align-ext__panel"
            onSubmit={(e) => {
              e.preventDefault();
              void handleLoadManifest(lookupId);
            }}
          >
            <div className="pm-align-ext__fields">
              <label className="pm-align-ext__field-full">
                Mã bản công bố
                <div className="pm-align-ext__inline-row">
                  <input
                    value={lookupId}
                    onChange={(e) => setLookupId(e.target.value)}
                    placeholder="Nhập mã bản công bố bản đồ"
                    required
                  />
                  <button type="submit" className="secondary" disabled={manifestLoading}>
                    {manifestLoading ? 'Đang tải…' : 'Tải hồ sơ công bố'}
                  </button>
                </div>
              </label>
            </div>
            {recentPublications.length > 0 && (
              <div className="pm-align-ext__actions">
                <span className="pm-align-ext__hint">Vừa công bố:</span>
                {recentPublications.map((item) => (
                  <button
                    key={item.publicationId}
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setLookupId(item.publicationId);
                      void handleLoadManifest(item.publicationId);
                    }}
                  >
                    Bản công bố #{formatShortId(item.publicationId)}
                  </button>
                ))}
              </div>
            )}
          </form>

          {manifestErr && (
            <p className="pm-align-ext__alert" role="alert">
              {manifestErr}
            </p>
          )}

          {manifest && (
            <div className="pm-align-ext__detail-box" role="region" aria-label="Thông tin bản công bố bản đồ">
              <div className="pm-align-ext__card-head">
                <h4>Bản công bố bản đồ</h4>
                <div className="pm-align-ext__actions">
                  <StatusPill tone={manifest.sampleOnly ? 'wait' : 'ok'}>
                    {manifest.sampleOnly ? 'Dữ liệu mẫu' : 'Chính thức'}
                  </StatusPill>
                  <ShortId value={manifest.publicationId} label="mã bản công bố" compact />
                </div>
              </div>
              <dl className="pm-align-ext__kv">
                <div>
                  <dt>SRID gốc</dt>
                  <dd className="pm-align-ext__mono">{manifest.nativeSrid}</dd>
                </div>
                <div>
                  <dt>Trạng thái hệ tọa độ</dt>
                  <dd>{crsStatusLabel(manifest.profileStatus).label}</dd>
                </div>
                <div>
                  <dt>Dung sai hiển thị</dt>
                  <dd className="pm-align-ext__mono">{manifest.displayToleranceMeters} m</dd>
                </div>
                <div>
                  <dt>Trạng thái lý trình</dt>
                  <dd>{chainageStatusLabel(manifest.chainageStatus)}</dd>
                </div>
                {manifest.contentHash && (
                  <div>
                    <dt>Mã băm nội dung</dt>
                    <dd>
                      <ShortId value={manifest.contentHash} label="mã băm bản đồ" compact />
                    </dd>
                  </div>
                )}
              </dl>

              {manifest.layers && manifest.layers.length > 0 && (
                <div className="rgTableScroll pm-align-ext__table-wrap">
                  <table className="pm-align-ext__table" aria-label="Danh sách lớp dữ liệu bản đồ">
                    <thead>
                      <tr>
                        <th scope="col">Lớp bản đồ</th>
                        <th scope="col">Trạng thái</th>
                        <th scope="col">Số đối tượng</th>
                        <th scope="col">Tra cứu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {manifest.layers.map((layer) => {
                        const statusMeta = mapLayerStatusLabel(layer.status);
                        return (
                          <tr key={layer.key}>
                            <td>{mapLayerLabel(layer.key)}</td>
                            <td>
                              <StatusPill tone={statusMeta.tone}>{statusMeta.label}</StatusPill>
                            </td>
                            <td className="pm-align-ext__mono">{layer.count}</td>
                            <td>
                              <button
                                type="button"
                                className="secondary"
                                onClick={() => void handleLoadLayer(layer.key)}
                                disabled={layerLoading}
                              >
                                Xem đối tượng
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </article>
      </div>

      {layerErr && (
        <p className="pm-align-ext__alert" role="alert">
          {layerErr}
        </p>
      )}

      {layerPage && (
        <article className="pm-align-ext__card" role="region" aria-label="Danh sách đối tượng lớp bản đồ">
          <div className="pm-align-ext__card-head">
            <h3>
              Đối tượng lớp: {mapLayerLabel(layerPage.layer)} ({layerPage.features.length})
            </h3>
            {layerPage.nextCursor && (
              <button
                type="button"
                className="secondary"
                disabled={layerLoading}
                onClick={() => void handleLoadLayer(layerPage.layer, layerPage.nextCursor ?? undefined)}
              >
                {layerLoading ? 'Đang tải…' : 'Tải trang tiếp'}
              </button>
            )}
          </div>
          {layerPage.features.length === 0 ? (
            <EmptyState title="Lớp bản đồ chưa có đối tượng nào." />
          ) : (
            <div className="rgTableScroll pm-align-ext__table-wrap">
              <table className="pm-align-ext__table" aria-label="Bảng đối tượng lớp bản đồ">
                <thead>
                  <tr>
                    <th scope="col">Mã đối tượng</th>
                    <th scope="col">Kiểu hình học</th>
                    <th scope="col">Khung bao</th>
                  </tr>
                </thead>
                <tbody>
                  {layerPage.features.map((feat) => (
                    <tr key={feat.id}>
                      <td>
                        <ShortId value={feat.id} label="mã đối tượng" compact />
                      </td>
                      <td>{feat.geometry?.type || '—'}</td>
                      <td className="pm-align-ext__mono">
                        {Array.isArray(feat.bbox) && feat.bbox.length >= 4
                          ? feat.bbox.slice(0, 4).map((n) => Number(n).toFixed(2)).join(' · ')
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>
      )}
    </div>
  );
}

// ============================================================================
// Sub-tab 4: Tác động vị trí hình học (Geometry Location Impacts)
// ============================================================================

function LocationImpactsTab({
  projectId,
  roadSections,
  activeRouteVersionId,
  canWrite,
}: {
  projectId: string;
  roadSections: WorkPackageRoadSection[];
  activeRouteVersionId?: string;
  canWrite: boolean;
}) {
  const [impacts, setImpacts] = useState<GeometryImpactView[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');

  const [prevFilter, setPrevFilter] = useState('');
  const [newFilter, setNewFilter] = useState('');

  const [selectedImpact, setSelectedImpact] = useState<GeometryImpactView | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Create impact form state
  const [prevVersionId, setPrevVersionId] = useState('');
  const [newVersionId, setNewVersionId] = useState(activeRouteVersionId ?? '');
  const [impactReason, setImpactReason] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [createErr, setCreateErr] = useState('');
  const createKey = useReplayKey();

  // Decision form state
  const [taskId, setTaskId] = useState('');
  const [decisionAction, setDecisionAction] = useState<'VERIFY' | 'CONTINUE' | 'STOP' | 'REASSIGN'>('VERIFY');
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);
  const [decisionErr, setDecisionErr] = useState('');
  const [decisionResult, setDecisionResult] = useState<GeometryImpactDecisionView | null>(null);
  const decisionKey = useReplayKey();

  const knownVersions = roadSections.filter((r) => Boolean(r.currentVersionId));

  const loadImpacts = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setListError('');
      try {
        const list = await listGeometryLocationImpacts(
          projectId,
          {
            previousRouteVersionId: prevFilter.trim() || undefined,
            newRouteVersionId: newFilter.trim() || undefined,
          },
          signal,
        );
        if (signal?.aborted) return;
        setImpacts(Array.isArray(list) ? list : []);
      } catch (err) {
        if (signal?.aborted) return;
        setListError(formatExtError(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [projectId, prevFilter, newFilter],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadImpacts(controller.signal);
    return () => controller.abort();
  }, [loadImpacts]);

  async function handleInspectImpact(impactId: string) {
    setDetailLoading(true);
    setListError('');
    setDecisionResult(null);
    setDecisionErr('');
    try {
      const detail = await getGeometryLocationImpact(projectId, impactId);
      setSelectedImpact(detail);
      if (detail.references?.[0]?.id && !taskId) {
        setTaskId(detail.references[0].id);
      }
    } catch (err) {
      setListError(formatExtError(err));
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleCreateImpact(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || createBusy) return;
    setCreateErr('');
    if (!prevVersionId.trim() || !newVersionId.trim() || !impactReason.trim()) {
      setCreateErr('Vui lòng nhập đầy đủ phiên bản tuyến cũ, phiên bản tuyến mới và lý do đánh giá.');
      return;
    }
    setCreateBusy(true);
    try {
      const created = await createGeometryLocationImpact(
        projectId,
        {
          previousRouteVersionId: prevVersionId.trim(),
          newRouteVersionId: newVersionId.trim(),
          reason: impactReason.trim(),
        },
        createKey.currentOrNew(),
      );
      createKey.clear();
      setImpactReason('');
      await loadImpacts();
      const verified = await getGeometryLocationImpact(projectId, created.id);
      setSelectedImpact(verified);
    } catch (err) {
      if (!createKey.isRetryable(err)) createKey.clear();
      setCreateErr(formatExtError(err));
    } finally {
      setCreateBusy(false);
    }
  }

  async function handleDecideImpact(event: FormEvent) {
    event.preventDefault();
    if (!canWrite || !selectedImpact || decisionBusy) return;
    setDecisionErr('');
    setDecisionResult(null);
    if (!taskId.trim() || !decisionReason.trim()) {
      setDecisionErr('Vui lòng chọn hoặc nhập mã nhiệm vụ chịu tác động và lý do quyết định.');
      return;
    }
    setDecisionBusy(true);
    try {
      const result = await decideGeometryLocationImpact(
        projectId,
        selectedImpact.id,
        {
          taskId: taskId.trim(),
          action: decisionAction,
          reason: decisionReason.trim(),
        },
        decisionKey.currentOrNew(),
      );
      decisionKey.clear();
      setDecisionResult(result);
      setDecisionReason('');
      const refreshed = await getGeometryLocationImpact(projectId, selectedImpact.id);
      setSelectedImpact(refreshed);
    } catch (err) {
      if (!decisionKey.isRetryable(err)) decisionKey.clear();
      setDecisionErr(formatExtError(err));
    } finally {
      setDecisionBusy(false);
    }
  }

  return (
    <div className="pm-align-ext__panel">
      <div className="pm-align-ext__grid">
        {/* Impact List */}
        <article className="pm-align-ext__card">
          <div className="pm-align-ext__card-head">
            <h3>Danh sách hồ sơ tác động vị trí</h3>
            <button type="button" className="secondary" onClick={() => void loadImpacts()} disabled={loading}>
              <RefreshCw size={14} aria-hidden="true" />
              Làm mới
            </button>
          </div>

          <div className="pm-align-ext__fields">
            <label>
              Lọc theo phiên bản tuyến cũ
              <input
                value={prevFilter}
                onChange={(e) => setPrevFilter(e.target.value)}
                placeholder="Để trống để xem tất cả"
              />
            </label>
            <label>
              Lọc theo phiên bản tuyến mới
              <input
                value={newFilter}
                onChange={(e) => setNewFilter(e.target.value)}
                placeholder="Để trống để xem tất cả"
              />
            </label>
          </div>

          {listError && (
            <p className="pm-align-ext__alert" role="alert">
              {listError}
            </p>
          )}

          {loading ? (
            <LoadingState label="Đang tải danh sách tác động vị trí…" />
          ) : impacts.length === 0 ? (
            <EmptyState title="Chưa có hồ sơ tác động vị trí">
              Khi cập nhật phiên bản hình học tuyến, bạn có thể tạo đánh giá tác động đối với các nhiệm vụ đang mở.
            </EmptyState>
          ) : (
            <div className="rgTableScroll pm-align-ext__table-wrap">
              <table className="pm-align-ext__table" aria-label="Danh sách tác động vị trí hình học">
                <thead>
                  <tr>
                    <th scope="col">Mã hồ sơ</th>
                    <th scope="col">Bản cũ → Bản mới</th>
                    <th scope="col">Chịu tác động</th>
                    <th scope="col">Thời điểm</th>
                    <th scope="col">Chi tiết</th>
                  </tr>
                </thead>
                <tbody>
                  {impacts.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <ShortId value={row.id} label="mã tác động vị trí" compact />
                      </td>
                      <td>
                        <ShortId value={row.previousRouteVersionId} label="mã phiên bản cũ" compact /> →{' '}
                        <ShortId value={row.newRouteVersionId} label="mã phiên bản mới" compact />
                      </td>
                      <td className="pm-align-ext__mono">{row.references?.length ?? 0}</td>
                      <td>{formatDateTime(row.recordedAt)}</td>
                      <td>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => void handleInspectImpact(row.id)}
                          disabled={detailLoading}
                        >
                          Xem chi tiết
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        {/* Create Impact */}
        {canWrite && (
          <article className="pm-align-ext__card">
            <h3>Tạo đánh giá tác động vị trí mới</h3>
            <form className="pm-align-ext__panel" onSubmit={handleCreateImpact}>
              <div className="pm-align-ext__fields">
                {knownVersions.length > 0 && (
                  <label className="pm-align-ext__field-full">
                    Điền nhanh phiên bản mới từ tuyến hiện hành
                    <select
                      value={
                        knownVersions.some((r) => r.currentVersionId === newVersionId) ? newVersionId : ''
                      }
                      onChange={(e) => {
                        if (e.target.value) setNewVersionId(e.target.value);
                      }}
                    >
                      <option value="">Chọn tuyến hiện hành</option>
                      {knownVersions.map((row) => (
                        <option key={row.roadSectionId} value={row.currentVersionId ?? ''}>
                          {sectionOptionLabel(row)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Mã phiên bản tuyến cũ
                  <input
                    value={prevVersionId}
                    onChange={(e) => setPrevVersionId(e.target.value)}
                    placeholder="Nhập mã phiên bản tuyến trước đó"
                    required
                  />
                </label>
                <label>
                  Mã phiên bản tuyến mới
                  <input
                    value={newVersionId}
                    onChange={(e) => setNewVersionId(e.target.value)}
                    placeholder="Nhập mã phiên bản tuyến mới"
                    required
                  />
                </label>
                <label className="pm-align-ext__field-full">
                  Lý do đánh giá tác động
                  <input
                    value={impactReason}
                    onChange={(e) => setImpactReason(e.target.value)}
                    placeholder="Ví dụ: Rà soát các nhiệm vụ hiện trường sau khi thay đổi tim tuyến"
                    required
                  />
                </label>
              </div>
              {createErr && (
                <p className="pm-align-ext__alert" role="alert">
                  {createErr}
                </p>
              )}
              <div className="pm-align-ext__actions">
                <button type="submit" className="primary" disabled={createBusy}>
                  {createBusy ? 'Đang đánh giá…' : 'Tạo đánh giá tác động'}
                </button>
              </div>
            </form>
          </article>
        )}
      </div>

      {/* Selected Impact Detail & Decision Form */}
      {selectedImpact && (
        <article className="pm-align-ext__card" role="region" aria-label="Chi tiết tác động vị trí và quyết định xử lý">
          <div className="pm-align-ext__card-head">
            <h3>Chi tiết tác động vị trí</h3>
            <ShortId value={selectedImpact.id} label="mã tác động vị trí" compact />
          </div>

          <dl className="pm-align-ext__kv">
            <div>
              <dt>Phiên bản tuyến cũ</dt>
              <dd>
                <ShortId value={selectedImpact.previousRouteVersionId} label="mã phiên bản cũ" compact />
              </dd>
            </div>
            <div>
              <dt>Phiên bản tuyến mới</dt>
              <dd>
                <ShortId value={selectedImpact.newRouteVersionId} label="mã phiên bản mới" compact />
              </dd>
            </div>
            <div>
              <dt>Ghi nhận lúc</dt>
              <dd>{formatDateTime(selectedImpact.recordedAt)}</dd>
            </div>
          </dl>

          {selectedImpact.references && selectedImpact.references.length > 0 ? (
            <div className="rgTableScroll pm-align-ext__table-wrap">
              <table className="pm-align-ext__table" aria-label="Danh sách hồ sơ chịu tác động">
                <thead>
                  <tr>
                    <th scope="col">Loại hồ sơ</th>
                    <th scope="col">Mã hồ sơ</th>
                    <th scope="col">Mức sẵn sàng</th>
                    <th scope="col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedImpact.references.map((ref) => {
                    const meta = readinessStatusLabel(ref.readiness);
                    return (
                      <tr key={`${ref.kind}:${ref.id}`}>
                        <td>{affectedRefKindLabel(ref.kind)}</td>
                        <td>
                          <ShortId value={ref.id} label="mã hồ sơ chịu tác động" compact />
                        </td>
                        <td>
                          <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => setTaskId(ref.id)}
                          >
                            Chọn xử lý
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="pm-align-ext__hint">Không có nhiệm vụ hay hồ sơ nào chịu ảnh hưởng từ thay đổi này.</p>
          )}

          {canWrite && (
            <form className="pm-align-ext__panel" onSubmit={handleDecideImpact}>
              <h4>Ghi nhận quyết định xử lý tác động</h4>
              <div className="pm-align-ext__fields">
                <label>
                  Mã nhiệm vụ chịu tác động
                  <input
                    value={taskId}
                    onChange={(e) => setTaskId(e.target.value)}
                    placeholder="Chọn từ bảng trên hoặc nhập mã nhiệm vụ"
                    required
                  />
                </label>
                <label>
                  Hành động xử lý
                  <select
                    value={decisionAction}
                    onChange={(e) =>
                      setDecisionAction(e.target.value as 'VERIFY' | 'CONTINUE' | 'STOP' | 'REASSIGN')
                    }
                  >
                    <option value="VERIFY">Xác minh lại vị trí</option>
                    <option value="CONTINUE">Tiếp tục thực hiện</option>
                    <option value="STOP">Tạm dừng nhiệm vụ</option>
                    <option value="REASSIGN">Phân công lại</option>
                  </select>
                </label>
                <label className="pm-align-ext__field-full">
                  Lý do quyết định
                  <input
                    value={decisionReason}
                    onChange={(e) => setDecisionReason(e.target.value)}
                    placeholder="Ví dụ: Yêu cầu kiểm tra lại tọa độ hiện trường theo phiên bản tuyến mới"
                    required
                  />
                </label>
              </div>
              {decisionErr && (
                <p className="pm-align-ext__alert" role="alert">
                  {decisionErr}
                </p>
              )}
              {decisionResult && (
                <div className="pm-align-ext__status" role="status">
                  <span>
                    Đã ghi nhận quyết định: <strong>{impactActionLabel(decisionResult.action)}</strong>
                  </span>
                  <StatusPill tone={executionStatusLabel(decisionResult.executionStatus).tone}>
                    {executionStatusLabel(decisionResult.executionStatus).label}
                  </StatusPill>
                  <ShortId value={decisionResult.id} label="mã quyết định" compact />
                </div>
              )}
              <div className="pm-align-ext__actions">
                <button type="submit" className="primary" disabled={decisionBusy}>
                  {decisionBusy ? 'Đang ghi nhận…' : 'Xác nhận quyết định'}
                </button>
              </div>
            </form>
          )}
        </article>
      )}
    </div>
  );
}

export default PmAlignmentExtensions;
