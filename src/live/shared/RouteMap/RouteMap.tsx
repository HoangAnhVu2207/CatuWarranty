import {useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType} from 'react';
import {Compass, Eye, Layers, RotateCw} from 'lucide-react';
import './RouteMap.scss';
import {validArea, validLine, segmentColors, type Line, type Position, type Segment, type WidthProfile} from '../../Geometry/geometry.api';
import {segmentRing} from '../../core/segmentRing';
import {RoadSurface180Viewer} from './RoadSurface180Viewer';
import {loadProjectSurfaceFrames, type SurfaceFrame} from './surface-frames.api';
import type {RouteMapEngineApi, SegmentFeature, SegmentShape} from './RouteMapEngine';

type RouteMapEngineComponent = ComponentType<ComponentProps<typeof import('./RouteMapEngine').default>>;
let cachedEngineComponent: RouteMapEngineComponent | null = null;

const emptySegments: Segment[] = [];
const emptyWidthProfile: WidthProfile[] = [];
const noSelection = '';

function shapePositions(shape: SegmentShape): Position[] {
  if (shape.type === 'MultiPolygon') return shape.coordinates.flat(2);
  if (shape.type === 'Polygon') return shape.coordinates.flat();
  return shape.coordinates;
}

function fmtKmStation(meters: number): string {
  const r = Math.round(Math.abs(meters));
  return `${meters < 0 ? '−' : ''}Km ${Math.floor(r / 1000)}+${String(r % 1000).padStart(3, '0')}`;
}

export type RouteMapStatus = 'loading' | 'ready' | 'failed';

export default function RouteMap({
  line, segments = emptySegments, widthProfile = emptyWidthProfile, selected = noSelection, onSelect, position,
  project, surfaceFrames, pavementGeoJson, hasExternalSegmentPicker = false, onStatusChange,
  compactSurfacePanLabel = false,
}: {
  line?: Line;
  segments?: Segment[];
  widthProfile?: WidthProfile[];
  selected?: string;
  onSelect?: (id: string) => void;
  position?: Position;
  project?: string;
  surfaceFrames?: SurfaceFrame[];
  pavementGeoJson?: {type: 'FeatureCollection'; features: unknown[]};
  hasExternalSegmentPicker?: boolean;
  onStatusChange?: (status: RouteMapStatus) => void;
  compactSurfacePanLabel?: boolean;
}) {
  const mapRootRef = useRef<HTMLDivElement>(null);
  const element = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HTMLDivElement>(null);
  const failedStatusRef = useRef<HTMLParagraphElement>(null);
  const hudFailedRef = useRef<HTMLDivElement>(null);
  const engineApiRef = useRef<RouteMapEngineApi | null>(null);
  const toolbarHeightRef = useRef<number>(46);
  const hudHeightRef = useRef<number>(0);
  const lostControlRef = useRef<HTMLElement | null>(null);
  const lostControlSourceRef = useRef<'toolbar' | 'hud' | null>(null);
  const desc180Id = useId();

  const [EngineComponent, setEngineComponent] = useState<RouteMapEngineComponent | null>(() => cachedEngineComponent);
  const [chunkFailed, setChunkFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [failedSlotHeight, setFailedSlotHeight] = useState<number>(46);
  const [failedHudHeight, setFailedHudHeight] = useState<number>(0);
  const [hudFocusPrimary, setHudFocusPrimary] = useState(false);
  const [tileError, setTileError] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number | null>(null);
  const [basemap, setBasemap] = useState<'vector' | 'satellite'>('vector');
  const [showPavement, setShowPavement] = useState(false);
  const [cursorReadout, setCursorReadout] = useState<{lat: number; lng: number; station: number | null} | null>(null);
  const [view180, setView180] = useState(false);
  const [baseBearing, setBaseBearing] = useState(0);
  const [angleOffset, setAngleOffset] = useState(0);
  const [pitch, setPitch] = useState(0);
  const [loadedFrames, setLoadedFrames] = useState<SurfaceFrame[]>([]);
  const [fallbackVideoHref, setFallbackVideoHref] = useState<string | undefined>();
  const [framesLoading, setFramesLoading] = useState(false);
  const [activeFrameIndex, setActiveFrameIndex] = useState(0);

  const effectiveFrames = surfaceFrames ?? loadedFrames;
  const lng = position?.[0];
  const lat = position?.[1];
  const isPositionMap = lng !== undefined && lat !== undefined;

  const road = validLine(line) ? line : undefined;
  const features = useMemo(() => {
    const segFeatures = segments.flatMap<SegmentFeature>((segment, index) => {
      const shape = segment.wgs84Geometry;
      const properties = {segmentId: segment.id, color: segmentColors[index % segmentColors.length]};
      if (validArea(shape)) return [{type: 'Feature', properties: {...properties, outline: 'published'}, geometry: shape}];
      if (!validLine(shape)) return [];
      const ring = segmentRing(segment, shape, widthProfile);
      const area = ring && {type: 'Polygon' as const, coordinates: [ring]};
      if (validArea(area)) return [{type: 'Feature', properties: {...properties, outline: 'width'}, geometry: area}];
      return [{type: 'Feature', properties: {...properties, outline: 'none'}, geometry: shape}];
    });
    if (segFeatures.length > 0 || !road || widthProfile.length === 0) return segFeatures;
    // Khi tuyến có bề rộng mặt đường (VD 3m -> ±1.5m mỗi bên tim tuyến) nhưng phân đoạn chưa có hình học WGS84,
    // vẫn vẽ khung bao hành lang (outline-only, không fill) bao quanh tim tuyến để xem trực tiếp trên bản đồ.
    const fromOffsetMeters = Math.min(...widthProfile.map(w => w.fromOffsetMeters));
    const toOffsetMeters = Math.max(...widthProfile.map(w => w.toOffsetMeters));
    if (!Number.isFinite(fromOffsetMeters) || !Number.isFinite(toOffsetMeters) || toOffsetMeters <= fromOffsetMeters) {
      return segFeatures;
    }
    const syntheticCorridor: Segment = {
      id: '__corridor__',
      sequence: 0,
      startStationMeters: fromOffsetMeters,
      endStationMeters: toOffsetMeters,
      fromOffsetMeters,
      toOffsetMeters,
    };
    const ring = segmentRing(syntheticCorridor, road, widthProfile);
    const area = ring && {type: 'Polygon' as const, coordinates: [ring]};
    if (!validArea(area)) return segFeatures;
    return [{
      type: 'Feature' as const,
      properties: {segmentId: '__corridor__', color: '#c2410c', outline: 'width' as const},
      geometry: area,
    }];
  }, [segments, widthProfile, road]);
  const centerlines = useMemo(() => road ? [road] : segments.flatMap(({wgs84Geometry}) =>
    validLine(wgs84Geometry) ? [wgs84Geometry] : []), [road, segments]);
  const coords = useMemo(() => [
    ...(road?.coordinates ?? []), ...features.flatMap(feature => shapePositions(feature.geometry)),
  ], [road, features]);
  const outlineCount = features.filter(feature => feature.properties.outline !== 'none').length;

  useEffect(() => {
    if (surfaceFrames || !project || !view180) return;
    let alive = true;
    setFramesLoading(true);
    void loadProjectSurfaceFrames(project).then(result => {
      if (!alive) return;
      setLoadedFrames(result.frames);
      setFallbackVideoHref(result.fallbackVideoHref);
      setFramesLoading(false);
    }).catch(() => {
      if (alive) setFramesLoading(false);
    });
    return () => { alive = false; };
  }, [project, surfaceFrames, view180]);

  const mapFailed = failed || chunkFailed;
  const renderStatus: RouteMapStatus = mapFailed ? 'failed' : ready ? 'ready' : 'loading';
  const failedReason = chunkFailed ? 'chunk' : failed ? 'webgl' : 'none';

  useEffect(() => {
    onStatusChange?.(renderStatus);
  }, [onStatusChange, renderStatus]);

  useEffect(() => () => {
    onStatusChange?.('loading');
  }, [onStatusChange]);
  const failedMessage = chunkFailed
    ? 'Không tải được bản đồ. Bạn vẫn có thể xem phần còn lại của trang.'
    : isPositionMap
      ? 'Không tải được bản đồ. Tọa độ vẫn hiển thị bên trên.'
      : hasExternalSegmentPicker
        ? 'Không tải được bản đồ. Bạn vẫn có thể chọn đoạn theo lý trình.'
        : 'Không tải được bản đồ. Bạn vẫn có thể xem phần còn lại của trang.';

  const captureDisappearingFocus = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && hudRef.current?.contains(active)) {
      lostControlRef.current = active;
      lostControlSourceRef.current = 'hud';
    } else if (
      active instanceof HTMLElement && (
        toolbarRef.current?.contains(active)
        || element.current?.contains(active)
      )
    ) {
      lostControlRef.current = active;
      lostControlSourceRef.current = 'toolbar';
    } else {
      lostControlRef.current = null;
      lostControlSourceRef.current = null;
    }
  }, []);

  const handleWebglFailed = useCallback((next: boolean) => {
    if (next) captureDisappearingFocus();
    setFailed(next);
  }, [captureDisappearingFocus]);

  useEffect(() => {
    if (EngineComponent || chunkFailed) return;
    let alive = true;
    import('./RouteMapEngine')
      .then(mod => {
        cachedEngineComponent = mod.default;
        if (alive) setEngineComponent(() => mod.default);
      })
      .catch(() => {
        if (alive) {
          captureDisappearingFocus();
          setChunkFailed(true);
        }
      });
    return () => { alive = false; };
  }, [EngineComponent, chunkFailed, captureDisappearingFocus]);

  useLayoutEffect(() => {
    if (!mapFailed && toolbarRef.current) {
      const h = Math.round(toolbarRef.current.getBoundingClientRect().height);
      if (h > 0) toolbarHeightRef.current = h;
    }
    if (!mapFailed && hudRef.current) {
      const hh = Math.round(hudRef.current.getBoundingClientRect().height);
      if (hh > 0) hudHeightRef.current = hh;
    } else if (!view180) {
      hudHeightRef.current = 0;
    }
  });

  useLayoutEffect(() => {
    if (!mapFailed) {
      setHudFocusPrimary(false);
      return;
    }
    const nextHudHeight = view180 && !isPositionMap ? hudHeightRef.current : 0;
    setFailedSlotHeight(Math.max(46, toolbarHeightRef.current));
    setFailedHudHeight(nextHudHeight);
    const prev = lostControlRef.current;
    const source = lostControlSourceRef.current;
    lostControlRef.current = null;
    lostControlSourceRef.current = null;
    const useHudTarget = source === 'hud' && nextHudHeight > 0;
    setHudFocusPrimary(useHudTarget);
    const active = document.activeElement;
    const userMovedElsewhere = Boolean(active && active !== document.body && !mapRootRef.current?.contains(active));
    const prevLost = Boolean(prev && (!document.contains(prev) || element.current?.contains(prev)));
    if (prevLost && !userMovedElsewhere) {
      if (useHudTarget) {
        queueMicrotask(() => hudFailedRef.current?.focus({preventScroll: true}));
      } else {
        failedStatusRef.current?.focus({preventScroll: true});
      }
    }
  }, [mapFailed, view180, isPositionMap]);

  function exit180View() {
    engineApiRef.current?.exit180();
  }

  function toggle180Mode() {
    if (view180) {
      exit180View();
      return;
    }
    const shape = features.find(feature => feature.properties.segmentId === selected)?.geometry;
    const targetPts = shape ? shapePositions(shape) : coords;
    if (targetPts.length > 1) engineApiRef.current?.enter180(targetPts);
  }

  function selectSurfaceFrame(nextIndex: number) {
    setActiveFrameIndex(nextIndex);
    const frame = effectiveFrames[nextIndex];
    if (frame?.position && !mapFailed) engineApiRef.current?.focusFrame(frame.position);
  }

  function refreshSurfaceFrames() {
    if (!project) return;
    setFramesLoading(true);
    void loadProjectSurfaceFrames(project, true).then(result => {
      setLoadedFrames(result.frames);
      setFallbackVideoHref(result.fallbackVideoHref);
      setFramesLoading(false);
    }).catch(() => setFramesLoading(false));
  }

  return <div ref={mapRootRef} className="routeMap" data-map-ready={ready ? 'true' : 'false'} data-map-failed={mapFailed ? 'true' : 'false'} data-map-error={failedReason}>
    {mapFailed ? (
      <p
        ref={failedStatusRef}
        tabIndex={-1}
        className="routeMapFailedBar"
        role={hudFocusPrimary ? undefined : 'status'}
        data-testid="route-map-failed"
        data-error-kind={failedReason}
        style={{minHeight: `${failedSlotHeight}px`}}
      >
        {failedMessage}
      </p>
    ) : (
      <div ref={toolbarRef} className="routeMapToolbar" role="toolbar" aria-label="Điều khiển bản đồ" data-ready={ready ? 'true' : 'false'}>
        {!isPositionMap && <button type="button" className="secondary routeMapReset"
          aria-disabled={!ready ? 'true' : undefined}
          onClick={() => { if (ready) exit180View(); }}>Toàn tuyến</button>}
        {(coords.length > 1 || Boolean(project) || Boolean(surfaceFrames?.length)) && <>
          <button type="button"
            className={'secondary routeMap180Btn' + (view180 ? ' isActive' : '')}
            aria-pressed={view180}
            aria-describedby={desc180Id}
            aria-disabled={!ready ? 'true' : undefined}
            onClick={() => {
              if (!ready) return;
              if (view180) { exit180View(); return; }
              if (coords.length > 1) toggle180Mode();
              else setView180(true);
            }}>
            <Eye size={14} aria-hidden="true"/>Góc nhìn 180°
          </button>
          <span id={desc180Id} className="routeMapSrOnly">Góc nhìn từ trên xuống 90° dọc tuyến</span>
        </>}
        <div className="routeMapLayerSwitch" role="group" aria-label="Chọn lớp nền bản đồ">
          <button type="button" aria-pressed={basemap === 'vector'} aria-disabled={!ready ? 'true' : undefined}
            onClick={() => { if (ready) setBasemap('vector'); }}>Bản đồ nền</button>
          <button type="button" aria-pressed={basemap === 'satellite'} aria-disabled={!ready ? 'true' : undefined}
            onClick={() => { if (ready) setBasemap('satellite'); }}>Vệ tinh</button>
        </div>
        {Boolean(pavementGeoJson?.features.length) && <button type="button"
          className={'secondary routeMap180Btn' + (showPavement ? ' isActive' : '')}
          aria-pressed={showPavement}
          aria-disabled={!ready ? 'true' : undefined}
          onClick={() => { if (ready) setShowPavement(v => !v); }}>
          <Layers size={14} aria-hidden="true"/>Tấm &amp; Khe bê tông
        </button>}
      </div>
    )}

    <div className="routeMapCanvasWrap">
      <div ref={element} className="routeDrawing" data-segment={selected} data-ready={ready}
        data-zoom={zoomLevel !== null ? String(zoomLevel) : ''}
        data-view-mode={view180 ? '180' : '2d'}
        data-bearing-offset={angleOffset}
        data-centerline-count={centerlines.length} data-outline-count={outlineCount}
        inert={mapFailed || undefined}
        role="region" aria-label={isPositionMap ? 'Bản đồ vị trí thiết bị bay' : 'Bản đồ tim tuyến và đoạn đường'}/>

      {!ready && !mapFailed && <div className="routeMapLoadingOverlay" aria-hidden="true">
        <span>Đang tải bản đồ…</span>
      </div>}

      {EngineComponent && !chunkFailed && <EngineComponent
        containerRef={element}
        apiRef={engineApiRef}
        centerlines={centerlines}
        features={features}
        segments={segments}
        coords={coords}
        selected={selected}
        onSelect={onSelect}
        lng={lng}
        lat={lat}
        basemap={basemap}
        showPavement={showPavement}
        pavementGeoJson={pavementGeoJson}
        ready={ready}
        view180={view180}
        baseBearing={baseBearing}
        angleOffset={angleOffset}
        pitch={pitch}
        effectiveFrames={effectiveFrames}
        activeFrameIndex={activeFrameIndex}
        onReady={setReady}
        onFailed={handleWebglFailed}
        onTileError={setTileError}
        onZoom={setZoomLevel}
        onCursorReadout={setCursorReadout}
        onView180Change={setView180}
        onBaseBearingChange={setBaseBearing}
        onAngleOffsetChange={setAngleOffset}
        onPitchChange={setPitch}
        onActiveFrameChange={setActiveFrameIndex}
      />}

      {tileError && !mapFailed && <div className="routeMapTileStatus" role="status" aria-live="polite">
        Chưa tải được nền bản đồ.
      </div>}

      {ready && !mapFailed && cursorReadout && <div className="routeMapCursor" aria-hidden="true">
        <span>{cursorReadout.lat.toFixed(6)}, {cursorReadout.lng.toFixed(6)}</span>
        {cursorReadout.station !== null && <strong>{fmtKmStation(cursorReadout.station)}</strong>}
      </div>}
    </div>

    {ready && !mapFailed && view180 && !isPositionMap && <div ref={hudRef} className="routeMap180Hud" role="region" aria-label="Điều khiển góc nhìn 180 độ từ trên xuống dọc tuyến">
      <div className="routeMap180Top">
        <span className="routeMap180Label">
          <Compass size={14} aria-hidden="true"/>
          Góc nhìn trên xuống 90° · Xoay 180°:{' '}<strong>{angleOffset > 0 ? `+${angleOffset}°` : `${angleOffset}°`}</strong>
        </span>
        <div className="routeMap180Quick">
          <button type="button" onClick={() => engineApiRef.current?.sweepAngle(-90)} aria-pressed={angleOffset === -90}>-90°</button>
          <button type="button" onClick={() => engineApiRef.current?.sweepAngle(0)} aria-pressed={angleOffset === 0}>0° Dọc tuyến</button>
          <button type="button" onClick={() => engineApiRef.current?.sweepAngle(90)} aria-pressed={angleOffset === 90}>+90°</button>
          <button type="button" onClick={() => engineApiRef.current?.flipDirection()} title="Đảo hướng nhìn sang đầu tuyến ngược lại">
            <RotateCw size={12} aria-hidden="true"/>Đảo chiều
          </button>
          <button type="button" onClick={() => engineApiRef.current?.togglePitch()}>{pitch > 10 ? 'Trên xuống 90°' : 'Nghiêng 3D'}</button>
        </div>
      </div>
      <div className="routeMap180SliderRow">
        <span>-90°</span>
        <input
          type="range"
          min={-90}
          max={90}
          step={1}
          value={angleOffset}
          aria-label="Xoay góc nhìn 180 độ dọc tuyến"
          onChange={e => engineApiRef.current?.sweepAngle(Number(e.target.value))}
        />
        <span>+90°</span>
      </div>
    </div>}

    {mapFailed && view180 && !isPositionMap && failedHudHeight > 0 && (
      <div
        ref={hudFailedRef}
        tabIndex={-1}
        className="routeMapHudFailed"
        role={hudFocusPrimary ? 'status' : undefined}
        data-testid="route-map-hud-failed"
        style={{minHeight: `${failedHudHeight}px`}}
      >
        <span>Điều khiển xoay 180° tạm ngừng do bản đồ gặp sự cố. Bạn vẫn có thể xem ảnh bề mặt hoặc thao tác các mục còn khả dụng bên dưới.</span>
      </div>
    )}

    {(ready || mapFailed) && view180 && (Boolean(project) || Boolean(surfaceFrames)) && <RoadSurface180Viewer
      project={project}
      frames={effectiveFrames}
      loading={framesLoading}
      activeIndex={activeFrameIndex}
      angleOffset={angleOffset}
      fallbackVideoHref={fallbackVideoHref}
      onSelectIndex={selectSurfaceFrame}
      onAngleChange={v => {
        if (engineApiRef.current && !mapFailed) engineApiRef.current.sweepAngle(v);
        else setAngleOffset(v);
      }}
      onRefresh={project ? refreshSurfaceFrames : undefined}
      compactSurfacePanLabel={compactSurfacePanLabel}
    />}

    {!isPositionMap && !view180 && coords.length > 1 &&
      <p className={'routeMapHint' + (mapFailed ? ' isHidden' : '')} aria-hidden={mapFailed || undefined}>
        Nhấp trực tiếp vào tuyến đường, đoạn tuyến hoặc bấm "Góc nhìn 180°" để xem bề mặt đường từ ảnh AI cắt (Bản đồ nền).
      </p>}
    {features.some(feature => feature.properties.outline === 'width') &&
      <p className={'routeMapHint' + (mapFailed ? ' isHidden' : '')} aria-hidden={mapFailed || undefined}>
        Viền dựng theo tim tuyến và bề rộng đã xác nhận mang tính minh họa.
      </p>}
    {features.length > outlineCount &&
      <p className={'routeMapHint' + (mapFailed ? ' isHidden' : '')} aria-hidden={mapFailed || undefined}>
        Thiếu bề rộng đã xác nhận để vẽ viền cho một số đoạn. Các đoạn này hiển thị bằng tim tuyến.
      </p>}
  </div>;
}
