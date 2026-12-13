import {pages, request} from '../core/http';
import {formatDate, statusLabel} from '../core/labels';
import type {
  PmPrimaryManager,
  PmProjectOverview,
  PmProjectSummary,
  PmWarrantySummary,
  PmWorkPackage,
  PmWorkPackageWarranty,
} from './pmProjects.types';

const OVERVIEW_BATCH_SIZE = 20;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function loadPmProjects(signal: AbortSignal): Promise<PmProjectSummary[]> {
  return pages<PmProjectSummary>('/projects?view=mine', signal);
}

export function loadPmWorkPackage(projectId: string, signal: AbortSignal): Promise<PmWorkPackage> {
  return request<PmWorkPackage>(`/projects/${encodeURIComponent(projectId)}/work-package`, {signal});
}

export async function loadPmSingleOverview(
  projectId: string,
  signal: AbortSignal,
): Promise<PmProjectOverview | null> {
  const params = new URLSearchParams({ids: projectId});
  const raw = await request<unknown>('/projects/overviews?' + params.toString(), {signal});
  const list = normalizeOverviewList(raw);
  return list.find(item => item?.projectId === projectId) ?? null;
}

export async function loadPmPrimaryManager(
  projectId: string,
  signal: AbortSignal,
): Promise<PmPrimaryManager | null> {
  const res = await request<{primaryProjectManager?: PmPrimaryManager | null}>(
    `/projects/${encodeURIComponent(projectId)}/primary-project-manager`,
    {signal},
  );
  return res?.primaryProjectManager ?? null;
}

export function getWarrantyDates(warranty: PmWorkPackageWarranty): {
  startDate: string | null;
  endDate: string | null;
} {
  const startDate = typeof warranty.warrantyStartDate === 'string' && warranty.warrantyStartDate.trim()
    ? warranty.warrantyStartDate.trim()
    : null;
  const endDate = typeof warranty.warrantyEndDate === 'string' && warranty.warrantyEndDate.trim()
    ? warranty.warrantyEndDate.trim()
    : null;
  return {startDate, endDate};
}

export function getWarrantySourceFileId(
  warranty: PmWorkPackageWarranty,
  projectId: string,
): string | null {
  const candidate = warranty.sourceDocumentId ?? null;
  if (!candidate || typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!UUID_PATTERN.test(trimmed) || trimmed.toLowerCase() === projectId.toLowerCase()) {
    return null;
  }
  return trimmed;
}

function normalizeOverviewList(raw: unknown): PmProjectOverview[] {
  if (Array.isArray(raw)) return raw as PmProjectOverview[];
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as PmProjectOverview[];
    if (Array.isArray(obj.overviews)) return obj.overviews as PmProjectOverview[];
    if (Array.isArray(obj.data)) return obj.data as PmProjectOverview[];
  }
  return [];
}

export async function loadPmProjectOverviews(
  projects: PmProjectSummary[],
  signal: AbortSignal,
): Promise<{overviews: Map<string, PmProjectOverview>; failed: boolean}> {
  const overviews = new Map<string, PmProjectOverview>();
  const ids = projects.map(p => p.projectId).filter(Boolean);
  let failed = false;

  for (let i = 0; i < ids.length && !signal.aborted; i += OVERVIEW_BATCH_SIZE) {
    const chunk = ids.slice(i, i + OVERVIEW_BATCH_SIZE);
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

export function getPmOverviewLength(ov?: PmProjectOverview): number | null {
  if (!ov) return null;
  if (ov.lengthAvailability && ov.lengthAvailability.toUpperCase() !== 'AVAILABLE') {
    return null;
  }
  const raw = ov.totalLengthMeters ?? ov.routeLengthMeters;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw;
  return null;
}

export function getPmOverviewOpenDefects(ov?: PmProjectOverview): number | null {
  if (!ov) return null;
  if (ov.openDefects?.availability && ov.openDefects.availability.toUpperCase() !== 'AVAILABLE') {
    return null;
  }
  const count = ov.openDefects?.value ?? ov.openDefectCount;
  if (typeof count === 'number' && Number.isFinite(count) && count >= 0) return count;
  return null;
}

export function getPmOverviewWarranty(ov?: PmProjectOverview): PmWarrantySummary | null {
  if (!ov) return null;
  const list = ov.warranties;
  if (Array.isArray(list) && list.length > 0) {
    const active = list.find(w => w.status?.toUpperCase() === 'ACTIVE') ?? list[0];
    const from = formatDate(active.startDate ?? undefined, '');
    const to = formatDate(active.endDate ?? undefined, '');
    const range = from && to ? `${from} – ${to}` : to ? `Đến ${to}` : from ? `Từ ${from}` : 'Đang bảo hành';
    const endMs = active.endDate ? Date.parse(active.endDate) : NaN;
    const now = Date.now();
    const isActive = active.status
      ? active.status.toUpperCase() === 'ACTIVE'
      : !Number.isFinite(endMs) || endMs >= now;
    const expiring = isActive && Number.isFinite(endMs) && endMs >= now && endMs - now <= 30 * 86_400_000;
    return {active: isActive, expiring, label: range};
  }
  if ((ov.activeWarrantyCount ?? 0) > 0 || ov.warrantyStatus?.toUpperCase() === 'ACTIVE') {
    return {active: true, expiring: false, label: 'Đang bảo hành'};
  }
  if (ov.warrantyStatus) {
    return {active: false, expiring: false, label: statusLabel(ov.warrantyStatus)};
  }
  if (Array.isArray(list) || ov.activeWarrantyCount === 0) {
    return {active: false, expiring: false, label: 'Chưa ghi bảo hành'};
  }
  return null;
}

export function normalizeVietnameseSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .trim();
}
