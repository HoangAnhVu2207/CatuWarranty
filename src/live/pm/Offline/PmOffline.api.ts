import {ApiError, request, writeJson} from '../../core/http';
import {projectRoot} from '../../core/schedule';
import {
  PmOfflineContractError,
  type OfflineDevice,
  type OfflineGrant,
  type OfflineGrantDetail,
  type OfflineListEnvelope,
  type OfflineListResult,
  type OfflinePackage,
  type OfflinePackageDetail,
  type OfflinePackageItem,
} from './PmOffline.types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isNullableString(value: unknown): value is string | null | undefined {
  return value === undefined || value === null || typeof value === 'string';
}

function requireNonEmptyId(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new PmOfflineContractError('invalid_argument', `Thiếu mã định danh hợp lệ cho ${label}.`);
  }
  return trimmed;
}

function offlineRoot(projectId: string): string {
  return `${projectRoot(requireNonEmptyId(projectId, 'dự án'))}/offline`;
}

function isOfflineDevice(value: unknown): value is OfflineDevice {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id)
    && isNonEmptyString(value.projectId)
    && isNonEmptyString(value.actorId)
    && isNonEmptyString(value.deviceId)
    && typeof value.revision === 'number'
    && Number.isFinite(value.revision)
    && isNonEmptyString(value.role)
    && isNonEmptyString(value.registeredAt)
    && isNullableString(value.revokedAt)
  );
}

function isOfflinePackage(value: unknown): value is OfflinePackage {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id)
    && isNonEmptyString(value.projectId)
    && isNonEmptyString(value.originalActorId)
    && isNonEmptyString(value.sourceDeviceRegistrationId)
    && isNonEmptyString(value.sourceBatchId)
  );
}

function isOfflinePackageItem(value: unknown): value is OfflinePackageItem {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.originId)
    && isNonEmptyString(value.kind)
    && isNonEmptyString(value.corePayloadHash)
    && isNonEmptyString(value.envelopeHash)
    && isNonEmptyString(value.taskId)
    && isNonEmptyString(value.assignmentId)
    && isNonEmptyString(value.snapshotId)
    && isNullableString(value.repairResourceId)
  );
}

function isOfflineGrant(value: unknown): value is OfflineGrant {
  if (!isRecord(value)) return false;
  return (
    isNonEmptyString(value.id)
    && isNonEmptyString(value.projectId)
    && isNonEmptyString(value.packageId)
    && isNonEmptyString(value.issuedAt)
    && isNonEmptyString(value.expiresAt)
    && isNullableString(value.revokedAt)
  );
}

function parseListEnvelope<T>(
  raw: unknown,
  validator: (item: unknown) => item is T,
  expectedProjectId: string,
  resourceLabel: string,
): OfflineListEnvelope<T> {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new PmOfflineContractError(
      'malformed_envelope',
      `Phản hồi danh sách ${resourceLabel} không đúng cấu trúc envelope.`,
    );
  }
  if (!isNullableString(raw.nextCursor)) {
    throw new PmOfflineContractError(
      'malformed_envelope',
      `Con trỏ phân trang của ${resourceLabel} không hợp lệ.`,
    );
  }

  const items: T[] = [];
  for (const entry of raw.items) {
    if (!validator(entry)) {
      throw new PmOfflineContractError(
        'malformed_item',
        `Một bản ghi trong danh sách ${resourceLabel} không khớp hợp đồng dữ liệu.`,
      );
    }
    const projectId = (entry as {projectId?: string}).projectId;
    if (projectId !== expectedProjectId) {
      throw new PmOfflineContractError(
        'identity_mismatch',
        `Bản ghi ${resourceLabel} không thuộc dự án đang mở.`,
      );
    }
    items.push(entry);
  }

  return {
    items,
    nextCursor: raw.nextCursor ?? null,
  };
}

async function fetchOfflineList<T>(
  projectId: string,
  subpath: string,
  validator: (item: unknown) => item is T,
  resourceLabel: string,
  signal: AbortSignal,
): Promise<OfflineListResult<T>> {
  const safeProjectId = requireNonEmptyId(projectId, 'dự án');
  const basePath = `${offlineRoot(safeProjectId)}/${subpath}`;
  const items: T[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | null = null;
  let pageCount = 0;

  do {
    const query = new URLSearchParams({limit: '100'});
    if (cursor) query.set('cursor', cursor);

    const raw = await request<unknown>(`${basePath}?${query.toString()}`, {signal});
    const envelope = parseListEnvelope(raw, validator, safeProjectId, resourceLabel);
    items.push(...envelope.items);
    pageCount += 1;

    const next = envelope.nextCursor && envelope.nextCursor.trim() ? envelope.nextCursor : null;
    if (next && seenCursors.has(next)) {
      throw new PmOfflineContractError(
        'cursor_cycle',
        `API ${resourceLabel} trả lặp lại cùng con trỏ phân trang.`,
      );
    }
    if (next) seenCursors.add(next);
    cursor = next;
  } while (cursor);

  return {
    items,
    isEmpty: items.length === 0,
    pageCount,
  };
}

function assertAuthorizedDetail(error: unknown): never {
  if (error instanceof ApiError) {
    throw error;
  }
  throw error;
}

export function listOfflineDevices(
  projectId: string,
  signal: AbortSignal,
): Promise<OfflineListResult<OfflineDevice>> {
  return fetchOfflineList(projectId, 'devices', isOfflineDevice, 'thiết bị ngoại tuyến', signal);
}

export function listOfflinePackages(
  projectId: string,
  signal: AbortSignal,
): Promise<OfflineListResult<OfflinePackage>> {
  return fetchOfflineList(projectId, 'packages', isOfflinePackage, 'gói dữ liệu ngoại tuyến', signal);
}

export function listOfflineGrants(
  projectId: string,
  signal: AbortSignal,
): Promise<OfflineListResult<OfflineGrant>> {
  return fetchOfflineList(projectId, 'grants', isOfflineGrant, 'quyền bàn giao ngoại tuyến', signal);
}

export async function getOfflinePackageDetail(
  projectId: string,
  packageId: string,
  signal: AbortSignal,
): Promise<OfflinePackageDetail> {
  const safeProjectId = requireNonEmptyId(projectId, 'dự án');
  const safePackageId = requireNonEmptyId(packageId, 'gói dữ liệu');

  let raw: unknown;
  try {
    raw = await request<unknown>(
      `${offlineRoot(safeProjectId)}/packages/${encodeURIComponent(safePackageId)}`,
      {signal},
    );
  } catch (error) {
    assertAuthorizedDetail(error);
  }

  if (!isRecord(raw)) {
    throw new PmOfflineContractError(
      'malformed_envelope',
      'Chi tiết gói dữ liệu ngoại tuyến không đúng cấu trúc.',
    );
  }

  const resolvedId = isNonEmptyString(raw.id)
    ? raw.id
    : isNonEmptyString(raw.packageId)
      ? raw.packageId
      : '';
  if (!resolvedId) {
    throw new PmOfflineContractError(
      'malformed_item',
      'Chi tiết gói dữ liệu ngoại tuyến thiếu mã định danh.',
    );
  }
  if (resolvedId !== safePackageId) {
    throw new PmOfflineContractError(
      'identity_mismatch',
      'Chi tiết gói dữ liệu trả về không khớp mã gói được yêu cầu.',
    );
  }
  if (raw.projectId !== undefined && raw.projectId !== safeProjectId) {
    throw new PmOfflineContractError(
      'identity_mismatch',
      'Chi tiết gói dữ liệu trả về không thuộc dự án đang mở.',
    );
  }
  if (!isOptionalString(raw.version)) {
    throw new PmOfflineContractError(
      'malformed_item',
      'Phiên bản gói dữ liệu ngoại tuyến không hợp lệ.',
    );
  }
  if (raw.items !== undefined && !Array.isArray(raw.items)) {
    throw new PmOfflineContractError(
      'malformed_envelope',
      'Danh sách mục thao tác trong gói dữ liệu không hợp lệ.',
    );
  }

  const items: OfflinePackageItem[] = [];
  for (const item of raw.items ?? []) {
    if (!isOfflinePackageItem(item)) {
      throw new PmOfflineContractError(
        'malformed_item',
        'Một mục thao tác trong chi tiết gói dữ liệu không hợp lệ.',
      );
    }
    items.push(item);
  }

  return {
    id: resolvedId,
    ...(isNonEmptyString(raw.packageId) ? {packageId: raw.packageId} : {}),
    ...(isNonEmptyString(raw.projectId) ? {projectId: raw.projectId} : {}),
    ...(raw.version !== undefined ? {version: raw.version} : {}),
    items,
  };
}

export async function getOfflineGrantDetail(
  projectId: string,
  grantId: string,
  signal: AbortSignal,
): Promise<OfflineGrantDetail> {
  const safeProjectId = requireNonEmptyId(projectId, 'dự án');
  const safeGrantId = requireNonEmptyId(grantId, 'quyền bàn giao');

  let raw: unknown;
  try {
    raw = await request<unknown>(
      `${offlineRoot(safeProjectId)}/grants/${encodeURIComponent(safeGrantId)}`,
      {signal},
    );
  } catch (error) {
    assertAuthorizedDetail(error);
  }

  if (!isRecord(raw)) {
    throw new PmOfflineContractError(
      'malformed_envelope',
      'Chi tiết quyền bàn giao ngoại tuyến không đúng cấu trúc.',
    );
  }

  const version = raw.version;
  const recipientDeviceRegistrationId = raw.recipientDeviceRegistrationId;
  const reason = raw.reason;

  if (!isOfflineGrant(raw)) {
    throw new PmOfflineContractError(
      'malformed_envelope',
      'Chi tiết quyền bàn giao ngoại tuyến thiếu trường bắt buộc.',
    );
  }
  if (raw.id !== safeGrantId || raw.projectId !== safeProjectId) {
    throw new PmOfflineContractError(
      'identity_mismatch',
      'Chi tiết quyền bàn giao trả về không khớp định danh dự án hoặc mã quyền.',
    );
  }
  if (
    !isOptionalString(version)
    || !isOptionalString(recipientDeviceRegistrationId)
    || !isOptionalString(reason)
  ) {
    throw new PmOfflineContractError(
      'malformed_item',
      'Thông tin bổ sung của quyền bàn giao ngoại tuyến không hợp lệ.',
    );
  }

  return {
    ...raw,
    ...(version !== undefined ? {version} : {}),
    ...(recipientDeviceRegistrationId !== undefined ? {recipientDeviceRegistrationId} : {}),
    ...(reason !== undefined ? {reason} : {}),
  };
}

/* ============================================================================
 * PM-Authorized Offline Detail Lookups & Write Mutations
 * ============================================================================ */

export type OfflineDeviceRegisterInput = {
  deviceId: string;
  encryptionPublicKey: string;
  signingPublicKey: string;
};

export type OfflineDeviceRevokeInput = {
  reason: string;
};

export type OfflineCaptureArtifactInput = {
  manifest: Record<string, unknown>;
  manifestSignature: string;
  chunkIndex: number;
  envelope: Record<string, unknown>;
};

export type OfflineCaptureArtifactReceipt = {
  id: string;
  parentPackageId: string;
  captureOriginId: string;
  taskId: string;
  chunkIndex: number;
  envelopeFingerprint: string;
  manifestHash: string;
};

export type OfflineSignedBatchInput = {
  batchId: string;
  sourceDeviceRegistrationId: string;
  operations: Record<string, unknown>[];
  signature: string;
};

export type OfflinePackageImportInput = {
  batchId: string;
  packageId: string;
  grantId: string;
  recipientDeviceRegistrationId: string;
  operations: Record<string, unknown>[];
  sourceSignature: string;
  recipientSignature: string;
};

export type OfflineStartReconcileInput = {
  batchId: string;
  originId: string;
};

export type OfflineItemResult = {
  originId: string;
  kind?: string | null;
  state?: string | null;
  code?: string | null;
  effectId?: string | null;
  canonicalOriginId?: string | null;
  durableAcknowledgment: boolean;
  serverReceivedAt: string;
  timeProvenance?: string | null;
  syncLateness?: string | null;
  claimedFinishedAt?: string | null;
  verifiedFinishedAt?: string | null;
  verifiedSyncDueAt?: string | null;
  outcome?: unknown;
  admission?: unknown;
};

export type OfflineBatchResult = {
  batchId: string;
  items: OfflineItemResult[];
  localQueueInstruction?: string | null;
};

export type OfflineSnapshotDetail = {
  id: string;
  taskId: string;
  assignmentId: string;
  originalActorId: string;
  deviceRegistrationId: string;
  taskVersion: string;
  assignmentHash: string;
  contentHash: string;
  downloadedAt: string;
  snapshot: Record<string, unknown>;
};

/** POST /api/v1/projects/{projectId}/offline/devices */
export function registerOfflineDevice(
  projectId: string,
  input: OfflineDeviceRegisterInput,
  idempotencyKey: string,
): Promise<OfflineDevice> {
  return writeJson<OfflineDevice>(
    `${offlineRoot(projectId)}/devices`,
    'POST',
    JSON.stringify({
      deviceId: requireNonEmptyId(input.deviceId, 'thiết bị'),
      encryptionPublicKey: input.encryptionPublicKey.trim(),
      signingPublicKey: input.signingPublicKey.trim(),
    }),
    idempotencyKey,
  );
}

/** POST /api/v1/projects/{projectId}/offline/devices/{registrationId}/revoke */
export function revokeOfflineDevice(
  projectId: string,
  registrationId: string,
  input: OfflineDeviceRevokeInput,
  idempotencyKey: string,
  version?: string,
): Promise<OfflineDevice> {
  const safeRegId = requireNonEmptyId(registrationId, 'đăng ký thiết bị');
  return writeJson<OfflineDevice>(
    `${offlineRoot(projectId)}/devices/${encodeURIComponent(safeRegId)}/revoke`,
    'POST',
    JSON.stringify({reason: input.reason.trim()}),
    idempotencyKey,
    version,
  );
}

/** POST /api/v1/projects/{projectId}/offline/artifacts */
export function registerOfflineArtifact(
  projectId: string,
  input: OfflineCaptureArtifactInput,
  idempotencyKey: string,
): Promise<OfflineCaptureArtifactReceipt> {
  return writeJson<OfflineCaptureArtifactReceipt>(
    `${offlineRoot(projectId)}/artifacts`,
    'POST',
    JSON.stringify({
      manifest: input.manifest,
      manifestSignature: input.manifestSignature.trim(),
      chunkIndex: input.chunkIndex,
      envelope: input.envelope,
    }),
    idempotencyKey,
  );
}

/** POST /api/v1/projects/{projectId}/offline/sync */
export function syncOfflineBatch(
  projectId: string,
  input: OfflineSignedBatchInput,
  idempotencyKey: string,
): Promise<OfflineBatchResult> {
  return writeJson<OfflineBatchResult>(
    `${offlineRoot(projectId)}/sync`,
    'POST',
    JSON.stringify({
      batchId: requireNonEmptyId(input.batchId, 'lô đồng bộ'),
      sourceDeviceRegistrationId: requireNonEmptyId(input.sourceDeviceRegistrationId, 'thiết bị nguồn'),
      operations: input.operations,
      signature: input.signature.trim(),
    }),
    idempotencyKey,
  );
}

/** POST /api/v1/projects/{projectId}/offline/import */
export function importOfflinePackage(
  projectId: string,
  input: OfflinePackageImportInput,
  idempotencyKey: string,
): Promise<OfflineBatchResult> {
  return writeJson<OfflineBatchResult>(
    `${offlineRoot(projectId)}/import`,
    'POST',
    JSON.stringify({
      batchId: requireNonEmptyId(input.batchId, 'lô nhập gói'),
      packageId: requireNonEmptyId(input.packageId, 'gói dữ liệu'),
      grantId: requireNonEmptyId(input.grantId, 'quyền bàn giao'),
      recipientDeviceRegistrationId: requireNonEmptyId(input.recipientDeviceRegistrationId, 'thiết bị nhận'),
      operations: input.operations,
      sourceSignature: input.sourceSignature.trim(),
      recipientSignature: input.recipientSignature.trim(),
    }),
    idempotencyKey,
  );
}

/** POST /api/v1/projects/{projectId}/offline/starts/reconcile */
export function reconcileOfflineStart(
  projectId: string,
  input: OfflineStartReconcileInput,
  idempotencyKey: string,
): Promise<OfflineBatchResult> {
  return writeJson<OfflineBatchResult>(
    `${offlineRoot(projectId)}/starts/reconcile`,
    'POST',
    JSON.stringify({
      batchId: requireNonEmptyId(input.batchId, 'lô đồng bộ'),
      originId: requireNonEmptyId(input.originId, 'nguồn thao tác'),
    }),
    idempotencyKey,
  );
}

/** GET /api/v1/projects/{projectId}/offline/snapshots/{snapshotId} */
export async function getOfflineSnapshotDetail(
  projectId: string,
  snapshotId: string,
  signal?: AbortSignal,
): Promise<OfflineSnapshotDetail> {
  const safeSnapshotId = requireNonEmptyId(snapshotId, 'bản chụp ngoại tuyến');
  const raw = await request<OfflineSnapshotDetail>(
    `${offlineRoot(projectId)}/snapshots/${encodeURIComponent(safeSnapshotId)}`,
    {signal},
  );
  if (!isRecord(raw) || raw.id !== safeSnapshotId) {
    throw new PmOfflineContractError('identity_mismatch', 'Bản chụp ngoại tuyến trả về không khớp mã yêu cầu.');
  }
  return raw;
}

/** GET /api/v1/projects/{projectId}/offline/batches/{batchId} */
export async function getOfflineBatchDetail(
  projectId: string,
  batchId: string,
  signal?: AbortSignal,
): Promise<OfflineBatchResult> {
  const safeBatchId = requireNonEmptyId(batchId, 'lô đồng bộ ngoại tuyến');
  const raw = await request<OfflineBatchResult>(
    `${offlineRoot(projectId)}/batches/${encodeURIComponent(safeBatchId)}`,
    {signal},
  );
  if (!isRecord(raw) || raw.batchId !== safeBatchId || !Array.isArray(raw.items)) {
    throw new PmOfflineContractError('identity_mismatch', 'Lô đồng bộ trả về không khớp mã yêu cầu.');
  }
  return raw;
}

/** GET /api/v1/projects/{projectId}/offline/origins/{originId} */
export async function getOfflineOriginDetail(
  projectId: string,
  originId: string,
  signal?: AbortSignal,
): Promise<OfflineItemResult> {
  const safeOriginId = requireNonEmptyId(originId, 'nguồn thao tác ngoại tuyến');
  const raw = await request<OfflineItemResult>(
    `${offlineRoot(projectId)}/origins/${encodeURIComponent(safeOriginId)}`,
    {signal},
  );
  if (!isRecord(raw) || raw.originId !== safeOriginId) {
    throw new PmOfflineContractError('identity_mismatch', 'Nguồn thao tác ngoại tuyến trả về không khớp mã yêu cầu.');
  }
  return raw;
}
