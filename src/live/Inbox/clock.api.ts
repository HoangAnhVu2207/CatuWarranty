import {request} from '../core/http';
import {projectRoot} from '../core/schedule';

export type Clock = {
  id:string; projectId:string; kind:string; targetId:string; version:string;
  currentDueAt:string; originalDueAt:string; completedAt?:string; acknowledgedAt?:string;
  overdue:boolean; appointedActorId?:string; appointedRole?:string;
  extensions:{id:string;at:string;newDueAt:string;reason:string}[];
  appointments?:{id:string;currentActorId:string;effectiveAt:string;reason:string}[];
};
type ClockPage = {status:string;items:Clock[];continuation?:object};
export const isOverdueClock = (clock: Clock) => !clock.completedAt && clock.overdue;

export const clockPath = (project:string) => projectRoot(project)+'/clocks';

export function clockPage(project:string,signal:AbortSignal,cursor?:object) {
  const query = new URLSearchParams({limit:'25'});
  if (cursor) query.set('cursor',JSON.stringify(cursor));
  return request<ClockPage>(clockPath(project)+'?'+query,{signal});
}

export async function overdueClocks(project: string, signal: AbortSignal): Promise<ClockPage> {
  const items = new Map<string, Clock>();
  const seen = new Set<string>();
  let cursor: object | undefined;
  let status: string;
  do {
    const page = await clockPage(project, signal, cursor);
    status = page.status;
    for (const clock of page.items) {
      if (isOverdueClock(clock)) items.set(clock.id, clock);
    }
    cursor = page.continuation;
    if (cursor) {
      const key = JSON.stringify(cursor);
      if (seen.has(key)) throw Error('Không thể tải đầy đủ danh sách nghĩa vụ.');
      seen.add(key);
    }
  } while (cursor);
  return {status, items: [...items.values()]};
}

export async function readClock(project:string,id:string) {
  const signal = AbortSignal.timeout(20_000);
  const seen = new Set<string>();
  let cursor:object|undefined;
  do {
    const {items,continuation} = await clockPage(project,signal,cursor);
    const row = items.find(item=>item.id===id && item.projectId===project);
    if (row) return row;
    cursor = continuation;
    if (cursor) {
      const key = JSON.stringify(cursor);
      if (seen.has(key)) break;
      seen.add(key);
    }
  } while (cursor);
  throw Error('Chưa tìm thấy thời hạn trong phạm vi của dự án.');
}
