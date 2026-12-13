import {FIELD_TASK_STATUSES, type FieldTaskListItem, type FieldTaskStatus} from './field.types';

export const TASK_CODE_MAX_LENGTH = 80;
const TASK_CODE_DISPLAY_MAX = 18;

const CANONICAL_STATUS_BY_LOWER = new Map<string, FieldTaskStatus>(
  FIELD_TASK_STATUSES.map(status => [status.toLowerCase(), status]),
);

const STATUS_LABELS: Record<FieldTaskStatus, string> = {
  NewAssigned: 'Mới giao',
  Accepted: 'Đã tiếp nhận',
  Rejected: 'Đã từ chối',
  InProgress: 'Đang thực hiện',
  SupplementRequired: 'Chờ bổ sung',
  Submitted: 'Đã nộp',
  Completed: 'Đã hoàn tất',
  Cancelled: 'Đã hủy',
};

export const FIELD_STATUS_OPTIONS: ReadonlyArray<{value: '' | FieldTaskStatus; label: string}> = [
  {value: '', label: 'Tất cả trạng thái'},
  ...FIELD_TASK_STATUSES.map(status => ({value: status, label: STATUS_LABELS[status]})),
];

/**
 * Normalizes a status string case-insensitively to the canonical PascalCase BE enum.
 * Returns '' for any value outside the 8 documented enums so invalid values are never sent.
 */
export function normalizeFieldStatus(raw?: string | null): FieldTaskStatus | '' {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!cleaned) return '';
  return CANONICAL_STATUS_BY_LOWER.get(cleaned) ?? '';
}

/**
 * Normalizes a taskCode search string for BE query submission (trim + max 80 chars).
 */
export function normalizeTaskCodeSearch(raw?: string | null): string {
  return (raw ?? '').trim().slice(0, TASK_CODE_MAX_LENGTH);
}

/**
 * Formats a BE taskCode (e.g. FIELD-fae0ee) for crisp single-line scanning
 * without exposing overly long strings; full code remains intact for copy/title.
 */
export function formatTaskCodeDisplay(raw?: string | null): string {
  const cleaned = (raw ?? '').trim();
  if (!cleaned) return '';
  if (cleaned.length <= TASK_CODE_DISPLAY_MAX) return cleaned;
  return `${cleaned.slice(0, 10)}…${cleaned.slice(-4)}`;
}

export function fieldStatusLabel(status?: string | null): string {
  const canonical = normalizeFieldStatus(status);
  if (canonical) return STATUS_LABELS[canonical];
  return 'Chưa xác định';
}

export function fieldStatusTone(status?: string | null): 'neutral' | 'ok' | 'wait' | 'issue' {
  const canonical = normalizeFieldStatus(status);
  if (canonical === 'Completed') return 'ok';
  if (canonical === 'SupplementRequired' || canonical === 'Rejected' || canonical === 'Cancelled') return 'issue';
  if (canonical === 'Submitted' || canonical === 'InProgress' || canonical === 'Accepted' || canonical === 'NewAssigned') {
    return 'wait';
  }
  return 'neutral';
}

/**
 * Exact BE 15917215 FieldInspectionWorkflowRepository.cs Purpose enum values:
 * Unknown, DefectVerification, ResearchValidation, PreMeasurement, PostRepair, Verification.
 */
const PURPOSE_LABELS: Record<string, string> = {
  UNKNOWN: 'Chưa xác định',
  DEFECTVERIFICATION: 'Xác minh khiếm khuyết',
  DEFECT_VERIFICATION: 'Xác minh khiếm khuyết',
  RESEARCHVALIDATION: 'Kiểm chứng nghiên cứu',
  RESEARCH_VALIDATION: 'Kiểm chứng nghiên cứu',
  PREMEASUREMENT: 'Đo đạc trước sửa chữa',
  PRE_MEASUREMENT: 'Đo đạc trước sửa chữa',
  POSTREPAIR: 'Kiểm tra sau sửa chữa',
  POST_REPAIR: 'Kiểm tra sau sửa chữa',
  VERIFICATION: 'Xác minh hiện trường',
};

export function fieldPurposeLabel(purpose?: string | null): string {
  const key = (purpose ?? '').trim().replace(/[\s-]+/g, '_').toUpperCase();
  if (!key) return 'Chưa xác định';
  return PURPOSE_LABELS[key] ?? PURPOSE_LABELS[key.replaceAll('_', '')] ?? 'Nhiệm vụ hiện trường';
}

export function fieldModeLabel(mode?: string | null): string {
  const key = (mode ?? '').trim().toUpperCase();
  if (key === 'MEASURE_ONLY' || key === 'MEASUREONLY') return 'Đo đạc độc lập';
  if (key === 'FAST_TRACK' || key === 'FASTTRACK') return 'Xử lý nhanh';
  if (key === 'NORMAL') return 'Sửa chữa thường';
  return '';
}

export function isRepairOwnedFieldTask(
  task: Pick<FieldTaskListItem, 'purpose' | 'mode' | 'repairContext'>,
): boolean {
  if (task.repairContext) return true;
  const purposeKey = (task.purpose ?? '').trim().replace(/[\s_-]+/g, '').toUpperCase();
  if (purposeKey === 'POSTREPAIR') return true;
  const modeKey = (task.mode ?? '').trim().toUpperCase();
  return modeKey === 'NORMAL' || modeKey === 'FAST_TRACK' || modeKey === 'FASTTRACK';
}

export function fieldScopeBadgeLabel(
  task: Pick<FieldTaskListItem, 'purpose' | 'mode' | 'repairContext'>,
): string {
  if (isRepairOwnedFieldTask(task)) {
    const modeText = fieldModeLabel(task.repairContext?.mode ?? task.mode);
    return modeText ? `Thuộc sửa chữa · ${modeText}` : 'Thuộc sửa chữa';
  }
  const modeText = fieldModeLabel(task.mode);
  return modeText || 'Đo đạc hiện trường';
}
