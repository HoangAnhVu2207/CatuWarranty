import {request} from '../../../core/http';

export const observationStates = {
  PENDING_PM: 'Chờ PM xem xét',
  SUPPLEMENT_REQUIRED: 'Chờ bổ sung',
  FAST_TRACK_READY: 'Đủ điều kiện xử lý nhanh',
  KEEP_NEW: 'Đã ghi nhận lỗi mới',
  LINK_EXISTING: 'Đã liên kết lỗi',
  REJECT: 'Đã từ chối',
} as const;

export type ObservationRow = {id: string; parentTaskId: string; state: string; createdAt: string; version: string};
export type ObservationEntry = {
  id: string; kind: string; recordedAt: string;
  payload: {
    description?: string; severity?: number | string; defectTypeCode?: string; observedAt?: string;
    locationProof?: {observedChainageMeters?: number; longitude?: number; latitude?: number};
    evidence?: {fileId: string}[];
    reason?: string; decision?: string;
  };
};
export type ObservationDetail = ObservationRow & {
  projectId: string; defectId?: string; history: ObservationEntry[]; reasonCodes: string[];
  repair?: {packageId: string; itemId: string; taskId: string};
};
export type ObservationPage = {items: ObservationRow[]; nextAfterId?: string};
export type ExistingDefect = {id: string; defectTypeCode?: string; severity?: string; status: string};
type CursorPage<T> = {items: T[]; nextCursor?: string};
type DefectSource = {sourceId: string; sourceKind: string};

export const observationRoot = (project: string) => '/projects/' + encodeURIComponent(project) + '/field-observations';
const defectRoot = (project: string) => '/projects/' + encodeURIComponent(project) + '/defects';
export const observationPath = (project: string, id: string) => observationRoot(project) + '/' + encodeURIComponent(id);

export function readObservations(project: string, state: string, afterId: string, signal: AbortSignal) {
  const params = new URLSearchParams({limit: '50'});
  if (state) params.set('state', state);
  if (afterId) params.set('afterId', afterId);
  return request<ObservationPage>(observationRoot(project) + '?' + params, {signal});
}

export async function readObservation(project: string, id: string, signal: AbortSignal) {
  const data = await request<ObservationDetail>(observationPath(project, id), {signal});
  if (data.projectId !== project || data.id !== id) throw new Error('Hồ sơ trả về không khớp dự án.');
  return data;
}

export function readDefectsPage(project: string, cursor: string, signal: AbortSignal) {
  const params = new URLSearchParams({pageSize: '50'});
  if (cursor) params.set('cursor', cursor);
  return request<CursorPage<ExistingDefect>>(defectRoot(project) + '?' + params, {signal});
}

export async function verifyDefectSource(project: string, defectId: string, observationId: string, signal: AbortSignal) {
  const cursors = new Set<string>();
  let cursor = '';
  do {
    const params = new URLSearchParams({pageSize: '50'});
    if (cursor) params.set('cursor', cursor);
    const path = defectRoot(project) + '/' + encodeURIComponent(defectId) + '/sources';
    const page = await request<CursorPage<DefectSource>>(path + '?' + params, {signal});
    if (page.items.some(source => source.sourceKind === 'FIELD_OBSERVATION' && source.sourceId === observationId)) return true;
    cursors.add(cursor);
    cursor = page.nextCursor ?? '';
  } while (cursor && !cursors.has(cursor));
  return false;
}
