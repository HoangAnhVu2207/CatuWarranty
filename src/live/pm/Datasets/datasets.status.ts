import {ApiError} from '../../core/http';
import {
  DatasetContractError,
  type ClassifiedDatasetError,
  type StatusDisplay,
  type StatusTone,
} from './datasets.types';

const UNKNOWN_LABEL = 'Chưa xác định';

type StatusEntry = {label: string; tone: StatusTone};

const INTEGRITY_MAP: Record<string, StatusEntry> = {
  VERIFIED: {label: 'Đã xác minh toàn vẹn', tone: 'ok'},
  PASSED: {label: 'Đạt kiểm tra toàn vẹn', tone: 'ok'},
  VALID: {label: 'Hợp lệ', tone: 'ok'},
  PENDING: {label: 'Đang chờ kiểm tra', tone: 'wait'},
  PROCESSING: {label: 'Đang kiểm tra toàn vẹn', tone: 'wait'},
  FAILED: {label: 'Lỗi toàn vẹn tệp', tone: 'issue'},
  INVALID: {label: 'Không đạt toàn vẹn', tone: 'issue'},
  REJECTED: {label: 'Bị từ chối', tone: 'issue'},
};

const TELEMETRY_MAP: Record<string, StatusEntry> = {
  EMBEDDED_SRT: {label: 'SRT nhúng trong video', tone: 'ok'},
  PAIRED_SRT: {label: 'SRT ghép cặp', tone: 'ok'},
  EXTERNAL_SRT: {label: 'SRT ngoài', tone: 'ok'},
  AVAILABLE: {label: 'Có dữ liệu GPS', tone: 'ok'},
  MISSING_TELEMETRY: {label: 'Thiếu dữ liệu GPS (Người bay bổ sung)', tone: 'issue'},
  MISSING: {label: 'Thiếu dữ liệu GPS', tone: 'issue'},
  UNAVAILABLE: {label: 'Chưa có dữ liệu GPS', tone: 'neutral'},
  PENDING: {label: 'Đang trích xuất GPS', tone: 'wait'},
  FAILED: {label: 'Lỗi đọc dữ liệu GPS', tone: 'issue'},
};

const PREVIEW_MAP: Record<string, StatusEntry> = {
  READY: {label: 'Bản xem sẵn sàng', tone: 'ok'},
  PENDING: {label: 'Đang chờ tạo bản xem', tone: 'wait'},
  PROCESSING: {label: 'Đang tạo bản xem video', tone: 'wait'},
  FAILED: {label: 'Tạo bản xem thất bại', tone: 'issue'},
  ABSENT: {label: 'Chưa có bản xem video', tone: 'neutral'},
};

const PROCESSING_MAP: Record<string, StatusEntry> = {
  PENDING: {label: 'Đang chờ phân tích', tone: 'wait'},
  QUEUED: {label: 'Đang xếp hàng phân tích', tone: 'wait'},
  ADMITTED: {label: 'Đã tiếp nhận phân tích', tone: 'wait'},
  RUNNING: {label: 'Đang phân tích AI', tone: 'wait'},
  PROCESSING: {label: 'Đang phân tích AI', tone: 'wait'},
  ARTIFACTS_READY: {label: 'Đang lưu kết quả AI', tone: 'wait'},
  ARTIFACTSREADY: {label: 'Đang lưu kết quả AI', tone: 'wait'},
  INGESTED: {label: 'Đã phân tích xong', tone: 'ok'},
  SUCCEEDED: {label: 'Đã hoàn tất xử lý', tone: 'ok'},
  COMPLETED: {label: 'Đã hoàn tất xử lý', tone: 'ok'},
  RETRYABLE_FAILED: {label: 'Lỗi xử lý (có thể thử lại)', tone: 'issue'},
  RETRYABLEFAILED: {label: 'Lỗi xử lý (có thể thử lại)', tone: 'issue'},
  RETRYABLE_FAILURE: {label: 'Lỗi xử lý (có thể thử lại)', tone: 'issue'},
  RETRYABLEFAILURE: {label: 'Lỗi xử lý (có thể thử lại)', tone: 'issue'},
  TERMINAL_FAILED: {label: 'Phân tích thất bại', tone: 'issue'},
  TERMINALFAILED: {label: 'Phân tích thất bại', tone: 'issue'},
  FAILED: {label: 'Xử lý thất bại', tone: 'issue'},
  CANCELLED: {label: 'Đã hủy xử lý', tone: 'neutral'},
  CANCELED: {label: 'Đã hủy xử lý', tone: 'neutral'},
  NOT_STARTED: {label: 'Chưa có lượt xử lý', tone: 'neutral'},
};

const GPS_MAP: Record<string, StatusEntry> = {
  PENDING: {label: 'Đang kiểm tra GPS', tone: 'wait'},
  PASSED: {label: 'GPS đạt', tone: 'ok'},
  SUPPLEMENT_REQUIRED: {label: 'Cần bay bổ sung', tone: 'issue'},
  SYSTEM_RETRY: {label: 'Đang thử kiểm tra GPS lại', tone: 'wait'},
  SYSTEM_ERROR: {label: 'Lỗi kiểm tra GPS', tone: 'issue'},
};

function normalizeStatusKey(code?: string | null): string | null {
  if (typeof code !== 'string') return null;
  const trimmed = code.trim();
  if (!trimmed) return null;
  return trimmed.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[\s-]+/g, '_').toUpperCase();
}

function lookupStatus(map: Record<string, StatusEntry>, code?: string | null): StatusDisplay {
  const key = normalizeStatusKey(code);
  if (!key) {
    return {code: null, label: UNKNOWN_LABEL, tone: 'neutral', isKnown: false};
  }
  const direct = map[key] ?? map[key.replaceAll('_', '')];
  if (!direct) {
    return {code: code?.trim() ?? null, label: UNKNOWN_LABEL, tone: 'neutral', isKnown: false};
  }
  return {code: code?.trim() ?? null, label: direct.label, tone: direct.tone, isKnown: true};
}

export const integrityStatusDisplay = (code?: string | null): StatusDisplay =>
  lookupStatus(INTEGRITY_MAP, code);

export const telemetryStatusDisplay = (code?: string | null): StatusDisplay =>
  lookupStatus(TELEMETRY_MAP, code);

export const previewStatusDisplay = (code?: string | null): StatusDisplay =>
  lookupStatus(PREVIEW_MAP, code);

export const processingStatusDisplay = (code?: string | null): StatusDisplay =>
  lookupStatus(PROCESSING_MAP, code);

export const gpsStatusDisplay = (code?: string | null): StatusDisplay =>
  lookupStatus(GPS_MAP, code);

export function classifyDatasetError(error: unknown): ClassifiedDatasetError {
  if (error instanceof DatasetContractError) {
    return {
      kind: error.kind,
      status: error.status,
      code: null,
      correlation: null,
      message: error.message,
    };
  }

  if (error instanceof ApiError) {
    if (error.status === 401) {
      return {
        kind: 'unauthorized',
        status: 401,
        code: error.code ?? null,
        correlation: error.correlation ?? null,
        message: 'Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại.',
      };
    }
    if (error.status === 403) {
      return {
        kind: 'forbidden',
        status: 403,
        code: error.code ?? null,
        correlation: error.correlation ?? null,
        message: 'Bạn không có quyền xem bộ dữ liệu này trong dự án hiện tại.',
      };
    }
    if (error.status === 404) {
      return {
        kind: 'not_found',
        status: 404,
        code: error.code ?? null,
        correlation: error.correlation ?? null,
        message: 'Không tìm thấy nhiệm vụ khảo sát hoặc bộ dữ liệu trong phạm vi dự án.',
      };
    }
    return {
      kind: 'unknown',
      status: error.status,
      code: error.code ?? null,
      correlation: error.correlation ?? null,
      message: error.message,
    };
  }

  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (lower.includes('kết nối') || lower.includes('phản hồi quá lâu')) {
      return {
        kind: 'network',
        status: null,
        code: null,
        correlation: null,
        message: error.message,
      };
    }
    return {
      kind: 'unknown',
      status: null,
      code: null,
      correlation: null,
      message: error.message,
    };
  }

  return {
    kind: 'unknown',
    status: null,
    code: null,
    correlation: null,
    message: 'Không thể tải dữ liệu lúc này. Vui lòng thử lại.',
  };
}
