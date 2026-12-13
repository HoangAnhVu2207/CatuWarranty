import {request} from '../core/http';
import type {Position, Segment} from '../Geometry/geometry.api';

export type CaseRecord = {
  id: string;
  projectId: string | null;
  status: string;
  version: string;
  createdAt: string;
  reportIds: string[];
  defectIds: string[];
  verificationMethod?: string;
  routingSource?: {eventId:string; recordedAt:string; source:{reportId:string; evidenceId?:string}};
};

export type Photo = {
  evidenceId: string;
  contentPath: string;
  capturedAt?: string;
  locationSource?: string;
  location?: {latitude:number | null; longitude:number | null; accuracyMeters:number | null};
};

type Supplement = {id:string; description:string; receivedAt:string; evidence:Photo[]};
export type CaseReport = {
  caseId: string;
  reportId: string;
  description: string;
  receivedAt: string;
  reporterDisplayName: string;
  originalEvidence: Photo[];
  supplements: Supplement[];
};

export type EvidenceSource = {reportId:string; evidenceId?:string};
export type RoutingDecision = EvidenceSource & {
  decisionId: string;
  outcome: string;
  reason: string;
  decidedAt: string;
  state: string;
};
export type RoutingReply = {decision:RoutingDecision; caseVersion:string};
export type RoutingCandidates = {
  source: EvidenceSource & {caseId:string; caseVersion:string};
  evaluationVersion: string;
  missingReasons: string[];
  nextCursor?: string;
  candidates: {
    route: {routeVersionId:string; versionNo:number; projectName?:string; roadSectionId:string; roadSectionName?:string; roadSectionCode?:string};
    distanceMeters: number | null;
    distanceMethod?: string;
    responsibility: string;
    missingReasons: string[];
  }[];
};

export type DefectQuickView = {
  id: string;
  defectId?: string;
  projectId?: string;
  defectTypeCode?: string;
  defectTypeName?: string;
  type?: string;
  severity?: string;
  status?: string;
  description?: string;
  segmentCode?: string;
  roadSectionName?: string;
  chainageMeters?: number;
  startChainageMeters?: number;
  endChainageMeters?: number;
  detectedAt?: string;
  createdAt?: string;
};

export type CompanyRoadMapData = {
  segments: Segment[];
  totalRoutes: number;
};

function isPos(value: unknown): value is Position {
  return Array.isArray(value) && value.length >= 2 && typeof value[0] === 'number' && typeof value[1] === 'number';
}

function extractLineCoords(raw: unknown): Position[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.type === 'LineString' && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2 && obj.coordinates.every(isPos)) {
    return obj.coordinates;
  }
  if (obj.type === 'MultiLineString' && Array.isArray(obj.coordinates)) {
    const flat = (obj.coordinates as unknown[]).flatMap(part => Array.isArray(part) ? part : []);
    if (flat.length >= 2 && flat.every(isPos)) return flat;
  }
  if (obj.geometry) return extractLineCoords(obj.geometry);
  if (obj.wgs84Centerline) return extractLineCoords(obj.wgs84Centerline);
  if (obj.wgs84Geometry) return extractLineCoords(obj.wgs84Geometry);
  if (obj.centerline) return extractLineCoords(obj.centerline);
  return null;
}

export async function loadCompanyRoadMap(signal: AbortSignal): Promise<CompanyRoadMapData> {
  const raw = await request<unknown>('/company/road-map', {signal});
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? ((raw as Record<string, unknown>).features as unknown[]
        ?? (raw as Record<string, unknown>).routes as unknown[]
        ?? (raw as Record<string, unknown>).items as unknown[]
        ?? (raw as Record<string, unknown>).roadSections as unknown[]
        ?? [])
      : [];
  const segments: Segment[] = [];
  list.forEach((entry, index) => {
    const coords = extractLineCoords(entry);
    if (!coords) return;
    const obj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const props = (obj.properties && typeof obj.properties === 'object' ? obj.properties : obj) as Record<string, unknown>;
    const id = String(props.routeVersionId ?? props.roadSectionId ?? props.id ?? `company-route-${index}`);
    segments.push({
      id,
      sequence: index + 1,
      startStationMeters: null,
      endStationMeters: null,
      wgs84Geometry: {type: 'LineString', coordinates: coords},
    });
  });
  return {segments, totalRoutes: segments.length};
}

export function loadDefectDetail(projectId: string, defectId: string, signal: AbortSignal) {
  return request<DefectQuickView>(
    `/projects/${encodeURIComponent(projectId)}/defects/${encodeURIComponent(defectId)}`,
    {signal},
  );
}

export const unassigned = (row:CaseRecord) => row.projectId == null && row.status === 'UNASSIGNED';
const reasons: Record<string,string> = {
  EVIDENCE_NOT_SELECTED:'Chọn một ảnh để đối chiếu vị trí.',
  GPS_MISSING:'Ảnh được chọn chưa có tọa độ GPS.',
  SPATIAL_DISTANCE_IS_NOT_RESPONSIBILITY:'Cần hồ sơ phạm vi để xác nhận bên chịu trách nhiệm.',
  AUTHORITATIVE_CORRIDOR_UNAVAILABLE:'Chưa có ranh giới hành lang đã xác nhận.',
  EVIDENCE_SCOPE_NOT_CONFIRMED_FOR_RESPONSIBILITY:'Phạm vi từ ảnh chưa được xác nhận.',
  VERIFIED_EVENT_TIME_UNAVAILABLE:'Chưa xác minh được thời điểm ghi nhận vị trí.',
  GEOMETRY_VERTEX_LIMIT:'Hình học vượt giới hạn số điểm đối chiếu.',
  GEOMETRY_MISSING:'Chưa có hình học tuyến.',
  GEOMETRY_INVALID:'Hình học tuyến không hợp lệ.',
  NATIVE_CRS_TRANSFORM_UNAVAILABLE:'Chưa có phép chuyển hệ tọa độ tuyến.',
  CRS_UNSUPPORTED:'Hệ tọa độ tuyến chưa được hỗ trợ.',
  COORDINATES_OUTSIDE_CRS_AREA:'Tọa độ tuyến nằm ngoài vùng của hệ tọa độ.',
  DISTANCE_UNAVAILABLE:'Chưa tính được khoảng cách.',
  SOURCE_OUTSIDE_SUPPORTED_CRS_AREA:'Vị trí ảnh nằm ngoài vùng hệ tọa độ được hỗ trợ.',
  SOURCE_ACCURACY_MISSING:'Ảnh chưa có độ chính xác vị trí.',
  RESPONSIBILITY_SOURCE_MISSING:'Chưa có hồ sơ phạm vi trách nhiệm.',
  TEST_ONLY_MAPPING:'Hồ sơ phạm vi dùng dữ liệu kiểm thử.',
  RESPONSIBILITY_SOURCE_STALE:'Hồ sơ phạm vi cần được đối chiếu lại.',
  MAPPING_NOT_APPLICABLE_AT_SERVER_RECEIPT:'Hồ sơ phạm vi chưa áp dụng vào giờ tiếp nhận.',
};
export const routingReason = (code:string) => reasons[code] ?? code;
