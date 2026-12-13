import {request} from '../../core/http';
import {repairItems} from '../../Repairs/repairs.api';
import {
  pmProjectAlignmentHash,
  pmProjectCasesHash,
  pmProjectDetailHash,
  pmProjectFieldTaskHash,
  pmProjectObservationHash,
  pmProjectRepairItemHash,
  pmProjectRepairsHash,
  pmProjectSurveyPlanHash,
  pmProjectSurveyTaskHash,
} from '../pmNavigation';

type NotificationScope = {
  notificationId: string;
  projectId: string | null;
  sourceKind: string;
  sourceId: string;
  taskId?: string | null;
  taskProjectId?: string | null;
  datasetId?: string | null;
};

type Notice = {title?: string; message?: string; occurredAt?: string};
export type NotificationTarget = {href: string; label: string} | {notice: Notice};

const recordId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function validUuid(value?: string | null): value is string {
  return typeof value === 'string' && recordId.test(value);
}

export async function loadNotificationTarget(id: string, signal: AbortSignal): Promise<NotificationTarget> {
  const path = '/notifications/' + encodeURIComponent(id);
  const scope = await request<NotificationScope>(path + '/scope', {signal});
  if (scope.notificationId?.toLowerCase() !== id.toLowerCase()) {
    throw Error('Hồ sơ trả về không khớp thông báo đang mở.');
  }

  const projectId = validUuid(scope.projectId)
    ? scope.projectId
    : validUuid(scope.taskProjectId)
      ? scope.taskProjectId
      : null;

  if (scope.sourceKind === 'FieldObservation') {
    if (!projectId || !validUuid(scope.sourceId)) {
      throw Error('Chưa xác định được hồ sơ lỗi phát sinh của thông báo này.');
    }
    return {href: pmProjectObservationHash(projectId, scope.sourceId), label: 'Đang mở hồ sơ lỗi phát sinh…'};
  }

  if (scope.sourceKind === 'FieldTask' || scope.sourceKind === 'FieldInspectionTask') {
    const targetTask = validUuid(scope.taskId) ? scope.taskId : validUuid(scope.sourceId) ? scope.sourceId : null;
    if (projectId && targetTask) {
      return {href: pmProjectFieldTaskHash(projectId, targetTask), label: 'Đang mở nhiệm vụ hiện trường…'};
    }
  }

  if (scope.sourceKind === 'SurveyTask' || scope.sourceKind === 'SurveyRequest') {
    const targetTask = validUuid(scope.taskId) ? scope.taskId : validUuid(scope.sourceId) ? scope.sourceId : null;
    if (projectId && targetTask) {
      const dataset = validUuid(scope.datasetId) ? scope.datasetId : undefined;
      return {href: pmProjectSurveyTaskHash(projectId, targetTask, '', dataset), label: 'Đang mở nhiệm vụ khảo sát…'};
    }
  }

  if (scope.sourceKind === 'SurveyPlan' && projectId && validUuid(scope.sourceId)) {
    return {href: pmProjectSurveyPlanHash(projectId, scope.sourceId), label: 'Đang mở kế hoạch khảo sát…'};
  }

  if ((scope.sourceKind === 'RepairWork' || scope.sourceKind === 'RepairItem' || scope.sourceKind === 'RepairPackage') && projectId) {
    if (validUuid(scope.sourceId) && scope.sourceKind !== 'RepairPackage') {
      try {
        const rows = await repairItems(projectId, signal);
        const found = rows.find(row => row.item.id.toLowerCase() === scope.sourceId.toLowerCase());
        if (found) {
          return {href: pmProjectRepairItemHash(projectId, found.pack, found.item.id), label: 'Đang mở hồ sơ sửa chữa…'};
        }
      } catch {
        // Fall back to project repairs list when direct item resolution is unavailable.
      }
    }
    return {href: pmProjectRepairsHash(projectId), label: 'Đang mở danh sách sửa chữa…'};
  }

  if ((scope.sourceKind === 'RoadSectionVersion' || scope.sourceKind === 'RoadGeometryDraft') && projectId) {
    return {href: pmProjectAlignmentHash(projectId), label: 'Đang mở hồ sơ hình học tuyến…'};
  }

  if ((scope.sourceKind === 'Case' || scope.sourceKind === 'IncidentCase') && projectId) {
    const query = validUuid(scope.sourceId) ? `caseId=${encodeURIComponent(scope.sourceId)}` : '';
    return {href: pmProjectCasesHash(projectId, query), label: 'Đang mở hồ sơ phản ánh…'};
  }

  if (scope.sourceKind === 'Project' && projectId) {
    return {href: pmProjectDetailHash(projectId), label: 'Đang mở hồ sơ dự án…'};
  }

  return {notice: await request<Notice>(path, {signal})};
}
