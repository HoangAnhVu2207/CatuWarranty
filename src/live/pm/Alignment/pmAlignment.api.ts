import {ApiError, request} from '../../core/http';
import {workPackage, type WorkPackage} from '../../Project/Project.api';
import {
  loadConfirmedGeometry,
  loadConfirmedSegmentSet,
  type AuthorizedRoadSection,
  type CanonicalGeometryReadResult,
  type ConfirmedGeometryDeps,
  type ConfirmedGeometrySnapshot,
  type ConfirmedSegmentSetResult,
  type DraftReadResult,
  type LoadConfirmedSegmentSetOptions,
  type RouteSelectionResult,
  type RouteTarget,
  type SegmentSetsReadResult,
  type SourceErrorKind,
  type SubmissionReadResult,
  type WorkPackageCurrentRoute,
  type WorkPackageReadResult,
} from '../../Geometry/geometry.api';

export type {
  AuthorizedRoadSection,
  CanonicalGeometryReadResult,
  ConfirmedGeometryDeps,
  ConfirmedGeometrySnapshot,
  ConfirmedSegmentSetResult,
  DraftReadResult,
  LoadConfirmedSegmentSetOptions,
  RouteSelectionResult,
  RouteTarget,
  SegmentSetsReadResult,
  SourceErrorKind,
  SubmissionReadResult,
  WorkPackageCurrentRoute,
  WorkPackageReadResult,
};

const ROUTE_SCOPED_PARAMS = ['segment', 'segmentSet', 'layout'] as const;
const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TECHNICAL_ERROR_PATTERN =
  /\b(?:HTTP\s*\d{3}|status\s*\d{3}|ERR_[A-Z0-9_]+|ECONN[A-Z]+|TypeError|SyntaxError|ReferenceError|Failed to fetch|NetworkError|[a-z]+(?:_[a-z0-9]+)+)\b|(?:^|[\s:(])(?:40[01349]|412|42[289]|50[0-4])(?=$|[\s:.,)])/i;

export type PmAlignmentQuery = {
  roadSectionId: string | null;
  routeVersionId: string | null;
  segment: string | null;
};

export type PmAlignmentQueryUpdates = {
  roadSectionId?: string | null;
  routeVersionId?: string | null;
  segment?: string | null;
  clearRouteScoped?: boolean;
};

export type LoadPmAlignmentOptions = {
  roadSectionId?: string | null;
  routeVersionId?: string | null;
  includeDraft?: boolean;
  deps?: ConfirmedGeometryDeps;
};

export type PmAlignmentGateResult =
  | {status: 'ok'; projectId: string; workPackage: WorkPackage}
  | {status: SourceErrorKind | 'invalid'; message: string};

export type PmConfirmedRouteView =
  | {
      status: 'resolved';
      source: 'url' | 'confirmed_submission' | 'work_package';
      target: RouteTarget;
      canonicalState: CanonicalGeometryReadResult;
      segmentSetsState: SegmentSetsReadResult;
      isSampleOnly: boolean;
    }
  | {
      status: 'preserved_available';
      selectionMode: 'single_confirmable' | 'explicit_required';
      selectableRoutes: WorkPackageCurrentRoute[];
      message: string;
    }
  | {
      status: 'selection_required';
      options: WorkPackageCurrentRoute[];
    }
  | {
      status: 'empty';
      message: string;
    }
  | {
      status: 'reference_error';
      reason: 'incomplete_url_pair' | 'url_not_in_work_package' | 'url_unverifiable';
      message: string;
    }
  | {
      status: 'conflict';
      reason: 'confirmed_missing_in_work_package' | 'confirmed_mismatch_work_package';
      message: string;
      currentRoutes?: WorkPackageCurrentRoute[];
    }
  | {
      status: 'unverified';
      reason: SourceErrorKind | 'invalid';
      message: string;
    }
  | {
      status: 'invalid';
      message: string;
    };

export type PmDraftView = {
  submissionState: SubmissionReadResult;
  draftState: DraftReadResult;
};

export type PmAlignmentReadResult =
  | {
      status: 'blocked';
      projectId: string;
      gate: Exclude<PmAlignmentGateResult, {status: 'ok'}>;
      snapshot: null;
      draftView: null;
      confirmedView: null;
    }
  | {
      status: 'ready';
      projectId: string;
      gate: {status: 'ok'; projectId: string; workPackage: WorkPackage};
      snapshot: ConfirmedGeometrySnapshot;
      draftView: PmDraftView;
      confirmedView: PmConfirmedRouteView;
    };

function nonEmptyParam(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  return false;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (typeof signal.throwIfAborted === 'function') signal.throwIfAborted();
  throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError');
}

function sanitizeGateError(message: string | undefined, fallback: string): string {
  if (!message) return fallback;
  const trimmed = message.trim();
  if (!trimmed || UUID_PATTERN.test(trimmed) || TECHNICAL_ERROR_PATTERN.test(trimmed)) return fallback;
  return trimmed;
}

function classifyWorkPackageGateError(
  error: unknown,
  signal?: AbortSignal,
): Exclude<PmAlignmentGateResult, {status: 'ok'}> {
  if (isAbortError(error, signal)) throw error;
  if (error instanceof ApiError) {
    if (error.status === 401) {
      return {status: 'unauthorized', message: 'Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại.'};
    }
    if (error.status === 403) {
      return {status: 'forbidden', message: 'Bạn không có quyền xem danh sách tuyến thuộc gói công việc của dự án này.'};
    }
    if (error.status === 404) {
      return {status: 'not_found', message: 'Không tìm thấy gói công việc của dự án đã chọn.'};
    }
    if (error.status === 429 || error.status >= 500) {
      return {
        status: 'unavailable',
        message: 'Hệ thống tạm thời gián đoạn, chưa thể xác minh danh sách tuyến của dự án. Vui lòng thử lại sau.',
      };
    }
    return {
      status: 'error',
      message: sanitizeGateError(error.message, 'Chưa thể tải gói công việc của dự án. Vui lòng thử lại.'),
    };
  }
  return {
    status: 'unavailable',
    message: 'Hệ thống tạm thời gián đoạn, chưa thể xác minh danh sách tuyến của dự án. Vui lòng thử lại sau.',
  };
}

function validateWorkPackagePayload(wp: WorkPackage | null | undefined, projectId: string): PmAlignmentGateResult {
  if (!wp || typeof wp !== 'object') {
    return {status: 'invalid', message: 'Dữ liệu gói công việc của dự án chưa hợp lệ.'};
  }
  const wpProjectId = typeof wp.projectId === 'string' ? wp.projectId.trim() : '';
  if (wpProjectId !== projectId) {
    return {status: 'invalid', message: 'Gói công việc không thuộc dự án đã chọn.'};
  }
  if (!Array.isArray(wp.roadSections)) {
    return {status: 'invalid', message: 'Danh sách tuyến trong gói công việc chưa hợp lệ.'};
  }
  return {status: 'ok', projectId, workPackage: wp};
}

function deriveConfirmedRouteView(snapshot: ConfirmedGeometrySnapshot): PmConfirmedRouteView {
  const {routeSelection, canonicalState, segmentSetsState} = snapshot;
  if (routeSelection.status === 'resolved') {
    return {
      status: 'resolved',
      source: routeSelection.source,
      target: routeSelection.target,
      canonicalState,
      segmentSetsState,
      isSampleOnly: canonicalState.status === 'sample',
    };
  }
  if (routeSelection.status === 'draft_priority') {
    if (routeSelection.currentRoutes.length > 0) {
      const selectionMode = routeSelection.currentRoutes.length === 1 ? 'single_confirmable' : 'explicit_required';
      return {
        status: 'preserved_available',
        selectionMode,
        selectableRoutes: routeSelection.currentRoutes,
        message:
          selectionMode === 'single_confirmable'
            ? 'Đang có bản trình tuyến mới. Bạn có thể chọn mở tuyến đã xác nhận hiện hành để đối chiếu.'
            : 'Đang có bản trình tuyến mới. Hãy chọn cụ thể một tuyến đã xác nhận hiện hành để đối chiếu.',
      };
    }
    return {
      status: 'empty',
      message: 'Dự án chưa có tuyến đã xác nhận.',
    };
  }
  if (routeSelection.status === 'selection_required') {
    return {status: 'selection_required', options: routeSelection.options};
  }
  if (routeSelection.status === 'empty') {
    return {status: 'empty', message: routeSelection.message};
  }
  if (routeSelection.status === 'reference_error') {
    return {status: 'reference_error', reason: routeSelection.reason, message: routeSelection.message};
  }
  if (routeSelection.status === 'conflict') {
    return {
      status: 'conflict',
      reason: routeSelection.reason,
      message: routeSelection.message,
      currentRoutes: routeSelection.currentRoutes,
    };
  }
  if (routeSelection.status === 'unverified') {
    return {status: 'unverified', reason: routeSelection.reason, message: routeSelection.message};
  }
  return {status: 'invalid', message: routeSelection.message};
}

export function parsePmAlignmentQuery(queryString: string): PmAlignmentQuery {
  const params = new URLSearchParams(queryString);
  return {
    roadSectionId: nonEmptyParam(params.get('roadSectionId')),
    routeVersionId: nonEmptyParam(params.get('routeVersionId')),
    segment: nonEmptyParam(params.get('segment')),
  };
}

export function buildPmAlignmentQuery(currentQuery: string, updates: PmAlignmentQueryUpdates): string {
  const params = new URLSearchParams(currentQuery);
  const currentRoadSectionId = nonEmptyParam(params.get('roadSectionId'));
  const currentRouteVersionId = nonEmptyParam(params.get('routeVersionId'));

  const nextRoadSectionId =
    updates.roadSectionId !== undefined ? nonEmptyParam(updates.roadSectionId) : currentRoadSectionId;
  const nextRouteVersionId =
    updates.routeVersionId !== undefined ? nonEmptyParam(updates.routeVersionId) : currentRouteVersionId;

  const routeChanged =
    nextRoadSectionId !== currentRoadSectionId || nextRouteVersionId !== currentRouteVersionId;

  if (updates.clearRouteScoped || routeChanged) {
    for (const key of ROUTE_SCOPED_PARAMS) params.delete(key);
  }
  if (updates.roadSectionId !== undefined) {
    if (nextRoadSectionId) params.set('roadSectionId', nextRoadSectionId);
    else params.delete('roadSectionId');
  }
  if (updates.routeVersionId !== undefined) {
    if (nextRouteVersionId) params.set('routeVersionId', nextRouteVersionId);
    else params.delete('routeVersionId');
  }
  if (updates.segment !== undefined) {
    const nextSegment = nonEmptyParam(updates.segment);
    if (nextSegment) params.set('segment', nextSegment);
    else params.delete('segment');
  }
  return params.toString();
}

export function createPmAlignmentRequestGuard() {
  let controller: AbortController | null = null;
  return {
    begin(): AbortSignal {
      controller?.abort();
      controller = new AbortController();
      return controller.signal;
    },
    cancel(): void {
      controller?.abort();
      controller = null;
    },
  };
}

export async function loadPmAlignmentSnapshot(
  projectId: string,
  signal: AbortSignal,
  options: LoadPmAlignmentOptions = {},
): Promise<PmAlignmentReadResult> {
  throwIfAborted(signal);
  const loadWp = options.deps?.workPackage ?? workPackage;

  let gate: PmAlignmentGateResult;
  try {
    const wp = await loadWp(projectId, signal);
    throwIfAborted(signal);
    gate = validateWorkPackagePayload(wp, projectId);
  } catch (error) {
    const failed = classifyWorkPackageGateError(error, signal);
    return {
      status: 'blocked',
      projectId,
      gate: failed,
      snapshot: null,
      draftView: null,
      confirmedView: null,
    };
  }

  if (gate.status !== 'ok') {
    return {
      status: 'blocked',
      projectId,
      gate,
      snapshot: null,
      draftView: null,
      confirmedView: null,
    };
  }

  const validatedWp = gate.workPackage;
  const snapshot = await loadConfirmedGeometry(projectId, signal, {
    roadSectionId: options.roadSectionId,
    routeVersionId: options.routeVersionId,
    includeDraft: options.includeDraft ?? true,
    deps: {
      request: options.deps?.request ?? request,
      workPackage: async () => validatedWp,
    },
  });
  throwIfAborted(signal);

  return {
    status: 'ready',
    projectId,
    gate,
    snapshot,
    draftView: {
      submissionState: snapshot.submissionState,
      draftState: snapshot.draftState,
    },
    confirmedView: deriveConfirmedRouteView(snapshot),
  };
}

export async function loadPmAlignmentSegmentSet(
  projectId: string,
  roadSectionId: string,
  routeVersionId: string,
  routePath: string,
  segmentSetId: string,
  signal: AbortSignal,
  options: LoadConfirmedSegmentSetOptions = {},
): Promise<ConfirmedSegmentSetResult> {
  throwIfAborted(signal);
  return loadConfirmedSegmentSet(projectId, roadSectionId, routeVersionId, routePath, segmentSetId, signal, options);
}
