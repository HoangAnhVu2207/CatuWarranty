export type StatusTone = 'ok' | 'wait' | 'issue' | 'neutral';

export type StatusDisplay = {
  code: string | null;
  label: string;
  tone: StatusTone;
  isKnown: boolean;
};

export type DatasetErrorKind =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'scope_mismatch'
  | 'malformed'
  | 'network'
  | 'unknown';

export type ClassifiedDatasetError = {
  kind: DatasetErrorKind;
  status: number | null;
  code: string | null;
  correlation: string | null;
  message: string;
};

export type PanelState<T> =
  | {status: 'idle'}
  | {status: 'loading'}
  | {status: 'ready'; data: T}
  | {status: 'empty'; message?: string}
  | {status: 'error'; error: ClassifiedDatasetError};

export class DatasetContractError extends Error {
  constructor(
    readonly kind: Extract<DatasetErrorKind, 'not_found' | 'scope_mismatch' | 'malformed'>,
    message: string,
    readonly status: number | null = kind === 'not_found' ? 404 : null,
  ) {
    super(message);
    this.name = 'DatasetContractError';
  }
}

export type PinnedDatasetScope = {
  projectId: string;
  surveyTaskId: string;
  datasetId: string;
};

export type PmDatasetProcessingCounts = Record<string, number>;

export type PmDatasetSummary = {
  id: string;
  surveyTaskId: string | null;
  versionNo: number | null;
  version: string | null;
  integrityStatus: string | null;
  submittedAt: string | null;
  assessmentId: string | null;
  processingCounts: PmDatasetProcessingCounts | null;
};

export type PmDatasetPage = {
  items: PmDatasetSummary[];
  nextCursor: string | null;
  hasMore: boolean | null;
};

export type PmDatasetScopeItem = {
  routeVersionId: string;
  segmentSetId: string | null;
  segmentIds: string[] | null;
  targetBand: string | null;
};

export type PmDatasetSourceFile = {
  fileId: string;
  mediaType: string | null;
  purpose: string | null;
  sizeBytes: number | null;
  checksumSha256: string | null;
};

export type PmDatasetPair = {
  videoFileId: string | null;
  telemetryFileId: string | null;
  telemetryStatus: string | null;
};

export type PmDatasetVideoGpsCheck = {
  videoFileId: string;
  status: string | null;
  reasonCode: string | null;
  requestId: string | null;
};

export type PmDatasetDetail = {
  id: string;
  projectId: string;
  surveyTaskId: string;
  etag: string | null;
  versionNo: number | null;
  version: string | null;
  submittedAt: string | null;
  integrityStatus: string | null;
  sourceFiles: PmDatasetSourceFile[] | null;
  pairs: PmDatasetPair[] | null;
  scope: PmDatasetScopeItem[] | null;
  videoGpsChecks: PmDatasetVideoGpsCheck[];
};
