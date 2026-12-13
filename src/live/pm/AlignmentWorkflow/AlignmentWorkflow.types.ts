import type {
  AuthorizedRoadSection,
  ConfirmedGeometrySnapshot,
  ConfirmedSegmentSetResult,
  Draft,
  DraftReadResult,
  Line,
  LoadConfirmedSegmentSetOptions,
  Readiness,
  RouteGeometry,
  RouteGeometryMeta,
  Segment,
  SegmentSet,
  SourceErrorKind,
  SubmissionReadResult,
  WidthProfile,
  WorkPackageCurrentRoute,
} from '../../Geometry/geometry.api';
import type {
  LoadPmAlignmentOptions,
  PmAlignmentGateResult,
  PmAlignmentReadResult,
  PmConfirmedRouteView,
  PmDraftView,
} from '../Alignment/pmAlignment.api';

export type {
  AuthorizedRoadSection,
  ConfirmedGeometrySnapshot,
  ConfirmedSegmentSetResult,
  Draft,
  DraftReadResult,
  Line,
  LoadConfirmedSegmentSetOptions,
  LoadPmAlignmentOptions,
  PmAlignmentGateResult,
  PmAlignmentReadResult,
  PmConfirmedRouteView,
  PmDraftView,
  Readiness,
  RouteGeometry,
  RouteGeometryMeta,
  Segment,
  SegmentSet,
  SourceErrorKind,
  SubmissionReadResult,
  WidthProfile,
  WorkPackageCurrentRoute,
};

export interface GeometryPoint {
  x: number;
  y: number;
}

export interface GeometryShape {
  type: string;
  coordinates: unknown;
}

export interface GeometryDraftInput {
  sourceKind: string;
  sourceCrs: number;
  stationOriginMeters: number;
  changeReason: string;
  coordinates?: GeometryPoint[] | null;
  sourceFileId?: string | null;
  trackIndex?: number | null;
  trackSegmentIndex?: number | null;
  widthProfile: WidthProfile[];
  surveyWidthMeters: number;
  branchCode?: string | null;
  roadCode?: string | null;
  roadName?: string | null;
  routeSystemId?: string | null;
  routeKind?: string | null;
  parentRouteVersionId?: string | null;
  junctionOffsetMeters?: number | null;
  declaredLengthMeters?: number | null;
  tessellationToleranceMeters?: number | null;
  nativeAlignment?: unknown | null;
  chainageCalibration?: unknown | null;
}

export interface GeometryDraftView {
  id: string;
  projectId: string;
  roadSectionId?: string | null;
  roadCode: string;
  roadName?: string | null;
  status: string;
  sourceKind: string;
  sourceCrs: number;
  sourceFileId?: string | null;
  sourceChecksum?: string | null;
  trackIndex?: number | null;
  trackSegmentIndex?: number | null;
  originalCoordinates: GeometryPoint[];
  editedCoordinates: GeometryPoint[];
  stationOriginMeters: number;
  widthProfile: WidthProfile[];
  surveyWidthMeters: number;
  createdBy?: string;
  updatedBy?: string;
  version: string;
  readiness?: Readiness | null;
  routeSystemId?: string | null;
  routeKind?: string | null;
  parentRouteVersionId?: string | null;
  junctionOffsetMeters?: number | null;
  declaredLengthMeters?: number | null;
  tessellationToleranceMeters?: number | null;
  nativeAlignment?: unknown | null;
  chainageCalibration?: unknown | null;
}

export interface GeometryPreviewView {
  sourceCrs: number;
  engineeringSrid: number;
  lengthMeters: number;
  metricCenterline: GeometryShape;
  wgs84Centerline?: GeometryShape | null;
  roadSurface: GeometryShape;
  surveyArea: GeometryShape;
  warnings: string[];
  crsProfileRevisionId?: string | null;
  sampleOnly: boolean;
}

export interface SubmissionReviewEntry {
  number: number;
  outcome: string;
  rejectionReason?: string | null;
  decidedAt?: string | null;
  decidedBy?: string | null;
  submittedAt?: string | null;
  submittedBy?: string | null;
}

export interface GeometrySubmissionView {
  projectId: string;
  draftId?: string | null;
  roadSectionId?: string | null;
  status: string;
  confirmedRouteVersionId?: string | null;
  version?: string | null;
  currentReview?: SubmissionReviewEntry | null;
  previousRejection?: SubmissionReviewEntry | null;
  reviews?: SubmissionReviewEntry[];
}

export interface SegmentDefinitionInput {
  targetLengthMeters: number;
  remainderMode: string;
  boundariesMeters?: number[] | null;
  tessellationToleranceMeters?: number | null;
}

export interface SegmentPreviewItem {
  id?: string | null;
  sequence: number;
  fromOffsetMeters: number;
  toOffsetMeters: number;
  startStationMeters: number;
  endStationMeters: number;
  lengthMeters: number;
  metricGeometry: GeometryShape;
  wgs84Geometry?: GeometryShape | null;
}

export interface SegmentPreviewView {
  routeVersionId: string;
  totalLengthMeters: number;
  boundariesMeters: number[];
  segments: SegmentPreviewItem[];
  definitionHash: string;
}

export interface SegmentSetDetailView {
  id: string;
  routeVersionId: string;
  status: string;
  definition?: SegmentDefinitionInput | null;
  geometryHash?: string | null;
  segments: Segment[];
  publishedBy?: string | null;
  publishedAt?: string | null;
  version: string;
  metadataStatus?: string;
  missingMetadata?: string[];
}

export interface SegmentPublishInput {
  expectedPublishedSetId: string | null;
  reason: string;
}

export interface GeometryPackageView {
  schemaVersion?: string;
  projectId: string;
  route: RouteGeometry;
  segmentSet: SegmentSetDetailView;
}

export type PmSubmissionReadResult =
  | { status: 'ok'; submission: GeometrySubmissionView }
  | { status: 'empty' }
  | { status: SourceErrorKind | 'invalid'; message: string };

export type PmDraftReadResult =
  | { status: 'ok'; draft: GeometryDraftView; readiness: Readiness }
  | { status: 'readiness_error'; draft: GeometryDraftView; message: string }
  | { status: 'empty' }
  | { status: SourceErrorKind | 'invalid'; message: string };

export interface PmRouteContext {
  projectId: string;
  roadSectionId: string;
  routeVersionId: string;
}

export type PmAlignmentWorkflowSnapshot =
  | {
      status: 'blocked';
      projectId: string;
      gate: Exclude<PmAlignmentGateResult, { status: 'ok' }>;
    }
  | {
      status: 'ready';
      projectId: string;
      alignment: Extract<PmAlignmentReadResult, { status: 'ready' }>;
      submissionHistory: PmSubmissionReadResult;
    };

export type MutationErrorKind =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'precondition'
  | 'validation'
  | 'unavailable'
  | 'error';

export interface MutationFailure {
  kind: MutationErrorKind;
  status?: number;
  code?: string;
  correlationId?: string;
  message: string;
  requiresReload: boolean;
}
