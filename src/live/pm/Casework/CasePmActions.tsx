import {useCallback, useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {ApiError, errorText} from '../../core/http';
import {duplicatedPrefixes, formatDateTime, formatDistance} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {ReadOnlyBanner, ShortId, StatusPill, formatShortId} from '../../shared/RecordMeta/RecordMeta';
import {LoadingState} from '../../shared/ResourceState/ResourceState';
import {isPmRowVersion, usePmCommand} from '../FieldRepairs/shared/usePmCommand';
import {useProjectAllSegments, useProjectDefects} from '../shared/useProjectOptions';
import {isUuid, toCaseworkErrorState} from './casework.contract';
import {
  buildCaseConclusionCommand,
  buildCaseLinkCommand,
  buildCasePublicationCommand,
  buildCaseSplitCommand,
  buildReportMatchingLocationCommand,
  loadPmReportMatchingLocation,
  type PmCaseConclusionOutcome,
  type PmCasePublicationResponse,
  type PmCaseRecord,
  type PmCaseRepairProgressStatus,
  type PmCaseReport,
  type PmEvidencePhoto,
  type PmPossibleMatchItem,
  type PmReportMatchingLocation,
} from './cases.api';

type PmActionTab = 'link' | 'split' | 'conclude' | 'publish';

const CASE_ACTION_ERROR_MESSAGES: Record<string, string> = {
  concurrency_conflict: 'Hồ sơ vừa thay đổi. Hãy đối chiếu dữ liệu mới và xác nhận lại.',
  candidate_stale: 'Phiên bản nguồn hoặc tuyến đã thay đổi. Đã tải lại thông tin mới nhất để bạn xác nhận lại.',
  idempotency_key_reused: 'Yêu cầu trước đó dùng cùng khóa gửi nhưng khác nội dung. Hãy thử gửi lại.',
  reference_scope_conflict: 'Phản ánh hoặc hồ sơ nguồn không cùng phạm vi dự án hiện tại.',
  source_not_ready: 'Nguồn minh chứng hoặc khiếm khuyết chưa sẵn sàng để xác nhận.',
  invalid_state_transition: 'Trạng thái hiện tại của hồ sơ không cho phép thực hiện thao tác này.',
  repair_progress_scope_unverified: 'Tiến độ sửa chữa chưa khớp đầy đủ với danh sách khiếm khuyết của phản ánh.',
  repair_progress_not_ready: 'Tiến độ sửa chữa thực tế chưa đạt mốc bạn đã chọn.',
  matching_scope_conflict: 'Đoạn tuyến đã chọn không thuộc phạm vi hình học hiện hành của dự án.',
  matching_evidence_location_unavailable: 'Ảnh minh chứng đã chọn chưa có tọa độ GPS hợp lệ.',
};

const CONCLUSION_OUTCOME_LABELS: Record<PmCaseConclusionOutcome, string> = {
  CONFIRMED: 'Xác nhận có khiếm khuyết',
  NO_DEFECT: 'Không có khiếm khuyết',
  NEEDS_EVIDENCE: 'Cần bổ sung minh chứng',
};

const REPAIR_PROGRESS_OPTIONS: Array<{value: '' | PmCaseRepairProgressStatus; label: string}> = [
  {value: '', label: 'Không đính kèm tiến độ sửa chữa'},
  {value: 'NOT_STARTED', label: 'Chưa khởi công sửa chữa'},
  {value: 'IN_PROGRESS', label: 'Đang thi công sửa chữa'},
  {value: 'ACCEPTED', label: 'Đã nghiệm thu sửa chữa'},
];

const MATCHING_STATUS_META: Record<string, {label: string; tone: 'ok' | 'wait' | 'issue' | 'neutral'}> = {
  GPS_CONFIRMED: {label: 'Đã xác nhận tọa độ GPS', tone: 'ok'},
  SCOPE_CONFIRMED: {label: 'Đã xác nhận phạm vi đoạn tuyến', tone: 'ok'},
  GPS_UNCONFIRMED: {label: 'Có GPS, chưa xác nhận đối chiếu', tone: 'wait'},
  GPS_MISSING: {label: 'Chưa có GPS, cần chọn đoạn tuyến', tone: 'wait'},
  MATCHING_LOCATION_STALE: {label: 'Vị trí đối chiếu đã cũ, cần xác nhận lại', tone: 'issue'},
};

const LOCATION_SOURCE_LABELS: Record<string, string> = {
  EXIF: 'Dữ liệu EXIF',
  CAPTURE: 'Thiết bị lúc chụp',
  MANUAL: 'Người phản ánh nhập',
};

const CASE_STATUS_SHORT: Record<string, string> = {
  OPEN: 'Đang xác minh',
  ASSIGNED: 'Đã gán dự án',
  AWAITING_EVIDENCE: 'Chờ minh chứng',
  LINKED: 'Đã liên kết',
  CONCLUDED: 'Đã kết luận',
};

export function conclusionOutcomeLabel(outcome?: string | null): string {
  if (!outcome) return 'Chưa có kết luận';
  const upper = outcome.toUpperCase() as PmCaseConclusionOutcome;
  return CONCLUSION_OUTCOME_LABELS[upper] ?? 'Đã kết luận';
}

function resolveCommandError(error: string, errorCode?: string): string {
  if (errorCode && Object.hasOwn(CASE_ACTION_ERROR_MESSAGES, errorCode)) {
    return CASE_ACTION_ERROR_MESSAGES[errorCode];
  }
  return error;
}

function isCaseConflictError(error: ApiError): boolean {
  if (error.status !== 409) return false;
  return !error.code
    || error.code === 'concurrency_conflict'
    || error.code === 'candidate_stale'
    || error.code === 'invalid_state_transition';
}

function isMatchingConflictError(error: ApiError): boolean {
  if (error.status !== 409) return false;
  return !error.code || error.code === 'candidate_stale' || error.code === 'concurrency_conflict';
}

function collectReportEvidence(reports: PmCaseReport[]): Array<{
  evidenceId: string;
  reportId: string;
  reporter: string;
  isSupplement: boolean;
  photo: PmEvidencePhoto;
}> {
  const result: Array<{
    evidenceId: string;
    reportId: string;
    reporter: string;
    isSupplement: boolean;
    photo: PmEvidencePhoto;
  }> = [];
  const seen = new Set<string>();
  for (const report of reports) {
    const reporter = report.reporterDisplayName || 'Người phản ánh';
    for (const photo of report.originalEvidence ?? []) {
      if (!seen.has(photo.evidenceId)) {
        seen.add(photo.evidenceId);
        result.push({evidenceId: photo.evidenceId, reportId: report.reportId, reporter, isSupplement: false, photo});
      }
    }
    for (const sup of report.supplements ?? []) {
      for (const photo of sup.evidence ?? []) {
        if (!seen.has(photo.evidenceId)) {
          seen.add(photo.evidenceId);
          result.push({evidenceId: photo.evidenceId, reportId: report.reportId, reporter, isSupplement: true, photo});
        }
      }
    }
  }
  return result;
}

export function CasePmActions({
  caseRecord,
  reports,
  projectCases,
  onRefreshCase,
  onOpenCase,
}: {
  caseRecord: PmCaseRecord;
  reports: PmCaseReport[];
  projectCases: PmCaseRecord[];
  onRefreshCase: () => Promise<PmCaseRecord | undefined>;
  onOpenCase?: (caseId: string) => void;
}) {
  const {capabilities} = usePreviewConfig();
  const [activeTab, setActiveTab] = useState<PmActionTab | null>(null);
  const [notice, setNotice] = useState<{text: string; splitCaseId?: string} | null>(null);
  const [denied, setDenied] = useState(false);
  const noticeRef = useRef<HTMLDivElement>(null);

  const canManage = Boolean(capabilities.managePmCases) && !denied;
  const statusUpper = caseRecord.status.toUpperCase();
  const isClosed = statusUpper === 'CONCLUDED' || statusUpper === 'LINKED';
  const hasValidVersion = isPmRowVersion(caseRecord.version ?? '');

  const announceSuccess = useCallback((text: string, splitCaseId?: string) => {
    setNotice({text, splitCaseId});
    setActiveTab(null);
    requestAnimationFrame(() => noticeRef.current?.focus({preventScroll: true}));
  }, []);

  const toggleTab = (tab: PmActionTab) => {
    setNotice(null);
    setActiveTab(prev => (prev === tab ? null : tab));
  };

  return (
    <section className="pmCaseActionsBox" aria-label="Thao tác xử lý hồ sơ phản ánh">
      <div className="pmCaseActionsHeader">
        <div>
          <h3 className="pmCaseSectionTitle pmCaseActionsTitle">Thao tác xử lý hồ sơ (PM)</h3>
          <p className="pmCaseActionsHint">
            Gộp phản ánh cùng sự vụ, tách hồ sơ riêng, ghi nhận kết luận hoặc công bố kết quả xử lý.
          </p>
        </div>
      </div>

      {notice && (
        <div className="pmCaseSuccessBanner" role="status" ref={noticeRef} tabIndex={-1}>
          <span>{notice.text}</span>
          {notice.splitCaseId && onOpenCase && (
            <button
              type="button"
              className="pmCasesLinkBtn"
              onClick={() => onOpenCase(notice.splitCaseId!)}
            >
              Mở hồ sơ mới tách
            </button>
          )}
        </div>
      )}

      {!canManage ? (
        <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể thực hiện thao tác xử lý hồ sơ phản ánh." />
      ) : (
        <>
          <div className="pmCaseActionTabs" role="tablist" aria-label="Chọn thao tác hồ sơ">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'link'}
              className={`pmCaseActionTab${activeTab === 'link' ? ' pmCaseActionTabActive' : ''}`}
              onClick={() => toggleTab('link')}
            >
              Gộp phản ánh
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'split'}
              className={`pmCaseActionTab${activeTab === 'split' ? ' pmCaseActionTabActive' : ''}`}
              onClick={() => toggleTab('split')}
            >
              Tách hồ sơ
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'conclude'}
              className={`pmCaseActionTab${activeTab === 'conclude' ? ' pmCaseActionTabActive' : ''}`}
              onClick={() => toggleTab('conclude')}
            >
              Kết luận
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'publish'}
              className={`pmCaseActionTab${activeTab === 'publish' ? ' pmCaseActionTabActive' : ''}`}
              onClick={() => toggleTab('publish')}
            >
              Công bố
            </button>
          </div>

          {!hasValidVersion && activeTab && (
            <div className="pmCasesErrorBanner" role="alert">
              <span>Thiếu phiên bản hiện tại của hồ sơ. Hãy tải lại trước khi thực hiện thao tác.</span>
            </div>
          )}

          {hasValidVersion && activeTab === 'link' && (
            <LinkReportsForm
              caseRecord={caseRecord}
              projectCases={projectCases}
              isClosed={isClosed}
              onRefreshCase={onRefreshCase}
              onDenied={() => setDenied(true)}
              onSuccess={() => announceSuccess('Đã gộp phản ánh vào hồ sơ hiện tại.')}
              onClose={() => setActiveTab(null)}
            />
          )}

          {hasValidVersion && activeTab === 'split' && (
            <SplitReportsForm
              caseRecord={caseRecord}
              reports={reports}
              isClosed={isClosed}
              onRefreshCase={onRefreshCase}
              onDenied={() => setDenied(true)}
              onSuccess={splitCase => announceSuccess('Đã tách phản ánh sang hồ sơ mới.', splitCase.id)}
              onClose={() => setActiveTab(null)}
            />
          )}

          {hasValidVersion && activeTab === 'conclude' && (
            <ConcludeCaseForm
              caseRecord={caseRecord}
              reports={reports}
              isClosed={isClosed}
              onRefreshCase={onRefreshCase}
              onDenied={() => setDenied(true)}
              onSuccess={() => announceSuccess('Đã ghi nhận kết luận cho hồ sơ phản ánh.')}
              onClose={() => setActiveTab(null)}
            />
          )}

          {hasValidVersion && activeTab === 'publish' && (
            <PublishCaseForm
              caseRecord={caseRecord}
              reports={reports}
              onRefreshCase={onRefreshCase}
              onDenied={() => setDenied(true)}
              onSuccess={() => announceSuccess('Đã công bố kết quả xử lý phản ánh.')}
              onClose={() => setActiveTab(null)}
            />
          )}
        </>
      )}
    </section>
  );
}

function LinkReportsForm({
  caseRecord,
  projectCases,
  isClosed,
  onRefreshCase,
  onDenied,
  onSuccess,
  onClose,
}: {
  caseRecord: PmCaseRecord;
  projectCases: PmCaseRecord[];
  isClosed: boolean;
  onRefreshCase: () => Promise<PmCaseRecord | undefined>;
  onDenied: () => void;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const linkableCases = useMemo(
    () => projectCases.filter(c => {
      const st = c.status.toUpperCase();
      return c.id !== caseRecord.id
        && st !== 'CONCLUDED'
        && st !== 'LINKED'
        && (c.reportIds?.length ?? 0) > 0
        && isPmRowVersion(c.version ?? '');
    }),
    [projectCases, caseRecord.id],
  );
  const dupCases = useMemo(() => duplicatedPrefixes(linkableCases.map(c => c.id)), [linkableCases]);

  const [sourceCaseId, setSourceCaseId] = useState(() => linkableCases[0]?.id ?? '');
  const selectedSource = linkableCases.find(c => c.id === sourceCaseId) ?? linkableCases[0];
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>(() => selectedSource?.reportIds ?? []);
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');

  useEffect(() => {
    if (!selectedSource) {
      setSelectedReportIds([]);
      return;
    }
    setSourceCaseId(selectedSource.id);
    setSelectedReportIds(prev => {
      const valid = prev.filter(id => selectedSource.reportIds.includes(id));
      return valid.length > 0 ? valid : [...selectedSource.reportIds];
    });
  }, [selectedSource?.id]);

  const refreshLatest = useCallback(async () => {
    setRefreshing(true);
    setRefreshError('');
    try {
      await onRefreshCase();
    } catch (cause) {
      setRefreshError(errorText(cause));
    } finally {
      setRefreshing(false);
    }
  }, [onRefreshCase]);

  const command = usePmCommand<PmCaseRecord>(
    () => {
      void refreshLatest().then(() => onSuccess());
    },
    () => {
      void refreshLatest();
    },
    isCaseConflictError,
  );

  useEffect(() => {
    if (command.denied) onDenied();
  }, [command.denied, onDenied]);

  if (isClosed) {
    return (
      <p className="pmCaseActionNote">
        Hồ sơ đã kết luận hoặc đã liên kết nên không thể gộp thêm phản ánh mới.
      </p>
    );
  }

  if (linkableCases.length === 0) {
    return (
      <p className="pmCaseActionNote">
        Chưa có hồ sơ đang mở khác trong trang danh sách dự án để gộp phản ánh sang hồ sơ này.
      </p>
    );
  }

  const dupReports = duplicatedPrefixes(selectedSource?.reportIds ?? []);
  const locked = command.busy || command.canReplay || command.denied || refreshing;

  function toggleReport(reportId: string) {
    setSelectedReportIds(prev => (
      prev.includes(reportId) ? prev.filter(id => id !== reportId) : [...prev, reportId]
    ));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked || !selectedSource) return;
    const trimmed = reason.trim();
    if (selectedReportIds.length === 0) {
      setValidation('Chọn ít nhất 1 phản ánh từ hồ sơ nguồn để gộp.');
      return;
    }
    if (!trimmed) {
      setValidation('Nhập lý do gộp phản ánh.');
      return;
    }
    setValidation('');
    void command.send(buildCaseLinkCommand(caseRecord.id, caseRecord.version, {
      reportIds: selectedReportIds,
      sourceCaseVersions: {[selectedSource.id]: selectedSource.version},
      reason: trimmed,
    }));
  }

  const errorMessage = validation || refreshError || resolveCommandError(command.error, command.errorCode);

  return (
    <form className="pmCaseActionForm" aria-label="Biểu mẫu gộp phản ánh vào hồ sơ" onSubmit={handleSubmit}>
      <label className="pmCaseField">
        <span>Hồ sơ nguồn cần gộp</span>
        <select
          disabled={locked}
          value={selectedSource?.id ?? ''}
          onChange={e => {
            const nextId = e.target.value;
            setSourceCaseId(nextId);
            const nextSource = linkableCases.find(c => c.id === nextId);
            setSelectedReportIds(nextSource ? [...nextSource.reportIds] : []);
          }}
        >
          {linkableCases.map(item => {
            const short = formatShortId(item.id, dupCases.has(item.id.slice(0, 4).toLowerCase()));
            const statusText = CASE_STATUS_SHORT[item.status.toUpperCase()] ?? 'Đang xử lý';
            return (
              <option key={item.id} value={item.id}>
                Hồ sơ #{short} ({item.reportIds.length} phản ánh · {statusText})
              </option>
            );
          })}
        </select>
      </label>

      {selectedSource && (
        <fieldset className="pmCaseCheckGroup" disabled={locked}>
          <legend>Chọn phản ánh cần chuyển sang hồ sơ hiện tại</legend>
          <div className="pmCaseCheckList">
            {selectedSource.reportIds.map(reportId => (
              <label key={reportId} className="pmCaseCheckItem">
                <input
                  type="checkbox"
                  checked={selectedReportIds.includes(reportId)}
                  onChange={() => toggleReport(reportId)}
                />
                <span>Phản ánh</span>
                <ShortId value={reportId} label="mã phản ánh nguồn" disambiguate={dupReports} compact />
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <label className="pmCaseField">
        <span>Lý do gộp phản ánh</span>
        <textarea
          required
          rows={2}
          maxLength={1000}
          disabled={locked}
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Nêu căn cứ gộp phản ánh cùng vị trí hoặc cùng sự vụ"
        />
      </label>

      {errorMessage && (
        <p className="pmCaseFormAlert" role="alert">{errorMessage}</p>
      )}

      <div className="pmCaseFormButtons">
        <button type="button" className="pmCasesLinkBtn" disabled={locked} onClick={onClose}>
          Hủy
        </button>
        {command.canReplay ? (
          <button
            type="button"
            className="primary pmCasePrimaryBtn"
            disabled={command.busy}
            onClick={() => void command.send()}
          >
            Gửi lại cùng yêu cầu
          </button>
        ) : (
          <button
            type="submit"
            className="primary pmCasePrimaryBtn"
            disabled={locked || selectedReportIds.length === 0 || !reason.trim()}
          >
            {command.busy ? 'Đang gộp…' : 'Xác nhận gộp phản ánh'}
          </button>
        )}
      </div>
    </form>
  );
}

function SplitReportsForm({
  caseRecord,
  reports,
  isClosed,
  onRefreshCase,
  onDenied,
  onSuccess,
  onClose,
}: {
  caseRecord: PmCaseRecord;
  reports: PmCaseReport[];
  isClosed: boolean;
  onRefreshCase: () => Promise<PmCaseRecord | undefined>;
  onDenied: () => void;
  onSuccess: (splitCase: PmCaseRecord) => void;
  onClose: () => void;
}) {
  const activeReportIds = caseRecord.reportIds ?? [];
  const dupReports = useMemo(() => duplicatedPrefixes(activeReportIds), [activeReportIds]);
  const reportMap = useMemo(() => new Map(reports.map(r => [r.reportId, r])), [reports]);

  const [selectedReportIds, setSelectedReportIds] = useState<string[]>(() => (
    activeReportIds.length >= 2 ? [activeReportIds[activeReportIds.length - 1]] : []
  ));
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');

  useEffect(() => {
    setSelectedReportIds(prev => prev.filter(id => activeReportIds.includes(id)));
  }, [activeReportIds.join(',')]);

  const refreshLatest = useCallback(async () => {
    setRefreshing(true);
    setRefreshError('');
    try {
      await onRefreshCase();
    } catch (cause) {
      setRefreshError(errorText(cause));
    } finally {
      setRefreshing(false);
    }
  }, [onRefreshCase]);

  const command = usePmCommand<PmCaseRecord>(
    created => {
      void refreshLatest().then(() => onSuccess(created));
    },
    () => {
      void refreshLatest();
    },
    isCaseConflictError,
  );

  useEffect(() => {
    if (command.denied) onDenied();
  }, [command.denied, onDenied]);

  if (isClosed) {
    return (
      <p className="pmCaseActionNote">
        Hồ sơ đã kết luận hoặc đã liên kết nên không thể tách phản ánh.
      </p>
    );
  }

  if (activeReportIds.length < 2) {
    return (
      <p className="pmCaseActionNote">
        Hồ sơ cần có ít nhất 2 phản ánh đang hoạt động mới có thể tách sang hồ sơ riêng.
      </p>
    );
  }

  const locked = command.busy || command.canReplay || command.denied || refreshing;
  const isProperSubset = selectedReportIds.length > 0 && selectedReportIds.length < activeReportIds.length;

  function toggleReport(reportId: string) {
    setSelectedReportIds(prev => (
      prev.includes(reportId) ? prev.filter(id => id !== reportId) : [...prev, reportId]
    ));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (!isProperSubset) {
      setValidation('Chọn ít nhất 1 phản ánh để tách và giữ lại ít nhất 1 phản ánh ở hồ sơ gốc.');
      return;
    }
    const trimmed = reason.trim();
    if (!trimmed) {
      setValidation('Nhập lý do tách hồ sơ.');
      return;
    }
    setValidation('');
    void command.send(buildCaseSplitCommand(caseRecord.id, caseRecord.version, {
      reportIds: selectedReportIds,
      reason: trimmed,
    }));
  }

  const errorMessage = validation || refreshError || resolveCommandError(command.error, command.errorCode);

  return (
    <form className="pmCaseActionForm" aria-label="Biểu mẫu tách phản ánh sang hồ sơ riêng" onSubmit={handleSubmit}>
      <fieldset className="pmCaseCheckGroup" disabled={locked}>
        <legend>Chọn phản ánh tách sang hồ sơ mới (giữ lại ít nhất 1 phản ánh ở hồ sơ gốc)</legend>
        <div className="pmCaseCheckList">
          {activeReportIds.map(reportId => {
            const detail = reportMap.get(reportId);
            return (
              <label key={reportId} className="pmCaseCheckItem">
                <input
                  type="checkbox"
                  checked={selectedReportIds.includes(reportId)}
                  onChange={() => toggleReport(reportId)}
                />
                <span>{detail?.reporterDisplayName || 'Phản ánh'}</span>
                <ShortId value={reportId} label="mã phản ánh cần tách" disambiguate={dupReports} compact />
              </label>
            );
          })}
        </div>
      </fieldset>

      {selectedReportIds.length === activeReportIds.length && (
        <p className="pmCaseActionNote">
          Hãy bỏ chọn ít nhất 1 phản ánh để giữ lại ở hồ sơ gốc.
        </p>
      )}

      <label className="pmCaseField">
        <span>Lý do tách hồ sơ</span>
        <textarea
          required
          rows={2}
          maxLength={1000}
          disabled={locked}
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Nêu rõ vì sao phản ánh này thuộc vị trí hoặc sự vụ khác"
        />
      </label>

      {errorMessage && (
        <p className="pmCaseFormAlert" role="alert">{errorMessage}</p>
      )}

      <div className="pmCaseFormButtons">
        <button type="button" className="pmCasesLinkBtn" disabled={locked} onClick={onClose}>
          Hủy
        </button>
        {command.canReplay ? (
          <button
            type="button"
            className="primary pmCasePrimaryBtn"
            disabled={command.busy}
            onClick={() => void command.send()}
          >
            Gửi lại cùng yêu cầu
          </button>
        ) : (
          <button
            type="submit"
            className="primary pmCasePrimaryBtn"
            disabled={locked || !isProperSubset || !reason.trim()}
          >
            {command.busy ? 'Đang tách…' : 'Xác nhận tách hồ sơ'}
          </button>
        )}
      </div>
    </form>
  );
}

function ConcludeCaseForm({
  caseRecord,
  reports,
  isClosed,
  onRefreshCase,
  onDenied,
  onSuccess,
  onClose,
}: {
  caseRecord: PmCaseRecord;
  reports: PmCaseReport[];
  isClosed: boolean;
  onRefreshCase: () => Promise<PmCaseRecord | undefined>;
  onDenied: () => void;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const allEvidence = useMemo(() => collectReportEvidence(reports), [reports]);
  const [outcome, setOutcome] = useState<PmCaseConclusionOutcome>('CONFIRMED');
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>(() => allEvidence.map(e => e.evidenceId));
  const [extraDefectIds, setExtraDefectIds] = useState<string[]>([]);
  const [defectDraft, setDefectDraft] = useState('');
  const [defectDraftError, setDefectDraftError] = useState('');
  const [selectedDefectIds, setSelectedDefectIds] = useState<string[]>(() => [...(caseRecord.defectIds ?? [])]);
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const {options: projectDefects, verifiedOptions: verifiedDefects, loading: defectsLoading} = useProjectDefects(caseRecord.projectId ?? '');
  const otherDefects = useMemo(() => projectDefects.filter(d => !d.verified), [projectDefects]);

  const availableDefectIds = useMemo(() => {
    const merged = [...(caseRecord.defectIds ?? []), ...extraDefectIds];
    return [...new Set(merged)];
  }, [caseRecord.defectIds, extraDefectIds]);

  const dupEvidence = useMemo(() => duplicatedPrefixes(allEvidence.map(e => e.evidenceId)), [allEvidence]);
  const dupDefects = useMemo(() => duplicatedPrefixes(availableDefectIds), [availableDefectIds]);

  const refreshLatest = useCallback(async () => {
    setRefreshing(true);
    setRefreshError('');
    try {
      await onRefreshCase();
    } catch (cause) {
      setRefreshError(errorText(cause));
    } finally {
      setRefreshing(false);
    }
  }, [onRefreshCase]);

  const command = usePmCommand<PmCaseRecord>(
    () => {
      void refreshLatest().then(() => onSuccess());
    },
    () => {
      void refreshLatest();
    },
    isCaseConflictError,
  );

  useEffect(() => {
    if (command.denied) onDenied();
  }, [command.denied, onDenied]);

  if (isClosed) {
    return (
      <p className="pmCaseActionNote">
        Hồ sơ đã ở trạng thái kết thúc ({CASE_STATUS_SHORT[caseRecord.status.toUpperCase()] ?? 'Đã xử lý'}).
      </p>
    );
  }

  const locked = command.busy || command.canReplay || command.denied || refreshing;

  function toggleEvidence(id: string) {
    setSelectedEvidenceIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }

  function toggleDefect(id: string) {
    setSelectedDefectIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  }

  function addDefectId() {
    const trimmed = defectDraft.trim();
    if (!isUuid(trimmed)) {
      setDefectDraftError('Mã khiếm khuyết chưa đúng định dạng hợp lệ.');
      return;
    }
    setDefectDraftError('');
    setDefectDraft('');
    if (!availableDefectIds.includes(trimmed)) {
      setExtraDefectIds(prev => [...prev, trimmed]);
    }
    if (!selectedDefectIds.includes(trimmed)) {
      setSelectedDefectIds(prev => [...prev, trimmed]);
    }
  }

  const needsEvidence = outcome === 'CONFIRMED' || outcome === 'NO_DEFECT';
  const needsDefects = outcome === 'CONFIRMED';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (needsDefects && selectedDefectIds.length === 0) {
      setValidation('Kết luận có khiếm khuyết yêu cầu chọn ít nhất 1 khiếm khuyết đã xác minh.');
      return;
    }
    if (needsEvidence && selectedEvidenceIds.length === 0) {
      setValidation('Cần chọn ít nhất 1 ảnh minh chứng làm căn cứ kết luận.');
      return;
    }
    const trimmed = reason.trim();
    if (!trimmed) {
      setValidation('Nhập lý do kết luận hồ sơ.');
      return;
    }
    setValidation('');
    void command.send(buildCaseConclusionCommand(caseRecord.id, caseRecord.version, {
      outcome,
      defectIds: outcome === 'NO_DEFECT' ? [] : selectedDefectIds,
      evidenceIds: selectedEvidenceIds,
      reason: trimmed,
    }));
  }

  const errorMessage = validation || refreshError || resolveCommandError(command.error, command.errorCode);
  const canSubmit = !locked
    && Boolean(reason.trim())
    && (!needsDefects || selectedDefectIds.length > 0)
    && (!needsEvidence || selectedEvidenceIds.length > 0);

  return (
    <form className="pmCaseActionForm" aria-label="Biểu mẫu kết luận hồ sơ phản ánh" onSubmit={handleSubmit}>
      <label className="pmCaseField">
        <span>Kết quả kết luận</span>
        <select
          disabled={locked}
          value={outcome}
          onChange={e => {
            setOutcome(e.target.value as PmCaseConclusionOutcome);
            setValidation('');
          }}
        >
          <option value="CONFIRMED">{CONCLUSION_OUTCOME_LABELS.CONFIRMED}</option>
          <option value="NO_DEFECT">{CONCLUSION_OUTCOME_LABELS.NO_DEFECT}</option>
          <option value="NEEDS_EVIDENCE">{CONCLUSION_OUTCOME_LABELS.NEEDS_EVIDENCE}</option>
        </select>
      </label>

      {outcome !== 'NO_DEFECT' && (
        <fieldset className="pmCaseCheckGroup" disabled={locked}>
          <legend>
            Khiếm khuyết căn cứ {needsDefects ? '(bắt buộc)' : '(tùy chọn)'}
          </legend>
          {availableDefectIds.length > 0 ? (
            <div className="pmCaseCheckList">
              {availableDefectIds.map(defectId => (
                <label key={defectId} className="pmCaseCheckItem">
                  <input
                    type="checkbox"
                    checked={selectedDefectIds.includes(defectId)}
                    onChange={() => toggleDefect(defectId)}
                  />
                  <span>Khiếm khuyết</span>
                  <ShortId value={defectId} label="mã khiếm khuyết" disambiguate={dupDefects} compact />
                </label>
              ))}
            </div>
          ) : (
            <p className="pmCaseActionNote">Chưa có khiếm khuyết gắn sẵn trên hồ sơ. Thêm mã khiếm khuyết đã xác minh bên dưới.</p>
          )}
          <div className="pmCaseInlineAdd">
            <select
              aria-label="Chọn khiếm khuyết đã duyệt từ dự án"
              value=""
              disabled={locked || defectsLoading}
              onChange={e => {
                const picked = e.target.value;
                if (!picked) return;
                setDefectDraftError('');
                if (!availableDefectIds.includes(picked)) setExtraDefectIds(prev => [...prev, picked]);
                if (!selectedDefectIds.includes(picked)) setSelectedDefectIds(prev => [...prev, picked]);
              }}
            >
              <option value="">
                {defectsLoading
                  ? 'Đang tải danh sách khiếm khuyết…'
                  : projectDefects.length > 0
                    ? `— Chọn khiếm khuyết (${verifiedDefects.length} đã duyệt / ${projectDefects.length} tổng) —`
                    : '— Chưa có khiếm khuyết nào trong dự án —'}
              </option>
              {verifiedDefects.length > 0 && (
                <optgroup label="Đã xác minh / duyệt sau phân tích AI">
                  {verifiedDefects.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                </optgroup>
              )}
              {otherDefects.length > 0 && (
                <optgroup label="Khiếm khuyết khác trong dự án">
                  {otherDefects.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
                </optgroup>
              )}
            </select>
          </div>
          {defectDraftError && <p className="pmCaseFormAlert" role="alert">{defectDraftError}</p>}
        </fieldset>
      )}

      <fieldset className="pmCaseCheckGroup" disabled={locked}>
        <legend>
          Minh chứng căn cứ {needsEvidence ? '(bắt buộc)' : '(tùy chọn)'}
        </legend>
        {allEvidence.length > 0 ? (
          <div className="pmCaseCheckList">
            {allEvidence.map(item => (
              <label key={item.evidenceId} className="pmCaseCheckItem">
                <input
                  type="checkbox"
                  checked={selectedEvidenceIds.includes(item.evidenceId)}
                  onChange={() => toggleEvidence(item.evidenceId)}
                />
                <span>{item.isSupplement ? 'Ảnh bổ sung' : 'Ảnh gốc'}</span>
                <ShortId value={item.evidenceId} label="mã minh chứng" disambiguate={dupEvidence} compact />
              </label>
            ))}
          </div>
        ) : (
          <p className="pmCaseActionNote">Hồ sơ chưa có ảnh minh chứng đính kèm.</p>
        )}
      </fieldset>

      <label className="pmCaseField">
        <span>Lý do kết luận</span>
        <textarea
          required
          rows={2}
          maxLength={1000}
          disabled={locked}
          value={reason}
          onChange={e => setReason(e.target.value)}
          placeholder="Nêu tóm tắt kết quả xác minh và căn cứ kết luận hồ sơ"
        />
      </label>

      {errorMessage && (
        <p className="pmCaseFormAlert" role="alert">{errorMessage}</p>
      )}

      <div className="pmCaseFormButtons">
        <button type="button" className="pmCasesLinkBtn" disabled={locked} onClick={onClose}>
          Hủy
        </button>
        {command.canReplay ? (
          <button
            type="button"
            className="primary pmCasePrimaryBtn"
            disabled={command.busy}
            onClick={() => void command.send()}
          >
            Gửi lại cùng yêu cầu
          </button>
        ) : (
          <button type="submit" className="primary pmCasePrimaryBtn" disabled={!canSubmit}>
            {command.busy ? 'Đang lưu kết luận…' : 'Xác nhận kết luận'}
          </button>
        )}
      </div>
    </form>
  );
}

function PublishCaseForm({
  caseRecord,
  reports,
  onRefreshCase,
  onDenied,
  onSuccess,
  onClose,
}: {
  caseRecord: PmCaseRecord;
  reports: PmCaseReport[];
  onRefreshCase: () => Promise<PmCaseRecord | undefined>;
  onDenied: () => void;
  onSuccess: () => void;
  onClose: () => void;
}) {
  const activeReportIds = caseRecord.reportIds ?? [];
  const allEvidence = useMemo(() => collectReportEvidence(reports), [reports]);
  const reportMap = useMemo(() => new Map(reports.map(r => [r.reportId, r])), [reports]);

  const [selectedReportIds, setSelectedReportIds] = useState<string[]>(() => [...activeReportIds]);
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>(() => allEvidence.map(e => e.evidenceId));
  const [extraDefectIds, setExtraDefectIds] = useState<string[]>([]);
  const [defectDraft, setDefectDraft] = useState('');
  const [defectDraftError, setDefectDraftError] = useState('');
  const [selectedDefectIds, setSelectedDefectIds] = useState<string[]>(() => [...(caseRecord.defectIds ?? [])]);
  const [repairProgressStatus, setRepairProgressStatus] = useState<'' | PmCaseRepairProgressStatus>('');
  const [summary, setSummary] = useState('');
  const [validation, setValidation] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const {options: projectDefects, verifiedOptions: verifiedDefects, loading: defectsLoading} = useProjectDefects(caseRecord.projectId ?? '');
  const otherDefects = useMemo(() => projectDefects.filter(d => !d.verified), [projectDefects]);

  const availableDefectIds = useMemo(() => {
    const merged = [...(caseRecord.defectIds ?? []), ...extraDefectIds];
    return [...new Set(merged)];
  }, [caseRecord.defectIds, extraDefectIds]);

  const dupReports = useMemo(() => duplicatedPrefixes(activeReportIds), [activeReportIds]);
  const dupEvidence = useMemo(() => duplicatedPrefixes(allEvidence.map(e => e.evidenceId)), [allEvidence]);
  const dupDefects = useMemo(() => duplicatedPrefixes(availableDefectIds), [availableDefectIds]);

  const refreshLatest = useCallback(async () => {
    setRefreshing(true);
    setRefreshError('');
    try {
      await onRefreshCase();
    } catch (cause) {
      setRefreshError(errorText(cause));
    } finally {
      setRefreshing(false);
    }
  }, [onRefreshCase]);

  const command = usePmCommand<PmCasePublicationResponse>(
    () => {
      void refreshLatest().then(() => onSuccess());
    },
    () => {
      void refreshLatest();
    },
    isCaseConflictError,
  );

  useEffect(() => {
    if (command.denied) onDenied();
  }, [command.denied, onDenied]);

  const locked = command.busy || command.canReplay || command.denied || refreshing;

  function toggleItem(list: string[], id: string, setter: (next: string[]) => void) {
    setter(list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
  }

  function addDefectId() {
    const trimmed = defectDraft.trim();
    if (!isUuid(trimmed)) {
      setDefectDraftError('Mã khiếm khuyết chưa đúng định dạng hợp lệ.');
      return;
    }
    setDefectDraftError('');
    setDefectDraft('');
    if (!availableDefectIds.includes(trimmed)) {
      setExtraDefectIds(prev => [...prev, trimmed]);
    }
    if (!selectedDefectIds.includes(trimmed)) {
      setSelectedDefectIds(prev => [...prev, trimmed]);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked) return;
    if (selectedReportIds.length === 0) {
      setValidation('Chọn ít nhất 1 phản ánh nhận thông báo công bố.');
      return;
    }
    const trimmed = summary.trim();
    if (!trimmed) {
      setValidation('Nhập nội dung công bố kết quả xử lý phản ánh.');
      return;
    }
    setValidation('');
    void command.send(buildCasePublicationCommand(caseRecord.id, caseRecord.version, {
      reportIds: selectedReportIds,
      defectIds: selectedDefectIds,
      evidenceIds: selectedEvidenceIds,
      summary: trimmed,
      repairProgressStatus: selectedDefectIds.length > 0 && repairProgressStatus ? repairProgressStatus : null,
    }));
  }

  const errorMessage = validation || refreshError || resolveCommandError(command.error, command.errorCode);
  const canSubmit = !locked && selectedReportIds.length > 0 && Boolean(summary.trim());

  return (
    <form className="pmCaseActionForm" aria-label="Biểu mẫu công bố kết quả xử lý phản ánh" onSubmit={handleSubmit}>
      <fieldset className="pmCaseCheckGroup" disabled={locked}>
        <legend>Phản ánh nhận kết quả công bố</legend>
        <div className="pmCaseCheckList">
          {activeReportIds.map(reportId => {
            const detail = reportMap.get(reportId);
            return (
              <label key={reportId} className="pmCaseCheckItem">
                <input
                  type="checkbox"
                  checked={selectedReportIds.includes(reportId)}
                  onChange={() => toggleItem(selectedReportIds, reportId, setSelectedReportIds)}
                />
                <span>{detail?.reporterDisplayName || 'Phản ánh'}</span>
                <ShortId value={reportId} label="mã phản ánh nhận công bố" disambiguate={dupReports} compact />
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="pmCaseCheckGroup" disabled={locked}>
        <legend>Khiếm khuyết công bố (tùy chọn với hồ sơ không có khiếm khuyết)</legend>
        {availableDefectIds.length > 0 && (
          <div className="pmCaseCheckList">
            {availableDefectIds.map(defectId => (
              <label key={defectId} className="pmCaseCheckItem">
                <input
                  type="checkbox"
                  checked={selectedDefectIds.includes(defectId)}
                  onChange={() => toggleItem(selectedDefectIds, defectId, setSelectedDefectIds)}
                />
                <span>Khiếm khuyết</span>
                <ShortId value={defectId} label="mã khiếm khuyết công bố" disambiguate={dupDefects} compact />
              </label>
            ))}
          </div>
        )}
        <div className="pmCaseInlineAdd">
          <select
            aria-label="Chọn khiếm khuyết đã duyệt để công bố"
            value=""
            disabled={locked || defectsLoading}
            onChange={e => {
              const picked = e.target.value;
              if (!picked) return;
              setDefectDraftError('');
              if (!availableDefectIds.includes(picked)) setExtraDefectIds(prev => [...prev, picked]);
              if (!selectedDefectIds.includes(picked)) setSelectedDefectIds(prev => [...prev, picked]);
            }}
          >
            <option value="">
              {defectsLoading
                ? 'Đang tải danh sách khiếm khuyết…'
                : projectDefects.length > 0
                  ? `— Chọn khiếm khuyết (${verifiedDefects.length} đã duyệt / ${projectDefects.length} tổng) —`
                  : '— Chưa có khiếm khuyết nào trong dự án —'}
            </option>
            {verifiedDefects.length > 0 && (
              <optgroup label="Đã xác minh / duyệt sau phân tích AI">
                {verifiedDefects.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </optgroup>
            )}
            {otherDefects.length > 0 && (
              <optgroup label="Khiếm khuyết khác trong dự án">
                {otherDefects.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </optgroup>
            )}
          </select>
        </div>
        {defectDraftError && <p className="pmCaseFormAlert" role="alert">{defectDraftError}</p>}
      </fieldset>

      {allEvidence.length > 0 && (
        <fieldset className="pmCaseCheckGroup" disabled={locked}>
          <legend>Minh chứng đính kèm khi công bố</legend>
          <div className="pmCaseCheckList">
            {allEvidence.map(item => (
              <label key={item.evidenceId} className="pmCaseCheckItem">
                <input
                  type="checkbox"
                  checked={selectedEvidenceIds.includes(item.evidenceId)}
                  onChange={() => toggleItem(selectedEvidenceIds, item.evidenceId, setSelectedEvidenceIds)}
                />
                <span>{item.isSupplement ? 'Ảnh bổ sung' : 'Ảnh gốc'}</span>
                <ShortId value={item.evidenceId} label="mã minh chứng công bố" disambiguate={dupEvidence} compact />
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {selectedDefectIds.length > 0 && (
        <label className="pmCaseField">
          <span>Tiến độ sửa chữa đính kèm (tùy chọn)</span>
          <select
            disabled={locked}
            value={repairProgressStatus}
            onChange={e => setRepairProgressStatus(e.target.value as '' | PmCaseRepairProgressStatus)}
          >
            {REPAIR_PROGRESS_OPTIONS.map(opt => (
              <option key={opt.value || 'none'} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </label>
      )}

      <label className="pmCaseField">
        <span>Nội dung công bố kết quả</span>
        <textarea
          required
          rows={3}
          maxLength={1000}
          disabled={locked}
          value={summary}
          onChange={e => setSummary(e.target.value)}
          placeholder="Nhập thông tin tóm tắt kết quả xử lý sẽ gửi tới người phản ánh"
        />
      </label>

      {errorMessage && (
        <p className="pmCaseFormAlert" role="alert">{errorMessage}</p>
      )}

      <div className="pmCaseFormButtons">
        <button type="button" className="pmCasesLinkBtn" disabled={locked} onClick={onClose}>
          Hủy
        </button>
        {command.canReplay ? (
          <button
            type="button"
            className="primary pmCasePrimaryBtn"
            disabled={command.busy}
            onClick={() => void command.send()}
          >
            Gửi lại cùng yêu cầu
          </button>
        ) : (
          <button type="submit" className="primary pmCasePrimaryBtn" disabled={!canSubmit}>
            {command.busy ? 'Đang công bố…' : 'Công bố kết quả xử lý'}
          </button>
        )}
      </div>
    </form>
  );
}

/**
 * On-demand per-report matching-location viewer & PM confirmation form.
 * Fires GET `/api/v1/projects/{projectId}/reports/{reportId}/matching-location` ONLY when opened.
 */
export function ReportMatchingLocationBox({
  projectId,
  reportId,
  possibleMatches = [],
}: {
  projectId: string;
  reportId: string;
  possibleMatches?: PmPossibleMatchItem[];
}) {
  const {capabilities} = usePreviewConfig();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [data, setData] = useState<PmReportMatchingLocation | null>(null);
  const [selectedEvidenceId, setSelectedEvidenceId] = useState('');
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<string[]>([]);
  const [extraSegmentIds, setExtraSegmentIds] = useState<string[]>([]);
  const [segmentDraft, setSegmentDraft] = useState('');
  const [segmentDraftError, setSegmentDraftError] = useState('');
  const [reason, setReason] = useState('');
  const [validation, setValidation] = useState('');
  const [successNote, setSuccessNote] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const initializedRef = useRef(false);
  const hasDataRef = useRef(false);
  const {options: projectSegments, loading: projectSegmentsLoading} = useProjectAllSegments(projectId);

  const fetchMatchingLocation = useCallback(async (signal?: AbortSignal, seedSelection = false) => {
    if (!hasDataRef.current) setLoading(true);
    else setRefreshing(true);
    setLoadError('');
    try {
      const latest = await loadPmReportMatchingLocation(projectId, reportId, signal);
      if (signal?.aborted) return;
      hasDataRef.current = true;
      setData(latest);
      if (seedSelection && !initializedRef.current) {
        initializedRef.current = true;
        if (latest.confirmation?.evidenceId) {
          setSelectedEvidenceId(latest.confirmation.evidenceId);
        } else {
          const firstGps = latest.evidence.find(e => e.latitude != null && e.longitude != null);
          setSelectedEvidenceId(firstGps?.evidenceId ?? '');
        }
        if (latest.confirmation?.segmentIds?.length) {
          setSelectedSegmentIds(latest.confirmation.segmentIds);
        }
      }
    } catch (cause) {
      if (!signal?.aborted) {
        setLoadError(toCaseworkErrorState(cause).message);
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [projectId, reportId]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetchMatchingLocation(controller.signal, true);
    return () => controller.abort();
  }, [open, projectId, reportId]);

  const command = usePmCommand<PmReportMatchingLocation>(
    () => {
      setSuccessNote('Đã xác nhận vị trí đối chiếu cho báo cáo.');
      void fetchMatchingLocation(undefined, false);
    },
    () => {
      setSuccessNote('');
      void fetchMatchingLocation(undefined, false);
    },
    isMatchingConflictError,
  );

  const segmentOptions = useMemo(() => {
    const map = new Map<string, {id: string; label: string; distanceMeters?: number | null}>();
    for (const item of possibleMatches) {
      if (item.segmentId && isUuid(item.segmentId) && !map.has(item.segmentId)) {
        map.set(item.segmentId, {
          id: item.segmentId,
          label: item.segmentCode || item.roadSectionName || 'Đoạn tuyến gợi ý',
          distanceMeters: item.distanceMeters,
        });
      }
    }
    for (const id of data?.confirmation?.segmentIds ?? []) {
      if (isUuid(id) && !map.has(id)) {
        map.set(id, {id, label: 'Đoạn tuyến đã xác nhận'});
      }
    }
    for (const id of extraSegmentIds) {
      if (isUuid(id) && !map.has(id)) {
        map.set(id, {id, label: 'Đoạn tuyến đã thêm'});
      }
    }
    return [...map.values()];
  }, [possibleMatches, data?.confirmation?.segmentIds, extraSegmentIds]);

  const gpsEvidence = useMemo(
    () => (data?.evidence ?? []).filter(e => e.latitude != null && e.longitude != null),
    [data?.evidence],
  );
  const dupEvidence = useMemo(() => duplicatedPrefixes(gpsEvidence.map(e => e.evidenceId)), [gpsEvidence]);
  const dupSegments = useMemo(() => duplicatedPrefixes(segmentOptions.map(s => s.id)), [segmentOptions]);

  function toggleSegment(segmentId: string) {
    setSelectedSegmentIds(prev => (
      prev.includes(segmentId) ? prev.filter(id => id !== segmentId) : [...prev, segmentId]
    ));
  }

  function addSegment() {
    const trimmed = segmentDraft.trim();
    if (!isUuid(trimmed)) {
      setSegmentDraftError('Mã đoạn tuyến chưa đúng định dạng hợp lệ.');
      return;
    }
    setSegmentDraftError('');
    setSegmentDraft('');
    if (!extraSegmentIds.includes(trimmed)) {
      setExtraSegmentIds(prev => [...prev, trimmed]);
    }
    if (!selectedSegmentIds.includes(trimmed)) {
      setSelectedSegmentIds(prev => [...prev, trimmed]);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || command.busy || command.canReplay || command.denied || refreshing) return;
    const trimmed = reason.trim();
    if (!selectedEvidenceId && selectedSegmentIds.length === 0) {
      setValidation('Chọn ít nhất 1 ảnh có tọa độ GPS hoặc 1 đoạn tuyến để xác nhận vị trí đối chiếu.');
      return;
    }
    if (!trimmed) {
      setValidation('Nhập lý do xác nhận vị trí đối chiếu.');
      return;
    }
    setValidation('');
    setSuccessNote('');
    void command.send(buildReportMatchingLocationCommand(projectId, reportId, {
      sourceVersion: data.sourceVersion,
      geometryVersion: data.geometryVersion,
      evidenceId: selectedEvidenceId || null,
      segmentIds: selectedSegmentIds,
      reason: trimmed,
    }));
  }

  const statusMeta = data
    ? (MATCHING_STATUS_META[data.status.toUpperCase()] ?? {label: 'Đang đối chiếu vị trí', tone: 'neutral' as const})
    : null;
  const locked = command.busy || command.canReplay || command.denied || refreshing;
  const formError = validation || resolveCommandError(command.error, command.errorCode);
  const canConfirm = Boolean(capabilities.managePmCases) && !command.denied;

  return (
    <div className="pmMatchingLocationWrap">
      <button
        type="button"
        className="pmCasesRowBtn"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
      >
        {open ? 'Đóng vị trí đối chiếu' : 'Xác nhận vị trí đối chiếu'}
      </button>

      {open && (
        <div className="pmMatchingLocationPanel" aria-label="Vị trí đối chiếu của báo cáo">
          {loading && !data && <LoadingState label="Đang tải vị trí đối chiếu của báo cáo…" />}
          {loadError && (
            <div className="pmCasesErrorBanner" role="alert">
              <span>{loadError}</span>
              <button
                type="button"
                className="pmCasesLinkBtn"
                onClick={() => void fetchMatchingLocation(undefined, false)}
              >
                Thử lại
              </button>
            </div>
          )}

          {data && (
            <>
              <div className="pmMatchingStatusRow">
                <span className="pmCaseMetaLabel">Trạng thái đối chiếu vị trí</span>
                {statusMeta && <StatusPill tone={statusMeta.tone}>{statusMeta.label}</StatusPill>}
              </div>

              {data.confirmation && (
                <div className="pmMatchingCurrentBox">
                  <div className="pmMatchingCurrentHead">
                    <strong>Lần xác nhận #{data.confirmation.sequence}</strong>
                    <span>{formatDateTime(data.confirmation.confirmedAt)}</span>
                  </div>
                  <p className="pmMatchingCurrentReason">{data.confirmation.reason}</p>
                  <div className="pmMatchingCurrentChips">
                    {data.confirmation.evidenceId && (
                      <span className="pmMatchingChipItem">
                        Ảnh GPS <ShortId value={data.confirmation.evidenceId} label="mã ảnh đã xác nhận" compact />
                      </span>
                    )}
                    {data.confirmation.latitude != null && data.confirmation.longitude != null && (
                      <span className="pmMatchingChipItem">
                        Tọa độ {data.confirmation.latitude.toFixed(5)}, {data.confirmation.longitude.toFixed(5)}
                      </span>
                    )}
                    {data.confirmation.segmentIds.map(segId => (
                      <span key={segId} className="pmMatchingChipItem">
                        Đoạn <ShortId value={segId} label="mã đoạn tuyến đã xác nhận" compact />
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {successNote && (
                <div className="pmCaseSuccessBanner" role="status">
                  <span>{successNote}</span>
                </div>
              )}

              {!canConfirm ? (
                <ReadOnlyBanner note="Phiên này chỉ có quyền xem, không thể xác nhận vị trí đối chiếu của báo cáo." />
              ) : (
                <form
                  className="pmCaseActionForm"
                  aria-label="Biểu mẫu xác nhận vị trí đối chiếu"
                  onSubmit={handleSubmit}
                >
                  <label className="pmCaseField">
                    <span>Ảnh minh chứng có tọa độ GPS (tùy chọn)</span>
                    <select
                      disabled={locked}
                      value={selectedEvidenceId}
                      onChange={e => setSelectedEvidenceId(e.target.value)}
                    >
                      <option value="">Không chọn ảnh GPS (xác nhận theo đoạn tuyến)</option>
                      {gpsEvidence.map(item => {
                        const short = formatShortId(
                          item.evidenceId,
                          dupEvidence.has(item.evidenceId.slice(0, 4).toLowerCase()),
                        );
                        const sourceLabel = item.locationSource
                          ? (LOCATION_SOURCE_LABELS[item.locationSource.toUpperCase()] ?? 'Nguồn vị trí')
                          : 'Nguồn vị trí';
                        return (
                          <option key={item.evidenceId} value={item.evidenceId}>
                            Ảnh #{short} · {item.latitude!.toFixed(5)}, {item.longitude!.toFixed(5)} · {sourceLabel}
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  <fieldset className="pmCaseCheckGroup" disabled={locked}>
                    <legend>Đoạn tuyến áp dụng (tùy chọn nếu đã chọn ảnh GPS)</legend>
                    {segmentOptions.length > 0 && (
                      <div className="pmCaseCheckList">
                        {segmentOptions.map(seg => (
                          <label key={seg.id} className="pmCaseCheckItem">
                            <input
                              type="checkbox"
                              checked={selectedSegmentIds.includes(seg.id)}
                              onChange={() => toggleSegment(seg.id)}
                            />
                            <span>
                              {seg.label}
                              {seg.distanceMeters != null ? ` · ${formatDistance(seg.distanceMeters)}` : ''}
                            </span>
                            <ShortId value={seg.id} label="mã đoạn tuyến" disambiguate={dupSegments} compact />
                          </label>
                        ))}
                      </div>
                    )}
                    <div className="pmCaseInlineAdd">
                      <select
                        aria-label="Chọn đoạn tuyến từ dự án"
                        value=""
                        disabled={locked || projectSegmentsLoading}
                        onChange={e => {
                          const picked = e.target.value;
                          if (!picked) return;
                          setSegmentDraftError('');
                          if (!selectedSegmentIds.includes(picked)) {
                            setSelectedSegmentIds(prev => [...prev, picked]);
                          }
                        }}
                      >
                        <option value="">
                          {projectSegmentsLoading
                            ? 'Đang tải danh sách đoạn tuyến…'
                            : projectSegments.length > 0
                              ? `— Chọn đoạn tuyến trong dự án (${projectSegments.length} đoạn) —`
                              : '— Chưa có đoạn tuyến đã công bố —'}
                        </option>
                        {projectSegments.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </select>
                    </div>
                    {segmentDraftError && <p className="pmCaseFormAlert" role="alert">{segmentDraftError}</p>}
                  </fieldset>

                  <label className="pmCaseField">
                    <span>Lý do xác nhận vị trí đối chiếu</span>
                    <textarea
                      required
                      rows={2}
                      maxLength={2000}
                      disabled={locked}
                      value={reason}
                      onChange={e => setReason(e.target.value)}
                      placeholder="Nêu căn cứ chọn ảnh GPS hoặc đoạn tuyến đối chiếu"
                    />
                  </label>

                  {formError && (
                    <p className="pmCaseFormAlert" role="alert">{formError}</p>
                  )}

                  <div className="pmCaseFormButtons">
                    {command.canReplay ? (
                      <button
                        type="button"
                        className="primary pmCasePrimaryBtn"
                        disabled={command.busy}
                        onClick={() => void command.send()}
                      >
                        Gửi lại cùng yêu cầu
                      </button>
                    ) : (
                      <button
                        type="submit"
                        className="primary pmCasePrimaryBtn"
                        disabled={locked || !reason.trim() || (!selectedEvidenceId && selectedSegmentIds.length === 0)}
                      >
                        {command.busy ? 'Đang lưu vị trí…' : 'Lưu vị trí đối chiếu'}
                      </button>
                    )}
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
