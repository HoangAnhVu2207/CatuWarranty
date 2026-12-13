import type {UserRole} from '../core/session';

export const PM_DASHBOARD_HASH = '#/pm/dashboard';
export const PM_PROJECTS_HASH = '#/pm/projects';
export const PM_ALIGNMENT_HASH = '#/pm/alignment';
export const PM_REPORTS_HASH = '#/pm/reports';
export const PM_SURVEYS_HASH = '#/pm/surveys';
export const PM_FIELD_HASH = '#/pm/field';
export const PM_CASES_HASH = '#/pm/cases';
export const PM_DEFECTS_HASH = '#/pm/defects';
export const PM_COORDINATION_HASH = '#/pm/coordination';
export const PM_RESEARCH_HASH = '#/pm/research';
export const PM_RETENTION_HASH = '#/pm/retention';
export const PM_OFFLINE_HASH = '#/pm/offline';
export const PM_NOTIFICATIONS_HASH = '#/pm/notifications';
export const PM_PROFILE_HASH = '#/pm/profile';
export const SUP_DASHBOARD_HASH = '#/dashboard';

export type PmAliasKind =
  | 'alignment'
  | 'reports'
  | 'surveys'
  | 'field'
  | 'cases'
  | 'defects'
  | 'coordination'
  | 'research'
  | 'retention'
  | 'offline';
export type PmQueryMode = 'push' | 'replace';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PmRoute =
  | {kind: 'dashboard'; query: string}
  | {kind: 'profile'; query: string}
  | {kind: 'notifications'; query: string}
  | {kind: 'notification'; id: string; query: string}
  | {kind: 'projects'; query: string}
  | {kind: 'alignment'; query: string}
  | {kind: 'reports'; query: string}
  | {kind: 'surveys'; query: string}
  | {kind: 'field'; query: string}
  | {kind: 'cases'; query: string}
  | {kind: 'defects'; query: string}
  | {kind: 'coordination'; query: string}
  | {kind: 'research'; query: string}
  | {kind: 'retention'; query: string}
  | {kind: 'offline'; query: string}
  | {kind: 'project-detail'; projectId: string; query: string}
  | {kind: 'project-alignment'; projectId: string; query: string}
  | {kind: 'project-reports'; projectId: string; query: string}
  | {kind: 'project-surveys'; projectId: string; query: string}
  | {kind: 'project-field'; projectId: string; query: string}
  | {kind: 'project-cases'; projectId: string; query: string}
  | {kind: 'project-defects'; projectId: string; query: string}
  | {kind: 'project-coordination'; projectId: string; query: string}
  | {kind: 'project-research'; projectId: string; query: string}
  | {kind: 'project-retention'; projectId: string; query: string}
  | {kind: 'project-offline'; projectId: string; query: string}
  | {kind: 'project-field-task'; projectId: string; taskId: string; query: string}
  | {kind: 'project-field-observation'; projectId: string; observationId: string; query: string}
  | {kind: 'project-repairs'; projectId: string; query: string}
  | {kind: 'project-repair-item'; projectId: string; packageId: string; itemId: string; query: string}
  | {kind: 'project-repair-task'; projectId: string; packageId: string; itemId: string; taskId: string; claimId?: string; query: string}
  | {kind: 'project-survey-task'; projectId: string; taskId: string; query: string}
  | {kind: 'project-survey-plan'; projectId: string; planId: string; occurrenceId?: string; query: string}
  | {kind: 'unknown'; rawPath: string; query: string};

function splitHash(hash: string): [string, string] {
  const withoutPrefix = hash.replace(/^#\/?/, '');
  const queryIndex = withoutPrefix.indexOf('?');
  if (queryIndex < 0) return [withoutPrefix.replace(/\/+$/, ''), ''];
  return [withoutPrefix.slice(0, queryIndex).replace(/\/+$/, ''), withoutPrefix.slice(queryIndex + 1)];
}

function safeDecodeSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function isPmHash(hash: string): boolean {
  const [rawPath] = splitHash(hash);
  const lower = rawPath.toLowerCase();
  return lower === 'pm' || lower.startsWith('pm/');
}

export function readPmRoute(hash: string): PmRoute {
  const [rawPath, query] = splitHash(hash);
  const segments = rawPath.split('/').filter(Boolean);
  if (segments.length === 0 || segments[0].toLowerCase() !== 'pm') {
    return {kind: 'unknown', rawPath, query};
  }
  if (segments.length === 1) {
    return {kind: 'dashboard', query};
  }
  const section = segments[1].toLowerCase();
  if (section === 'dashboard' && segments.length === 2) {
    return {kind: 'dashboard', query};
  }
  if (section === 'profile' && segments.length === 2) {
    return {kind: 'profile', query};
  }
  if (section === 'notifications' && segments.length === 2) {
    return {kind: 'notifications', query};
  }
  if (section === 'notifications' && segments.length === 3) {
    const id = safeDecodeSegment(segments[2])?.toLowerCase();
    if (id && UUID_PATTERN.test(id)) return {kind: 'notification', id, query};
  }
  if (section === 'alignment' && segments.length === 2) {
    return {kind: 'alignment', query};
  }
  if (section === 'reports' && segments.length === 2) {
    return {kind: 'reports', query};
  }
  if (section === 'surveys' && segments.length === 2) {
    return {kind: 'surveys', query};
  }
  if (section === 'field' && segments.length === 2) {
    return {kind: 'field', query};
  }
  if (section === 'cases' && segments.length === 2) {
    return {kind: 'cases', query};
  }
  if (section === 'defects' && segments.length === 2) {
    return {kind: 'defects', query};
  }
  if (section === 'coordination' && segments.length === 2) {
    return {kind: 'coordination', query};
  }
  if (section === 'research' && segments.length === 2) {
    return {kind: 'research', query};
  }
  if (section === 'retention' && segments.length === 2) {
    return {kind: 'retention', query};
  }
  if (section === 'offline' && segments.length === 2) {
    return {kind: 'offline', query};
  }
  if (section === 'projects') {
    if (segments.length === 2) {
      return {kind: 'projects', query};
    }
    const projectId = safeDecodeSegment(segments[2])?.toLowerCase();
    if (projectId && UUID_PATTERN.test(projectId)) {
      if (segments.length === 3) return {kind: 'project-detail', projectId, query};
      if (segments.length === 4 && segments[3].toLowerCase() === 'alignment') {
        return {kind: 'project-alignment', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'reports') {
        return {kind: 'project-reports', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'surveys') {
        return {kind: 'project-surveys', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'field') {
        return {kind: 'project-field', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'cases') {
        return {kind: 'project-cases', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'defects') {
        return {kind: 'project-defects', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'coordination') {
        return {kind: 'project-coordination', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'research') {
        return {kind: 'project-research', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'retention') {
        return {kind: 'project-retention', projectId, query};
      }
      if (segments.length === 4 && segments[3].toLowerCase() === 'offline') {
        return {kind: 'project-offline', projectId, query};
      }
      if (segments[3]?.toLowerCase() === 'field' && segments[4]?.toLowerCase() === 'tasks' && segments.length === 6) {
        const taskId = safeDecodeSegment(segments[5])?.toLowerCase();
        if (taskId && UUID_PATTERN.test(taskId)) {
          return {kind: 'project-field-task', projectId, taskId, query};
        }
      }
      if (segments[3]?.toLowerCase() === 'field' && segments[4]?.toLowerCase() === 'observations' && segments.length === 6) {
        const observationId = safeDecodeSegment(segments[5])?.toLowerCase();
        if (observationId && UUID_PATTERN.test(observationId)) {
          return {kind: 'project-field-observation', projectId, observationId, query};
        }
      }
      if (segments[3]?.toLowerCase() === 'repairs') {
        if (segments.length === 4) return {kind: 'project-repairs', projectId, query};
        const ids = segments.slice(4).map(value => safeDecodeSegment(value)?.toLowerCase());
        const [packageId, itemId, taskId, claimId] = ids;
        if (ids.length >= 2 && ids.length <= 4 && ids.every(id => id && UUID_PATTERN.test(id)) && packageId && itemId) {
          if (taskId) return {kind: 'project-repair-task', projectId, packageId, itemId, taskId, claimId, query};
          return {kind: 'project-repair-item', projectId, packageId, itemId, query};
        }
      }
      if (segments[3]?.toLowerCase() === 'surveys') {
        const sub = segments[4]?.toLowerCase();
        if (sub === 'tasks' && segments.length === 6) {
          const taskId = safeDecodeSegment(segments[5])?.toLowerCase();
          if (taskId && UUID_PATTERN.test(taskId)) {
            return {kind: 'project-survey-task', projectId, taskId, query};
          }
        }
        if (sub === 'plans' && (segments.length === 6 || segments.length === 8)) {
          const planId = safeDecodeSegment(segments[5])?.toLowerCase();
          if (planId && UUID_PATTERN.test(planId)) {
            if (segments.length === 6) {
              return {kind: 'project-survey-plan', projectId, planId, query};
            }
            if (segments[6]?.toLowerCase() === 'occurrences') {
              const occurrenceId = safeDecodeSegment(segments[7])?.toLowerCase();
              if (occurrenceId && UUID_PATTERN.test(occurrenceId)) {
                return {kind: 'project-survey-plan', projectId, planId, occurrenceId, query};
              }
            }
          }
        }
      }
    }
  }
  return {kind: 'unknown', rawPath, query};
}

export function pmNotificationHash(id: string): string {
  return '#/pm/notifications/' + encodeURIComponent(id);
}

export function pmProjectRepairsHash(projectId: string): string {
  return pmProjectDetailHash(projectId) + '/repairs';
}

export function pmProjectRepairItemHash(projectId: string, packageId: string, itemId: string): string {
  return pmProjectRepairsHash(projectId) + '/' + encodeURIComponent(packageId) + '/' + encodeURIComponent(itemId);
}

export function pmProjectRepairTaskHash(projectId: string, packageId: string, itemId: string, taskId: string, claimId?: string): string {
  const task = pmProjectRepairItemHash(projectId, packageId, itemId) + '/' + encodeURIComponent(taskId);
  return claimId ? task + '/' + encodeURIComponent(claimId) : task;
}

export function pmProjectDetailHash(projectId: string): string {
  return `#/pm/projects/${encodeURIComponent(projectId)}`;
}

export function pmProjectAlignmentHash(projectId: string): string {
  return `#/pm/projects/${encodeURIComponent(projectId)}/alignment`;
}

export function pmProjectReportsHash(projectId: string): string {
  return `#/pm/projects/${encodeURIComponent(projectId)}/reports`;
}

export function pmProjectSurveysHash(projectId: string, query = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/surveys`;
  const clean = query.replace(/^\?/, '');
  return clean ? `${base}?${clean}` : base;
}

export function pmProjectFieldHash(projectId: string, query = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/field`;
  const clean = query.replace(/^\?/, '');
  return clean ? `${base}?${clean}` : base;
}

export function pmProjectCasesHash(projectId: string, query = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/cases`;
  const clean = query.replace(/^\?/, '');
  return clean ? `${base}?${clean}` : base;
}

export function pmProjectDefectsHash(projectId: string, query = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/defects`;
  const clean = query.replace(/^\?/, '');
  return clean ? `${base}?${clean}` : base;
}

export function pmProjectCoordinationHash(projectId: string, query = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/coordination`;
  const clean = query.replace(/^\?/, '');
  return clean ? `${base}?${clean}` : base;
}

export function pmProjectResearchHash(projectId: string, query = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/research`;
  const clean = query.replace(/^\?/, '');
  return clean ? `${base}?${clean}` : base;
}

export function pmProjectRetentionHash(projectId: string, query = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/retention`;
  const clean = query.replace(/^\?/, '');
  return clean ? `${base}?${clean}` : base;
}

export function pmProjectOfflineHash(projectId: string, query = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/offline`;
  const clean = query.replace(/^\?/, '');
  return clean ? `${base}?${clean}` : base;
}

export function pmProjectObservationHash(projectId: string, observationId: string, returnQuery = ''): string {
  const base = pmProjectFieldHash(projectId) + '/observations/' + encodeURIComponent(observationId);
  return returnQuery ? base + '?from=' + encodeURIComponent(returnQuery) : base;
}

export function pmProjectFieldTaskHash(projectId: string, taskId: string, returnQuery = ''): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/field/tasks/${encodeURIComponent(taskId)}`;
  const clean = returnQuery.replace(/^\?/, '');
  return clean ? `${base}?from=${encodeURIComponent(clean)}` : base;
}

export function pmProjectSurveyTaskHash(projectId: string, taskId: string, returnQuery = '', datasetId?: string): string {
  const base = `#/pm/projects/${encodeURIComponent(projectId)}/surveys/tasks/${encodeURIComponent(taskId)}`;
  const params = new URLSearchParams();
  const clean = returnQuery.replace(/^\?/, '');
  if (clean) params.set('from', clean);
  if (datasetId) params.set('dataset', datasetId);
  return params.size ? `${base}?${params}` : base;
}

export function pmProjectSurveyPlanHash(
  projectId: string,
  planId: string,
  occurrenceId?: string,
  returnQuery = '',
): string {
  const base = occurrenceId
    ? `#/pm/projects/${encodeURIComponent(projectId)}/surveys/plans/${encodeURIComponent(planId)}/occurrences/${encodeURIComponent(occurrenceId)}`
    : `#/pm/projects/${encodeURIComponent(projectId)}/surveys/plans/${encodeURIComponent(planId)}`;
  const clean = returnQuery.replace(/^\?/, '');
  return clean ? `${base}?from=${encodeURIComponent(clean)}` : base;
}

export function readReturnQuery(query: string): string {
  const params = new URLSearchParams(query.replace(/^\?/, ''));
  return params.get('from') ?? '';
}

export function getPmRouteProjectId(route: PmRoute): string | null {
  return 'projectId' in route ? route.projectId : null;
}

export function isPmAliasRoute(route: PmRoute): route is Extract<PmRoute, {kind: PmAliasKind}> {
  return (
    route.kind === 'alignment'
    || route.kind === 'reports'
    || route.kind === 'surveys'
    || route.kind === 'field'
    || route.kind === 'cases'
    || route.kind === 'defects'
    || route.kind === 'coordination'
    || route.kind === 'research'
    || route.kind === 'retention'
    || route.kind === 'offline'
  );
}

export function pmProjectHashForAlias(projectId: string, alias: PmAliasKind, query = ''): string {
  const base = alias === 'alignment'
    ? pmProjectAlignmentHash(projectId)
    : alias === 'reports'
      ? pmProjectReportsHash(projectId)
      : alias === 'field'
        ? pmProjectFieldHash(projectId)
        : alias === 'cases'
          ? pmProjectCasesHash(projectId)
          : alias === 'defects'
            ? pmProjectDefectsHash(projectId)
            : alias === 'coordination'
              ? pmProjectCoordinationHash(projectId)
              : alias === 'research'
                ? pmProjectResearchHash(projectId)
                : alias === 'retention'
                  ? pmProjectRetentionHash(projectId)
                  : alias === 'offline'
                    ? pmProjectOfflineHash(projectId)
                    : pmProjectSurveysHash(projectId);
  return query ? `${base}?${query}` : base;
}

export function pmProjectSwitchHash(route: PmRoute, nextProjectId: string): string {
  if (route.kind === 'alignment') return pmProjectHashForAlias(nextProjectId, 'alignment', route.query);
  if (route.kind === 'surveys') return pmProjectHashForAlias(nextProjectId, 'surveys', route.query);
  if (route.kind === 'field') return pmProjectHashForAlias(nextProjectId, 'field', route.query);
  if (route.kind === 'cases') return pmProjectHashForAlias(nextProjectId, 'cases', route.query);
  if (route.kind === 'defects') return pmProjectHashForAlias(nextProjectId, 'defects', route.query);
  if (route.kind === 'coordination') return pmProjectHashForAlias(nextProjectId, 'coordination', route.query);
  if (route.kind === 'research') return pmProjectHashForAlias(nextProjectId, 'research', route.query);
  if (route.kind === 'retention') return pmProjectHashForAlias(nextProjectId, 'retention', route.query);
  if (route.kind === 'reports') return pmProjectHashForAlias(nextProjectId, 'reports', route.query);
  if (route.kind === 'offline') return pmProjectHashForAlias(nextProjectId, 'offline', route.query);
  if (route.kind === 'project-alignment') return pmProjectAlignmentHash(nextProjectId);
  if (route.kind === 'project-surveys' || route.kind === 'project-survey-task' || route.kind === 'project-survey-plan') {
    return pmProjectSurveysHash(nextProjectId);
  }
  if (route.kind === 'project-field-observation') return pmProjectFieldHash(nextProjectId, 'tab=observations');
  if (route.kind === 'project-field' || route.kind === 'project-field-task') return pmProjectFieldHash(nextProjectId);
  if (route.kind === 'project-cases') return pmProjectCasesHash(nextProjectId);
  if (route.kind === 'project-defects') return pmProjectDefectsHash(nextProjectId);
  if (route.kind === 'project-coordination') return pmProjectCoordinationHash(nextProjectId);
  if (route.kind === 'project-research') return pmProjectResearchHash(nextProjectId);
  if (route.kind === 'project-retention') return pmProjectRetentionHash(nextProjectId);
  if (route.kind === 'project-repairs' || route.kind === 'project-repair-item' || route.kind === 'project-repair-task') return pmProjectRepairsHash(nextProjectId);
  if (route.kind === 'project-reports') return pmProjectReportsHash(nextProjectId);
  if (route.kind === 'project-offline') return pmProjectOfflineHash(nextProjectId);
  return pmProjectDetailHash(nextProjectId);
}

export function normalizeHashForRole(role: UserRole, hash: string): string | null {
  const [rawPath, query] = splitHash(hash);
  if (role === 'PM') {
    if (!isPmHash(hash)) return PM_DASHBOARD_HASH;
    if (rawPath.toLowerCase() === 'pm') {
      return PM_DASHBOARD_HASH + (query ? '?' + query : '');
    }
    return null;
  }
  if (isPmHash(hash)) return SUP_DASHBOARD_HASH;
  return null;
}

export function replaceHashIfNeeded(role: UserRole): boolean {
  const target = normalizeHashForRole(role, location.hash);
  if (!target || location.hash === target) return false;
  history.replaceState(history.state, '', target);
  return true;
}
