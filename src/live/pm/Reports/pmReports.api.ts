import {request} from '../../core/http';
import {defectName, formatBytes, reasonLabel} from '../../core/labels';
import type {Resource} from '../../core/resource';
import {
  downloadExport,
  emptyPeriod,
  exportPending,
  exportStatus,
  getExport,
  getManifest,
  guid,
  number,
  reportPeriod,
  reportReason,
  type Availability,
  type ExportJob,
  type ExportManifest,
  type ExportRow,
  type Page,
  type Period,
  type ReportEvent,
  type ReportItem,
  type ReportMetric,
  type ReportSummary,
  type SourceRef,
} from '../../Operations/reporting.api';
import {loadPmProjects, loadPmWorkPackage} from '../pmProjects.api';
import type {PmWorkPackage} from '../pmProjects.types';

export {
  downloadExport,
  emptyPeriod,
  exportPending,
  exportStatus,
  guid,
  loadPmProjects,
  loadPmWorkPackage,
  number,
  reportPeriod,
  type Availability,
  type ExportJob,
  type ExportManifest,
  type ExportRow,
  type Page,
  type Period,
  type ReportEvent,
  type ReportItem,
  type ReportMetric,
  type ReportSummary,
  type SourceRef,
};

export type PmReportTab = 'summary' | 'comparison' | 'exports';
export type PmReportsGateState = 'checking' | 'allowed' | 'forbidden' | 'error';

export type PmReportsQuery = {
  tab: PmReportTab;
  metric: string;
  from: string;
  to: string;
};

export type PmReportItemsResponse = Page<ReportItem> & {
  metric: string;
  availability: Availability;
};

export type PmReportTimelineResponse = Page<ReportEvent> & {
  availability: Availability;
};

export type PmMetricBreakdownRow = {
  label: string;
  value: string;
  unavailable: boolean;
  availability: string;
  reasonCodes: string[];
};

export type PmMetricGroupSummary = {
  headline: string;
  unavailable: boolean;
  isPartial: boolean;
  availability: string;
  reasonCodes: string[];
  breakdown: PmMetricBreakdownRow[];
};

export const PM_REPORT_PRIMARY_CODES = [
  'repairItemsByStatus',
  'defectsByStatus',
  'reportsReceived',
  'surveyTasksByStatus',
] as const;

export const PM_REPORT_KNOWN_METRICS = [
  'repairAcceptanceRate',
  'surveyTasksByStatus',
  'legacyUnclassified',
  'baselineCoverageByBand',
  'verifiedSourceBytes',
  'validationMetrics',
  'reportsReceived',
  'casesByStatus',
  'projectDistinctDefects',
  'matchedDistinctDefects',
  'explicitSharedParts',
  'segmentRelatedDefects',
  'sourcedAllocatedQuantity',
  'sourcedUnallocatedQuantity',
  'defectsByStatus',
  'repairItemsByStatus',
] as const;

export type PmReportKnownMetric = (typeof PM_REPORT_KNOWN_METRICS)[number];

const KNOWN_METRIC_SET: ReadonlySet<string> = new Set(PM_REPORT_KNOWN_METRICS);

export function isKnownPmReportMetric(code: string): code is PmReportKnownMetric {
  return KNOWN_METRIC_SET.has(code);
}

export function normalizePmReportMetric(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim();
  return isKnownPmReportMetric(trimmed) ? trimmed : 'timeline';
}

const VALID_TABS: readonly PmReportTab[] = ['summary', 'comparison', 'exports'];
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const RAW_CODE_PATTERN =
  /^[A-Z0-9_]+$|^[a-z\d]+(?:[_-][a-z\d]+)+$|^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+$/i;
const FALLBACK_REASON_TEXT = 'Một phần dữ liệu chưa sẵn sàng hoặc cần bổ sung căn cứ xác minh.';
const POSITION_LABELS: Record<string, string> = {
  FULL: 'Toàn mặt đường',
  TOTAL: 'Toàn tuyến',
  EDGE: 'Lề đường',
  CARRIAGEWAY: 'Mặt đường',
};
const METRIC_UNITS: Record<string, string> = {
  m: 'm',
  m2: 'm²',
  m3: 'm³',
  'm²': 'm²',
  'm³': 'm³',
  mm: 'mm',
  kg: 'kg',
  cm: 'cm',
};

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function validatePmReportPeriod(period: Period): {valid: boolean; error: string} {
  const from = period.from.trim();
  const to = period.to.trim();
  if (!from && !to) return {valid: true, error: ''};
  if (!from || !to) {
    return {valid: false, error: 'Vui lòng chọn đầy đủ cả ngày bắt đầu và ngày kết thúc.'};
  }
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) {
    return {valid: false, error: 'Ngày chọn không hợp lệ. Vui lòng kiểm tra lại.'};
  }
  if (from > to) {
    return {valid: false, error: 'Ngày bắt đầu không được sau ngày kết thúc.'};
  }
  return {valid: true, error: ''};
}

export function buildPmReportPeriodParams(period: Period): URLSearchParams {
  const validation = validatePmReportPeriod(period);
  if (!validation.valid) return new URLSearchParams();
  return reportPeriod({from: period.from.trim(), to: period.to.trim()});
}

export function parsePmReportsQuery(queryString: string): PmReportsQuery {
  const params = new URLSearchParams(queryString);
  const rawTab = params.get('tab');
  const tab: PmReportTab = rawTab && VALID_TABS.includes(rawTab as PmReportTab)
    ? (rawTab as PmReportTab)
    : 'summary';
  const metric = normalizePmReportMetric(params.get('metric'));
  const rawFrom = (params.get('from') ?? '').trim();
  const rawTo = (params.get('to') ?? '').trim();
  const validPeriod = validatePmReportPeriod({from: rawFrom, to: rawTo}).valid;
  return {
    tab,
    metric,
    from: validPeriod ? rawFrom : '',
    to: validPeriod ? rawTo : '',
  };
}

export function serializePmReportsQuery(next: PmReportsQuery): string {
  const params = new URLSearchParams();
  if (next.tab !== 'summary') params.set('tab', next.tab);
  const metric = normalizePmReportMetric(next.metric);
  if (metric !== 'timeline') params.set('metric', metric);
  const from = next.from.trim();
  const to = next.to.trim();
  if (from && to && validatePmReportPeriod({from, to}).valid) {
    params.set('from', from);
    params.set('to', to);
  }
  return params.toString();
}

export function safePmReportReason(code: string): string {
  const trimmed = code.trim();
  if (!trimmed) return FALLBACK_REASON_TEXT;
  const mapped = reportReason(trimmed).trim();
  if (mapped && !RAW_CODE_PATTERN.test(mapped) && !guid.test(mapped)) {
    return mapped;
  }
  const fallback = reasonLabel(trimmed).trim();
  if (fallback && !RAW_CODE_PATTERN.test(fallback) && !guid.test(fallback)) {
    return fallback;
  }
  return FALLBACK_REASON_TEXT;
}

export function sanitizePmReportReasons(codes?: readonly string[] | null): string[] {
  if (!codes?.length) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of codes) {
    const label = safePmReportReason(raw);
    if (!seen.has(label)) {
      seen.add(label);
      out.push(label);
    }
  }
  return out;
}

export function resolvePmReportsGate(
  projectId: string,
  workPackageState: Pick<Resource<PmWorkPackage>, 'data' | 'error' | 'statusCode'>,
): PmReportsGateState {
  if (!guid.test(projectId)) return 'error';
  if (workPackageState.error) {
    return workPackageState.statusCode === 403 ? 'forbidden' : 'error';
  }
  const wp = workPackageState.data;
  if (!wp) return 'checking';
  // Fail closed when work-package is missing a valid projectId identity
  if (typeof wp.projectId !== 'string' || !guid.test(wp.projectId)) return 'error';
  // Keep 'checking' while a previously selected project's work-package is still in memory
  if (wp.projectId !== projectId) return 'checking';
  return 'allowed';
}

export function formatPmMetricValue(item: ReportMetric): string {
  if (item.value == null) return '—';
  if (item.unit === 'percent') return number.format(item.value) + '%';
  if (item.unit === 'bytes') return formatBytes(item.value);
  const unitSuffix = METRIC_UNITS[item.unit];
  return number.format(item.value) + (unitSuffix ? ' ' + unitSuffix : '');
}

export function formatPmMetricDimension(item: ReportMetric, statusFormatter: (code: string) => string): string {
  const {status, band} = item.dimensions ?? {};
  if (status && !guid.test(status)) return statusFormatter(status);
  if (band) return POSITION_LABELS[band.toUpperCase()] ?? defectName(band);
  return '';
}

export function summarizePmMetricRows(
  rows: readonly ReportMetric[] | undefined,
  statusFormatter: (code: string) => string,
): PmMetricGroupSummary {
  if (!rows?.length) {
    return {
      headline: '—',
      unavailable: true,
      isPartial: false,
      availability: 'UNAVAILABLE',
      reasonCodes: [],
      breakdown: [],
    };
  }

  const allReasons = sanitizePmReportReasons(rows.flatMap(r => r.reasonCodes ?? []));
  const availabilities = rows.map(r => (r.availability || 'UNKNOWN').toUpperCase());
  const valid = rows.filter(r => r.value != null);

  if (!valid.length) {
    const primaryAvail = availabilities.find(a => a !== 'AVAILABLE') ?? 'UNAVAILABLE';
    return {
      headline: '—',
      unavailable: true,
      isPartial: false,
      availability: primaryAvail,
      reasonCodes: allReasons,
      breakdown: [],
    };
  }

  const isPartial = availabilities.some(a => a !== 'AVAILABLE') || valid.length < rows.length;
  const groupAvailability = isPartial
    ? (availabilities.find(a => a === 'PARTIAL') ?? availabilities.find(a => a !== 'AVAILABLE') ?? 'PARTIAL')
    : 'AVAILABLE';

  const toBreakdown = (list: readonly ReportMetric[]): PmMetricBreakdownRow[] =>
    list.map(r => ({
      label: formatPmMetricDimension(r, statusFormatter) || 'Tổng hợp',
      value: formatPmMetricValue(r),
      unavailable: r.value == null,
      availability: (r.availability || 'UNKNOWN').toUpperCase(),
      reasonCodes: sanitizePmReportReasons(r.reasonCodes),
    }));

  if (valid.every(r => r.unit === 'count')) {
    const total = valid.reduce((sum, r) => sum + (r.value ?? 0), 0);
    return {
      headline: number.format(total),
      unavailable: false,
      isPartial,
      availability: groupAvailability,
      reasonCodes: allReasons,
      breakdown: toBreakdown(rows),
    };
  }

  return {
    headline: formatPmMetricValue(valid[0]),
    unavailable: false,
    isPartial,
    availability: groupAvailability,
    reasonCodes: allReasons,
    breakdown: toBreakdown(rows.slice(1)),
  };
}

// Scoped resource key builders — return '' (idle) when gate !== 'allowed'
export function pmReportSummaryPath(projectId: string, period: Period): string {
  const query = buildPmReportPeriodParams(period);
  return `/projects/${encodeURIComponent(projectId)}/reports/summary${query.size ? '?' + query.toString() : ''}`;
}

export function pmReportSummaryKey(gate: PmReportsGateState, projectId: string, period: Period): string {
  return gate === 'allowed' ? pmReportSummaryPath(projectId, period) : '';
}

export function pmReportItemsPath(projectId: string, metric: string, period: Period, cursor?: string): string {
  const query = buildPmReportPeriodParams(period);
  query.set('pageSize', '25');
  query.set('metric', metric);
  if (cursor) query.set('cursor', cursor);
  return `/projects/${encodeURIComponent(projectId)}/reports/items?${query.toString()}`;
}

export function pmReportItemsKey(
  gate: PmReportsGateState,
  projectId: string,
  metric: string,
  period: Period,
  cursor?: string,
): string {
  const safeMetric = normalizePmReportMetric(metric);
  return gate === 'allowed' && safeMetric !== 'timeline'
    ? pmReportItemsPath(projectId, safeMetric, period, cursor)
    : '';
}

export function pmReportTimelinePath(projectId: string, period: Period, cursor?: string): string {
  const query = buildPmReportPeriodParams(period);
  query.set('pageSize', '25');
  query.set('aggregateType', 'Project');
  query.set('aggregateId', projectId);
  if (cursor) query.set('cursor', cursor);
  return `/projects/${encodeURIComponent(projectId)}/reports/timeline?${query.toString()}`;
}

export function pmReportTimelineKey(
  gate: PmReportsGateState,
  projectId: string,
  period: Period,
  cursor?: string,
): string {
  return gate === 'allowed' ? pmReportTimelinePath(projectId, period, cursor) : '';
}

// Plain GET P/exports verified 200 on Docker PM (pageSize=25 returns 400)
export function pmExportsPath(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}/exports`;
}

export function pmExportsKey(gate: PmReportsGateState, projectId: string): string {
  return gate === 'allowed' ? pmExportsPath(projectId) : '';
}

export async function loadPmReportSummary(
  projectId: string,
  period: Period,
  signal: AbortSignal,
): Promise<ReportSummary> {
  const path = pmReportSummaryPath(projectId, period);
  const summary = await request<ReportSummary>(path, {signal});
  if (summary.projectId !== projectId) {
    throw new Error('Báo cáo không khớp với dự án đang mở.');
  }
  return {
    ...summary,
    metrics: Array.isArray(summary.metrics) ? summary.metrics : [],
    warnings: Array.isArray(summary.warnings) ? summary.warnings : [],
  };
}

export async function loadPmReportItems(
  projectId: string,
  metric: string,
  period: Period,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<PmReportItemsResponse> {
  const path = pmReportItemsPath(projectId, metric, period, cursor);
  const result = await request<PmReportItemsResponse>(path, {signal});
  if (result.metric !== metric || result.items.some(row => row.metric !== metric)) {
    throw new Error('Hồ sơ nguồn không khớp với chỉ số đã chọn.');
  }
  return result;
}

export async function loadPmReportTimeline(
  projectId: string,
  period: Period,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<PmReportTimelineResponse> {
  const path = pmReportTimelinePath(projectId, period, cursor);
  return request<PmReportTimelineResponse>(path, {signal});
}

export async function loadPmExports(
  projectId: string,
  signal: AbortSignal,
): Promise<Page<ExportRow>> {
  const path = pmExportsPath(projectId);
  const result = await request<Page<ExportRow> | ExportRow[]>(path, {signal});
  const rawItems = Array.isArray(result) ? result : (Array.isArray(result?.items) ? result.items : []);
  const nextCursor = Array.isArray(result) ? null : (result?.nextCursor ?? null);
  return {
    items: rawItems.filter(row => row && row.projectId === projectId && guid.test(row.id)),
    nextCursor,
  };
}

export function loadPmExportDetail(
  projectId: string,
  exportId: string,
  signal?: AbortSignal,
): Promise<ExportJob> {
  return getExport(pmExportsPath(projectId), projectId, exportId, signal);
}

export function loadPmExportManifest(
  projectId: string,
  job: ExportJob,
  signal: AbortSignal,
): Promise<ExportManifest> {
  const path = `${pmExportsPath(projectId)}/${encodeURIComponent(job.id)}/manifest`;
  return getManifest(path, job, undefined, signal);
}

export function pmExportContentUrl(projectId: string, exportId: string): string {
  return `/api/v1${pmExportsPath(projectId)}/${encodeURIComponent(exportId)}/content`;
}
