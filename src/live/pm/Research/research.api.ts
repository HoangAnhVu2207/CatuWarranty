import {ApiError, request, writeJson} from '../../core/http';
import {projectRoot} from '../../core/schedule';
import type {
  AiMockRunViewDto,
  AiResultV1Dto,
  LabelAnnotationDto,
  LabelSourceKind,
  ReadOutcome,
  TrainingLabelPageDto,
  TrainingLabelViewDto,
  ValidationMetricsPageDto,
  ValidationResultDto,
} from './research.types';

function sameId(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
}

function mapReadError<T>(error: unknown): ReadOutcome<T> {
  if (error instanceof ApiError) {
    if (error.status === 403) {
      return {kind: 'forbidden', code: error.code, message: error.message};
    }
    if (error.status === 404) {
      return {kind: 'not_found', code: error.code, message: error.message};
    }
    if (error.status === 409 && error.code === 'result_not_ready') {
      return {kind: 'not_ready', code: error.code, message: 'Kết quả mô phỏng chưa sẵn sàng.'};
    }
  }
  throw error;
}

/* -------------------------------------------------------------------------- */
/* Training Labels — TrainingLabelsController.cs                              */
/* -------------------------------------------------------------------------- */

/**
 * GET /api/v1/projects/{projectId}/labels?pageSize=50&cursor=...
 * Exact pagination parameters per TrainingLabelsController.List (pageSize, cursor).
 * Validates projectId pin on every returned item.
 */
export async function listTrainingLabels(
  projectId: string,
  options: {pageSize?: number; cursor?: string | null; signal?: AbortSignal} = {},
): Promise<ReadOutcome<TrainingLabelPageDto>> {
  const query = new URLSearchParams();
  query.set('pageSize', String(options.pageSize ?? 50));
  if (options.cursor) query.set('cursor', options.cursor);

  try {
    const page = await request<TrainingLabelPageDto>(
      `${projectRoot(projectId)}/labels?${query.toString()}`,
      {signal: options.signal},
    );
    const items = Array.isArray(page.items) ? page.items : [];
    const mismatched = items.some(item => !sameId(item.projectId, projectId));
    if (mismatched) {
      return {
        kind: 'pin_mismatch',
        message: 'Danh sách nhãn trả về không khớp mã dự án đang chọn.',
      };
    }
    return {
      kind: 'ok',
      data: {
        items,
        nextCursor: page.nextCursor ?? null,
      },
    };
  } catch (error) {
    return mapReadError(error);
  }
}

/**
 * GET /api/v1/projects/{projectId}/labels/{labelId}
 * Validates projectId pin on the returned TrainingLabelViewDto.
 */
export async function getTrainingLabel(
  projectId: string,
  labelId: string,
  signal?: AbortSignal,
): Promise<ReadOutcome<TrainingLabelViewDto>> {
  try {
    const label = await request<TrainingLabelViewDto>(
      `${projectRoot(projectId)}/labels/${encodeURIComponent(labelId)}`,
      {signal},
    );
    if (!sameId(label.projectId, projectId)) {
      return {
        kind: 'pin_mismatch',
        message: 'Nhãn huấn luyện không thuộc dự án đang chọn.',
      };
    }
    return {kind: 'ok', data: label};
  } catch (error) {
    return mapReadError(error);
  }
}

/* -------------------------------------------------------------------------- */
/* Validation Metrics & Runs — ReportingController.cs & ProcessingV2Controller */
/* -------------------------------------------------------------------------- */

/**
 * GET /api/v1/projects/{projectId}/reports/items?metric=validationMetrics&pageSize=50&cursor=...
 * Exact pagination parameters per ReportingController.Items (pageSize, cursor).
 */
export async function listValidationMetrics(
  projectId: string,
  options: {pageSize?: number; cursor?: string | null; signal?: AbortSignal} = {},
): Promise<ReadOutcome<ValidationMetricsPageDto>> {
  const query = new URLSearchParams();
  query.set('metric', 'validationMetrics');
  query.set('pageSize', String(options.pageSize ?? 50));
  if (options.cursor) query.set('cursor', options.cursor);

  try {
    const page = await request<ValidationMetricsPageDto>(
      `${projectRoot(projectId)}/reports/items?${query.toString()}`,
      {signal: options.signal},
    );
    return {
      kind: 'ok',
      data: {
        schemaVersion: page.schemaVersion,
        metric: page.metric,
        readAt: page.readAt,
        items: Array.isArray(page.items) ? page.items : [],
        nextCursor: page.nextCursor ?? null,
        availability: page.availability ?? {availability: 'UNKNOWN', reasonCodes: []},
      },
    };
  } catch (error) {
    return mapReadError(error);
  }
}

/**
 * GET /api/v1/validation-runs/{runId}
 * Global route: ValidationResultDto does not include projectId, so callers MUST
 * pass the set of project-pinned runIds resolved from project-scoped endpoints
 * (e.g. listValidationMetrics for the active projectId) before presenting results.
 */
export async function getPinnedValidationRun(
  runId: string,
  pinnedProjectRunIds: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<ReadOutcome<ValidationResultDto>> {
  const normalizedRunId = runId.trim().toLowerCase();
  const isPinned = Array.from(pinnedProjectRunIds).some(
    id => id.trim().toLowerCase() === normalizedRunId,
  );
  if (!isPinned) {
    return {
      kind: 'pin_mismatch',
      message: 'Mã lượt kiểm định chưa được xác minh thuộc dự án đang chọn.',
    };
  }

  try {
    const result = await request<ValidationResultDto>(
      `/validation-runs/${encodeURIComponent(runId)}`,
      {signal},
    );
    if (!sameId(result.id, runId)) {
      return {
        kind: 'pin_mismatch',
        message: 'Phản hồi kiểm định không khớp mã lượt yêu cầu.',
      };
    }
    return {
      kind: 'ok',
      data: {
        ...result,
        exclusionReasons: Array.isArray(result.exclusionReasons) ? result.exclusionReasons : [],
      },
    };
  } catch (error) {
    return mapReadError(error);
  }
}

/* -------------------------------------------------------------------------- */
/* AI Mock Runs — AiMockRunsController.cs                                     */
/* -------------------------------------------------------------------------- */

/**
 * GET /api/v1/projects/{projectId}/ai-mock-runs/{runId}
 * Validates projectId pin on the returned AiMockRunViewDto.
 */
export async function getAiMockRun(
  projectId: string,
  runId: string,
  signal?: AbortSignal,
): Promise<ReadOutcome<AiMockRunViewDto>> {
  try {
    const view = await request<AiMockRunViewDto>(
      `${projectRoot(projectId)}/ai-mock-runs/${encodeURIComponent(runId)}`,
      {signal},
    );
    if (!sameId(view.projectId, projectId)) {
      return {
        kind: 'pin_mismatch',
        message: 'Lượt chạy mô phỏng không thuộc dự án đang chọn.',
      };
    }
    return {kind: 'ok', data: view};
  } catch (error) {
    return mapReadError(error);
  }
}

/**
 * GET /api/v1/projects/{projectId}/ai-mock-runs/{runId}/result
 * Validates runId pin and handles 409 result_not_ready cleanly.
 */
export async function getAiMockRunResult(
  projectId: string,
  runId: string,
  signal?: AbortSignal,
): Promise<ReadOutcome<AiResultV1Dto>> {
  try {
    const result = await request<AiResultV1Dto>(
      `${projectRoot(projectId)}/ai-mock-runs/${encodeURIComponent(runId)}/result`,
      {signal},
    );
    if (!sameId(result.runId, runId)) {
      return {
        kind: 'pin_mismatch',
        message: 'Kết quả mô phỏng không khớp mã lượt yêu cầu.',
      };
    }
    return {
      kind: 'ok',
      data: {
        ...result,
        detections: Array.isArray(result.detections) ? result.detections : [],
        matches: Array.isArray(result.matches) ? result.matches : [],
      },
    };
  } catch (error) {
    return mapReadError(error);
  }
}

/* -------------------------------------------------------------------------- */
/* AI Pipeline & Video Telemetry — AiVideoTelemetryController & ProcessingV2  */
/* -------------------------------------------------------------------------- */

export interface AiVideoWorkSummaryDto {
  workId: string;
  sourceVideoFileId: string;
  jobId: string;
  currentAttemptId: string;
  state: string;
  errorCode?: string | null;
}

export interface AiVideoWorkPageDto {
  items: AiVideoWorkSummaryDto[];
  offset: number;
  limit: number;
  hasMore: boolean;
}

export interface AiTelemetryViewDto {
  workId: string;
  attemptId: string;
  sourceVideoFileId: string;
  headRevisionId: string;
  status: string;
  positionMeaning?: string;
  measuredTelemetryStatus?: string;
  warning?: string | null;
}

export interface AiTelemetryAppendInput {
  kind: string;
  srtText?: string | null;
  offsetMs: number;
  estimate?: {startMs: number; endMs: number; lat: number; lng: number} | null;
  reason?: string | null;
  correctionReason?: string | null;
}

export interface BaselineItemInput {
  routeVersionId: string;
  segmentSetId: string;
  segmentId: string;
  targetBand: string;
  datasetId: string;
  assessmentId: string;
  expectedBaselineSelectionId?: string | null;
}

export interface BaselineSelectedItemDto {
  selectionId?: string;
  id?: string;
  routeVersionId: string;
  segmentSetId: string;
  segmentId: string;
  targetBand: string;
  datasetId: string;
  assessmentId: string;
}

export interface BaselineViewDto {
  id: string;
  items: BaselineSelectedItemDto[];
  selectedBy: string;
  selectedAt: string;
  version?: string | null;
}

export interface BandScopeInput {
  routeVersionId: string;
  segmentSetId: string;
  segmentIds: string[];
  targetBand: string;
}

export interface CreateProcessingJobInput {
  datasetId: string;
  scope: BandScopeInput;
  modelVersionId: string;
  preprocessingVersion: string;
  configVersion: string;
  mode: 'MOCK' | 'REAL';
}

export interface ProcessingJobResponseDto {
  id: string;
  status?: string | null;
  resultId?: string | null;
  attemptNumber: number;
  version?: string | null;
  jobType?: string | null;
  error?: string | null;
  gpsRecheckDatasetId?: string | null;
  gpsRecheckVideoFileId?: string | null;
}

export interface ValidationPairInput {
  groundTruthId: string;
  derivedMeasurementId: string;
}

export interface CreateValidationRunInput {
  pairs: ValidationPairInput[];
  modelVersionId: string;
  datasetSplitId: string;
  measurementType: string;
  unit: string;
}

export interface AiMockRunSummaryDto {
  id: string;
  projectId?: string;
  stage?: string | null;
  mode?: string | null;
  status?: string | null;
  processingJobId?: string | null;
  datasetId?: string | null;
  fixtureVersion?: string | null;
  createdAt?: string | null;
  errorCode?: string | null;
  version?: string | null;
}

export interface AiMockRunPageDto {
  items: AiMockRunSummaryDto[];
  nextCursor: string | null;
}

export interface CreateAiMockRunInput {
  datasetId: string;
  scope: BandScopeInput;
  modelVersionId: string;
  preprocessingVersion: string;
  configVersion: string;
  fixtureVersion: string;
  stage: 'VIDEO_ANALYSIS' | 'DUPLICATE_MATCHING';
  expectedGeometryVersion: string;
  analysisRunId?: string | null;
  candidateSnapshotId?: string | null;
}

export interface CreateTrainingLabelInput {
  sourceKind: LabelSourceKind;
  sourceId: string;
  sourceVersion?: string | null;
  fileId: string;
  annotation: LabelAnnotationDto;
  defectTypeCode?: string | null;
  reason?: string | null;
}

export interface ReviseTrainingLabelInput {
  fileId: string;
  annotation: LabelAnnotationDto;
  defectTypeCode?: string | null;
  reason?: string | null;
}

export interface ReviewTrainingLabelInput {
  decision: 'APPROVE' | 'REJECT';
  reason?: string | null;
}

/** GET /api/v1/projects/{projectId}/ai-videos?datasetId=... */
export async function discoverAiVideos(
  projectId: string,
  datasetId: string,
  options: {offset?: number; limit?: number; signal?: AbortSignal} = {},
): Promise<ReadOutcome<AiVideoWorkPageDto>> {
  const query = new URLSearchParams({
    datasetId,
    offset: String(options.offset ?? 0),
    limit: String(options.limit ?? 50),
  });
  try {
    const page = await request<AiVideoWorkPageDto>(
      `${projectRoot(projectId)}/ai-videos?${query.toString()}`,
      {signal: options.signal},
    );
    return {
      kind: 'ok',
      data: {
        items: Array.isArray(page.items) ? page.items : [],
        offset: page.offset ?? 0,
        limit: page.limit ?? 50,
        hasMore: Boolean(page.hasMore),
      },
    };
  } catch (error) {
    return mapReadError(error);
  }
}

/** GET /api/v1/projects/{projectId}/ai-videos/{workId}/telemetry */
export function getAiVideoTelemetry(
  projectId: string,
  workId: string,
  signal?: AbortSignal,
): Promise<AiTelemetryViewDto> {
  return request<AiTelemetryViewDto>(
    `${projectRoot(projectId)}/ai-videos/${encodeURIComponent(workId)}/telemetry`,
    {signal},
  );
}

/** POST /api/v1/projects/{projectId}/ai-videos/{workId}/telemetry-revisions */
export function appendAiTelemetryRevision(
  projectId: string,
  workId: string,
  input: AiTelemetryAppendInput,
  headRevisionId: string,
  idempotencyKey: string,
): Promise<{revisionId?: string}> {
  return writeJson<{revisionId?: string}>(
    `${projectRoot(projectId)}/ai-videos/${encodeURIComponent(workId)}/telemetry-revisions`,
    'POST',
    JSON.stringify({
      kind: input.kind,
      ...(input.srtText ? {srtText: input.srtText} : {}),
      offsetMs: input.offsetMs,
      ...(input.estimate ? {estimate: input.estimate} : {}),
      ...(input.reason ? {reason: input.reason} : {}),
      ...(input.correctionReason ? {correctionReason: input.correctionReason} : {}),
    }),
    idempotencyKey,
    headRevisionId,
  );
}

/** GET /api/v1/projects/{projectId}/baseline-selections */
export async function listBaselineSelections(
  projectId: string,
  options: {segmentSetId?: string; signal?: AbortSignal} = {},
): Promise<ReadOutcome<{items: BaselineSelectedItemDto[]}>> {
  const query = new URLSearchParams();
  if (options.segmentSetId) query.set('segmentSetId', options.segmentSetId);
  const qs = query.toString();
  try {
    const res = await request<{items?: BaselineSelectedItemDto[]}>(
      `${projectRoot(projectId)}/baseline-selections${qs ? `?${qs}` : ''}`,
      {signal: options.signal},
    );
    return {kind: 'ok', data: {items: Array.isArray(res.items) ? res.items : []}};
  } catch (error) {
    return mapReadError(error);
  }
}

/** POST /api/v1/projects/{projectId}/baseline-selections */
export function createBaselineSelection(
  projectId: string,
  input: {items: BaselineItemInput[]; reason: string},
  idempotencyKey: string,
): Promise<BaselineViewDto> {
  return writeJson<BaselineViewDto>(
    `${projectRoot(projectId)}/baseline-selections`,
    'POST',
    JSON.stringify({items: input.items, reason: input.reason}),
    idempotencyKey,
  );
}

/** POST /api/v1/processing-jobs */
export function createProcessingJob(
  input: CreateProcessingJobInput,
  idempotencyKey: string,
): Promise<ProcessingJobResponseDto> {
  return writeJson<ProcessingJobResponseDto>(
    '/processing-jobs',
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

/** GET /api/v1/processing-jobs/{jobId} */
export function getProcessingJob(
  jobId: string,
  signal?: AbortSignal,
): Promise<ProcessingJobResponseDto> {
  return request<ProcessingJobResponseDto>(`/processing-jobs/${encodeURIComponent(jobId)}`, {signal});
}

/** POST /api/v1/processing-jobs/{jobId}/retry */
export function retryProcessingJob(
  jobId: string,
  reason: string,
  version: string,
  idempotencyKey: string,
): Promise<ProcessingJobResponseDto> {
  return writeJson<ProcessingJobResponseDto>(
    `/processing-jobs/${encodeURIComponent(jobId)}/retry`,
    'POST',
    JSON.stringify({reason}),
    idempotencyKey,
    version,
  );
}

/** POST /api/v1/projects/{projectId}/validation-runs */
export function createValidationRun(
  projectId: string,
  input: CreateValidationRunInput,
  idempotencyKey: string,
): Promise<ProcessingJobResponseDto> {
  return writeJson<ProcessingJobResponseDto>(
    `${projectRoot(projectId)}/validation-runs`,
    'POST',
    JSON.stringify(input),
    idempotencyKey,
  );
}

/** GET /api/v1/projects/{projectId}/ai-mock-runs */
export async function listAiMockRuns(
  projectId: string,
  options: {limit?: number; cursor?: string | null; datasetId?: string; surveyTaskId?: string; signal?: AbortSignal} = {},
): Promise<ReadOutcome<AiMockRunPageDto>> {
  const query = new URLSearchParams();
  query.set('limit', String(options.limit ?? 50));
  if (options.cursor) query.set('cursor', options.cursor);
  if (options.datasetId) query.set('datasetId', options.datasetId);
  if (options.surveyTaskId) query.set('surveyTaskId', options.surveyTaskId);
  try {
    const page = await request<AiMockRunPageDto>(
      `${projectRoot(projectId)}/ai-mock-runs?${query.toString()}`,
      {signal: options.signal},
    );
    return {
      kind: 'ok',
      data: {
        items: Array.isArray(page.items) ? page.items : [],
        nextCursor: page.nextCursor ?? null,
      },
    };
  } catch (error) {
    return mapReadError(error);
  }
}

/** POST /api/v1/projects/{projectId}/ai-mock-runs */
export function createAiMockRun(
  projectId: string,
  input: CreateAiMockRunInput,
  idempotencyKey: string,
): Promise<AiMockRunViewDto> {
  const body: Record<string, unknown> = {
    datasetId: input.datasetId,
    scope: input.scope,
    modelVersionId: input.modelVersionId,
    preprocessingVersion: input.preprocessingVersion,
    configVersion: input.configVersion,
    fixtureVersion: input.fixtureVersion,
    stage: input.stage,
    expectedGeometryVersion: input.expectedGeometryVersion,
  };
  if (input.analysisRunId) body.analysisRunId = input.analysisRunId;
  if (input.candidateSnapshotId) body.candidateSnapshotId = input.candidateSnapshotId;
  return writeJson<AiMockRunViewDto>(
    `${projectRoot(projectId)}/ai-mock-runs`,
    'POST',
    JSON.stringify(body),
    idempotencyKey,
  );
}

/** POST /api/v1/projects/{projectId}/labels */
export function createTrainingLabel(
  projectId: string,
  input: CreateTrainingLabelInput,
  idempotencyKey: string,
): Promise<TrainingLabelViewDto> {
  return writeJson<TrainingLabelViewDto>(
    `${projectRoot(projectId)}/labels`,
    'POST',
    JSON.stringify({
      sourceKind: input.sourceKind,
      sourceId: input.sourceId,
      ...(input.sourceVersion ? {sourceVersion: input.sourceVersion} : {}),
      fileId: input.fileId,
      annotation: input.annotation,
      ...(input.defectTypeCode ? {defectTypeCode: input.defectTypeCode} : {}),
      ...(input.reason ? {reason: input.reason} : {}),
    }),
    idempotencyKey,
  );
}

/** POST /api/v1/projects/{projectId}/labels/{labelId}/revisions */
export function reviseTrainingLabel(
  projectId: string,
  labelId: string,
  input: ReviseTrainingLabelInput,
  version: string,
  idempotencyKey: string,
): Promise<TrainingLabelViewDto> {
  return writeJson<TrainingLabelViewDto>(
    `${projectRoot(projectId)}/labels/${encodeURIComponent(labelId)}/revisions`,
    'POST',
    JSON.stringify({
      fileId: input.fileId,
      annotation: input.annotation,
      ...(input.defectTypeCode ? {defectTypeCode: input.defectTypeCode} : {}),
      ...(input.reason ? {reason: input.reason} : {}),
    }),
    idempotencyKey,
    version,
  );
}

/** POST /api/v1/labels/{labelId}/review */
export function reviewTrainingLabel(
  labelId: string,
  input: ReviewTrainingLabelInput,
  version: string,
  idempotencyKey: string,
): Promise<TrainingLabelViewDto> {
  return writeJson<TrainingLabelViewDto>(
    `/labels/${encodeURIComponent(labelId)}/review`,
    'POST',
    JSON.stringify({
      decision: input.decision,
      ...(input.reason ? {reason: input.reason} : {}),
    }),
    idempotencyKey,
    version,
  );
}
