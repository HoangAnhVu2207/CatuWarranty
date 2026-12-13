import {roadCoverage} from '../../Coverage/coverage.api';
import {pages, request, writeJson} from '../../core/http';
import {projectRoot} from '../../core/schedule';
import {clockPage} from '../../Inbox/clock.api';
import type {
  AddProjectMemberDto,
  ClockExtensionDto,
  ClockExtensionReceipt,
  EligibleMemberRole,
  LifecycleTransferableObligation,
  PmClock,
  PmClocksRead,
  PmEligibleCandidate,
  PmLifecycleRead,
  PmMemberContact,
  PmPrimaryManager,
  PmProjectMember,
  PmReceivingRequest,
  PmRoadCoverage,
  PmWorkPackage,
} from './Coordination.types';

export class CoordinationContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CoordinationContractError';
  }
}

function assertRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CoordinationContractError(`Dữ liệu ${label} không đúng định dạng từ máy chủ.`);
  }
  return value as Record<string, unknown>;
}

function assertArray<T = unknown>(value: unknown, label: string): T[] {
  if (!Array.isArray(value)) {
    throw new CoordinationContractError(`Dữ liệu ${label} thiếu danh sách hợp lệ từ máy chủ.`);
  }
  return value as T[];
}

function assertNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new CoordinationContractError(`Dữ liệu ${label} thiếu định danh hợp lệ từ máy chủ.`);
  }
  return value;
}

/**
 * `GET /api/v1/projects/{projectId}/work-package`
 * Non-paginated object. Authoritative scope anchor for PM Coordination.
 */
export async function readWorkPackage(projectId: string, signal: AbortSignal): Promise<PmWorkPackage> {
  const raw = assertRecord(
    await request<unknown>(`${projectRoot(projectId)}/work-package`, {signal}),
    'gói công việc dự án',
  );
  if (raw.projectId !== projectId) {
    throw new CoordinationContractError('Gói công việc trả về không khớp dự án đang chọn.');
  }
  assertNonEmptyString(raw.name, 'tên dự án');
  assertNonEmptyString(raw.projectCode, 'mã dự án');
  assertNonEmptyString(raw.status, 'trạng thái dự án');
  assertNonEmptyString(raw.rowVersion, 'phiên bản dự án');
  assertArray(raw.roadSections, 'danh sách tuyến đường');
  assertArray(raw.warranties, 'danh sách bảo hành');
  return raw as PmWorkPackage;
}

/**
 * `GET /api/v1/projects/{projectId}/primary-project-manager`
 * Non-paginated object `{ primaryProjectManager: Manager | null }`.
 */
export async function readPrimaryProjectManager(
  projectId: string,
  signal: AbortSignal,
): Promise<PmPrimaryManager | null> {
  const raw = assertRecord(
    await request<unknown>(`${projectRoot(projectId)}/primary-project-manager`, {signal}),
    'quản lý dự án chính',
  );
  if (raw.primaryProjectManager === null) return null;
  const manager = assertRecord(raw.primaryProjectManager, 'thông tin quản lý dự án chính');
  assertNonEmptyString(manager.userId, 'mã quản lý dự án chính');
  assertNonEmptyString(manager.displayName, 'tên quản lý dự án chính');
  return manager as PmPrimaryManager;
}

/**
 * `GET /api/v1/projects/{projectId}/members`
 * Paginated via `nextCursor` (reuses shared `pages` helper).
 */
export async function readProjectMembers(projectId: string, signal: AbortSignal): Promise<PmProjectMember[]> {
  const rows = await pages<unknown>(`${projectRoot(projectId)}/members`, signal);
  return rows.map((row) => {
    const item = assertRecord(row, 'thành viên dự án');
    assertNonEmptyString(item.membershipId, 'mã phân công thành viên');
    assertNonEmptyString(item.userId, 'mã người dùng thành viên');
    assertNonEmptyString(item.displayName, 'tên thành viên');
    assertNonEmptyString(item.role, 'vai trò thành viên');
    assertNonEmptyString(item.status, 'trạng thái thành viên');
    return item as PmProjectMember;
  });
}

/**
 * `GET /api/v1/projects/{projectId}/member-contacts`
 * Paginated via `nextCursor` (reuses shared `pages` helper).
 */
export async function readMemberContacts(projectId: string, signal: AbortSignal): Promise<PmMemberContact[]> {
  const rows = await pages<unknown>(`${projectRoot(projectId)}/member-contacts`, signal);
  return rows.map((row) => {
    const item = assertRecord(row, 'liên hệ thành viên');
    assertNonEmptyString(item.membershipId, 'mã phân công liên hệ');
    assertNonEmptyString(item.userId, 'mã người dùng liên hệ');
    assertNonEmptyString(item.displayName, 'tên liên hệ');
    return item as PmMemberContact;
  });
}

/**
 * `GET /api/v1/projects/{projectId}/members/eligible?role=OPERATOR|CREW`
 * Paginated via `nextCursor` (reuses shared `pages` helper).
 */
export async function readEligibleMembers(
  projectId: string,
  role: EligibleMemberRole,
  signal: AbortSignal,
): Promise<PmEligibleCandidate[]> {
  const query = new URLSearchParams({role});
  const rows = await pages<unknown>(`${projectRoot(projectId)}/members/eligible?${query}`, signal);
  return rows.map((row) => {
    const item = assertRecord(row, 'ứng viên nhân sự');
    assertNonEmptyString(item.userId, 'mã ứng viên');
    assertNonEmptyString(item.displayName, 'tên ứng viên');
    assertNonEmptyString(item.role, 'vai trò ứng viên');
    return item as PmEligibleCandidate;
  });
}

/**
 * `GET /api/v1/projects/{projectId}/road-coverage`
 * Read-only for PM. Reuses validated `roadCoverage` reader from `Coverage.api.ts`.
 */
export function readRoadCoverage(projectId: string, signal: AbortSignal): Promise<PmRoadCoverage> {
  return roadCoverage(projectId, signal);
}

/**
 * `GET /api/v1/projects/{projectId}/lifecycle`
 * Non-paginated object with ETag/`version`. Strictly validates all collection arrays.
 */
export async function readProjectLifecycle(projectId: string, signal: AbortSignal): Promise<PmLifecycleRead> {
  const raw = assertRecord(
    await request<unknown>(`${projectRoot(projectId)}/lifecycle`, {signal}),
    'vòng đời dự án',
  );
  if (raw.projectId !== projectId) {
    throw new CoordinationContractError('Dữ liệu vòng đời trả về không khớp dự án đang chọn.');
  }
  assertNonEmptyString(raw.version, 'phiên bản vòng đời');
  assertArray<string>(raw.outstandingMandatoryObligationIds, 'nghĩa vụ bắt buộc còn mở');
  assertArray<string>(raw.missingReasons, 'lý do thiếu điều kiện vòng đời');
  assertArray<Record<string, unknown>>(raw.history, 'lịch sử vòng đời');
  assertArray<Record<string, unknown>>(raw.actions, 'hành động vòng đời');
  assertArray<Record<string, unknown>>(raw.responsibilities, 'trách nhiệm vòng đời');
  assertArray<LifecycleTransferableObligation>(raw.transferableObligations, 'nghĩa vụ có thể chuyển giao');
  return raw as PmLifecycleRead;
}

/**
 * `GET /api/v1/projects/{projectId}/receiving-requests`
 * Paginated via string `continuation` passed as `after` query param (`limit=50`).
 * Read-only for PM until exact PM recipient assignment and controller capability are verified.
 */
export async function readReceivingRequests(
  projectId: string,
  signal: AbortSignal,
): Promise<PmReceivingRequest[]> {
  const items = new Map<string, PmReceivingRequest>();
  const seen = new Set<string>();
  let after: string | undefined;

  do {
    const query = new URLSearchParams({limit: '50'});
    if (after) query.set('after', after);
    const page = assertRecord(
      await request<unknown>(`${projectRoot(projectId)}/receiving-requests?${query}`, {signal}),
      'danh sách yêu cầu tiếp nhận',
    );
    const rows = assertArray<unknown>(page.items, 'danh sách yêu cầu tiếp nhận');
    for (const row of rows) {
      const item = assertRecord(row, 'yêu cầu tiếp nhận');
      const id = assertNonEmptyString(item.id, 'mã yêu cầu tiếp nhận');
      if (item.projectId !== undefined && item.projectId !== projectId) {
        throw new CoordinationContractError('Yêu cầu tiếp nhận trả về không khớp dự án đang chọn.');
      }
      assertNonEmptyString(item.version, 'phiên bản yêu cầu tiếp nhận');
      items.set(id, item as PmReceivingRequest);
    }
    const next = page.continuation;
    if (next !== null && next !== undefined && typeof next !== 'string') {
      throw new CoordinationContractError('Con trỏ phân trang yêu cầu tiếp nhận không hợp lệ.');
    }
    after = next || undefined;
    if (after) {
      if (seen.has(after)) {
        throw new CoordinationContractError('Không thể tải đầy đủ danh sách yêu cầu tiếp nhận.');
      }
      seen.add(after);
    }
  } while (after);

  return [...items.values()];
}

/**
 * `GET /api/v1/projects/{projectId}/clocks`
 * Paginated via JSON object `continuation` passed as `cursor` query param (reuses `clockPage`).
 */
export async function readProjectClocks(projectId: string, signal: AbortSignal): Promise<PmClocksRead> {
  const items = new Map<string, PmClock>();
  const seen = new Set<string>();
  let cursor: object | undefined;
  let status = '';

  do {
    const page = assertRecord(
      await clockPage(projectId, signal, cursor),
      'danh sách đồng hồ thời hạn',
    );
    status = assertNonEmptyString(page.status, 'trạng thái đồng hồ thời hạn');
    const rows = assertArray<unknown>(page.items, 'danh sách đồng hồ thời hạn');
    for (const row of rows) {
      const item = assertRecord(row, 'đồng hồ thời hạn');
      const id = assertNonEmptyString(item.id, 'mã đồng hồ thời hạn');
      if (item.projectId !== projectId) {
        throw new CoordinationContractError('Đồng hồ thời hạn trả về không khớp dự án đang chọn.');
      }
      assertNonEmptyString(item.kind, 'loại đồng hồ thời hạn');
      assertNonEmptyString(item.version, 'phiên bản đồng hồ thời hạn');
      assertArray(item.extensions, 'lịch sử gia hạn đồng hồ');
      items.set(id, item as PmClock);
    }
    const next = page.continuation;
    if (next !== null && next !== undefined && (typeof next !== 'object' || Array.isArray(next))) {
      throw new CoordinationContractError('Con trỏ phân trang đồng hồ thời hạn không hợp lệ.');
    }
    cursor = (next as object | null) ?? undefined;
    if (cursor) {
      const key = JSON.stringify(cursor);
      if (seen.has(key)) {
        throw new CoordinationContractError('Không thể tải đầy đủ danh sách đồng hồ thời hạn.');
      }
      seen.add(key);
    }
  } while (cursor);

  return {status, items: [...items.values()]};
}

/* ============================================================================
 * PM Coordination Write Mutations
 * ============================================================================ */

export type BusinessDutyAppointmentInput = {
  assigneeId: string;
  reason?: string;
};

export type ConstructionDeclarationInput = {
  reason: string;
  evidenceFileIds: string[];
  scopeHash?: string;
};

export type LifecycleRecurrenceInput = {
  reason: string;
  evidenceFileIds: string[];
  defectId?: string;
  linkedDefectId?: string;
  obligationId?: string;
  priorRepairDecisionId?: string;
  scopeHash?: string;
};

/**
 * `POST /api/v1/projects/{projectId}/members`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`
 * DTO: `AddProjectMemberRequestDto` (`{ userId }`)
 */
export async function addProjectMember(
  projectId: string,
  input: AddProjectMemberDto,
  idempotencyKey: string,
): Promise<PmProjectMember> {
  const userId = assertNonEmptyString(input.userId, 'mã người dùng');
  const raw = assertRecord(
    await writeJson<unknown>(
      `${projectRoot(projectId)}/members`,
      'POST',
      JSON.stringify({userId}),
      idempotencyKey,
    ),
    'thành viên dự án mới',
  );
  assertNonEmptyString(raw.membershipId, 'mã phân công thành viên');
  assertNonEmptyString(raw.userId, 'mã người dùng thành viên');
  return raw as PmProjectMember;
}

/**
 * `POST /api/v1/projects/{projectId}/clocks/{clockId}/extensions`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`, `If-Match`
 * DTO: `ClockExtensionInput` (`{ newDueAt, reason }`)
 */
export async function extendProjectClock(
  projectId: string,
  clockId: string,
  input: ClockExtensionDto,
  version: string,
  idempotencyKey: string,
): Promise<ClockExtensionReceipt> {
  assertNonEmptyString(clockId, 'mã đồng hồ thời hạn');
  assertNonEmptyString(version, 'phiên bản đồng hồ thời hạn');
  const raw = assertRecord(
    await writeJson<unknown>(
      `${projectRoot(projectId)}/clocks/${encodeURIComponent(clockId)}/extensions`,
      'POST',
      JSON.stringify({newDueAt: input.newDueAt, reason: input.reason}),
      idempotencyKey,
      version,
    ),
    'kết quả gia hạn đồng hồ',
  );
  assertNonEmptyString(raw.id, 'mã đồng hồ thời hạn');
  assertNonEmptyString(raw.version, 'phiên bản đồng hồ thời hạn');
  return raw as ClockExtensionReceipt;
}

/**
 * `POST /api/v1/projects/{projectId}/clocks/{clockId}/appointments`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`, `If-Match`
 * DTO: `BusinessDutyAppointmentInput` (`{ assigneeId, reason }`)
 */
export async function appointProjectClock(
  projectId: string,
  clockId: string,
  input: BusinessDutyAppointmentInput,
  version: string,
  idempotencyKey: string,
): Promise<ClockExtensionReceipt> {
  assertNonEmptyString(clockId, 'mã đồng hồ thời hạn');
  assertNonEmptyString(input.assigneeId, 'mã người được chỉ định');
  assertNonEmptyString(version, 'phiên bản đồng hồ thời hạn');
  const raw = assertRecord(
    await writeJson<unknown>(
      `${projectRoot(projectId)}/clocks/${encodeURIComponent(clockId)}/appointments`,
      'POST',
      JSON.stringify({
        assigneeId: input.assigneeId,
        ...(input.reason?.trim() ? {reason: input.reason.trim()} : {}),
      }),
      idempotencyKey,
      version,
    ),
    'kết quả chỉ định đồng hồ',
  );
  assertNonEmptyString(raw.id, 'mã đồng hồ thời hạn');
  assertNonEmptyString(raw.version, 'phiên bản đồng hồ thời hạn');
  return raw as ClockExtensionReceipt;
}

/**
 * `POST /api/v1/projects/{projectId}/receiving-requests/{requestId}/appointment`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`, `If-Match`
 * DTO: `BusinessDutyAppointmentInput` (`{ assigneeId, reason }`)
 */
export async function appointReceivingRequest(
  projectId: string,
  requestId: string,
  input: BusinessDutyAppointmentInput,
  version: string,
  idempotencyKey: string,
): Promise<PmReceivingRequest> {
  assertNonEmptyString(requestId, 'mã yêu cầu tiếp nhận');
  assertNonEmptyString(input.assigneeId, 'mã người được chỉ định');
  assertNonEmptyString(version, 'phiên bản yêu cầu tiếp nhận');
  const raw = assertRecord(
    await writeJson<unknown>(
      `${projectRoot(projectId)}/receiving-requests/${encodeURIComponent(requestId)}/appointment`,
      'POST',
      JSON.stringify({
        assigneeId: input.assigneeId,
        ...(input.reason?.trim() ? {reason: input.reason.trim()} : {}),
      }),
      idempotencyKey,
      version,
    ),
    'kết quả chỉ định yêu cầu tiếp nhận',
  );
  assertNonEmptyString(raw.id, 'mã yêu cầu tiếp nhận');
  assertNonEmptyString(raw.version, 'phiên bản yêu cầu tiếp nhận');
  return raw as PmReceivingRequest;
}

/**
 * `POST /api/v1/projects/{projectId}/lifecycle/construction-declarations`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`, `If-Match`
 * DTO: `LD06LifecycleInputDto` (strict unmapped member check)
 */
export async function declareConstructionCompletion(
  projectId: string,
  input: ConstructionDeclarationInput,
  version: string,
  idempotencyKey: string,
): Promise<PmLifecycleRead> {
  assertNonEmptyString(version, 'phiên bản vòng đời');
  const payload = {
    reason: input.reason.trim(),
    evidenceFileIds: input.evidenceFileIds,
    ...(input.scopeHash?.trim() ? {scopeHash: input.scopeHash.trim()} : {}),
  };
  const raw = assertRecord(
    await writeJson<unknown>(
      `${projectRoot(projectId)}/lifecycle/construction-declarations`,
      'POST',
      JSON.stringify(payload),
      idempotencyKey,
      version,
    ),
    'kết quả trình hồ sơ hoàn thành thi công',
  );
  assertNonEmptyString(raw.version, 'phiên bản vòng đời');
  return raw as PmLifecycleRead;
}

/**
 * `POST /api/v1/projects/{projectId}/lifecycle/recurrences`
 * Headers: `X-CSRF-TOKEN`, `Idempotency-Key`, `If-Match`
 * DTO: `LD06LifecycleInputDto` (strict unmapped member check)
 */
export async function recordLifecycleRecurrence(
  projectId: string,
  input: LifecycleRecurrenceInput,
  version: string,
  idempotencyKey: string,
): Promise<PmLifecycleRead> {
  assertNonEmptyString(version, 'phiên bản vòng đời');
  const payload = {
    reason: input.reason.trim(),
    evidenceFileIds: input.evidenceFileIds,
    ...(input.defectId?.trim() ? {defectId: input.defectId.trim()} : {}),
    ...(input.linkedDefectId?.trim() ? {linkedDefectId: input.linkedDefectId.trim()} : {}),
    ...(input.obligationId?.trim() ? {obligationId: input.obligationId.trim()} : {}),
    ...(input.priorRepairDecisionId?.trim() ? {priorRepairDecisionId: input.priorRepairDecisionId.trim()} : {}),
    ...(input.scopeHash?.trim() ? {scopeHash: input.scopeHash.trim()} : {}),
  };
  const raw = assertRecord(
    await writeJson<unknown>(
      `${projectRoot(projectId)}/lifecycle/recurrences`,
      'POST',
      JSON.stringify(payload),
      idempotencyKey,
      version,
    ),
    'kết quả ghi nhận tái phát khiếm khuyết',
  );
  assertNonEmptyString(raw.version, 'phiên bản vòng đời');
  return raw as PmLifecycleRead;
}
