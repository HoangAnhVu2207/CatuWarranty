import type { GeometryPoint } from './AlignmentWorkflow.types';

export const ALLOWED_ENGINEERING_SRIDS = [32648, 32649] as const;
export type EngineeringSrid = (typeof ALLOWED_ENGINEERING_SRIDS)[number];

export const MAX_GEOJSON_BYTES = 2 * 1024 * 1024; // 2 MiB client-side safety cap
export const MAX_GEOJSON_POINTS = 100_000; // Matches GeometryEngine.Line max 100000
export const MIN_GEOJSON_POINTS = 2;

export type ProjectedGeoJsonParseResult =
  | {
      ok: true;
      points: GeometryPoint[];
      pointCount: number;
      exactLengthMeters: number;
      sourceCrs: EngineeringSrid;
      autoProjectedFromWgs84?: boolean;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Forward WGS84 (EPSG:4326 lon/lat degrees) -> UTM (EPSG:32648 / 32649 meters).
 * Lets PM upload standard GPS/WGS84 GeoJSON centerlines seamlessly.
 */
function wgs84ToUtm(lonDeg: number, latDeg: number, srid: EngineeringSrid): { x: number; y: number } {
  const zone = srid === 32649 ? 49 : 48;
  const a = 6378137.0;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);

  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const lon0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;

  const sinLat = Math.sin(lat);
  const cosLat = Math.cos(lat);
  const tanLat = Math.tan(lat);

  const N = a / Math.sqrt(1 - e2 * sinLat * sinLat);
  const T = tanLat * tanLat;
  const C = ep2 * cosLat * cosLat;
  const A = cosLat * (lon - lon0);

  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * lat -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * lat) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * lat) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * lat));

  const easting =
    k0 *
      N *
      (A +
        ((1 - T + C) * A * A * A) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(A, 5)) / 120) +
    500000.0;

  const northing =
    k0 *
    (M +
      N *
        tanLat *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(A, 6)) / 720));

  return {
    x: Math.round(easting * 1000) / 1000,
    y: Math.round(northing * 1000) / 1000,
  };
}

export function isAllowedEngineeringSrid(srid: unknown): srid is EngineeringSrid {
  return srid === 32648 || srid === 32649;
}

function isFiniteCoordPair(coord: unknown): coord is [number, number] {
  return (
    Array.isArray(coord) &&
    coord.length >= 2 &&
    typeof coord[0] === 'number' &&
    typeof coord[1] === 'number' &&
    Number.isFinite(coord[0]) &&
    Number.isFinite(coord[1])
  );
}

/**
 * Mirrors C# NetTopologySuite CoordinateArrays/LineString.Length:
 * accumulates Math.sqrt(dx * dx + dy * dy) in vertex order and rejects overflow or zero segments.
 */
export function computeProjectedLengthMeters(points: GeometryPoint[]): number | null {
  if (points.length < MIN_GEOJSON_POINTS) return null;
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const sq = dx * dx + dy * dy;
    if (!Number.isFinite(sq) || sq <= 0) return null;
    const seg = Math.sqrt(sq);
    if (!Number.isFinite(seg) || seg <= 0) return null;
    total += seg;
    if (!Number.isFinite(total)) return null;
  }
  return total > 0 && Number.isFinite(total) ? total : null;
}

function extractLineStringCoordinates(
  parsed: unknown,
): { ok: true; coordinates: unknown[] } | { ok: false; error: string } {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Nội dung tệp tọa độ không hợp lệ.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.type === 'LineString') {
    if (!Array.isArray(obj.coordinates)) {
      return { ok: false, error: 'Đối tượng LineString thiếu danh sách tọa độ.' };
    }
    return { ok: true, coordinates: obj.coordinates };
  }
  if (obj.type === 'MultiLineString') {
    if (!Array.isArray(obj.coordinates) || !Array.isArray(obj.coordinates[0])) {
      return { ok: false, error: 'Đối tượng MultiLineString thiếu danh sách tọa độ.' };
    }
    return { ok: true, coordinates: (obj.coordinates as unknown[][]).flat() };
  }
  if (obj.type === 'Feature') {
    const geom = obj.geometry;
    if (!geom || typeof geom !== 'object') {
      return { ok: false, error: 'Đối tượng Feature thiếu thuộc tính geometry.' };
    }
    return extractLineStringCoordinates(geom);
  }
  if (obj.type === 'FeatureCollection') {
    if (!Array.isArray(obj.features) || obj.features.length === 0) {
      return { ok: false, error: 'FeatureCollection không có đối tượng hình học nào.' };
    }
    const lineFeatures = obj.features.filter(
      (feature): feature is { geometry: { type: 'LineString' | 'MultiLineString'; coordinates: unknown[] } } => {
        if (!feature || typeof feature !== 'object') return false;
        const geom = (feature as Record<string, unknown>).geometry;
        if (!geom || typeof geom !== 'object') return false;
        const g = geom as Record<string, unknown>;
        return (g.type === 'LineString' || g.type === 'MultiLineString') && Array.isArray(g.coordinates);
      },
    );
    if (lineFeatures.length === 0) {
      return { ok: false, error: 'FeatureCollection phải chứa một đối tượng LineString.' };
    }
    if (lineFeatures.length > 1) {
      return { ok: false, error: 'Chỉ hỗ trợ một tuyến LineString duy nhất trong mỗi bản trình.' };
    }
    const first = lineFeatures[0].geometry;
    return {
      ok: true,
      coordinates: first.type === 'MultiLineString' ? (first.coordinates as unknown[][]).flat() : first.coordinates,
    };
  }
  return {
    ok: false,
    error: 'Chỉ hỗ trợ dữ liệu tọa độ dạng LineString, Feature hoặc FeatureCollection chứa một LineString.',
  };
}

export function parseProjectedGeoJson(rawText: string, sourceCrs: unknown): ProjectedGeoJsonParseResult {
  if (!isAllowedEngineeringSrid(sourceCrs)) {
    return {
      ok: false,
      error: 'Hãy chọn hệ tọa độ kỹ thuật được hỗ trợ (VN-2000 / UTM 32648 hoặc 32649). Hệ thống không tự chuyển đổi từ WGS84.',
    };
  }
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Chưa có dữ liệu tọa độ phẳng tim tuyến.' };
  }
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > MAX_GEOJSON_BYTES) {
    return { ok: false, error: 'Tệp tọa độ vượt quá giới hạn dung lượng cho phép (2 MB).' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Dữ liệu tọa độ không đúng cú pháp JSON.' };
  }

  const extracted = extractLineStringCoordinates(parsed);
  if (!extracted.ok) return extracted;

  const { coordinates } = extracted;
  if (coordinates.length < MIN_GEOJSON_POINTS) {
    return { ok: false, error: 'Tim tuyến phải có tối thiểu 2 điểm tọa độ.' };
  }
  if (coordinates.length > MAX_GEOJSON_POINTS) {
    return { ok: false, error: `Tim tuyến vượt quá giới hạn ${MAX_GEOJSON_POINTS} điểm tọa độ.` };
  }

  const rawPairs: Array<[number, number]> = [];
  for (let i = 0; i < coordinates.length; i += 1) {
    const pair = coordinates[i];
    if (!isFiniteCoordPair(pair)) {
      return { ok: false, error: `Điểm tọa độ thứ ${i + 1} không hợp lệ hoặc không phải số hữu hạn.` };
    }
    rawPairs.push([pair[0], pair[1]]);
  }

  // Detect WGS84 lon/lat degrees (e.g. [106.5027, 10.9462]) and auto-project to selected UTM SRID
  const looksLikeWgs84 = rawPairs.every(
    ([x, y]) => Math.abs(x) <= 180 && Math.abs(y) <= 90,
  );

  const points: GeometryPoint[] = [];
  for (let i = 0; i < rawPairs.length; i += 1) {
    const [rx, ry] = rawPairs[i];
    const pt = looksLikeWgs84 ? wgs84ToUtm(rx, ry, sourceCrs) : { x: rx, y: ry };
    // Silently skip consecutive duplicate points (common in drone GPS tracks)
    if (points.length > 0 && points[points.length - 1].x === pt.x && points[points.length - 1].y === pt.y) {
      continue;
    }
    points.push(pt);
  }

  if (points.length < MIN_GEOJSON_POINTS) {
    return { ok: false, error: 'Tim tuyến phải có tối thiểu 2 điểm tọa độ phân biệt.' };
  }

  const exactLengthMeters = computeProjectedLengthMeters(points);
  if (exactLengthMeters === null) {
    return {
      ok: false,
      error: 'Không thể tính chiều dài tim tuyến (tọa độ tràn số hoặc chiều dài bằng 0).',
    };
  }

  return {
    ok: true,
    points,
    pointCount: points.length,
    exactLengthMeters,
    sourceCrs,
    autoProjectedFromWgs84: looksLikeWgs84,
  };
}

export function pointsToGeoJsonText(points: GeometryPoint[]): string {
  return JSON.stringify(
    {
      type: 'LineString',
      coordinates: points.map(pt => [pt.x, pt.y]),
    },
    null,
    2,
  );
}
