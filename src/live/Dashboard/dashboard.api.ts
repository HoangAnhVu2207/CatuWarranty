import {request} from '../core/http';
import {formatDate, statusLabel} from '../core/labels';
import {projectRoot, type Project} from '../core/schedule';
import {translateAction} from '../ActivityLog/activityLabels';
import {type Page, type ReportEvent} from '../Operations/reporting.api';

export type WarrantyOverview = {
  startDate?: string | null;
  endDate?: string | null;
  status?: string | null;
};

export type ProjectOverview = {
  projectId: string;
  status?: string | null;
  lifecycleState?: string | null;
  locality?: string | null;
  localityName?: string | null;
  routeLengthMeters?: number | null;
  totalLengthMeters?: number | null;
  warranties?: WarrantyOverview[] | null;
  warrantyStatus?: string | null;
  activeWarrantyCount?: number | null;
  openDefects?: {value?: number | null; availability?: string} | null;
  openDefectCount?: number | null;
  pendingApprovalCount?: number | null;
  primaryProjectManagerName?: string | null;
};

export type DashboardEvent = {
  id: string;
  projectId: string;
  projectName: string;
  title: string;
  occurredAt: string;
  eventType?: string;
};

export function getOverviewLength(ov?: ProjectOverview): number {
  const len = ov?.totalLengthMeters ?? ov?.routeLengthMeters ?? 0;
  return Number.isFinite(len) && len > 0 ? len : 0;
}

export function getOverviewOpenDefects(ov?: ProjectOverview): number | null {
  if (ov?.openDefects?.availability && ov.openDefects.availability !== 'AVAILABLE') return null;
  const count = ov?.openDefects?.value ?? ov?.openDefectCount;
  if (typeof count === 'number' && Number.isFinite(count) && count >= 0) return count;
  return null;
}

export function getOverviewWarranty(ov?: ProjectOverview): {
  active: boolean;
  expiring: boolean;
  label: string;
} | null {
  const list = ov?.warranties;
  if (list && list.length > 0) {
    const active = list.find(w => w.status?.toUpperCase() === 'ACTIVE') ?? list[0];
    const from = formatDate(active.startDate ?? undefined, '');
    const to = formatDate(active.endDate ?? undefined, '');
    const range = from && to ? `${from} – ${to}` : to ? `Đến ${to}` : from ? `Từ ${from}` : 'Đang bảo hành';
    const endMs = active.endDate ? Date.parse(active.endDate) : NaN;
    const now = Date.now();
    const isActive = active.status ? active.status.toUpperCase() === 'ACTIVE' : (!Number.isFinite(endMs) || endMs >= now);
    const expiring = isActive && Number.isFinite(endMs) && endMs >= now && endMs - now <= 30 * 86400_000;
    return {active: isActive, expiring, label: range};
  }
  if ((ov?.activeWarrantyCount ?? 0) > 0 || ov?.warrantyStatus === 'ACTIVE') {
    return {active: true, expiring: false, label: 'Đang bảo hành'};
  }
  if (ov?.warrantyStatus) {
    return {active: false, expiring: false, label: statusLabel(ov.warrantyStatus)};
  }
  if (Array.isArray(list) || ov?.activeWarrantyCount === 0) {
    return {active: false, expiring: false, label: 'Chưa ghi bảo hành'};
  }
  return null;
}

function normalizeOverviewList(raw: unknown): ProjectOverview[] {
  if (Array.isArray(raw)) return raw as ProjectOverview[];
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as ProjectOverview[];
    if (Array.isArray(obj.overviews)) return obj.overviews as ProjectOverview[];
    if (Array.isArray(obj.data)) return obj.data as ProjectOverview[];
  }
  return [];
}

const eventLabels: Record<string, string> = {
  PROJECT_CREATED: 'Khởi tạo dự án mới',
  ROAD_GEOMETRY_SUBMITTED: 'Trình duyệt hồ sơ tim tuyến',
  ROAD_GEOMETRY_CONFIRMED: 'Xác nhận hồ sơ tim tuyến',
  ROAD_GEOMETRY_REJECTED: 'Trả lại bản trình tim tuyến',
  REPAIR_APPROVED: 'Phê duyệt phương án sửa chữa',
  REPAIR_CONFIRMED: 'Nghiệm thu hoàn tất sửa chữa',
  SURVEY_SUBMITTED: 'Nộp dữ liệu khảo sát drone',
  WARRANTY_RECORDED: 'Ghi nhận thời hạn bảo hành',
  HANDOVER_DOCUMENT_ADDED: 'Bổ sung biên bản bàn giao',
};

function formatEventTitle(ev: {summary?: string; description?: string; title?: string; eventType?: string; kind?: string}): string {
  const direct = ev.summary || ev.title || ev.description;
  if (direct && !/^[A-Z0-9_]+$/.test(direct.trim())) return direct;
  const code = (ev.eventType || ev.kind || direct || '').toUpperCase();
  if (eventLabels[code]) return eventLabels[code];
  if (code) return statusLabel(code);
  return 'Cập nhật hồ sơ dự án';
}

export async function loadDashboardOverviews(projects: Project[], signal: AbortSignal) {
  const overviews = new Map<string, ProjectOverview>();
  const ids = projects.map(p => p.projectId).filter(Boolean);
  let failed = false;
  for (let i = 0; i < ids.length; i += 20) {
    const chunk = ids.slice(i, i + 20);
    try {
      const params = new URLSearchParams();
      for (const id of chunk) params.append('ids', id);
      const raw = await request<unknown>('/projects/overviews?' + params.toString(), {signal});
      for (const item of normalizeOverviewList(raw)) {
        if (item?.projectId) overviews.set(item.projectId, item);
      }
    } catch {
      if (signal.aborted) break;
      failed = true;
    }
  }
  return {overviews, failed};
}

export async function loadDashboardEvents(projects: Project[], signal: AbortSignal) {
  const recentLimit = 12;
  const end = Date.now();
  const from = new Date(end - 30 * 86400_000).toISOString();
  const to = new Date(end).toISOString();
  const events: DashboardEvent[] = [];
  let incomplete = false;
  for (let index = 0; index < projects.length && !signal.aborted; index += 6) {
    const batch = await Promise.allSettled(projects.slice(index, index + 6).map(async project => {
      const params = new URLSearchParams({aggregateType: 'Project', aggregateId: project.projectId, pageSize: '100', from, to});
      const seen = new Set<string>();
      let items: ReportEvent[] = [];
      let cursor: string | null | undefined;
      do {
        if (cursor) params.set('cursor', cursor);
        const page = await request<Page<ReportEvent>>(projectRoot(project.projectId) + '/reports/timeline?' + params, {signal});
        // The API returns events in ascending time order, including across pages.
        items = [...items, ...page.items].slice(-recentLimit);
        cursor = page.nextCursor;
        if (cursor) {
          if (seen.has(cursor)) throw Error('Không thể tải đầy đủ hoạt động gần đây.');
          seen.add(cursor);
        }
      } while (cursor);
      return items.map((item, idx) => ({
        id: `${project.projectId}-${item.eventId ?? idx}`,
        projectId: project.projectId,
        projectName: project.name,
        title: item.action ? translateAction(item.action, item.source?.type) : formatEventTitle(item),
        occurredAt: item.occurredAt,
      }));
    }));
    for (const result of batch) {
      if (result.status === 'fulfilled') events.push(...result.value);
      else incomplete = true;
    }
  }
  events.sort((a, b) => (Date.parse(b.occurredAt) || 0) - (Date.parse(a.occurredAt) || 0));
  return {events: events.slice(0, recentLimit), incomplete};
}
