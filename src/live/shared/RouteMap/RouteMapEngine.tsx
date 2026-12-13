import {useCallback, useEffect, useRef, type MutableRefObject, type RefObject} from 'react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import {type Line, type Position, type Segment} from '../../Geometry/geometry.api';
import {type SurfaceFrame} from './surface-frames.api';

maplibregl.setWorkerUrl(workerUrl);

const MAPLIBRE_VECTOR_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const SATELLITE_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';

export type SegmentShape = NonNullable<Segment['wgs84Geometry']>;
export type SegmentFeature = {
  type: 'Feature';
  geometry: SegmentShape;
  properties: {segmentId: string; color: string; outline: 'published' | 'width' | 'none'};
};

export type RouteMapEngineApi = {
  enter180: (points: Position[], focusCenter?: Position) => void;
  exit180: () => void;
  sweepAngle: (nextOffset: number) => void;
  flipDirection: () => void;
  togglePitch: () => void;
  focusFrame: (pos: Position) => void;
};

const noSelection = '';
const selectedLayers = ['selected', 'selection-outline'];
const interactionLayers = ['target', 'target-line', 'route-hit'];
const selectionFilter = (id: string): maplibregl.FilterSpecification => ['==', ['get', 'segmentId'], id];
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const programmaticCameraEvent = {programmaticCamera: true};

function isProgrammaticCameraEvent(event: unknown): boolean {
  return Boolean(event && typeof event === 'object' && (event as {programmaticCamera?: boolean}).programmaticCamera);
}

let cachedVectorStylePromise: Promise<maplibregl.StyleSpecification | null> | null = null;
function loadVectorStyle(): Promise<maplibregl.StyleSpecification | null> {
  if (!cachedVectorStylePromise) {
    cachedVectorStylePromise = fetch(MAPLIBRE_VECTOR_STYLE_URL)
      .then(res => {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json() as Promise<maplibregl.StyleSpecification>;
      })
      .catch(() => {
        cachedVectorStylePromise = null;
        return null;
      });
  }
  return cachedVectorStylePromise;
}

export function shapePositions(shape: SegmentShape): Position[] {
  if (shape.type === 'MultiPolygon') return shape.coordinates.flat(2);
  if (shape.type === 'Polygon') return shape.coordinates.flat();
  return shape.coordinates;
}

function boundsOf(points: Position[]) {
  const bounds = new maplibregl.LngLatBounds(points[0], points[0]);
  for (const point of points) bounds.extend(point);
  return bounds;
}

function computeBearing(points: Position[]): number {
  if (points.length < 2) return 0;
  const start = points[0];
  let end = points[points.length - 1];
  if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 1e-9) {
    let maxDist = -1;
    for (const pt of points) {
      const d = Math.hypot(pt[0] - start[0], pt[1] - start[1]);
      if (d > maxDist) { maxDist = d; end = pt; }
    }
  }
  const [lng1, lat1] = start;
  const [lng2, lat2] = end;
  const r = Math.PI / 180;
  const dLng = (lng2 - lng1) * r;
  const y = Math.sin(dLng) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r)
    - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos(dLng);
  return ((Math.atan2(y, x) / r) + 360) % 360;
}

function angleDelta(target: number, base: number): number {
  let d = ((target - base + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

function clamp180(offsetDeg: number): number {
  return Math.max(-90, Math.min(90, Math.round(offsetDeg)));
}

function normalizeBearing(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function buildFovCone(center: Position, headingDeg: number, radiusMeters = 42, halfAngleDeg = 48): Position[] {
  const [lng, lat] = center;
  const latScale = 1 / 111_320;
  const lngScale = 1 / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const ring: Position[] = [[lng, lat]];
  for (let step = -halfAngleDeg; step <= halfAngleDeg; step += 12) {
    const rad = ((headingDeg + step) * Math.PI) / 180;
    ring.push([
      lng + Math.sin(rad) * radiusMeters * lngScale,
      lat + Math.cos(rad) * radiusMeters * latScale,
    ]);
  }
  ring.push([lng, lat]);
  return ring;
}

function centerOf(points: Position[]): Position {
  const b = boundsOf(points);
  const c = b.getCenter();
  return [c.lng, c.lat];
}

function fit(map: maplibregl.Map, points: Position[], duration = reducedMotion() ? 0 : 280) {
  if (points.length > 1) {
    map.fitBounds(boundsOf(points), {padding: 44, maxZoom: 18, pitch: 0, bearing: 0, duration});
  }
}

function haversineMeters(a: Position, b: Position): number {
  const R = 6_371_000;
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLng = (b[0] - a[0]) * r;
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h = s1 * s1 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

function projectStationMeters(point: Position, lineCoords: Position[], baseStationMeters = 0): number | null {
  if (lineCoords.length < 2) return null;
  let acc = 0;
  let bestDist = Infinity;
  let bestStation = 0;
  for (let i = 0; i < lineCoords.length - 1; i++) {
    const a = lineCoords[i];
    const b = lineCoords[i + 1];
    const segLen = haversineMeters(a, b);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const denom = dx * dx + dy * dy;
    const t = denom > 1e-18 ? Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / denom)) : 0;
    const proj: Position = [a[0] + t * dx, a[1] + t * dy];
    const d = haversineMeters(point, proj);
    if (d < bestDist) {
      bestDist = d;
      bestStation = acc + t * segLen;
    }
    acc += segLen;
  }
  return bestDist <= 1200 ? Math.round(baseStationMeters + bestStation) : null;
}

function buildMergedStyle(
  vectorStyle: maplibregl.StyleSpecification | null,
  centerlines: Line[],
  features: SegmentFeature[],
  basemap: 'vector' | 'satellite',
  pavementGeoJson?: {type: 'FeatureCollection'; features: unknown[]},
): maplibregl.StyleSpecification {
  const baseSources = vectorStyle?.sources ?? {};
  const baseLayers = (vectorStyle?.layers ?? [
    {id: 'background', type: 'background', paint: {'background-color': '#efece3'}} as maplibregl.LayerSpecification,
  ]).map(layer => layer);

  const overlaySources: Record<string, maplibregl.SourceSpecification> = {
    satellite: {
      type: 'raster',
      tiles: [SATELLITE_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© Esri · MapLibre',
    },
    route: {
      type: 'geojson',
      maxzoom: 24,
      tolerance: 0,
      buffer: 128,
      data: {
        type: 'FeatureCollection',
        features: centerlines.map(geometry => ({type: 'Feature', properties: {}, geometry})),
      },
    },
    segments: {
      type: 'geojson',
      maxzoom: 24,
      tolerance: 0,
      buffer: 128,
      data: {type: 'FeatureCollection', features},
    },
    pavement: {
      type: 'geojson',
      maxzoom: 24,
      tolerance: 0,
      buffer: 128,
      data: (pavementGeoJson ?? {type: 'FeatureCollection', features: []}) as maplibregl.GeoJSONSourceSpecification['data'],
    },
    'surface-frames': {
      type: 'geojson',
      data: {type: 'FeatureCollection', features: []},
    },
    'surface-fov': {
      type: 'geojson',
      data: {type: 'FeatureCollection', features: []},
    },
  };

  const overlayLayers: maplibregl.LayerSpecification[] = [
    {
      id: 'satellite',
      type: 'raster',
      source: 'satellite',
      layout: {visibility: basemap === 'satellite' ? 'visible' : 'none'},
    },
    {
      id: 'segments-surface-fill',
      type: 'fill',
      source: 'segments',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {'fill-color': ['get', 'color'], 'fill-opacity': 0},
    },
    {
      id: 'selected-surface-fill',
      type: 'fill',
      source: 'segments',
      filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'segmentId'], noSelection]],
      paint: {'fill-color': '#c2410c', 'fill-opacity': 0},
    },
    {
      id: 'pavement-slabs',
      type: 'line',
      source: 'pavement',
      filter: ['==', ['geometry-type'], 'Polygon'],
      layout: {visibility: 'none'},
      paint: {'line-color': '#334155', 'line-width': 1.5, 'line-opacity': 0.9},
    },
    {
      id: 'pavement-joints',
      type: 'line',
      source: 'pavement',
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: {visibility: 'none'},
      paint: {'line-color': '#1e293b', 'line-width': 1.2, 'line-opacity': 0.75},
    },
    {id: 'segment-halo', type: 'line', source: 'segments', paint: {'line-color': '#0f172a', 'line-width': 3.2, 'line-opacity': 0.55}},
    {id: 'segments', type: 'line', source: 'segments', paint: {'line-color': ['get', 'color'], 'line-width': 2.2}},
    {
      id: 'route-halo',
      type: 'line',
      source: 'route',
      paint: {'line-color': '#0f172a', 'line-width': features.length ? 4.5 : 6.5, 'line-opacity': 0.72},
    },
    {
      id: 'route',
      type: 'line',
      source: 'route',
      paint: {
        'line-color': '#c9a227',
        'line-width': features.length ? 2.2 : 3.2,
        'line-opacity': 0.96,
        'line-dasharray': [3, 2.5],
      },
    },
    {id: 'route-hit', type: 'line', source: 'route', paint: {'line-opacity': 0, 'line-width': 20}},
    {
      id: 'selected',
      type: 'line',
      source: 'segments',
      filter: selectionFilter(noSelection),
      paint: {'line-color': '#fffaf4', 'line-width': 6.5},
    },
    {
      id: 'selection-outline',
      type: 'line',
      source: 'segments',
      filter: selectionFilter(noSelection),
      paint: {'line-color': '#c2410c', 'line-width': 3.5},
    },
    {id: 'target-line', type: 'line', source: 'segments', paint: {'line-opacity': 0, 'line-width': 18}},
    {id: 'target', type: 'fill', source: 'segments', filter: ['==', ['geometry-type'], 'Polygon'], paint: {'fill-opacity': 0}},
    {
      id: 'surface-fov-fill',
      type: 'fill',
      source: 'surface-fov',
      paint: {'fill-color': '#ea580c', 'fill-opacity': 0.24},
    },
    {
      id: 'surface-fov-outline',
      type: 'line',
      source: 'surface-fov',
      paint: {'line-color': '#c2410c', 'line-width': 1.5, 'line-opacity': 0.75},
    },
    {
      id: 'surface-pins',
      type: 'circle',
      source: 'surface-frames',
      paint: {
        'circle-radius': ['case', ['==', ['get', 'active'], true], 8, 5],
        'circle-color': ['case', ['==', ['get', 'active'], true], '#ea580c', '#0f766e'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    },
  ];

  return {
    version: 8,
    name: vectorStyle?.name ?? 'RoadGuard-MapLibre-Vector',
    ...(vectorStyle?.glyphs ? {glyphs: vectorStyle.glyphs} : {}),
    ...(vectorStyle?.sprite ? {sprite: vectorStyle.sprite} : {}),
    sources: {...baseSources, ...overlaySources},
    layers: [...baseLayers, ...overlayLayers],
  };
}

export default function RouteMapEngine({
  containerRef,
  apiRef,
  centerlines,
  features,
  segments,
  coords,
  selected,
  onSelect,
  lng,
  lat,
  basemap,
  showPavement,
  pavementGeoJson,
  ready,
  view180,
  baseBearing,
  angleOffset,
  pitch,
  effectiveFrames,
  activeFrameIndex,
  onReady,
  onFailed,
  onTileError,
  onZoom,
  onCursorReadout,
  onView180Change,
  onBaseBearingChange,
  onAngleOffsetChange,
  onPitchChange,
  onActiveFrameChange,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  apiRef: MutableRefObject<RouteMapEngineApi | null>;
  centerlines: Line[];
  features: SegmentFeature[];
  segments: Segment[];
  coords: Position[];
  selected: string;
  onSelect?: (id: string) => void;
  lng?: number;
  lat?: number;
  basemap: 'vector' | 'satellite';
  showPavement: boolean;
  pavementGeoJson?: {type: 'FeatureCollection'; features: unknown[]};
  ready: boolean;
  view180: boolean;
  baseBearing: number;
  angleOffset: number;
  pitch: number;
  effectiveFrames: SurfaceFrame[];
  activeFrameIndex: number;
  onReady: (v: boolean) => void;
  onFailed: (v: boolean) => void;
  onTileError: (v: boolean) => void;
  onZoom: (z: number) => void;
  onCursorReadout: (r: {lat: number; lng: number; station: number | null} | null) => void;
  onView180Change: (v: boolean) => void;
  onBaseBearingChange: (v: number) => void;
  onAngleOffsetChange: (v: number) => void;
  onPitchChange: (v: number) => void;
  onActiveFrameChange: (v: number) => void;
}) {
  const activeMap = useRef<maplibregl.Map | null>(null);
  const view180Ref = useRef(view180);
  const baseBearingRef = useRef(baseBearing);
  const angleOffsetRef = useRef(angleOffset);
  const pitchRef = useRef(pitch);
  const effectiveFramesRef = useRef(effectiveFrames);
  const segmentsRef = useRef(segments);

  useEffect(() => { view180Ref.current = view180; }, [view180]);
  useEffect(() => { baseBearingRef.current = baseBearing; }, [baseBearing]);
  useEffect(() => { angleOffsetRef.current = angleOffset; }, [angleOffset]);
  useEffect(() => { pitchRef.current = pitch; }, [pitch]);
  useEffect(() => { effectiveFramesRef.current = effectiveFrames; }, [effectiveFrames]);
  useEffect(() => { segmentsRef.current = segments; }, [segments]);

  const enter180View = useCallback((points: Position[], focusCenter?: Position) => {
    const map = activeMap.current;
    if (!map || points.length < 2) return;
    const heading = computeBearing(points);
    const center = focusCenter ?? centerOf(points);
    baseBearingRef.current = heading;
    angleOffsetRef.current = 0;
    pitchRef.current = 0;
    view180Ref.current = true;
    onBaseBearingChange(heading);
    onAngleOffsetChange(0);
    onPitchChange(0);
    onView180Change(true);
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();
    map.easeTo({
      center,
      zoom: Math.max(map.getZoom(), 17.5),
      pitch: 0,
      bearing: heading,
      duration: reducedMotion() ? 0 : 420,
    }, programmaticCameraEvent);
  }, [onAngleOffsetChange, onBaseBearingChange, onPitchChange, onView180Change]);

  const exit180View = useCallback(() => {
    const map = activeMap.current;
    view180Ref.current = false;
    angleOffsetRef.current = 0;
    pitchRef.current = 0;
    onView180Change(false);
    onAngleOffsetChange(0);
    onPitchChange(0);
    if (!map) return;
    map.dragRotate.disable();
    fit(map, coords);
  }, [coords, onAngleOffsetChange, onPitchChange, onView180Change]);

  useEffect(() => {
    apiRef.current = {
      enter180: enter180View,
      exit180: exit180View,
      sweepAngle: nextOffset => {
        const map = activeMap.current;
        const clamped = clamp180(nextOffset);
        angleOffsetRef.current = clamped;
        onAngleOffsetChange(clamped);
        if (!map) return;
        map.easeTo({
          bearing: normalizeBearing(baseBearingRef.current + clamped),
          pitch: pitchRef.current,
          duration: reducedMotion() ? 0 : 140,
        }, programmaticCameraEvent);
      },
      flipDirection: () => {
        const map = activeMap.current;
        const nextBase = normalizeBearing(baseBearingRef.current + 180);
        baseBearingRef.current = nextBase;
        angleOffsetRef.current = 0;
        onBaseBearingChange(nextBase);
        onAngleOffsetChange(0);
        if (!map) return;
        map.easeTo({
          bearing: nextBase,
          pitch: pitchRef.current,
          duration: reducedMotion() ? 0 : 350,
        }, programmaticCameraEvent);
      },
      togglePitch: () => {
        const map = activeMap.current;
        const nextPitch = pitchRef.current > 10 ? 0 : 60;
        pitchRef.current = nextPitch;
        onPitchChange(nextPitch);
        if (!map) return;
        map.easeTo({
          pitch: nextPitch,
          ...(view180Ref.current ? {bearing: normalizeBearing(baseBearingRef.current + angleOffsetRef.current)} : {}),
          duration: reducedMotion() ? 0 : 280,
        }, programmaticCameraEvent);
      },
      focusFrame: pos => {
        const map = activeMap.current;
        if (!map) return;
        map.easeTo({
          center: pos,
          zoom: Math.max(map.getZoom(), 17.5),
          ...(view180Ref.current ? {
            bearing: normalizeBearing(baseBearingRef.current + angleOffsetRef.current),
            pitch: pitchRef.current,
          } : {}),
          duration: reducedMotion() ? 0 : 280,
        }, programmaticCameraEvent);
      },
    };
    return () => { apiRef.current = null; };
  }, [apiRef, enter180View, exit180View, onAngleOffsetChange, onBaseBearingChange, onPitchChange]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    onReady(false);
    onFailed(false);
    onTileError(false);
    if (coords.length < 2 && (lng === undefined || lat === undefined)) return;

    let map: maplibregl.Map | undefined;

    void loadVectorStyle().then(vectorStyle => {
      if (cancelled || !containerRef.current) return;
      if (!vectorStyle) onTileError(true);
      try {
        map = new maplibregl.Map({
          container: containerRef.current,
          ...(coords.length > 1
            ? {bounds: boundsOf(coords), fitBoundsOptions: {padding: 42, maxZoom: 18}}
            : {center: [lng!, lat!], zoom: 17}),
          dragRotate: false,
          pitchWithRotate: true,
          maxPitch: 75,
          attributionControl: false,
          locale: {
            'Map.Title': 'Bản đồ MapLibre',
            'Marker.Title': 'Vị trí thiết bị bay',
            'NavigationControl.ZoomIn': 'Phóng to bản đồ',
            'NavigationControl.ZoomOut': 'Thu nhỏ bản đồ',
            'AttributionControl.ToggleAttribution': 'Hiện nguồn bản đồ',
            'AttributionControl.MapFeedback': 'Góp ý về bản đồ',
          },
          style: buildMergedStyle(vectorStyle, centerlines, features, 'vector', pavementGeoJson),
        });
        activeMap.current = map;
        map.scrollZoom.disable();
        map.addControl(new maplibregl.NavigationControl({showCompass: false}));
        map.addControl(new maplibregl.ScaleControl({maxWidth: 110, unit: 'metric'}), 'bottom-left');
        map.addControl(new maplibregl.AttributionControl({compact: true}));
        if (lng !== undefined && lat !== undefined) {
          new maplibregl.Marker({color: '#c2410c'}).setLngLat([lng, lat]).addTo(map);
        }
        const mapCanvas = map.getCanvas();
        mapCanvas.tabIndex = 0;
        mapCanvas.addEventListener('webglcontextlost', () => { if (!cancelled) onFailed(true); });
        mapCanvas.addEventListener('webglcontextrestored', () => { if (!cancelled) onFailed(false); });

        const renderedLayer = features.length ? 'segments' : centerlines.length ? 'route' : undefined;
        const syncZoom = () => {
          if (!map) return;
          onZoom(Number(map.getZoom().toFixed(2)));
        };
        const markReady = () => {
          if (!map || !map.isStyleLoaded()) return;
          if (renderedLayer && !map.getLayer(renderedLayer)) return;
          if (renderedLayer && map.queryRenderedFeatures({layers: [renderedLayer]}).length === 0) return;
          map.off('render', markReady);
          map.off('load', markReady);
          map.off('idle', markReady);
          syncZoom();
          onReady(true);
        };
        map.on('render', markReady);
        map.on('load', markReady);
        map.on('idle', markReady);
        map.on('zoomend', syncZoom);

        map.on('error', event => {
          const src = 'sourceId' in event ? String(event.sourceId) : '';
          if (src && src !== 'route' && src !== 'segments' && src !== 'surface-frames' && src !== 'surface-fov') onTileError(true);
          if (event.error?.message?.includes('Worker failed to load')) onFailed(true);
        });

        map.on('rotate', event => {
          if (!map || !view180Ref.current || isProgrammaticCameraEvent(event)) return;
          const delta = angleDelta(map.getBearing(), baseBearingRef.current);
          const clamped = clamp180(delta);
          angleOffsetRef.current = clamped;
          onAngleOffsetChange(clamped);
          if (Math.abs(delta - clamped) > 0.5) {
            map.setBearing(normalizeBearing(baseBearingRef.current + clamped), programmaticCameraEvent);
          }
        });
        map.on('pitch', event => {
          if (!map || !view180Ref.current || isProgrammaticCameraEvent(event)) return;
          const nextPitch = Math.round(map.getPitch());
          pitchRef.current = nextPitch;
          onPitchChange(nextPitch);
        });

        map.on('click', 'surface-pins', event => {
          const hit = event.features?.[0];
          const frameIdx = Number(hit?.properties?.frameIndex);
          if (Number.isInteger(frameIdx) && frameIdx >= 0) {
            onActiveFrameChange(frameIdx);
            const pt = effectiveFramesRef.current[frameIdx]?.position;
            if (coords.length > 1) enter180View(coords, pt);
            else onView180Change(true);
          }
        });
        map.on('mouseenter', 'surface-pins', () => { mapCanvas.style.cursor = 'pointer'; });
        map.on('mouseleave', 'surface-pins', () => { mapCanvas.style.cursor = ''; });

        map.on('click', interactionLayers, event => {
          if (map?.queryRenderedFeatures(event.point, {layers: ['surface-pins']}).length) return;
          const hit = event.features?.[0];
          const segId = hit?.properties?.segmentId;
          if (typeof segId === 'string') {
            onSelect?.(segId);
            const seg = features.find(f => f.properties.segmentId === segId);
            const segPts = seg ? shapePositions(seg.geometry) : coords;
            enter180View(segPts, [event.lngLat.lng, event.lngLat.lat]);
          } else if (coords.length > 1) {
            enter180View(coords, [event.lngLat.lng, event.lngLat.lat]);
          }
          const frames = effectiveFramesRef.current;
          if (frames.length) {
            let nearest = -1;
            let bestDist = Infinity;
            for (let i = 0; i < frames.length; i++) {
              const p = frames[i].position;
              if (!p) continue;
              const d = Math.hypot(p[0] - event.lngLat.lng, p[1] - event.lngLat.lat);
              if (d < bestDist) { bestDist = d; nearest = i; }
            }
            if (nearest >= 0) onActiveFrameChange(nearest);
          }
        });
        map.on('mouseenter', interactionLayers, () => { mapCanvas.style.cursor = 'pointer'; });
        map.on('mouseleave', interactionLayers, () => { mapCanvas.style.cursor = ''; });

        const baseStation = segmentsRef.current.reduce((min, s) =>
          s.startStationMeters != null && s.startStationMeters < min ? s.startStationMeters : min, Infinity);
        const primaryLine = centerlines[0]?.coordinates ?? [];
        map.on('mousemove', event => {
          const st = projectStationMeters([event.lngLat.lng, event.lngLat.lat], primaryLine, Number.isFinite(baseStation) ? baseStation : 0);
          onCursorReadout({lat: event.lngLat.lat, lng: event.lngLat.lng, station: st});
        });
        map.on('mouseout', () => onCursorReadout(null));
      } catch {
        if (!cancelled) onFailed(true);
      }
    });

    return () => {
      cancelled = true;
      activeMap.current = null;
      map?.remove();
    };
  }, [containerRef, centerlines, features, coords, onSelect, lng, lat, enter180View, onReady, onFailed, onTileError, onZoom, onCursorReadout, onAngleOffsetChange, onPitchChange, onActiveFrameChange, onView180Change]);

  useEffect(() => {
    const map = activeMap.current;
    if (!ready || !map) return;
    for (const layer of selectedLayers) if (map.getLayer(layer)) map.setFilter(layer, selectionFilter(selected));
    if (map.getLayer('selected-surface-fill')) {
      map.setFilter('selected-surface-fill', ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'segmentId'], selected]]);
    }
    const shape = features.find(feature => feature.properties.segmentId === selected)?.geometry;
    const selectedCoords = shape && shapePositions(shape);
    if (selectedCoords && selectedCoords.length > 1) {
      if (view180Ref.current) enter180View(selectedCoords);
      else fit(map, selectedCoords);
    }
    const refit = () => {
      if (!view180Ref.current) fit(map, selectedCoords ?? coords, 0);
    };
    map.on('resize', refit);
    return () => { map.off('resize', refit); };
  }, [ready, selected, features, coords, enter180View]);

  useEffect(() => {
    const map = activeMap.current;
    if (!ready || !map) return;
    if (map.getLayer('satellite')) {
      map.setLayoutProperty('satellite', 'visibility', basemap === 'satellite' ? 'visible' : 'none');
    }
  }, [ready, basemap]);

  useEffect(() => {
    const map = activeMap.current;
    if (!ready || !map) return;
    const src = map.getSource('pavement') as maplibregl.GeoJSONSource | undefined;
    if (src && pavementGeoJson) src.setData(pavementGeoJson as Parameters<maplibregl.GeoJSONSource['setData']>[0]);
    const vis = showPavement && Boolean(pavementGeoJson?.features.length) ? 'visible' : 'none';
    if (map.getLayer('pavement-slabs')) map.setLayoutProperty('pavement-slabs', 'visibility', vis);
    if (map.getLayer('pavement-joints')) map.setLayoutProperty('pavement-joints', 'visibility', vis);
  }, [ready, showPavement, pavementGeoJson]);

  useEffect(() => {
    const map = activeMap.current;
    if (!ready || !map) return;
    const source = map.getSource('surface-frames') as maplibregl.GeoJSONSource | undefined;
    const fovSource = map.getSource('surface-fov') as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    let activePos: Position | undefined;
    const pinFeatures = effectiveFrames.flatMap((frame, index) => {
      const pos = frame.position ?? (coords.length > 1
        ? coords[Math.min(coords.length - 1, Math.round((index / Math.max(1, effectiveFrames.length - 1)) * (coords.length - 1)))]
        : undefined);
      if (!pos) return [];
      if (index === activeFrameIndex) activePos = pos;
      return [{
        type: 'Feature' as const,
        geometry: {type: 'Point' as const, coordinates: pos},
        properties: {frameIndex: index, active: index === activeFrameIndex},
      }];
    });
    source.setData({type: 'FeatureCollection', features: pinFeatures});
    if (fovSource) {
      fovSource.setData({
        type: 'FeatureCollection',
        features: view180 && activePos ? [{
          type: 'Feature',
          geometry: {type: 'Polygon', coordinates: [buildFovCone(activePos, normalizeBearing(baseBearing + angleOffset))]},
          properties: {},
        }] : [],
      });
    }
  }, [ready, effectiveFrames, activeFrameIndex, coords, view180, baseBearing, angleOffset]);

  return null;
}
