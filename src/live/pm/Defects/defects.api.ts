import {defectName} from '../../core/labels';
import {request} from '../../core/http';
import type {PmCommand} from '../FieldRepairs/shared/usePmCommand';

export type DefectStatusCode = 'OPEN' | 'VERIFIED' | 'REJECTED' | 'RESOLVED' | 'CLOSED';
export type DefectSeverityCode = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type DefectVerificationDecision = 'CONFIRM' | 'REJECT';
export type DefectVerificationMethod = 'EXISTING_EVIDENCE' | 'FIELD' | 'DRONE';
export type CandidateSourceKind = 'REPORT' | 'AI_DETECTION' | 'FIELD_OBSERVATION';
export type CandidateDecisionKind = 'KEEP_NEW' | 'LINK_EXISTING' | 'REJECT';

export type DefectGeometryDto = {
  srid: number;
  wkt: string;
};

export type DefectViewDto = {
  id: string;
  projectId: string;
  roadSectionVersionId?: string | null;
  segmentId?: string | null;
  defectTypeCode?: string | null;
  causeCategoryCode?: string | null;
  severity?: string | null;
  status?: string | null;
  geometry?: DefectGeometryDto | null;
  version?: string | null;
};

export type DefectPageDto = {
  items: DefectViewDto[];
  nextCursor: string | null;
};

export type SourceGps = {
  source?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  accuracyMeters?: number | null;
};

export type SourceEvidence = {
  kind: string;
  fileId?: string | null;
  evidenceId?: string | null;
  contentPath?: string | null;
  capturedAt?: string | null;
  gps?: SourceGps | null;
  supplementId?: string | null;
  taskId?: string | null;
  submissionId?: string | null;
  timestampMs?: number | null;
  boundingBox?: number[] | null;
  frameWidth?: number | null;
  frameHeight?: number | null;
};

export type SourceSupplement = {
  id: string;
  description?: string | null;
  receivedAt: string;
};

export type DefectSourceItem = {
  sourceKind: string;
  sourceId: string;
  caseId?: string | null;
  reportId?: string | null;
  detectionId?: string | null;
  description?: string | null;
  receivedAt?: string | null;
  detectedAt?: string | null;
  evidence?: SourceEvidence[] | null;
  supplements?: SourceSupplement[] | null;
  evidenceStatus?: string | null;
  jobId?: string | null;
  mode?: string | null;
};

export type DefectLocation = {
  status?: string | null;
  srid?: number | null;
  wkt?: string | null;
  authority?: string | null;
  axisOrder?: string | null;
  unit?: string | null;
  profilePath?: string | null;
  gps?: SourceGps | null;
};

export type DefectSourcePage = {
  defectId: string;
  location?: DefectLocation | null;
  items: DefectSourceItem[];
  measurementEvidence: SourceEvidence[];
  nextCursor: string | null;
};

export type DefectAssessmentRequestDto = {
  defectTypeCode: string;
  causeCategoryCode: string | null;
  severity: DefectSeverityCode;
  reason: string;
  evidenceIds: string[];
};

export type DefectVerificationRequestDto = {
  decision: DefectVerificationDecision;
  verificationMethod: DefectVerificationMethod;
  evidenceIds: string[];
  reason: string;
  fieldTaskId?: string | null;
  fieldSubmissionId?: string | null;
  fieldContentHash?: string | null;
};

export type PublicPublicationDto = {
  publicId: string;
  damageCategory?: string | null;
  publicStatus?: string | null;
  publishedAt: string;
};

export type CandidateMatchSourceDto = {
  kind: string;
  id: string;
  version: string;
};

export type CandidateMatchHistoryDto = {
  sourceLinkCount: number;
};

export type CandidateMatchItemDto = {
  defectId: string;
  version: string;
  segmentId?: string | null;
  priorityGroup: number;
  distanceMeters?: number | null;
  accuracyMeters?: number | null;
  reasonCodes: string[];
  evidenceRefs: string[];
  historySummary?: CandidateMatchHistoryDto | null;
  distanceStatus?: string | null;
  distanceMethod?: string | null;
  overlapStatus?: string | null;
  accuracyOverlap?: boolean | null;
};

export type CandidateMatchPageDto = {
  source?: CandidateMatchSourceDto | null;
  geometryVersion?: string | null;
  algorithmVersion?: string | null;
  items: CandidateMatchItemDto[];
  nextCursor: string | null;
  matchingLocationStatus?: string | null;
  sourceEvidenceRefs?: string[] | null;
};

export type SourceDecisionView = {
  status?: string | null;
  sourceKind?: string | null;
  sourceId: string;
  decisionId?: string | null;
  decision?: string | null;
  defectId?: string | null;
  reason?: string | null;
  actorId?: string | null;
  decidedAt?: string | null;
  version?: string | null;
};

export type CandidateClassificationDto = {
  defectTypeCode: string;
  causeCategoryCode: string | null;
  severity: DefectSeverityCode;
  roadSectionVersionId: string;
  segmentId: string | null;
};

export type CandidateDecisionRequestDto = {
  sourceKind: CandidateSourceKind;
  sourceId: string;
  sourceVersion: string;
  geometryVersion: string;
  decision: CandidateDecisionKind;
  targetDefectId: string | null;
  targetVersion: string | null;
  classification: CandidateClassificationDto | null;
  reason: string;
  supersedesDecisionId?: string | null;
  previousDecisionVersion?: string | null;
};

export type CandidateDecisionResponseDto = {
  id: string;
  sourceKind?: string | null;
  sourceId: string;
  decision?: string | null;
  defectId?: string | null;
  version?: string | null;
  supersedesDecisionId?: string | null;
};

export const DEFECT_STATUS_OPTIONS: ReadonlyArray<{value: '' | DefectStatusCode; label: string}> = [
  {value: '', label: 'Tất cả trạng thái'},
  {value: 'OPEN', label: 'Đang mở'},
  {value: 'VERIFIED', label: 'Đã xác minh'},
  {value: 'REJECTED', label: 'Đã từ chối'},
  {value: 'RESOLVED', label: 'Đã xử lý'},
  {value: 'CLOSED', label: 'Đã đóng'},
];

export const DEFECT_TYPE_OPTIONS: ReadonlyArray<{value: string; label: string}> = [
  {value: 'POTHOLE', label: 'Ổ gà'},
  {value: 'ALLIGATOR_CRACK', label: 'Nứt da cá sấu'},
  {value: 'LONGITUDINAL_CRACK', label: 'Nứt dọc mặt đường'},
  {value: 'TRANSVERSE_CRACK', label: 'Nứt ngang mặt đường'},
  {value: 'OBLIQUE_CRACK', label: 'Nứt xiên mặt đường'},
  {value: 'REPAIR_PATCH', label: 'Vết vá'},
];

export const DEFECT_SEVERITY_OPTIONS: ReadonlyArray<{value: DefectSeverityCode; label: string}> = [
  {value: 'LOW', label: 'Thấp'},
  {value: 'MEDIUM', label: 'Trung bình'},
  {value: 'HIGH', label: 'Cao'},
  {value: 'CRITICAL', label: 'Nghiêm trọng'},
];

export const DEFECT_CAUSE_OPTIONS: ReadonlyArray<{value: string; label: string}> = [
  {value: '', label: 'Chưa xác định nguyên nhân'},
  {value: 'TRAFFIC_LOAD', label: 'Tải trọng giao thông'},
  {value: 'WEATHER_DRAINAGE', label: 'Thời tiết và thoát nước'},
  {value: 'MATERIAL_AGING', label: 'Lão hóa vật liệu'},
  {value: 'CONSTRUCTION_DEFECT', label: 'Lỗi thi công'},
  {value: 'UTILITY_CUT', label: 'Đào cắt hạ tầng'},
  {value: 'OTHER', label: 'Nguyên nhân khác'},
];

export const VERIFICATION_DECISION_OPTIONS: ReadonlyArray<{value: DefectVerificationDecision; label: string}> = [
  {value: 'CONFIRM', label: 'Xác nhận khiếm khuyết'},
  {value: 'REJECT', label: 'Từ chối khiếm khuyết'},
];

export const VERIFICATION_METHOD_OPTIONS: ReadonlyArray<{value: DefectVerificationMethod; label: string}> = [
  {value: 'EXISTING_EVIDENCE', label: 'Từ minh chứng sẵn có'},
  {value: 'FIELD', label: 'Từ kết quả đo đạc hiện trường'},
  {value: 'DRONE', label: 'Từ dữ liệu thiết bị bay'},
];

export const CANDIDATE_SOURCE_KIND_OPTIONS: ReadonlyArray<{value: CandidateSourceKind; label: string}> = [
  {value: 'REPORT', label: 'Phản ánh người dân'},
  {value: 'AI_DETECTION', label: 'Phát hiện AI'},
  {value: 'FIELD_OBSERVATION', label: 'Lỗi phát sinh hiện trường'},
];

export const CANDIDATE_DECISION_OPTIONS: ReadonlyArray<{value: CandidateDecisionKind; label: string}> = [
  {value: 'KEEP_NEW', label: 'Tạo khiếm khuyết mới'},
  {value: 'LINK_EXISTING', label: 'Liên kết khiếm khuyết sẵn có'},
  {value: 'REJECT', label: 'Từ chối ứng viên'},
];

export function defectStatusLabel(status?: string | null): string {
  const key = (status ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    OPEN: 'Đang mở',
    VERIFIED: 'Đã xác minh',
    REJECTED: 'Đã từ chối',
    RESOLVED: 'Đã xử lý',
    CLOSED: 'Đã đóng',
  };
  return map[key] ?? 'Chưa xác định';
}

export function defectStatusTone(status?: string | null): 'neutral' | 'ok' | 'wait' | 'issue' {
  const key = (status ?? '').trim().toUpperCase();
  if (key === 'VERIFIED' || key === 'RESOLVED' || key === 'CLOSED') return 'ok';
  if (key === 'REJECTED') return 'issue';
  if (key === 'OPEN') return 'wait';
  return 'neutral';
}

export function defectSeverityLabel(severity?: string | null): string {
  const key = (severity ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    LOW: 'Thấp',
    MEDIUM: 'Trung bình',
    HIGH: 'Cao',
    CRITICAL: 'Nghiêm trọng',
  };
  return map[key] ?? 'Chưa phân mức';
}

export function defectSeverityTone(severity?: string | null): 'neutral' | 'ok' | 'wait' | 'issue' {
  const key = (severity ?? '').trim().toUpperCase();
  if (key === 'CRITICAL' || key === 'HIGH') return 'issue';
  if (key === 'MEDIUM') return 'wait';
  if (key === 'LOW') return 'ok';
  return 'neutral';
}

export function defectCauseLabel(code?: string | null): string {
  const key = (code ?? '').trim().toUpperCase();
  if (!key) return 'Chưa xác định';
  return DEFECT_CAUSE_OPTIONS.find(opt => opt.value === key)?.label ?? 'Nguyên nhân khác';
}

export function defectTypeLabel(code?: string | null): string {
  const translated = defectName(code);
  if (translated !== 'Chưa phân loại') return translated;
  const key = (code ?? '').trim().toUpperCase();
  return DEFECT_TYPE_OPTIONS.find(opt => opt.value === key)?.label ?? 'Chưa phân loại';
}

export function candidateSourceKindLabel(kind?: string | null): string {
  const key = (kind ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    REPORT: 'Phản ánh người dân',
    AI_DETECTION: 'Phát hiện AI',
    FIELD_OBSERVATION: 'Lỗi phát sinh hiện trường',
  };
  return map[key] ?? 'Nguồn khác';
}

export function candidateDecisionLabel(decision?: string | null): string {
  const key = (decision ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    KEEP_NEW: 'Tạo khiếm khuyết mới',
    LINK_EXISTING: 'Liên kết khiếm khuyết sẵn có',
    REJECT: 'Từ chối ứng viên',
  };
  return map[key] ?? 'Chưa ra quyết định';
}

export function candidateDecisionTone(decision?: string | null): 'neutral' | 'ok' | 'wait' | 'issue' {
  const key = (decision ?? '').trim().toUpperCase();
  if (key === 'KEEP_NEW' || key === 'LINK_EXISTING') return 'ok';
  if (key === 'REJECT') return 'issue';
  return 'wait';
}

export function sourceDecisionStatusLabel(status?: string | null): string {
  const key = (status ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    DECIDED: 'Đã có quyết định',
    UNDECIDED: 'Chưa có quyết định',
    PENDING: 'Đang chờ xử lý',
    NOT_FOUND: 'Chưa ghi nhận quyết định',
  };
  return map[key] ?? 'Chưa xác định';
}

export function publicationStatusLabel(status?: string | null): string {
  const key = (status ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    PUBLISHED: 'Đang công bố',
    ACTIVE: 'Đang công bố',
    WITHDRAWN: 'Đã thu hồi',
    REVOKED: 'Đã thu hồi',
    DRAFT: 'Bản nháp',
  };
  return map[key] ?? 'Đã cập nhật';
}

export function evidenceKindLabel(kind?: string | null): string {
  const key = (kind ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    REPORT_PHOTO: 'Ảnh phản ánh người dân',
    REPORT_SUPPLEMENT: 'Ảnh bổ sung phản ánh',
    AI_DETECTION_FRAME: 'Khung hình phát hiện AI',
    FIELD_MEASUREMENT: 'Minh chứng đo đạc hiện trường',
    BEFORE: 'Ảnh trước xử lý',
    AFTER: 'Ảnh sau xử lý',
    MEASUREMENT: 'Ảnh đo đạc',
  };
  return map[key] ?? 'Minh chứng hồ sơ';
}

export function locationStatusLabel(status?: string | null): string {
  const key = (status ?? '').trim().toUpperCase();
  const map: Record<string, string> = {
    AVAILABLE: 'Đã xác định vị trí',
    VERIFIED: 'Đã xác minh vị trí',
    GPS_ONLY: 'Chỉ có tọa độ GPS',
    UNAVAILABLE: 'Chưa có tọa độ xác minh',
    UNKNOWN: 'Chưa xác định vị trí',
  };
  return map[key] ?? 'Đã ghi nhận thông tin vị trí';
}

function requireProjectId(projectId: string): string {
  const cleaned = projectId.trim();
  if (!cleaned) throw new Error('Thiếu mã dự án.');
  return cleaned;
}

function sameId(a: unknown, b: string): boolean {
  return typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
}

export function defectsRoot(projectId: string): string {
  return `/projects/${encodeURIComponent(requireProjectId(projectId))}/defects`;
}

export function candidateDecisionsRoot(projectId: string): string {
  return `/projects/${encodeURIComponent(requireProjectId(projectId))}/candidate-decisions`;
}

export async function readDefectsPage(
  projectId: string,
  query: {status?: string; type?: string; segmentId?: string; pageSize?: number; cursor?: string},
  signal: AbortSignal,
): Promise<DefectPageDto> {
  const pid = requireProjectId(projectId);
  const params = new URLSearchParams();
  params.set('pageSize', String(query.pageSize ?? 25));
  if (query.status?.trim()) params.set('status', query.status.trim());
  if (query.type?.trim()) params.set('type', query.type.trim());
  if (query.segmentId?.trim()) params.set('segmentId', query.segmentId.trim());
  if (query.cursor?.trim()) params.set('cursor', query.cursor.trim());

  const raw = await request<{items?: unknown; nextCursor?: unknown}>(
    `${defectsRoot(pid)}?${params.toString()}`,
    {signal},
  );
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) {
    throw new Error('Dữ liệu danh sách khiếm khuyết không đúng định dạng.');
  }
  const items = raw.items as DefectViewDto[];
  for (const row of items) {
    if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim()) {
      throw new Error('Bản ghi khiếm khuyết thiếu mã định danh.');
    }
    if (row.projectId && !sameId(row.projectId, pid)) {
      throw new Error('Danh sách chứa khiếm khuyết không thuộc dự án đang chọn.');
    }
  }
  const nextCursor =
    typeof raw.nextCursor === 'string' && raw.nextCursor.trim() ? raw.nextCursor.trim() : null;
  return {items, nextCursor};
}

export async function readDefectDetail(
  projectId: string,
  defectId: string,
  signal: AbortSignal,
): Promise<DefectViewDto> {
  const pid = requireProjectId(projectId);
  const data = await request<DefectViewDto>(
    `${defectsRoot(pid)}/${encodeURIComponent(defectId)}`,
    {signal},
  );
  if (!data || typeof data !== 'object' || !sameId(data.id, defectId)) {
    throw new Error('Hồ sơ khiếm khuyết trả về không khớp mục đang chọn.');
  }
  if (data.projectId && !sameId(data.projectId, pid)) {
    throw new Error('Hồ sơ khiếm khuyết không thuộc dự án đang mở.');
  }
  return data;
}

export async function readDefectSources(
  projectId: string,
  defectId: string,
  query: {pageSize?: number; cursor?: string},
  signal: AbortSignal,
): Promise<DefectSourcePage> {
  const pid = requireProjectId(projectId);
  const params = new URLSearchParams();
  params.set('pageSize', String(query.pageSize ?? 50));
  if (query.cursor?.trim()) params.set('cursor', query.cursor.trim());
  const raw = await request<DefectSourcePage>(
    `${defectsRoot(pid)}/${encodeURIComponent(defectId)}/sources?${params.toString()}`,
    {signal},
  );
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dữ liệu nguồn khiếm khuyết không đúng định dạng.');
  }
  return {
    defectId: raw.defectId || defectId,
    location: raw.location ?? null,
    items: Array.isArray(raw.items) ? raw.items : [],
    measurementEvidence: Array.isArray(raw.measurementEvidence) ? raw.measurementEvidence : [],
    nextCursor: typeof raw.nextCursor === 'string' && raw.nextCursor.trim() ? raw.nextCursor.trim() : null,
  };
}

export async function readCandidates(
  projectId: string,
  query: {
    sourceKind: CandidateSourceKind;
    sourceId: string;
    expand?: boolean;
    pageSize?: number;
    cursor?: string;
  },
  signal: AbortSignal,
): Promise<CandidateMatchPageDto> {
  const pid = requireProjectId(projectId);
  const params = new URLSearchParams();
  params.set('sourceKind', query.sourceKind);
  params.set('sourceId', query.sourceId.trim());
  if (query.expand) params.set('expand', 'true');
  params.set('pageSize', String(query.pageSize ?? 25));
  if (query.cursor?.trim()) params.set('cursor', query.cursor.trim());

  const raw = await request<CandidateMatchPageDto>(
    `/projects/${encodeURIComponent(pid)}/candidates?${params.toString()}`,
    {signal},
  );
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dữ liệu ứng viên đối chiếu không đúng định dạng.');
  }
  return {
    ...raw,
    items: Array.isArray(raw.items) ? raw.items : [],
    nextCursor: typeof raw.nextCursor === 'string' && raw.nextCursor.trim() ? raw.nextCursor.trim() : null,
  };
}

export async function readCurrentCandidateDecision(
  projectId: string,
  query: {sourceKind: CandidateSourceKind; sourceId: string},
  signal: AbortSignal,
): Promise<SourceDecisionView> {
  const pid = requireProjectId(projectId);
  const params = new URLSearchParams({
    sourceKind: query.sourceKind,
    sourceId: query.sourceId.trim(),
  });
  return request<SourceDecisionView>(
    `${candidateDecisionsRoot(pid)}?${params.toString()}`,
    {signal},
  );
}

export async function readCandidateDecisionDetail(
  projectId: string,
  decisionId: string,
  signal: AbortSignal,
): Promise<CandidateDecisionResponseDto> {
  const pid = requireProjectId(projectId);
  const data = await request<CandidateDecisionResponseDto>(
    `${candidateDecisionsRoot(pid)}/${encodeURIComponent(decisionId.trim())}`,
    {signal},
  );
  if (!data || typeof data !== 'object' || !sameId(data.id, decisionId.trim())) {
    throw new Error('Chi tiết quyết định ứng viên không khớp mã đang tra cứu.');
  }
  return data;
}

export function assessDefectCommand(
  projectId: string,
  defectId: string,
  input: DefectAssessmentRequestDto,
  version?: string | null,
): PmCommand {
  return {
    path: `${defectsRoot(projectId)}/${encodeURIComponent(defectId)}/assessments`,
    body: JSON.stringify({
      defectTypeCode: input.defectTypeCode,
      causeCategoryCode: input.causeCategoryCode,
      severity: input.severity,
      reason: input.reason,
      evidenceIds: input.evidenceIds,
    }),
    version: version?.trim() || undefined,
  };
}

export function verifyDefectCommand(
  projectId: string,
  defectId: string,
  input: DefectVerificationRequestDto,
  version?: string | null,
): PmCommand {
  const payload: Record<string, unknown> = {
    decision: input.decision,
    verificationMethod: input.verificationMethod,
    evidenceIds: input.evidenceIds,
    reason: input.reason,
  };
  if (input.verificationMethod === 'FIELD') {
    payload.fieldTaskId = input.fieldTaskId ?? null;
    payload.fieldSubmissionId = input.fieldSubmissionId ?? null;
    payload.fieldContentHash = input.fieldContentHash ?? null;
  }
  return {
    path: `${defectsRoot(projectId)}/${encodeURIComponent(defectId)}/verification-decisions`,
    body: JSON.stringify(payload),
    version: version?.trim() || undefined,
  };
}

export function publishDefectCommand(projectId: string, defectId: string): PmCommand {
  return {
    path: `${defectsRoot(projectId)}/${encodeURIComponent(defectId)}/publications`,
    body: '{}',
  };
}

export function withdrawPublicationCommand(projectId: string, publicId: string): PmCommand {
  const pid = requireProjectId(projectId);
  return {
    path: `/projects/${encodeURIComponent(pid)}/publications/${encodeURIComponent(publicId.trim())}/withdraw`,
    body: '{}',
  };
}

export function decideCandidateCommand(
  projectId: string,
  input: CandidateDecisionRequestDto,
): PmCommand {
  const payload: Record<string, unknown> = {
    sourceKind: input.sourceKind,
    sourceId: input.sourceId,
    sourceVersion: input.sourceVersion,
    geometryVersion: input.geometryVersion,
    decision: input.decision,
    targetDefectId: input.decision === 'LINK_EXISTING' ? input.targetDefectId : null,
    targetVersion: input.decision === 'LINK_EXISTING' ? input.targetVersion : null,
    classification: input.decision === 'KEEP_NEW' ? input.classification : null,
    reason: input.reason,
  };
  if (input.supersedesDecisionId && input.previousDecisionVersion) {
    payload.supersedesDecisionId = input.supersedesDecisionId;
    payload.previousDecisionVersion = input.previousDecisionVersion;
  }
  return {
    path: candidateDecisionsRoot(projectId),
    body: JSON.stringify(payload),
  };
}
