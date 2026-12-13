import {expect, test} from '@playwright/test';
import {ApiError} from '../src/live/core/http';
import {
  geometry,
  loadConfirmedGeometry,
  loadConfirmedSegmentSet,
  segmentSet,
  type ConfirmedGeometryDeps,
  type Line,
  type RouteGeometry,
} from '../src/live/Geometry/geometry.api';
import type {WorkPackage} from '../src/live/Project/Project.api';

const PROJECT = '72f84201-c001-4000-8000-000000000001';
const SECTION_A = '11111111-1111-4111-8111-111111111111';
const SECTION_B = '22222222-2222-4222-8222-222222222222';
const VERSION_A = 'c48d9a93-1111-4111-8111-111111111111';
const VERSION_B = 'aaaaaaaa-2222-4222-8222-222222222222';
const DRAFT_A = 'dddddddd-1111-4111-8111-111111111111';
const SET_A = 'eeeeeeee-1111-4111-8111-111111111111';
const SEG_1 = 'ffffffff-1111-4111-8111-111111111111';

const VALID_LINE: Line = {
  type: 'LineString',
  coordinates: [
    [106.7, 10.74],
    [106.705, 10.742],
  ],
};

const ROUTE_PATH_A = `/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}`;
const SUB_PATH = `/projects/${PROJECT}/road-geometry-submission`;
const DRAFT_PATH_A = `/projects/${PROJECT}/road-geometry-drafts/${DRAFT_A}`;
const SETS_PATH_A = `${ROUTE_PATH_A}/segment-sets?status=PUBLISHED&pageSize=50`;
const GEOM_PATH_A = `${ROUTE_PATH_A}/geometry`;

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TECH_RE = /\b(?:HTTP\s*\d{3}|403|404|500|502|503|504|access_forbidden|project_not_found|ERR_[A-Z_]+)\b/i;

function assertCleanError(message: string) {
  expect(message.trim().length).toBeGreaterThan(0);
  expect(message).not.toMatch(UUID_RE);
  expect(message).not.toMatch(TECH_RE);
}

function makeWorkPackage(roadSections: WorkPackage['roadSections'], projectId = PROJECT): WorkPackage {
  return {
    projectId,
    name: 'Dự án Đường Kênh Đông',
    status: 'ACTIVE',
    rowVersion: 'AAAAAAAA',
    roadSections,
  };
}

function makeRouteGeometry(overrides: Partial<RouteGeometry> = {}): RouteGeometry {
  return {
    projectId: PROJECT,
    roadSectionId: SECTION_A,
    routeVersionId: VERSION_A,
    isCurrent: true,
    sampleOnly: false,
    crsStatus: null,
    wgs84Centerline: VALID_LINE,
    widthProfile: [],
    sourceDraftId: DRAFT_A,
    ...overrides,
  };
}

function makeDeps(handlers: {
  workPackage?: (project: string, signal?: AbortSignal) => Promise<WorkPackage>;
  routes?: Record<string, (signal?: AbortSignal) => unknown | Promise<unknown>>;
}): {deps: ConfirmedGeometryDeps; calls: string[]} {
  const calls: string[] = [];
  const deps: ConfirmedGeometryDeps = {
    workPackage: async (project, signal) => {
      calls.push(`/projects/${project}/work-package`);
      if (!handlers.workPackage) throw new ApiError(404);
      return handlers.workPackage(project, signal);
    },
    request: (async <T,>(path: string, options?: RequestInit): Promise<T> => {
      calls.push(path);
      const fn = handlers.routes?.[path];
      if (!fn) throw new ApiError(404);
      return (await fn(options?.signal ?? undefined)) as T;
    }) as ConfirmedGeometryDeps['request'],
  };
  return {deps, calls};
}

test.describe('Task 1 — Geometry adapter regressions & contract', () => {
  test('Probe #1: GET submission 404 project_not_found không bị nhận empty; chỉ 404 không code hoặc road_geometry_submission_not_found là empty', async () => {
    const notFoundProject = makeDeps({
      workPackage: async () => makeWorkPackage([]),
      routes: {
        [SUB_PATH]: () => {
          throw new ApiError(404, 'project_not_found');
        },
      },
    });
    const snapProject404 = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: notFoundProject.deps});
    expect(snapProject404.submissionState.status).toBe('not_found');
    expect(snapProject404.routeSelection.status).toBe('unverified');
    if (snapProject404.submissionState.status === 'not_found') assertCleanError(snapProject404.submissionState.message);

    const missingByCode = makeDeps({
      workPackage: async () => makeWorkPackage([]),
      routes: {
        [SUB_PATH]: () => {
          throw new ApiError(404, 'road_geometry_submission_not_found');
        },
      },
    });
    const snapMissingCode = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: missingByCode.deps});
    expect(snapMissingCode.submissionState.status).toBe('empty');
    expect(snapMissingCode.routeSelection).toEqual({status: 'empty', message: 'Dự án chưa có tuyến đã xác nhận.'});

    const missingLegacyNoCode = makeDeps({
      workPackage: async () => makeWorkPackage([]),
      routes: {
        [SUB_PATH]: () => {
          throw new ApiError(404);
        },
      },
    });
    const snapLegacy404 = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: missingLegacyNoCode.deps});
    expect(snapLegacy404.submissionState.status).toBe('empty');
    expect(snapLegacy404.routeSelection.status).toBe('empty');
  });

  test('Probe #2: submission 200 {projectId} thiếu status không throw toUpperCase và không suy ra empty khi WP rỗng', async () => {
    const emptyWp = makeDeps({
      workPackage: async () => makeWorkPackage([]),
      routes: {
        [SUB_PATH]: () => ({projectId: PROJECT}),
      },
    });
    const snapEmptyWp = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: emptyWp.deps});
    expect(snapEmptyWp.submissionState.status).toBe('invalid');
    expect(snapEmptyWp.draftState.status).toBe('invalid');
    expect(snapEmptyWp.routeSelection.status).toBe('unverified');

    // Khi WP có tuyến current hợp lệ, canonical vẫn tải độc lập dù submission malformed
    const withRoute = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => ({projectId: PROJECT}),
        [GEOM_PATH_A]: () => makeRouteGeometry({crsStatus: null, sampleOnly: false, isCurrent: true}),
        [SETS_PATH_A]: () => ({items: []}),
      },
    });
    const snapWithRoute = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: withRoute.deps});
    expect(snapWithRoute.submissionState.status).toBe('invalid');
    expect(snapWithRoute.routeSelection.status).toBe('resolved');
    expect(snapWithRoute.canonicalState.status).toBe('ok');
  });

  test('Probe #3: work-package currentVersionId kiểu number bị đánh dấu invalid, không nhận null rồi suy ra empty', async () => {
    const {deps} = makeDeps({
      workPackage: async () =>
        makeWorkPackage([
          {
            roadSectionId: SECTION_A,
            code: 'KD-01',
            currentVersionId: 123 as unknown as string,
          },
        ]),
      routes: {
        [SUB_PATH]: () => {
          throw new ApiError(404, 'road_geometry_submission_not_found');
        },
      },
    });

    const snap = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps});
    expect(snap.workPackageState.status).toBe('ok');
    if (snap.workPackageState.status === 'ok') {
      expect(snap.workPackageState.hasInvalidSections).toBe(true);
      expect(snap.workPackageState.currentRoutes).toHaveLength(0);
    }
    expect(snap.routeSelection.status).toBe('invalid');
  });

  test('Probe #4: draft 200 null không làm throw toàn snapshot, canonical hợp lệ vẫn đọc độc lập', async () => {
    const {deps} = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => ({
          projectId: PROJECT,
          draftId: DRAFT_A,
          roadSectionId: SECTION_A,
          confirmedRouteVersionId: VERSION_A,
          status: 'CONFIRMED',
          version: 'v1',
        }),
        [DRAFT_PATH_A]: () => null,
        [GEOM_PATH_A]: () => makeRouteGeometry({isCurrent: true, crsStatus: null, sampleOnly: false}),
        [SETS_PATH_A]: () => ({items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]}),
      },
    });

    const snap = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps});
    expect(snap.draftState.status).toBe('invalid');
    expect(snap.routeSelection.status).toBe('resolved');
    expect(snap.canonicalState.status).toBe('ok');
    expect(snap.segmentSetsState.status).toBe('ok');
    expect(snap.segmentSetsState.items).toHaveLength(1);
  });

  test('Probe #5: phân biệt malformed LineString (invalid) với WGS84 vắng (missing_wgs84) và vẫn giữ danh sách đoạn', async () => {
    const malformedDeps = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => {
          throw new ApiError(404, 'road_geometry_submission_not_found');
        },
        [GEOM_PATH_A]: () =>
          makeRouteGeometry({
            wgs84Centerline: {type: 'LineString', coordinates: [[999, 999], [999, 999]]},
          }),
        [SETS_PATH_A]: () => ({items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]}),
      },
    });
    const snapMalformed = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: malformedDeps.deps});
    expect(snapMalformed.canonicalState.status).toBe('invalid');
    if (snapMalformed.canonicalState.status === 'invalid') {
      expect(snapMalformed.canonicalState.reason).toBe('malformed_wgs84');
    }
    expect(snapMalformed.segmentSetsState.status).toBe('ok');
    expect(snapMalformed.segmentSetsState.items).toHaveLength(1);

    const missingDeps = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => {
          throw new ApiError(404, 'road_geometry_submission_not_found');
        },
        [GEOM_PATH_A]: () => makeRouteGeometry({wgs84Centerline: undefined}),
        [SETS_PATH_A]: () => ({items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]}),
      },
    });
    const snapMissing = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: missingDeps.deps});
    expect(snapMissing.canonicalState.status).toBe('missing_wgs84');
    expect(snapMissing.segmentSetsState.status).toBe('ok');
    expect(snapMissing.segmentSetsState.items).toHaveLength(1);
  });

  test('không suy ra empty khi WP không có current nhưng bản trình lỗi 403/503', async () => {
    for (const status of [403, 503]) {
      const {deps} = makeDeps({
        workPackage: async () => makeWorkPackage([]),
        routes: {
          [SUB_PATH]: () => {
            throw new ApiError(status);
          },
        },
      });
      const snap = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps});
      expect(snap.routeSelection.status).toBe('unverified');
      if (snap.routeSelection.status === 'unverified') assertCleanError(snap.routeSelection.message);
    }
  });

  test('giữ contract work-package phẳng, loại shape lồng; giữ WGS84 legacy crsStatus=null, CANDIDATE minh họa, flag sai kiểu là invalid', async () => {
    const nestedWp = makeDeps({
      workPackage: async () => ({project: {id: PROJECT}, roadSections: []} as unknown as WorkPackage),
      routes: {[SUB_PATH]: () => {throw new ApiError(404, 'road_geometry_submission_not_found');}},
    });
    const snapNested = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: nestedWp.deps});
    expect(snapNested.workPackageState.status).toBe('invalid');
    expect(snapNested.routeSelection.status).toBe('unverified');

    const badFlags = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => {throw new ApiError(404, 'road_geometry_submission_not_found');},
        [GEOM_PATH_A]: () => makeRouteGeometry({sampleOnly: 'true' as unknown as boolean}),
        [SETS_PATH_A]: () => ({items: []}),
      },
    });
    const snapBadFlags = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: badFlags.deps});
    expect(snapBadFlags.canonicalState.status).toBe('invalid');
    if (snapBadFlags.canonicalState.status === 'invalid') expect(snapBadFlags.canonicalState.reason).toBe('invalid_flags');

    // CRS suy đoán ngoài hợp đồng (không phải null/APPROVED) không được vẽ như chính thức
    const unknownCrs = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => {throw new ApiError(404, 'road_geometry_submission_not_found');},
        [GEOM_PATH_A]: () => makeRouteGeometry({crsStatus: 'PROVISIONAL', sampleOnly: false}),
        [SETS_PATH_A]: () => ({items: []}),
      },
    });
    const snapUnknownCrs = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: unknownCrs.deps});
    expect(snapUnknownCrs.canonicalState.status).toBe('sample');

    // Baseline Docker: CANDIDATE / sampleOnly=true giữ authorizedSections
    const dockerBaseline = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', name: 'Kênh Đông', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => {throw new ApiError(404, 'road_geometry_submission_not_found');},
        [GEOM_PATH_A]: () => makeRouteGeometry({crsStatus: 'CANDIDATE', sampleOnly: true, isCurrent: true}),
        [SETS_PATH_A]: () => ({items: []}),
      },
    });
    const snapBaseline = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: dockerBaseline.deps});
    expect(snapBaseline.canonicalState.status).toBe('sample');
    expect(snapBaseline.authorizedSections).toHaveLength(1);
  });

  test('strict isCurrent, sourceDraftId, tách quyền bản trình 403, CONFIRMED thiếu draftId, multi-current và URL lỗi', async () => {
    // isCurrent: false bị từ chối strict
    const notCurrent = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => {throw new ApiError(404, 'road_geometry_submission_not_found');},
        [GEOM_PATH_A]: () => makeRouteGeometry({isCurrent: false}),
        [SETS_PATH_A]: () => ({items: []}),
      },
    });
    const snapNotCurrent = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: notCurrent.deps});
    expect(snapNotCurrent.canonicalState.status).toBe('invalid');
    if (snapNotCurrent.canonicalState.status === 'invalid') expect(snapNotCurrent.canonicalState.reason).toBe('not_current');

    // Draft 403 + WP 1 tuyến -> canonical độc lập
    const draft403 = makeDeps({
      workPackage: async () =>
        makeWorkPackage([{roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1}]),
      routes: {
        [SUB_PATH]: () => {throw new ApiError(403, 'access_forbidden');},
        [GEOM_PATH_A]: () => makeRouteGeometry({isCurrent: true, crsStatus: null, sampleOnly: false}),
        [SETS_PATH_A]: () => {throw new ApiError(403, 'access_forbidden');},
      },
    });
    const snapDraft403 = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: draft403.deps});
    expect(snapDraft403.draftState.status).toBe('forbidden');
    expect(snapDraft403.canonicalState.status).toBe('ok');
    expect(snapDraft403.segmentSetsState.status).toBe('forbidden');

    // CONFIRMED thiếu draftId + WP 503 + sai sourceDraftId bị chặn khi có
    const confirmedNoDraft = makeDeps({
      workPackage: async () => {throw new ApiError(503);},
      routes: {
        [SUB_PATH]: () => ({
          projectId: PROJECT,
          draftId: null,
          roadSectionId: SECTION_A,
          confirmedRouteVersionId: VERSION_A,
          status: 'CONFIRMED',
        }),
        [GEOM_PATH_A]: () => makeRouteGeometry({isCurrent: true, crsStatus: 'APPROVED', sampleOnly: false}),
        [SETS_PATH_A]: () => ({items: []}),
      },
    });
    const snapNoDraft = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: confirmedNoDraft.deps});
    expect(snapNoDraft.draftState.status).toBe('missing_draft');
    expect(snapNoDraft.canonicalState.status).toBe('ok');

    // Nhiều tuyến current -> selection_required; URL thiếu/sai -> reference_error
    const multiDeps = makeDeps({
      workPackage: async () =>
        makeWorkPackage([
          {roadSectionId: SECTION_A, code: 'KD-01', currentVersionId: VERSION_A, versionNo: 1},
          {roadSectionId: SECTION_B, code: 'KD-02', currentVersionId: VERSION_B, versionNo: 1},
        ]),
      routes: {[SUB_PATH]: () => {throw new ApiError(404, 'road_geometry_submission_not_found');}},
    });
    const snapMulti = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {deps: multiDeps.deps});
    expect(snapMulti.routeSelection.status).toBe('selection_required');

    const snapBadUrl = await loadConfirmedGeometry(PROJECT, new AbortController().signal, {
      deps: multiDeps.deps,
      roadSectionId: SECTION_A,
      routeVersionId: VERSION_B,
    });
    expect(snapBadUrl.routeSelection.status).toBe('reference_error');
  });

  test('loadConfirmedSegmentSet giữ fallback 404 và 200 sai danh tính, tuyệt đối không fallback 403, phát hiện xung đột metadata', async () => {
    const packagePath = `/projects/${PROJECT}/geometry-package?routeVersionId=${VERSION_A}&segmentSetId=${SET_A}`;
    const detailPath = `${ROUTE_PATH_A}/segment-sets/${SET_A}`;
    const publishedSet = {
      id: SET_A,
      routeVersionId: VERSION_A,
      status: 'PUBLISHED',
      version: 'v1',
      segments: [{id: SEG_1, sequence: 1, startStationMeters: 0, endStationMeters: 100, wgs84Geometry: VALID_LINE}],
    };

    const c404 = makeDeps({
      routes: {
        [packagePath]: () => {throw new ApiError(404);},
        [detailPath]: () => publishedSet,
      },
    });
    const r404 = await loadConfirmedSegmentSet(PROJECT, SECTION_A, VERSION_A, ROUTE_PATH_A, SET_A, new AbortController().signal, {deps: c404.deps});
    expect(r404.status).toBe('ok');
    if (r404.status === 'ok') expect(r404.source).toBe('segment_set_detail');
    expect(c404.calls).toEqual([packagePath, detailPath]);

    const c200Bad = makeDeps({
      routes: {
        [packagePath]: () => ({projectId: PROJECT, route: makeRouteGeometry({routeVersionId: VERSION_B}), segmentSet: publishedSet}),
        [detailPath]: () => publishedSet,
      },
    });
    const r200Bad = await loadConfirmedSegmentSet(PROJECT, SECTION_A, VERSION_A, ROUTE_PATH_A, SET_A, new AbortController().signal, {deps: c200Bad.deps});
    expect(r200Bad.status).toBe('ok');
    if (r200Bad.status === 'ok') {
      expect(r200Bad.source).toBe('segment_set_detail');
      expect(r200Bad.discardedPackage).toBe(true);
      expect(r200Bad.route).toBeUndefined();
    }
    expect(c200Bad.calls).toEqual([packagePath, detailPath]);

    const c403 = makeDeps({
      routes: {
        [packagePath]: () => {throw new ApiError(403, 'access_forbidden');},
        [detailPath]: () => publishedSet,
      },
    });
    const r403 = await loadConfirmedSegmentSet(PROJECT, SECTION_A, VERSION_A, ROUTE_PATH_A, SET_A, new AbortController().signal, {deps: c403.deps});
    expect(r403.status).toBe('forbidden');
    if (r403.status === 'forbidden') assertCleanError(r403.message);
    expect(c403.calls).toEqual([packagePath]);

    // Xung đột sampleOnly giữa canonical và geometry-package
    const cConflict = makeDeps({
      routes: {
        [packagePath]: () => ({
          projectId: PROJECT,
          route: makeRouteGeometry({sampleOnly: true, crsStatus: 'APPROVED'}),
          segmentSet: publishedSet,
        }),
      },
    });
    const rConflict = await loadConfirmedSegmentSet(PROJECT, SECTION_A, VERSION_A, ROUTE_PATH_A, SET_A, new AbortController().signal, {
      deps: cConflict.deps,
      canonicalRoute: makeRouteGeometry({sampleOnly: false, crsStatus: 'APPROVED'}),
    });
    expect(rConflict.status).toBe('ok');
    if (rConflict.status === 'ok') {
      expect(rConflict.metadataConflict).toBe(true);
      expect(rConflict.routeMetadata?.officialWgs84Eligible).toBe(false);
    }
  });

  test('AbortSignal được giữ nguyên và không chuyển thành lỗi mạng giả', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const {deps, calls} = makeDeps({});
    let preErr: unknown;
    try {
      await loadConfirmedGeometry(PROJECT, preAborted.signal, {deps});
    } catch (error) {
      preErr = error;
    }
    expect(preErr).toBeDefined();
    expect((preErr as Error).name).toBe('AbortError');
    expect(calls).toHaveLength(0);

    const mid = new AbortController();
    const midDeps = makeDeps({
      workPackage: async (_p, signal) => {
        mid.abort();
        throw signal?.reason ?? new DOMException('Aborted', 'AbortError');
      },
      routes: {[SUB_PATH]: async () => ({projectId: PROJECT, status: 'CONFIRMED'})},
    });
    let midErr: unknown;
    try {
      await loadConfirmedGeometry(PROJECT, mid.signal, {deps: midDeps.deps});
    } catch (error) {
      midErr = error;
    }
    expect(midErr).toBeDefined();
    expect((midErr as Error).name).toBe('AbortError');
  });

  test('legacy geometry() và segmentSet() giữ nguyên request và hành vi hiện hành', async () => {
    const requestedPaths: string[] = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedPaths.push(url);
      const jsonResponse = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

      if (url === `/api/v1${SUB_PATH}`) {
        return jsonResponse({
          projectId: PROJECT,
          draftId: DRAFT_A,
          roadSectionId: SECTION_A,
          confirmedRouteVersionId: VERSION_A,
          status: 'CONFIRMED',
          version: 'v1',
        });
      }
      if (url === `/api/v1${DRAFT_PATH_A}`) {
        return jsonResponse({
          id: DRAFT_A,
          projectId: PROJECT,
          roadName: 'Đường Kênh Đông',
          roadCode: 'KD-01',
          version: 'v1',
          status: 'CONFIRMED',
          sourceCrs: 4326,
          editedCoordinates: [],
        });
      }
      if (url === `/api/v1${GEOM_PATH_A}`) {
        return jsonResponse(makeRouteGeometry({sampleOnly: true, crsStatus: 'CANDIDATE', isCurrent: true}));
      }
      if (url === `/api/v1${SETS_PATH_A}`) {
        return jsonResponse({items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]});
      }
      if (url === `/api/v1/projects/${PROJECT}/geometry-package?routeVersionId=${VERSION_A}&segmentSetId=${SET_A}`) {
        return jsonResponse({code: 'access_forbidden'}, 403);
      }
      return jsonResponse({}, 404);
    }) as typeof fetch;

    try {
      const res = await geometry(PROJECT, new AbortController().signal);
      expect(res).not.toBeNull();
      expect(res?.sampleOnly).toBe(true);
      expect(res?.routeMetadata?.crsStatus).toBe('CANDIDATE');
      expect(res?.routeMetadata?.isSampleOrCandidate).toBe(true);
      expect(requestedPaths).toEqual([
        `/api/v1${SUB_PATH}`,
        `/api/v1${DRAFT_PATH_A}`,
        `/api/v1${GEOM_PATH_A}`,
        `/api/v1${SETS_PATH_A}`,
      ]);

      await expect(
        segmentSet(PROJECT, SECTION_A, VERSION_A, ROUTE_PATH_A, SET_A, new AbortController().signal),
      ).rejects.toBeInstanceOf(ApiError);
      expect(requestedPaths).not.toContain(`/api/v1${ROUTE_PATH_A}/segment-sets/${SET_A}`);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
