export type PmCaseworkMode = 'cases' | 'candidates' | 'defects';

export type PmCaseworkNavigate = (to: string, replace?: boolean) => void;

export type PmCaseworkPageProps = {
  projectId: string;
  mode: PmCaseworkMode;
  queryString: string;
  navigate: PmCaseworkNavigate;
};

/**
 * Verified source kinds for PM Candidate reads/writes.
 * Note: BE currently returns `source_not_ready` for `FIELD_OBSERVATION` mutations.
 */
export type SourceKind = 'REPORT' | 'AI_DETECTION' | 'FIELD_OBSERVATION';

export type PmCaseworkQuery = {
  status?: string;
  pageSize?: number;
  cursor?: string;
  caseId?: string;
  defectId?: string;
  reportId?: string;
  evidenceId?: string;
  sourceKind?: SourceKind;
  sourceId?: string;
  decisionId?: string;
};

export type PmCaseworkQueryOptions = {
  /** Verified BE status allowlist; `status` is ignored unless present in this set. */
  allowedStatuses?: ReadonlySet<string>;
};

export type PmScopeGuardResult =
  | {ok: true; projectId: string}
  | {ok: false; reason: 'access_denied'; message: string};

export type PmCaseworkErrorKind =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'precondition_failed'
  | 'precondition_required'
  | 'validation'
  | 'source_not_ready'
  | 'rate_limited'
  | 'network'
  | 'unknown';

export type PmCaseworkErrorState = {
  kind: PmCaseworkErrorKind;
  message: string;
  status?: number;
  code?: string;
  correlationId?: string;
  requiresReload: boolean;
  requiresLogin: boolean;
};

/**
 * Paged response shape shared by PM Casework read endpoints.
 */
export type PmPagedResult<T> = {
  items: T[];
  nextCursor?: string | null;
};

/**
 * Query parameters for project-pinned `GET /api/v1/cases`.
 */
export type PmCaseListParams = {
  projectId: string;
  status?: string;
  pageSize?: number;
  cursor?: string;
};

/**
 * Query parameters for source-scoped `GET /api/v1/projects/{projectId}/candidates`
 * and `GET /api/v1/projects/{projectId}/candidate-decisions`.
 */
export type PmCandidateScopeParams = {
  projectId: string;
  sourceKind: SourceKind;
  sourceId: string;
};
