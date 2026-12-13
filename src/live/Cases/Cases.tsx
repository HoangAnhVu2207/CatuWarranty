import {lazy, Suspense, useLayoutEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {AlertTriangle, ArrowRight, ImageOff, Layers, MapPinned, MessageSquare, X} from 'lucide-react';
import SegmentedControl from '@/components/arc/segmented-control/segmented-control';
import {pages, request, writeJson} from '../core/http';
import {useResource} from '../core/resource';
import {scrollToTarget} from '../core/scrollToTarget';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {LockHint} from '../shared/LockHint/LockHint';
import {cleanRouteName, duplicatedPrefixes, formatDateTime, formatDistance, statusLabel} from '../core/labels';
import {DataTable, type Column} from '../shared/DataTable/DataTable';
import {workspaceHref} from '../core/navigation';
import {usePreviewConfig} from '../core/preview';
import {useCheckedCommand} from '../core/useCheckedCommand';
import {geometry, type Position} from '../Geometry/geometry.api';
import {
  loadCompanyRoadMap, loadDefectDetail, routingReason, unassigned,
  type CaseRecord, type CaseReport, type EvidenceSource, type Photo,
  type RoutingCandidates, type RoutingDecision, type RoutingReply,
} from './cases.api';
import {EvidenceDialog} from '../../components/EvidenceDialog/EvidenceDialog';
import {RecordPreview} from '../shared/RecordPreview/RecordPreview';
import '../shared/RecordMeta/Records.scss';
import './Cases.scss';

import RouteMap from '../shared/RouteMap/RouteMap';

const caseStatuses: Record<string,string> = {
  UNASSIGNED:'Chưa gán dự án', OPEN:'Đang xác minh', AWAITING_EVIDENCE:'Chờ minh chứng',
  CONCLUDED:'Đã kết luận', LINKED:'Đã liên kết', ASSIGNED:'Đã gán dự án',
};
const caseTone = (status: string) => {
  const s = status.toUpperCase();
  if (s === 'CONCLUDED' || s === 'LINKED') return 'ok';
  if (s === 'UNASSIGNED' || s === 'AWAITING_EVIDENCE') return 'wait';
  return 'neutral';
};
const locationSources: Record<string,string> = {EXIF:'Dữ liệu EXIF', CAPTURE:'Thiết bị lúc chụp', MANUAL:'Người phản ánh nhập'};
const decisions: Record<string,string> = {
  NEEDS_LOCATION_EVIDENCE:'Cần bổ sung vị trí', OUTSIDE_COMPANY_SCOPE:'Ngoài phạm vi công ty',
};
const decisionStates: Record<string,string> = {
  EFFECTIVE:'Có hiệu lực', REVIEW_REQUIRED:'Cần đối chiếu lại', SUPERSEDED:'Đã được thay thế',
};
const methods: Record<string,string> = {FIELD:'Kiểm tra hiện trường', DRONE:'Khảo sát bằng thiết bị bay', EXISTING_EVIDENCE:'Xem minh chứng có sẵn'};
const distance = new Intl.NumberFormat('vi-VN', {maximumFractionDigits:1});
const sameSource = (first:EvidenceSource,second:EvidenceSource) =>
  first.reportId === second.reportId && (first.evidenceId ?? null) === (second.evidenceId ?? null);

export default function Cases({
  project,
  caseId,
  queryString = '',
  onQueryChange,
}: {
  project: string;
  caseId?: string;
  queryString?: string;
  onQueryChange?: (query: string) => void;
}) {
  const [waiting, setWaitingState] = useState(() => new URLSearchParams(queryString).get('scope') === 'unassigned');
  function setWaiting(value: boolean) {
    setWaitingState(value);
    onQueryChange?.(value ? 'scope=unassigned' : '');
  }
  return caseId
    ? <CaseDetail key={caseId} id={caseId} project={project}/>
    : <CaseList project={project} waiting={waiting} setWaiting={setWaiting}/>;
}

function CaseList({project, waiting, setWaiting}: {project:string; waiting:boolean; setWaiting:(value:boolean)=>void}) {
  const query = new URLSearchParams(waiting ? {status:'UNASSIGNED',pageSize:'30'} : {projectId:project,pageSize:'30'});
  const path = '/cases?'+query;
  const state = useResource(path, async signal => {
    const rows = await pages<CaseRecord>(path, signal);
    return rows.filter(row => waiting ? unassigned(row) : row.projectId === project);
  });
  const rows = state.data ?? [];
  const dupIds = useMemo(() => duplicatedPrefixes(rows.map(r => r.id)), [rows]);
  const statusOptions = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row.status, (map.get(row.status) ?? 0) + 1);
    return [...map.entries()].map(([value, count]) => ({
      value, label: caseStatuses[value] ?? statusLabel(value), count,
    }));
  }, [rows]);

  const columns: Column<CaseRecord>[] = [
    {
      key: 'title',
      header: 'Hồ sơ phản ánh',
      mobilePrimary: true,
      render: row => <div className="caseTitleCell">
        <a className="caseTitleLink" href={workspaceHref(project, 'cases/' + row.id)}>
          <MessageSquare size={15} aria-hidden="true"/>
          <span>Hồ sơ phản ánh ({row.reportIds.length} báo cáo)</span>
        </a>
        {row.verificationMethod && <span className="caseMethodMeta">
          {methods[row.verificationMethod] ?? statusLabel(row.verificationMethod)}
        </span>}
      </div>,
    },
    {
      key: 'status',
      header: 'Trạng thái',
      width: '175px',
      sortValue: r => caseStatuses[r.status] ?? r.status,
      render: row => <StatusPill tone={caseTone(row.status)}>{caseStatuses[row.status] ?? statusLabel(row.status)}</StatusPill>,
    },
    {
      key: 'reports',
      header: 'Phản ánh',
      width: '110px',
      align: 'center',
      sortValue: r => r.reportIds.length,
      render: row => <strong>{row.reportIds.length}</strong>,
    },
    {
      key: 'createdAt',
      header: 'Tiếp nhận',
      width: '165px',
      sortValue: r => Date.parse(r.createdAt) || 0,
      render: row => <span className="caseDateCell">{formatDateTime(row.createdAt)}</span>,
    },
    {
      key: 'id',
      header: 'Mã hồ sơ',
      width: '150px',
      mobileMeta: true,
      render: row => <ShortId value={row.id} label="mã hồ sơ" disambiguate={dupIds} compact/>,
    },
  ];

  return <section className="stack cases" data-case-scope={waiting ? 'unassigned' : 'project'}>
    <header className="supFeatureTitle">
      <h1>Phản ánh</h1>
      {state.data && <p>{state.data.length} hồ sơ · {waiting ? 'Chưa gán dự án' : 'Trong dự án'}</p>}
    </header>
    <SegmentedControl
      value={waiting ? 'unassigned' : 'project'}
      onValueChange={v => setWaiting(v === 'unassigned')}
      options={[
        {value: 'project', label: 'Trong dự án'},
        {value: 'unassigned', label: 'Chưa gán dự án'},
      ]}
    />
    <p className="caseScopeHint" role="status">
      {waiting
        ? 'Phạm vi đang xem: Chưa gán dự án — hiển thị phản ánh chưa phân bổ để tiếp nhận vào dự án hiện tại.'
        : 'Phạm vi đang xem: Trong dự án — chỉ hiển thị các hồ sơ phản ánh thuộc dự án đang chọn.'}
    </p>
    <ResourceState state={state} loading="Đang tải hồ sơ phản ánh…"/>
    {state.data?.length === 0 && <EmptyState title={waiting ? 'Chưa có hồ sơ chờ gán dự án.' : 'Chưa có hồ sơ phản ánh trong dự án.'}/>}
    {state.data && state.data.length > 0 && <DataTable
      rows={rows}
      rowKey={r => r.id}
      columns={columns}
      searchPlaceholder="Tìm theo mã hồ sơ, trạng thái…"
      searchText={r => `${r.id} ${caseStatuses[r.status] ?? r.status} ${r.verificationMethod ?? ''}`}
      filterLabel="Trạng thái"
      filterOptions={statusOptions}
      filterMatch={(r, val) => r.status === val}
      defaultSort={{key: 'createdAt', dir: 'desc'}}
      ariaLabel="Danh sách hồ sơ phản ánh"
    />}
  </section>;
}

function CaseDetail({id, project}: {id:string; project:string}) {
  const {capabilities} = usePreviewConfig();
  const root = '/cases/'+encodeURIComponent(id);
  const [recordOverride, setRecord] = useState<CaseRecord>();
  const [historyOverride, setHistory] = useState<RoutingDecision[]>();
  const [notice, setNotice] = useState('');
  const [source, setSource] = useState<EvidenceSource>();
  const [cursors, setCursors] = useState<string[]>([]);
  const [showCompanyMap, setShowCompanyMap] = useState(true);
  const [selectedDefectId, setSelectedDefectId] = useState<string>();
  const candidateHeading = useRef<HTMLHeadingElement>(null);
  const record = useResource(root, signal => request<CaseRecord>(root,{signal}));
  const current = recordOverride ?? record.data;
  const allowed = current?.id === id && (current.projectId === project || unassigned(current));
  const reportsPath = root+'/reports';
  const historyPath = root+'/routing-decisions';
  const reports = useResource(allowed ? reportsPath+'/'+current.version : '', async signal => {
    if (!allowed) return null;
    const rows = await pages<CaseReport>(reportsPath,signal);
    if (rows.some(row => row.caseId !== id || !current.reportIds.includes(row.reportId))) {
      throw Error('Nguồn phản ánh đã thay đổi. Tải lại hồ sơ để đối chiếu.');
    }
    return rows;
  });
  const history = useResource(allowed && !historyOverride ? historyPath : '', signal =>
    allowed && !historyOverride ? pages<RoutingDecision>(historyPath,signal) : Promise.resolve(null));

  const query = new URLSearchParams();
  if (source) query.set('reportId',source.reportId);
  if (source?.evidenceId) query.set('evidenceId',source.evidenceId);
  const cursor = cursors.at(-1);
  if (cursor) query.set('cursor',cursor);
  const candidatesPath = root+'/routing-candidates?'+query;
  const candidateState = useResource(allowed && source ? candidatesPath+'/'+current.version : '', async signal => {
    if (!allowed || !source) return null;
    const result = await request<RoutingCandidates>(candidatesPath,{signal});
    if (result.source.caseId !== id || !sameSource(result.source,source)) {
      throw Error('Kết quả định tuyến không khớp ảnh hoặc phản ánh đã chọn.');
    }
    return result;
  });

  // Extract GPS of selected photo (if any) to display comparison map against centerline
  const selectedGps = useMemo<Position | undefined>(() => {
    if (!source || !reports.data) return undefined;
    const rep = reports.data.find(r => r.reportId === source.reportId);
    if (!rep) return undefined;
    const allPhotos = [...rep.originalEvidence, ...rep.supplements.flatMap(s => s.evidence)];
    const target = source.evidenceId
      ? allPhotos.find(p => p.evidenceId === source.evidenceId)
      : allPhotos.find(p => p.location?.latitude != null && p.location?.longitude != null);
    if (target?.location?.latitude != null && target.location.longitude != null) {
      return [target.location.longitude, target.location.latitude];
    }
    return undefined;
  }, [source, reports.data]);

  const routeGeom = useResource(allowed ? 'case-geom/' + project : '', async signal => {
    if (!allowed) return null;
    try { return await geometry(project, signal); } catch { return null; }
  });

  const companyMap = useResource(allowed ? 'company-road-map' : '', signal =>
    allowed ? loadCompanyRoadMap(signal) : Promise.resolve(null));

  const defectProjectId = current?.projectId ?? project;
  const defectDetail = useResource(
    selectedDefectId && defectProjectId ? `defect:${defectProjectId}:${selectedDefectId}` : '',
    signal => selectedDefectId && defectProjectId
      ? loadDefectDetail(defectProjectId, selectedDefectId, signal)
      : Promise.resolve(null),
  );

  const candidateData = candidateState.data;
  const candidateRows = candidateData && [...candidateData.candidates].sort((left,right)=>
    Number(right.distanceMeters != null)-Number(left.distanceMeters != null));

  // Deduplicate missingReasons that appear on every candidate row so we don't repeat them 7 times
  const sharedCandidateReasons = useMemo(() => {
    if (!candidateRows || candidateRows.length < 2) return [] as string[];
    const first = candidateRows[0].missingReasons;
    return first.filter(reason => candidateRows.every(row => row.missingReasons.includes(reason)));
  }, [candidateRows]);

  const historyRows = historyOverride ?? history.data;
  const companySegments = companyMap.data?.segments ?? [];
  const companyMapLoading = companyMap.data === undefined && !companyMap.error;
  const companyMapForbidden = companyMap.statusCode === 403;
  const mapDataPending = companyMapLoading || (routeGeom.data === undefined && !routeGeom.error);
  const hasMapContent = Boolean(selectedGps || routeGeom.data?.line || companySegments.length > 0);

  const mapHeadingRef = useRef<HTMLHeadingElement>(null);
  const mapToggleRef = useRef<HTMLButtonElement>(null);
  const mapToggleWasFocused = useRef(false);

  const handleMapToggleClick = () => {
    if (companyMapLoading) return;
    if (companyMap.error && !companyMapForbidden) {
      mapToggleWasFocused.current = document.activeElement === mapToggleRef.current;
      companyMap.retry();
      return;
    }
    if (companySegments.length > 0) {
      setShowCompanyMap(v => !v);
    }
  };

  useLayoutEffect(() => {
    if (!mapToggleWasFocused.current || companyMapLoading) return;
    const toggleUnavailable = companyMapForbidden || (!companyMap.error && companySegments.length === 0);
    if (!toggleUnavailable) {
      mapToggleWasFocused.current = document.activeElement === mapToggleRef.current;
      return;
    }
    mapToggleWasFocused.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || active === mapToggleRef.current) {
      mapHeadingRef.current?.focus({preventScroll: true});
    }
  }, [companyMapLoading, companyMapForbidden, companyMap.error, companySegments.length]);

  const cancelJump = useRef<(() => void) | null>(null);
  const [jumpSeq, setJumpSeq] = useState(0);

  useLayoutEffect(() => {
    if (!jumpSeq) return;
    cancelJump.current = scrollToTarget(candidateHeading.current);
    return () => {
      cancelJump.current?.();
      cancelJump.current = null;
    };
  }, [jumpSeq]);

  function choose(value:EvidenceSource) {
    setCursors([]);
    setSource(value);
    setJumpSeq(seq => seq + 1);
  }
  function reload() {
    setRecord(undefined);
    setHistory(undefined);
    setSource(undefined);
    setCursors([]);
    setNotice('');
    record.retry();
    reports.retry();
    history.retry();
  }

  return <section className="stack cases caseDetail">
    <header className="supFeatureTitle">
      <h1>Hồ sơ phản ánh</h1>
      {allowed && <div className="recordFacts">
        <StatusPill tone={caseTone(current.status)}>{caseStatuses[current.status] ?? statusLabel(current.status)}</StatusPill>
        <span>Hồ sơ <ShortId value={id} label="mã hồ sơ"/></span>
        <span>Mở hồ sơ {formatDateTime(current.createdAt)}</span>
        {current.verificationMethod && <span>{methods[current.verificationMethod] ?? statusLabel(current.verificationMethod)}</span>}
      </div>}
    </header>
    {!recordOverride && <ResourceState state={record} loading="Đang tải hồ sơ phản ánh…"/>}
    {current && !allowed && <EmptyState title="Hồ sơ này thuộc dự án khác."/>}
    {notice && <p className="caseNotice" role="status">{notice}</p>}
    {allowed && <div className="caseColumns">
      <div className="stack caseReports">
        {current.defectIds.length > 0 && <section className="recordCard stack caseLinkedDefects">
          <div className="caseDefectHeader">
            <h2>Khiếm khuyết liên kết ({current.defectIds.length})</h2>
            <span className="recordFacts">Chọn mã để xem nhanh chi tiết khiếm khuyết</span>
          </div>
          <div className="caseDefectChips">
            {current.defectIds.map(defectId => (
              <button
                key={defectId}
                type="button"
                className="secondary caseDefectChip"
                aria-pressed={selectedDefectId === defectId}
                onClick={() => setSelectedDefectId(prev => prev === defectId ? undefined : defectId)}
              >
                <AlertTriangle size={14} aria-hidden="true"/>
                <span>{defectId.slice(0, 8)}</span>
              </button>
            ))}
          </div>
          {selectedDefectId && <div className="caseDefectPreview" aria-live="polite">
            <div className="caseDefectPreviewHead">
              <strong>Chi tiết khiếm khuyết <ShortId value={selectedDefectId} label="mã khiếm khuyết" compact/></strong>
              <button type="button" className="secondary caseDefectClose" aria-label="Đóng xem nhanh" onClick={() => setSelectedDefectId(undefined)}>
                <X size={15} aria-hidden="true"/>
              </button>
            </div>
            <ResourceState state={defectDetail} loading="Đang tải chi tiết khiếm khuyết…"/>
            {defectDetail.data && <dl className="caseDefectFacts">
              <div><dt>Loại lỗi</dt><dd>{defectDetail.data.defectTypeName ?? defectDetail.data.defectTypeCode ?? defectDetail.data.type ?? 'Chưa phân loại'}</dd></div>
              {defectDetail.data.severity && <div><dt>Mức độ</dt><dd>{statusLabel(defectDetail.data.severity)}</dd></div>}
              {defectDetail.data.status && <div><dt>Trạng thái</dt><dd>{statusLabel(defectDetail.data.status)}</dd></div>}
              {(defectDetail.data.roadSectionName || defectDetail.data.segmentCode) && (
                <div><dt>Đoạn / Phân đoạn</dt><dd>{[defectDetail.data.roadSectionName, defectDetail.data.segmentCode].filter(Boolean).join(' · ')}</dd></div>
              )}
              {typeof defectDetail.data.chainageMeters === 'number' && (
                <div><dt>Lý trình</dt><dd>{formatDistance(defectDetail.data.chainageMeters)}</dd></div>
              )}
              {defectDetail.data.description && <div className="full"><dt>Mô tả</dt><dd>{defectDetail.data.description}</dd></div>}
            </dl>}
          </div>}
        </section>}
        <ResourceState state={reports} loading="Đang tải các phản ánh…"/>
        {reports.error && <button className="secondary recordLink" type="button" onClick={reload}>Tải lại hồ sơ</button>}
        {reports.data?.length === 0 && <EmptyState title="Chưa có phản ánh trong hồ sơ này."/>}
        {reports.data?.map(report => <article className="recordCard stack" key={report.reportId}>
          <header>
            <h2>{report.reporterDisplayName || 'Người phản ánh'}</h2>
            <span className="recordFacts">Phản ánh <ShortId value={report.reportId} label="mã phản ánh"/></span>
          </header>
          {report.originalEvidence.length === 0 && report.supplements.every(entry => entry.evidence.length === 0) &&
            <RecordPreview kind="field" compact fallbackLabel="Chưa có ảnh phản ánh"/>}
          <p className="caseDescription">{report.description}</p>
          <p className="recordFacts">Tiếp nhận {formatDateTime(report.receivedAt)}</p>
          {report.originalEvidence.length > 0 && <ReportPhotos title="Ảnh gốc" photos={report.originalEvidence} caseId={id} reportId={report.reportId} source={source} choose={choose}/>}
          {report.supplements.map(entry => <section className="caseSupplement" key={entry.id}>
            <header><h3>Bổ sung phản ánh</h3><ShortId value={entry.id} label="mã bổ sung"/></header>
            <p className="caseDescription">{entry.description}</p><p className="recordFacts">Tiếp nhận {formatDateTime(entry.receivedAt)}</p>
            <ReportPhotos title="Ảnh bổ sung" photos={entry.evidence} caseId={id} reportId={report.reportId} source={source} choose={choose}/>
          </section>)}
          <button className="secondary recordLink" type="button" aria-pressed={source?.reportId === report.reportId && !source.evidenceId}
            onClick={()=>choose({reportId:report.reportId})}><MapPinned size={16} aria-hidden="true"/>Xem ứng viên theo phản ánh</button>
        </article>)}
      </div>
      <div className="stack caseRouting">
        <section className="recordCard stack caseCandidates" aria-labelledby="case-candidates-title">
          <h2 id="case-candidates-title" ref={candidateHeading} tabIndex={-1}>Ứng viên định tuyến</h2>
          {!source && <p className="recordFacts">Chọn ảnh hoặc phản ánh bên trái để đối chiếu với tim tuyến.</p>}
          {source && <>
            <div className="recordFacts">
              <span>Phản ánh <ShortId value={source.reportId} label="mã phản ánh đã chọn" compact/></span>
              {source.evidenceId && <span>Ảnh <ShortId value={source.evidenceId} label="mã ảnh đã chọn" compact/></span>}
            </div>
            <ResourceState state={candidateState} loading="Đang đối chiếu với tim tuyến…"/>
          </>}
          <div aria-live="polite">
            {candidateData?.missingReasons.map(reason => <p className="recordFacts" key={reason}>{routingReason(reason)}</p>)}
            {sharedCandidateReasons.length > 0 && <div className="caseSharedNote">
              {sharedCandidateReasons.map(reason => <p key={reason}>{routingReason(reason)}</p>)}
            </div>}
          </div>
          {candidateData?.candidates.length === 0 && <EmptyState title="Chưa có ứng viên định tuyến."/>}
          {candidateRows?.map(row => {
            const ownReasons = row.missingReasons.filter(r => !sharedCandidateReasons.includes(r));
            const routeTitle = cleanRouteName(row.route.roadSectionName ?? row.route.roadSectionCode ?? 'Đoạn tuyến');
            return <div className="caseCandidate" key={row.route.routeVersionId}>
              <div className="caseCandidateHead">
                <h3>{routeTitle}</h3>
                <strong className="caseDistancePill">
                  {typeof row.distanceMeters === 'number' ? formatDistance(row.distanceMeters) + ' tới tim tuyến' : 'Chưa có khoảng cách'}
                </strong>
              </div>
              <p className="recordFacts">{row.route.projectName} · Phiên bản {row.route.versionNo}</p>
              <div className="recordFacts">
                <span>Đoạn <ShortId value={row.route.roadSectionId} label="mã đoạn" compact/></span>
                <span>Phiên bản <ShortId value={row.route.routeVersionId} label="mã phiên bản tuyến" compact/></span>
              </div>
              <p className="recordFacts">{row.responsibility === 'MATCHED' ? 'Đã đối chiếu trách nhiệm' : 'Chưa xác định trách nhiệm'}</p>
              {ownReasons.map(reason => <p className="recordFacts" key={reason}>{routingReason(reason)}</p>)}
            </div>;
          })}
          {(cursor || candidateData?.nextCursor) && <nav className="recordActions" aria-label="Trang ứng viên">
            <button className="secondary" disabled={!cursor} onClick={()=>setCursors(previous=>previous.slice(0,-1))}>Trang trước</button>
            <button className="secondary" disabled={!candidateData?.nextCursor} onClick={()=>{
              if (candidateData?.nextCursor) setCursors(previous=>[...previous,candidateData.nextCursor!]);
            }}>Trang sau</button>
          </nav>}
        </section>
        <section className="recordCard stack caseMapCard" aria-labelledby="case-map-title">
          <div className="caseMapHeader">
            <h2 id="case-map-title" ref={mapHeadingRef} tabIndex={-1}>Bản đồ vị trí &amp; mạng tuyến công ty</h2>
          </div>
          <div className="caseMapControls">
            {companyMapForbidden ? (
              <span className="recordFacts" role="status">Không có quyền xem lớp mạng tuyến công ty.</span>
            ) : (
              <button
                ref={mapToggleRef}
                type="button"
                className="secondary caseMapToggle"
                aria-busy={companyMapLoading || undefined}
                aria-disabled={companyMapLoading || undefined}
                aria-pressed={!companyMapLoading && !companyMap.error && companySegments.length > 0 ? showCompanyMap : undefined}
                disabled={!companyMapLoading && !companyMap.error && companySegments.length === 0}
                onFocus={() => { mapToggleWasFocused.current = true; }}
                onBlur={event => {
                  if (companyMapLoading || event.relatedTarget !== null) {
                    mapToggleWasFocused.current = false;
                  }
                }}
                onClick={handleMapToggleClick}
              >
                <Layers size={14} aria-hidden="true"/>
                <span>
                  {companyMapLoading
                    ? 'Đang tải tuyến…'
                    : companyMap.error
                      ? 'Thử tải lại'
                      : companySegments.length > 0
                        ? `Mạng tuyến (${companySegments.length})`
                        : 'Chưa có dữ liệu mạng tuyến'}
                </span>
              </button>
            )}
          </div>
          <p className="recordFacts caseMapGps">
            {selectedGps
              ? `GPS ảnh: ${selectedGps[1].toFixed(6)}, ${selectedGps[0].toFixed(6)}`
              : source?.evidenceId
                ? 'Ảnh đang chọn chưa có tọa độ GPS để ghim lên bản đồ.'
                : source
                  ? 'Phản ánh đang chọn chưa có ảnh chứa tọa độ GPS để ghim lên bản đồ.'
                  : 'Chọn một ảnh bên trái để ghim tọa độ GPS lên bản đồ.'}
          </p>
          {companyMap.error && !companyMapForbidden && (
            <p className="recordFacts" role="status">Không tải được lớp mạng tuyến công ty.</p>
          )}
          {hasMapContent ? (
            <div className="caseMapViewport">
              <Suspense fallback={<p className="recordFacts">Đang tải bản đồ…</p>}>
                <RouteMap
                  project={project}
                  line={routeGeom.data?.line}
                  segments={showCompanyMap ? companySegments : []}
                  position={selectedGps}
                />
              </Suspense>
            </div>
          ) : mapDataPending ? (
            <p className="recordFacts">Đang tải dữ liệu bản đồ…</p>
          ) : !companyMap.error || companyMapForbidden ? (
            <p className="recordFacts">Chưa có tọa độ GPS ảnh hoặc dữ liệu tuyến để hiển thị bản đồ.</p>
          ) : null}
        </section>
        {unassigned(current) && (capabilities.decideCase ? <CaseActions
          record={current} project={project} root={root} candidates={candidateData?.source.caseVersion === current.version ? candidateData : undefined}
          onStale={reload} onSaved={(updated, rows, message)=>{setRecord(updated);setHistory(rows);setNotice(message);}}/>
          : <LockHint compact
              title="Gán dự án & Điều phối phản ánh đang khóa"
              reason="Phiên hiện tại đang ở chế độ chỉ đọc nên không thể thực hiện triage hoặc ghi nhận quyết định định tuyến."
              solution="Chạy môi trường cho phép ghi (không dùng --read-only) để điều phối phản ánh chưa gán dự án."
            />)}
        <section className="recordCard stack caseHistory" aria-labelledby="case-history-title">
          <h2 id="case-history-title">Lịch sử định tuyến</h2>
          {!historyOverride && <ResourceState state={history} loading="Đang tải lịch sử định tuyến…"/>}
          {current.routingSource && <p>Ghi nguồn khi gán dự án · {formatDateTime(current.routingSource.recordedAt)}</p>}
          {historyRows?.length === 0 && <EmptyState title="Chưa có quyết định định tuyến."/>}
          {historyRows?.map(row => <div className="caseCandidate" key={row.decisionId}>
            <h3>{decisions[row.outcome] ?? statusLabel(row.outcome)}</h3>
            <p>{row.reason}</p>
            <p className="recordFacts">{formatDateTime(row.decidedAt)} · {decisionStates[row.state] ?? statusLabel(row.state)}</p>
            <div className="recordFacts">
              <span>Quyết định <ShortId value={row.decisionId} label="mã quyết định" compact/></span>
              <span>Phản ánh <ShortId value={row.reportId} label="mã phản ánh" compact/></span>
              {row.evidenceId && <span>Ảnh <ShortId value={row.evidenceId} label="mã ảnh" compact/></span>}
            </div>
          </div>)}
        </section>
      </div>
    </div>}
  </section>;
}

function ReportPhotos({title, photos, caseId, reportId, source, choose}: {
  title:string; photos:Photo[]; caseId:string; reportId:string; source?:EvidenceSource; choose:(source:EvidenceSource)=>void;
}) {
  return <section className="casePhotoGroup">
    <h3>{title}</h3>
    {photos.length === 0 && <p className="recordFacts">Chưa có ảnh.</p>}
    <div className="recordPhotos">{photos.map(photo => <CasePhoto key={photo.evidenceId} title={title} photo={photo}
      path={'/api/v1/cases/'+caseId+'/reports/'+reportId+'/evidence/'+photo.evidenceId+'/content'}
      active={source?.reportId === reportId && source.evidenceId === photo.evidenceId}
      choose={()=>choose({reportId,evidenceId:photo.evidenceId})}/>)}</div>
  </section>;
}

function CasePhoto({title, photo, path, active, choose}: {title:string; photo:Photo; path:string; active:boolean; choose:()=>void}) {
  const [opened, setOpened] = useState(false);
  const [failed, setFailed] = useState(false);
  const [largeFailed, setLargeFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const coordinates = photo.location;
  const validPath = photo.contentPath === path;
  return <figure className="casePhoto">
    {validPath && !failed
      ? <button type="button" className="caseImageButton" aria-label={'Mở '+title.toLowerCase()} onClick={()=>{setLargeFailed(false);setOpened(true);}}>
          <RecordPreview key={attempt} kind="field" compact src={path} onImageError={()=>setFailed(true)}/>
        </button>
      : <div className="caseImageFallback">
          <ImageOff size={21} aria-hidden="true"/><span>{validPath ? 'Chưa tải được ảnh' : 'Chưa có đường dẫn ảnh cho phản ánh này'}</span>
          {validPath && <button className="secondary" type="button" onClick={()=>{setAttempt(value=>value+1);setFailed(false);}}>Tải lại ảnh</button>}
        </div>}
    <figcaption>
      <span>{photo.capturedAt ? 'Chụp '+formatDateTime(photo.capturedAt) : 'Chưa có giờ chụp'}</span>
      {coordinates?.latitude != null && coordinates.longitude != null
        ? <span>GPS {coordinates.latitude}, {coordinates.longitude}{coordinates.accuracyMeters != null && ' · ±'+distance.format(coordinates.accuracyMeters)+' m'}</span>
        : <span>Chưa có GPS ảnh</span>}
      {photo.locationSource && locationSources[photo.locationSource] && <span>Nguồn GPS · {locationSources[photo.locationSource]}</span>}
    </figcaption>
    <button type="button" className="secondary" aria-pressed={active} onClick={choose}>Đối chiếu theo ảnh</button>
    {opened && <EvidenceDialog title={title} subtitle={photo.capturedAt ? formatDateTime(photo.capturedAt) : undefined} onClose={()=>setOpened(false)}>
      {largeFailed ? <EmptyState title="Chưa tải được ảnh."><button className="secondary" onClick={()=>setLargeFailed(false)}>Tải lại ảnh</button></EmptyState>
        : <img src={path} alt={title} onError={()=>setLargeFailed(true)}/>}
    </EvidenceDialog>}
  </figure>;
}

type CaseCommand = {
  action:'triage' | 'routing-decisions';
  outcome?: 'NEEDS_LOCATION_EVIDENCE' | 'OUTSIDE_COMPANY_SCOPE';
  version:string;
  body:string;
  method?:string;
};
type CaseAction =
  | {kind:'triage'}
  | {kind:'routing-decisions'; outcome:'NEEDS_LOCATION_EVIDENCE' | 'OUTSIDE_COMPANY_SCOPE'; evaluation:RoutingCandidates};

function CaseActions({record, project, root, candidates, onStale, onSaved}: {
  record:CaseRecord; project:string; root:string; candidates?:RoutingCandidates; onStale:()=>void;
  onSaved:(updated:CaseRecord, rows:RoutingDecision[], message:string)=>void;
}) {
  const [choosing, setChoosing] = useState<CaseAction>();
  const command = useCheckedCommand(
    (input:CaseCommand,key) => writeJson<CaseRecord | RoutingReply>(root+'/'+input.action,'POST',input.body,key,input.version),
    async (receipt,input) => {
      const [updated, rows] = await Promise.all([
        request<CaseRecord>(root),
        pages<RoutingDecision>(root+'/routing-decisions',AbortSignal.timeout(20_000)),
      ]);
      const triage = input.action === 'triage';
      const verified = triage
        ? updated.projectId === project && updated.verificationMethod === input.method
        : 'decision' in receipt && rows.some(row => row.decisionId === receipt.decision.decisionId);
      if (updated.id !== record.id || !verified) throw Error('Chưa đọc được kết quả điều phối của hồ sơ.');
      const message = triage
        ? 'Đã gán hồ sơ cho dự án đang chọn.'
        : input.outcome === 'OUTSIDE_COMPANY_SCOPE'
          ? 'Đã ghi nhận hồ sơ nằm ngoài phạm vi công ty.'
          : 'Đã ghi nhận yêu cầu bổ sung vị trí hoặc ảnh.';
      return {updated,rows,message};
    },
    ({updated,rows,message}) => {setChoosing(undefined);onSaved(updated,rows,message);},
  );
  const {status} = command;
  const locked = status.busy || status.unresolved || status.stale;
  function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!choosing || locked) return;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get('reason') ?? '').trim();
    if (!reason) return;
    if (choosing.kind === 'triage') {
      const method = String(fields.get('method'));
      void command.execute({action:choosing.kind, version:record.version, method, body:JSON.stringify({projectId:project,verificationMethod:method,reason})});
    } else {
      const {source,evaluationVersion} = choosing.evaluation;
      const payload: Record<string, unknown> = {
        outcome: choosing.outcome,
        reason,
        reportId: source.reportId,
        evidenceId: source.evidenceId,
        routingEvaluationVersion: evaluationVersion,
      };
      if (choosing.outcome === 'OUTSIDE_COMPANY_SCOPE') {
        payload.verifiedAgainstCompanySources = true;
      }
      void command.execute({
        action: choosing.kind,
        outcome: choosing.outcome,
        version: source.caseVersion,
        body: JSON.stringify(payload),
      });
    }
  }
  return <section className="recordCard stack caseCommands">
    <h2>Điều phối hồ sơ</h2>
    {!choosing && <div className="recordActions">
      <button className="primary" type="button" onClick={()=>setChoosing({kind:'triage'})}>Gán vào dự án đang chọn</button>
      {candidates && <>
        <button className="secondary" type="button" onClick={()=>setChoosing({kind:'routing-decisions', outcome:'NEEDS_LOCATION_EVIDENCE', evaluation:candidates})}>
          Cần bổ sung vị trí
        </button>
        <button className="secondary" type="button" onClick={()=>setChoosing({kind:'routing-decisions', outcome:'OUTSIDE_COMPANY_SCOPE', evaluation:candidates})}>
          Ngoài phạm vi công ty
        </button>
      </>}
    </div>}
    {!choosing && !candidates && <p className="recordFacts">Chọn một ảnh hoặc phản ánh bên trái để mở 2 quyết định định tuyến (Cần bổ sung vị trí / Ngoài phạm vi công ty).</p>}
    {choosing && <form className="stack" onSubmit={save}>
      <h3>
        {choosing.kind === 'triage'
          ? 'Gán vào dự án đang chọn'
          : choosing.outcome === 'OUTSIDE_COMPANY_SCOPE'
            ? 'Ghi nhận ngoài phạm vi công ty'
            : 'Ghi nhận cần bổ sung vị trí'}
      </h3>
      <fieldset disabled={locked}>
        {choosing.kind === 'triage' && <label><span>Cách xác minh</span>
          <select name="method" required defaultValue=""><option value="" disabled>Chọn cách xác minh</option>
            {Object.entries(methods).map(([value,label])=><option value={value} key={value}>{label}</option>)}
          </select>
        </label>}
        {choosing.kind === 'routing-decisions' && <p className="recordFacts">
          <span>Phản ánh <ShortId value={choosing.evaluation.source.reportId} label="mã phản ánh của quyết định" compact/></span>
          {choosing.evaluation.source.evidenceId && <span>Ảnh <ShortId value={choosing.evaluation.source.evidenceId} label="mã ảnh của quyết định" compact/></span>}
        </p>}
        {choosing.kind === 'routing-decisions' && choosing.outcome === 'OUTSIDE_COMPANY_SCOPE' && (
          <label className="caseConfirmCheck">
            <input type="checkbox" name="verifiedSources" required/>
            <span>Tôi xác nhận đã đối chiếu tọa độ phản ánh với bản đồ mạng tuyến công ty và hồ sơ phạm vi liên quan.</span>
          </label>
        )}
        <label>Lý do<textarea name="reason" maxLength={choosing.kind === 'triage' ? 1000 : 2000} required rows={3}/></label>
      </fieldset>
      {status.error && <p role="alert">{status.error}</p>}
      <div className="recordActions">
        {status.unresolved ? <button type="button" className="secondary" onClick={()=>void command.execute()}>Kiểm tra lại kết quả</button>
          : status.stale ? <button type="button" className="secondary" onClick={onStale}>Tải bản mới</button>
          : <button className="primary" disabled={status.busy}>{status.busy ? 'Đang lưu…' : 'Xác nhận'}</button>}
        {!locked && <button className="secondary" type="button" onClick={()=>{command.reset();setChoosing(undefined);}}>Hủy</button>}
      </div>
    </form>}
  </section>;
}
