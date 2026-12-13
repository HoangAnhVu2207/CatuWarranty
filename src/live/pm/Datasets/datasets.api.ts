import {ApiError, request} from '../../core/http';
import {readSurveyTask} from '../Survey/Survey.api';
import type {SurveyTaskDetail} from '../Survey/Survey.types';
import {
  assertValidUuid,
  normalizeDatasetDetail,
  normalizeDatasetPage,
} from './datasets.adapters';
import {
  DatasetContractError,
  type PmDatasetDetail,
  type PmDatasetPage,
} from './datasets.types';

/**
 * Validates the pinned parent survey task via the established Survey reader
 * (`readSurveyTask` fails closed if task.id !== taskId or task.projectId !== projectId).
 */
export async function verifyPinnedSurveyTask(
  projectId: string,
  surveyTaskId: string,
  signal: AbortSignal,
): Promise<SurveyTaskDetail> {
  const validProjectId = assertValidUuid(projectId, 'mã dự án');
  const validTaskId = assertValidUuid(surveyTaskId, 'mã nhiệm vụ khảo sát');
  return readSurveyTask(validProjectId, validTaskId, signal);
}

export async function loadTaskDatasetsPage(
  projectId: string,
  surveyTaskId: string,
  options: {
    limit?: number;
    cursor?: string | null;
    signal: AbortSignal;
  },
): Promise<PmDatasetPage> {
  const validProjectId = assertValidUuid(projectId, 'mã dự án');
  const validTaskId = assertValidUuid(surveyTaskId, 'mã nhiệm vụ khảo sát');

  await readSurveyTask(validProjectId, validTaskId, options.signal);

  const query = new URLSearchParams();
  if (typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0) {
    query.set('limit', String(Math.floor(options.limit)));
  }
  if (options.cursor && options.cursor.trim()) {
    query.set('cursor', options.cursor.trim());
  }

  const qs = query.toString();
  const path = `/survey-tasks/${encodeURIComponent(validTaskId)}/datasets${qs ? `?${qs}` : ''}`;
  const raw = await request<unknown>(path, {signal: options.signal});
  return normalizeDatasetPage(raw, validTaskId);
}

/**
 * Reads GET /api/v1/datasets/{id} capturing both response body and ETag header,
 * and pins the returned DatasetDetail to datasetId, projectId, and surveyTaskId.
 */
export async function loadPinnedDatasetDetail(
  projectId: string,
  surveyTaskId: string,
  datasetId: string,
  signal: AbortSignal,
): Promise<PmDatasetDetail> {
  const validProjectId = assertValidUuid(projectId, 'mã dự án');
  const validTaskId = assertValidUuid(surveyTaskId, 'mã nhiệm vụ khảo sát');
  const validDatasetId = assertValidUuid(datasetId, 'mã bộ dữ liệu');

  const deadline = AbortSignal.timeout(20_000);
  const combinedSignal = AbortSignal.any([signal, deadline]);

  let res: Response;
  try {
    res = await fetch(`/api/v1/datasets/${encodeURIComponent(validDatasetId)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: combinedSignal,
    });
  } catch (error) {
    if (deadline.aborted && !signal.aborted) {
      throw new Error('Máy chủ phản hồi quá lâu. Vui lòng thử lại.');
    }
    if (error instanceof TypeError) {
      throw new Error('Không kết nối được máy chủ. Vui lòng thử lại.');
    }
    throw error;
  }

  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw new ApiError(
      res.status,
      problem?.code,
      problem?.correlationId ?? res.headers.get('x-correlation-id') ?? undefined,
      undefined,
      problem?.renewalAllowed === true,
    );
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new DatasetContractError('malformed', 'Dữ liệu chi tiết bộ dữ liệu không đúng định dạng.');
  }

  return normalizeDatasetDetail(body, res.headers.get('etag'), {
    projectId: validProjectId,
    surveyTaskId: validTaskId,
    datasetId: validDatasetId,
  });
}
