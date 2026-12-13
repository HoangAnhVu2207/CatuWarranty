import {
  DatasetContractError,
  type PinnedDatasetScope,
  type PmDatasetDetail,
  type PmDatasetPage,
  type PmDatasetPair,
  type PmDatasetProcessingCounts,
  type PmDatasetScopeItem,
  type PmDatasetSourceFile,
  type PmDatasetVideoGpsCheck,
  type PmDatasetSummary,
} from './datasets.types';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readString(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

function readNumber(obj: Record<string, unknown>, key: string): number | null {
  const value = obj[key];
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return null;
}

function readStringArray(obj: Record<string, unknown>, key: string): string[] | null {
  const value = obj[key];
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) {
    throw new DatasetContractError('malformed', 'Dữ liệu danh sách phạm vi không đúng định dạng.');
  }
  return value
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .map(entry => entry.trim());
}

export function assertValidUuid(value: unknown, fieldLabel: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value.trim())) {
    throw new DatasetContractError('malformed', `Dữ liệu trả về thiếu hoặc sai định dạng ${fieldLabel}.`);
  }
  return value.trim();
}

export function idsMatch(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

function normalizeProcessingCounts(raw: unknown): PmDatasetProcessingCounts | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) {
    throw new DatasetContractError('malformed', 'Dữ liệu thống kê lượt xử lý không đúng định dạng.');
  }
  const counts: PmDatasetProcessingCounts = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      counts[key] = value;
    }
  }
  return counts;
}

export function normalizeDatasetSummary(raw: unknown, expectedTaskId: string): PmDatasetSummary {
  if (!isRecord(raw)) {
    throw new DatasetContractError('malformed', 'Bản ghi bộ dữ liệu không đúng định dạng.');
  }
  const id = assertValidUuid(readString(raw, 'id'), 'mã bộ dữ liệu');
  const surveyTaskId = readString(raw, 'surveyTaskId');
  if (surveyTaskId && !idsMatch(surveyTaskId, expectedTaskId)) {
    throw new DatasetContractError(
      'scope_mismatch',
      'Danh sách có bộ dữ liệu không thuộc nhiệm vụ khảo sát đang mở.',
    );
  }
  return {
    id,
    surveyTaskId,
    versionNo: readNumber(raw, 'versionNo'),
    version: readString(raw, 'version'),
    integrityStatus: readString(raw, 'integrityStatus'),
    submittedAt: readString(raw, 'submittedAt'),
    assessmentId: readString(raw, 'assessmentId'),
    processingCounts: normalizeProcessingCounts(raw.processingCounts),
  };
}

export function normalizeDatasetPage(raw: unknown, expectedTaskId: string): PmDatasetPage {
  if (!isRecord(raw) || !Array.isArray(raw.items)) {
    throw new DatasetContractError('malformed', 'Dữ liệu danh sách bộ dữ liệu không hợp lệ.');
  }
  const items = raw.items.map(item => normalizeDatasetSummary(item, expectedTaskId));
  const nextCursor = readString(raw, 'nextCursor');
  const hasMore = typeof raw.hasMore === 'boolean' ? raw.hasMore : nextCursor ? true : null;
  return {items, nextCursor, hasMore};
}

function normalizeSourceFiles(raw: unknown): PmDatasetSourceFile[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw new DatasetContractError('malformed', 'Danh sách tệp nguồn của bộ dữ liệu không hợp lệ.');
  }
  return raw.map(entry => {
    if (!isRecord(entry)) {
      throw new DatasetContractError('malformed', 'Tệp nguồn trong bộ dữ liệu không đúng định dạng.');
    }
    const fileId = assertValidUuid(readString(entry, 'fileId'), 'mã tệp nguồn');
    return {
      fileId,
      mediaType: readString(entry, 'mediaType'),
      purpose: readString(entry, 'purpose'),
      sizeBytes: readNumber(entry, 'sizeBytes'),
      checksumSha256: readString(entry, 'checksumSha256'),
    };
  });
}

function normalizePairs(raw: unknown): PmDatasetPair[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw new DatasetContractError('malformed', 'Danh sách cặp tệp của bộ dữ liệu không hợp lệ.');
  }
  return raw.map(entry => {
    if (!isRecord(entry)) {
      throw new DatasetContractError('malformed', 'Cặp tệp trong bộ dữ liệu không đúng định dạng.');
    }
    return {
      videoFileId: readString(entry, 'videoFileId'),
      telemetryFileId: readString(entry, 'telemetryFileId'),
      telemetryStatus: readString(entry, 'telemetryStatus'),
    };
  });
}

function normalizeScope(raw: unknown): PmDatasetScopeItem[] | null {
  if (raw === undefined || raw === null) return null;
  if (!Array.isArray(raw)) {
    throw new DatasetContractError('malformed', 'Thông tin phạm vi của bộ dữ liệu không đúng định dạng.');
  }
  return raw.map(entry => {
    if (!isRecord(entry)) {
      throw new DatasetContractError('malformed', 'Mục phạm vi trong bộ dữ liệu không đúng định dạng.');
    }
    const routeVersionId = assertValidUuid(readString(entry, 'routeVersionId'), 'mã phiên bản tuyến');
    return {
      routeVersionId,
      segmentSetId: readString(entry, 'segmentSetId'),
      segmentIds: readStringArray(entry, 'segmentIds'),
      targetBand: readString(entry, 'targetBand'),
    };
  });
}

function normalizeVideoGpsChecks(raw: unknown): PmDatasetVideoGpsCheck[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new DatasetContractError('malformed', 'Danh sách kiểm GPS của video không hợp lệ.');
  }
  return raw.map(entry => {
    if (!isRecord(entry)) {
      throw new DatasetContractError('malformed', 'Bản ghi kiểm GPS của video không đúng định dạng.');
    }
    return {
      videoFileId: assertValidUuid(readString(entry, 'videoFileId'), 'mã video kiểm GPS'),
      status: readString(entry, 'status'),
      reasonCode: readString(entry, 'reasonCode'),
      requestId: readString(entry, 'requestId') ?? readString(entry, 'correlationId'),
    };
  });
}

export function normalizeDatasetDetail(
  raw: unknown,
  etag: string | null,
  pinned: PinnedDatasetScope,
): PmDatasetDetail {
  if (!isRecord(raw)) {
    throw new DatasetContractError('malformed', 'Chi tiết bộ dữ liệu không đúng định dạng.');
  }

  const id = assertValidUuid(readString(raw, 'id'), 'mã bộ dữ liệu');
  const projectId = assertValidUuid(readString(raw, 'projectId'), 'mã dự án');
  const surveyTaskId = assertValidUuid(readString(raw, 'surveyTaskId'), 'mã nhiệm vụ khảo sát');

  if (
    !idsMatch(id, pinned.datasetId) ||
    !idsMatch(projectId, pinned.projectId) ||
    !idsMatch(surveyTaskId, pinned.surveyTaskId)
  ) {
    throw new DatasetContractError(
      'scope_mismatch',
      'Bộ dữ liệu không khớp với dự án, nhiệm vụ hoặc hồ sơ đang mở.',
    );
  }

  const version = readString(raw, 'version');

  return {
    id,
    projectId,
    surveyTaskId,
    etag: etag && etag.trim() ? etag.trim() : version,
    versionNo: readNumber(raw, 'versionNo'),
    version,
    submittedAt: readString(raw, 'submittedAt'),
    integrityStatus: readString(raw, 'integrityStatus'),
    sourceFiles: normalizeSourceFiles(raw.sourceFiles),
    pairs: normalizePairs(raw.pairs),
    scope: normalizeScope(raw.scope),
    videoGpsChecks: normalizeVideoGpsChecks(raw.videoGpsChecks),
  };
}
