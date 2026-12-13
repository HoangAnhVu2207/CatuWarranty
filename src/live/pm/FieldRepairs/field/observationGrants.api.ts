import {pages, request} from '../../../core/http';
import {fieldTasksRoot} from './field.api';
import type {FieldTaskDetail} from './field.types';

export type GrantScope = {
  physicalRoadId: string; routeVersionId: string; segmentSetId: string; layoutRevisionId: string | null;
  slabId: null; fromMeters: number; toMeters: number; offsetFromMeters: number; offsetToMeters: number;
};

export type ObservationGrant = {
  id: string; parentAssignmentId: string; crewId: string; policyRevisionId: string; defectTypeCode: string;
  segmentId: string; scope: GrantScope; repairPlan: string; startsAt: string; endsAt: string;
  revokedAt?: string | null; version: string;
};

type Assignee = {taskId: string; assignmentId: string; userId: string; displayName?: string; current: boolean; assignedAt: string};
type PolicyOption = {id: string; defectTypeCode: string; revision?: number; applicable: boolean};
type Segment = {id: string; sequence: number; fromOffsetMeters: number; toOffsetMeters: number};
type GeometryPackage = {
  projectId: string;
  route: {roadSectionId: string; routeVersionId: string; isCurrent: boolean};
  segmentSet: {id: string; routeVersionId: string; status: string; segments: Segment[]};
};

const eligibleStatuses = new Set(['NewAssigned', 'Accepted', 'InProgress', 'SupplementRequired']);
const supportedMeasurements = new Set(['DepressionDepth', 'SlabFaultingHeight', 'ShoulderErosionExtent', 'Area', 'DepressionLength', 'DepressionWidth']);



export const grantRoot = (project: string, task: string) => fieldTasksRoot(project) + '/' + encodeURIComponent(task) + '/observation-grants';

export function canPrepareGrant(task: FieldTaskDetail) {
  return eligibleStatuses.has(task.status) && Boolean(task.assignmentId && task.routeVersionId && task.segmentSetId
    && !task.slabId && task.dueAt && Date.parse(task.dueAt) > Date.now());
}

export async function readGrants(project: string, task: string, signal: AbortSignal) {
  const data = await request<ObservationGrant[]>(grantRoot(project, task), {signal});
  if (!Array.isArray(data) || data.some(row => !row?.id || !row.scope || !row.startsAt || !row.endsAt)) {
    throw new Error('Dữ liệu quyền xử lý nhanh chưa đầy đủ.');
  }
  return data;
}

export function readGrantAssignees(project: string, task: string, signal: AbortSignal) {
  return request<Assignee[]>(`/projects/${project}/task-assignees?` + new URLSearchParams({taskIds: task}), {signal});
}

export async function readGrantSegments(project: string, task: FieldTaskDetail, signal: AbortSignal): Promise<Segment[]> {
  if (!task.routeVersionId || !task.segmentSetId) return [];
  try {
    const query = new URLSearchParams({routeVersionId: task.routeVersionId, segmentSetId: task.segmentSetId});
    const geometry = await request<GeometryPackage>(`/projects/${project}/geometry-package?` + query, {signal});
    if (geometry.projectId !== project || geometry.route?.routeVersionId !== task.routeVersionId
      || geometry.segmentSet?.id !== task.segmentSetId) return [];
    return Array.isArray(geometry.segmentSet.segments) ? geometry.segmentSet.segments : [];
  } catch {
    return [];
  }
}

export async function readGrantOptions(project: string, task: FieldTaskDetail, signal: AbortSignal) {
  const packageQuery = new URLSearchParams({routeVersionId: task.routeVersionId ?? '', segmentSetId: task.segmentSetId ?? ''});
  const [assignees, geometry, availablePolicies] = await Promise.all([
    readGrantAssignees(project, task.id, signal),
    request<GeometryPackage>(`/projects/${project}/geometry-package?` + packageQuery, {signal}),
    pages<PolicyOption>(`/projects/${project}/repair-policies?kind=REVISION&applicableOnly=true`, signal),
  ]);
  if (geometry.projectId !== project || geometry.route?.routeVersionId !== task.routeVersionId
      || geometry.segmentSet?.id !== task.segmentSetId || geometry.segmentSet.routeVersionId !== task.routeVersionId) {
    throw new Error('Thông tin tuyến trả về không khớp nhiệm vụ.');
  }
  const crew = assignees.find(row => row.taskId === task.id && row.assignmentId === task.assignmentId && row.current
    && row.userId === task.assignedToUserId && Number.isFinite(Date.parse(row.assignedAt)));
  const segments = geometry.route.isCurrent && geometry.segmentSet.status === 'PUBLISHED'
    ? geometry.segmentSet.segments.filter(row => Number.isFinite(row.fromOffsetMeters) && row.toOffsetMeters > row.fromOffsetMeters)
    : [];
  // The policy index has applicability but no measurement rules. Read rules before allowing a policy selection.
  const policies: PolicyOption[] = [];
  const applicable = availablePolicies.filter(row => row.applicable);
  for (let i = 0; i < applicable.length; i += 6) {
    const batch = await Promise.all(applicable.slice(i, i + 6).map(async row => {
      const detail = await request<{id: string; projectId: string; measurements: {code: string}[]}>(
        `/projects/${project}/repair-policies/revisions/${encodeURIComponent(row.id)}`, {signal});
      return detail.id === row.id && detail.projectId === project
        && detail.measurements.some(rule => supportedMeasurements.has(rule.code)) ? row : null;
    }));
    policies.push(...batch.filter(row => row !== null));
  }
  return {crew, segments, policies, physicalRoadId: geometry.route.roadSectionId};
}
