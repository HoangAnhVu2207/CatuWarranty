import {expect, test} from '@playwright/test';
import {ApiError} from '../src/live/core/http';
import type {WorkPackage} from '../src/live/Project/Project.api';
import {
  buildPmAlignmentQuery,
  createPmAlignmentRequestGuard,
  loadPmAlignmentSegmentSet,
  loadPmAlignmentSnapshot,
  parsePmAlignmentQuery,
} from '../src/live/pm/Alignment/pmAlignment.api';

const PROJECT_DKD = '11111111-1111-4111-8111-111111111111';
const PROJECT_DS2 = '22222222-2222-4222-8222-222222222222';
const PROJECT_TEST_NEW = 'b289e2e7-7a62-4ec4-9df3-7a666459a8b1';
const SECTION_A = 'aaaa1111-1111-4111-8111-111111111111';
const VERSION_A = 'bbbb1111-1111-4111-8111-111111111111';
const SECTION_B = 'aaaa2222-2222-4222-8222-222222222222';
const VERSION_B = 'bbbb2222-2222-4222-8222-222222222222';
const DRAFT_CONFIRMED = 'cccc1111-1111-4111-8111-111111111111';
const DRAFT_PENDING = 'cccc2222-2222-4222-8222-222222222222';
const SET_ID = 'dddd1111-1111-4111-8111-111111111111';

function makeWorkPackage(projectId: string, roadSections: WorkPackage['roadSections']): WorkPackage {
  return {
    projectId,
    name: 'Dự án kiểm thử',
    status: 'ACTIVE',
    engineeringUtmSrid: 32648,
    rowVersion: '1',
    roadSections,
  };
}

test.describe('PM Alignment G1 contract', () => {
  test('blocks on 403 work-package before firing any secondary geometry request', async () => {
    const calledPaths: string[] = [];
    let wpCalls = 0;

    const result = await loadPmAlignmentSnapshot(PROJECT_DKD, new AbortController().signal, {
      deps: {
        workPackage: async () => {
          wpCalls += 1;
          throw new ApiError(403, 'access_forbidden');
        },
        request: async <T>(path: string): Promise<T> => {
          calledPaths.push(path);
          throw new Error('Should not be called when work-package gate fails');
        },
      },
    });

    expect(wpCalls).toBe(1);
    expect(calledPaths).toEqual([]);
    expect(result.status).toBe('blocked');
    if (result.status === 'blocked') {
      expect(result.gate.status).toBe('forbidden');
      expect(result.gate.message).not.toMatch(/403|forbidden/i);
    }
  });

  test('blocks on mismatched work-package projectId before any secondary request', async () => {
    const calledPaths: string[] = [];
    let wpCalls = 0;

    const result = await loadPmAlignmentSnapshot(PROJECT_DKD, new AbortController().signal, {
      deps: {
        workPackage: async () => {
          wpCalls += 1;
          return makeWorkPackage(PROJECT_DS2, []);
        },
        request: async <T>(path: string): Promise<T> => {
          calledPaths.push(path);
          throw new Error('Should not be called when work-package projectId mismatches');
        },
      },
    });

    expect(wpCalls).toBe(1);
    expect(calledPaths).toEqual([]);
    expect(result.status).toBe('blocked');
    if (result.status === 'blocked') {
      expect(result.gate.status).toBe('invalid');
    }
  });

  test('reuses validated work-package without duplicate reads on DS2 / WEB-MXCPFQ1T 404 empty state', async () => {
    let wpCalls = 0;
    const calledPaths: string[] = [];

    const result = await loadPmAlignmentSnapshot(PROJECT_TEST_NEW, new AbortController().signal, {
      deps: {
        workPackage: async (projectId) => {
          wpCalls += 1;
          return makeWorkPackage(projectId, []);
        },
        request: async <T>(path: string): Promise<T> => {
          calledPaths.push(path);
          if (path.endsWith('/road-geometry-submission')) {
            throw new ApiError(404, 'road_geometry_submission_not_found');
          }
          throw new Error('Unexpected path: ' + path);
        },
      },
    });

    expect(wpCalls).toBe(1);
    expect(calledPaths).toEqual([`/projects/${PROJECT_TEST_NEW}/road-geometry-submission`]);
    expect(result.status).toBe('ready');
    if (result.status === 'ready') {
      expect(result.draftView.submissionState.status).toBe('empty');
      expect(result.confirmedView.status).toBe('empty');
    }
  });

  test('surfaces DKD CONFIRMED sampleOnly=true as sample geometry without promoting to official', async () => {
    let wpCalls = 0;
    const sampleCoords: [number, number][] = [
      [106.6297, 10.8231],
      [106.6307, 10.8241],
    ];

    const result = await loadPmAlignmentSnapshot(PROJECT_DKD, new AbortController().signal, {
      deps: {
        workPackage: async (projectId) => {
          wpCalls += 1;
          return makeWorkPackage(projectId, [
            {roadSectionId: SECTION_A, code: 'DKD-01', name: 'Đường Kênh Đông', currentVersionId: VERSION_A, versionNo: 1},
          ]);
        },
        request: async <T>(path: string): Promise<T> => {
          if (path.endsWith('/road-geometry-submission')) {
            return {
              projectId: PROJECT_DKD,
              draftId: DRAFT_CONFIRMED,
              roadSectionId: SECTION_A,
              status: 'CONFIRMED',
              confirmedRouteVersionId: VERSION_A,
              version: '2',
            } as T;
          }
          if (path.endsWith(`/road-geometry-drafts/${DRAFT_CONFIRMED}`)) {
            return {
              id: DRAFT_CONFIRMED,
              projectId: PROJECT_DKD,
              roadName: 'Đường Kênh Đông',
              roadCode: 'DKD-01',
              version: '2',
              status: 'CONFIRMED',
              sourceCrs: 0,
              editedCoordinates: [],
              readiness: {
                ready: true,
                missingFields: [],
                errors: [],
                warnings: [],
                crsStatus: 'CANDIDATE',
                sampleOnly: true,
              },
            } as T;
          }
          if (path.endsWith(`/versions/${VERSION_A}/geometry`)) {
            return {
              projectId: PROJECT_DKD,
              roadSectionId: SECTION_A,
              routeVersionId: VERSION_A,
              isCurrent: true,
              sampleOnly: true,
              crsStatus: 'CANDIDATE',
              sourceDraftId: DRAFT_CONFIRMED,
              wgs84Centerline: {type: 'LineString', coordinates: sampleCoords},
              widthProfile: [],
            } as T;
          }
          if (path.includes('/segment-sets?status=PUBLISHED')) {
            return {items: []} as T;
          }
          throw new Error('Unexpected path: ' + path);
        },
      },
    });

    expect(wpCalls).toBe(1);
    expect(result.status).toBe('ready');
    if (result.status === 'ready') {
      expect(result.confirmedView.status).toBe('resolved');
      if (result.confirmedView.status === 'resolved') {
        expect(result.confirmedView.isSampleOnly).toBe(true);
        expect(result.confirmedView.canonicalState.status).toBe('sample');
      }
    }
  });

  test('keeps draft and confirmed separate on single-route SUBMITTED draft_priority until explicit selection', async () => {
    const calledPaths: string[] = [];
    let firstWpCalls = 0;
    const singleRouteWp = makeWorkPackage(PROJECT_DS2, [
      {roadSectionId: SECTION_A, code: 'T1', name: 'Tuyến 1', currentVersionId: VERSION_A, versionNo: 1},
    ]);

    const firstPass = await loadPmAlignmentSnapshot(PROJECT_DS2, new AbortController().signal, {
      deps: {
        workPackage: async () => {
          firstWpCalls += 1;
          return singleRouteWp;
        },
        request: async <T>(path: string): Promise<T> => {
          calledPaths.push(path);
          if (path.endsWith('/road-geometry-submission')) {
            return {
              projectId: PROJECT_DS2,
              draftId: DRAFT_PENDING,
              roadSectionId: SECTION_A,
              status: 'SUBMITTED',
              version: '3',
            } as T;
          }
          if (path.endsWith(`/road-geometry-drafts/${DRAFT_PENDING}`)) {
            return {
              id: DRAFT_PENDING,
              projectId: PROJECT_DS2,
              roadName: 'Tuyến 1',
              roadCode: 'T1',
              version: '3',
              status: 'SUBMITTED',
              sourceCrs: 32648,
              editedCoordinates: [],
              readiness: {ready: true, missingFields: [], errors: [], warnings: [], crsStatus: 'APPROVED', sampleOnly: false},
            } as T;
          }
          throw new Error('Unexpected path: ' + path);
        },
      },
    });

    expect(firstWpCalls).toBe(1);
    expect(
      calledPaths.filter((p) => p.endsWith('/geometry')),
      `Unexpected /geometry call; calledPaths=${JSON.stringify(calledPaths)}`,
    ).toEqual([]);
    expect(firstPass.status).toBe('ready');
    if (firstPass.status === 'ready') {
      expect(firstPass.draftView.draftState.status).toBe('ok');
      expect(firstPass.snapshot.canonicalState.status).toBe('idle');
      expect(firstPass.confirmedView.status).toBe('preserved_available');
      if (firstPass.confirmedView.status === 'preserved_available') {
        expect(firstPass.confirmedView.selectionMode).toBe('single_confirmable');
        expect(firstPass.confirmedView.selectableRoutes).toHaveLength(1);
      }
    }

    let explicitWpCalls = 0;
    const explicitPass = await loadPmAlignmentSnapshot(PROJECT_DS2, new AbortController().signal, {
      roadSectionId: SECTION_A,
      routeVersionId: VERSION_A,
      deps: {
        workPackage: async () => {
          explicitWpCalls += 1;
          return singleRouteWp;
        },
        request: async <T>(path: string): Promise<T> => {
          if (path.endsWith('/road-geometry-submission')) {
            return {
              projectId: PROJECT_DS2,
              draftId: DRAFT_PENDING,
              roadSectionId: SECTION_A,
              status: 'SUBMITTED',
              version: '3',
            } as T;
          }
          if (path.endsWith(`/road-geometry-drafts/${DRAFT_PENDING}`)) {
            return {
              id: DRAFT_PENDING,
              projectId: PROJECT_DS2,
              roadName: 'Tuyến 1',
              roadCode: 'T1',
              version: '3',
              status: 'SUBMITTED',
              sourceCrs: 32648,
              editedCoordinates: [],
              readiness: {ready: true, missingFields: [], errors: [], warnings: [], crsStatus: 'APPROVED', sampleOnly: false},
            } as T;
          }
          if (path.endsWith(`/versions/${VERSION_A}/geometry`)) {
            return {
              projectId: PROJECT_DS2,
              roadSectionId: SECTION_A,
              routeVersionId: VERSION_A,
              isCurrent: true,
              sampleOnly: false,
              crsStatus: 'APPROVED',
              wgs84Centerline: {type: 'LineString', coordinates: [[106.6, 10.8], [106.61, 10.81]]},
              widthProfile: [],
            } as T;
          }
          if (path.includes('/segment-sets?status=PUBLISHED')) {
            return {items: [{id: SET_ID, routeVersionId: VERSION_A, status: 'PUBLISHED', version: '1'}]} as T;
          }
          throw new Error('Unexpected path: ' + path);
        },
      },
    });

    expect(explicitWpCalls).toBe(1);
    expect(explicitPass.status).toBe('ready');
    if (explicitPass.status === 'ready') {
      expect(explicitPass.confirmedView.status).toBe('resolved');
      if (explicitPass.confirmedView.status === 'resolved') {
        expect(explicitPass.confirmedView.source).toBe('url');
        expect(explicitPass.confirmedView.isSampleOnly).toBe(false);
        expect(explicitPass.confirmedView.canonicalState.status).toBe('ok');
      }
    }
  });

  test('requires explicit selection for multi-route SUBMITTED draft_priority and multi-route REJECTED without auto-fetch', async () => {
    const multiRouteWp = makeWorkPackage(PROJECT_DS2, [
      {roadSectionId: SECTION_A, code: 'T1', name: 'Tuyến 1', currentVersionId: VERSION_A, versionNo: 1},
      {roadSectionId: SECTION_B, code: 'T2', name: 'Tuyến 2', currentVersionId: VERSION_B, versionNo: 1},
    ]);

    const submittedPaths: string[] = [];
    const submittedResult = await loadPmAlignmentSnapshot(PROJECT_DS2, new AbortController().signal, {
      deps: {
        workPackage: async () => multiRouteWp,
        request: async <T>(path: string): Promise<T> => {
          submittedPaths.push(path);
          if (path.endsWith('/road-geometry-submission')) {
            return {projectId: PROJECT_DS2, draftId: DRAFT_PENDING, status: 'SUBMITTED', version: '4'} as T;
          }
          if (path.endsWith(`/road-geometry-drafts/${DRAFT_PENDING}`)) {
            return {
              id: DRAFT_PENDING,
              projectId: PROJECT_DS2,
              roadName: 'Tuyến 1',
              roadCode: 'T1',
              version: '4',
              status: 'SUBMITTED',
              sourceCrs: 32648,
              editedCoordinates: [],
              readiness: {ready: true, missingFields: [], errors: [], warnings: [], crsStatus: 'APPROVED', sampleOnly: false},
            } as T;
          }
          throw new Error('Unexpected path: ' + path);
        },
      },
    });

    expect(
      submittedPaths.filter((p) => p.endsWith('/geometry')),
      `Unexpected /geometry call; submittedPaths=${JSON.stringify(submittedPaths)}`,
    ).toEqual([]);
    expect(submittedResult.status).toBe('ready');
    if (submittedResult.status === 'ready') {
      expect(submittedResult.confirmedView.status).toBe('preserved_available');
      if (submittedResult.confirmedView.status === 'preserved_available') {
        expect(submittedResult.confirmedView.selectionMode).toBe('explicit_required');
        expect(submittedResult.confirmedView.selectableRoutes).toHaveLength(2);
      }
    }

    const rejectedPaths: string[] = [];
    const rejectedResult = await loadPmAlignmentSnapshot(PROJECT_DS2, new AbortController().signal, {
      deps: {
        workPackage: async () => multiRouteWp,
        request: async <T>(path: string): Promise<T> => {
          rejectedPaths.push(path);
          if (path.endsWith('/road-geometry-submission')) {
            return {projectId: PROJECT_DS2, draftId: DRAFT_PENDING, status: 'REJECTED', version: '4'} as T;
          }
          if (path.endsWith(`/road-geometry-drafts/${DRAFT_PENDING}`)) {
            return {
              id: DRAFT_PENDING,
              projectId: PROJECT_DS2,
              roadName: 'Tuyến 1',
              roadCode: 'T1',
              version: '4',
              status: 'REJECTED',
              sourceCrs: 32648,
              editedCoordinates: [],
            } as T;
          }
          throw new Error('Unexpected path: ' + path);
        },
      },
    });

    expect(
      rejectedPaths.filter((p) => p.endsWith('/geometry')),
      `Unexpected /geometry call; rejectedPaths=${JSON.stringify(rejectedPaths)}`,
    ).toEqual([]);
    expect(rejectedResult.status).toBe('ready');
    if (rejectedResult.status === 'ready') {
      expect(rejectedResult.confirmedView.status).toBe('selection_required');
      if (rejectedResult.confirmedView.status === 'selection_required') {
        expect(rejectedResult.confirmedView.options).toHaveLength(2);
      }
    }
  });

  test('surfaces localized transient 5xx on segment package without throwing', async () => {
    const routePath = `/projects/${PROJECT_DS2}/road-sections/${SECTION_A}/versions/${VERSION_A}`;
    const res = await loadPmAlignmentSegmentSet(
      PROJECT_DS2,
      SECTION_A,
      VERSION_A,
      routePath,
      SET_ID,
      new AbortController().signal,
      {
        deps: {
          request: async () => {
            throw new ApiError(503, 'service_unavailable');
          },
        },
      },
    );

    expect(res.status).toBe('unavailable');
    if (res.status !== 'ok') {
      expect(res.message).not.toMatch(/503|unavailable/i);
    }
  });

  test('cancels stale in-flight response via request guard and resets route-scoped query params', async () => {
    const guard = createPmAlignmentRequestGuard();
    const firstSignal = guard.begin();

    let resolveStaleWp!: (wp: WorkPackage) => void;
    const stalePromise = loadPmAlignmentSnapshot(PROJECT_DKD, firstSignal, {
      deps: {
        workPackage: () =>
          new Promise<WorkPackage>((resolve) => {
            resolveStaleWp = resolve;
          }),
        request: async () => {
          throw new Error('Should not run after stale request is aborted');
        },
      },
    });

    const secondSignal = guard.begin();
    expect(firstSignal.aborted).toBe(true);
    expect(secondSignal.aborted).toBe(false);

    resolveStaleWp(makeWorkPackage(PROJECT_DKD, []));
    await expect(stalePromise).rejects.toThrow();

    const parsed = parsePmAlignmentQuery(`roadSectionId=${SECTION_A}&routeVersionId=${VERSION_A}&segment=seg-1`);
    expect(parsed).toEqual({roadSectionId: SECTION_A, routeVersionId: VERSION_A, segment: 'seg-1'});

    const updated = buildPmAlignmentQuery(
      `roadSectionId=${SECTION_A}&routeVersionId=${VERSION_A}&segment=seg-1&segmentSet=set-1&layout=lay-1`,
      {roadSectionId: SECTION_B, routeVersionId: VERSION_B},
    );
    expect(updated).toBe(`roadSectionId=${SECTION_B}&routeVersionId=${VERSION_B}`);
  });
});
