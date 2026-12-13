import {pages, request} from '../../core/http';
import {workPackage as fetchProjectWorkPackage, type WorkPackage} from '../../Project/Project.api';
import type {
  CursorPage,
  EligibleOperator,
  ProjectMember,
  PublishedSegmentSetSummary,
  RoadGeometrySubmission,
  SurveyPlanDetail,
  SurveyPlanOccurrence,
  SurveyPlanSummary,
  SurveyTaskDataset,
  SurveyTaskDetail,
  SurveyTaskSummary,
  SurveyTaskWorkPackage,
} from './Survey.types';

/**
 * Read-only PM Survey API client.
 *
 * Contract guardrails:
 * - Uses shared `request` / `pages` from `src/live/core/http.ts` and `workPackage` from `src/live/Project/Project.api.ts`.
 * - Never calls predictable 401/403 PM routes (`/me/survey-tasks`, `/survey-tasks/{id}/eligible-drones`, `/drones`, `/users`).
 * - Fails closed when any returned record does not match the pinned `projectId`, `taskId`, `planId`, or `routeVersionId`.
 * - Validates parent task scope before loading globally-addressed child resources whose items omit scope (`datasets`).
 * - Uses explicit `pageSize` + `cursor` + `status` pagination for segment sets per Swagger/runtime evidence.
 */

function requireId(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`Thiếu ${label}.`);
  return trimmed;
}

function projectBase(projectId: string): string {
  return `/projects/${encodeURIComponent(requireId(projectId, 'mã dự án'))}`;
}

export function assertProjectScope(
  actualProjectId: string | null | undefined,
  expectedProjectId: string,
  resourceLabel: string,
): void {
  const expected = requireId(expectedProjectId, 'mã dự án');
  if (!actualProjectId || actualProjectId !== expected) {
    throw new Error(`${resourceLabel} không thuộc dự án đang chọn.`);
  }
}

export function assertTaskScope(
  actualTaskId: string | null | undefined,
  expectedTaskId: string,
  resourceLabel: string,
): void {
  const expected = requireId(expectedTaskId, 'mã nhiệm vụ');
  if (!actualTaskId || actualTaskId !== expected) {
    throw new Error(`${resourceLabel} không khớp với nhiệm vụ đang xem.`);
  }
}

function assertRowId(id: string | null | undefined, resourceLabel: string): void {
  if (!id || !id.trim()) {
    throw new Error(`Dữ liệu ${resourceLabel} không hợp lệ.`);
  }
}

/**
 * Cursor-paginated list: GET /api/v1/projects/{projectId}/survey-tasks?limit=100
 */
export async function listProjectSurveyTasks(
  projectId: string,
  signal: AbortSignal,
): Promise<SurveyTaskSummary[]> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const items = await pages<SurveyTaskSummary>(`${projectBase(expectedProjectId)}/survey-tasks`, signal);
  for (const item of items) {
    assertRowId(item.id, 'nhiệm vụ khảo sát');
    assertProjectScope(item.projectId, expectedProjectId, 'Nhiệm vụ khảo sát');
  }
  return items;
}

/**
 * Cursor-paginated list: GET /api/v1/projects/{projectId}/survey-plans?limit=100
 */
export async function listProjectSurveyPlans(
  projectId: string,
  signal: AbortSignal,
): Promise<SurveyPlanSummary[]> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const items = await pages<SurveyPlanSummary>(`${projectBase(expectedProjectId)}/survey-plans`, signal);
  for (const item of items) {
    assertRowId(item.id, 'kế hoạch khảo sát');
    assertProjectScope(item.projectId, expectedProjectId, 'Kế hoạch khảo sát');
  }
  return items;
}

/**
 * Single record (no cursor): GET /api/v1/survey-tasks/{taskId}
 * Fails closed if task.id !== taskId or task.projectId !== projectId.
 */
export async function readSurveyTask(
  projectId: string,
  taskId: string,
  signal?: AbortSignal,
): Promise<SurveyTaskDetail> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const expectedTaskId = requireId(taskId, 'mã nhiệm vụ');
  const detail = await request<SurveyTaskDetail>(
    `/survey-tasks/${encodeURIComponent(expectedTaskId)}`,
    {signal},
  );
  assertTaskScope(detail.id, expectedTaskId, 'Nhiệm vụ khảo sát');
  assertProjectScope(detail.projectId, expectedProjectId, 'Nhiệm vụ khảo sát');
  if (!Array.isArray(detail.scope)) {
    throw new Error('Phạm vi khảo sát của nhiệm vụ không hợp lệ.');
  }
  return detail;
}

/**
 * Single record (no cursor): GET /api/v1/survey-tasks/{id}/work-package
 * Fails closed if workPackage.task does not match both taskId and projectId.
 */
export async function readSurveyTaskWorkPackage(
  projectId: string,
  taskId: string,
  signal?: AbortSignal,
): Promise<SurveyTaskWorkPackage> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const expectedTaskId = requireId(taskId, 'mã nhiệm vụ');
  const wp = await request<SurveyTaskWorkPackage>(
    `/survey-tasks/${encodeURIComponent(expectedTaskId)}/work-package`,
    {signal},
  );
  assertTaskScope(wp.task?.id, expectedTaskId, 'Gói công việc nhiệm vụ');
  assertProjectScope(wp.task?.projectId, expectedProjectId, 'Gói công việc nhiệm vụ');
  if (!Array.isArray(wp.geometryRefs) || !Array.isArray(wp.task.scope)) {
    throw new Error('Dữ liệu gói công việc nhiệm vụ không hợp lệ.');
  }
  return wp;
}

/**
 * Cursor-paginated list: GET /api/v1/survey-tasks/{taskId}/datasets?limit=100
 * Globally-addressed child resource whose items omit project/task scope:
 * validates parent task scope first before loading datasets.
 */
export async function listSurveyTaskDatasets(
  projectId: string,
  taskId: string,
  signal: AbortSignal,
): Promise<SurveyTaskDataset[]> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const expectedTaskId = requireId(taskId, 'mã nhiệm vụ');
  await readSurveyTask(expectedProjectId, expectedTaskId, signal);
  const items = await pages<SurveyTaskDataset>(
    `/survey-tasks/${encodeURIComponent(expectedTaskId)}/datasets`,
    signal,
  );
  for (const dataset of items) {
    assertRowId(dataset.id, 'lượt nộp dữ liệu');
  }
  return items;
}

/**
 * Single record (no cursor): GET /api/v1/survey-plans/{planId}
 * Fails closed if plan.id !== planId or plan.projectId !== projectId.
 */
export async function readSurveyPlan(
  projectId: string,
  planId: string,
  signal?: AbortSignal,
): Promise<SurveyPlanDetail> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const expectedPlanId = requireId(planId, 'mã kế hoạch');
  const plan = await request<SurveyPlanDetail>(
    `/survey-plans/${encodeURIComponent(expectedPlanId)}`,
    {signal},
  );
  if (!plan.id || plan.id !== expectedPlanId) {
    throw new Error('Kế hoạch khảo sát không khớp với mã đang xem.');
  }
  assertProjectScope(plan.projectId, expectedProjectId, 'Kế hoạch khảo sát');
  return plan;
}

/**
 * Resolves a single occurrence inside a verified project plan; fails closed if absent.
 */
export function findPlanOccurrenceOrThrow(
  plan: SurveyPlanDetail,
  occurrenceId: string,
): SurveyPlanOccurrence {
  const expectedOccurrenceId = requireId(occurrenceId, 'mã lượt bay');
  const match = (plan.occurrences ?? []).find(row => row.id === expectedOccurrenceId);
  if (!match) {
    throw new Error('Lượt bay không tồn tại trong kế hoạch khảo sát này.');
  }
  return match;
}

/**
 * Single record (no cursor): GET /api/v1/projects/{projectId}/work-package
 * Reuses shared repo `workPackage` reader and fails closed on mismatched projectId.
 */
export async function readProjectWorkPackage(
  projectId: string,
  signal?: AbortSignal,
): Promise<WorkPackage> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const wp = await fetchProjectWorkPackage(expectedProjectId, signal);
  assertProjectScope(wp.projectId, expectedProjectId, 'Hồ sơ dự án');
  if (!Array.isArray(wp.roadSections)) {
    throw new Error('Danh sách đoạn tuyến của dự án không hợp lệ.');
  }
  return wp;
}

/**
 * Single record (no cursor): GET /api/v1/projects/{projectId}/road-geometry-submission
 * Fails closed if projectId mismatches.
 */
export async function readRoadGeometrySubmission(
  projectId: string,
  signal?: AbortSignal,
): Promise<RoadGeometrySubmission> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const submission = await request<RoadGeometrySubmission>(
    `${projectBase(expectedProjectId)}/road-geometry-submission`,
    {signal},
  );
  assertProjectScope(submission.projectId, expectedProjectId, 'Bản trình tim tuyến');
  return submission;
}

/**
 * Explicit Swagger-aligned paginator (`status`, `pageSize`, `cursor`):
 * GET /api/v1/projects/{projectId}/road-sections/{roadSectionId}/versions/{routeVersionId}/segment-sets
 * Fails closed if any returned segment set mismatches `routeVersionId` or is not `PUBLISHED`.
 */
export async function listPublishedSegmentSets(
  projectId: string,
  roadSectionId: string,
  routeVersionId: string,
  signal: AbortSignal,
): Promise<PublishedSegmentSetSummary[]> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const expectedRoadSectionId = requireId(roadSectionId, 'mã đoạn tuyến');
  const expectedRouteVersionId = requireId(routeVersionId, 'mã phiên bản tuyến');
  const basePath = `${projectBase(expectedProjectId)}/road-sections/${encodeURIComponent(expectedRoadSectionId)}/versions/${encodeURIComponent(expectedRouteVersionId)}/segment-sets`;

  const items: PublishedSegmentSetSummary[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;

  do {
    const query = new URLSearchParams({status: 'PUBLISHED', pageSize: '50'});
    if (cursor) query.set('cursor', cursor);
    const page = await request<CursorPage<PublishedSegmentSetSummary>>(`${basePath}?${query}`, {signal});
    if (!Array.isArray(page.items)) {
      throw new Error('Danh sách bộ đoạn không hợp lệ.');
    }
    for (const set of page.items) {
      assertRowId(set.id, 'bộ đoạn');
      if (!set.routeVersionId || set.routeVersionId !== expectedRouteVersionId) {
        throw new Error('Bộ đoạn không khớp với phiên bản tuyến đang chọn.');
      }
      if (set.status !== 'PUBLISHED') {
        throw new Error('Bộ đoạn chưa ở trạng thái công bố.');
      }
      items.push(set);
    }
    cursor = page.nextCursor || null;
    if (cursor && seen.has(cursor)) {
      throw new Error('Máy chủ trả lại cùng trang dữ liệu bộ đoạn.');
    }
    if (cursor) seen.add(cursor);
  } while (cursor);

  return items;
}

/**
 * Cursor-paginated list: GET /api/v1/projects/{projectId}/members?limit=100
 */
export async function listProjectMembers(
  projectId: string,
  signal: AbortSignal,
  role?: 'OPERATOR',
): Promise<ProjectMember[]> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const items = await pages<ProjectMember>(`${projectBase(expectedProjectId)}/members${role ? '?role=' + role : ''}`, signal);
  for (const member of items) {
    assertRowId(member.membershipId, 'thành viên dự án');
    assertRowId(member.userId, 'thành viên dự án');
  }
  return items;
}

/**
 * Cursor-paginated list: GET /api/v1/projects/{projectId}/members/eligible?role=OPERATOR&limit=100
 */
export async function listEligibleOperators(
  projectId: string,
  signal: AbortSignal,
): Promise<EligibleOperator[]> {
  const expectedProjectId = requireId(projectId, 'mã dự án');
  const items = await pages<EligibleOperator>(
    `${projectBase(expectedProjectId)}/members/eligible?role=OPERATOR`,
    signal,
  );
  for (const operator of items) {
    assertRowId(operator.userId, 'người điều khiển đủ điều kiện');
    if (operator.role !== 'OPERATOR') {
      throw new Error('Danh sách người điều khiển trả về vai trò không hợp lệ.');
    }
  }
  return items;
}
