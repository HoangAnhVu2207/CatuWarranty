import {request} from '../../../core/http';
import {repairRoot, type RepairItem} from '../../../Repairs/repairs.api';

export type RepairTaskScope = {projectId: string; packageId: string; itemId: string; taskId: string};
export type LateClaimRow = {id: string; taskId: string; state: string; revision: number; createdAt: string; version: string};
export type LateClaimEntry = {
  id: string; kind: string; reason: string; recordedAt: string; missingReasons: string[];
  source: {claimedStartAt: string; startReceivedAt: string; originalWindowStart: string; originalWindowEnd: string; claimedFinishAt?: string};
  evidence: {fileId: string; claimedCapturedAt: string}[];
};
export type LateClaim = Omit<LateClaimRow, 'createdAt'> & RepairTaskScope & {
  latestSubmissionId?: string;
  history: LateClaimEntry[];
};
type LateClaimPage = {items: LateClaimRow[]; nextAfterId?: string};

export const pmRepairItemPath = (project: string, pack: string, item: string) =>
  repairRoot(project) + '/' + encodeURIComponent(pack) + '/items/' + encodeURIComponent(item);

export async function readPmRepairItem(project: string, pack: string, item: string, signal: AbortSignal) {
  const row = await request<RepairItem>(pmRepairItemPath(project, pack, item), {signal});
  if (row.projectId !== project || row.id !== item) throw new Error('Thông tin hạng mục trả về không khớp dự án.');
  return row;
}

export const lateClaimRoot = ({projectId, packageId, itemId, taskId}: RepairTaskScope) =>
  pmRepairItemPath(projectId, packageId, itemId) + '/tasks/' + encodeURIComponent(taskId) + '/late-claims';

export function readLateClaims(scope: RepairTaskScope, afterId: string, signal: AbortSignal) {
  const params = new URLSearchParams({limit: '50'});
  if (afterId) params.set('afterId', afterId);
  return request<LateClaimPage>(lateClaimRoot(scope) + '?' + params, {signal});
}

export const lateClaimPath = (scope: RepairTaskScope, id: string) => lateClaimRoot(scope) + '/' + encodeURIComponent(id);

export async function readLateClaim(scope: RepairTaskScope, id: string, signal: AbortSignal) {
  const data = await request<LateClaim>(lateClaimPath(scope, id), {signal});
  if (data.id !== id || data.projectId !== scope.projectId || data.packageId !== scope.packageId ||
      data.itemId !== scope.itemId || data.taskId !== scope.taskId) {
    throw new Error('Hồ sơ trả về không khớp phạm vi nhiệm vụ.');
  }
  return data;
}
