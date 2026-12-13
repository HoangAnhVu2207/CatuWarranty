import type { Page } from '../../Operations/reporting.api';

/**
 * Exact DTO contracts verified against:
 * - D:/Project BE/RoadGuardSystem/RoadGuardSystem.DTOs/Retention/RetentionDtos.cs
 * - D:/Project BE/RoadGuardSystem/RoadGuardSystem.API/Controllers/RetentionController.cs
 * - D:/WebHoangHai/src/live/Operations/ReportAncillary.tsx
 * - D:/WebHoangHai/test-results/codex-pm-inventory/runtime-handoff.md & runtime.json
 */

export type RetentionEvaluationStatus = 'QUEUED' | 'COMPLETE' | 'FAILED' | string;

export type RetentionEligibility =
  | 'BLOCKED_HOLD'
  | 'WAITING_RETENTION_BASIS'
  | 'RETAIN_UNTIL'
  | 'ELIGIBLE_FOR_REVIEW'
  | string;

export type RetentionReferenceView = {
  kind: string;
  id: string;
  projectId?: string | null;
  sourceVersion: string;
};

export type RetentionWarrantyView = {
  id: string;
  projectId: string;
  scope: string;
  warrantyEndDate: string;
  sourceVersion: string;
};

export type RetentionItemView = {
  fileId: string;
  eligibility: RetentionEligibility;
  reasonCodes: string[];
  eligibleAfter?: string | null;
  basisVersion?: string;
  inventoryVersion?: string;
  holdVersion?: string;
  isCurrent: boolean;
};

export type RetentionEvaluationRow = {
  id: string;
  projectId: string;
  status: RetentionEvaluationStatus;
  createdAt: string;
  evaluatedAt?: string | null;
  policyVersion?: string;
  version?: string;
};

export type RetentionEvaluationDetail = RetentionEvaluationRow & Page<RetentionItemView>;

export type RetentionFileView = {
  fileId: string;
  basisHeadId?: string | null;
  basisVersion: string;
  inventoryVersion: string;
  inventoryComplete: boolean;
  classification?: string;
  references?: RetentionReferenceView[];
  applicableObligations: RetentionWarrantyView[];
  inventoryReasonCodes: string[];
  activeHoldCount: number;
  evaluation: RetentionItemView;
};

export type RetentionHoldView = {
  id: string;
  scopeType: 'PROJECT' | 'FILE';
  scopeId: string;
  state: 'ACTIVE' | 'RELEASED';
  createdBy?: string;
  createdAt: string;
  reason: string;
  releasedBy?: string | null;
  releasedAt?: string | null;
  version: string;
};

/**
 * Native verified-file source option derived from PM-accessible project reads
 * (P/work-package warranty verified PDFs and P/exports ready output files).
 */
export type VerifiedFileSource = {
  fileId: string;
  label: string;
  sourceKind: 'WARRANTY_DOCUMENT' | 'EXPORT';
  subtitle?: string;
};

/**
 * Documented POST contract (execution function intentionally deferred to Task R3):
 *
 * Endpoint: POST /api/v1/projects/{projectId}/retention/evaluations
 * Headers:
 *   - Content-Type: application/json
 *   - X-CSRF-TOKEN: <requestToken from GET /api/v1/auth/web/csrf>
 *   - Idempotency-Key: <unique operation key; reused on unresolved replay>
 * Body (CreateRetentionEvaluationRequest, JsonUnmappedMemberHandling.Disallow):
 *   - Project-wide dry-run: {} (or { fileIds: null })
 *   - Scoped verified files: { fileIds: string[] }
 * Response:
 *   - Status: 202 Accepted
 *   - Header Location: /api/v1/projects/{projectId}/retention/evaluations/{id}
 *   - Header ETag: "<version>"
 *   - Body: RetentionEvaluationDetail (id, projectId, status, createdAt, evaluatedAt?, policyVersion, items, nextCursor, version)
 * Follow-up (R3):
 *   - Validate Location + id + projectId === projectId + exact status enum,
 *     then GET /api/v1/projects/{projectId}/retention/evaluations/{id} and reconcile async status.
 */
export type CreateRetentionEvaluationRequest = {
  fileIds?: string[] | null;
};

export type PmRetentionHostProps = {
  projectId: string;
  queryString?: string;
  onQueryChange?: (query: string) => void;
};
