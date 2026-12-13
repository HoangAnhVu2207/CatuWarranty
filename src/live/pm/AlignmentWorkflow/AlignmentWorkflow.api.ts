import { ApiError, request, writeJson } from '../../core/http';
import {
  loadPmAlignmentSegmentSet,
  loadPmAlignmentSnapshot,
  type ConfirmedSegmentSetResult,
  type LoadConfirmedSegmentSetOptions,
  type LoadPmAlignmentOptions,
} from '../Alignment/pmAlignment.api';
import type {
  GeometryDraftInput,
  GeometryDraftView,
  GeometryPackageView,
  GeometryPreviewView,
  GeometrySubmissionView,
  MutationFailure,
  PmAlignmentWorkflowSnapshot,
  PmDraftReadResult,
  PmRouteContext,
  PmSubmissionReadResult,
  Readiness,
  SegmentDefinitionInput,
  SegmentPreviewView,
  SegmentPublishInput,
  SegmentSetDetailView,
  SourceErrorKind,
  SubmissionReviewEntry,
} from './AlignmentWorkflow.types';

const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_INLINE_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TECHNICAL_ERROR_PATTERN =
  /\b(?:HTTP\s*\d{3}|status\s*\d{3}|ERR_[A-Z0-9_]+|ECONN[A-Z]+|TypeError|SyntaxError|ReferenceError|Failed to fetch|NetworkError|[a-z]+(?:_[a-z0-9]+)+)\b|(?:^|[\s:(])(?:40[01349]|412|42[289]|50[0-4])(?=$|[\s:.,)])/i;

const KNOWN_SUBMISSION_ABSENCE_CODE = 'road_geometry_submission_not_found';
const KNOWN_DRAFT_ABSENCE_CODE = 'road_geometry_draft_not_found';

function assertGuid(value: string, label: string): string {
  const trimmed = value.trim();
  if (!GUID_PATTERN.test(trimmed)) {
    throw new Error(`Mã ${label} không hợp lệ.`);
  }
  return trimmed;
}

function assertNonEmpty(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Thiếu ${label}.`);
  }
  return trimmed;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError') return true;
  return error instanceof Error && error.name === 'AbortError';
}

function sanitizeMessage(message: string | undefined, fallback: string): string {
  if (!message) return fallback;
  const trimmed = message.trim();
  if (!trimmed || UUID_INLINE_PATTERN.test(trimmed) || TECHNICAL_ERROR_PATTERN.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

function classifyReadError(error: unknown, fallback: string, signal?: AbortSignal): { kind: SourceErrorKind; message: string } {
  if (isAbortError(error, signal)) throw error;
  if (error instanceof ApiError) {
    if (error.status === 401) return { kind: 'unauthorized', message: 'Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại.' };
    if (error.status === 403) return { kind: 'forbidden', message: 'Bạn không có quyền truy cập hồ sơ hình học của dự án này.' };
    if (error.status === 404) return { kind: 'not_found', message: 'Không tìm thấy tài nguyên hình học trong dự án này.' };
    if (error.status === 429 || error.status >= 500) return { kind: 'unavailable', message: 'Hệ thống tạm thời gián đoạn. Vui lòng thử lại sau.' };
    return { kind: 'error', message: sanitizeMessage(error.message, fallback) };
  }
  return { kind: 'unavailable', message: 'Hệ thống tạm thời gián đoạn. Vui lòng thử lại sau.' };
}

export function classifyMutationError(error: unknown, fallback = 'Chưa thể hoàn tất thao tác. Vui lòng thử lại.'): MutationFailure {
  if (error instanceof ApiError) {
    const base = { status: error.status, code: error.code, correlationId: error.correlation };
    if (error.status === 401) {
      return { ...base, kind: 'unauthorized', message: 'Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại.', requiresReload: false };
    }
    if (error.status === 403) {
      return { ...base, kind: 'forbidden', message: 'Bạn không có quyền thực hiện thao tác này trên dự án đang chọn.', requiresReload: false };
    }
    if (error.status === 404) {
      return { ...base, kind: 'not_found', message: 'Hồ sơ không còn tồn tại trong dự án này. Hãy tải lại dữ liệu.', requiresReload: true };
    }
    if (error.status === 409) {
      return { ...base, kind: 'conflict', message: 'Trạng thái hồ sơ đã thay đổi. Hãy tải lại và xác nhận lại trước khi gửi.', requiresReload: true };
    }
    if (error.status === 412 || error.status === 428) {
      return { ...base, kind: 'precondition', message: 'Phiên bản hồ sơ đã cũ. Hãy tải lại phiên bản mới nhất trước khi tiếp tục.', requiresReload: true };
    }
    if (error.status === 400 || error.status === 422) {
      return { ...base, kind: 'validation', message: sanitizeMessage(error.message, 'Dữ liệu gửi chưa hợp lệ. Hãy kiểm tra lại thông tin đã nhập.'), requiresReload: false };
    }
    if (error.status === 429 || error.status >= 500) {
      return { ...base, kind: 'unavailable', message: 'Hệ thống tạm thời gián đoạn. Vui lòng thử lại sau.', requiresReload: false };
    }
    return { ...base, kind: 'error', message: sanitizeMessage(error.message, fallback), requiresReload: false };
  }
  return { kind: 'unavailable', message: sanitizeMessage(error instanceof Error ? error.message : undefined, fallback), requiresReload: false };
}

function projectBase(projectId: string): string {
  return `/projects/${assertGuid(projectId, 'dự án')}`;
}

function routeBase(ctx: PmRouteContext): string {
  const projectId = assertGuid(ctx.projectId, 'dự án');
  const roadSectionId = assertGuid(ctx.roadSectionId, 'đoạn đường');
  const routeVersionId = assertGuid(ctx.routeVersionId, 'phiên bản tuyến');
  return `/projects/${projectId}/road-sections/${roadSectionId}/versions/${routeVersionId}`;
}

function normalizeReviewEntry(raw: unknown): SubmissionReviewEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const number = typeof item.number === 'number' && Number.isFinite(item.number) ? item.number : null;
  const outcome = typeof item.outcome === 'string' && item.outcome.trim() ? item.outcome.trim() : null;
  if (number === null || !outcome) return null;
  return {
    number,
    outcome,
    rejectionReason: typeof item.rejectionReason === 'string' ? item.rejectionReason : null,
    decidedAt: typeof item.decidedAt === 'string' ? item.decidedAt : null,
    decidedBy: typeof item.decidedBy === 'string' ? item.decidedBy : null,
    submittedAt: typeof item.submittedAt === 'string' ? item.submittedAt : null,
    submittedBy: typeof item.submittedBy === 'string' ? item.submittedBy : null,
  };
}

function normalizeSubmission(raw: unknown, expectedProjectId: string): GeometrySubmissionView | null {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  const projectId = typeof item.projectId === 'string' ? item.projectId.trim() : '';
  const status = typeof item.status === 'string' ? item.status.trim() : '';
  if (!projectId || projectId !== expectedProjectId || !status) return null;
  const reviews = Array.isArray(item.reviews)
    ? item.reviews.map(normalizeReviewEntry).filter((entry): entry is SubmissionReviewEntry => entry !== null)
    : undefined;
  return {
    projectId,
    draftId: typeof item.draftId === 'string' && item.draftId.trim() ? item.draftId.trim() : null,
    roadSectionId: typeof item.roadSectionId === 'string' && item.roadSectionId.trim() ? item.roadSectionId.trim() : null,
    status,
    confirmedRouteVersionId:
      typeof item.confirmedRouteVersionId === 'string' && item.confirmedRouteVersionId.trim()
        ? item.confirmedRouteVersionId.trim()
        : null,
    version: typeof item.version === 'string' && item.version.trim() ? item.version.trim() : null,
    currentReview: normalizeReviewEntry(item.currentReview),
    previousRejection: normalizeReviewEntry(item.previousRejection),
    reviews,
  };
}

function validateDraftResponse(draft: GeometryDraftView, expectedProjectId: string, expectedDraftId?: string): GeometryDraftView {
  if (!draft || draft.projectId !== expectedProjectId || !draft.id) {
    throw new Error('Phản hồi bản nháp không khớp dự án đang chọn.');
  }
  if (expectedDraftId && draft.id !== expectedDraftId) {
    throw new Error('Phản hồi bản nháp không khớp mã bản nháp đã chọn.');
  }
  return draft;
}

function validateSegmentSetResponse(set: SegmentSetDetailView, expectedRouteVersionId: string, expectedSetId?: string): SegmentSetDetailView {
  if (!set || !set.id || set.routeVersionId !== expectedRouteVersionId) {
    throw new Error('Phản hồi bộ đoạn không khớp phiên bản tuyến đã chọn.');
  }
  if (expectedSetId && set.id !== expectedSetId) {
    throw new Error('Phản hồi bộ đoạn không khớp mã bộ đoạn đã chọn.');
  }
  return set;
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pm-geo-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// --- Reads (work-package gated via loadPmAlignmentSnapshot; explicit 404 absence codes) ---

/**
 * Reads full submission including review history (`currentReview`, `previousRejection`, `reviews`).
 * Only call after work-package gate succeeds; distinguishes `road_geometry_submission_not_found`
 * from proxy/routing 404 (`preview_route_not_found` or uncoded 404).
 */
export async function readGeometrySubmission(projectId: string, signal?: AbortSignal): Promise<PmSubmissionReadResult> {
  const pid = assertGuid(projectId, 'dự án');
  try {
    const raw = await request<unknown>(`${projectBase(pid)}/road-geometry-submission`, { signal });
    const submission = normalizeSubmission(raw, pid);
    if (!submission) {
      return { status: 'invalid', message: 'Dữ liệu bản trình tim tuyến không khớp với dự án đang chọn.' };
    }
    return { status: 'ok', submission };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === KNOWN_SUBMISSION_ABSENCE_CODE) {
      return { status: 'empty' };
    }
    const classified = classifyReadError(error, 'Chưa thể tải thông tin bản trình tim tuyến.', signal);
    return { status: classified.kind, message: classified.message };
  }
}

/**
 * Reads draft detail and refreshes readiness fail-closed.
 * If readiness refresh fails, returns `status: 'readiness_error'` instead of falling back to stale readiness.
 * Only treats `404 road_geometry_draft_not_found` as expected absence.
 */
export async function readGeometryDraft(
  projectId: string,
  draftId: string,
  signal?: AbortSignal,
): Promise<PmDraftReadResult> {
  const pid = assertGuid(projectId, 'dự án');
  const did = assertGuid(draftId, 'bản nháp');
  const draftPath = `${projectBase(pid)}/road-geometry-drafts/${did}`;
  try {
    const draft = await request<GeometryDraftView>(draftPath, { signal });
    if (!draft || draft.projectId !== pid || draft.id !== did) {
      return { status: 'invalid', message: 'Chi tiết bản nháp không khớp với dự án đã chọn.' };
    }
    try {
      const readiness = await request<Readiness>(`${draftPath}/readiness`, { signal });
      return { status: 'ok', draft, readiness };
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      const classified = classifyReadError(error, 'Chưa thể kiểm tra điều kiện sẵn sàng của bản nháp.', signal);
      return { status: 'readiness_error', draft, message: classified.message };
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === KNOWN_DRAFT_ABSENCE_CODE) {
      return { status: 'empty' };
    }
    const classified = classifyReadError(error, 'Chưa thể tải chi tiết bản nháp tim tuyến.', signal);
    return { status: classified.kind, message: classified.message };
  }
}

/**
 * Loads PM Alignment Workflow snapshot gated by `loadPmAlignmentSnapshot` (work-package first).
 * Derives draft/confirmed views from the shared snapshot without duplicate draft GETs;
 * fetches `readGeometrySubmission` only when gate passed and a submission exists, solely to
 * preserve `currentReview` / `previousRejection` / `reviews` stripped by `SubmissionRecord`.
 */
export async function loadPmAlignmentWorkflowSnapshot(
  projectId: string,
  signal: AbortSignal,
  options: LoadPmAlignmentOptions = {},
): Promise<PmAlignmentWorkflowSnapshot> {
  const pid = assertGuid(projectId, 'dự án');
  const alignment = await loadPmAlignmentSnapshot(pid, signal, {
    ...options,
    includeDraft: options.includeDraft ?? true,
  });

  if (alignment.status === 'blocked') {
    return {
      status: 'blocked',
      projectId: pid,
      gate: alignment.gate,
    };
  }

  let submissionHistory: PmSubmissionReadResult;
  if (alignment.draftView.submissionState.status === 'empty') {
    submissionHistory = { status: 'empty' };
  } else if (alignment.draftView.submissionState.status === 'ok') {
    submissionHistory = await readGeometrySubmission(pid, signal);
  } else {
    submissionHistory = {
      status: alignment.draftView.submissionState.status,
      message: alignment.draftView.submissionState.message,
    };
  }

  return {
    status: 'ready',
    projectId: pid,
    alignment,
    submissionHistory,
  };
}

export async function readConfirmedSegmentSet(
  ctx: PmRouteContext,
  segmentSetId: string,
  signal: AbortSignal,
  options?: LoadConfirmedSegmentSetOptions,
): Promise<ConfirmedSegmentSetResult> {
  const sid = assertGuid(segmentSetId, 'bộ đoạn');
  return loadPmAlignmentSegmentSet(
    assertGuid(ctx.projectId, 'dự án'),
    assertGuid(ctx.roadSectionId, 'đoạn đường'),
    assertGuid(ctx.routeVersionId, 'phiên bản tuyến'),
    routeBase(ctx),
    sid,
    signal,
    options,
  );
}

export async function readGeometryPackage(
  projectId: string,
  routeVersionId: string,
  segmentSetId: string,
  signal?: AbortSignal,
): Promise<GeometryPackageView> {
  const pid = assertGuid(projectId, 'dự án');
  const rvid = assertGuid(routeVersionId, 'phiên bản tuyến');
  const ssid = assertGuid(segmentSetId, 'bộ đoạn');
  const query = new URLSearchParams({ routeVersionId: rvid, segmentSetId: ssid });
  const pkg = await request<GeometryPackageView>(`${projectBase(pid)}/geometry-package?${query}`, { signal });
  if (pkg.projectId !== pid || pkg.route?.routeVersionId !== rvid || pkg.segmentSet?.id !== ssid) {
    throw new Error('Gói hình học trả về không khớp tuyến và bộ đoạn đã chọn.');
  }
  return pkg;
}

// --- Mutations (caller-supplied idempotencyKey; exact If-Match only on versioned updates/transitions) ---

export async function createGeometryDraft(
  projectId: string,
  input: GeometryDraftInput,
  idempotencyKey: string,
): Promise<GeometryDraftView> {
  const pid = assertGuid(projectId, 'dự án');
  const res = await writeJson<GeometryDraftView>(
    `${projectBase(pid)}/road-geometry-drafts`,
    'POST',
    JSON.stringify(input),
    assertNonEmpty(idempotencyKey, 'Idempotency-Key'),
  );
  return validateDraftResponse(res, pid);
}

export async function updateGeometryDraft(
  projectId: string,
  draftId: string,
  version: string,
  input: GeometryDraftInput,
  idempotencyKey: string,
): Promise<GeometryDraftView> {
  const pid = assertGuid(projectId, 'dự án');
  const did = assertGuid(draftId, 'bản nháp');
  const res = await writeJson<GeometryDraftView>(
    `${projectBase(pid)}/road-geometry-drafts/${did}`,
    'PUT',
    JSON.stringify(input),
    assertNonEmpty(idempotencyKey, 'Idempotency-Key'),
    assertNonEmpty(version, 'phiên bản bản nháp'),
  );
  return validateDraftResponse(res, pid, did);
}

export async function previewGeometryDraft(
  projectId: string,
  draftId: string,
  idempotencyKey: string,
): Promise<GeometryPreviewView> {
  const pid = assertGuid(projectId, 'dự án');
  const did = assertGuid(draftId, 'bản nháp');
  return writeJson<GeometryPreviewView>(
    `${projectBase(pid)}/road-geometry-drafts/${did}/preview`,
    'POST',
    '',
    assertNonEmpty(idempotencyKey, 'Idempotency-Key'),
  );
}

export async function submitGeometryDraft(
  projectId: string,
  draftId: string,
  version: string,
  idempotencyKey: string,
): Promise<GeometrySubmissionView> {
  const pid = assertGuid(projectId, 'dự án');
  const did = assertGuid(draftId, 'bản nháp');
  const raw = await writeJson<unknown>(
    `${projectBase(pid)}/road-geometry-drafts/${did}/submit`,
    'POST',
    '',
    assertNonEmpty(idempotencyKey, 'Idempotency-Key'),
    assertNonEmpty(version, 'phiên bản bản nháp'),
  );
  const submission = normalizeSubmission(raw, pid);
  if (!submission || (submission.draftId && submission.draftId !== did)) {
    throw new Error('Phản hồi trình duyệt tim tuyến không khớp bản nháp và dự án đang chọn.');
  }
  return submission;
}

export async function previewSegmentSet(
  ctx: PmRouteContext,
  input: SegmentDefinitionInput,
  idempotencyKey: string,
): Promise<SegmentPreviewView> {
  const rvid = assertGuid(ctx.routeVersionId, 'phiên bản tuyến');
  const res = await writeJson<SegmentPreviewView>(
    `${routeBase(ctx)}/segment-sets/preview`,
    'POST',
    JSON.stringify(input),
    assertNonEmpty(idempotencyKey, 'Idempotency-Key'),
  );
  if (!res || res.routeVersionId !== rvid) {
    throw new Error('Bản xem trước bộ đoạn không khớp phiên bản tuyến đã chọn.');
  }
  return res;
}

export async function createSegmentSet(
  ctx: PmRouteContext,
  input: SegmentDefinitionInput,
  idempotencyKey: string,
): Promise<SegmentSetDetailView> {
  const rvid = assertGuid(ctx.routeVersionId, 'phiên bản tuyến');
  const res = await writeJson<SegmentSetDetailView>(
    `${routeBase(ctx)}/segment-sets`,
    'POST',
    JSON.stringify(input),
    assertNonEmpty(idempotencyKey, 'Idempotency-Key'),
  );
  return validateSegmentSetResponse(res, rvid);
}

export async function updateSegmentSet(
  ctx: PmRouteContext,
  setId: string,
  version: string,
  input: SegmentDefinitionInput,
  idempotencyKey: string,
): Promise<SegmentSetDetailView> {
  const rvid = assertGuid(ctx.routeVersionId, 'phiên bản tuyến');
  const sid = assertGuid(setId, 'bộ đoạn');
  const res = await writeJson<SegmentSetDetailView>(
    `${routeBase(ctx)}/segment-sets/${sid}`,
    'PUT',
    JSON.stringify(input),
    assertNonEmpty(idempotencyKey, 'Idempotency-Key'),
    assertNonEmpty(version, 'phiên bản bộ đoạn'),
  );
  return validateSegmentSetResponse(res, rvid, sid);
}

export async function publishSegmentSet(
  ctx: PmRouteContext,
  setId: string,
  version: string,
  input: SegmentPublishInput,
  idempotencyKey: string,
): Promise<SegmentSetDetailView> {
  const rvid = assertGuid(ctx.routeVersionId, 'phiên bản tuyến');
  const sid = assertGuid(setId, 'bộ đoạn');
  const res = await writeJson<SegmentSetDetailView>(
    `${routeBase(ctx)}/segment-sets/${sid}/publish`,
    'POST',
    JSON.stringify(input),
    assertNonEmpty(idempotencyKey, 'Idempotency-Key'),
    assertNonEmpty(version, 'phiên bản bộ đoạn'),
  );
  return validateSegmentSetResponse(res, rvid, sid);
}
