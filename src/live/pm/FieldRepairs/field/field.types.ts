export type ProjectWorkPackagePin = {
  projectId: string;
  name?: string;
  title?: string;
  code?: string | null;
  projectCode?: string | null;
  status?: string;
};

export const FIELD_TASK_STATUSES = [
  'NewAssigned',
  'Accepted',
  'Rejected',
  'InProgress',
  'SupplementRequired',
  'Submitted',
  'Completed',
  'Cancelled',
] as const;

export type FieldTaskStatus = (typeof FIELD_TASK_STATUSES)[number];

export type FieldTaskListQuery = {
  afterId?: string;
  limit?: number;
  status?: string;
  search?: string;
};

export type FieldRepairContextSummary = {
  packageId?: string;
  itemId?: string;
  bindingId?: string;
  mode?: 'NORMAL' | 'FAST_TRACK' | string;
  status?: string | null;
  repairPlan?: string | null;
};

/**
 * Matches FieldTaskViewFact from BE 15917215 / runtime Swagger.
 * Intentionally omits undocumented fields such as defectVersion.
 */
export type FieldTaskListItem = {
  id: string;
  projectId: string;
  defectId?: string | null;
  surveyId?: string | null;
  sourceKind?: string | null;
  routeVersionId?: string | null;
  segmentSetId?: string | null;
  layoutRevisionId?: string | null;
  slabId?: string | null;
  purpose?: string | null;
  mode?: string | null;
  status: string;
  assignmentId?: string | null;
  assignedToUserId?: string | null;
  version?: string | null;
  firstStartOriginId?: string | null;
  latestSubmissionId?: string | null;
  mapPublicationId?: string | null;
  crsProfileRevisionId?: string | null;
  requiredMeasurementType?: number | null;
  measurementScope?: string | null;
  instructions?: string | null;
  dueAt?: string | null;
  repairContext?: FieldRepairContextSummary | null;
  taskCode?: string | null;
};

export type FieldInspectionTaskPage = {
  items: FieldTaskListItem[];
  nextCursor: string | null;
};


/** Read-only task detail DTO (same shape as the list row, verified by the reference FieldTaskDetail). */
export type FieldTaskDetail = FieldTaskListItem;

/**
 * GET .../geometry. Only route.wgs84Geometry is consumed; the projected WKT is never treated as lon/lat.
 */
export type FieldTaskGeometry = {
  taskId: string;
  projectId: string;
  route?: {
    spatialSrid?: number | null;
    wkt?: string | null;
    wgs84Geometry?: unknown;
    profileStatus?: string | null;
  } | null;
  segments?: unknown[] | null;
  layout?: unknown;
};

/** GET .../start-origin. Four distinct time meanings; timeProvenance is a BE enum with no verified label set. */
export type FieldStartOrigin = {
  id?: string | null;
  claimedAt?: string | null;
  serverReceivedAt?: string | null;
  verifiedOriginalAt?: string | null;
  timeProvenance?: string | null;
};
