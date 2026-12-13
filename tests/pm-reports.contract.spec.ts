import {expect, test} from '@playwright/test';
import {
  buildPmReportPeriodParams,
  isKnownPmReportMetric,
  isValidIsoDate,
  normalizePmReportMetric,
  parsePmReportsQuery,
  pmExportContentUrl,
  pmExportsKey,
  pmExportsPath,
  pmReportItemsKey,
  pmReportItemsPath,
  pmReportSummaryKey,
  pmReportSummaryPath,
  pmReportTimelineKey,
  pmReportTimelinePath,
  resolvePmReportsGate,
  safePmReportReason,
  sanitizePmReportReasons,
  serializePmReportsQuery,
  summarizePmMetricRows,
  validatePmReportPeriod,
  type ReportMetric,
} from '../src/live/pm/Reports/pmReports.api';

const PROJECT_A = '11111111-1111-4111-8111-111111111111';
const PROJECT_B = '22222222-2222-4222-8222-222222222222';
const EXPORT_ID = 'e08bd72d-6c77-4795-9481-b39997394821';

test.describe('PM Reports RPT1 contract', () => {
  test('query parse/serialize keeps tab/metric/from/to only and preserves Back/F5 round-trip', () => {
    const parsed = parsePmReportsQuery(
      `project=${PROJECT_A}&tab=comparison&metric=repairAcceptanceRate&from=2026-11-01&to=2026-12-07&unknown=1`,
    );
    expect(parsed).toEqual({
      tab: 'comparison',
      metric: 'repairAcceptanceRate',
      from: '2026-11-01',
      to: '2026-12-07',
    });

    const serialized = serializePmReportsQuery(parsed);
    expect(serialized).toBe('tab=comparison&metric=repairAcceptanceRate&from=2026-11-01&to=2026-12-07');
    expect(serialized).not.toContain('project=');
    expect(parsePmReportsQuery(serialized)).toEqual(parsed);

    // Defaults omit summary tab and timeline metric
    expect(serializePmReportsQuery({tab: 'summary', metric: 'timeline', from: '', to: ''})).toBe('');

    // Unsupported/arbitrary metric codes fall back to timeline in parse, serialize, and key builder
    expect(isKnownPmReportMetric('repairAcceptanceRate')).toBe(true);
    expect(isKnownPmReportMetric('arbitrary_injected_metric')).toBe(false);
    expect(normalizePmReportMetric('arbitrary_injected_metric')).toBe('timeline');
    expect(parsePmReportsQuery('tab=comparison&metric=arbitrary_injected_metric').metric).toBe('timeline');
    expect(serializePmReportsQuery({tab: 'comparison', metric: 'arbitrary_injected_metric', from: '', to: ''})).toBe(
      'tab=comparison',
    );
    expect(pmReportItemsKey('allowed', PROJECT_A, 'arbitrary_injected_metric', {from: '', to: ''})).toBe('');
  });

  test('date validation rejects partial, inverted, and non-existent calendar dates', () => {
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2026-02-30')).toBe(false);

    expect(validatePmReportPeriod({from: '', to: ''}).valid).toBe(true);
    expect(validatePmReportPeriod({from: '2026-12-01', to: ''}).valid).toBe(false);
    expect(validatePmReportPeriod({from: '', to: '2026-12-07'}).valid).toBe(false);
    expect(validatePmReportPeriod({from: '2026-12-08', to: '2026-12-07'}).valid).toBe(false);
    expect(validatePmReportPeriod({from: '2026-02-30', to: '2026-03-01'}).valid).toBe(false);

    // Default full period omits from/to (server-confirmed semantics)
    expect(buildPmReportPeriodParams({from: '', to: ''}).toString()).toBe('');

    // Valid range converts +07:00 day bounds to UTC ISO
    const params = buildPmReportPeriodParams({from: '2026-12-01', to: '2026-12-07'});
    expect(params.get('from')).toBe(new Date('2026-12-01T00:00:00+07:00').toISOString());
    expect(params.get('to')).toBe(new Date('2026-12-07T23:59:59.999+07:00').toISOString());

    // Invalid query period is dropped on parse
    const dropped = parsePmReportsQuery('from=2026-12-10&to=2026-12-01');
    expect(dropped.from).toBe('');
    expect(dropped.to).toBe('');
  });

  test('explicit per-project gate prevents stale access across project switches', () => {
    expect(resolvePmReportsGate(PROJECT_A, {data: undefined, error: undefined, statusCode: undefined})).toBe('checking');
    expect(resolvePmReportsGate(PROJECT_A, {data: undefined, error: 'Forbidden', statusCode: 403})).toBe('forbidden');
    expect(resolvePmReportsGate(PROJECT_A, {data: undefined, error: 'Server error', statusCode: 500})).toBe('error');

    // Allowed when work-package matches active projectId
    const wpA = {projectId: PROJECT_A} as Parameters<typeof resolvePmReportsGate>[1]['data'];
    expect(resolvePmReportsGate(PROJECT_A, {data: wpA, error: undefined, statusCode: undefined})).toBe('allowed');

    // Switching to PROJECT_B while wpA is still in memory must stay 'checking', never 'allowed'
    expect(resolvePmReportsGate(PROJECT_B, {data: wpA, error: undefined, statusCode: undefined})).toBe('checking');

    // Missing or invalid work-package projectId must fail closed as 'error', never 'allowed'
    const wpMissingId = {} as Parameters<typeof resolvePmReportsGate>[1]['data'];
    const wpInvalidId = {projectId: 'not-a-uuid'} as Parameters<typeof resolvePmReportsGate>[1]['data'];
    expect(resolvePmReportsGate(PROJECT_A, {data: wpMissingId, error: undefined, statusCode: undefined})).toBe('error');
    expect(resolvePmReportsGate(PROJECT_A, {data: wpInvalidId, error: undefined, statusCode: undefined})).toBe('error');
  });

  test('scoped resource keys stay idle until gate is allowed and exports uses plain GET P/exports', () => {
    const empty = {from: '', to: ''};
    expect(pmReportSummaryKey('checking', PROJECT_A, empty)).toBe('');
    expect(pmReportSummaryKey('forbidden', PROJECT_A, empty)).toBe('');
    expect(pmReportItemsKey('checking', PROJECT_A, 'repairAcceptanceRate', empty)).toBe('');
    expect(pmReportTimelineKey('forbidden', PROJECT_A, empty)).toBe('');
    expect(pmExportsKey('checking', PROJECT_A)).toBe('');

    expect(pmReportSummaryPath(PROJECT_A, empty)).toBe(`/projects/${PROJECT_A}/reports/summary`);
    expect(pmReportItemsPath(PROJECT_A, 'repairAcceptanceRate', empty)).toBe(
      `/projects/${PROJECT_A}/reports/items?pageSize=25&metric=repairAcceptanceRate`,
    );
    expect(pmReportTimelinePath(PROJECT_A, empty)).toBe(
      `/projects/${PROJECT_A}/reports/timeline?pageSize=25&aggregateType=Project&aggregateId=${PROJECT_A}`,
    );

    // Verified Docker PM wire: plain GET P/exports (no pageSize=25)
    expect(pmExportsPath(PROJECT_A)).toBe(`/projects/${PROJECT_A}/exports`);
    expect(pmExportsKey('allowed', PROJECT_A)).toBe(`/projects/${PROJECT_A}/exports`);
    expect(pmExportContentUrl(PROJECT_A, EXPORT_ID)).toBe(`/api/v1/projects/${PROJECT_A}/exports/${EXPORT_ID}/content`);
  });

  test('summarizePmMetricRows preserves null/unavailable without fabricating 0 and handles PARTIAL', () => {
    const unavailableRow: ReportMetric = {
      code: 'repairAcceptanceRate',
      dimensions: {},
      value: null,
      unit: 'percent',
      periodApplicable: true,
      availability: 'UNAVAILABLE',
      reasonCodes: ['EMPTY_DENOMINATOR'],
    };
    const unavailable = summarizePmMetricRows([unavailableRow], s => s);
    expect(unavailable.unavailable).toBe(true);
    expect(unavailable.headline).toBe('—');
    expect(unavailable.headline).not.toBe('0');
    expect(unavailable.reasonCodes).toEqual(['Chưa có đoạn để tính tỷ lệ']);

    const partialRows: ReportMetric[] = [
      {
        code: 'defectsByStatus',
        dimensions: {status: 'OPEN'},
        value: 3,
        unit: 'count',
        periodApplicable: true,
        availability: 'PARTIAL',
        reasonCodes: ['HUY02_REPAIR_FACTS_UNAVAILABLE'],
      },
      {
        code: 'defectsByStatus',
        dimensions: {status: 'CLOSED'},
        value: null,
        unit: 'count',
        periodApplicable: true,
        availability: 'UNAVAILABLE',
        reasonCodes: [],
      },
    ];
    const partial = summarizePmMetricRows(partialRows, s => s);
    expect(partial.unavailable).toBe(false);
    expect(partial.isPartial).toBe(true);
    expect(partial.availability).toBe('PARTIAL');
    expect(partial.headline).toBe('3');
    expect(partial.breakdown[1].value).toBe('—');
  });

  test('safePmReportReason never leaks raw reason codes or UUIDs', () => {
    expect(safePmReportReason('EMPTY_DENOMINATOR')).toBe('Chưa có đoạn để tính tỷ lệ');
    expect(safePmReportReason('export_expired')).toBe('Bản xuất đã hết hạn');

    const unknownUpper = safePmReportReason('SOME_FUTURE_UNKNOWN_REASON_CODE');
    expect(unknownUpper).not.toMatch(/^[A-Z0-9_]+$/);

    const unknownSnake = safePmReportReason('some_unknown_snake_error');
    expect(unknownSnake).not.toMatch(/^[a-z0-9]+(?:_[a-z0-9]+)+$/);

    const unknownKebab = safePmReportReason('unknown-kebab-code');
    expect(unknownKebab).not.toBe('unknown-kebab-code');

    const unknownPascal = safePmReportReason('UnknownBackendReasonCode');
    expect(unknownPascal).not.toBe('UnknownBackendReasonCode');

    const uuidInput = safePmReportReason(PROJECT_A);
    expect(uuidInput).not.toBe(PROJECT_A);

    expect(sanitizePmReportReasons(['EMPTY_DENOMINATOR', 'EMPTY_DENOMINATOR'])).toHaveLength(1);
  });
});
