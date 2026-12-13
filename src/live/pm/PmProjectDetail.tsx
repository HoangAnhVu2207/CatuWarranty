import {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarRange,
  Cpu,
  Download,
  FileText,
  MapPin,
  Plane,
  RefreshCw,
  Route,
  ShieldCheck,
  UserCircle,
  Wrench,
  X,
} from 'lucide-react';
import {Alert} from '@/components/arc/alert/alert';
import {useResource} from '../core/resource';
import {cleanProjectCode, formatDate, formatDistance, statusLabel} from '../core/labels';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {KpiCard, KpiStrip} from '../shared/KpiCard/KpiCard';
import {
  PM_DASHBOARD_HASH,
  PM_PROJECTS_HASH,
  pmProjectAlignmentHash,
  pmProjectCasesHash,
  pmProjectCoordinationHash,
  pmProjectDefectsHash,
  pmProjectFieldHash,
  pmProjectOfflineHash,
  pmProjectRepairsHash,
  pmProjectReportsHash,
  pmProjectResearchHash,
  pmProjectRetentionHash,
  pmProjectSurveysHash,
} from './pmNavigation';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {
  getPmOverviewLength,
  getPmOverviewOpenDefects,
  getPmOverviewWarranty,
  getWarrantyDates,
  getWarrantySourceFileId,
  loadPmPrimaryManager,
  loadPmSingleOverview,
  loadPmWorkPackage,
} from './pmProjects.api';
import './PmProjectDetail.scss';

const NO_DATA_LABEL = 'Chưa có dữ liệu';

export default function PmProjectDetail({projectId}: {projectId: string}) {
  const [pdfError, setPdfError] = useState('');
  const [pdfLoadingId, setPdfLoadingId] = useState<string | null>(null);
  const [pdfViewer, setPdfViewer] = useState<{fileId: string; blobUrl: string} | null>(null);
  const pdfAbortRef = useRef<AbortController | null>(null);
  const pdfTriggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    return () => {
      pdfAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const url = pdfViewer?.blobUrl;
    const dialog = dialogRef.current;
    if (pdfViewer && dialog && !dialog.open) {
      dialog.showModal();
    }
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [pdfViewer]);

  function closePdfViewer() {
    if (dialogRef.current?.open) {
      dialogRef.current.close();
    }
    setPdfViewer(null);
    pdfTriggerRef.current?.focus({preventScroll: true});
  }

  // 1. Canonical access & data gate: ONLY load optional endpoints after work-package succeeds
  const workPackageState = useResource(
    `pm-work-package/${projectId}`,
    signal => loadPmWorkPackage(projectId, signal),
  );
  const wp = workPackageState.data;
  const accessGranted = Boolean(wp && !workPackageState.error);

  const overviewState = useResource(
    accessGranted ? `pm-detail-overview/${projectId}` : `pm-detail-overview/idle/${projectId}`,
    signal => (accessGranted ? loadPmSingleOverview(projectId, signal) : Promise.resolve(null)),
  );

  const managerState = useResource(
    accessGranted ? `pm-detail-manager/${projectId}` : `pm-detail-manager/idle/${projectId}`,
    signal => (accessGranted ? loadPmPrimaryManager(projectId, signal) : Promise.resolve(null)),
  );

  const warranties = wp?.warranties ?? [];
  const roadSections = wp?.roadSections ?? [];
  const overview = overviewState.data ?? undefined;
  const lengthMeters = getPmOverviewLength(overview);
  const openDefects = getPmOverviewOpenDefects(overview);
  const overviewWarranty = getPmOverviewWarranty(overview);

  const overviewLoading = overviewState.data === undefined && !overviewState.error;
  const hasDefinitiveWarranties = Array.isArray(wp?.warranties);

  const primaryWarrantySummary = useMemo(() => {
    if (warranties.length > 0) {
      const active = warranties.find(w => w.status?.toUpperCase() === 'ACTIVE') ?? warranties[0];
      const {startDate, endDate} = getWarrantyDates(active);
      const from = formatDate(startDate, '');
      const to = formatDate(endDate, '');
      const isActive = active.status?.toUpperCase() === 'ACTIVE';
      const statusText = active.status ? statusLabel(active.status) : '';
      let primary: string;
      if (isActive) {
        primary = to ? to : from ? `Từ ${from}` : 'Đang bảo hành (chưa ghi ngày)';
      } else {
        const dateText = to ? to : from ? `Từ ${from}` : 'Chưa ghi ngày';
        primary = statusText ? `${dateText} · ${statusText}` : dateText;
      }
      const detail = from && to ? `Từ ${from} đến ${to}` : '';
      return {kind: 'present' as const, active: isActive, label: primary, detail};
    }
    if (overviewLoading) {
      return {kind: 'loading' as const, active: false, label: 'Đang kiểm tra…', detail: ''};
    }
    if (overviewState.error && !hasDefinitiveWarranties) {
      return {kind: 'unavailable' as const, active: false, label: 'Chưa tải được dữ liệu bổ trợ', detail: ''};
    }
    if (overviewWarranty) {
      return {kind: 'present' as const, active: overviewWarranty.active, label: overviewWarranty.label, detail: ''};
    }
    if (overviewState.error) {
      return {kind: 'unavailable' as const, active: false, label: 'Chưa xác nhận được hạn bảo hành', detail: ''};
    }
    return {kind: 'empty' as const, active: false, label: 'Chưa có kỳ bảo hành', detail: ''};
  }, [warranties, overviewLoading, overviewState.error, hasDefinitiveWarranties, overviewWarranty]);

  async function openWarrantyPdf(fileId: string, trigger: HTMLButtonElement | null) {
    pdfAbortRef.current?.abort();
    const controller = new AbortController();
    pdfAbortRef.current = controller;
    pdfTriggerRef.current = trigger;
    setPdfError('');
    setPdfLoadingId(fileId);
    try {
      const res = await fetch(`/api/v1/files/${encodeURIComponent(fileId)}/content`, {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        if (res.status === 401) {
          setPdfError('Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại để mở tệp PDF.');
        } else if (res.status === 403) {
          setPdfError('Bạn chưa được cấp quyền xem tệp PDF bảo hành này.');
        } else if (res.status === 404) {
          setPdfError('Không tìm thấy tệp PDF bảo hành trên máy chủ.');
        } else {
          setPdfError('Không thể tải tệp PDF bảo hành lúc này. Vui lòng thử lại.');
        }
        return;
      }
      const contentType = res.headers.get('content-type') ?? '';
      if (!contentType.toLowerCase().includes('application/pdf')) {
        setPdfError('Tệp phản hồi không đúng định dạng PDF hợp lệ.');
        return;
      }
      const blob = await res.blob();
      if (controller.signal.aborted) return;
      const signature = await blob.slice(0, 5).text();
      if (controller.signal.aborted) return;
      if (signature !== '%PDF-') {
        setPdfError('Nội dung tệp không đúng định dạng PDF hợp lệ (%PDF-).');
        return;
      }
      const blobUrl = URL.createObjectURL(blob);
      setPdfViewer({fileId, blobUrl});
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setPdfError('Không kết nối được máy chủ để tải tệp PDF bảo hành.');
    } finally {
      if (pdfAbortRef.current === controller) {
        pdfAbortRef.current = null;
        setPdfLoadingId(null);
      }
    }
  }

  if (!wp) {
    return (
      <section className="stack pmProjectDetail" data-route-ready={String(Boolean(workPackageState.error))}>
        <a className="supBack" href={PM_PROJECTS_HASH}>
          <ArrowLeft size={16} aria-hidden="true"/>
          Danh sách dự án
        </a>
        <ResourceState
          state={workPackageState}
          loading="Đang tải hồ sơ dự án…"
          backHref={PM_DASHBOARD_HASH}
          backLabel="Về Tổng quan Quản lý dự án"
          messages={{
            403: {
              title: 'Dự án nằm ngoài phạm vi quản lý của bạn',
              description: 'Tài khoản hiện tại không có quyền xem hồ sơ dự án này. Hãy chọn một dự án trong danh sách được phân công.',
            },
            404: {
              title: 'Không tìm thấy hồ sơ dự án',
              description: 'Dự án không tồn tại hoặc không thuộc phạm vi quản lý hiện tại của bạn.',
            },
          }}
        />
      </section>
    );
  }

  const projectCode = cleanProjectCode(wp.code ?? wp.projectCode);
  const locality = overview?.locality ?? overview?.localityName ?? '';
  const pmDisplayName =
    managerState.data?.displayName ?? overview?.primaryProjectManagerName ?? '';
  const managerStillLoading =
    managerState.data === undefined &&
    overviewState.data === undefined &&
    !managerState.error &&
    !overviewState.error;

  return (
    <section className="stack pmProjectDetail" data-route-ready="true">
      <a className="supBack" href={PM_PROJECTS_HASH}>
        <ArrowLeft size={16} aria-hidden="true"/>
        Danh sách dự án
      </a>

      <PageHeader
        title={wp.name}
        subtitle={wp.description || 'Hồ sơ gói công việc, tuyến đường và bảo hành thuộc phạm vi Quản lý dự án.'}
        actions={
          <div className="pmDetailHeaderMeta">
            {projectCode && <span className="pmDetailCodeBadge">{projectCode}</span>}
            <StatusPill tone={wp.status?.toUpperCase() === 'ACTIVE' ? 'ok' : 'neutral'}>
              {statusLabel(wp.status)}
            </StatusPill>
            <div
              className={`pmDetailWarrantyChip${primaryWarrantySummary.kind === 'present' && primaryWarrantySummary.active ? ' isActive' : ''}`}
              title={primaryWarrantySummary.detail || primaryWarrantySummary.label}
            >
              <CalendarRange size={16} aria-hidden="true"/>
              <span className="pmDetailWarrantyLabel">Hạn bảo hành</span>
              <strong className="pmDetailWarrantyValue">{primaryWarrantySummary.label}</strong>
            </div>
          </div>
        }
      />

      <KpiStrip>
        <KpiCard
          label="Tuyến đường công bố"
          value={roadSections.length.toLocaleString('vi-VN')}
          hint={wp.engineeringUtmSrid ? `Hệ tọa độ EPSG:${wp.engineeringUtmSrid}` : 'Chưa gán hệ tọa độ UTM'}
          icon={<Route size={18}/>}
        />
        <KpiCard
          label="Chiều dài tim tuyến"
          value={lengthMeters !== null ? formatDistance(lengthMeters) : '0 km'}
          hint={lengthMeters !== null ? 'Tổng chiều dài đã xác nhận' : 'Chưa có tim tuyến xác nhận'}
          icon={<MapPin size={18}/>}
        />
        <KpiCard
          label="Khiếm khuyết đang mở"
          value={openDefects !== null ? openDefects.toLocaleString('vi-VN') : '0'}
          hint={openDefects && openDefects > 0 ? 'Cần đo đạc hoặc lập gói sửa' : 'Không có lỗi tồn đọng'}
          icon={<AlertTriangle size={18}/>}
          tone={openDefects && openDefects > 0 ? 'wait' : 'ok'}
        />
        <KpiCard
          label="Kỳ bảo hành"
          value={warranties.length.toLocaleString('vi-VN')}
          hint={primaryWarrantySummary.label}
          icon={<ShieldCheck size={18}/>}
          tone={primaryWarrantySummary.active ? 'ok' : 'default'}
        />
      </KpiStrip>

      <div className="pmWorkflowHub" role="region" aria-label="Quy trình nghiệp vụ Quản lý dự án">
        <a className="pmWorkflowCard" href={pmProjectAlignmentHash(projectId)}>
          <span className="pmWorkflowBadge">Bước 1</span>
          <div className="pmWorkflowTitle">
            <Route size={16} aria-hidden="true"/>
            <strong>Hình học tuyến &amp; Bản nháp</strong>
          </div>
          <p>Soạn tim tuyến UTM, xem bản đồ phân đoạn và trình Giám sát duyệt.</p>
          <span className="pmWorkflowCta">Mở hình học tuyến <ArrowUpRight size={14}/></span>
        </a>
        <a className="pmWorkflowCard" href={pmProjectSurveysHash(projectId)}>
          <span className="pmWorkflowBadge">Bước 2</span>
          <div className="pmWorkflowTitle">
            <Plane size={16} aria-hidden="true"/>
            <strong>Khảo sát Drone &amp; Dữ liệu</strong>
          </div>
          <p>Giao nhiệm vụ bay cho Operator, rà soát video nộp và chuyển AI phân tích.</p>
          <span className="pmWorkflowCta">Mở khảo sát <ArrowUpRight size={14}/></span>
        </a>
        <a className="pmWorkflowCard" href={pmProjectResearchHash(projectId)}>
          <span className="pmWorkflowBadge">Bước 3</span>
          <div className="pmWorkflowTitle">
            <Cpu size={16} aria-hidden="true"/>
            <strong>Duyệt AI &amp; Hiện trường</strong>
          </div>
          <p>Duyệt phát hiện AI thành khiếm khuyết và giao đội Crew xuống đo thực địa.</p>
          <span className="pmWorkflowCta">Mở duyệt AI <ArrowUpRight size={14}/></span>
        </a>
        <a className="pmWorkflowCard" href={pmProjectRepairsHash(projectId)}>
          <span className="pmWorkflowBadge">Bước 4</span>
          <div className="pmWorkflowTitle">
            <Wrench size={16} aria-hidden="true"/>
            <strong>Gói sửa chữa &amp; Nghiệm thu</strong>
          </div>
          <p>Gom lỗi trình SUP duyệt sửa, giao Crew thi công và trình đóng phiếu.</p>
          <span className="pmWorkflowCta">Mở gói sửa chữa <ArrowUpRight size={14}/></span>
        </a>
      </div>

      <div className="pmDetailGrid">
        <div className="stack pmDetailMain">
          <section className="panel pmDetailCard" aria-label="Thông tin gói công việc">
            <header className="pmDetailCardHead">
              <h2>
                <Route size={17} aria-hidden="true"/>
                Tuyến đường trong gói công việc
              </h2>
              <span className="pmDetailCountPill">
                {roadSections.length.toLocaleString('vi-VN')}
              </span>
            </header>

            {roadSections.length === 0 ? (
              <EmptyState title="Chưa có đoạn tuyến công bố trong gói công việc này.">
                Dữ liệu tim tuyến và đoạn sẽ hiển thị sau khi hồ sơ hình học được xác nhận.
              </EmptyState>
            ) : (
              <ul className="pmSectionList">
                {roadSections.map(sec => (
                  <li key={sec.roadSectionId} className="pmSectionItem">
                    <div className="pmSectionMain">
                      <strong>{sec.name || sec.code || 'Tuyến đường'}</strong>
                      {sec.code && <span className="pmDetailCodeBadge">{sec.code}</span>}
                    </div>
                    <div className="pmSectionMeta">
                      <ShortId value={sec.roadSectionId} label="mã tuyến" compact/>
                      {typeof sec.versionNo === 'number' && (
                        <span className="pmDetailMono">Phiên bản v{sec.versionNo}</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel pmDetailCard" aria-label="Hồ sơ bảo hành">
            <header className="pmDetailCardHead">
              <h2>
                <ShieldCheck size={17} aria-hidden="true"/>
                Kỳ bảo hành &amp; Tài liệu nguồn
              </h2>
              <span className="pmDetailCountPill">
                {warranties.length.toLocaleString('vi-VN')}
              </span>
            </header>

            {pdfError && (
              <Alert tone="danger" title="Không thể mở tệp PDF" role="alert">
                {pdfError}
              </Alert>
            )}

            {warranties.length === 0 ? (
              <EmptyState title="Chưa ghi nhận kỳ bảo hành cho dự án này.">
                Thông tin kỳ bảo hành sẽ hiển thị khi hồ sơ bàn giao được cập nhật.
              </EmptyState>
            ) : (
              <ul className="pmWarrantyList">
                {warranties.map((w, index) => {
                  const fileId = getWarrantySourceFileId(w, projectId);
                  const {startDate, endDate} = getWarrantyDates(w);
                  const from = formatDate(startDate, '');
                  const to = formatDate(endDate, '');
                  const dateRange =
                    from && to ? `${from} – ${to}` : to ? `Đến ${to}` : from ? `Từ ${from}` : NO_DATA_LABEL;
                  const key = w.id ?? w.warrantyId ?? `warranty-${index}`;
                  const isBusy = pdfLoadingId === fileId;
                  return (
                    <li key={key} className="pmWarrantyItem">
                      <div className="pmWarrantyInfo">
                        <div className="pmWarrantyTop">
                          <CalendarRange size={16} aria-hidden="true"/>
                          <strong className="pmDetailMono">{dateRange}</strong>
                          {w.status && (
                            <StatusPill tone={w.status.toUpperCase() === 'ACTIVE' ? 'ok' : 'neutral'}>
                              {statusLabel(w.status)}
                            </StatusPill>
                          )}
                        </div>
                        {w.handoverDate && (
                          <p className="pmDetailMuted">
                            Ngày bàn giao: <span className="pmDetailMono">{formatDate(w.handoverDate)}</span>
                          </p>
                        )}
                      </div>

                      {fileId && (
                        <button
                          type="button"
                          className="secondary pmPdfBtn"
                          disabled={isBusy}
                          onClick={event => void openWarrantyPdf(fileId, event.currentTarget)}
                        >
                          <FileText size={15} aria-hidden="true"/>
                          {isBusy ? 'Đang tải PDF…' : 'Mở PDF bảo hành'}
                          <ArrowUpRight size={14} aria-hidden="true"/>
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="stack pmDetailSide" aria-label="Thông tin bổ trợ dự án">
          <section className="panel pmDetailCard">
            <header className="pmDetailCardHead">
              <h2>Thông tin chung</h2>
            </header>
            <dl className="pmMetaList">
              <div>
                <dt>Mã dự án</dt>
                <dd>{projectCode || <ShortId value={wp.projectId} label="mã dự án" compact/>}</dd>
              </div>
              <div>
                <dt>Định danh hồ sơ</dt>
                <dd><ShortId value={wp.projectId} label="mã dự án" compact/></dd>
              </div>
              <div>
                <dt>Hệ tọa độ kỹ thuật</dt>
                <dd className="pmDetailMono">
                  {typeof wp.engineeringUtmSrid === 'number' && wp.engineeringUtmSrid > 0
                    ? `EPSG:${wp.engineeringUtmSrid}`
                    : NO_DATA_LABEL}
                </dd>
              </div>
              <div>
                <dt>Hạn bảo hành</dt>
                <dd>
                  <strong className="pmDetailMono pmWarrantyHeadline">
                    {primaryWarrantySummary.label}
                  </strong>
                  {primaryWarrantySummary.detail && (
                    <span className="pmDetailMuted pmWarrantySub">
                      {primaryWarrantySummary.detail}
                    </span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Quản lý dự án chính</dt>
                <dd>
                  {managerState.error ? (
                    <span className="pmOptionalError">
                      Chưa tải được thông tin quản lý chính.{' '}
                      <button type="button" className="pmInlineRetry" onClick={managerState.retry}>
                        Thử lại
                      </button>
                    </span>
                  ) : pmDisplayName ? (
                    <span className="pmInlineValue">
                      <UserCircle size={14} aria-hidden="true"/>
                      {pmDisplayName}
                    </span>
                  ) : managerStillLoading ? (
                    'Đang tải…'
                  ) : (
                    NO_DATA_LABEL
                  )}
                </dd>
              </div>
            </dl>
          </section>

          <section className="panel pmDetailCard" aria-label="Chỉ số tổng quan bổ trợ">
            <header className="pmDetailCardHead">
              <h2>Chỉ số tổng quan</h2>
              {overviewState.error && (
                <button type="button" className="secondary pmSmallRetry" onClick={overviewState.retry}>
                  <RefreshCw size={13} aria-hidden="true"/>
                  Thử lại
                </button>
              )}
            </header>

            {overviewState.error ? (
              <p className="pmOptionalError" role="status">
                Chưa tải được dữ liệu tổng quan bổ trợ. Hồ sơ gói công việc vẫn hiển thị đầy đủ.
              </p>
            ) : (
              <dl className="pmMetaList">
                <div>
                  <dt>Địa bàn</dt>
                  <dd>
                    {locality ? (
                      <span className="pmInlineValue">
                        <MapPin size={14} aria-hidden="true"/>
                        {locality}
                      </span>
                    ) : (
                      NO_DATA_LABEL
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Chiều dài tim tuyến</dt>
                  <dd className="pmDetailMono">
                    {lengthMeters !== null ? formatDistance(lengthMeters) : NO_DATA_LABEL}
                  </dd>
                </div>
                <div>
                  <dt>Khiếm khuyết đang mở</dt>
                  <dd className="pmDetailMono">
                    {openDefects !== null ? `${openDefects.toLocaleString('vi-VN')} lỗi` : NO_DATA_LABEL}
                  </dd>
                </div>
              </dl>
            )}
          </section>
        </aside>
      </div>

      <dialog
        ref={dialogRef}
        className="pmPdfDialog"
        aria-label="Xem tệp PDF bảo hành"
        onCancel={event => {
          event.preventDefault();
          closePdfViewer();
        }}
        onClick={event => {
          if (event.target === event.currentTarget) closePdfViewer();
        }}
      >
        {pdfViewer && (
          <div className="pmPdfDialogBody">
            <header className="pmPdfDialogHead">
              <h2>Tài liệu bảo hành (PDF)</h2>
              <div className="pmPdfDialogActions">
                <a
                  className="secondary pmPdfActionLink"
                  href={pdfViewer.blobUrl}
                  download={`bao-hanh-${pdfViewer.fileId.slice(0, 8)}.pdf`}
                >
                  <Download size={14} aria-hidden="true"/>
                  Tải xuống PDF
                </a>
                <a
                  className="secondary pmPdfActionLink"
                  href={pdfViewer.blobUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Mở tab mới
                  <ArrowUpRight size={14} aria-hidden="true"/>
                </a>
                <button
                  type="button"
                  className="supIconButton"
                  aria-label="Đóng trình xem PDF"
                  onClick={closePdfViewer}
                >
                  <X size={18} aria-hidden="true"/>
                </button>
              </div>
            </header>
            <p className="pmPdfFallbackHint">
              Nếu trình duyệt chưa hiển thị trực tiếp bản xem PDF, dùng nút Mở tab mới hoặc Tải xuống PDF ở góc phải.
            </p>
            <iframe
              className="pmPdfFrame"
              src={pdfViewer.blobUrl}
              title="Tài liệu bảo hành PDF"
            />
          </div>
        )}
      </dialog>
    </section>
  );
}
