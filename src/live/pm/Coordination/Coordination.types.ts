import type {CoverageRead} from '../../Coverage/coverage.api';
import type {Clock} from '../../Inbox/clock.api';
import type {Manager, WorkPackageRoadSection} from '../../Project/Project.api';

export type CoordinationTab = 'members' | 'coverage' | 'lifecycle' | 'receiving' | 'clocks';

export type CoordinationProps = {
  projectId: string;
  queryString: string;
  onQueryChange: (nextQueryString: string) => void;
};

export type EligibleMemberRole = 'OPERATOR' | 'CREW';

export type PmEligibleClockKind = 'CrewSupplement' | 'FinishedDataSync';

export const PM_ELIGIBLE_CLOCK_KINDS: readonly PmEligibleClockKind[] = [
  'CrewSupplement',
  'FinishedDataSync',
] as const;

export const isPmEligibleClockKind = (kind: string): kind is PmEligibleClockKind =>
  kind === 'CrewSupplement' || kind === 'FinishedDataSync';

/**
 * Routes explicitly excluded for PM Coordination based on verified runtime evidence
 * (403 access_forbidden or 405 method_not_allowed in test-results/codex-pm-inventory/runtime.json).
 */
export const PM_COORDINATION_FORBIDDEN_ROUTES = [
  'GET P/handover-documents',
  'GET P',
  'GET P/warranties',
  'GET P/road-sections',
  'GET /users',
] as const;

export type WorkPackageWarranty = {
  warrantyId: string;
  roadSectionId?: string | null;
  handoverDocumentId?: string | null;
  sourceDocumentId?: string | null;
  handoverDate?: string | null;
  warrantyStartDate?: string | null;
  warrantyEndDate?: string | null;
  scope?: string | null;
  terms?: string | null;
  retainedValue?: number | string | null;
  status: string;
};

export type PmWorkPackage = {
  projectId: string;
  projectCode: string;
  name: string;
  description?: string | null;
  status: string;
  accessRole: string;
  engineeringUtmSrid?: number | null;
  startDate?: string | null;
  endDate?: string | null;
  rowVersion: string;
  roadSections: WorkPackageRoadSection[];
  warranties: WorkPackageWarranty[];
};

export type PmProjectMember = {
  membershipId: string;
  userId: string;
  displayName: string;
  role: string;
  status: string;
  isPrimary: boolean;
  membershipVersion: string;
  validFrom?: string | null;
  validTo?: string | null;
};

export type PmMemberContact = {
  membershipId: string;
  userId: string;
  displayName: string;
  role: string;
  email?: string | null;
  phoneNumber?: string | null;
  phoneNumberConfirmed: boolean;
  organization?: string | null;
};

export type PmEligibleCandidate = {
  userId: string;
  displayName: string;
  role: string;
};

export type PmPrimaryManager = Manager;

export type PmRoadCoverage = CoverageRead;

export type LifecycleTransferableObligation = {
  id: string;
  defectId?: string | null;
  kind: string;
  mandatory?: boolean;
  scopeId?: string | null;
  scopeHash?: string | null;
  physicalRoadId?: string | null;
  routeLabel?: string | null;
  locationVersion?: string | null;
  from?: number | null;
  to?: number | null;
  offsetFrom?: number | null;
  offsetTo?: number | null;
  version?: string | null;
};

export type PmLifecycleRead = {
  projectId: string;
  version: string;
  acceptsNewReports?: boolean;
  warrantyRecorded?: boolean;
  constructionCompletion?: unknown;
  operationalClosure?: unknown;
  operationalClosureEligibility?: unknown;
  obligationInventory?: unknown;
  outstandingMandatoryObligationIds: string[];
  missingReasons: string[];
  history: Record<string, unknown>[];
  actions: Record<string, unknown>[];
  responsibilities: Record<string, unknown>[];
  transferableObligations: LifecycleTransferableObligation[];
};

export type PmReceivingRequest = {
  id: string;
  projectId: string;
  kind?: string;
  sourceKind?: string;
  status?: string;
  responsibleActorId?: string | null;
  responsibleRole?: string | null;
  acknowledgmentId?: string | null;
  acknowledgedAt?: string | null;
  acknowledgedAtUtc?: string | null;
  completedAt?: string | null;
  currentDueAt?: string | null;
  dueAtUtc?: string | null;
  version: string;
};

export type PmClock = Clock & {
  originAt?: string | null;
  originEventId?: string | null;
  breaches?: Record<string, unknown>[];
  pendingCapabilities?: string[];
};

export type PmClocksRead = {
  status: string;
  items: PmClock[];
};

/* ============================================================================
 * Documented Write DTO Contracts (C1 Evidence Only — No Writers Implemented)
 * ============================================================================ */

/**
 * C3 — `POST /api/v1/projects/{projectId}/members`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`
 * Source: test-results/codex-pm-inventory/reference-audit.md:30
 * Reload authority: `GET P/members`, `GET P/member-contacts`, `GET P/members/eligible?role=OPERATOR|CREW`
 */
export type AddProjectMemberDto = {
  userId: string;
};

/**
 * C5 — `POST /api/v1/projects/{projectId}/clocks/{clockId}/extensions`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`, `If-Match: "<item.version>"`
 * Eligible kinds for PM: `CrewSupplement`, `FinishedDataSync` only (`SupervisorInitialApproval` is read-only).
 * Validation: `newDueAt` must be strictly later than `item.currentDueAt` (server-authoritative); `reason` non-empty.
 * Source: src/live/Inbox/ClockActions.tsx:16,38-48 & test-results/codex-pm-inventory/reference-audit.md:28
 * Reload authority: `GET P/clocks`
 */
export type ClockExtensionDto = {
  newDueAt: string;
  reason: string;
};

export type ClockExtensionReceipt = {
  id: string;
  projectId: string;
  version: string;
};

/**
 * C4 — `POST /api/v1/projects/{projectId}/lifecycle/construction-declarations`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`, `If-Match: "<lifecycle.version>"`
 * Source: test-results/codex-pm-inventory/reference-audit.md:29 & docs/API-SUP.md:58
 *
 * GAP (Pending independent verification against pinned BE c7f5c721 / live Swagger before C4):
 * Exact JSON property names for evidence/source pins and completion date/reason fields
 * are not present in retained GET runtime.json or SUP frontend files.
 */
export type ConstructionDeclarationDtoPending = Record<string, unknown>;

/**
 * C4 — `POST /api/v1/projects/{projectId}/lifecycle/recurrences`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`, `If-Match: "<lifecycle.version>"`
 * Source: test-results/codex-pm-inventory/reference-audit.md:29 & docs/API-SUP.md:58
 *
 * GAP (Pending independent verification against pinned BE c7f5c721 / live Swagger before C4):
 * Exact JSON property names for recurrence pins (obligation/defect/location/evidence)
 * are not present in retained GET runtime.json or SUP frontend files.
 */
export type LifecycleRecurrenceDtoPending = Record<string, unknown>;
