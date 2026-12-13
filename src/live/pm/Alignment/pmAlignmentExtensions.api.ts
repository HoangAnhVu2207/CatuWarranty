import {ApiError, request, writeJson} from '../../core/http';

// --- Exact BE DTO types (aligned with RoadGuardSystem.DTOs.Projects) ---

export type GeometryPoint = {x: number; y: number};

export type CrsControlPoint = {
  native: GeometryPoint;
  wgs84: GeometryPoint;
  independentSource: string;
};

export type CrsEllipsoidDefinition = {
  semiMajorAxisMeters: number;
  inverseFlattening: number;
  sourceReference: string;
};

export type CrsProjectionDefinition = {
  parameters: Record<string, number>;
  sourceReference: string;
};

export type CrsTransformOperation = {
  method: string;
  convention: string;
  direction: string;
  parameters: number[];
  sourceReference: string;
  areaOfUse?: string | null;
  publishedAccuracyMeters?: number | null;
  accuracySource?: string | null;
};

export type CrsProfileInput = {
  code: string;
  sourceSrid: number;
  datum: string;
  projection: string;
  axisOrder: 'EN' | 'NE';
  metresPerUnit: number;
  sourceReference: string;
  sourceChecksum: string;
  operation?: CrsTransformOperation | null;
  independentControls?: CrsControlPoint[] | null;
  sourcedToleranceMeters?: number | null;
  toleranceSource?: string | null;
  sampleOnly: boolean;
  ellipsoid?: CrsEllipsoidDefinition | null;
  projectionDefinition?: CrsProjectionDefinition | null;
};

export type CrsProfileView = {
  id: string;
  projectId: string;
  code: string;
  revision: number;
  status: string;
  definition: CrsProfileInput;
  createdBy: string;
  createdAt: string;
};

export type RouteSystemInput = {
  code: string;
  name: string;
};

export type RouteSystemView = {
  id: string;
  projectId: string;
  code: string;
  name: string;
};

export type RoadSectionCoordinateDto = {
  x: number;
  y: number;
};

export type CreateRoadSectionInput = {
  code: string;
  name?: string | null;
  srid: 32648 | 32649;
  coordinates: RoadSectionCoordinateDto[];
  effectiveFrom: string;
  changeReason: string;
  operationId: string;
};

export type CreateRoadSectionVersionInput = {
  srid: 32648 | 32649;
  coordinates: RoadSectionCoordinateDto[];
  effectiveFrom: string;
  changeReason: string;
  expectedCurrentVersionId: string;
  operationId: string;
};

export type RoadSectionVersionResponse = {
  projectId: string;
  roadSectionId: string;
  roadSectionVersionId: string;
  code: string;
  versionNo: number;
  isCurrent: boolean;
  effectiveFrom: string;
  changeReason: string;
};

export type PavementWidthInterval = {
  fromOffsetMeters: number;
  toOffsetMeters: number;
  widthMeters: number;
};

export type PavementLayoutInput = {
  stripWidthMeters: number;
  slabLengthMeters: number;
  widthProfile: PavementWidthInterval[];
  slabThicknessCentimeters?: number | null;
  contractionJointSpacingMeters?: number | null;
  expansionJointSpacingMeters?: number | null;
  expansionJointGapMillimeters?: number | null;
};

export type PavementPlanCreateInput = {
  layout: PavementLayoutInput;
  displayToleranceMeters: number;
};

export type PlannedSlabCell = {
  sequence: number;
  longitudinalRow: number;
  strip: number;
  fromOffsetMeters: number;
  toOffsetMeters: number;
  fromLateralMeters: number;
  toLateralMeters: number;
  isTerminalResidual: boolean;
  isWidthTransitionFragment: boolean;
};

export type PavementLayoutPreview = {
  analyticLengthMeters: number;
  stripWidthMeters: number;
  slabLengthMeters: number;
  cells: PlannedSlabCell[];
  warnings: string[];
};

export type SlabGeometrySnapshot = {
  key: string;
  plannedSequence?: number | null;
  footprint: GeometryPoint[];
  lengthMeters?: number | null;
  widthMeters?: number | null;
  dimensionUnknownReason?: string | null;
  source: string;
  sourceFileId?: string | null;
  provenanceStatus?: string;
};

export type PavementGeometryPreview = {
  plan?: PavementLayoutPreview | null;
  slabs: SlabGeometrySnapshot[];
  warnings: string[];
  displayToleranceMeters: number;
  renderedGapAreaSquareMeters?: number;
  renderedOverlapAreaSquareMeters?: number;
};

export type PavementLayoutView = {
  id: string;
  projectId: string;
  routeVersionId: string;
  segmentSetId: string;
  sourcePlanId?: string | null;
  crsProfileRevisionId?: string | null;
  kind?: string | null;
  contentHash?: string | null;
  geometry?: PavementGeometryPreview | null;
  createdAt: string;
  layout?: Record<string, unknown> | null;
};

export type PavementLayoutReference = {
  layoutId: string;
  projectId: string;
  roadSectionId: string;
  routeVersionId: string;
  segmentSetId: string;
  kind: string;
  sourcePlanId?: string | null;
  createdAt: string;
  contentHash: string;
};

export type PavementLayoutReferencePage = {
  items: PavementLayoutReference[];
  nextCursor?: string | null;
};

export type AsBuiltSlabInput = {
  key: string;
  plannedSequence?: number | null;
  footprint: GeometryPoint[];
  lengthMeters?: number | null;
  widthMeters?: number | null;
  dimensionUnknownReason?: string | null;
  source: string;
  sourceFileId?: string | null;
};

export type AsBuiltLayoutInput = {
  sourcePlanId: string;
  slabs: AsBuiltSlabInput[];
  reason: string;
};

export type GeometryMapLayer = {
  key: string;
  status: string;
  featureKind: string;
  count: number;
  reasonCodes: string[];
  spatialSrid?: number | null;
  crsProfileRevisionId?: string | null;
  sampleOnly?: boolean;
};

export type GeometryMapManifest = {
  publicationId: string;
  projectId: string;
  routeVersionId: string;
  segmentSetId: string;
  layoutRevisionId: string;
  crsProfileRevisionId?: string | null;
  nativeSrid: number;
  profileStatus?: string | null;
  sampleOnly: boolean;
  displayToleranceMeters: number;
  contentHash?: string | null;
  layers: GeometryMapLayer[];
  routeSystemId?: string | null;
  roadSectionId?: string | null;
  canonicalLengthMeters?: number | null;
  declaredLengthMeters?: number | null;
  chainageStatus?: string | null;
};

export type GeometryMapFeature = {
  id: string;
  layer: string;
  geometry: {type: string; coordinates: unknown};
  bbox: number[];
  properties: Record<string, unknown>;
};

export type GeometryMapPage = {
  publicationId: string;
  contentHash: string;
  layer: string;
  features: GeometryMapFeature[];
  nextCursor?: string | null;
};

export type GeometryMapPublishInput = {
  layoutRevisionId: string;
  publicationMode: 'SAMPLE' | 'OFFICIAL';
  reason: string;
};

export type GeometryAffectedReference = {
  kind: string;
  id: string;
  routeVersionId: string;
  segmentSetId?: string | null;
  readiness: string;
  missingReasonCodes: string[];
};

export type GeometryImpactInput = {
  previousRouteVersionId: string;
  newRouteVersionId: string;
  reason: string;
};

export type GeometryImpactView = {
  id: string;
  projectId: string;
  previousRouteVersionId: string;
  newRouteVersionId: string;
  references: GeometryAffectedReference[];
  recordedAt: string;
};

export type GeometryImpactDecisionInput = {
  taskId: string;
  action: 'VERIFY' | 'CONTINUE' | 'STOP' | 'REASSIGN';
  reason: string;
};

export type GeometryImpactDecisionView = {
  id: string;
  impactId: string;
  taskId: string;
  action?: string | null;
  reason?: string | null;
  occurredAt: string;
  executionStatus?: string | null;
};

// --- Helpers ---

function enc(value: string): string {
  return encodeURIComponent(value.trim());
}

function projectPath(projectId: string): string {
  return `/projects/${enc(projectId)}`;
}

// --- API Calls ---

export function listCrsProfiles(projectId: string, signal?: AbortSignal): Promise<CrsProfileView[]> {
  return request<CrsProfileView[]>(`${projectPath(projectId)}/crs-profiles`, {signal});
}

export function getCrsProfile(projectId: string, profileId: string, signal?: AbortSignal): Promise<CrsProfileView> {
  return request<CrsProfileView>(`${projectPath(projectId)}/crs-profiles/${enc(profileId)}`, {signal});
}

export function createCrsProfile(
  projectId: string,
  input: CrsProfileInput,
  idempotencyKey: string,
): Promise<CrsProfileView> {
  return writeJson<CrsProfileView>(
    `${projectPath(projectId)}/crs-profiles`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

export function listRouteSystems(projectId: string, signal?: AbortSignal): Promise<RouteSystemView[]> {
  return request<RouteSystemView[]>(`${projectPath(projectId)}/route-systems`, {signal});
}

export function createRouteSystem(
  projectId: string,
  input: RouteSystemInput,
  idempotencyKey: string,
): Promise<RouteSystemView> {
  return writeJson<RouteSystemView>(
    `${projectPath(projectId)}/route-systems`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

export function createRoadSection(
  projectId: string,
  input: CreateRoadSectionInput,
  idempotencyKey: string,
): Promise<RoadSectionVersionResponse> {
  return writeJson<RoadSectionVersionResponse>(
    `${projectPath(projectId)}/road-sections`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

export function createRoadSectionVersion(
  projectId: string,
  roadSectionId: string,
  input: CreateRoadSectionVersionInput,
  idempotencyKey: string,
): Promise<RoadSectionVersionResponse> {
  return writeJson<RoadSectionVersionResponse>(
    `${projectPath(projectId)}/road-sections/${enc(roadSectionId)}/versions`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

export async function listPavementLayouts(
  projectId: string,
  roadSectionId: string,
  routeVersionId: string,
  segmentSetId: string,
  signal?: AbortSignal,
): Promise<PavementLayoutReference[]> {
  const page = await request<PavementLayoutReferencePage>(
    `${projectPath(projectId)}/road-sections/${enc(roadSectionId)}/versions/${enc(routeVersionId)}/segment-sets/${enc(segmentSetId)}/pavement-layouts?pageSize=50`,
    {signal},
  );
  return Array.isArray(page?.items) ? page.items : [];
}

export function createPavementPlan(
  projectId: string,
  routeVersionId: string,
  segmentSetId: string,
  input: PavementPlanCreateInput,
  idempotencyKey: string,
): Promise<PavementLayoutView> {
  return writeJson<PavementLayoutView>(
    `${projectPath(projectId)}/route-versions/${enc(routeVersionId)}/segment-sets/${enc(segmentSetId)}/pavement-plans`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

export function createAsBuiltPavementLayout(
  projectId: string,
  input: AsBuiltLayoutInput,
  sourceContentHash: string,
  idempotencyKey: string,
): Promise<PavementLayoutView> {
  return writeJson<PavementLayoutView>(
    `${projectPath(projectId)}/pavement-layouts/as-built`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
    sourceContentHash.trim(),
  );
}

export function publishGeometryMap(
  projectId: string,
  input: GeometryMapPublishInput,
  layoutContentHash: string,
  idempotencyKey: string,
): Promise<GeometryMapManifest> {
  return writeJson<GeometryMapManifest>(
    `${projectPath(projectId)}/geometry-map-publications`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
    layoutContentHash.trim(),
  );
}

export function getGeometryMapPublication(
  projectId: string,
  publicationId: string,
  signal?: AbortSignal,
): Promise<GeometryMapManifest> {
  return request<GeometryMapManifest>(
    `${projectPath(projectId)}/geometry-map-publications/${enc(publicationId)}`,
    {signal},
  );
}

export function getGeometryMapLayerPage(
  projectId: string,
  publicationId: string,
  layer: string,
  expectedContentHash: string,
  options?: {
    limit?: number;
    cursor?: string;
    routeVersionId?: string;
    segmentSetId?: string;
    signal?: AbortSignal;
  },
): Promise<GeometryMapPage> {
  const query = new URLSearchParams({
    expectedContentHash: expectedContentHash.trim(),
    limit: String(options?.limit ?? 25),
  });
  if (options?.cursor) query.set('cursor', options.cursor);
  if (options?.routeVersionId) query.set('routeVersionId', options.routeVersionId);
  if (options?.segmentSetId) query.set('segmentSetId', options.segmentSetId);
  return request<GeometryMapPage>(
    `${projectPath(projectId)}/geometry-map-publications/${enc(publicationId)}/layers/${enc(layer)}?${query}`,
    {signal: options?.signal},
  );
}

export function listGeometryLocationImpacts(
  projectId: string,
  filters?: {previousRouteVersionId?: string; newRouteVersionId?: string},
  signal?: AbortSignal,
): Promise<GeometryImpactView[]> {
  const query = new URLSearchParams();
  if (filters?.previousRouteVersionId?.trim()) {
    query.set('previousRouteVersionId', filters.previousRouteVersionId.trim());
  }
  if (filters?.newRouteVersionId?.trim()) {
    query.set('newRouteVersionId', filters.newRouteVersionId.trim());
  }
  const suffix = query.toString() ? `?${query}` : '';
  return request<GeometryImpactView[]>(`${projectPath(projectId)}/geometry-location-impacts${suffix}`, {signal});
}

export function createGeometryLocationImpact(
  projectId: string,
  input: GeometryImpactInput,
  idempotencyKey: string,
): Promise<GeometryImpactView> {
  return writeJson<GeometryImpactView>(
    `${projectPath(projectId)}/geometry-location-impacts`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

export function getGeometryLocationImpact(
  projectId: string,
  impactId: string,
  signal?: AbortSignal,
): Promise<GeometryImpactView> {
  return request<GeometryImpactView>(
    `${projectPath(projectId)}/geometry-location-impacts/${enc(impactId)}`,
    {signal},
  );
}

export function decideGeometryLocationImpact(
  projectId: string,
  impactId: string,
  input: GeometryImpactDecisionInput,
  idempotencyKey: string,
): Promise<GeometryImpactDecisionView> {
  return writeJson<GeometryImpactDecisionView>(
    `${projectPath(projectId)}/geometry-location-impacts/${enc(impactId)}/decisions`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

// --- Localized Vietnamese Labels & Safe Error Mapping ---

const EXT_ERROR_CODES: Record<string, string> = {
  content_hash_required: 'Thiếu mã băm xác nhận phiên bản nội dung của bố trí. Hãy chọn lại bố trí hoặc tải mới.',
  content_hash_mismatch: 'Mã băm phiên bản bố trí không khớp hoặc sai định dạng 64 ký tự thập lục phân.',
  geometry_version_mismatch: 'Phiên bản hình học đã thay đổi so với lúc tải. Hãy tải lại dữ liệu mới nhất.',
  geometry_layer_not_found: 'Không tìm thấy lớp dữ liệu bản đồ yêu cầu.',
  geometry_layer_unavailable: 'Lớp dữ liệu bản đồ này hiện chưa sẵn sàng để trích xuất.',
  pavement_layout_invalid: 'Thông số bố trí tấm bê tông chưa hợp lệ. Hãy kiểm tra chiều rộng dải, chiều dài tấm và mặt cắt.',
  road_section_code_conflict: 'Mã đoạn tuyến đã tồn tại trong dự án. Hãy chọn mã khác.',
  road_geometry_submission_locked: 'Dự án đang có bản trình tim tuyến chờ duyệt nên chưa thể chỉnh sửa đoạn tuyến.',
  road_section_concurrency_conflict: 'Phiên bản tuyến hiện hành đã thay đổi. Hãy tải lại danh sách tuyến trước khi tạo phiên bản mới.',
  project_closed: 'Dự án đã đóng, không thể thực hiện thao tác chỉnh sửa.',
  duplicate_request: 'Yêu cầu với mã giao dịch này đã được gửi với nội dung khác. Hãy kiểm tra lại.',
  idempotency_key_required: 'Thiếu khóa chống trùng giao dịch. Hãy thử gửi lại.',
  concurrency_conflict: 'Dữ liệu đã thay đổi trên máy chủ. Hãy tải lại và kiểm tra trước khi gửi lại.',
  validation_error: 'Dữ liệu nhập chưa hợp lệ. Hãy kiểm tra lại các trường bắt buộc.',
  access_forbidden: 'Bạn không có quyền thực hiện thao tác này trong dự án.',
};

const RAW_TECH_RE =
  /\b(?:HTTP\s*\d{3}|[a-z]+(?:_[a-z0-9]+)+)\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function formatExtError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code && Object.hasOwn(EXT_ERROR_CODES, error.code)) {
      return EXT_ERROR_CODES[error.code];
    }
    if (error.status === 401) return 'Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại.';
    if (error.status === 403) return 'Bạn không có quyền thực hiện thao tác này trong dự án.';
    if (error.status === 404) return 'Không tìm thấy bản ghi hình học tương ứng trong dự án.';
    if (error.status === 409) return 'Dữ liệu đang xung đột với trạng thái hiện tại. Hãy tải lại và kiểm tra.';
    if (error.status === 412 || error.status === 428) {
      return 'Phiên bản nội dung chưa khớp hoặc thiếu mã xác thực. Hãy tải lại trước khi thử lại.';
    }
    if (error.status === 422) return 'Thông số hình học không thỏa điều kiện nghiệp vụ. Hãy rà soát lại dữ liệu nhập.';
    if (error.status >= 500 || error.status === 429) {
      return 'Hệ thống tạm thời bận, chưa xử lý được yêu cầu. Bạn có thể gửi lại cùng yêu cầu.';
    }
    if (error.message && !RAW_TECH_RE.test(error.message)) return error.message;
  }
  if (error instanceof Error && error.message && !RAW_TECH_RE.test(error.message)) {
    return error.message;
  }
  return 'Chưa thể hoàn tất yêu cầu. Vui lòng kiểm tra dữ liệu và thử lại.';
}

export function crsStatusLabel(status?: string | null): {label: string; tone: 'neutral' | 'ok' | 'wait' | 'issue'} {
  switch ((status ?? '').toUpperCase()) {
    case 'APPROVED':
    case 'ACCEPTED':
    case 'VERIFIED':
      return {label: 'Đã phê duyệt', tone: 'ok'};
    case 'CANDIDATE':
    case 'DRAFT':
      return {label: 'Hồ sơ ứng viên', tone: 'wait'};
    case 'REJECTED':
    case 'REVOKED':
      return {label: 'Đã từ chối', tone: 'issue'};
    default:
      return {label: 'Đang theo dõi', tone: 'neutral'};
  }
}

export function pavementKindLabel(kind?: string | null): string {
  switch ((kind ?? '').toUpperCase()) {
    case 'PLANNED':
      return 'Kế hoạch tấm';
    case 'AS_BUILT':
      return 'Hoàn công thực tế';
    default:
      return 'Bố trí mặt đường';
  }
}

export function mapLayerLabel(key?: string | null): string {
  switch ((key ?? '').toLowerCase()) {
    case 'centerline':
      return 'Tim tuyến';
    case 'road_surface':
      return 'Bề mặt đường';
    case 'survey_area':
      return 'Vùng khảo sát';
    case 'segments':
      return 'Phân đoạn tuyến';
    case 'slabs':
      return 'Tấm bê tông';
    case 'joints':
      return 'Khe nối tấm';
    case 'width_profile':
      return 'Mặt cắt bề rộng';
    default:
      return 'Lớp bản đồ';
  }
}

export function mapLayerStatusLabel(status?: string | null): {label: string; tone: 'neutral' | 'ok' | 'wait' | 'issue'} {
  switch ((status ?? '').toUpperCase()) {
    case 'READY':
    case 'AVAILABLE':
    case 'PUBLISHED':
      return {label: 'Sẵn sàng', tone: 'ok'};
    case 'SAMPLE':
    case 'SAMPLE_ONLY':
    case 'PARTIAL':
      return {label: 'Dữ liệu mẫu', tone: 'wait'};
    case 'UNAVAILABLE':
    case 'BLOCKED':
      return {label: 'Chưa khả dụng', tone: 'issue'};
    default:
      return {label: 'Đang cập nhật', tone: 'neutral'};
  }
}

export function chainageStatusLabel(status?: string | null): string {
  switch ((status ?? '').toUpperCase()) {
    case 'EXACT':
    case 'MATCHED':
      return 'Khớp lý trình chuẩn';
    case 'CALIBRATED':
      return 'Đã hiệu chuẩn lý trình';
    case 'DECLARED_ONLY':
      return 'Theo chiều dài công bố';
    case 'UNVERIFIED':
      return 'Chưa đối chiếu lý trình';
    default:
      return 'Chưa xác định';
  }
}

export function affectedRefKindLabel(kind?: string | null): string {
  switch ((kind ?? '').toUpperCase()) {
    case 'FIELD_TASK':
    case 'FIELD_INSPECTION_TASK':
    case 'INSPECTION_TASK':
      return 'Nhiệm vụ hiện trường';
    case 'SURVEY_TASK':
      return 'Nhiệm vụ khảo sát';
    case 'SURVEY_PLAN':
      return 'Kế hoạch khảo sát';
    case 'DEFECT':
      return 'Khiếm khuyết';
    case 'REPAIR_ITEM':
      return 'Hạng mục sửa chữa';
    default:
      return 'Hồ sơ chịu tác động';
  }
}

export function readinessStatusLabel(readiness?: string | null): {label: string; tone: 'neutral' | 'ok' | 'wait' | 'issue'} {
  switch ((readiness ?? '').toUpperCase()) {
    case 'READY':
    case 'COMPATIBLE':
      return {label: 'Sẵn sàng', tone: 'ok'};
    case 'NEEDS_DECISION':
    case 'REQUIRES_DECISION':
    case 'PENDING':
      return {label: 'Cần quyết định', tone: 'wait'};
    case 'BLOCKED':
    case 'INCOMPATIBLE':
    case 'STALE':
      return {label: 'Cần xử lý', tone: 'issue'};
    default:
      return {label: 'Đang rà soát', tone: 'neutral'};
  }
}

export function impactActionLabel(action?: string | null): string {
  switch ((action ?? '').toUpperCase()) {
    case 'VERIFY':
      return 'Xác minh lại vị trí';
    case 'CONTINUE':
      return 'Tiếp tục thực hiện';
    case 'STOP':
      return 'Tạm dừng nhiệm vụ';
    case 'REASSIGN':
      return 'Phân công lại';
    default:
      return 'Quyết định xử lý';
  }
}

export function executionStatusLabel(status?: string | null): {label: string; tone: 'neutral' | 'ok' | 'wait' | 'issue'} {
  switch ((status ?? '').toUpperCase()) {
    case 'APPLIED':
    case 'COMPLETED':
      return {label: 'Đã áp dụng', tone: 'ok'};
    case 'RECORDED':
    case 'PENDING':
      return {label: 'Đã ghi nhận', tone: 'wait'};
    case 'FAILED':
    case 'REJECTED':
      return {label: 'Không áp dụng được', tone: 'issue'};
    default:
      return {label: 'Đã xử lý', tone: 'neutral'};
  }
}

export function parseCoordinateLines(raw: string, minPoints = 2): RoadSectionCoordinateDto[] | null {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < minPoints) return null;
  const points: RoadSectionCoordinateDto[] = [];
  for (const line of lines) {
    const parts = line.split(/[,\s;]+/).filter(Boolean);
    if (parts.length < 2) return null;
    const x = Number(parts[0]);
    const y = Number(parts[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    points.push({x, y});
  }
  return points;
}

export function parseWidthIntervals(raw: string): PavementWidthInterval[] | null {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const intervals: PavementWidthInterval[] = [];
  for (const line of lines) {
    const parts = line.split(/[,\s;]+/).filter(Boolean);
    if (parts.length < 3) return null;
    const fromOffsetMeters = Number(parts[0]);
    const toOffsetMeters = Number(parts[1]);
    const widthMeters = Number(parts[2]);
    if (
      !Number.isFinite(fromOffsetMeters) ||
      !Number.isFinite(toOffsetMeters) ||
      !Number.isFinite(widthMeters) ||
      toOffsetMeters <= fromOffsetMeters ||
      widthMeters <= 0
    ) {
      return null;
    }
    intervals.push({fromOffsetMeters, toOffsetMeters, widthMeters});
  }
  return intervals;
}

export function isValidHex64(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value.trim());
}

export async function computeSha256Hex(sourceText: string): Promise<string> {
  const bytes = new TextEncoder().encode(sourceText);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
