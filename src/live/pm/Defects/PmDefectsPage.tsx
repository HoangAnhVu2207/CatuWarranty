import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  GitBranch,
  Globe,
  RefreshCw,
  Search,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import {
  duplicatedPrefixes,
  formatDateTime,
  formatDistance,
  reasonLabel,
} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {DataTable, type Column} from '../../shared/DataTable/DataTable';
import {KpiCard, KpiStrip} from '../../shared/KpiCard/KpiCard';
import {PageHeader} from '../../shared/PageHeader/PageHeader';
import {
  formatShortId,
  ReadOnlyBanner,
  ShortId,
  StatusPill,
} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {TabBar, type TabItem} from '../../shared/TabBar/TabBar';
import {
  useProjectAiDetections,
  useProjectAllSegments,
  useProjectFieldObservations,
  useProjectFieldTasks,
  useProjectReports,
  useProjectRouteVersions,
} from '../shared/useProjectOptions';
import {usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {
  CANDIDATE_DECISION_OPTIONS,
  CANDIDATE_SOURCE_KIND_OPTIONS,
  DEFECT_CAUSE_OPTIONS,
  DEFECT_SEVERITY_OPTIONS,
  DEFECT_STATUS_OPTIONS,
  DEFECT_TYPE_OPTIONS,
  VERIFICATION_DECISION_OPTIONS,
  VERIFICATION_METHOD_OPTIONS,
  assessDefectCommand,
  candidateDecisionLabel,
  candidateDecisionTone,
  candidateSourceKindLabel,
  decideCandidateCommand,
  defectCauseLabel,
  defectSeverityLabel,
  defectSeverityTone,
  defectStatusLabel,
  defectStatusTone,
  defectTypeLabel,
  evidenceKindLabel,
  locationStatusLabel,
  publicationStatusLabel,
  publishDefectCommand,
  readCandidateDecisionDetail,
  readCandidates,
  readCurrentCandidateDecision,
  readDefectDetail,
  readDefectSources,
  readDefectsPage,
  sourceDecisionStatusLabel,
  verifyDefectCommand,
  withdrawPublicationCommand,
  type CandidateDecisionKind,
  type CandidateDecisionResponseDto,
  type CandidateMatchItemDto,
  type CandidateSourceKind,
  type DefectSeverityCode,
  type DefectStatusCode,
  type DefectVerificationDecision,
  type DefectVerificationMethod,
  type DefectViewDto,
  type PublicPublicationDto,
} from './defects.api';
import './PmDefectsPage.scss';

type DefectsTab = 'defects' | 'candidates';
type DefectActionKind = 'assess' | 'verify' | 'publish' | 'withdraw';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_REGEX = /^[0-9a-f]{64}$/i;

function parseUuidList(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map(item => item.trim())
    .filter(Boolean);
}

export interface PmDefectsPageProps {
  projectId: string;
  projectName?: string;
}

export function PmDefectsPage({projectId, projectName}: PmDefectsPageProps) {
  const {capabilities} = usePreviewConfig();
  const canManage = Boolean(capabilities.manageDefectsAndCandidates);

  const [activeTab, setActiveTab] = useState<DefectsTab>('defects');

  // --- Tab 1: Defects list & detail state ---
  const [statusFilter, setStatusFilter] = useState<'' | DefectStatusCode>('');
  const [typeFilter, setTypeFilter] = useState('');
  const [cursor, setCursor] = useState('');
  const [selectedDefectId, setSelectedDefectId] = useState('');
  const [defectAction, setDefectAction] = useState<DefectActionKind | null>(null);
  const [defectValidation, setDefectValidation] = useState('');
  const [defectNotice, setDefectNotice] = useState('');
  const [lastPublication, setLastPublication] = useState<PublicPublicationDto | null>(null);

  // Assessment form state
  const [assessTypeCode, setAssessTypeCode] = useState('POTHOLE');
  const [assessCauseCode, setAssessCauseCode] = useState('');
  const [assessSeverity, setAssessSeverity] = useState<DefectSeverityCode>('MEDIUM');
  const [assessReason, setAssessReason] = useState('');
  const [assessSelectedEvidence, setAssessSelectedEvidence] = useState<string[]>([]);
  const [assessManualEvidence, setAssessManualEvidence] = useState('');

  // Verification form state
  const [verifyDecision, setVerifyDecision] = useState<DefectVerificationDecision>('CONFIRM');
  const [verifyMethod, setVerifyMethod] = useState<DefectVerificationMethod>('EXISTING_EVIDENCE');
  const [verifyReason, setVerifyReason] = useState('');
  const [verifySelectedEvidence, setVerifySelectedEvidence] = useState<string[]>([]);
  const [verifyManualEvidence, setVerifyManualEvidence] = useState('');
  const [verifyFieldTaskId, setVerifyFieldTaskId] = useState('');
  const [verifyFieldSubmissionId, setVerifyFieldSubmissionId] = useState('');
  const [verifyFieldContentHash, setVerifyFieldContentHash] = useState('');

  // Withdraw publication form state
  const [withdrawPublicId, setWithdrawPublicId] = useState('');

  // --- Tab 2: Candidates & Decisions state ---
  const [lookupSourceKind, setLookupSourceKind] = useState<CandidateSourceKind>('REPORT');
  const [lookupSourceId, setLookupSourceId] = useState('');
  const [lookupExpand, setLookupExpand] = useState(false);
  const [submittedLookup, setSubmittedLookup] = useState<{
    sourceKind: CandidateSourceKind;
    sourceId: string;
    expand: boolean;
  } | null>(null);
  const [decisionSearchDraft, setDecisionSearchDraft] = useState('');
  const [inspectedDecisionId, setInspectedDecisionId] = useState('');

  // Candidate Decision form state
  const [candDecision, setCandDecision] = useState<CandidateDecisionKind>('KEEP_NEW');
  const [candSourceVersion, setCandSourceVersion] = useState('');
  const [candGeometryVersion, setCandGeometryVersion] = useState('');
  const [candTargetDefectId, setCandTargetDefectId] = useState('');
  const [candTargetVersion, setCandTargetVersion] = useState('');
  const [candTypeCode, setCandTypeCode] = useState('POTHOLE');
  const [candCauseCode, setCandCauseCode] = useState('');
  const [candSeverity, setCandSeverity] = useState<DefectSeverityCode>('MEDIUM');
  const [candRouteVersionId, setCandRouteVersionId] = useState('');
  const [candSegmentId, setCandSegmentId] = useState('');
  const [candReason, setCandReason] = useState('');
  const [candSupersede, setCandSupersede] = useState(false);
  const [candSupersedesId, setCandSupersedesId] = useState('');
  const [candPrevVersion, setCandPrevVersion] = useState('');
  const [candValidation, setCandValidation] = useState('');
  const [candNotice, setCandNotice] = useState('');

  const pid = projectId.trim();

  // Reset project-scoped selections when switching projects
  useEffect(() => {
    setSelectedDefectId('');
    setDefectAction(null);
    setLastPublication(null);
    setCursor('');
    setSubmittedLookup(null);
    setInspectedDecisionId('');
  }, [pid]);

  // Guarded useResource calls (zero idle HTTP requests!)
  const defectsActive = Boolean(pid) && activeTab === 'defects';
  const defectsRes = useResource(
    defectsActive
      ? `pm-defects:${pid}:${statusFilter}:${typeFilter}:${cursor}`
      : `pm-defects:idle:${pid}`,
    async signal =>
      defectsActive
        ? readDefectsPage(
            pid,
            {
              status: statusFilter || undefined,
              type: typeFilter || undefined,
              cursor: cursor || undefined,
            },
            signal,
          )
        : undefined,
  );

  const detailActive = defectsActive && Boolean(selectedDefectId);
  const defectDetailRes = useResource(
    detailActive
      ? `pm-defect-detail:${pid}:${selectedDefectId}`
      : `pm-defect-detail:idle:${pid}`,
    async signal => (detailActive ? readDefectDetail(pid, selectedDefectId, signal) : undefined),
  );

  const defectSourcesRes = useResource(
    detailActive
      ? `pm-defect-sources:${pid}:${selectedDefectId}`
      : `pm-defect-sources:idle:${pid}`,
    async signal => (detailActive ? readDefectSources(pid, selectedDefectId, {}, signal) : undefined),
  );

  const candActive = Boolean(pid) && activeTab === 'candidates' && Boolean(submittedLookup);
  const candidatesRes = useResource(
    candActive && submittedLookup
      ? `pm-candidates:${pid}:${submittedLookup.sourceKind}:${submittedLookup.sourceId}:${submittedLookup.expand}`
      : `pm-candidates:idle:${pid}`,
    async signal =>
      candActive && submittedLookup ? readCandidates(pid, submittedLookup, signal) : undefined,
  );

  const currentDecisionRes = useResource(
    candActive && submittedLookup
      ? `pm-cand-current:${pid}:${submittedLookup.sourceKind}:${submittedLookup.sourceId}`
      : `pm-cand-current:idle:${pid}`,
    async signal =>
      candActive && submittedLookup
        ? readCurrentCandidateDecision(
            pid,
            {sourceKind: submittedLookup.sourceKind, sourceId: submittedLookup.sourceId},
            signal,
          )
        : undefined,
  );

  const decisionDetailActive =
    Boolean(pid) && activeTab === 'candidates' && Boolean(inspectedDecisionId);
  const decisionDetailRes = useResource(
    decisionDetailActive
      ? `pm-cand-decision:${pid}:${inspectedDecisionId}`
      : `pm-cand-decision:idle:${pid}`,
    async signal =>
      decisionDetailActive
        ? readCandidateDecisionDetail(pid, inspectedDecisionId, signal)
        : undefined,
  );

  const selectedDefect = defectDetailRes.data;

  // Populate assessment defaults when a new defect is selected (never overwrite during conflict retry)
  useEffect(() => {
    if (!selectedDefect) return;
    if (selectedDefect.defectTypeCode) setAssessTypeCode(selectedDefect.defectTypeCode);
    setAssessCauseCode(selectedDefect.causeCategoryCode ?? '');
    const sev = (selectedDefect.severity ?? '').toUpperCase();
    if (sev === 'LOW' || sev === 'MEDIUM' || sev === 'HIGH' || sev === 'CRITICAL') {
      setAssessSeverity(sev);
    }
  }, [selectedDefect?.id]);

  // Populate candidate sourceVersion / geometryVersion from lookup results
  useEffect(() => {
    const page = candidatesRes.data;
    if (!page) return;
    if (page.source?.version) setCandSourceVersion(page.source.version);
    if (page.geometryVersion) setCandGeometryVersion(page.geometryVersion);
  }, [candidatesRes.data]);

  // Pre-fill supersede fields if current source already has a decision
  useEffect(() => {
    const cur = currentDecisionRes.data;
    if (!cur?.decisionId) return;
    setCandSupersedesId(cur.decisionId);
    if (cur.version) setCandPrevVersion(cur.version);
  }, [currentDecisionRes.data]);

  // Commands
  const defectCommand = usePmCommand<DefectViewDto | PublicPublicationDto>(
    result => {
      setDefectValidation('');
      if (defectAction === 'publish' || defectAction === 'withdraw') {
        const pub = result as PublicPublicationDto;
        if (pub && typeof pub === 'object' && 'publicId' in pub) {
          setLastPublication(pub);
          setWithdrawPublicId(pub.publicId);
        }
        setDefectNotice(
          defectAction === 'publish'
            ? 'Đã công bố khiếm khuyết lên kênh công khai.'
            : 'Đã thu hồi bản công bố khiếm khuyết.',
        );
      } else if (defectAction === 'assess') {
        setDefectNotice('Đã lưu đánh giá khiếm khuyết.');
        setAssessReason('');
      } else if (defectAction === 'verify') {
        setDefectNotice('Đã ghi nhận quyết định xác minh khiếm khuyết.');
        setVerifyReason('');
      }
      setDefectAction(null);
      defectDetailRes.retry();
      defectsRes.retry();
    },
    () => {
      // Conflict (409/412): preserve all user form inputs and reload latest defect version.
      defectDetailRes.retry();
      defectsRes.retry();
    },
  );

  const candidateCommand = usePmCommand<CandidateDecisionResponseDto>(
    created => {
      setCandValidation('');
      setCandNotice('Đã lưu quyết định cho ứng viên nguồn.');
      setCandReason('');
      if (created?.id) {
        setInspectedDecisionId(created.id);
      }
      currentDecisionRes.retry();
      candidatesRes.retry();
    },
    () => {
      // Conflict (409/412): preserve inputs and refresh candidate/decision versions.
      currentDecisionRes.retry();
      candidatesRes.retry();
    },
  );

  const defects = defectsRes.data?.items ?? [];
  const nextCursor = defectsRes.data?.nextCursor ?? null;
  const dupDefectIds = useMemo(() => duplicatedPrefixes(defects.map(row => row.id)), [defects]);
  const {options: routeVersionOptions, loading: routeVersionsLoading} = useProjectRouteVersions(projectId);
  const {options: reportOptions, loading: reportsLoading} = useProjectReports(projectId);
  const {options: aiDetectionOptions, loading: aiDetectionsLoading} = useProjectAiDetections(projectId);
  const {options: fieldObsOptions, loading: fieldObsLoading} = useProjectFieldObservations(projectId);
  const {options: fieldTaskOptions, loading: fieldTasksLoading} = useProjectFieldTasks(projectId);
  const {options: allSegmentOptions, loading: allSegmentsLoading} = useProjectAllSegments(projectId);

  const defectStats = useMemo(() => {
    let open = 0;
    let verified = 0;
    let highOrCritical = 0;
    for (const row of defects) {
      const st = (row.status ?? '').toUpperCase();
      const sev = (row.severity ?? '').toUpperCase();
      if (st === 'OPEN') open += 1;
      if (st === 'VERIFIED') verified += 1;
      if (sev === 'HIGH' || sev === 'CRITICAL') highOrCritical += 1;
    }
    return {total: defects.length, open, verified, highOrCritical};
  }, [defects]);

  // Extract selectable evidence IDs from GET P/defects/{defectId}/sources
  const availableEvidence = useMemo(() => {
    const page = defectSourcesRes.data;
    if (!page) return [] as Array<{id: string; kind: string; capturedAt?: string | null}>;
    const seen = new Set<string>();
    const list: Array<{id: string; kind: string; capturedAt?: string | null}> = [];
    const pushItem = (rawId?: string | null, kind?: string | null, capturedAt?: string | null) => {
      const id = (rawId ?? '').trim();
      if (!id || seen.has(id.toLowerCase())) return;
      seen.add(id.toLowerCase());
      list.push({id, kind: kind ?? '', capturedAt});
    };
    for (const src of page.items) {
      for (const ev of src.evidence ?? []) {
        pushItem(ev.evidenceId ?? ev.fileId, ev.kind, ev.capturedAt);
      }
    }
    for (const ev of page.measurementEvidence) {
      pushItem(ev.evidenceId ?? ev.fileId, ev.kind, ev.capturedAt);
    }
    return list;
  }, [defectSourcesRes.data]);

  const defectColumns = useMemo<Column<DefectViewDto>[]>(
    () => [
      {
        key: 'id',
        header: 'Mã khiếm khuyết',
        mobilePrimary: true,
        render: row => (
          <ShortId value={row.id} label="mã khiếm khuyết" disambiguate={dupDefectIds} compact />
        ),
      },
      {
        key: 'type',
        header: 'Loại khiếm khuyết',
        sortValue: row => defectTypeLabel(row.defectTypeCode),
        render: row => (
          <div className="pmDefectTypeCell">
            <strong>{defectTypeLabel(row.defectTypeCode)}</strong>
            <small>{defectCauseLabel(row.causeCategoryCode)}</small>
          </div>
        ),
      },
      {
        key: 'severity',
        header: 'Mức độ',
        sortValue: row => defectSeverityLabel(row.severity),
        render: row => (
          <StatusPill tone={defectSeverityTone(row.severity)}>
            {defectSeverityLabel(row.severity)}
          </StatusPill>
        ),
      },
      {
        key: 'status',
        header: 'Trạng thái',
        sortValue: row => defectStatusLabel(row.status),
        render: row => (
          <StatusPill tone={defectStatusTone(row.status)}>
            {defectStatusLabel(row.status)}
          </StatusPill>
        ),
      },
      {
        key: 'segment',
        header: 'Đoạn tuyến',
        render: row =>
          row.segmentId ? (
            <ShortId value={row.segmentId} label="mã đoạn tuyến" compact />
          ) : (
            <span className="pmDefectMuted">Chưa gắn đoạn</span>
          ),
      },
      {
        key: 'actions',
        header: 'Thao tác',
        align: 'right',
        render: row => (
          <button
            type="button"
            className={selectedDefectId === row.id ? 'primary pmDefectRowBtn' : 'secondary pmDefectRowBtn'}
            onClick={() => {
              defectCommand.reset();
              setDefectValidation('');
              setDefectNotice('');
              setDefectAction(null);
              setSelectedDefectId(row.id);
            }}
          >
            {selectedDefectId === row.id ? 'Đang xem' : 'Chi tiết'}
          </button>
        ),
      },
    ],
    [dupDefectIds, selectedDefectId, defectCommand],
  );

  const candidateMatches = candidatesRes.data?.items ?? [];
  const dupMatchIds = useMemo(
    () => duplicatedPrefixes(candidateMatches.map(row => row.defectId)),
    [candidateMatches],
  );

  const candidateColumns = useMemo<Column<CandidateMatchItemDto>[]>(
    () => [
      {
        key: 'defectId',
        header: 'Khiếm khuyết ứng viên',
        mobilePrimary: true,
        render: row => (
          <ShortId value={row.defectId} label="mã khiếm khuyết ứng viên" disambiguate={dupMatchIds} compact />
        ),
      },
      {
        key: 'priority',
        header: 'Ưu tiên',
        sortValue: row => row.priorityGroup,
        render: row => <span className="pmDefectNum">Nhóm {row.priorityGroup}</span>,
      },
      {
        key: 'distance',
        header: 'Khoảng cách',
        sortValue: row => row.distanceMeters ?? Number.POSITIVE_INFINITY,
        render: row => <span className="pmDefectNum">{formatDistance(row.distanceMeters)}</span>,
      },
      {
        key: 'links',
        header: 'Nguồn liên kết',
        sortValue: row => row.historySummary?.sourceLinkCount ?? 0,
        render: row => (
          <span className="pmDefectNum">
            {(row.historySummary?.sourceLinkCount ?? 0).toLocaleString('vi-VN')}
          </span>
        ),
      },
      {
        key: 'reasons',
        header: 'Căn cứ đối chiếu',
        render: row =>
          row.reasonCodes?.length ? (
            <div className="pmDefectReasonTags">
              {row.reasonCodes.map((code, idx) => (
                <span key={`${code}-${idx}`} className="pmDefectTag">
                  {reasonLabel(code)}
                </span>
              ))}
            </div>
          ) : (
            <span className="pmDefectMuted">Không có ghi chú</span>
          ),
      },
      {
        key: 'select',
        header: 'Thao tác',
        align: 'right',
        render: row =>
          canManage ? (
            <button
              type="button"
              className="secondary pmDefectRowBtn"
              onClick={() => {
                setCandDecision('LINK_EXISTING');
                setCandTargetDefectId(row.defectId);
                setCandTargetVersion(row.version);
                setCandNotice('Đã chọn khiếm khuyết đích để liên kết.');
              }}
            >
              Chọn liên kết
            </button>
          ) : null,
      },
    ],
    [dupMatchIds, canManage],
  );

  function toggleEvidence(list: string[], id: string, setter: (next: string[]) => void) {
    if (list.includes(id)) setter(list.filter(item => item !== id));
    else setter([...list, id]);
  }

  function combineEvidenceIds(selected: string[], manual: string): {ids: string[]; error?: string} {
    const manualIds = parseUuidList(manual);
    if (manualIds.some(id => !UUID_REGEX.test(id))) {
      return {ids: [], error: 'Danh sách mã minh chứng nhập tay có định dạng không hợp lệ.'};
    }
    const merged = Array.from(new Set([...selected, ...manualIds]));
    return {ids: merged};
  }

  function handleAssessSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDefect) return;
    setDefectValidation('');
    setDefectNotice('');
    const reason = assessReason.trim();
    if (!reason) {
      setDefectValidation('Vui lòng nhập lý do đánh giá khiếm khuyết.');
      return;
    }
    const ev = combineEvidenceIds(assessSelectedEvidence, assessManualEvidence);
    if (ev.error) {
      setDefectValidation(ev.error);
      return;
    }
    void defectCommand.send(
      assessDefectCommand(
        pid,
        selectedDefect.id,
        {
          defectTypeCode: assessTypeCode,
          causeCategoryCode: assessCauseCode.trim() || null,
          severity: assessSeverity,
          reason,
          evidenceIds: ev.ids,
        },
        selectedDefect.version,
      ),
    );
  }

  function handleVerifySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDefect) return;
    setDefectValidation('');
    setDefectNotice('');
    const reason = verifyReason.trim();
    if (!reason) {
      setDefectValidation('Vui lòng nhập lý do quyết định xác minh.');
      return;
    }
    const ev = combineEvidenceIds(verifySelectedEvidence, verifyManualEvidence);
    if (ev.error) {
      setDefectValidation(ev.error);
      return;
    }
    if (ev.ids.length === 0) {
      setDefectValidation('Cần chọn hoặc nhập ít nhất một minh chứng làm căn cứ xác minh.');
      return;
    }
    if (verifyMethod === 'FIELD') {
      if (!UUID_REGEX.test(verifyFieldTaskId.trim()) || !UUID_REGEX.test(verifyFieldSubmissionId.trim())) {
        setDefectValidation('Cần nhập mã nhiệm vụ hiện trường và mã lượt nộp hợp lệ.');
        return;
      }
      if (!SHA256_REGEX.test(verifyFieldContentHash.trim())) {
        setDefectValidation('Mã băm nội dung lượt nộp phải gồm đúng 64 ký tự hệ thập lục phân.');
        return;
      }
    }
    void defectCommand.send(
      verifyDefectCommand(
        pid,
        selectedDefect.id,
        {
          decision: verifyDecision,
          verificationMethod: verifyMethod,
          evidenceIds: ev.ids,
          reason,
          fieldTaskId: verifyMethod === 'FIELD' ? verifyFieldTaskId.trim() : null,
          fieldSubmissionId: verifyMethod === 'FIELD' ? verifyFieldSubmissionId.trim() : null,
          fieldContentHash:
            verifyMethod === 'FIELD' ? verifyFieldContentHash.trim().toLowerCase() : null,
        },
        selectedDefect.version,
      ),
    );
  }

  function handlePublishSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedDefect) return;
    setDefectValidation('');
    setDefectNotice('');
    void defectCommand.send(publishDefectCommand(pid, selectedDefect.id));
  }

  function handleWithdrawSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setDefectValidation('');
    setDefectNotice('');
    const pubId = withdrawPublicId.trim();
    if (!UUID_REGEX.test(pubId)) {
      setDefectValidation('Vui lòng nhập mã công bố hợp lệ để thu hồi.');
      return;
    }
    void defectCommand.send(withdrawPublicationCommand(pid, pubId));
  }

  function handleCandidateLookupSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCandValidation('');
    setCandNotice('');
    const srcId = lookupSourceId.trim();
    if (!UUID_REGEX.test(srcId)) {
      setCandValidation('Vui lòng nhập mã nguồn hợp lệ để tra cứu ứng viên.');
      return;
    }
    setSubmittedLookup({
      sourceKind: lookupSourceKind,
      sourceId: srcId,
      expand: lookupExpand,
    });
  }

  function handleDecisionDetailSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCandValidation('');
    const decId = decisionSearchDraft.trim();
    if (!UUID_REGEX.test(decId)) {
      setCandValidation('Vui lòng nhập mã quyết định hợp lệ để xem chi tiết.');
      return;
    }
    setInspectedDecisionId(decId);
  }

  function handleCandidateDecisionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCandValidation('');
    setCandNotice('');
    const sourceKind = submittedLookup?.sourceKind ?? lookupSourceKind;
    const sourceId = (submittedLookup?.sourceId ?? lookupSourceId).trim();
    const sourceVersion = candSourceVersion.trim();
    const geometryVersion = candGeometryVersion.trim();
    const reason = candReason.trim();

    if (!UUID_REGEX.test(sourceId)) {
      setCandValidation('Vui lòng nhập mã nguồn hợp lệ.');
      return;
    }
    if (!sourceVersion || !geometryVersion) {
      setCandValidation('Cần có phiên bản nguồn và phiên bản hình học trước khi ra quyết định.');
      return;
    }
    if (!reason) {
      setCandValidation('Vui lòng nhập lý do ra quyết định ứng viên.');
      return;
    }
    if (candDecision === 'LINK_EXISTING') {
      if (!UUID_REGEX.test(candTargetDefectId.trim()) || !candTargetVersion.trim()) {
        setCandValidation('Cần chọn khiếm khuyết đích và phiên bản khi liên kết với khiếm khuyết sẵn có.');
        return;
      }
    }
    if (candDecision === 'KEEP_NEW') {
      if (!UUID_REGEX.test(candRouteVersionId.trim())) {
        setCandValidation('Cần nhập mã phiên bản tuyến hợp lệ khi tạo khiếm khuyết mới.');
        return;
      }
      if (candSegmentId.trim() && !UUID_REGEX.test(candSegmentId.trim())) {
        setCandValidation('Mã đoạn tuyến không đúng định dạng.');
        return;
      }
    }
    if (candSupersede) {
      if (!UUID_REGEX.test(candSupersedesId.trim()) || !candPrevVersion.trim()) {
        setCandValidation('Cần nhập đủ mã quyết định cũ và phiên bản quyết định cũ khi thay thế.');
        return;
      }
    }

    void candidateCommand.send(
      decideCandidateCommand(pid, {
        sourceKind,
        sourceId,
        sourceVersion,
        geometryVersion,
        decision: candDecision,
        targetDefectId: candDecision === 'LINK_EXISTING' ? candTargetDefectId.trim() : null,
        targetVersion: candDecision === 'LINK_EXISTING' ? candTargetVersion.trim() : null,
        classification:
          candDecision === 'KEEP_NEW'
            ? {
                defectTypeCode: candTypeCode,
                causeCategoryCode: candCauseCode.trim() || null,
                severity: candSeverity,
                roadSectionVersionId: candRouteVersionId.trim(),
                segmentId: candSegmentId.trim() || null,
              }
            : null,
        reason,
        supersedesDecisionId: candSupersede ? candSupersedesId.trim() : null,
        previousDecisionVersion: candSupersede ? candPrevVersion.trim() : null,
      }),
    );
  }

  if (!pid) {
    return (
      <section className="stack pmDefectsPage" data-route-ready="true">
        <EmptyState title="Chưa chọn dự án.">
          Hãy chọn một dự án trong phạm vi phụ trách để quản lý khiếm khuyết và quyết định ứng viên nguồn.
        </EmptyState>
      </section>
    );
  }

  const tabs: TabItem<DefectsTab>[] = [
    {
      id: 'defects',
      label: 'Khiếm khuyết',
      icon: <AlertTriangle size={15} aria-hidden="true" />,
      badge: defectsRes.data ? defects.length : undefined,
    },
    {
      id: 'candidates',
      label: 'Ứng viên & Quyết định nguồn',
      icon: <GitBranch size={15} aria-hidden="true" />,
    },
  ];

  const defectsLoaded = Boolean(defectsRes.data !== undefined && !defectsRes.error);
  const defectsLoading = Boolean(defectsActive && defectsRes.data === undefined && !defectsRes.error);
  const routeReady =
    activeTab === 'candidates' ||
    Boolean(defectsRes.data !== undefined || defectsRes.error);

  const defectLocked = defectCommand.busy || defectCommand.canReplay;
  const candLocked = candidateCommand.busy || candidateCommand.canReplay;
  const isReadOnly = !canManage || defectCommand.denied || candidateCommand.denied;

  return (
    <section
      className="stack pmDefectsPage"
      aria-label="Quản lý khiếm khuyết và ứng viên nguồn"
      data-route-ready={routeReady ? 'true' : 'false'}
    >
      <PageHeader
        title="Khiếm khuyết & Ứng viên"
        subtitle={
          projectName?.trim()
            ? `${projectName.trim()} · Đánh giá, xác minh, công bố khiếm khuyết và ra quyết định ứng viên nguồn.`
            : 'Đánh giá, xác minh, công bố khiếm khuyết và ra quyết định ứng viên nguồn trong dự án.'
        }
        actions={
          <button
            type="button"
            className="secondary pmDefectsRefreshBtn"
            onClick={() => {
              if (activeTab === 'defects') {
                defectsRes.retry();
                if (selectedDefectId) {
                  defectDetailRes.retry();
                  defectSourcesRes.retry();
                }
              } else if (submittedLookup) {
                candidatesRes.retry();
                currentDecisionRes.retry();
                if (inspectedDecisionId) decisionDetailRes.retry();
              }
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Tải lại</span>
          </button>
        }
      />

      {isReadOnly && (
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem khiếm khuyết và quyết định nguồn. Các thao tác đánh giá, xác minh, công bố và ra quyết định đã được khóa." />
      )}

      <TabBar
        items={tabs}
        active={activeTab}
        onChange={next => setActiveTab(next)}
        ariaLabel="Phân hệ khiếm khuyết và ứng viên nguồn"
      />

      {activeTab === 'defects' && (
        <div className="pmDefectsSection">
          <KpiStrip>
            <KpiCard
              label="Khiếm khuyết trên trang"
              value={
                defectsRes.error
                  ? 'Chưa tải được'
                  : defectsLoaded
                    ? defectStats.total.toLocaleString('vi-VN')
                    : '—'
              }
              hint={nextCursor ? 'Còn trang tiếp theo' : 'Tổng mục trên trang hiện tại'}
              tone={defectsRes.error ? 'issue' : 'default'}
              icon={<AlertTriangle size={18} />}
            />
            <KpiCard
              label="Đang mở"
              value={
                defectsRes.error
                  ? 'Chưa tải được'
                  : defectsLoaded
                    ? defectStats.open.toLocaleString('vi-VN')
                    : '—'
              }
              hint="Chờ đánh giá hoặc xác minh"
              tone={defectStats.open > 0 ? 'wait' : 'default'}
              icon={<FileSearch size={18} />}
            />
            <KpiCard
              label="Đã xác minh"
              value={
                defectsRes.error
                  ? 'Chưa tải được'
                  : defectsLoaded
                    ? defectStats.verified.toLocaleString('vi-VN')
                    : '—'
              }
              hint="Đủ căn cứ xử lý hoặc công bố"
              tone={defectStats.verified > 0 ? 'ok' : 'default'}
              icon={<ShieldCheck size={18} />}
            />
            <KpiCard
              label="Mức Cao / Nghiêm trọng"
              value={
                defectsRes.error
                  ? 'Chưa tải được'
                  : defectsLoaded
                    ? defectStats.highOrCritical.toLocaleString('vi-VN')
                    : '—'
              }
              hint="Cần ưu tiên kiểm tra hiện trường"
              tone={defectStats.highOrCritical > 0 ? 'issue' : 'default'}
              icon={<ClipboardCheck size={18} />}
            />
          </KpiStrip>

          <div className="pmDefectsToolbar">
            <label className="inlineControl pmDefectsFilter">
              <span>Trạng thái</span>
              <select
                aria-label="Lọc theo trạng thái khiếm khuyết"
                value={statusFilter}
                onChange={e => {
                  setStatusFilter(e.target.value as '' | DefectStatusCode);
                  setCursor('');
                }}
              >
                {DEFECT_STATUS_OPTIONS.map(opt => (
                  <option key={opt.value || 'all'} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="inlineControl pmDefectsFilter">
              <span>Loại khiếm khuyết</span>
              <select
                aria-label="Lọc theo loại khiếm khuyết"
                value={typeFilter}
                onChange={e => {
                  setTypeFilter(e.target.value);
                  setCursor('');
                }}
              >
                <option value="">Tất cả loại khiếm khuyết</option>
                {DEFECT_TYPE_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {(statusFilter || typeFilter || cursor) && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setStatusFilter('');
                  setTypeFilter('');
                  setCursor('');
                }}
              >
                Xóa bộ lọc
              </button>
            )}
          </div>

          {(defectsRes.error || defectsLoading) && (
            <ResourceState state={defectsRes} loading="Đang tải danh sách khiếm khuyết…" />
          )}

          {defectsLoaded && defects.length === 0 && (
            <EmptyState
              title={
                statusFilter || typeFilter
                  ? 'Không có khiếm khuyết nào khớp bộ lọc hiện tại.'
                  : 'Chưa có khiếm khuyết nào được ghi nhận trong dự án.'
              }
            >
              Các khiếm khuyết được tạo từ phản ánh, phát hiện AI hoặc đo đạc hiện trường sẽ xuất hiện tại đây.
            </EmptyState>
          )}

          {defectsLoaded && defects.length > 0 && (
            <div className="pmDefectsTableBlock">
              <DataTable
                rows={defects}
                rowKey={row => row.id}
                columns={defectColumns}
                ariaLabel="Danh sách khiếm khuyết"
              />
              {(cursor || nextCursor) && (
                <div className="pmDefectsPager">
                  <span className="pmDefectMuted">
                    Đang hiển thị {defects.length.toLocaleString('vi-VN')} khiếm khuyết trên trang này
                  </span>
                  <div className="pmDefectsPagerActions">
                    <button
                      type="button"
                      className="secondary"
                      disabled={!cursor}
                      onClick={() => setCursor('')}
                    >
                      Về trang đầu
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      disabled={!nextCursor}
                      onClick={() => {
                        if (nextCursor) setCursor(nextCursor);
                      }}
                    >
                      Trang tiếp theo
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {selectedDefectId && (
            <section className="pmDefectDetailCard" aria-label="Chi tiết khiếm khuyết">
              <div className="pmDefectDetailHeader">
                <div className="pmDefectDetailTitle">
                  <h2>
                    {selectedDefect
                      ? defectTypeLabel(selectedDefect.defectTypeCode)
                      : 'Chi tiết khiếm khuyết'}
                  </h2>
                  <ShortId value={selectedDefectId} label="mã khiếm khuyết" compact />
                  {selectedDefect && (
                    <>
                      <StatusPill tone={defectStatusTone(selectedDefect.status)}>
                        {defectStatusLabel(selectedDefect.status)}
                      </StatusPill>
                      <StatusPill tone={defectSeverityTone(selectedDefect.severity)}>
                        {defectSeverityLabel(selectedDefect.severity)}
                      </StatusPill>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    defectCommand.reset();
                    setSelectedDefectId('');
                    setDefectAction(null);
                  }}
                >
                  Đóng chi tiết
                </button>
              </div>

              {(defectDetailRes.error || defectDetailRes.data === undefined) && (
                <ResourceState
                  state={defectDetailRes}
                  loading="Đang tải hồ sơ chi tiết khiếm khuyết…"
                />
              )}

              {selectedDefect && (
                <>
                  <div className="pmDefectDetailGrid">
                    <div className="pmDefectSubCard">
                      <h3>Thông tin hồ sơ</h3>
                      <dl className="pmDefectFacts">
                        <div>
                          <dt>Loại hư hỏng</dt>
                          <dd>{defectTypeLabel(selectedDefect.defectTypeCode)}</dd>
                        </div>
                        <div>
                          <dt>Nhóm nguyên nhân</dt>
                          <dd>{defectCauseLabel(selectedDefect.causeCategoryCode)}</dd>
                        </div>
                        <div>
                          <dt>Mức độ nghiêm trọng</dt>
                          <dd>{defectSeverityLabel(selectedDefect.severity)}</dd>
                        </div>
                        <div>
                          <dt>Trạng thái xử lý</dt>
                          <dd>{defectStatusLabel(selectedDefect.status)}</dd>
                        </div>
                        <div>
                          <dt>Phiên bản tuyến</dt>
                          <dd>
                            {selectedDefect.roadSectionVersionId ? (
                              <ShortId
                                value={selectedDefect.roadSectionVersionId}
                                label="mã phiên bản tuyến"
                                compact
                              />
                            ) : (
                              'Chưa gắn tuyến'
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>Đoạn tuyến</dt>
                          <dd>
                            {selectedDefect.segmentId ? (
                              <ShortId value={selectedDefect.segmentId} label="mã đoạn tuyến" compact />
                            ) : (
                              'Chưa gắn đoạn'
                            )}
                          </dd>
                        </div>
                        {defectSourcesRes.data?.location && (
                          <div>
                            <dt>Tình trạng vị trí</dt>
                            <dd>{locationStatusLabel(defectSourcesRes.data.location.status)}</dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    <div className="pmDefectSubCard">
                      <h3>Nguồn liên kết & Minh chứng</h3>
                      {(defectSourcesRes.error || defectSourcesRes.data === undefined) && (
                        <ResourceState
                          state={defectSourcesRes}
                          loading="Đang tải danh sách nguồn và minh chứng…"
                        />
                      )}
                      {defectSourcesRes.data && (
                        <>
                          {defectSourcesRes.data.items.length === 0 ? (
                            <p className="pmDefectMuted">
                              Chưa có nguồn phản ánh hoặc phát hiện AI liên kết với khiếm khuyết này.
                            </p>
                          ) : (
                            <ul className="pmDefectSourceList">
                              {defectSourcesRes.data.items.map(src => (
                                <li key={`${src.sourceKind}-${src.sourceId}`}>
                                  <div className="pmDefectSourceRow">
                                    <div>
                                      <strong>{candidateSourceKindLabel(src.sourceKind)}</strong>{' '}
                                      <ShortId value={src.sourceId} label="mã nguồn" compact />
                                      <div className="pmDefectMuted">
                                        {src.description?.trim() || 'Nguồn hồ sơ liên kết'}
                                        {(src.receivedAt || src.detectedAt) &&
                                          ` · ${formatDateTime(src.receivedAt ?? src.detectedAt)}`}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      className="secondary pmDefectRowBtn"
                                      onClick={() => {
                                        const kindKey = (src.sourceKind ?? '').toUpperCase();
                                        const normalizedKind: CandidateSourceKind =
                                          kindKey === 'AI_DETECTION' || kindKey === 'FIELD_OBSERVATION'
                                            ? kindKey
                                            : 'REPORT';
                                        setLookupSourceKind(normalizedKind);
                                        setLookupSourceId(src.sourceId);
                                        setSubmittedLookup({
                                          sourceKind: normalizedKind,
                                          sourceId: src.sourceId,
                                          expand: false,
                                        });
                                        setActiveTab('candidates');
                                      }}
                                    >
                                      Xem ứng viên
                                    </button>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                          <p className="pmDefectMuted">
                            Tổng minh chứng sẵn sàng đối chiếu:{' '}
                            <strong>{availableEvidence.length.toLocaleString('vi-VN')}</strong>
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  {lastPublication && (
                    <div className="pmDefectPubBanner" role="status">
                      <Globe size={16} aria-hidden="true" />
                      <div>
                        <strong>Bản công bố công khai</strong>{' '}
                        <ShortId value={lastPublication.publicId} label="mã công bố" compact />{' '}
                        <StatusPill
                          tone={
                            (lastPublication.publicStatus ?? '').toUpperCase() === 'WITHDRAWN'
                              ? 'neutral'
                              : 'ok'
                          }
                        >
                          {publicationStatusLabel(lastPublication.publicStatus)}
                        </StatusPill>
                        <div className="pmDefectMuted">
                          Cập nhật lúc {formatDateTime(lastPublication.publishedAt)}
                        </div>
                      </div>
                    </div>
                  )}

                  {canManage && !defectCommand.denied && (
                    <div className="pmDefectActionsArea">
                      <div
                        className="pmDefectActionButtons"
                        role="toolbar"
                        aria-label="Thao tác nghiệp vụ khiếm khuyết"
                      >
                        <button
                          type="button"
                          className={defectAction === 'assess' ? 'primary' : 'secondary'}
                          disabled={defectLocked}
                          aria-expanded={defectAction === 'assess'}
                          onClick={() => {
                            defectCommand.reset();
                            setDefectValidation('');
                            setDefectNotice('');
                            setDefectAction(cur => (cur === 'assess' ? null : 'assess'));
                          }}
                        >
                          <ClipboardCheck size={15} aria-hidden="true" />
                          <span>Đánh giá khiếm khuyết</span>
                        </button>

                        <button
                          type="button"
                          className={defectAction === 'verify' ? 'primary' : 'secondary'}
                          disabled={defectLocked}
                          aria-expanded={defectAction === 'verify'}
                          onClick={() => {
                            defectCommand.reset();
                            setDefectValidation('');
                            setDefectNotice('');
                            setDefectAction(cur => (cur === 'verify' ? null : 'verify'));
                          }}
                        >
                          <ShieldCheck size={15} aria-hidden="true" />
                          <span>Quyết định xác minh</span>
                        </button>

                        <button
                          type="button"
                          className={defectAction === 'publish' ? 'primary' : 'secondary'}
                          disabled={defectLocked}
                          aria-expanded={defectAction === 'publish'}
                          onClick={() => {
                            defectCommand.reset();
                            setDefectValidation('');
                            setDefectNotice('');
                            setDefectAction(cur => (cur === 'publish' ? null : 'publish'));
                          }}
                        >
                          <Globe size={15} aria-hidden="true" />
                          <span>Công bố khiếm khuyết</span>
                        </button>

                        <button
                          type="button"
                          className={defectAction === 'withdraw' ? 'primary' : 'secondary'}
                          disabled={defectLocked}
                          aria-expanded={defectAction === 'withdraw'}
                          onClick={() => {
                            defectCommand.reset();
                            setDefectValidation('');
                            setDefectNotice('');
                            setDefectAction(cur => (cur === 'withdraw' ? null : 'withdraw'));
                          }}
                        >
                          <Undo2 size={15} aria-hidden="true" />
                          <span>Thu hồi công bố</span>
                        </button>
                      </div>

                      {defectAction === 'assess' && (
                        <form className="pmDefectForm" onSubmit={handleAssessSubmit}>
                          <fieldset disabled={defectLocked}>
                            <legend>Đánh giá phân loại và mức độ khiếm khuyết</legend>
                            <div className="pmDefectFormGrid">
                              <label>
                                Loại khiếm khuyết
                                <select
                                  value={assessTypeCode}
                                  onChange={e => setAssessTypeCode(e.target.value)}
                                >
                                  {DEFECT_TYPE_OPTIONS.map(opt => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label>
                                Nhóm nguyên nhân
                                <select
                                  value={assessCauseCode}
                                  onChange={e => setAssessCauseCode(e.target.value)}
                                >
                                  {DEFECT_CAUSE_OPTIONS.map(opt => (
                                    <option key={opt.value || 'none'} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label>
                                Mức độ nghiêm trọng
                                <select
                                  value={assessSeverity}
                                  onChange={e =>
                                    setAssessSeverity(e.target.value as DefectSeverityCode)
                                  }
                                >
                                  {DEFECT_SEVERITY_OPTIONS.map(opt => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label className="pmDefectFullSpan">
                                Lý do đánh giá
                                <textarea
                                  rows={2}
                                  maxLength={1000}
                                  required
                                  value={assessReason}
                                  onChange={e => setAssessReason(e.target.value)}
                                  placeholder="Mô tả căn cứ đánh giá phân loại và mức độ hư hỏng…"
                                />
                              </label>

                              {availableEvidence.length > 0 && (
                                <div className="pmDefectFullSpan pmDefectEvidencePicker">
                                  <span>Chọn minh chứng đính kèm từ hồ sơ</span>
                                  <div className="pmDefectEvidenceChips">
                                    {availableEvidence.map(ev => (
                                      <label
                                        key={ev.id}
                                        className="inlineControl pmDefectEvidenceChip"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={assessSelectedEvidence.includes(ev.id)}
                                          onChange={() =>
                                            toggleEvidence(
                                              assessSelectedEvidence,
                                              ev.id,
                                              setAssessSelectedEvidence,
                                            )
                                          }
                                        />
                                        <span>
                                          {evidenceKindLabel(ev.kind)} (#{formatShortId(ev.id)})
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <label className="pmDefectFullSpan">
                                Mã minh chứng bổ sung (tùy chọn)
                                <input
                                  type="text"
                                  value={assessManualEvidence}
                                  onChange={e => setAssessManualEvidence(e.target.value)}
                                  placeholder="Nhập thêm mã minh chứng nếu cần, cách nhau bằng dấu phẩy"
                                />
                              </label>
                            </div>

                            <div className="pmDefectSubmitRow">
                              <button
                                type="button"
                                className="secondary"
                                disabled={defectLocked}
                                onClick={() => setDefectAction(null)}
                              >
                                Hủy
                              </button>
                              <button type="submit" className="primary" disabled={defectLocked}>
                                Lưu đánh giá
                              </button>
                            </div>
                          </fieldset>
                        </form>
                      )}

                      {defectAction === 'verify' && (
                        <form className="pmDefectForm" onSubmit={handleVerifySubmit}>
                          <fieldset disabled={defectLocked}>
                            <legend>Quyết định xác minh khiếm khuyết</legend>
                            <div className="pmDefectFormGrid">
                              <label>
                                Quyết định xác minh
                                <select
                                  value={verifyDecision}
                                  onChange={e =>
                                    setVerifyDecision(e.target.value as DefectVerificationDecision)
                                  }
                                >
                                  {VERIFICATION_DECISION_OPTIONS.map(opt => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              <label>
                                Phương thức xác minh
                                <select
                                  value={verifyMethod}
                                  onChange={e =>
                                    setVerifyMethod(e.target.value as DefectVerificationMethod)
                                  }
                                >
                                  {VERIFICATION_METHOD_OPTIONS.map(opt => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </label>

                              {verifyMethod === 'FIELD' && (
                                <>
                                  <label>
                                    Chọn nhiệm vụ hiện trường
                                    <select
                                      value={fieldTaskOptions.some(t => t.id === verifyFieldTaskId) ? verifyFieldTaskId : ''}
                                      onChange={e => setVerifyFieldTaskId(e.target.value)}
                                      disabled={fieldTasksLoading}
                                    >
                                      <option value="">
                                        {fieldTasksLoading
                                          ? 'Đang tải nhiệm vụ hiện trường…'
                                          : fieldTaskOptions.length > 0
                                            ? `— Chọn nhiệm vụ đo đạc (${fieldTaskOptions.length}) —`
                                            : '— Chưa có nhiệm vụ hiện trường nào —'}
                                      </option>
                                      {fieldTaskOptions.map(t => (
                                        <option key={t.id} value={t.id}>{t.label}</option>
                                      ))}
                                    </select>
                                  </label>
                                  <label>
                                    Mã lượt nộp đo đạc
                                    <input
                                      type="text"
                                      required
                                      value={verifyFieldSubmissionId}
                                      onChange={e => setVerifyFieldSubmissionId(e.target.value)}
                                      placeholder="Nhập mã lượt nộp đã được duyệt"
                                    />
                                  </label>
                                  <label className="pmDefectFullSpan">
                                    Mã băm nội dung lượt nộp (SHA-256)
                                    <input
                                      type="text"
                                      required
                                      maxLength={64}
                                      value={verifyFieldContentHash}
                                      onChange={e => setVerifyFieldContentHash(e.target.value)}
                                      placeholder="64 ký tự hệ thập lục phân của lượt nộp đo đạc"
                                    />
                                  </label>
                                </>
                              )}

                              {availableEvidence.length > 0 && (
                                <div className="pmDefectFullSpan pmDefectEvidencePicker">
                                  <span>Chọn minh chứng xác minh</span>
                                  <div className="pmDefectEvidenceChips">
                                    {availableEvidence.map(ev => (
                                      <label
                                        key={ev.id}
                                        className="inlineControl pmDefectEvidenceChip"
                                      >
                                        <input
                                          type="checkbox"
                                          checked={verifySelectedEvidence.includes(ev.id)}
                                          onChange={() =>
                                            toggleEvidence(
                                              verifySelectedEvidence,
                                              ev.id,
                                              setVerifySelectedEvidence,
                                            )
                                          }
                                        />
                                        <span>
                                          {evidenceKindLabel(ev.kind)} (#{formatShortId(ev.id)})
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              )}

                              <label className="pmDefectFullSpan">
                                Mã minh chứng xác minh bổ sung
                                <input
                                  type="text"
                                  value={verifyManualEvidence}
                                  onChange={e => setVerifyManualEvidence(e.target.value)}
                                  placeholder="Nhập mã minh chứng làm căn cứ xác minh"
                                />
                              </label>

                              <label className="pmDefectFullSpan">
                                Lý do quyết định xác minh
                                <textarea
                                  rows={2}
                                  maxLength={1000}
                                  required
                                  value={verifyReason}
                                  onChange={e => setVerifyReason(e.target.value)}
                                  placeholder="Nêu rõ kết luận đối chiếu hiện trường hoặc ảnh minh chứng…"
                                />
                              </label>
                            </div>

                            <div className="pmDefectSubmitRow">
                              <button
                                type="button"
                                className="secondary"
                                disabled={defectLocked}
                                onClick={() => setDefectAction(null)}
                              >
                                Hủy
                              </button>
                              <button type="submit" className="primary" disabled={defectLocked}>
                                Xác nhận quyết định
                              </button>
                            </div>
                          </fieldset>
                        </form>
                      )}

                      {defectAction === 'publish' && (
                        <form className="pmDefectForm" onSubmit={handlePublishSubmit}>
                          <fieldset disabled={defectLocked}>
                            <legend>Công bố khiếm khuyết ra cổng thông tin công khai</legend>
                            <p className="pmDefectMuted">
                              Hệ thống sẽ tạo bản công bố công khai cho khiếm khuyết{' '}
                              <strong>#{formatShortId(selectedDefect.id)}</strong> với thông tin hư hỏng đã được xác minh.
                            </p>
                            <div className="pmDefectSubmitRow">
                              <button
                                type="button"
                                className="secondary"
                                disabled={defectLocked}
                                onClick={() => setDefectAction(null)}
                              >
                                Hủy
                              </button>
                              <button type="submit" className="primary" disabled={defectLocked}>
                                Xác nhận công bố
                              </button>
                            </div>
                          </fieldset>
                        </form>
                      )}

                      {defectAction === 'withdraw' && (
                        <form className="pmDefectForm" onSubmit={handleWithdrawSubmit}>
                          <fieldset disabled={defectLocked}>
                            <legend>Thu hồi bản công bố công khai</legend>
                            <div className="pmDefectFormGrid">
                              <label className="pmDefectFullSpan">
                                Mã bản công bố cần thu hồi
                                <input
                                  type="text"
                                  required
                                  value={withdrawPublicId}
                                  onChange={e => setWithdrawPublicId(e.target.value)}
                                  placeholder="Nhập mã định danh bản công bố"
                                />
                              </label>
                            </div>
                            <div className="pmDefectSubmitRow">
                              <button
                                type="button"
                                className="secondary"
                                disabled={defectLocked}
                                onClick={() => setDefectAction(null)}
                              >
                                Hủy
                              </button>
                              <button type="submit" className="primary" disabled={defectLocked}>
                                Xác nhận thu hồi công bố
                              </button>
                            </div>
                          </fieldset>
                        </form>
                      )}

                      {defectValidation && (
                        <p className="pmDefectAlert" role="alert">
                          {defectValidation}
                        </p>
                      )}
                      {defectCommand.error && (
                        <p className="pmDefectAlert" role="alert">
                          {defectCommand.error}
                        </p>
                      )}
                      {defectCommand.canReplay && (
                        <div className="pmDefectSubmitRow">
                          <button
                            type="button"
                            className="secondary"
                            disabled={defectCommand.busy}
                            onClick={() => void defectCommand.send()}
                          >
                            Gửi lại cùng yêu cầu
                          </button>
                        </div>
                      )}
                      {defectNotice && (
                        <p className="pmDefectStatus" role="status">
                          <CheckCircle2 size={15} aria-hidden="true" />
                          <span>{defectNotice}</span>
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </section>
          )}
        </div>
      )}

      {activeTab === 'candidates' && (
        <div className="pmDefectsSection">
          <div className="pmDefectDetailGrid">
            <form className="pmDefectSubCard pmDefectLookupForm" onSubmit={handleCandidateLookupSubmit}>
              <h3>Tra cứu ứng viên đối chiếu theo nguồn</h3>
              <div className="pmDefectFormGrid">
                <label>
                  Loại nguồn
                  <select
                    aria-label="Loại nguồn ứng viên"
                    value={lookupSourceKind}
                    onChange={e => setLookupSourceKind(e.target.value as CandidateSourceKind)}
                  >
                    {CANDIDATE_SOURCE_KIND_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {lookupSourceKind === 'REPORT'
                    ? 'Chọn phản ánh trong dự án'
                    : lookupSourceKind === 'AI_DETECTION'
                      ? 'Chọn phát hiện lỗi từ AI'
                      : 'Chọn lỗi hiện trường trong dự án'}
                  <select
                    aria-label="Chọn nguồn đối chiếu có sẵn trong dự án"
                    value={
                      (lookupSourceKind === 'REPORT'
                        ? reportOptions
                        : lookupSourceKind === 'AI_DETECTION'
                          ? aiDetectionOptions
                          : fieldObsOptions
                      ).some(o => o.id === lookupSourceId)
                        ? lookupSourceId
                        : ''
                    }
                    onChange={e => setLookupSourceId(e.target.value)}
                    disabled={
                      lookupSourceKind === 'REPORT'
                        ? reportsLoading
                        : lookupSourceKind === 'AI_DETECTION'
                          ? aiDetectionsLoading
                          : fieldObsLoading
                    }
                  >
                    <option value="">
                      {lookupSourceKind === 'REPORT'
                        ? (reportsLoading
                          ? 'Đang tải danh sách phản ánh…'
                          : reportOptions.length > 0
                            ? `— Chọn từ ${reportOptions.length} phản ánh trong dự án —`
                            : '— Chưa có phản ánh nào gắn với dự án —')
                        : lookupSourceKind === 'AI_DETECTION'
                          ? (aiDetectionsLoading
                            ? 'Đang tải danh sách phát hiện AI…'
                            : aiDetectionOptions.length > 0
                              ? `— Chọn từ ${aiDetectionOptions.length} phát hiện AI —`
                              : '— Chưa có phát hiện AI nào từ video đã phân tích —')
                          : (fieldObsLoading
                            ? 'Đang tải danh sách lỗi hiện trường…'
                            : fieldObsOptions.length > 0
                              ? `— Chọn từ ${fieldObsOptions.length} lỗi hiện trường —`
                              : '— Chưa có lỗi hiện trường nào trong dự án —')}
                    </option>
                    {(lookupSourceKind === 'REPORT'
                      ? reportOptions
                      : lookupSourceKind === 'AI_DETECTION'
                        ? aiDetectionOptions
                        : fieldObsOptions
                    ).map(o => (
                      <option key={o.id} value={o.id}>{o.label}</option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="pmDefectLookupFooter">
                <label className="inlineControl pmDefectCheckInline">
                  <input
                    type="checkbox"
                    checked={lookupExpand}
                    onChange={e => setLookupExpand(e.target.checked)}
                  />
                  <span>Mở rộng bán kính đối chiếu</span>
                </label>
                <button type="submit" className="primary">
                  <Search size={14} aria-hidden="true" />
                  <span>Tra cứu ứng viên</span>
                </button>
              </div>
            </form>

            <form className="pmDefectSubCard pmDefectLookupForm" onSubmit={handleDecisionDetailSearch}>
              <h3>Tra cứu trực tiếp quyết định nguồn</h3>
              <label>
                Mã quyết định ứng viên
                <input
                  type="text"
                  required
                  value={decisionSearchDraft}
                  onChange={e => setDecisionSearchDraft(e.target.value)}
                  placeholder="Nhập mã quyết định đã ban hành"
                />
              </label>
              <div className="pmDefectLookupFooter">
                <span className="pmDefectMuted">Xem nhanh trạng thái và liên kết của quyết định</span>
                <button type="submit" className="secondary">
                  Xem quyết định
                </button>
              </div>
            </form>
          </div>

          {!submittedLookup && !inspectedDecisionId && (
            <EmptyState title="Nhập nguồn cần đối chiếu để xem ứng viên và quyết định hiện hành.">
              Bạn có thể tra cứu theo mã phản ánh, phát hiện AI hoặc mở trực tiếp từ một nguồn trong tab Khiếm khuyết.
            </EmptyState>
          )}

          {submittedLookup && (
            <>
              <section className="pmDefectSubCard" aria-label="Quyết định hiện hành của nguồn">
                <h3>Quyết định hiện hành của nguồn</h3>
                {(currentDecisionRes.error || currentDecisionRes.data === undefined) && (
                  <ResourceState
                    state={currentDecisionRes}
                    loading="Đang kiểm tra quyết định hiện hành của nguồn…"
                    messages={{
                      404: {
                        title: 'Nguồn này chưa có quyết định',
                        description: 'Bạn có thể xem danh sách ứng viên bên dưới và ban hành quyết định mới.',
                      },
                    }}
                  />
                )}
                {currentDecisionRes.data && (
                  <div className="pmDefectCurrentDecision">
                    <dl className="pmDefectFacts">
                      <div>
                        <dt>Trạng thái</dt>
                        <dd>
                          <StatusPill tone={candidateDecisionTone(currentDecisionRes.data.decision)}>
                            {sourceDecisionStatusLabel(currentDecisionRes.data.status)}
                          </StatusPill>
                        </dd>
                      </div>
                      <div>
                        <dt>Nguồn</dt>
                        <dd>
                          {candidateSourceKindLabel(currentDecisionRes.data.sourceKind)}{' '}
                          <ShortId value={currentDecisionRes.data.sourceId} label="mã nguồn" compact />
                        </dd>
                      </div>
                      <div>
                        <dt>Quyết định hiện hành</dt>
                        <dd>{candidateDecisionLabel(currentDecisionRes.data.decision)}</dd>
                      </div>
                      {currentDecisionRes.data.defectId && (
                        <div>
                          <dt>Khiếm khuyết liên kết</dt>
                          <dd>
                            <ShortId
                              value={currentDecisionRes.data.defectId}
                              label="mã khiếm khuyết"
                              compact
                            />
                          </dd>
                        </div>
                      )}
                      {currentDecisionRes.data.decidedAt && (
                        <div>
                          <dt>Thời điểm quyết định</dt>
                          <dd>{formatDateTime(currentDecisionRes.data.decidedAt)}</dd>
                        </div>
                      )}
                      {currentDecisionRes.data.reason && (
                        <div>
                          <dt>Lý do</dt>
                          <dd>{currentDecisionRes.data.reason}</dd>
                        </div>
                      )}
                    </dl>
                    {currentDecisionRes.data.decisionId && (
                      <div className="pmDefectSubmitRow">
                        <button
                          type="button"
                          className="secondary"
                          onClick={() =>
                            setInspectedDecisionId(currentDecisionRes.data?.decisionId ?? '')
                          }
                        >
                          Xem chi tiết quyết định
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>

              <section className="pmDefectSubCard" aria-label="Danh sách khiếm khuyết ứng viên">
                <div className="pmDefectDetailHeader">
                  <h3>Danh sách khiếm khuyết ứng viên</h3>
                  {candidatesRes.data?.matchingLocationStatus && (
                    <StatusPill tone="neutral">
                      {locationStatusLabel(candidatesRes.data.matchingLocationStatus)}
                    </StatusPill>
                  )}
                </div>

                {(candidatesRes.error || candidatesRes.data === undefined) && (
                  <ResourceState state={candidatesRes} loading="Đang tìm khiếm khuyết ứng viên…" />
                )}

                {candidatesRes.data && candidateMatches.length === 0 && (
                  <EmptyState title="Không tìm thấy khiếm khuyết tương đồng nào cho nguồn này.">
                    Bạn có thể chọn quyết định tạo khiếm khuyết mới hoặc từ chối nguồn bên dưới.
                  </EmptyState>
                )}

                {candidatesRes.data && candidateMatches.length > 0 && (
                  <DataTable
                    rows={candidateMatches}
                    rowKey={row => row.defectId}
                    columns={candidateColumns}
                    ariaLabel="Danh sách khiếm khuyết ứng viên"
                  />
                )}
              </section>
            </>
          )}

          {inspectedDecisionId && (
            <section className="pmDefectSubCard" aria-label="Chi tiết quyết định ứng viên">
              <div className="pmDefectDetailHeader">
                <div className="pmDefectDetailTitle">
                  <h3>Chi tiết quyết định ứng viên</h3>
                  <ShortId value={inspectedDecisionId} label="mã quyết định" compact />
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setInspectedDecisionId('')}
                >
                  Đóng
                </button>
              </div>
              {(decisionDetailRes.error || decisionDetailRes.data === undefined) && (
                <ResourceState
                  state={decisionDetailRes}
                  loading="Đang tải chi tiết quyết định ứng viên…"
                />
              )}
              {decisionDetailRes.data && (
                <dl className="pmDefectFacts">
                  <div>
                    <dt>Mã quyết định</dt>
                    <dd>
                      <ShortId value={decisionDetailRes.data.id} label="mã quyết định" compact />
                    </dd>
                  </div>
                  <div>
                    <dt>Nguồn áp dụng</dt>
                    <dd>
                      {candidateSourceKindLabel(decisionDetailRes.data.sourceKind)}{' '}
                      <ShortId value={decisionDetailRes.data.sourceId} label="mã nguồn" compact />
                    </dd>
                  </div>
                  <div>
                    <dt>Nội dung quyết định</dt>
                    <dd>
                      <StatusPill tone={candidateDecisionTone(decisionDetailRes.data.decision)}>
                        {candidateDecisionLabel(decisionDetailRes.data.decision)}
                      </StatusPill>
                    </dd>
                  </div>
                  <div>
                    <dt>Khiếm khuyết kết quả</dt>
                    <dd>
                      {decisionDetailRes.data.defectId ? (
                        <ShortId
                          value={decisionDetailRes.data.defectId}
                          label="mã khiếm khuyết"
                          compact
                        />
                      ) : (
                        'Không tạo hoặc liên kết khiếm khuyết'
                      )}
                    </dd>
                  </div>
                  {decisionDetailRes.data.supersedesDecisionId && (
                    <div>
                      <dt>Thay thế quyết định trước</dt>
                      <dd>
                        <ShortId
                          value={decisionDetailRes.data.supersedesDecisionId}
                          label="mã quyết định trước"
                          compact
                        />
                      </dd>
                    </div>
                  )}
                </dl>
              )}
            </section>
          )}

          {canManage && !candidateCommand.denied && submittedLookup && (
            <form className="pmDefectForm pmDefectDetailCard" onSubmit={handleCandidateDecisionSubmit}>
              <fieldset disabled={candLocked}>
                <legend>Ban hành quyết định ứng viên nguồn</legend>
                <div className="pmDefectFormGrid">
                  <label>
                    Quyết định xử lý nguồn
                    <select
                      aria-label="Quyết định xử lý nguồn"
                      value={candDecision}
                      onChange={e => setCandDecision(e.target.value as CandidateDecisionKind)}
                    >
                      {CANDIDATE_DECISION_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Phiên bản nguồn
                    <input
                      type="text"
                      required
                      value={candSourceVersion}
                      onChange={e => setCandSourceVersion(e.target.value)}
                      placeholder="Tự điền từ kết quả tra cứu ứng viên"
                    />
                  </label>

                  <label>
                    Phiên bản hình học tuyến
                    <input
                      type="text"
                      required
                      value={candGeometryVersion}
                      onChange={e => setCandGeometryVersion(e.target.value)}
                      placeholder="Tự điền từ kết quả tra cứu ứng viên"
                    />
                  </label>

                  {candDecision === 'KEEP_NEW' && (
                    <>
                      <label>
                        Loại khiếm khuyết mới
                        <select
                          value={candTypeCode}
                          onChange={e => setCandTypeCode(e.target.value)}
                        >
                          {DEFECT_TYPE_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Nguyên nhân dự kiến
                        <select
                          value={candCauseCode}
                          onChange={e => setCandCauseCode(e.target.value)}
                        >
                          {DEFECT_CAUSE_OPTIONS.map(opt => (
                            <option key={opt.value || 'none'} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Mức độ nghiêm trọng
                        <select
                          value={candSeverity}
                          onChange={e => setCandSeverity(e.target.value as DefectSeverityCode)}
                        >
                          {DEFECT_SEVERITY_OPTIONS.map(opt => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Tuyến & Phiên bản tuyến
                        <select
                          value={routeVersionOptions.some(r => r.routeVersionId === candRouteVersionId) ? candRouteVersionId : ''}
                          onChange={e => setCandRouteVersionId(e.target.value)}
                          disabled={routeVersionsLoading}
                        >
                          <option value="">
                            {routeVersionsLoading
                              ? 'Đang tải danh sách tuyến…'
                              : routeVersionOptions.length > 0
                                ? `— Chọn tuyến đã xác nhận (${routeVersionOptions.length}) —`
                                : '— Dự án chưa có tuyến đã xác nhận —'}
                          </option>
                          {routeVersionOptions.map(r => (
                            <option key={r.routeVersionId} value={r.routeVersionId}>{r.label}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Đoạn tuyến (tùy chọn)
                        <select
                          value={allSegmentOptions.some(s => s.id === candSegmentId) ? candSegmentId : ''}
                          onChange={e => setCandSegmentId(e.target.value)}
                          disabled={allSegmentsLoading}
                        >
                          <option value="">
                            {allSegmentsLoading
                              ? 'Đang tải đoạn tuyến…'
                              : allSegmentOptions.length > 0
                                ? `— Không chọn / chọn từ ${allSegmentOptions.length} đoạn —`
                                : '— Chưa có đoạn tuyến công bố —'}
                          </option>
                          {allSegmentOptions.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                        </select>
                      </label>
                    </>
                  )}

                  {candDecision === 'LINK_EXISTING' && (
                    <>
                      <label>
                        Chọn khiếm khuyết đích trong dự án
                        <select
                          value={defects.some(d => d.id === candTargetDefectId) ? candTargetDefectId : ''}
                          onChange={e => {
                            const picked = defects.find(d => d.id === e.target.value);
                            setCandTargetDefectId(e.target.value);
                            if (picked?.version) setCandTargetVersion(picked.version);
                          }}
                        >
                          <option value="">
                            {defects.length > 0
                              ? `— Chọn từ ${defects.length} khiếm khuyết hiện có —`
                              : '— Chưa có khiếm khuyết nào trong dự án —'}
                          </option>
                          {defects.map(d => (
                            <option key={d.id} value={d.id}>
                              {`[${d.status ?? 'OPEN'}] ${d.defectTypeCode ?? 'Khiếm khuyết'} · #${d.id.slice(0, 4)}`}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}

                  <div className="pmDefectFullSpan">
                    <label className="inlineControl pmDefectCheckInline">
                      <input
                        type="checkbox"
                        checked={candSupersede}
                        onChange={e => setCandSupersede(e.target.checked)}
                      />
                      <span>Thay thế quyết định đã ban hành trước đó</span>
                    </label>
                  </div>

                  {candSupersede && (
                    <>
                      <label>
                        Mã quyết định bị thay thế
                        <input
                          type="text"
                          required
                          value={candSupersedesId}
                          onChange={e => setCandSupersedesId(e.target.value)}
                          placeholder="Nhập mã quyết định trước đó"
                        />
                      </label>
                      <label>
                        Phiên bản quyết định trước đó
                        <input
                          type="text"
                          required
                          value={candPrevVersion}
                          onChange={e => setCandPrevVersion(e.target.value)}
                          placeholder="Nhập phiên bản quyết định cũ"
                        />
                      </label>
                    </>
                  )}

                  <label className="pmDefectFullSpan">
                    Lý do quyết định
                    <textarea
                      rows={2}
                      maxLength={1000}
                      required
                      value={candReason}
                      onChange={e => setCandReason(e.target.value)}
                      placeholder="Nêu rõ căn cứ tạo mới, liên kết hoặc từ chối nguồn này…"
                    />
                  </label>
                </div>

                {candValidation && (
                  <p className="pmDefectAlert" role="alert">
                    {candValidation}
                  </p>
                )}
                {candidateCommand.error && (
                  <p className="pmDefectAlert" role="alert">
                    {candidateCommand.error}
                  </p>
                )}
                {candNotice && (
                  <p className="pmDefectStatus" role="status">
                    <CheckCircle2 size={15} aria-hidden="true" />
                    <span>{candNotice}</span>
                  </p>
                )}

                <div className="pmDefectSubmitRow">
                  {candidateCommand.canReplay && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={candidateCommand.busy}
                      onClick={() => void candidateCommand.send()}
                    >
                      Gửi lại cùng yêu cầu
                    </button>
                  )}
                  <button type="submit" className="primary" disabled={candLocked}>
                    Xác nhận quyết định nguồn
                  </button>
                </div>
              </fieldset>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

export default PmDefectsPage;
