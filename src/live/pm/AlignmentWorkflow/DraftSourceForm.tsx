import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {Button} from '../../../components/ui/button';
import {
  classifyMutationError,
  createGeometryDraft,
  createIdempotencyKey,
  previewGeometryDraft,
  submitGeometryDraft,
  updateGeometryDraft,
} from './AlignmentWorkflow.api';
import {
  ALLOWED_ENGINEERING_SRIDS,
  isAllowedEngineeringSrid,
  MAX_GEOJSON_BYTES,
  parseProjectedGeoJson,
  pointsToGeoJsonText,
  type EngineeringSrid,
} from './AlignmentWorkflow.geojson';
import type {
  GeometryDraftInput,
  GeometryDraftView,
  GeometryPoint,
  GeometryPreviewView,
  MutationFailure,
  Readiness,
} from './AlignmentWorkflow.types';
import './DraftSourceForm.scss';

export interface DraftSourceFormProps {
  projectId: string;
  draftPresence: 'absent' | 'editable';
  draft: GeometryDraftView | null;
  readiness: Readiness | null;
  readinessError?: string | null;
  submissionStatus?: string | null;
  /** Independently confirmed project engineering SRID from host/work-package, if available. */
  confirmedEngineeringSrid?: EngineeringSrid | null;
  canEdit?: boolean;
  canPreview?: boolean;
  onDraftSaved: (draft: GeometryDraftView) => void;
  onPreviewLoaded?: (preview: GeometryPreviewView) => void;
  onRefresh: () => void;
}

const EDITABLE_SUBMISSION_STATUSES = new Set(['', 'DRAFT', 'REJECTED']);
const RAW_CODE_PATTERN = /^[A-Z0-9_.-]+$|^[a-z]+(?:_[a-z0-9]+)+$/;

const DRAFT_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Bản nháp',
  SUBMITTED: 'Đã gửi duyệt',
  REJECTED: 'Bị trả lại',
  CONFIRMED: 'Đã xác nhận',
};

const SOURCE_KIND_LABELS: Record<string, string> = {
  COORDINATES: 'Tọa độ phẳng kỹ thuật',
  NATIVE_ALIGNMENT: 'Tim tuyến gốc theo hồ sơ CRS',
  GEOJSON: 'Tệp GeoJSON',
  FILE: 'Tệp kỹ thuật',
  TRACK: 'Quỹ đạo khảo sát',
};

const CRS_STATUS_LABELS: Record<string, string> = {
  APPROVED: 'Đã phê duyệt',
  CANDIDATE: 'Ứng viên (chưa xác thực chính thức)',
};

const SRID_LABELS: Record<EngineeringSrid, string> = {
  32648: 'UTM múi 48N (mã 32648)',
  32649: 'UTM múi 49N (mã 32649)',
};

const KNOWN_WARNING_LABELS: Record<string, string> = {
  WGS84_TRANSFORM_NOT_CONFIGURED:
    'Bản xem trước tọa độ phẳng chưa có lớp chuyển đổi bản đồ nền WGS84; dữ liệu hình học kỹ thuật vẫn hợp lệ.',
};

function labelDraftStatus(status: string | null | undefined): string {
  const key = (status || '').trim().toUpperCase();
  return DRAFT_STATUS_LABELS[key] ?? 'Trạng thái khác';
}

function labelSourceKind(kind: string | null | undefined): string {
  const key = (kind || '').trim().toUpperCase();
  return SOURCE_KIND_LABELS[key] ?? 'Nguồn kỹ thuật khác';
}

function labelCrsStatus(status: string | null | undefined): string {
  const key = (status || '').trim().toUpperCase();
  if (!key) return 'Theo hệ tọa độ kỹ thuật';
  return CRS_STATUS_LABELS[key] ?? 'Chưa xác thực';
}

function labelSrid(srid: number | null | undefined): string {
  if (isAllowedEngineeringSrid(srid)) return SRID_LABELS[srid];
  return 'Hệ tọa độ kỹ thuật khác';
}

function sanitizeReadinessItem(item: string, fallback: string): string {
  const trimmed = item.trim();
  if (!trimmed) return fallback;
  const upper = trimmed.toUpperCase();
  if (KNOWN_WARNING_LABELS[upper]) return KNOWN_WARNING_LABELS[upper];
  if (RAW_CODE_PATTERN.test(trimmed)) return fallback;
  return trimmed;
}

function getNonRoundtrippableReason(draft: GeometryDraftView | null): string | null {
  if (!draft) return null;
  const kind = (draft.sourceKind || '').trim().toUpperCase();
  if (kind !== 'COORDINATES') {
    return 'Bản nháp hiện dùng nguồn kỹ thuật ngoài phạm vi tọa độ phẳng (ví dụ tim tuyến gốc/hồ sơ CRS) nên chỉ hiển thị đọc để không làm mất dữ liệu nguồn gốc.';
  }
  if (!isAllowedEngineeringSrid(draft.sourceCrs)) {
    return 'Bản nháp đang dùng hệ tọa độ ngoài danh sách hỗ trợ nên chỉ hiển thị đọc để bảo toàn hệ tọa độ gốc.';
  }
  if (
    draft.nativeAlignment != null ||
    draft.chainageCalibration != null ||
    draft.sourceFileId != null ||
    draft.trackIndex != null ||
    draft.trackSegmentIndex != null
  ) {
    return 'Bản nháp có dữ liệu căn chỉnh, hiệu chuẩn lý trình hoặc tệp nguồn đính kèm nên chỉ hiển thị đọc để không làm mất dữ liệu kỹ thuật đã lưu.';
  }
  if (Array.isArray(draft.widthProfile) && draft.widthProfile.length > 1) {
    return 'Bản nháp có nhiều đoạn bề rộng khác nhau nên chỉ hiển thị đọc để không làm mất cấu hình bề rộng chi tiết.';
  }
  return null;
}

function initialWidthMeters(draft: GeometryDraftView | null): string {
  const firstWidth = draft?.widthProfile?.[0]?.widthMeters;
  if (typeof firstWidth === 'number' && Number.isFinite(firstWidth) && firstWidth > 0) {
    return String(firstWidth);
  }
  return '12';
}

function initialSurveyWidthMeters(draft: GeometryDraftView | null): string {
  if (
    typeof draft?.surveyWidthMeters === 'number' &&
    Number.isFinite(draft.surveyWidthMeters) &&
    draft.surveyWidthMeters > 0
  ) {
    return String(draft.surveyWidthMeters);
  }
  return '24';
}

function resolveInitialSrid(
  draft: GeometryDraftView | null,
  confirmedEngineeringSrid?: EngineeringSrid | null,
): EngineeringSrid | '' {
  if (draft && isAllowedEngineeringSrid(draft.sourceCrs)) return draft.sourceCrs;
  if (isAllowedEngineeringSrid(confirmedEngineeringSrid)) return confirmedEngineeringSrid;
  return '';
}

export function DraftSourceForm({
  projectId,
  draftPresence,
  draft,
  readiness,
  readinessError,
  submissionStatus,
  confirmedEngineeringSrid,
  canEdit = true,
  canPreview = true,
  onDraftSaved,
  onPreviewLoaded,
  onRefresh,
}: DraftSourceFormProps) {
  const formId = useId();
  const normalizedSubStatus = (submissionStatus || '').trim().toUpperCase();

  const readOnlyReason = useMemo(() => {
    if (!canEdit) {
      return 'Môi trường hiện tại đang khóa thao tác tạo hoặc chỉnh sửa bản nháp tim tuyến.';
    }
    const nonRoundtrippable = getNonRoundtrippableReason(draft);
    if (nonRoundtrippable) return nonRoundtrippable;
    if (normalizedSubStatus && !EDITABLE_SUBMISSION_STATUSES.has(normalizedSubStatus)) {
      if (normalizedSubStatus === 'SUBMITTED') {
        return 'Bản trình đang chờ Giám sát viên duyệt nên tạm khóa chỉnh sửa.';
      }
      if (normalizedSubStatus === 'CONFIRMED') {
        return 'Tim tuyến đã được xác nhận.';
      }
      return 'Trạng thái hồ sơ hiện tại không cho phép chỉnh sửa bản nháp.';
    }
    return null;
  }, [canEdit, draft, normalizedSubStatus]);

  const draftIdentityKey = `${draftPresence}:${draft?.id ?? 'new'}:${draft?.version ?? 'none'}`;
  const isSridPinned = Boolean(
    (draft && isAllowedEngineeringSrid(draft.sourceCrs)) || isAllowedEngineeringSrid(confirmedEngineeringSrid),
  );

  const [selectedSrid, setSelectedSrid] = useState<EngineeringSrid | ''>(() =>
    resolveInitialSrid(draft, confirmedEngineeringSrid),
  );
  const [roadCode, setRoadCode] = useState(draft?.roadCode ?? '');
  const [roadName, setRoadName] = useState(draft?.roadName ?? '');
  const [roadWidth, setRoadWidth] = useState(initialWidthMeters(draft));
  const [surveyWidth, setSurveyWidth] = useState(initialSurveyWidthMeters(draft));
  const [stationOrigin, setStationOrigin] = useState(String(draft?.stationOriginMeters ?? 0));
  const [changeReason, setChangeReason] = useState('');
  const [geoJsonText, setGeoJsonText] = useState(() =>
    draft?.editedCoordinates?.length ? pointsToGeoJsonText(draft.editedCoordinates) : '',
  );
  const [fileName, setFileName] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<MutationFailure | null>(null);
  const [staleConflict, setStaleConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitNotice, setSubmitNotice] = useState('');
  const [previewResult, setPreviewResult] = useState<GeometryPreviewView | null>(null);

  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileReadSeqRef = useRef(0);
  const saveKeyRef = useRef<string>(createIdempotencyKey());
  const previewKeyRef = useRef<string>(createIdempotencyKey());
  const submitKeyRef = useRef<string>(createIdempotencyKey());
  const syncedIdentityRef = useRef<string>(draftIdentityKey);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (draftIdentityKey !== syncedIdentityRef.current) {
      syncedIdentityRef.current = draftIdentityKey;
      setSelectedSrid(resolveInitialSrid(draft, confirmedEngineeringSrid));
      setRoadCode(draft?.roadCode ?? '');
      setRoadName(draft?.roadName ?? '');
      setRoadWidth(initialWidthMeters(draft));
      setSurveyWidth(initialSurveyWidthMeters(draft));
      setStationOrigin(String(draft?.stationOriginMeters ?? 0));
      setGeoJsonText(draft?.editedCoordinates?.length ? pointsToGeoJsonText(draft.editedCoordinates) : '');
      setFileName(null);
      setHasUnsavedChanges(false);
      setStaleConflict(false);
      setMutationError(null);
      setLocalError(null);
      setPreviewResult(null);
      saveKeyRef.current = createIdempotencyKey();
      previewKeyRef.current = createIdempotencyKey();
    }
  }, [draftIdentityKey, draft, confirmedEngineeringSrid]);

  const parsedGeoJson = useMemo(() => {
    if (!geoJsonText.trim()) return null;
    return parseProjectedGeoJson(geoJsonText, selectedSrid === '' ? null : selectedSrid);
  }, [geoJsonText, selectedSrid]);

  const isBusy = saving || previewing;
  const isFormLocked = Boolean(readOnlyReason) || staleConflict || isBusy;
  const previewWarnings = previewResult?.warnings.map(warning =>
    sanitizeReadinessItem(warning, 'Cần kiểm tra lại cảnh báo hình học trước khi gửi duyệt.'),
  ) ?? [];
  const wgs84Warning = KNOWN_WARNING_LABELS.WGS84_TRANSFORM_NOT_CONFIGURED;
  if (previewResult && !previewResult.wgs84Centerline && !previewWarnings.includes(wgs84Warning)) {
    previewWarnings.unshift(wgs84Warning);
  }

  function markInputsChanged() {
    saveKeyRef.current = createIdempotencyKey();
    setHasUnsavedChanges(true);
    setPreviewResult(null);
    setLocalError(null);
    if (mutationError && !mutationError.requiresReload) {
      setMutationError(null);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    const seq = ++fileReadSeqRef.current;
    if (file.size > MAX_GEOJSON_BYTES) {
      setLocalError('Tệp tọa độ vượt quá giới hạn dung lượng cho phép (2 MB).');
      return;
    }
    try {
      const text = await file.text();
      if (!mountedRef.current || fileReadSeqRef.current !== seq) return;
      setFileName(file.name);
      setGeoJsonText(text);
      markInputsChanged();
    } catch {
      if (!mountedRef.current || fileReadSeqRef.current !== seq) return;
      setLocalError('Không thể đọc tệp tọa độ đã chọn.');
    }
  }

  function buildDraftInput(
    points: GeometryPoint[],
    exactLengthMeters: number,
    sourceCrs: EngineeringSrid,
  ): GeometryDraftInput | null {
    const trimmedCode = roadCode.trim();
    if (!trimmedCode) {
      setLocalError('Hãy nhập mã tuyến đường.');
      return null;
    }
    const widthNum = Number(roadWidth);
    if (!Number.isFinite(widthNum) || widthNum <= 0) {
      setLocalError('Bề rộng mặt đường phải là số dương.');
      return null;
    }
    const surveyWidthNum = Number(surveyWidth);
    if (!Number.isFinite(surveyWidthNum) || surveyWidthNum < widthNum) {
      setLocalError('Bề rộng hành lang khảo sát phải lớn hơn hoặc bằng bề rộng mặt đường.');
      return null;
    }
    const stationOriginNum = Number(stationOrigin);
    if (!Number.isFinite(stationOriginNum) || stationOriginNum < 0) {
      setLocalError('Lý trình gốc phải là số không âm.');
      return null;
    }
    if (!Number.isFinite(stationOriginNum + exactLengthMeters)) {
      setLocalError('Tổng lý trình gốc và chiều dài tim tuyến vượt quá giới hạn số hợp lệ.');
      return null;
    }

    return {
      sourceKind: 'COORDINATES',
      sourceCrs,
      stationOriginMeters: stationOriginNum,
      changeReason: changeReason.trim() || (draft ? 'Cập nhật bản nháp tim tuyến' : 'Tạo mới bản nháp tim tuyến'),
      coordinates: points,
      sourceFileId: null,
      trackIndex: null,
      trackSegmentIndex: null,
      widthProfile: [{ fromOffsetMeters: 0, toOffsetMeters: exactLengthMeters, widthMeters: widthNum }],
      surveyWidthMeters: surveyWidthNum,
      roadCode: trimmedCode,
      roadName: roadName.trim() || null,
      routeSystemId: draft?.routeSystemId ?? null,
      routeKind: draft?.routeKind ?? null,
      parentRouteVersionId: draft?.parentRouteVersionId ?? null,
      junctionOffsetMeters: draft?.junctionOffsetMeters ?? null,
      declaredLengthMeters: draft?.declaredLengthMeters ?? null,
      tessellationToleranceMeters: draft?.tessellationToleranceMeters ?? null,
    };
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (isFormLocked || inFlightRef.current) return;

    const parsed = parseProjectedGeoJson(geoJsonText, selectedSrid === '' ? null : selectedSrid);
    if (!parsed.ok) {
      setLocalError(parsed.error);
      return;
    }
    const input = buildDraftInput(parsed.points, parsed.exactLengthMeters, parsed.sourceCrs);
    if (!input) return;

    inFlightRef.current = true;
    setSaving(true);
    setLocalError(null);
    setMutationError(null);
    try {
      const saved = draft
        ? await updateGeometryDraft(projectId, draft.id, draft.version, input, saveKeyRef.current)
        : await createGeometryDraft(projectId, input, saveKeyRef.current);
      if (!mountedRef.current) return;
      saveKeyRef.current = createIdempotencyKey();
      previewKeyRef.current = createIdempotencyKey();
      setHasUnsavedChanges(false);
      setPreviewResult(null);
      onDraftSaved(saved);
    } catch (error) {
      if (!mountedRef.current) return;
      const failure = classifyMutationError(error, 'Chưa thể lưu bản nháp tim tuyến.');
      setMutationError(failure);
      if (failure.requiresReload) {
        setStaleConflict(true);
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  async function handlePreview() {
    if (!draft || !canPreview || isBusy || staleConflict || hasUnsavedChanges || inFlightRef.current) return;
    inFlightRef.current = true;
    setPreviewing(true);
    setMutationError(null);
    try {
      const result = await previewGeometryDraft(projectId, draft.id, previewKeyRef.current);
      if (!mountedRef.current) return;
      previewKeyRef.current = createIdempotencyKey();
      setPreviewResult(result);
      onPreviewLoaded?.(result);
    } catch (error) {
      if (!mountedRef.current) return;
      const failure = classifyMutationError(error, 'Chưa thể xem trước hình học tim tuyến.');
      setMutationError(failure);
      if (failure.requiresReload) {
        setStaleConflict(true);
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setPreviewing(false);
    }
  }

  async function handleSubmitForApproval() {
    if (isFormLocked || isBusy || submitting || staleConflict || inFlightRef.current) return;
    inFlightRef.current = true;
    setSubmitting(true);
    setLocalError(null);
    setMutationError(null);
    setSubmitNotice('');
    try {
      let activeDraft = draft;
      if (!activeDraft || hasUnsavedChanges) {
        const parsed = parseProjectedGeoJson(geoJsonText, selectedSrid === '' ? null : selectedSrid);
        if (!parsed.ok) {
          setLocalError(parsed.error);
          return;
        }
        const input = buildDraftInput(parsed.points, parsed.exactLengthMeters, parsed.sourceCrs);
        if (!input) return;
        activeDraft = activeDraft
          ? await updateGeometryDraft(projectId, activeDraft.id, activeDraft.version, input, saveKeyRef.current)
          : await createGeometryDraft(projectId, input, saveKeyRef.current);
        if (!mountedRef.current) return;
        saveKeyRef.current = createIdempotencyKey();
        previewKeyRef.current = createIdempotencyKey();
        setHasUnsavedChanges(false);
        setPreviewResult(null);
        onDraftSaved(activeDraft);
      }
      if (!activeDraft?.id || !activeDraft.version) {
        setLocalError('Không lấy được phiên bản bản nháp để trình duyệt.');
        return;
      }
      await submitGeometryDraft(projectId, activeDraft.id, activeDraft.version, submitKeyRef.current);
      if (!mountedRef.current) return;
      submitKeyRef.current = createIdempotencyKey();
      setSubmitNotice('Đã trình bản nháp tim tuyến lên Giám sát viên phê duyệt.');
      onRefresh();
    } catch (error) {
      if (!mountedRef.current) return;
      const failure = classifyMutationError(error, 'Chưa thể trình bản nháp tim tuyến lên Giám sát viên.');
      setMutationError(failure);
      if (failure.requiresReload) {
        setStaleConflict(true);
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby={`${formId}-heading`} className="liveWork">
      <header>
        <h2 id={`${formId}-heading`}>
          {draft ? 'Chỉnh sửa bản nháp tim tuyến' : 'Soạn bản nháp tim tuyến'}
        </h2>
        {draft && (
          <p>
            Trạng thái: <strong>{labelDraftStatus(draft.status)}</strong> · Nguồn:{' '}
            <strong>{labelSourceKind(draft.sourceKind)}</strong> · Hệ tọa độ:{' '}
            <strong>{labelSrid(draft.sourceCrs)}</strong>
          </p>
        )}
      </header>

      {readOnlyReason && (
        <div role="status" aria-live="polite">
          {readOnlyReason}
        </div>
      )}

      {staleConflict && (
        <div role="alert">
          <p>{mutationError?.message ?? 'Hồ sơ vừa thay đổi trên máy chủ. Hãy tải lại phiên bản mới nhất trước khi lưu.'}</p>
          <button type="button" onClick={onRefresh}>
            Tải lại dữ liệu mới nhất
          </button>
        </div>
      )}

      {!staleConflict && mutationError && <div role="alert">{mutationError.message}</div>}

      {localError && <div role="alert">{localError}</div>}

      {readinessError && (
        <div role="alert">Không thể xác minh điều kiện sẵn sàng: {readinessError}</div>
      )}

      {readiness && (
        <div role="status" aria-live="polite">
          <strong>Điều kiện gửi duyệt:</strong>{' '}
          {readiness.ready ? 'Đủ điều kiện gửi duyệt' : 'Chưa đủ điều kiện gửi duyệt'} · Hệ tọa độ:{' '}
          {labelCrsStatus(readiness.crsStatus)}
          {readiness.sampleOnly ? ' (Chỉ mẫu)' : ''}
          {readiness.errors.length > 0 && (
            <ul>
              {readiness.errors.map((err, idx) => (
                <li key={idx}>{sanitizeReadinessItem(err, 'Dữ liệu tim tuyến chưa đạt yêu cầu kỹ thuật.')}</li>
              ))}
            </ul>
          )}
          {readiness.warnings.length > 0 && (
            <ul>
              {readiness.warnings.map((warn, idx) => (
                <li key={idx}>{sanitizeReadinessItem(warn, 'Cần kiểm tra lại cảnh báo hình học trước khi gửi duyệt.')}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form onSubmit={handleSave} noValidate>
        <label htmlFor={`${formId}-srid`}>
          Hệ tọa độ kỹ thuật (tọa độ phẳng đã chiếu, không tự chuyển đổi từ WGS84)
          <select
            id={`${formId}-srid`}
            value={selectedSrid}
            disabled={isFormLocked || isSridPinned}
            onChange={e => {
              const val = e.target.value ? Number(e.target.value) : '';
              setSelectedSrid(isAllowedEngineeringSrid(val) ? val : '');
              markInputsChanged();
            }}
            required
          >
            <option value="">Chọn hệ tọa độ kỹ thuật</option>
            {ALLOWED_ENGINEERING_SRIDS.map(srid => (
              <option key={srid} value={srid}>
                {SRID_LABELS[srid]}
              </option>
            ))}
          </select>
        </label>

        <label htmlFor={`${formId}-code`}>
          Mã tuyến đường
          <input
            id={`${formId}-code`}
            type="text"
            value={roadCode}
            disabled={isFormLocked}
            onChange={e => {
              setRoadCode(e.target.value);
              markInputsChanged();
            }}
            placeholder="Ví dụ: R-KENH-DONG"
            required
          />
        </label>

        <label htmlFor={`${formId}-name`}>
          Tên tuyến đường
          <input
            id={`${formId}-name`}
            type="text"
            value={roadName}
            disabled={isFormLocked}
            onChange={e => {
              setRoadName(e.target.value);
              markInputsChanged();
            }}
            placeholder="Ví dụ: Đường Kênh Đông"
          />
        </label>

        <label htmlFor={`${formId}-width`}>
          Bề rộng mặt đường (m)
          <input
            id={`${formId}-width`}
            type="number"
            min="0.5"
            step="0.1"
            value={roadWidth}
            disabled={isFormLocked}
            onChange={e => {
              setRoadWidth(e.target.value);
              markInputsChanged();
            }}
            required
          />
        </label>

        <label htmlFor={`${formId}-survey-width`}>
          Bề rộng hành lang khảo sát (m)
          <input
            id={`${formId}-survey-width`}
            type="number"
            min="1"
            step="0.5"
            value={surveyWidth}
            disabled={isFormLocked}
            onChange={e => {
              setSurveyWidth(e.target.value);
              markInputsChanged();
            }}
            required
          />
        </label>

        <label htmlFor={`${formId}-station`}>
          Lý trình gốc (m)
          <input
            id={`${formId}-station`}
            type="number"
            min="0"
            step="1"
            value={stationOrigin}
            disabled={isFormLocked}
            onChange={e => {
              setStationOrigin(e.target.value);
              markInputsChanged();
            }}
          />
        </label>

        <div className="pmGeometryDraftFile">
          <p id={`${formId}-file-help`}>
            Tệp GeoJSON theo hệ tọa độ kỹ thuật đã chọn (LineString hoặc FeatureCollection, đơn vị mét).
          </p>
          <input
            ref={fileInput}
            hidden
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            disabled={isFormLocked}
            onChange={handleFileChange}
          />
          <div className="pmGeometryDraftActions">
            <Button type="button" variant="outline" className="motion-reduce:transition-none"
              disabled={isFormLocked} aria-describedby={`${formId}-file-help`}
              onClick={() => fileInput.current?.click()}>
              Chọn tệp tọa độ
            </Button>
            <span aria-live="polite">{fileName || 'Chưa chọn tệp'}</span>
          </div>
        </div>

        <label htmlFor={`${formId}-geojson`}>
          Nội dung tọa độ phẳng tim tuyến (X, Y theo hệ tọa độ kỹ thuật đã chọn)
          <textarea
            id={`${formId}-geojson`}
            rows={6}
            value={geoJsonText}
            disabled={isFormLocked}
            onChange={e => {
              setGeoJsonText(e.target.value);
              markInputsChanged();
            }}
            placeholder='{"type":"LineString","coordinates":[[678000,1196000],[678500,1196000]]}'
          />
        </label>

        {parsedGeoJson && (
          <div role="status" aria-live="polite">
            {parsedGeoJson.ok ? (
              <span style={{color: '#166534', fontWeight: 600}}>
                Hợp lệ: {parsedGeoJson.pointCount} điểm
                {parsedGeoJson.autoProjectedFromWgs84
                  ? ` (đã tự chuyển từ WGS84 sang UTM ${parsedGeoJson.sourceCrs})`
                  : ''}
                {' · '}Chiều dài hình học phẳng: {parsedGeoJson.exactLengthMeters.toFixed(2)} m
              </span>
            ) : (
              <span role="alert">{parsedGeoJson.error}</span>
            )}
          </div>
        )}

        <label htmlFor={`${formId}-reason`}>
          Lý do thay đổi
          <input
            id={`${formId}-reason`}
            type="text"
            value={changeReason}
            disabled={isFormLocked}
            onChange={e => {
              setChangeReason(e.target.value);
              markInputsChanged();
            }}
            placeholder="Ví dụ: Cập nhật bề rộng mặt đường theo góp ý giám sát"
          />
        </label>

        {submitNotice && (
          <div role="status" aria-live="polite" className="pmGeometryDraftPreview">
            <strong>{submitNotice}</strong>
          </div>
        )}

        <div className="actions pmGeometryDraftActions">
          <Button type="submit" variant="outline" className="motion-reduce:transition-none motion-reduce:active:transform-none" disabled={isFormLocked || submitting}>
            {saving ? 'Đang lưu bản nháp...' : draft ? 'Cập nhật bản nháp' : 'Lưu bản nháp'}
          </Button>
          {draft && canPreview && (
            <Button
              type="button"
              variant="outline"
              className="motion-reduce:transition-none"
              disabled={isBusy || submitting || staleConflict || hasUnsavedChanges}
              onClick={handlePreview}
            >
              {previewing ? 'Đang xem trước...' : 'Xem trước hình học đã lưu'}
            </Button>
          )}
          {!readOnlyReason && (
            <Button
              type="button"
              className="motion-reduce:transition-none"
              style={{background: '#c2410c', color: '#ffffff'}}
              disabled={isFormLocked || isBusy || submitting || staleConflict}
              onClick={handleSubmitForApproval}
            >
              {submitting
                ? 'Đang trình duyệt...'
                : !draft || hasUnsavedChanges
                  ? 'Lưu & Trình Giám sát duyệt'
                  : 'Trình Giám sát duyệt'}
            </Button>
          )}
        </div>
      </form>

      {previewResult && (
        <div role="status" aria-live="polite" className="pmGeometryDraftPreview">
          <p>
            <strong>Kết quả xem trước:</strong> Chiều dài {previewResult.lengthMeters.toFixed(2)} m · Hệ tọa độ:{' '}
            {labelSrid(previewResult.engineeringSrid)}
            {previewResult.sampleOnly ? ' (Chỉ mẫu)' : ''}
          </p>
          {previewWarnings.length > 0 && (
            <ul>
              {previewWarnings.map((warning, idx) => (
                <li key={idx}>{warning}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
