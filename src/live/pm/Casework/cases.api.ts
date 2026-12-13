import {ApiError, request} from '../../core/http';
import type {PmCommand} from '../FieldRepairs/shared/usePmCommand';
import {assertProjectScope, assertSameProjectRecord, isUuid} from './casework.contract';
import type {PmCaseListParams, PmPagedResult} from './casework.types';

export type PmCaseConclusionOutcome = 'CONFIRMED' | 'NO_DEFECT' | 'NEEDS_EVIDENCE';

export type PmCaseRepairProgressStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'ACCEPTED';

export type PmCaseConclusion = {
  id: string;
  outcome: PmCaseConclusionOutcome | string;
  reason: string;
  concludedAt: string;
  defectIds: string[];
  evidenceIds: string[];
};

export type PmCaseRecord = {
  id: string;
  projectId: string | null;
  status: string;
  version: string;
  createdAt: string;
  reportIds: string[];
  defectIds: string[];
  verificationMethod?: string;
  warrantyRouting?: string;
  conclusion?: PmCaseConclusion | null;
};

export type PmCaseLinkInput = {
  reportIds: string[];
  sourceCaseVersions: Record<string, string>;
  reason: string;
};

export type PmCaseSplitInput = {
  reportIds: string[];
  reason: string;
};

export type PmCaseConclusionInput = {
  outcome: PmCaseConclusionOutcome;
  defectIds: string[];
  evidenceIds: string[];
  reason: string;
};

export type PmCasePublicationInput = {
  reportIds: string[];
  defectIds: string[];
  evidenceIds: string[];
  summary: string;
  repairProgressStatus?: PmCaseRepairProgressStatus | null;
};

export type PmCasePublicationResponse = {
  id: string;
  caseId: string;
  status: string;
  version: string;
};

export type PmReportMatchingEvidence = {
  evidenceId: string;
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  locationSource: string | null;
};

export type PmReportMatchingConfirmation = {
  id: string;
  sequence: number;
  actorId: string;
  confirmedAt: string;
  reason: string;
  evidenceId: string | null;
  segmentIds: string[];
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
};

export type PmReportMatchingLocation = {
  reportId: string;
  sourceVersion: string;
  geometryVersion: string;
  status: string;
  confirmation: PmReportMatchingConfirmation | null;
  evidence: PmReportMatchingEvidence[];
};

export type PmReportMatchingLocationInput = {
  sourceVersion: string;
  geometryVersion: string;
  evidenceId: string | null;
  segmentIds: string[];
  reason: string;
};

export type PmEvidencePhoto = {
  evidenceId: string;
  contentPath?: string;
  capturedAt?: string;
  locationSource?: string;
  location?: {
    latitude: number | null;
    longitude: number | null;
    accuracyMeters: number | null;
  };
};

export type PmReportSupplement = {
  id: string;
  description: string;
  receivedAt: string;
  evidence: PmEvidencePhoto[];
};

export type PmCaseReport = {
  caseId: string;
  reportId: string;
  description: string;
  receivedAt: string;
  reporterDisplayName: string;
  originalEvidence: PmEvidencePhoto[];
  supplements: PmReportSupplement[];
};

export type PmPossibleMatchItem = {
  segmentId?: string;
  segmentCode?: string;
  roadSectionId?: string;
  roadSectionName?: string;
  routeVersionId?: string;
  distanceMeters?: number | null;
  reason?: string;
};

export type PmPossibleMatchesResponse = {
  reportId?: string;
  evidenceId?: string | null;
  sourceVersion?: string;
  geometryVersion?: string;
  missingReasons?: string[];
  matches?: PmPossibleMatchItem[];
  candidates?: PmPossibleMatchItem[];
  items?: PmPossibleMatchItem[];
};

/**
 * Verified Case statuses known from existing Case API/UI contract (excluding UNASSIGNED for PM).
 */
export const VERIFIED_PM_CASE_STATUSES: ReadonlySet<string> = new Set([
  'OPEN',
  'ASSIGNED',
  'AWAITING_EVIDENCE',
  'LINKED',
  'CONCLUDED',
]);

function accessDeniedError(): ApiError {
  return new ApiError(403, 'access_forbidden');
}

export async function loadPmCases(
  params: PmCaseListParams,
  signal: AbortSignal,
): Promise<PmPagedResult<PmCaseRecord>> {
  const scope = assertProjectScope(params.projectId);
  if (!scope.ok) throw accessDeniedError();

  const query = new URLSearchParams();
  query.set('projectId', scope.projectId);
  if (params.status && VERIFIED_PM_CASE_STATUSES.has(params.status)) {
    query.set('status', params.status);
  }
  if (params.pageSize && Number.isSafeInteger(params.pageSize) && params.pageSize > 0) {
    query.set('pageSize', String(params.pageSize));
  }
  if (params.cursor) {
    query.set('cursor', params.cursor);
  }

  const raw = await request<PmPagedResult<PmCaseRecord> | PmCaseRecord[]>(
    `/cases?${query.toString()}`,
    {signal},
  );
  if (Array.isArray(raw)) {
    return {items: raw, nextCursor: null};
  }
  return {
    items: Array.isArray(raw?.items) ? raw.items : [],
    nextCursor: raw?.nextCursor ?? null,
  };
}

/**
 * Loads Case detail and verifies that the returned Case belongs to `projectId`
 * before returning it to the caller (prevents child reads on cross-project or unassigned cases).
 */
export async function loadPmCaseDetail(
  projectId: string,
  caseId: string,
  signal: AbortSignal,
): Promise<PmCaseRecord> {
  const scope = assertProjectScope(projectId);
  if (!scope.ok || !isUuid(caseId)) throw accessDeniedError();

  const record = await request<PmCaseRecord>(
    `/cases/${encodeURIComponent(caseId)}`,
    {signal},
  );
  const recordScope = assertSameProjectRecord(scope.projectId, record?.projectId);
  if (!recordScope.ok) throw accessDeniedError();
  return record;
}

/**
 * Loads reports for a Case already verified to belong to `projectId`.
 */
export async function loadPmCaseReports(
  projectId: string,
  caseId: string,
  signal: AbortSignal,
): Promise<PmCaseReport[]> {
  const scope = assertProjectScope(projectId);
  if (!scope.ok || !isUuid(caseId)) throw accessDeniedError();

  const raw = await request<PmCaseReport[] | {items?: PmCaseReport[]}>(
    `/cases/${encodeURIComponent(caseId)}/reports`,
    {signal},
  );
  if (Array.isArray(raw)) return raw;
  return Array.isArray(raw?.items) ? raw.items : [];
}

/**
 * Loads possible location matches for a report (and optional evidence) under `projectId`.
 */
export async function loadPmReportPossibleMatches(
  projectId: string,
  reportId: string,
  evidenceId: string | undefined,
  signal: AbortSignal,
): Promise<PmPossibleMatchesResponse> {
  const scope = assertProjectScope(projectId);
  if (!scope.ok || !isUuid(reportId)) throw accessDeniedError();

  const query = new URLSearchParams();
  if (evidenceId && isUuid(evidenceId)) {
    query.set('evidenceId', evidenceId);
  }
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return request<PmPossibleMatchesResponse>(
    `/projects/${encodeURIComponent(scope.projectId)}/reports/${encodeURIComponent(reportId)}/possible-matches${suffix}`,
    {signal},
  );
}

const SAFE_EVIDENCE_CONTENT_PATH_RE =
  /^\/api\/v1\/cases\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/reports\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/evidence\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/content$/i;

/**
 * Resolves a safe same-origin `/api/v1/cases/.../evidence/.../content` URL.
 * Rejects protocol-relative (`//`), scheme/external (`http:`, `javascript:`, `data:`),
 * traversal (`..`), or unexpected paths before binding to `src`/`href`.
 */
export function resolveEvidenceContentUrl(
  caseId: string,
  reportId: string,
  photo: PmEvidencePhoto,
): string | undefined {
  const candidate = photo.contentPath?.trim();
  if (
    candidate
    && !candidate.startsWith('//')
    && !candidate.includes(':')
    && !candidate.includes('\\')
    && !candidate.includes('..')
    && SAFE_EVIDENCE_CONTENT_PATH_RE.test(candidate)
  ) {
    return candidate;
  }
  if (!isUuid(caseId) || !isUuid(reportId) || !isUuid(photo.evidenceId)) {
    return undefined;
  }
  return `/api/v1/cases/${encodeURIComponent(caseId)}/reports/${encodeURIComponent(reportId)}/evidence/${encodeURIComponent(photo.evidenceId)}/content`;
}

export function extractPossibleMatchItems(data?: PmPossibleMatchesResponse): PmPossibleMatchItem[] {
  if (!data) return [];
  if (Array.isArray(data.matches)) return data.matches;
  if (Array.isArray(data.candidates)) return data.candidates;
  if (Array.isArray(data.items)) return data.items;
  return [];
}

/**
 * Loads current matching-location confirmation state and evidence GPS for a report on demand.
 */
export async function loadPmReportMatchingLocation(
  projectId: string,
  reportId: string,
  signal?: AbortSignal,
): Promise<PmReportMatchingLocation> {
  const scope = assertProjectScope(projectId);
  if (!scope.ok || !isUuid(reportId)) throw accessDeniedError();

  return request<PmReportMatchingLocation>(
    `/projects/${encodeURIComponent(scope.projectId)}/reports/${encodeURIComponent(reportId)}/matching-location`,
    signal ? {signal} : {},
  );
}

/**
 * Builds POST `/api/v1/cases/{caseId}/report-links` command (requires If-Match + Idempotency-Key + X-CSRF-TOKEN).
 */
export function buildCaseLinkCommand(
  caseId: string,
  caseVersion: string,
  input: PmCaseLinkInput,
): PmCommand {
  if (!isUuid(caseId)) throw accessDeniedError();
  return {
    path: `/cases/${encodeURIComponent(caseId)}/report-links`,
    version: caseVersion,
    body: JSON.stringify({
      reportIds: input.reportIds,
      sourceCaseVersions: input.sourceCaseVersions,
      reason: input.reason.trim(),
    }),
  };
}

/**
 * Builds POST `/api/v1/cases/{caseId}/report-splits` command (requires If-Match + Idempotency-Key + X-CSRF-TOKEN).
 */
export function buildCaseSplitCommand(
  caseId: string,
  caseVersion: string,
  input: PmCaseSplitInput,
): PmCommand {
  if (!isUuid(caseId)) throw accessDeniedError();
  return {
    path: `/cases/${encodeURIComponent(caseId)}/report-splits`,
    version: caseVersion,
    body: JSON.stringify({
      reportIds: input.reportIds,
      reason: input.reason.trim(),
    }),
  };
}

/**
 * Builds POST `/api/v1/cases/{caseId}/conclusions` command (requires If-Match + Idempotency-Key + X-CSRF-TOKEN).
 */
export function buildCaseConclusionCommand(
  caseId: string,
  caseVersion: string,
  input: PmCaseConclusionInput,
): PmCommand {
  if (!isUuid(caseId)) throw accessDeniedError();
  return {
    path: `/cases/${encodeURIComponent(caseId)}/conclusions`,
    version: caseVersion,
    body: JSON.stringify({
      outcome: input.outcome,
      defectIds: input.outcome === 'NO_DEFECT' ? [] : input.defectIds,
      evidenceIds: input.evidenceIds,
      reason: input.reason.trim(),
    }),
  };
}

/**
 * Builds POST `/api/v1/cases/{caseId}/publications` command (requires If-Match + Idempotency-Key + X-CSRF-TOKEN).
 */
export function buildCasePublicationCommand(
  caseId: string,
  caseVersion: string,
  input: PmCasePublicationInput,
): PmCommand {
  if (!isUuid(caseId)) throw accessDeniedError();
  const payload: Record<string, unknown> = {
    reportIds: input.reportIds,
    defectIds: input.defectIds,
    evidenceIds: input.evidenceIds,
    summary: input.summary.trim(),
  };
  if (input.repairProgressStatus && input.defectIds.length > 0) {
    payload.repairProgressStatus = input.repairProgressStatus;
  }
  return {
    path: `/cases/${encodeURIComponent(caseId)}/publications`,
    version: caseVersion,
    body: JSON.stringify(payload),
  };
}

/**
 * Builds POST `/api/v1/projects/{projectId}/reports/{reportId}/matching-location` command
 * (requires Idempotency-Key + X-CSRF-TOKEN; concurrency is guarded via sourceVersion + geometryVersion in body).
 */
export function buildReportMatchingLocationCommand(
  projectId: string,
  reportId: string,
  input: PmReportMatchingLocationInput,
): PmCommand {
  const scope = assertProjectScope(projectId);
  if (!scope.ok || !isUuid(reportId)) throw accessDeniedError();
  return {
    path: `/projects/${encodeURIComponent(scope.projectId)}/reports/${encodeURIComponent(reportId)}/matching-location`,
    body: JSON.stringify({
      sourceVersion: input.sourceVersion,
      geometryVersion: input.geometryVersion,
      evidenceId: input.evidenceId || null,
      segmentIds: input.segmentIds,
      reason: input.reason.trim(),
    }),
  };
}
