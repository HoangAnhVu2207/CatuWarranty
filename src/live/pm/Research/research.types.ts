/**
 * Verified Read DTOs for PM Research (`src/live/pm/Research/`).
 *
 * Every interface below is derived strictly from pinned BE sources:
 * - TrainingLabels: `RoadGuardSystem.DTOs/Labels/TrainingLabelDtos.cs`
 *   & `RoadGuardSystem.API/Controllers/TrainingLabelsController.cs`
 * - Reporting Validation Metrics: `RoadGuardSystem.DTOs/Reporting/ReportingDtos.cs`
 *   & `RoadGuardSystem.API/Controllers/ReportingController.cs`
 * - Validation Runs: `RoadGuardSystem.DTOs/Processing/ValidationResultDto.cs`
 *   & `RoadGuardSystem.API/Controllers/ProcessingV2Controller.cs`
 * - AI Mock Runs: `RoadGuardSystem.DTOs/Processing/Anh02AiDtos.cs`
 *   & `RoadGuardSystem.API/Controllers/AiMockRunsController.cs`
 */

export type ReadOutcome<T> =
  | {kind: 'ok'; data: T}
  | {kind: 'forbidden'; code?: string; message: string}
  | {kind: 'not_found'; code?: string; message: string}
  | {kind: 'not_ready'; code?: string; message: string}
  | {kind: 'pin_mismatch'; message: string};

/* -------------------------------------------------------------------------- */
/* Training Labels (TrainingLabelDtos.cs)                                     */
/* -------------------------------------------------------------------------- */

export type LabelSourceKind = 'REPORT' | 'AI_DETECTION';

export interface LabelAnnotationDto {
  kind: string | null;
  coordinateSpace: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TrainingLabelViewDto {
  id: string;
  projectId: string;
  revision: number;
  status: string;
  sourceKind: LabelSourceKind | string;
  sourceId: string;
  sourceVersion: string;
  fileId: string;
  fileVersion: string;
  annotation: LabelAnnotationDto;
  defectTypeCode: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewReason: string | null;
  version: string;
}

export interface TrainingLabelPageDto {
  items: TrainingLabelViewDto[];
  nextCursor: string | null;
}

/* -------------------------------------------------------------------------- */
/* Reporting Validation Metrics (ReportingDtos.cs)                            */
/* -------------------------------------------------------------------------- */

export interface ReportingAvailabilityDto {
  availability: string;
  reasonCodes: string[];
}

export interface ValidationMetricItemDto {
  id: string;
  metric: string;
  type: string;
  version: string;
  status?: string | null;
  parentTaskId?: string | null;
  routeVersionId?: string | null;
  segmentSetId?: string | null;
  segmentId?: string | null;
  band?: string | null;
  datasetId?: string | null;
  assessmentId?: string | null;
  sizeBytes?: number | null;
  unit?: string | null;
  bias?: number | null;
  mae?: number | null;
  rmse?: number | null;
  used?: number | null;
  excluded?: number | null;
  modelVersionId?: string | null;
  splitId?: string | null;
  measurementType?: string | null;
}

export interface ValidationMetricsPageDto {
  schemaVersion: string;
  metric: string;
  readAt: string;
  items: ValidationMetricItemDto[];
  nextCursor: string | null;
  availability: ReportingAvailabilityDto;
}

/* -------------------------------------------------------------------------- */
/* Validation Run Detail (ValidationResultDto.cs)                             */
/* -------------------------------------------------------------------------- */

export interface ValidationResultDto {
  id: string;
  usedCount: number;
  excludedCount: number;
  bias: number | null;
  mae: number | null;
  rmse: number | null;
  unit: string;
  exclusionReasons: string[];
}

/* -------------------------------------------------------------------------- */
/* AI Mock Runs (Anh02AiDtos.cs)                                              */
/* -------------------------------------------------------------------------- */

export interface AiMockRunViewDto {
  id: string;
  projectId: string;
  stage: string;
  mode: string;
  status: string;
  processingJobId: string;
  attemptId: string;
  manifestHash: string;
  resultId: string | null;
  fixtureVersion: string;
  errorCode: string | null;
  version: string;
}

export interface AiDetectionResultV1Dto {
  detectionId: string;
  sourceVideoFileId: string;
  frameFileId: string;
  frameFileVersion: string;
  timestampMs: number;
  typeCode: string;
  confidence: number;
  bbox: number[];
  segmentId: string | null;
  positionStatus: string;
  geometry?: unknown;
}

export interface AiMatchResultV1Dto {
  detectionId: string;
  candidateDefectId: string;
  candidateVersion: string;
  rank: number;
  score: number | null;
  reasonCodes: string[];
}

export interface AiResultV1Dto {
  schemaVersion: string;
  runId: string;
  stage: string;
  mode: string;
  jobId: string;
  attemptId: string;
  manifestHash: string;
  modelVersionId: string;
  fixtureVersion: string;
  resultHash: string;
  completedAt: string;
  detections: AiDetectionResultV1Dto[];
  matches: AiMatchResultV1Dto[];
}
