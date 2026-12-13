import {useCallback, useEffect, useMemo, useState, type MouseEvent} from 'react';
import {duplicatedPrefixes, formatDateTime, formatDistance} from '../../core/labels';
import {DataTable, type Column} from '../../shared/DataTable/DataTable';
import {LockHint} from '../../shared/LockHint/LockHint';
import {ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, LoadingState} from '../../shared/ResourceState/ResourceState';
import {CasePmActions, ReportMatchingLocationBox, conclusionOutcomeLabel} from './CasePmActions';
import {
  assertProjectScope,
  buildPmCaseworkHref,
  isUuid,
  parseCaseworkQuery,
  toCaseworkErrorState,
} from './casework.contract';
import type {
  PmCaseworkErrorState,
  PmCaseworkNavigate,
  PmCaseworkQuery,
  PmPagedResult,
} from './casework.types';
import {
  VERIFIED_PM_CASE_STATUSES,
  extractPossibleMatchItems,
  loadPmCaseDetail,
  loadPmCaseReports,
  loadPmCases,
  loadPmReportPossibleMatches,
  resolveEvidenceContentUrl,
  type PmCaseRecord,
  type PmCaseReport,
  type PmEvidencePhoto,
  type PmPossibleMatchesResponse,
} from './cases.api';
import './CasesPanel.scss';

const CASE_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Đang xác minh',
  ASSIGNED: 'Đã gán dự án',
  AWAITING_EVIDENCE: 'Chờ minh chứng',
  LINKED: 'Đã liên kết',
  CONCLUDED: 'Đã kết luận',
};

const LOCATION_SOURCE_LABELS: Record<string, string> = {
  EXIF: 'Dữ liệu EXIF',
  CAPTURE: 'Thiết bị lúc chụp',
  MANUAL: 'Người phản ánh nhập',
};

const STATUS_FILTER_OPTIONS: {value?: string; label: string}[] = [
  {value: undefined, label: 'Tất cả'},
  {value: 'ASSIGNED', label: CASE_STATUS_LABELS.ASSIGNED},
  {value: 'OPEN', label: CASE_STATUS_LABELS.OPEN},
  {value: 'AWAITING_EVIDENCE', label: CASE_STATUS_LABELS.AWAITING_EVIDENCE},
  {value: 'LINKED', label: CASE_STATUS_LABELS.LINKED},
  {value: 'CONCLUDED', label: CASE_STATUS_LABELS.CONCLUDED},
];

function caseStatusLabel(status: string): string {
  return CASE_STATUS_LABELS[status.toUpperCase()] ?? 'Đang xử lý';
}

function caseStatusTone(status: string): 'ok' | 'wait' | 'neutral' {
  const upper = status.toUpperCase();
  if (upper === 'CONCLUDED' || upper === 'LINKED') return 'ok';
  if (upper === 'AWAITING_EVIDENCE') return 'wait';
  return 'neutral';
}

type AsyncState<T> = {
  loading: boolean;
  data?: T;
  error?: PmCaseworkErrorState;
};

function useHostNav(navigate: PmCaseworkNavigate) {
  return (href: string, replace = false) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    navigate(href, replace);
  };
}

export function CasesPanel({
  projectId,
  queryString,
  navigate,
}: {
  projectId: string;
  queryString: string;
  navigate: PmCaseworkNavigate;
}) {
  const scope = useMemo(() => assertProjectScope(projectId), [projectId]);
  const query = useMemo(
    () => parseCaseworkQuery(queryString, {allowedStatuses: VERIFIED_PM_CASE_STATUSES}),
    [queryString],
  );
  const onLinkClick = useHostNav(navigate);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [listState, setListState] = useState<AsyncState<PmPagedResult<PmCaseRecord>>>({loading: true});
  const [detailState, setDetailState] = useState<AsyncState<PmCaseRecord>>({loading: false});
  const [reportsState, setReportsState] = useState<AsyncState<PmCaseReport[]>>({loading: false});
  const [matchesState, setMatchesState] = useState<AsyncState<PmPossibleMatchesResponse>>({loading: false});

  // 1. Project-pinned Case list GET
  useEffect(() => {
    if (!scope.ok) {
      setListState({loading: false});
      return;
    }
    const controller = new AbortController();
    setListState({loading: true});
    loadPmCases(
      {
        projectId: scope.projectId,
        status: query.status,
        pageSize: query.pageSize ?? 25,
        cursor: query.cursor,
      },
      controller.signal,
    )
      .then(data => {
        if (!controller.signal.aborted) setListState({loading: false, data});
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setListState({loading: false, error: toCaseworkErrorState(error)});
        }
      });
    return () => controller.abort();
  }, [scope, query.status, query.pageSize, query.cursor, reloadNonce]);

  // 2. Scoped Case detail GET (only when caseId is a valid UUID)
  useEffect(() => {
    if (!scope.ok || !query.caseId || !isUuid(query.caseId)) {
      setDetailState({loading: false});
      setReportsState({loading: false});
      return;
    }
    const controller = new AbortController();
    setDetailState({loading: true});
    setReportsState({loading: false});

    loadPmCaseDetail(scope.projectId, query.caseId, controller.signal)
      .then(record => {
        if (!controller.signal.aborted) setDetailState({loading: false, data: record});
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setDetailState({loading: false, error: toCaseworkErrorState(error)});
        }
      });
    return () => controller.abort();
  }, [scope, query.caseId, reloadNonce]);

  // 3. Child Reports GET — fires ONLY after Case detail is verified to belong to current project
  const verifiedCaseId = detailState.data?.id;
  useEffect(() => {
    if (!scope.ok || !verifiedCaseId) {
      setReportsState({loading: false});
      return;
    }
    const controller = new AbortController();
    setReportsState({loading: true});
    loadPmCaseReports(scope.projectId, verifiedCaseId, controller.signal)
      .then(reports => {
        if (!controller.signal.aborted) setReportsState({loading: false, data: reports});
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setReportsState({loading: false, error: toCaseworkErrorState(error)});
        }
      });
    return () => controller.abort();
  }, [scope, verifiedCaseId, reloadNonce]);

  // 4. Child Possible Matches GET — fires ONLY when reportId belongs to the loaded Case reports
  const verifiedReportId = useMemo(() => {
    if (!query.reportId || !reportsState.data) return undefined;
    return reportsState.data.some(r => r.reportId === query.reportId) ? query.reportId : undefined;
  }, [query.reportId, reportsState.data]);

  useEffect(() => {
    if (!scope.ok || !verifiedReportId) {
      setMatchesState({loading: false});
      return;
    }
    const controller = new AbortController();
    setMatchesState({loading: true});
    loadPmReportPossibleMatches(scope.projectId, verifiedReportId, query.evidenceId, controller.signal)
      .then(data => {
        if (!controller.signal.aborted) setMatchesState({loading: false, data});
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setMatchesState({loading: false, error: toCaseworkErrorState(error)});
        }
      });
    return () => controller.abort();
  }, [scope, verifiedReportId, query.evidenceId, reloadNonce]);

  // In-place refresh after PM mutation or 409/412 conflict (preserves mounted form state & inputs)
  const refreshActiveCase = useCallback(async (): Promise<PmCaseRecord | undefined> => {
    if (!scope.ok || !query.caseId || !isUuid(query.caseId)) return undefined;
    const signal = AbortSignal.timeout(20_000);
    const latest = await loadPmCaseDetail(scope.projectId, query.caseId, signal);
    setDetailState({loading: false, data: latest});
    const [latestReports, latestList] = await Promise.allSettled([
      loadPmCaseReports(scope.projectId, latest.id, signal),
      loadPmCases(
        {
          projectId: scope.projectId,
          status: query.status,
          pageSize: query.pageSize ?? 25,
          cursor: query.cursor,
        },
        signal,
      ),
    ]);
    if (latestReports.status === 'fulfilled') {
      setReportsState({loading: false, data: latestReports.value});
    }
    if (latestList.status === 'fulfilled') {
      setListState({loading: false, data: latestList.value});
    }
    return latest;
  }, [scope, query.caseId, query.status, query.pageSize, query.cursor]);

  if (!scope.ok) {
    return (
      <section className="pmCasesRoot" aria-label="Hồ sơ phản ánh dự án">
        <div className="pmCasesErrorBanner" role="alert">
          <span>{scope.message}</span>
        </div>
      </section>
    );
  }

  const rows = listState.data?.items ?? [];
  const nextCursor = listState.data?.nextCursor ?? null;
  const dupIds = useMemo(() => duplicatedPrefixes(rows.map(r => r.id)), [rows]);

  const kpis = useMemo(() => {
    let activeCount = 0;
    let concludedOrLinked = 0;
    let totalReports = 0;
    for (const row of rows) {
      const upper = row.status.toUpperCase();
      if (upper === 'CONCLUDED' || upper === 'LINKED') concludedOrLinked += 1;
      else activeCount += 1;
      totalReports += row.reportIds?.length ?? 0;
    }
    return {
      total: rows.length,
      activeCount,
      concludedOrLinked,
      totalReports,
    };
  }, [rows]);

  const makeHref = (patch: Partial<PmCaseworkQuery>, clearCursor = false) => {
    const next: PmCaseworkQuery = {
      ...query,
      ...patch,
    };
    if (clearCursor) delete next.cursor;
    return buildPmCaseworkHref(scope.projectId, 'cases', next);
  };

  const columns: Column<PmCaseRecord>[] = [
    {
      key: 'id',
      header: 'Mã hồ sơ',
      width: '130px',
      render: row => <ShortId value={row.id} label="mã hồ sơ phản ánh" disambiguate={dupIds} />,
    },
    {
      key: 'status',
      header: 'Trạng thái',
      width: '170px',
      sortValue: row => row.status,
      render: row => <StatusPill tone={caseStatusTone(row.status)}>{caseStatusLabel(row.status)}</StatusPill>,
    },
    {
      key: 'reports',
      header: 'Phản ánh',
      width: '110px',
      align: 'right',
      sortValue: row => row.reportIds?.length ?? 0,
      render: row => String(row.reportIds?.length ?? 0),
    },
    {
      key: 'defects',
      header: 'Khiếm khuyết',
      width: '130px',
      align: 'right',
      sortValue: row => row.defectIds?.length ?? 0,
      render: row => String(row.defectIds?.length ?? 0),
    },
    {
      key: 'createdAt',
      header: 'Tiếp nhận',
      width: '170px',
      sortValue: row => row.createdAt,
      render: row => formatDateTime(row.createdAt),
    },
    {
      key: 'action',
      header: 'Chi tiết',
      width: '110px',
      align: 'right',
      render: row => {
        const href = makeHref({caseId: row.id, reportId: undefined, evidenceId: undefined});
        return (
          <a
            href={href}
            className="pmCasesRowLink"
            onClick={onLinkClick(href)}
          >
            Xem hồ sơ
          </a>
        );
      },
    },
  ];

  const hasDetailPanel = Boolean(query.caseId);

  return (
    <section className="pmCasesRoot" aria-label="Hồ sơ phản ánh theo dự án">
      <header className="pmCasesHeader">
        <div>
          <h1 className="pmCasesTitle">Hồ sơ phản ánh dự án</h1>
          <p className="pmCasesSubtitle">
            Danh sách phản ánh đã phân về dự án hiện tại. Hồ sơ chưa gán dự án do Giám sát viên định tuyến.
          </p>
        </div>
        <button
          type="button"
          className="pmCasesLinkBtn"
          onClick={() => setReloadNonce(n => n + 1)}
        >
          Tải lại
        </button>
      </header>

      <div className="pmCasesKpiGrid" role="region" aria-label="Chỉ số hồ sơ phản ánh">
        <div className="pmCasesKpiCard">
          <span className="pmCasesKpiLabel">Tổng hồ sơ (trang hiện tại)</span>
          <span className="pmCasesKpiValue">{kpis.total}</span>
          <span className="pmCasesKpiHint">Thuộc phạm vi dự án đang chọn</span>
        </div>
        <div className="pmCasesKpiCard">
          <span className="pmCasesKpiLabel">Đang xác minh / Chờ xử lý</span>
          <span className="pmCasesKpiValue">{kpis.activeCount}</span>
          <span className="pmCasesKpiHint">Cần PM rà soát minh chứng</span>
        </div>
        <div className="pmCasesKpiCard">
          <span className="pmCasesKpiLabel">Đã liên kết / Kết luận</span>
          <span className="pmCasesKpiValue">{kpis.concludedOrLinked}</span>
          <span className="pmCasesKpiHint">Đã xử lý phân loại</span>
        </div>
        <div className="pmCasesKpiCard">
          <span className="pmCasesKpiLabel">Tổng lượt phản ánh</span>
          <span className="pmCasesKpiValue">{kpis.totalReports}</span>
          <span className="pmCasesKpiHint">Gồm phản ánh gốc và bổ sung</span>
        </div>
      </div>

      <div className="pmCasesFilterBar">
        <nav className="pmCasesStatusLinks" aria-label="Lọc trạng thái hồ sơ">
          {STATUS_FILTER_OPTIONS.map(opt => {
            const active = (query.status ?? undefined) === opt.value;
            const href = makeHref({status: opt.value}, true);
            return (
              <a
                key={opt.label}
                href={href}
                className={`pmCasesChip${active ? ' pmCasesChipActive' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={onLinkClick(href)}
              >
                {opt.label}
              </a>
            );
          })}
        </nav>
        <LockHint
          title="Phạm vi định tuyến hồ sơ chưa gán"
          reason="Định tuyến hồ sơ phản ánh chưa phân về dự án thuộc quyền Giám sát viên (SUP)."
          solution="Liên hệ Giám sát viên phân công hồ sơ về dự án này để PM tiếp nhận và xử lý."
          compact
        />
      </div>

      {listState.error && (
        <div className="pmCasesErrorBanner" role="alert">
          <span>{listState.error.message}</span>
          <button
            type="button"
            className="pmCasesLinkBtn"
            onClick={() => setReloadNonce(n => n + 1)}
          >
            Thử lại
          </button>
        </div>
      )}

      <div className={`pmCasesWorkspace${hasDetailPanel ? ' pmCasesWorkspaceSplit' : ''}`}>
        <div className="pmCasesTableCard">
          {listState.loading ? (
            <LoadingState label="Đang tải danh sách phản ánh của dự án…" />
          ) : !listState.error && rows.length === 0 ? (
            <EmptyState title="Chưa có hồ sơ phản ánh nào trong dự án này.">
              Khi Giám sát viên phân công phản ánh về dự án, hồ sơ sẽ hiển thị tại đây để PM đối chiếu.
            </EmptyState>
          ) : (
            <>
              <DataTable
                rows={rows}
                rowKey={row => row.id}
                columns={columns}
                ariaLabel="Danh sách hồ sơ phản ánh của dự án"
                emptyTitle="Chưa có hồ sơ phản ánh nào trong dự án này."
                onRowClick={row => {
                  navigate(makeHref({caseId: row.id, reportId: undefined, evidenceId: undefined}));
                }}
              />
              {(query.cursor || nextCursor) && (
                <div className="pmCasesPager">
                  {query.cursor && (
                    <a
                      href={makeHref({cursor: undefined})}
                      className="pmCasesLinkBtn"
                      onClick={onLinkClick(makeHref({cursor: undefined}))}
                    >
                      Trang đầu
                    </a>
                  )}
                  {nextCursor && (
                    <a
                      href={makeHref({cursor: nextCursor})}
                      className="pmCasesLinkBtn"
                      onClick={onLinkClick(makeHref({cursor: nextCursor}))}
                    >
                      Trang tiếp
                    </a>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {hasDetailPanel && (
          <aside className="pmCaseDetailCard" aria-label="Chi tiết hồ sơ phản ánh">
            <div className="pmCaseDetailHeader">
              <div>
                <h2 className="pmCaseDetailTitle">Chi tiết hồ sơ phản ánh</h2>
                {detailState.data && (
                  <ShortId value={detailState.data.id} label="mã hồ sơ" />
                )}
              </div>
              <a
                href={makeHref({caseId: undefined, reportId: undefined, evidenceId: undefined})}
                className="pmCasesLinkBtn"
                onClick={onLinkClick(makeHref({caseId: undefined, reportId: undefined, evidenceId: undefined}))}
              >
                Đóng
              </a>
            </div>

            {detailState.loading && <LoadingState label="Đang tải chi tiết hồ sơ…" />}

            {detailState.error && (
              <div className="pmCasesErrorBanner" role="alert">
                <span>{detailState.error.message}</span>
              </div>
            )}

            {detailState.data && (
              <>
                <div className="pmCaseMetaGrid">
                  <div className="pmCaseMetaItem">
                    <span className="pmCaseMetaLabel">Trạng thái</span>
                    <StatusPill tone={caseStatusTone(detailState.data.status)}>
                      {caseStatusLabel(detailState.data.status)}
                    </StatusPill>
                  </div>
                  <div className="pmCaseMetaItem">
                    <span className="pmCaseMetaLabel">Thời điểm tiếp nhận</span>
                    <span className="pmCaseMetaValue">{formatDateTime(detailState.data.createdAt)}</span>
                  </div>
                  <div className="pmCaseMetaItem">
                    <span className="pmCaseMetaLabel">Số phản ánh</span>
                    <span className="pmCaseMetaValue">{detailState.data.reportIds?.length ?? 0}</span>
                  </div>
                  <div className="pmCaseMetaItem">
                    <span className="pmCaseMetaLabel">Khiếm khuyết liên quan</span>
                    <span className="pmCaseMetaValue">{detailState.data.defectIds?.length ?? 0}</span>
                  </div>
                </div>

                {detailState.data.conclusion && (
                  <div className="pmCaseConclusionBox" aria-label="Kết luận hồ sơ hiện tại">
                    <div className="pmCaseConclusionHead">
                      <strong>{conclusionOutcomeLabel(detailState.data.conclusion.outcome)}</strong>
                      <span>{formatDateTime(detailState.data.conclusion.concludedAt)}</span>
                    </div>
                    <p className="pmCaseConclusionReason">{detailState.data.conclusion.reason}</p>
                  </div>
                )}

                <CasePmActions
                  key={detailState.data.id}
                  caseRecord={detailState.data}
                  reports={reportsState.data ?? []}
                  projectCases={rows}
                  onRefreshCase={refreshActiveCase}
                  onOpenCase={nextCaseId => {
                    navigate(makeHref({caseId: nextCaseId, reportId: undefined, evidenceId: undefined}));
                  }}
                />

                <h3 className="pmCaseSectionTitle">Phản ánh & Minh chứng</h3>
                {reportsState.loading && <LoadingState label="Đang tải danh sách phản ánh…" />}
                {reportsState.error && (
                  <div className="pmCasesErrorBanner" role="alert">
                    <span>{reportsState.error.message}</span>
                  </div>
                )}
                {reportsState.data && reportsState.data.length === 0 && (
                  <EmptyState title="Hồ sơ chưa có phản ánh chi tiết." />
                )}
                {reportsState.data?.map(report => {
                  const allPhotos: PmEvidencePhoto[] = [
                    ...(report.originalEvidence ?? []),
                    ...(report.supplements ?? []).flatMap(s => s.evidence ?? []),
                  ];
                  const matchHref = makeHref({reportId: report.reportId, evidenceId: undefined});
                  const isSelectedReport = verifiedReportId === report.reportId;

                  return (
                    <article key={report.reportId} className="pmReportCard">
                      <div className="pmReportHeader">
                        <strong>{report.reporterDisplayName || 'Người phản ánh'}</strong>
                        <span>{formatDateTime(report.receivedAt)}</span>
                      </div>
                      <p className="pmReportDesc">{report.description || 'Không có mô tả chi tiết.'}</p>

                      <div className="pmReportActions">
                        <a
                          href={matchHref}
                          className="pmCasesRowLink"
                          onClick={onLinkClick(matchHref)}
                        >
                          {isSelectedReport ? 'Đang xem gợi ý vị trí' : 'Xem gợi ý vị trí tuyến'}
                        </a>
                      </div>

                      <ReportMatchingLocationBox
                        key={report.reportId}
                        projectId={scope.projectId}
                        reportId={report.reportId}
                        possibleMatches={isSelectedReport ? extractPossibleMatchItems(matchesState.data) : undefined}
                      />

                      {allPhotos.length > 0 && (
                        <div className="pmEvidenceGrid">
                          {allPhotos.map(photo => {
                            const imgUrl = resolveEvidenceContentUrl(detailState.data!.id, report.reportId, photo);
                            const photoMatchHref = makeHref({
                              reportId: report.reportId,
                              evidenceId: photo.evidenceId,
                            });
                            const hasGps = photo.location?.latitude != null && photo.location?.longitude != null;
                            return (
                              <div key={photo.evidenceId} className="pmEvidenceItem">
                                {imgUrl ? (
                                  <img
                                    src={imgUrl}
                                    alt="Ảnh minh chứng phản ánh"
                                    className="pmEvidenceImg"
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="pmEvidenceImg" aria-label="Không có đường dẫn ảnh hợp lệ" />
                                )}
                                <div className="pmEvidenceMeta">
                                  <span>
                                    {photo.locationSource
                                      ? (LOCATION_SOURCE_LABELS[photo.locationSource.toUpperCase()] ?? 'Nguồn vị trí')
                                      : 'Chưa rõ nguồn vị trí'}
                                  </span>
                                  <span>
                                    {hasGps
                                      ? `${photo.location!.latitude!.toFixed(5)}, ${photo.location!.longitude!.toFixed(5)}`
                                      : 'Chưa có tọa độ GPS'}
                                  </span>
                                  <a
                                    href={photoMatchHref}
                                    className="pmCasesRowLink"
                                    onClick={onLinkClick(photoMatchHref)}
                                  >
                                    Đối chiếu ảnh này
                                  </a>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </article>
                  );
                })}

                {verifiedReportId && (
                  <div className="pmMatchesBox" aria-label="Gợi ý vị trí tuyến">
                    <h3 className="pmCaseSectionTitle" style={{marginTop: 0}}>
                      Gợi ý vị trí tuyến cho phản ánh
                    </h3>
                    {matchesState.loading && <LoadingState label="Đang tải gợi ý vị trí…" />}
                    {matchesState.error && (
                      <div className="pmCasesErrorBanner" role="alert">
                        <span>{matchesState.error.message}</span>
                      </div>
                    )}
                    {matchesState.data && (() => {
                      const items = extractPossibleMatchItems(matchesState.data);
                      if (items.length === 0) {
                        return <EmptyState title="Chưa có đoạn tuyến gợi ý phù hợp." />;
                      }
                      return (
                        <ul className="pmMatchesList">
                          {items.map((item, idx) => (
                            <li key={item.segmentId ?? item.roadSectionId ?? String(idx)} className="pmMatchesItem">
                              <span>
                                <strong>{item.segmentCode || item.roadSectionName || 'Đoạn tuyến'}</strong>
                                {item.reason ? ` · ${item.reason}` : ''}
                              </span>
                              <span>
                                {item.distanceMeters != null ? formatDistance(item.distanceMeters) : 'Chưa rõ khoảng cách'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      );
                    })()}
                  </div>
                )}
              </>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
