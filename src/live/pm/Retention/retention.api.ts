import { request } from '../../core/http';
import { guid, type ExportRow, type Page } from '../../Operations/reporting.api';
import type {
  RetentionEvaluationDetail,
  RetentionEvaluationRow,
  RetentionFileView,
  RetentionHoldView,
  VerifiedFileSource,
} from './retention.types';

const retentionRoot = (projectId: string) => '/projects/' + encodeURIComponent(projectId) + '/retention';
const holdsRoot = '/retention/holds';

/**
 * Verified reader: GET /api/v1/projects/{projectId}/retention/evaluations
 * Observed 200 empty ({ items: [], nextCursor: null }) on Docker PM WebSession (runtime.json).
 * Filters strictly to rows belonging to projectId with a valid GUID id.
 */
export async function listRetentionEvaluations(
  projectId: string,
  cursor?: string,
  limit = 10,
  signal?: AbortSignal,
): Promise<Page<RetentionEvaluationRow>> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set('cursor', cursor);
  const page = await request<Page<RetentionEvaluationRow>>(
    retentionRoot(projectId) + '/evaluations?' + query.toString(),
    { signal },
  );
  const items = Array.isArray(page.items)
    ? page.items.filter((row) => row.projectId === projectId && guid.test(row.id))
    : [];
  return { items, nextCursor: page.nextCursor ?? null };
}

/**
 * Verified reader: GET /api/v1/projects/{projectId}/retention/evaluations/{evaluationId}
 * Enforces exact id and projectId scope match.
 */
export async function getRetentionEvaluation(
  projectId: string,
  evaluationId: string,
  cursor?: string,
  pageSize = 20,
  signal?: AbortSignal,
): Promise<RetentionEvaluationDetail> {
  if (!guid.test(evaluationId)) {
    throw Error('Mã lượt đánh giá không hợp lệ.');
  }
  const query = new URLSearchParams({ pageSize: String(pageSize) });
  if (cursor) query.set('cursor', cursor);
  const result = await request<RetentionEvaluationDetail>(
    retentionRoot(projectId) + '/evaluations/' + encodeURIComponent(evaluationId) + '?' + query.toString(),
    { signal },
  );
  if (result.id !== evaluationId || result.projectId !== projectId) {
    throw Error('Lượt đánh giá không thuộc dự án đang mở.');
  }
  return {
    ...result,
    items: Array.isArray(result.items) ? result.items : [],
    nextCursor: result.nextCursor ?? null,
  };
}

/**
 * Verified reader: GET /api/v1/projects/{projectId}/retention/files/{fileId}
 * Enforces exact fileId match within project scope.
 */
export async function getRetentionFile(
  projectId: string,
  fileId: string,
  signal?: AbortSignal,
): Promise<RetentionFileView> {
  if (!guid.test(fileId)) {
    throw Error('Mã tệp lưu giữ không hợp lệ.');
  }
  const record = await request<RetentionFileView>(
    retentionRoot(projectId) + '/files/' + encodeURIComponent(fileId),
    { signal },
  );
  if (record.fileId !== fileId) {
    throw Error('Kết quả lưu giữ không khớp với tệp đã chọn.');
  }
  return record;
}

/**
 * Verified reader: GET /api/v1/retention/holds/{holdId}
 * Must only be invoked for a hold referenced from known scope / authorized response,
 * and confirms project/file scope before returning the hold to the UI.
 */
export async function getVisibleRetentionHold(
  projectId: string,
  holdId: string,
  signal?: AbortSignal,
): Promise<RetentionHoldView> {
  if (!guid.test(holdId)) {
    throw Error('Mã lệnh phong tỏa không hợp lệ.');
  }
  const hold = await request<RetentionHoldView>(
    holdsRoot + '/' + encodeURIComponent(holdId),
    { signal },
  );
  if (hold.id !== holdId || !guid.test(hold.scopeId)) {
    throw Error('Lệnh phong tỏa không hợp lệ trong phạm vi hiện tại.');
  }
  if (hold.scopeType === 'PROJECT' && hold.scopeId !== projectId) {
    throw Error('Lệnh phong tỏa không thuộc dự án đang mở.');
  }
  if (hold.scopeType === 'FILE') {
    await getRetentionFile(projectId, hold.scopeId, signal);
  }
  return hold;
}

type WorkPackageWarrantyDocument = {
  fileId?: string;
  id?: string;
  name?: string;
  title?: string;
  status?: string;
  verificationStatus?: string;
};

type WorkPackageWarranty = {
  id?: string;
  scope?: string;
  warrantyEndDate?: string;
  status?: string;
  sourceDocumentFileId?: string;
  documentFileId?: string;
  handoverDocumentFileId?: string;
  sourceDocument?: WorkPackageWarrantyDocument | null;
  document?: WorkPackageWarrantyDocument | null;
};

type WorkPackageView = {
  warranties?: WorkPackageWarranty[];
};

type ExportJobSummary = ExportRow & {
  outputFileId?: string | null;
  fileId?: string | null;
};

/**
 * Native verified-file source reader for PM.
 * Reads only PM-accessible endpoints verified in codex-pm-inventory/runtime-handoff.md:
 * - GET /api/v1/projects/{projectId}/work-package (warranty verified source documents;
 *   P/handover-documents returns 403 for PM and is intentionally not called)
 * - GET /api/v1/projects/{projectId}/exports (completed project export files if fileId is exposed)
 */
export async function loadVerifiedFileSources(
  projectId: string,
  signal?: AbortSignal,
): Promise<VerifiedFileSource[]> {
  const seen = new Set<string>();
  const sources: VerifiedFileSource[] = [];

  const addSource = (item: VerifiedFileSource) => {
    const normalizedId = item.fileId.toLowerCase();
    if (!guid.test(normalizedId) || seen.has(normalizedId)) return;
    seen.add(normalizedId);
    sources.push({ ...item, fileId: normalizedId });
  };

  const [workPackageResult, exportsResult] = await Promise.allSettled([
    request<WorkPackageView>('/projects/' + encodeURIComponent(projectId) + '/work-package', { signal }),
    request<Page<ExportJobSummary>>('/projects/' + encodeURIComponent(projectId) + '/exports?limit=20', { signal }),
  ]);

  if (workPackageResult.status === 'fulfilled' && Array.isArray(workPackageResult.value?.warranties)) {
    workPackageResult.value.warranties.forEach((warranty, index) => {
      const doc = warranty.sourceDocument ?? warranty.document;
      const candidateId =
        doc?.fileId ??
        doc?.id ??
        warranty.sourceDocumentFileId ??
        warranty.documentFileId ??
        warranty.handoverDocumentFileId;
      if (!candidateId) return;
      const status = doc?.verificationStatus ?? doc?.status;
      if (status && status !== 'VERIFIED') return;
      const label =
        doc?.title?.trim() ||
        doc?.name?.trim() ||
        `Hồ sơ nguồn bảo hành #${index + 1}`;
      const subtitle = warranty.warrantyEndDate
        ? `Bảo hành đến ${warranty.warrantyEndDate.split('-').reverse().join('/')}`
        : undefined;
      addSource({
        fileId: candidateId,
        label,
        sourceKind: 'WARRANTY_DOCUMENT',
        subtitle,
      });
    });
  }

  if (exportsResult.status === 'fulfilled' && Array.isArray(exportsResult.value?.items)) {
    exportsResult.value.items.forEach((row) => {
      if (row.projectId !== projectId || row.status !== 'SUCCEEDED') return;
      const candidateId = row.outputFileId ?? row.fileId;
      if (!candidateId) return;
      addSource({
        fileId: candidateId,
        label: `Tệp xuất ${row.format} (${row.kind})`,
        sourceKind: 'EXPORT',
        subtitle: row.createdAt,
      });
    });
  }

  return sources;
}
