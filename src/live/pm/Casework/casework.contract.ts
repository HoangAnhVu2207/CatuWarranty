import {ApiError} from '../../core/http';
import type {
  PmCaseworkErrorKind,
  PmCaseworkErrorState,
  PmCaseworkMode,
  PmCaseworkQuery,
  PmCaseworkQueryOptions,
  PmScopeGuardResult,
  SourceKind,
} from './casework.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STRICT_INT_RE = /^[1-9]\d*$/;
export const MAX_CASEWORK_PAGE_SIZE = 100;

const ACCESS_DENIED_MESSAGE = 'Bạn không có quyền truy cập hồ sơ của dự án này. Hãy chọn lại dự án thuộc phạm vi phụ trách.';
const SAFE_UNKNOWN_ERROR_MESSAGE = 'Máy chủ chưa xử lý được yêu cầu. Vui lòng thử lại.';
const SAFE_NETWORK_ERROR_MESSAGE = 'Không kết nối được máy chủ. Vui lòng thử lại.';

const VALID_SOURCE_KINDS: ReadonlySet<string> = new Set<SourceKind>([
  'REPORT',
  'AI_DETECTION',
  'FIELD_OBSERVATION',
]);

const CASEWORK_CODE_MESSAGES: Record<string, {kind: PmCaseworkErrorKind; message: string; requiresReload?: boolean}> = {
  source_not_ready: {
    kind: 'source_not_ready',
    message: 'Nguồn dữ liệu hiện trường chưa sẵn sàng để ghi nhận quyết định. Hãy kiểm tra lại trạng thái hồ sơ nguồn.',
  },
  access_forbidden: {
    kind: 'forbidden',
    message: ACCESS_DENIED_MESSAGE,
  },
  csrf_failed: {
    kind: 'precondition_failed',
    message: 'Phiên biểu mẫu đã hết hiệu lực. Hãy tải lại trang rồi thử lại.',
    requiresReload: true,
  },
};

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value.trim());
}

export function isSourceKind(value: string | null | undefined): value is SourceKind {
  return typeof value === 'string' && VALID_SOURCE_KINDS.has(value);
}

/**
 * Builds a host-owned PM hash path under `#/pm/projects/<projectId>`.
 * Does not maintain a parallel routing table; host router owns route resolution.
 */
export function buildPmCaseworkHref(
  projectId: string,
  mode: PmCaseworkMode,
  query?: PmCaseworkQuery,
): string {
  const cleanProjectId = projectId.trim();
  const base = `#/pm/projects/${encodeURIComponent(cleanProjectId)}/${mode}`;
  if (!query) return base;
  const qs = serializeCaseworkQuery(query);
  return qs ? `${base}?${qs}` : base;
}

/**
 * Guards that PM Casework operates within a valid UUID project scope.
 * Missing or invalid project IDs are treated as access denied.
 */
export function assertProjectScope(projectId: string | null | undefined): PmScopeGuardResult {
  const trimmed = projectId?.trim() ?? '';
  if (!isUuid(trimmed)) {
    return {ok: false, reason: 'access_denied', message: ACCESS_DENIED_MESSAGE};
  }
  return {ok: true, projectId: trimmed};
}

/**
 * Guards that a record belongs to the active PM project.
 * Missing, unassigned, or mismatched project IDs are treated as access denied.
 */
export function assertSameProjectRecord(
  activeProjectId: string,
  recordProjectId: string | null | undefined,
): PmScopeGuardResult {
  const scope = assertProjectScope(activeProjectId);
  if (!scope.ok) return scope;
  const recordTrimmed = recordProjectId?.trim() ?? '';
  if (!isUuid(recordTrimmed) || recordTrimmed.toLowerCase() !== scope.projectId.toLowerCase()) {
    return {ok: false, reason: 'access_denied', message: ACCESS_DENIED_MESSAGE};
  }
  return scope;
}

function parseStrictPageSize(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!STRICT_INT_RE.test(trimmed)) return undefined;
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_CASEWORK_PAGE_SIZE) return undefined;
  return value;
}

function parseUuidParam(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return isUuid(trimmed) ? trimmed : undefined;
}

/**
 * Parses untrusted URL query parameters strictly:
 * - All resource IDs must be valid UUIDs.
 * - `pageSize` must be a strict integer in `1..MAX_CASEWORK_PAGE_SIZE`.
 * - `status` is accepted only when validated against `options.allowedStatuses`.
 */
export function parseCaseworkQuery(
  queryString: string,
  options?: PmCaseworkQueryOptions,
): PmCaseworkQuery {
  const raw = queryString.startsWith('?') ? queryString.slice(1) : queryString;
  const params = new URLSearchParams(raw);
  const query: PmCaseworkQuery = {};

  const status = params.get('status')?.trim();
  if (status && options?.allowedStatuses?.has(status)) {
    query.status = status;
  }

  const pageSize = parseStrictPageSize(params.get('pageSize'));
  if (pageSize !== undefined) query.pageSize = pageSize;

  const cursor = params.get('cursor')?.trim();
  if (cursor) query.cursor = cursor;

  const caseId = parseUuidParam(params.get('caseId'));
  if (caseId) query.caseId = caseId;

  const defectId = parseUuidParam(params.get('defectId'));
  if (defectId) query.defectId = defectId;

  const reportId = parseUuidParam(params.get('reportId'));
  if (reportId) query.reportId = reportId;

  const evidenceId = parseUuidParam(params.get('evidenceId'));
  if (evidenceId) query.evidenceId = evidenceId;

  const sourceKind = params.get('sourceKind')?.trim();
  if (isSourceKind(sourceKind)) query.sourceKind = sourceKind;

  const sourceId = parseUuidParam(params.get('sourceId'));
  if (sourceId) query.sourceId = sourceId;

  const decisionId = parseUuidParam(params.get('decisionId'));
  if (decisionId) query.decisionId = decisionId;

  return query;
}

export function serializeCaseworkQuery(query: PmCaseworkQuery): string {
  const params = new URLSearchParams();
  if (query.status) params.set('status', query.status);
  if (
    typeof query.pageSize === 'number'
    && Number.isSafeInteger(query.pageSize)
    && query.pageSize >= 1
    && query.pageSize <= MAX_CASEWORK_PAGE_SIZE
  ) {
    params.set('pageSize', String(query.pageSize));
  }
  if (query.cursor) params.set('cursor', query.cursor);
  if (isUuid(query.caseId)) params.set('caseId', query.caseId);
  if (isUuid(query.defectId)) params.set('defectId', query.defectId);
  if (isUuid(query.reportId)) params.set('reportId', query.reportId);
  if (isUuid(query.evidenceId)) params.set('evidenceId', query.evidenceId);
  if (isSourceKind(query.sourceKind)) params.set('sourceKind', query.sourceKind);
  if (isUuid(query.sourceId)) params.set('sourceId', query.sourceId);
  if (isUuid(query.decisionId)) params.set('decisionId', query.decisionId);
  return params.toString();
}

/**
 * Normalizes `ApiError` / network errors into safe Vietnamese UI error states
 * without leaking raw error messages, HTTP status codes, or UUIDs.
 */
export function toCaseworkErrorState(error: unknown): PmCaseworkErrorState {
  if (error instanceof ApiError) {
    const codeKey = error.code?.trim();
    if (codeKey && Object.hasOwn(CASEWORK_CODE_MESSAGES, codeKey)) {
      const mapped = CASEWORK_CODE_MESSAGES[codeKey];
      return {
        kind: mapped.kind,
        message: mapped.message,
        status: error.status,
        code: codeKey,
        correlationId: error.correlation,
        requiresReload: Boolean(mapped.requiresReload),
        requiresLogin: false,
      };
    }

    switch (error.status) {
      case 401:
        return {
          kind: 'unauthorized',
          message: 'Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại.',
          status: 401,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: false,
          requiresLogin: true,
        };
      case 403:
        return {
          kind: 'forbidden',
          message: ACCESS_DENIED_MESSAGE,
          status: 403,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: false,
          requiresLogin: false,
        };
      case 404:
        return {
          kind: 'not_found',
          message: 'Hồ sơ không tồn tại hoặc đã chuyển khỏi dự án hiện tại. Hãy tải lại danh sách.',
          status: 404,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: true,
          requiresLogin: false,
        };
      case 409:
        return {
          kind: 'conflict',
          message: 'Hồ sơ không còn ở trạng thái phù hợp để thực hiện thao tác. Hãy tải lại để kiểm tra.',
          status: 409,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: true,
          requiresLogin: false,
        };
      case 412:
        return {
          kind: 'precondition_failed',
          message: 'Hồ sơ vừa được cập nhật bởi phiên khác. Hãy tải lại dữ liệu mới nhất trước khi tiếp tục.',
          status: 412,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: true,
          requiresLogin: false,
        };
      case 422:
        return {
          kind: 'validation',
          message: 'Dữ liệu gửi lên chưa đáp ứng điều kiện nghiệp vụ. Hãy kiểm tra lại các trường bắt buộc.',
          status: 422,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: false,
          requiresLogin: false,
        };
      case 428:
        return {
          kind: 'precondition_required',
          message: 'Thiếu phiên bản hiện tại của hồ sơ. Hãy tải lại trước khi thực hiện thao tác.',
          status: 428,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: true,
          requiresLogin: false,
        };
      case 429:
        return {
          kind: 'rate_limited',
          message: 'Hệ thống đang nhận quá nhiều yêu cầu. Hãy thử lại sau ít phút.',
          status: 429,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: false,
          requiresLogin: false,
        };
      default:
        return {
          kind: 'unknown',
          message: SAFE_UNKNOWN_ERROR_MESSAGE,
          status: error.status,
          code: codeKey,
          correlationId: error.correlation,
          requiresReload: false,
          requiresLogin: false,
        };
    }
  }

  return {
    kind: error instanceof TypeError ? 'network' : 'unknown',
    message: error instanceof TypeError ? SAFE_NETWORK_ERROR_MESSAGE : SAFE_UNKNOWN_ERROR_MESSAGE,
    requiresReload: false,
    requiresLogin: false,
  };
}
