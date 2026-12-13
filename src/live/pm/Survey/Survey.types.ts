/**
 * PM Survey read-only DTOs and contract types.
 * Aligned strictly with runtime evidence in:
 * - `test-results/codex-pm-survey-s1-runtime.json`
 * - `test-results/codex-pm-inventory/runtime.json`
 * - `src/live/core/schedule.ts`
 * - `src/live/Project/Project.api.ts`
 */

export type {WorkPackage, WorkPackageRoadSection} from '../../Project/Project.api';

export type SurveyType = 'BASELINE' | 'PERIODIC' | 'AD_HOC' | (string & {});

export type SurveyTaskStatus =
  | 'ASSIGNED'
  | 'ACCEPTED'
  | 'IN_PROGRESS'
  | 'SUBMITTED'
  | 'NEEDS_SUPPLEMENT'
  | 'SUPPLEMENT_REQUIRED'
  | 'PENDING_SUPPLEMENT'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED'
  | (string & {});

export type SurveyPlanStatus =
  | 'PLANNED'
  | 'ACTIVE'
  | 'POSTPONED'
  | 'COMPLETED'
  | 'CANCELLED'
  | (string & {});

/** BandScope DTO confirmed in GET /api/v1/survey-tasks/{taskId} */
export interface SurveyBandScope {
  routeVersionId: string;
  segmentSetId?: string | null;
  segmentIds?: string[] | null;
  targetBand?: string | null;
}

/** GeometryRef DTO confirmed in GET /api/v1/survey-tasks/{id}/work-package */
export interface SurveyGeometryRef {
  routeVersionId: string;
  segmentSetId?: string | null;
  segmentIds?: string[] | null;
}

/** Opaque object summary returned on project-list survey-tasks and survey-plans */
export type SurveyScopeSummary = Record<string, unknown>;

/** Item shape from GET /api/v1/projects/{projectId}/survey-tasks */
export interface SurveyTaskSummary {
  id: string;
  projectId: string;
  operatorId?: string | null;
  status: SurveyTaskStatus;
  version: string;
  supplementTaskId?: string | null;
  planId?: string | null;
  operatorDisplayName?: string | null;
  operatorNameSource?: string | null;
  dueAt?: string | null;
  datasetCount: number;
  scopeSummary?: SurveyScopeSummary | null;
  scopeAvailability?: string | null;
  surveyType?: SurveyType | null;
  parentTaskId?: string | null;
}

/** Response shape from GET /api/v1/survey-tasks/{taskId} */
export interface SurveyTaskDetail {
  id: string;
  projectId: string;
  scope: SurveyBandScope[];
  operatorId?: string | null;
  status: SurveyTaskStatus;
  version: string;
  supplementTaskId?: string | null;
  dueAt?: string | null;
  projectName?: string | null;
  parentTaskId?: string | null;
  surveyType?: SurveyType | null;
}

/** Response shape from GET /api/v1/survey-tasks/{id}/work-package */
export interface SurveyTaskWorkPackage {
  schemaVersion: string;
  task: SurveyTaskDetail;
  dueAt?: string | null;
  geometryRefs: SurveyGeometryRef[];
  scopeVersion: string;
}

/** Item shape from GET /api/v1/survey-tasks/{taskId}/datasets (per src/live/core/schedule.ts) */
export interface SurveyTaskDataset {
  id: string;
  versionNo: number;
  integrityStatus: string;
  submittedAt?: string | null;
  assessmentId?: string | null;
}

/** Occurrence item inside GET /api/v1/survey-plans/{planId} (per src/live/core/schedule.ts) */
export interface SurveyPlanOccurrence {
  id: string;
  plannedStartAt: string;
  plannedEndAt?: string | null;
  surveyPlanId?: string | null;
  status: SurveyPlanStatus;
  version?: string | null;
}

/** Item shape from GET /api/v1/projects/{projectId}/survey-plans */
export interface SurveyPlanSummary {
  id: string;
  projectId: string;
  plannedAt: string;
  plannedEndAt?: string | null;
  status: SurveyPlanStatus;
  surveyType?: SurveyType | null;
  scopeAvailability?: string | null;
  scopeSummary?: SurveyScopeSummary | null;
  version?: string | null;
}

/** Response shape from GET /api/v1/survey-plans/{planId} */
export interface SurveyPlanDetail extends SurveyPlanSummary {
  scope?: SurveyBandScope[] | null;
  occurrences?: SurveyPlanOccurrence[] | null;
  occurrenceCount?: number | null;
}

/** Review object inside GET /api/v1/projects/{projectId}/road-geometry-submission */
export interface RoadGeometryReview {
  number: number;
  contentVersion: string;
  outcome: string;
  submittedBy: string;
  submittedAt: string;
  decidedBy?: string | null;
  decidedAt?: string | null;
  rejectionReason?: string | null;
}

/** Response shape from GET /api/v1/projects/{projectId}/road-geometry-submission */
export interface RoadGeometrySubmission {
  projectId: string;
  draftId: string;
  roadSectionId?: string | null;
  status: string;
  version: string;
  submittedContentVersion?: string | null;
  submittedBy?: string | null;
  submittedAt?: string | null;
  confirmedRouteVersionId?: string | null;
  currentReview?: RoadGeometryReview | null;
  previousRejection?: RoadGeometryReview | null;
}

/** Item shape from GET /api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets */
export interface PublishedSegmentSetSummary {
  id: string;
  routeVersionId: string;
  status: string;
  version: string;
}

/** Item shape from GET /api/v1/projects/{projectId}/members */
export interface ProjectMember {
  membershipId: string;
  userId: string;
  displayName: string;
  role: string;
  isPrimary: boolean;
  status: string;
  validFrom: string;
  validTo?: string | null;
  membershipVersion: string;
}

/** Item shape from GET /api/v1/projects/{projectId}/members/eligible?role=OPERATOR */
export interface EligibleOperator {
  userId: string;
  displayName: string;
  role: string;
}

/** Standard cursor page envelope observed on list endpoints */
export interface CursorPage<T> {
  items: T[];
  nextCursor?: string | null;
  asOf?: string | null;
}
