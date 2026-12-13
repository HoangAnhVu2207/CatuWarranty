import {pages, request} from '../../../core/http';
import type {PmCommand} from '../shared/usePmCommand';
import {normalizeFieldStatus, normalizeTaskCodeSearch} from './field.labels';
import type {
  FieldInspectionTaskPage,
  FieldStartOrigin,
  FieldTaskDetail,
  FieldTaskGeometry,
  FieldTaskListItem,
  FieldTaskListQuery,
  ProjectWorkPackagePin,
} from './field.types';

const DEFAULT_PAGE_LIMIT = 25;

function requireProjectId(projectId: string): string {
  const cleaned = projectId.trim();
  if (!cleaned) {
    throw new Error('Thiếu mã dự án để tải danh sách hiện trường.');
  }
  return cleaned;
}

export function fieldTasksRoot(projectId: string): string {
  return `/projects/${encodeURIComponent(requireProjectId(projectId))}/field-inspection-tasks`;
}

/**
 * Pins the current project's work-package before issuing any child Field reads.
 * Strictly asserts that the returned projectId is present and matches the requested projectId.
 */
export async function readProjectWorkPackagePin(
  projectId: string,
  signal: AbortSignal,
): Promise<ProjectWorkPackagePin> {
  const expectedProjectId = requireProjectId(projectId);
  const pin = await request<ProjectWorkPackagePin>(
    `/projects/${encodeURIComponent(expectedProjectId)}/work-package`,
    {signal},
  );
  if (
    !pin ||
    typeof pin !== 'object' ||
    typeof pin.projectId !== 'string' ||
    pin.projectId.toLowerCase() !== expectedProjectId.toLowerCase()
  ) {
    throw new Error('Gói công việc trả về không khớp dự án đang chọn.');
  }
  return pin;
}

type RawFieldListPage = {
  items?: unknown;
  nextCursor?: unknown;
};

/**
 * Reads a single page of field inspection tasks for the pinned project.
 * - Uses canonical status enum (drops invalid values so invalid queries are never sent).
 * - Uses trimmed taskCode search capped at 80 chars.
 * - Preserves all returned purposes without client-side filtering.
 * - Never masks 401/403/5xx or malformed response shapes.
 */
export async function readFieldInspectionTasks(
  projectId: string,
  query: FieldTaskListQuery,
  signal: AbortSignal,
): Promise<FieldInspectionTaskPage> {
  const expectedProjectId = requireProjectId(projectId);
  const params = new URLSearchParams();
  params.set('limit', String(query.limit ?? DEFAULT_PAGE_LIMIT));

  const afterId = (query.afterId ?? '').trim();
  if (afterId) params.set('afterId', afterId);

  const canonicalStatus = normalizeFieldStatus(query.status);
  if (canonicalStatus) params.set('status', canonicalStatus);

  const normalizedSearch = normalizeTaskCodeSearch(query.search);
  if (normalizedSearch) params.set('search', normalizedSearch);

  const raw = await request<RawFieldListPage>(
    `${fieldTasksRoot(expectedProjectId)}?${params.toString()}`,
    {signal},
  );

  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items)) {
    throw new Error('Dữ liệu danh sách nhiệm vụ hiện trường không đúng định dạng.');
  }

  const items: FieldTaskListItem[] = [];
  for (const row of raw.items) {
    if (!row || typeof row !== 'object') {
      throw new Error('Bản ghi nhiệm vụ hiện trường không đúng định dạng.');
    }
    const candidate = row as FieldTaskListItem;
    if (typeof candidate.id !== 'string' || !candidate.id.trim()) {
      throw new Error('Nhiệm vụ hiện trường thiếu mã định danh.');
    }
    if (
      typeof candidate.projectId !== 'string' ||
      candidate.projectId.toLowerCase() !== expectedProjectId.toLowerCase()
    ) {
      throw new Error('Danh sách chứa nhiệm vụ không thuộc dự án đang chọn.');
    }
    items.push(candidate);
  }

  const nextCursor =
    typeof raw.nextCursor === 'string' && raw.nextCursor.trim()
      ? raw.nextCursor.trim()
      : null;

  return {items, nextCursor};
}


function sameId(a: unknown, b: string): boolean {
  return typeof a === 'string' && a.toLowerCase() === b.toLowerCase();
}

/** Authoritative read-only task detail. Does not require ETag. Rejects wrong identity. */
export async function readFieldTaskDetail(
  projectId: string,
  taskId: string,
  signal: AbortSignal,
): Promise<FieldTaskDetail> {
  const pid = requireProjectId(projectId);
  const data = await request<FieldTaskDetail>(
    `${fieldTasksRoot(pid)}/${encodeURIComponent(taskId)}`,
    {signal},
  );
  if (!data || typeof data !== 'object' || !sameId(data.id, taskId) || !sameId(data.projectId, pid)) {
    throw new Error('Hồ sơ trả về không khớp nhiệm vụ hoặc dự án đang mở.');
  }
  return data;
}

export async function readFieldTaskGeometry(
  projectId: string,
  taskId: string,
  signal: AbortSignal,
): Promise<FieldTaskGeometry> {
  const pid = requireProjectId(projectId);
  const data = await request<FieldTaskGeometry>(
    `${fieldTasksRoot(pid)}/${encodeURIComponent(taskId)}/geometry`,
    {signal},
  );
  if (!data || typeof data !== 'object' || !sameId(data.taskId, taskId) || !sameId(data.projectId, pid)) {
    throw new Error('Hình học trả về không khớp nhiệm vụ hoặc dự án đang mở.');
  }
  return data;
}

export async function readFieldStartOrigin(
  projectId: string,
  taskId: string,
  signal: AbortSignal,
): Promise<FieldStartOrigin> {
  const pid = requireProjectId(projectId);
  const data = await request<FieldStartOrigin>(
    `${fieldTasksRoot(pid)}/${encodeURIComponent(taskId)}/start-origin`,
    {signal},
  );
  if (!data || typeof data !== 'object') {
    throw new Error('Điểm xuất phát trả về không đúng định dạng.');
  }
  return data;
}

/* ============================================================================
 * PM Field Inspection Write Contracts & Helpers
 * ============================================================================ */

export type FieldMeasurementTypeCode = 1 | 2 | 3 | 4 | 5 | 6;
export type FieldTaskCreatePurpose = 'PRE_MEASUREMENT' | 'POST_REPAIR' | 'VERIFICATION';
export type FieldTaskSourceKind = 'REPORTER' | 'SURVEY' | 'FIELD_OBSERVATION';
export type FieldHandoverState = 'NONE' | 'PARTIAL' | 'CAPTURED_INTAKE' | 'UNKNOWN';
export type FieldReviewDecision = 'CONFIRM' | 'NO_DEFECT' | 'SUPPLEMENT';
export type FieldLocationImpactAction = 'STOP' | 'REASSIGN' | 'CONTINUE' | 'VERIFY';
export type FieldEvidenceReuseSourceKind = 'REPORTER' | 'DRONE';

export const FIELD_MEASUREMENT_TYPE_OPTIONS: ReadonlyArray<{value: FieldMeasurementTypeCode; label: string}> = [
  {value: 1, label: 'Độ sâu lún / ổ gà'},
  {value: 2, label: 'Chênh cao bậc tấm bê tông'},
  {value: 3, label: 'Mức độ xói lở lề đường'},
  {value: 4, label: 'Diện tích hư hỏng'},
  {value: 5, label: 'Chiều dài hư hỏng'},
  {value: 6, label: 'Chiều rộng hư hỏng'},
];

export const FIELD_CREATE_PURPOSE_OPTIONS: ReadonlyArray<{value: FieldTaskCreatePurpose; label: string}> = [
  {value: 'PRE_MEASUREMENT', label: 'Đo đạc trước sửa chữa'},
  {value: 'VERIFICATION', label: 'Xác minh hiện trường'},
  {value: 'POST_REPAIR', label: 'Kiểm tra sau sửa chữa'},
];

export const FIELD_SOURCE_KIND_OPTIONS: ReadonlyArray<{value: FieldTaskSourceKind; label: string}> = [
  {value: 'REPORTER', label: 'Phản ánh người dân'},
  {value: 'SURVEY', label: 'Khảo sát thiết bị bay'},
  {value: 'FIELD_OBSERVATION', label: 'Lỗi phát sinh hiện trường'},
];

export const FIELD_HANDOVER_STATE_OPTIONS: ReadonlyArray<{value: FieldHandoverState; label: string}> = [
  {value: 'NONE', label: 'Chưa có phần thực hiện'},
  {value: 'PARTIAL', label: 'Đã thực hiện một phần'},
  {value: 'CAPTURED_INTAKE', label: 'Đã thu thập dữ liệu đo đạc'},
  {value: 'UNKNOWN', label: 'Chưa xác định phần thực hiện'},
];

export const FIELD_REVIEW_DECISION_OPTIONS: ReadonlyArray<{value: FieldReviewDecision; label: string}> = [
  {value: 'CONFIRM', label: 'Xác nhận có khiếm khuyết'},
  {value: 'NO_DEFECT', label: 'Xác nhận không có khiếm khuyết'},
  {value: 'SUPPLEMENT', label: 'Yêu cầu bổ sung hồ sơ'},
];

export const FIELD_IMPACT_ACTION_OPTIONS: ReadonlyArray<{value: FieldLocationImpactAction; label: string}> = [
  {value: 'CONTINUE', label: 'Tiếp tục theo mốc hiện tại'},
  {value: 'VERIFY', label: 'Xác minh lại vị trí hiện trường'},
  {value: 'REASSIGN', label: 'Phân công lại đội xử lý'},
  {value: 'STOP', label: 'Dừng và hủy nhiệm vụ'},
];

export const FIELD_REUSE_SOURCE_KIND_OPTIONS: ReadonlyArray<{value: FieldEvidenceReuseSourceKind; label: string}> = [
  {value: 'REPORTER', label: 'Ảnh từ phản ánh người dân'},
  {value: 'DRONE', label: 'Dữ liệu từ thiết bị bay'},
];

export type FieldTaskCreateInput = {
  defectId: string;
  defectVersion: string;
  surveyId: string | null;
  sourceKind: FieldTaskSourceKind;
  routeVersionId: string;
  segmentSetId: string | null;
  layoutRevisionId: string | null;
  slabId: string | null;
  purpose: FieldTaskCreatePurpose;
  requiredMeasurementType: FieldMeasurementTypeCode;
  measurementScope: string;
  instructions: string | null;
  assignedToUserId: string;
  dueAt: string;
  mapPublicationId?: string | null;
  crsProfileRevisionId?: string | null;
  fieldDiscoveryId?: string | null;
};

export type FieldHandoverInput = {
  performedPortionState: FieldHandoverState;
  summary: string;
  startOriginId: string;
  submissionIds: string[];
  recipientUserId: string | null;
};

export type FieldTaskActionInput = {
  reason: string;
  assignedToUserId?: string | null;
  handover?: FieldHandoverInput | null;
};

export type FieldReviewInput = {
  submissionId: string;
  decision: FieldReviewDecision;
  reason: string;
};

export type FieldReviewView = {
  id: string;
  taskId: string;
  submissionId: string;
  decision?: string | null;
  receiptActivation?: string | null;
};

export type FieldLocationImpactActionInput = {
  impactId: string;
  action: FieldLocationImpactAction;
  reason: string;
  assignedToUserId?: string | null;
  handover?: FieldHandoverInput | null;
};

export type FieldLocationImpactDecisionView = {
  id: string;
  impactId: string;
  taskId: string;
  action: FieldLocationImpactAction;
  executionStatus: string;
  facts?: unknown;
};

export type FieldEvidenceReuseInput = {
  fileId: string;
  sourceEvidenceId: string;
  sourceKind: FieldEvidenceReuseSourceKind;
  expectedChecksum: string;
  reason: string;
};

export type FieldEvidenceReuseView = {
  id: string;
  taskId: string;
  fileId: string;
  sourceKind: FieldEvidenceReuseSourceKind;
  fileChecksum: string;
  reason: string;
  occurredAt: string;
};

export type FieldCrewOption = {
  userId: string;
  displayName: string;
};

export type FieldDefectOption = {
  id: string;
  defectTypeCode?: string | null;
  severity?: string | null;
  status?: string | null;
  roadSectionVersionId?: string | null;
  segmentId?: string | null;
  version?: string | null;
};

export type FieldCreateFormOptions = {
  defects: FieldDefectOption[];
  crew: FieldCrewOption[];
  defaultRouteVersionId: string;
  defaultSegmentSetId: string;
};

function isActiveCrewRole(role?: string | null): boolean {
  const key = (role ?? '').trim().replace(/[\s-]+/g, '_').toUpperCase();
  return key === 'CREW' || key === 'REPAIR_CREW' || key === 'REPAIRCREW' || key === 'FIELD_CREW';
}

export async function readFieldCrewOptions(
  projectId: string,
  signal: AbortSignal,
): Promise<FieldCrewOption[]> {
  const pid = requireProjectId(projectId);
  try {
    const rows = await pages<{
      userId?: string;
      displayName?: string;
      role?: string;
      status?: string;
    }>(`/projects/${encodeURIComponent(pid)}/members`, signal);
    const seen = new Set<string>();
    const options: FieldCrewOption[] = [];
    for (const row of rows) {
      const uid = row?.userId?.trim() ?? '';
      if (!uid || seen.has(uid.toLowerCase())) continue;
      if (row.status && row.status.toUpperCase() !== 'ACTIVE') continue;
      if (!isActiveCrewRole(row.role)) continue;
      seen.add(uid.toLowerCase());
      options.push({
        userId: uid,
        displayName: row.displayName?.trim() || 'Đội hiện trường',
      });
    }
    return options;
  } catch {
    return [];
  }
}

export async function readFieldCreateOptions(
  projectId: string,
  signal: AbortSignal,
): Promise<FieldCreateFormOptions> {
  const pid = requireProjectId(projectId);
  const [defectsRes, crew, geometryRes] = await Promise.all([
    request<{items?: FieldDefectOption[]}>(
      `/projects/${encodeURIComponent(pid)}/defects?status=OPEN&pageSize=100`,
      {signal},
    ).catch(() => ({items: [] as FieldDefectOption[]})),
    readFieldCrewOptions(pid, signal),
    request<{
      route?: {routeVersionId?: string | null} | null;
      segmentSet?: {id?: string | null; status?: string | null} | null;
    }>(`/projects/${encodeURIComponent(pid)}/geometry-package`, {signal}).catch(() => null),
  ]);
  const defects = Array.isArray(defectsRes?.items)
    ? defectsRes.items.filter(item => typeof item?.id === 'string' && item.id.trim().length > 0)
    : [];
  const defaultRouteVersionId = geometryRes?.route?.routeVersionId?.trim() ?? '';
  const defaultSegmentSetId =
    geometryRes?.segmentSet?.status === 'PUBLISHED'
      ? geometryRes.segmentSet.id?.trim() ?? ''
      : '';
  return {defects, crew, defaultRouteVersionId, defaultSegmentSetId};
}

function cleanVersion(version?: string | null): string | undefined {
  const v = (version ?? '').trim();
  return v || undefined;
}

export function createFieldTaskCommand(
  projectId: string,
  input: FieldTaskCreateInput,
): PmCommand {
  const payload: Record<string, unknown> = {
    defectId: input.defectId,
    defectVersion: input.defectVersion,
    surveyId: input.surveyId,
    sourceKind: input.sourceKind,
    routeVersionId: input.routeVersionId,
    segmentSetId: input.segmentSetId,
    layoutRevisionId: input.layoutRevisionId,
    slabId: input.slabId,
    purpose: input.purpose,
    requiredMeasurementType: input.requiredMeasurementType,
    measurementScope: input.measurementScope,
    instructions: input.instructions,
    assignedToUserId: input.assignedToUserId,
    dueAt: input.dueAt,
    mapPublicationId: input.mapPublicationId ?? null,
    crsProfileRevisionId: input.crsProfileRevisionId ?? null,
  };
  if (input.fieldDiscoveryId) {
    payload.fieldDiscoveryId = input.fieldDiscoveryId;
  }
  return {
    path: fieldTasksRoot(projectId),
    body: JSON.stringify(payload),
  };
}

function buildFieldTaskActionPayload(input: FieldTaskActionInput): string {
  const payload: Record<string, unknown> = {
    reason: input.reason,
  };
  if (input.assignedToUserId !== undefined) {
    payload.assignedToUserId = input.assignedToUserId;
  }
  if (input.handover) {
    payload.handover = input.handover;
  }
  return JSON.stringify(payload);
}

export function assignFieldTaskCommand(
  projectId: string,
  taskId: string,
  input: FieldTaskActionInput,
  version?: string | null,
): PmCommand {
  return {
    path: `${fieldTasksRoot(projectId)}/${encodeURIComponent(taskId)}/assign`,
    body: buildFieldTaskActionPayload(input),
    version: cleanVersion(version),
  };
}

export function reassignFieldTaskCommand(
  projectId: string,
  taskId: string,
  input: FieldTaskActionInput,
  version?: string | null,
): PmCommand {
  return {
    path: `${fieldTasksRoot(projectId)}/${encodeURIComponent(taskId)}/reassign`,
    body: buildFieldTaskActionPayload(input),
    version: cleanVersion(version),
  };
}

export function cancelFieldTaskCommand(
  projectId: string,
  taskId: string,
  input: FieldTaskActionInput,
  version?: string | null,
): PmCommand {
  return {
    path: `${fieldTasksRoot(projectId)}/${encodeURIComponent(taskId)}/cancel`,
    body: buildFieldTaskActionPayload({reason: input.reason, handover: input.handover}),
    version: cleanVersion(version),
  };
}

export function reviewFieldTaskCommand(
  projectId: string,
  taskId: string,
  input: FieldReviewInput,
  version?: string | null,
): PmCommand {
  return {
    path: `${fieldTasksRoot(projectId)}/${encodeURIComponent(taskId)}/reviews`,
    body: JSON.stringify({
      submissionId: input.submissionId,
      decision: input.decision,
      reason: input.reason,
    }),
    version: cleanVersion(version),
  };
}

export function decideFieldLocationImpactCommand(
  projectId: string,
  taskId: string,
  input: FieldLocationImpactActionInput,
  version?: string | null,
): PmCommand {
  const payload: Record<string, unknown> = {
    impactId: input.impactId,
    action: input.action,
    reason: input.reason,
  };
  if (input.assignedToUserId !== undefined) {
    payload.assignedToUserId = input.assignedToUserId;
  }
  if (input.handover) {
    payload.handover = input.handover;
  }
  return {
    path: `${fieldTasksRoot(projectId)}/${encodeURIComponent(taskId)}/location-impact-decisions`,
    body: JSON.stringify(payload),
    version: cleanVersion(version),
  };
}

export function reuseFieldEvidenceCommand(
  projectId: string,
  taskId: string,
  input: FieldEvidenceReuseInput,
  version?: string | null,
): PmCommand {
  return {
    path: `${fieldTasksRoot(projectId)}/${encodeURIComponent(taskId)}/evidence-reuse`,
    body: JSON.stringify({
      fileId: input.fileId,
      sourceEvidenceId: input.sourceEvidenceId,
      sourceKind: input.sourceKind,
      expectedChecksum: input.expectedChecksum,
      reason: input.reason,
    }),
    version: cleanVersion(version),
  };
}
