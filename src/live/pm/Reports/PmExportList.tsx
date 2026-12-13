import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ChevronDown, ChevronUp, Download, FileText} from 'lucide-react';
import {errorText} from '../../core/http';
import {formatDateTime, statusLabel} from '../../core/labels';
import {useResource} from '../../core/resource';
import {ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState, type ResourceErrorMessages} from '../../shared/ResourceState/ResourceState';
import {
  downloadExport,
  exportPending,
  exportStatus,
  guid,
  loadPmExportDetail,
  loadPmExportManifest,
  loadPmExports,
  pmExportContentUrl,
  pmExportsPath,
  safePmReportReason,
  sanitizePmReportReasons,
  type ExportJob,
  type ExportManifest,
  type ExportRow,
} from './pmReports.api';

const SOURCE_KIND_LABELS: Record<string, string> = {
  RepairItem: 'Hạng mục sửa chữa',
  RepairPackage: 'Gói sửa chữa',
  Case: 'Hồ sơ phản ánh',
  Report: 'Phản ánh',
  Defect: 'Khiếm khuyết',
  SurveyTask: 'Nhiệm vụ khảo sát',
  FieldInspectionTask: 'Nhiệm vụ hiện trường',
  RoadSegment: 'Đoạn tuyến',
  Project: 'Dự án',
};

const EXPORT_KIND_LABELS: Record<string, string> = {
  DOSSIER: 'Hồ sơ tổng hợp',
  SUMMARY: 'Báo cáo tổng hợp',
  PROJECT_REPORT: 'Báo cáo dự án',
};

function exportKindLabel(kind: string): string {
  return EXPORT_KIND_LABELS[kind.toUpperCase()] ?? 'Hồ sơ xuất';
}

function PmExportManifestSection({
  projectId,
  job,
}: {
  projectId: string;
  job: ExportJob;
}) {
  const manifestPath = `${pmExportsPath(projectId)}/${encodeURIComponent(job.id)}/manifest/${job.snapshotHash}`;
  const state = useResource<ExportManifest>(manifestPath, signal =>
    loadPmExportManifest(projectId, job, signal),
  );
  const [downloadState, setDownloadState] = useState<{busy: boolean; error: string}>({
    busy: false,
    error: '',
  });
  const downloadingRef = useRef(false);
  const manifest = state.data;
  const contentUrl = pmExportContentUrl(projectId, job.id);

  async function handleDownload() {
    if (downloadingRef.current) return;
    downloadingRef.current = true;
    setDownloadState({busy: true, error: ''});
    try {
      await downloadExport(contentUrl, job);
      setDownloadState({busy: false, error: ''});
    } catch (problem) {
      setDownloadState({busy: false, error: errorText(problem)});
    } finally {
      downloadingRef.current = false;
    }
  }

  const manifestMessages = useMemo<ResourceErrorMessages>(
    () => ({
      403: {
        title: 'Chưa có quyền xem danh mục tệp xuất',
        description: 'Tài khoản hiện tại không được cấp quyền đọc danh mục nguồn của bản xuất này.',
      },
    }),
    [],
  );

  return (
    <div className="pmExportManifestWrap stack">
      <ResourceState state={state} loading="Đang đối chiếu danh mục của tệp xuất…" messages={manifestMessages} />
      {manifest && (
        <>
          <div className="recordActions">
            <button
              type="button"
              className="primary"
              disabled={downloadState.busy}
              aria-busy={downloadState.busy}
              onClick={() => void handleDownload()}
            >
              <Download size={16} aria-hidden="true" />
              {downloadState.busy ? 'Đang tải và kiểm tra…' : `Tải ${job.format}`}
            </button>
          </div>
          {downloadState.error && (
            <div className="pmReportsValidation" role="alert">
              <strong>Chưa tải được tệp xuất.</strong> {downloadState.error}
            </div>
          )}
          <details className="pmExportManifestDetails">
            <summary>Hồ sơ và tệp nguồn ({manifest.sourceRevisions.length} hồ sơ · {manifest.files.length} tệp)</summary>
            <div className="pmExportManifestMeta">
              <span>Chụp dữ liệu: {formatDateTime(manifest.snapshotAt)}</span>
              <ShortId value={manifest.snapshotId} label="mã bản chụp" compact />
              <ShortId value={manifest.snapshotHash} label="mã kiểm tra bản chụp" compact />
            </div>
            {manifest.sourceRevisions.length > 0 && (
              <ul className="pmExportSubList" aria-label="Hồ sơ nguồn trong bản xuất">
                {manifest.sourceRevisions.map(src => (
                  <li key={`${src.kind}-${src.id}-${src.version}`}>
                    <span>{SOURCE_KIND_LABELS[src.kind] ?? 'Hồ sơ nguồn'}</span>
                    {guid.test(src.id) && <ShortId value={src.id} label="mã hồ sơ nguồn" compact />}
                  </li>
                ))}
              </ul>
            )}
            {manifest.files.length > 0 && (
              <ul className="pmExportSubList" aria-label="Tệp nguồn trong bản xuất">
                {manifest.files.map(file => (
                  <li key={file.fileId}>
                    <ShortId value={file.fileId} label="mã tệp nguồn" compact />
                    <span>{file.included ? 'Có trong bản xuất' : 'Chỉ ghi nhận trong danh mục'}</span>
                  </li>
                ))}
              </ul>
            )}
            {manifest.sections
              .filter(section => section.availability !== 'AVAILABLE')
              .map(section => {
                const notes = sanitizePmReportReasons(section.reasonCodes);
                return (
                  <p key={section.name} className="pmReportsKpiMeta">
                    {notes.length > 0 ? notes.join(' · ') : 'Một phần nội dung hồ sơ chưa đầy đủ dữ liệu.'}
                  </p>
                );
              })}
          </details>
        </>
      )}
    </div>
  );
}

function PmExportDetailPanel({
  projectId,
  exportId,
}: {
  projectId: string;
  exportId: string;
}) {
  const detailPath = `${pmExportsPath(projectId)}/${encodeURIComponent(exportId)}`;
  const state = useResource<ExportJob>(detailPath, signal =>
    loadPmExportDetail(projectId, exportId, signal),
  );
  const [expiredNow, setExpiredNow] = useState(false);
  const job = state.data;

  useEffect(() => {
    setExpiredNow(false);
    if (!job || job.status !== 'SUCCEEDED' || !job.expiresAt) return;
    const expiryMs = Date.parse(job.expiresAt);
    if (!Number.isFinite(expiryMs)) return;
    const remaining = expiryMs - Date.now();
    if (remaining <= 0) {
      setExpiredNow(true);
      return;
    }
    const timer = window.setTimeout(() => setExpiredNow(true), Math.min(remaining, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [job]);

  const isExpired = Boolean(
    expiredNow || (job?.expiresAt && Number.isFinite(Date.parse(job.expiresAt)) && Date.parse(job.expiresAt) <= Date.now()),
  );
  const visibleStatus = isExpired && job?.status === 'SUCCEEDED' ? 'EXPIRED' : job?.status;
  const isReadyForContent = Boolean(job && job.status === 'SUCCEEDED' && !isExpired);
  const missingNotes = sanitizePmReportReasons(job?.missingSections);

  const detailMessages = useMemo<ResourceErrorMessages>(
    () => ({
      403: {
        title: 'Chưa có quyền xem chi tiết tệp xuất',
        description: 'Tài khoản hiện tại không được cấp quyền xem chi tiết bản xuất này.',
      },
      404: {
        title: 'Không tìm thấy tệp xuất',
        description: 'Bản xuất không tồn tại hoặc không thuộc dự án đang mở.',
      },
    }),
    [],
  );

  return (
    <div className="pmExportDetail stack">
      <ResourceState state={state} loading="Đang tải chi tiết tệp xuất…" messages={detailMessages} />
      {job && (
        <>
          <div className="pmExportDetailMeta">
            <StatusPill>{exportStatus(visibleStatus ?? job.status)}</StatusPill>
            <StatusPill>{statusLabel(job.completeness)}</StatusPill>
            <ShortId value={job.id} label="mã tệp xuất" compact />
            {job.expiresAt && (
              <span className="pmReportsKpiMeta">Hết hạn: {formatDateTime(job.expiresAt)}</span>
            )}
          </div>
          {job.errorCode && (
            <p className="pmReportsValidation" role="alert">
              {safePmReportReason(job.errorCode)}
            </p>
          )}
          {missingNotes.length > 0 && (
            <div className="pmReportsWarnings" role="status">
              <p>{missingNotes.join(' · ')}</p>
            </div>
          )}
          {exportPending(job.status) && (
            <p className="pmReportsKpiMeta" role="status">
              Tệp xuất đang được hệ thống xử lý. Chưa thể tải nội dung lúc này.
            </p>
          )}
          {isExpired && (
            <p className="pmReportsKpiMeta" role="status">
              Bản xuất đã hết hạn tải xuống.
            </p>
          )}
          {isReadyForContent && <PmExportManifestSection projectId={projectId} job={job} />}
        </>
      )}
    </div>
  );
}

export function PmExportList({
  projectId,
  onSettled,
}: {
  projectId: string;
  onSettled?: (settledProjectId: string) => void;
}) {
  const path = pmExportsPath(projectId);
  const state = useResource(path, signal => loadPmExports(projectId, signal));
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const settled = state.data !== undefined || Boolean(state.error);
  useLayoutEffect(() => {
    if (settled) onSettled?.(projectId);
  }, [settled, projectId, onSettled]);

  const items: ExportRow[] = state.data?.items ?? [];

  useEffect(() => {
    if (expandedId && state.data && !items.some(row => row.id === expandedId)) {
      setExpandedId(null);
    }
  }, [expandedId, state.data, items]);

  const listMessages = useMemo<ResourceErrorMessages>(
    () => ({
      403: {
        title: 'Chưa có quyền xem danh sách tệp xuất',
        description: 'Tài khoản hiện tại không có quyền xem các tệp đã xuất của dự án này.',
      },
    }),
    [],
  );

  return (
    <section className="panel stack" aria-label="Danh sách tệp đã xuất">
      <div className="pmReportsDetailsHead">
        <h2>
          <FileText size={17} aria-hidden="true" /> Tệp đã xuất
        </h2>
        {state.data && <span className="pmReportsKpiMeta pmReportsNum">{items.length} tệp</span>}
      </div>

      <ResourceState state={state} loading="Đang tải danh sách tệp đã xuất…" messages={listMessages} />

      {state.data && items.length === 0 && (
        <EmptyState title="Dự án chưa có tệp xuất nào." />
      )}

      {items.length > 0 && (
        <div className="pmExportList stack" role="list" aria-label="Các tệp đã xuất của dự án">
          {items.map(row => {
            const isOpen = expandedId === row.id;
            return (
              <article key={row.id} role="listitem" className="pmExportRow">
                <div className="pmExportRowHead">
                  <div className="pmExportRowInfo">
                    <strong>
                      {exportKindLabel(row.kind)} · {row.format}
                    </strong>
                    <span className="pmReportsKpiMeta pmReportsTimeCell">
                      Tạo lúc {formatDateTime(row.createdAt)}
                    </span>
                  </div>
                  <div className="pmExportRowActions">
                    <StatusPill>{exportStatus(row.status)}</StatusPill>
                    <ShortId value={row.id} label="mã tệp xuất" compact />
                    <button
                      type="button"
                      className="secondary"
                      aria-expanded={isOpen}
                      onClick={() => setExpandedId(prev => (prev === row.id ? null : row.id))}
                    >
                      {isOpen ? (
                        <>
                          Thu gọn <ChevronUp size={15} aria-hidden="true" />
                        </>
                      ) : (
                        <>
                          Chi tiết <ChevronDown size={15} aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
                {isOpen && <PmExportDetailPanel projectId={projectId} exportId={row.id} />}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
