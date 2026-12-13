import {useLayoutEffect, useState} from 'react';
import {defectName, formatDateTime, metricLabel, statusLabel} from '../../core/labels';
import {useResource} from '../../core/resource';
import {ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {
  guid,
  isKnownPmReportMetric,
  loadPmReportItems,
  loadPmReportTimeline,
  pmReportItemsPath,
  pmReportTimelinePath,
  sanitizePmReportReasons,
  type Period,
  type PmReportItemsResponse,
  type PmReportTimelineResponse,
  type SourceRef,
} from './pmReports.api';

const SOURCE_TYPES: Record<string, string> = {
  RepairItem: 'Hạng mục sửa chữa',
  Case: 'Hồ sơ phản ánh',
  Report: 'Phản ánh',
  Defect: 'Khiếm khuyết',
  SurveyTask: 'Nhiệm vụ khảo sát',
  SurveyRequest: 'Nhiệm vụ khảo sát',
  FieldInspectionTask: 'Nhiệm vụ hiện trường',
  SurveyDataVersion: 'Phiên bản dữ liệu khảo sát',
  RoadSegment: 'Đoạn tuyến',
  DatasetAssessment: 'Đánh giá dữ liệu',
  RepairDecision: 'Quyết định sửa chữa',
  DossierContent: 'Nội dung hồ sơ xuất',
};

const EVENT_LABELS: Record<string, string> = {
  survey_task_created: 'Đã tạo nhiệm vụ khảo sát',
  survey_task_accept: 'Đã nhận nhiệm vụ khảo sát',
  survey_dataset_submitted: 'Đã nộp dữ liệu khảo sát',
  'AI_ATTEMPT.Ingested': 'Đã ghi kết quả phân tích AI',
  'REPAIR.PROPOSED': 'Đã lập phương án sửa chữa',
  'REPAIR.APPROVED': 'Đã duyệt phương án',
  'REPAIR.ASSIGNED': 'Đã giao sửa chữa',
  'REPAIR.PM_REVIEWED': 'Quản lý dự án đã xem báo cáo sửa chữa',
  'REPAIR.SUBMITTED': 'Đã nộp báo cáo sửa chữa',
  repair_attempt_intake: 'Đã tiếp nhận minh chứng sửa chữa',
  repair_attempt_reviewed: 'Đã xem xét minh chứng sửa chữa',
  repair_final_confirmed: 'Đã xác nhận hoàn tất sửa chữa',
  repair_execution_start: 'Đã bắt đầu sửa chữa',
  repair_execution_finish: 'Đã hoàn thành thi công sửa chữa',
  repair_assessment: 'Đã ghi nhận đánh giá sửa chữa',
  'FIELD.ASSIGNED': 'Đã giao nhiệm vụ hiện trường',
  'FIELD.ACCEPTED': 'Đã nhận nhiệm vụ hiện trường',
  'FIELD.STARTED': 'Đã bắt đầu nhiệm vụ hiện trường',
  'FIELD.SUBMITTED': 'Đã nộp kết quả hiện trường',
  'FIELD.REVIEWED': 'Đã xem xét kết quả hiện trường',
};

export function pmReportStateLabel(value: string): string {
  const custom: Record<string, string> = {
    UNREPAIRED: 'Chưa sửa chữa',
    REPORTED_AWAITING_REVIEW: 'Đã nộp, chờ xem xét',
  };
  return custom[value] ?? statusLabel(value);
}

function PmSourceBadge({source}: {source: SourceRef}) {
  const label = SOURCE_TYPES[source.type] ?? 'Hồ sơ nguồn';
  if (!guid.test(source.id)) {
    return <span className="pmReportsSourceCell">{label}</span>;
  }
  return (
    <span className="pmReportsSourceCell">
      <span>{label}</span>
      <ShortId value={source.id} label={'mã ' + label.toLocaleLowerCase('vi')} compact />
    </span>
  );
}

export function PmReportDetails({
  projectId,
  period,
  metric,
  scopeKey,
  onSelectTimeline,
  onSelectMetric,
  onSettled,
}: {
  projectId: string;
  period: Period;
  metric: string;
  scopeKey: string;
  onSelectTimeline: () => void;
  onSelectMetric?: () => void;
  onSettled?: (settledScopeKey: string) => void;
}) {
  const isMetricDrilldown = isKnownPmReportMetric(metric);
  const effectiveMetric = isMetricDrilldown ? metric : 'timeline';
  const [cursorState, setCursorState] = useState<{scopeKey: string; cursors: string[]}>({
    scopeKey,
    cursors: [],
  });
  const scopeChanged = cursorState.scopeKey !== scopeKey;
  if (scopeChanged) setCursorState({scopeKey, cursors: []});
  const cursors = scopeChanged ? [] : cursorState.cursors;

  const cursor = cursors.at(-1);
  const path = isMetricDrilldown
    ? pmReportItemsPath(projectId, effectiveMetric, period, cursor)
    : pmReportTimelinePath(projectId, period, cursor);

  const state = useResource<PmReportItemsResponse | PmReportTimelineResponse>(path, signal =>
    isMetricDrilldown
      ? loadPmReportItems(projectId, effectiveMetric, period, cursor, signal)
      : loadPmReportTimeline(projectId, period, cursor, signal),
  );

  const settled = state.data !== undefined || Boolean(state.error);
  useLayoutEffect(() => {
    if (settled) onSettled?.(scopeKey);
  }, [settled, scopeKey, onSettled]);

  const reasons = sanitizePmReportReasons(state.data?.availability?.reasonCodes);
  const items = state.data?.items ?? [];

  return (
    <section className="panel stack" aria-label={isMetricDrilldown ? metricLabel(effectiveMetric) : 'Dòng thời gian dự án'}>
      <div className="pmReportsDetailsHead">
        <h2>{isMetricDrilldown ? metricLabel(effectiveMetric) : 'Dòng thời gian dự án'}</h2>
        <div className="pmReportsModeToggle" role="group" aria-label="Chế độ xem đối chiếu">
          <button
            type="button"
            className={`pmReportsModeBtn${isMetricDrilldown ? ' isActive' : ''}`}
            aria-pressed={isMetricDrilldown}
            onClick={() => {
              if (!isMetricDrilldown) onSelectMetric?.();
            }}
          >
            Đối chiếu chỉ số
          </button>
          <button
            type="button"
            className={`pmReportsModeBtn${!isMetricDrilldown ? ' isActive' : ''}`}
            aria-pressed={!isMetricDrilldown}
            onClick={() => {
              if (isMetricDrilldown) onSelectTimeline();
            }}
          >
            Dòng thời gian
          </button>
        </div>
      </div>

      <ResourceState state={state} loading="Đang tải dữ liệu đối chiếu…" />

      {reasons.length > 0 && (
        <div className="pmReportsWarnings" role="status">
          <p>{reasons.join(' · ')}</p>
        </div>
      )}

      {state.data && items.length === 0 && (
        <EmptyState
          title={isMetricDrilldown ? 'Chưa có mục nào trong kỳ đã chọn.' : 'Chưa có sự kiện nào trong kỳ đã chọn.'}
        />
      )}

      {items.length > 0 && (
        <div className="pmReportsTableWrap" tabIndex={0} role="region" aria-label="Bảng dữ liệu đối chiếu">
          {isMetricDrilldown ? (
            <table className="pmReportsTable" aria-label={`Đối chiếu ${metricLabel(effectiveMetric)}`}>
              <thead>
                <tr>
                  <th scope="col">Hồ sơ nguồn</th>
                  <th scope="col">Phân loại</th>
                  <th scope="col">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {items.map(row =>
                  !('eventId' in row) ? (
                    <tr key={`${row.type}-${row.id}-${row.version}`}>
                      <td>
                        <PmSourceBadge source={row} />
                      </td>
                      <td>{row.band ? defectName(row.band) : '—'}</td>
                      <td>{row.status ? <StatusPill>{pmReportStateLabel(row.status)}</StatusPill> : '—'}</td>
                    </tr>
                  ) : null,
                )}
              </tbody>
            </table>
          ) : (
            <table className="pmReportsTable" aria-label="Dòng thời gian lịch sử dự án">
              <thead>
                <tr>
                  <th scope="col">Thời gian</th>
                  <th scope="col">Người thực hiện</th>
                  <th scope="col">Sự kiện</th>
                  <th scope="col">Hồ sơ nguồn</th>
                </tr>
              </thead>
              <tbody>
                {items.map(row =>
                  'eventId' in row ? (
                    <tr key={`${row.source?.type ?? 'event'}-${row.eventId}`}>
                      <td className="pmReportsTimeCell">
                        <time dateTime={row.occurredAt}>{formatDateTime(row.occurredAt)}</time>
                      </td>
                      <td>{row.actorDisplay || 'Hệ thống'}</td>
                      <td>
                        <strong>{EVENT_LABELS[row.action] ?? 'Đã ghi nhận thay đổi'}</strong>
                      </td>
                      <td>{row.source ? <PmSourceBadge source={row.source} /> : '—'}</td>
                    </tr>
                  ) : null,
                )}
              </tbody>
            </table>
          )}
        </div>
      )}

      {(Boolean(cursor) || Boolean(state.data?.nextCursor)) && (
        <nav className="recordActions" aria-label="Phân trang kết quả">
          <button
            type="button"
            className="secondary"
            disabled={!cursor}
            onClick={() =>
              setCursorState(prev => {
                const current = prev.scopeKey === scopeKey ? prev.cursors : [];
                return {scopeKey, cursors: current.slice(0, -1)};
              })
            }
          >
            Trang trước
          </button>
          <button
            type="button"
            className="secondary"
            disabled={!state.data?.nextCursor}
            onClick={() => {
              if (state.data?.nextCursor) {
                const next = state.data.nextCursor;
                setCursorState(prev => {
                  const current = prev.scopeKey === scopeKey ? prev.cursors : [];
                  return {scopeKey, cursors: [...current, next]};
                });
              }
            }}
          >
            Trang sau
          </button>
        </nav>
      )}
    </section>
  );
}
