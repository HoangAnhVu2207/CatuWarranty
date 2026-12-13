import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';

const projectId = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const roadSectionId = '44900000-0000-4000-8000-000000000001';
const routeVersionId = '44900000-0000-4000-8000-000000000002';
const oldRouteVersionId = '44900000-0000-4000-8000-000000000009';
const segmentSetId = '44900000-0000-4000-8000-000000000003';
const crsProfileId = '44900000-0000-4000-8000-000000000011';
const routeSystemId = '44900000-0000-4000-8000-000000000012';
const newRoadSectionId = '44900000-0000-4000-8000-000000000013';
const newRoadVersionId = '44900000-0000-4000-8000-000000000014';
const planLayoutId = '44900000-0000-4000-8000-000000000021';
const asBuiltLayoutId = '44900000-0000-4000-8000-000000000022';
const publicationId = '44900000-0000-4000-8000-000000000031';
const impactId = '44900000-0000-4000-8000-000000000041';
const affectedTaskId = '44900000-0000-4000-8000-000000000042';
const decisionId = '44900000-0000-4000-8000-000000000043';
const surveyPlanId = '44900000-0000-4000-8000-000000000051';
const surveyRequestId = '44900000-0000-4000-8000-000000000052';

const PLAN_HASH = 'a'.repeat(64);
const AS_BUILT_HASH = 'b'.repeat(64);
const MAP_HASH = 'c'.repeat(64);

test.describe('PM Alignment Extensions & Survey Request Create · API mô phỏng', () => {
  test('không gọi API nâng cao khi chưa mở rộng, xác minh đủ 4 tab nâng cao và DOM quality 1920x1080 & 1280x800', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1920, height: 1080});
    await page.emulateMedia({reducedMotion: 'reduce'});

    const pageErrors: string[] = [];
    const extRequestsBeforeExpand: string[] = [];
    let expanded = false;

    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('request', (req) => {
      const url = req.url();
      if (
        !expanded &&
        /\/(crs-profiles|route-systems|pavement-layouts|pavement-plans|geometry-map-publications|geometry-location-impacts)/.test(
          url,
        )
      ) {
        extRequestsBeforeExpand.push(url);
      }
    });

    await mockPmSession(page, projectId, {
      editRoadGeometryDrafts: true,
      createSurveyPlan: true,
    });

    await page.route(`**/api/v1/projects/${projectId}/work-package`, (r) =>
      r.fulfill({
        json: {
          projectId,
          code: 'RG-KD-2026',
          name: 'Dự án Tuyến Kênh Đông',
          status: 'ACTIVE',
          engineeringUtmSrid: 32648,
          roadSections: [
            {
              roadSectionId,
              code: 'KD-01',
              name: 'Tuyến Kênh Đông chính',
              currentVersionId: routeVersionId,
              versionNo: 1,
            },
          ],
        },
      }),
    );

    await page.route(`**/api/v1/projects/${projectId}/road-geometry-submission`, (r) =>
      r.fulfill({status: 404, json: {code: 'road_geometry_submission_not_found'}}),
    );
    await page.route(
      `**/api/v1/projects/${projectId}/road-sections/${roadSectionId}/versions/${routeVersionId}/geometry`,
      (r) =>
        r.fulfill({
          json: {
            projectId,
            roadSectionId,
            routeVersionId,
            isCurrent: true,
            sampleOnly: false,
            crsStatus: 'APPROVED',
            wgs84Centerline: {
              type: 'LineString',
              coordinates: [
                [106.62, 10.82],
                [106.63, 10.83],
              ],
            },
            widthProfile: [],
          },
        }),
    );
    await page.route(
      `**/api/v1/projects/${projectId}/road-sections/${roadSectionId}/versions/${routeVersionId}/segment-sets?*`,
      (r) =>
        r.fulfill({
          json: {items: [{id: segmentSetId, routeVersionId, status: 'PUBLISHED', version: '1'}], nextCursor: null},
        }),
    );
    await page.route(
      `**/api/v1/projects/${projectId}/road-sections/${roadSectionId}/versions/${routeVersionId}/segment-sets/${segmentSetId}`,
      (r) =>
        r.fulfill({
          json: {
            id: segmentSetId,
            routeVersionId,
            status: 'PUBLISHED',
            segments: [{id: '44900000-0000-4000-8000-000000000099', sequence: 1, startStationMeters: 0, endStationMeters: 100}],
          },
        }),
    );

    // Sub-tab 1 mocks
    const crsProfiles: Array<Record<string, unknown>> = [];
    const routeSystems: Array<Record<string, unknown>> = [];

    await page.route(`**/api/v1/projects/${projectId}/crs-profiles`, async (r) => {
      if (r.request().method() === 'GET') {
        return r.fulfill({json: crsProfiles});
      }
      expect(r.request().headers()['x-csrf-token']).toBe('fixture-csrf');
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      const body = r.request().postDataJSON();
      const created = {
        id: crsProfileId,
        projectId,
        code: body.code,
        revision: 1,
        status: 'CANDIDATE',
        definition: body,
        createdBy: '11111111-1111-4111-8111-111111111111',
        createdAt: '2026-12-08T01:00:00Z',
      };
      crsProfiles.push(created);
      return r.fulfill({status: 201, json: created});
    });

    await page.route(`**/api/v1/projects/${projectId}/crs-profiles/${crsProfileId}`, (r) =>
      r.fulfill({json: crsProfiles[0]}),
    );

    await page.route(`**/api/v1/projects/${projectId}/route-systems`, async (r) => {
      if (r.request().method() === 'GET') {
        return r.fulfill({json: routeSystems});
      }
      expect(r.request().headers()['x-csrf-token']).toBe('fixture-csrf');
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      const body = r.request().postDataJSON();
      const created = {id: routeSystemId, projectId, code: body.code, name: body.name};
      routeSystems.push(created);
      return r.fulfill({status: 201, json: created});
    });

    await page.route(`**/api/v1/projects/${projectId}/road-sections`, async (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      const body = r.request().postDataJSON();
      expect(body.operationId).toBeTruthy();
      return r.fulfill({
        status: 201,
        json: {
          projectId,
          roadSectionId: newRoadSectionId,
          roadSectionVersionId: newRoadVersionId,
          code: body.code,
          versionNo: 1,
          isCurrent: true,
          effectiveFrom: body.effectiveFrom,
          changeReason: body.changeReason,
        },
      });
    });

    await page.route(`**/api/v1/projects/${projectId}/road-sections/${roadSectionId}/versions`, async (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      const body = r.request().postDataJSON();
      expect(body.expectedCurrentVersionId).toBe(routeVersionId);
      return r.fulfill({
        status: 201,
        json: {
          projectId,
          roadSectionId,
          roadSectionVersionId: newRoadVersionId,
          code: 'KD-01',
          versionNo: 2,
          isCurrent: true,
          effectiveFrom: body.effectiveFrom,
          changeReason: body.changeReason,
        },
      });
    });

    // Sub-tab 2 mocks
    const pavementRefs: Array<Record<string, unknown>> = [];
    await page.route(
      `**/api/v1/projects/${projectId}/road-sections/${roadSectionId}/versions/${routeVersionId}/segment-sets/${segmentSetId}/pavement-layouts*`,
      (r) => r.fulfill({json: {items: pavementRefs, nextCursor: null}}),
    );
    await page.route(
      `**/api/v1/projects/${projectId}/route-versions/${routeVersionId}/segment-sets/${segmentSetId}/pavement-plans`,
      async (r) => {
        expect(r.request().headers()['idempotency-key']).toBeTruthy();
        pavementRefs.push({
          layoutId: planLayoutId,
          projectId,
          roadSectionId,
          routeVersionId,
          segmentSetId,
          kind: 'PLANNED',
          sourcePlanId: null,
          createdAt: '2026-12-08T02:00:00Z',
          contentHash: PLAN_HASH,
        });
        return r.fulfill({
          status: 201,
          headers: {ETag: `"${PLAN_HASH}"`},
          json: {
            id: planLayoutId,
            projectId,
            routeVersionId,
            segmentSetId,
            kind: 'PLANNED',
            contentHash: PLAN_HASH,
            createdAt: '2026-12-08T02:00:00Z',
            geometry: {slabs: [{key: 'S1', footprint: [], source: 'PLANNED'}], warnings: [], displayToleranceMeters: 0.1},
          },
        });
      },
    );
    await page.route(`**/api/v1/projects/${projectId}/pavement-layouts/as-built`, async (r) => {
      expect(r.request().headers()['if-match']).toBe(`"${PLAN_HASH}"`);
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      return r.fulfill({
        status: 201,
        headers: {ETag: `"${AS_BUILT_HASH}"`},
        json: {
          id: asBuiltLayoutId,
          projectId,
          routeVersionId,
          segmentSetId,
          sourcePlanId: planLayoutId,
          kind: 'AS_BUILT',
          contentHash: AS_BUILT_HASH,
          createdAt: '2026-12-08T02:10:00Z',
          geometry: {slabs: [{key: 'TAM-HC-01', footprint: [], source: 'FIELD'}], warnings: [], displayToleranceMeters: 0.1},
        },
      });
    });

    // Sub-tab 3 mocks
    const manifestObj = {
      publicationId,
      projectId,
      routeVersionId,
      segmentSetId,
      layoutRevisionId: planLayoutId,
      nativeSrid: 32648,
      profileStatus: 'CANDIDATE',
      sampleOnly: true,
      displayToleranceMeters: 0.1,
      contentHash: MAP_HASH,
      chainageStatus: 'EXACT',
      layers: [{key: 'slabs', status: 'READY', featureKind: 'Polygon', count: 1, reasonCodes: []}],
    };
    await page.route(`**/api/v1/projects/${projectId}/geometry-map-publications`, async (r) => {
      expect(r.request().headers()['if-match']).toBe(`"${PLAN_HASH}"`);
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      return r.fulfill({status: 201, headers: {ETag: `"${MAP_HASH}"`}, json: manifestObj});
    });
    await page.route(`**/api/v1/projects/${projectId}/geometry-map-publications/${publicationId}`, (r) =>
      r.fulfill({json: manifestObj}),
    );
    await page.route(`**/api/v1/projects/${projectId}/geometry-map-publications/${publicationId}/layers/slabs*`, (r) => {
      const url = new URL(r.request().url());
      expect(url.searchParams.get('expectedContentHash')).toBe(MAP_HASH);
      return r.fulfill({
        json: {
          publicationId,
          contentHash: MAP_HASH,
          layer: 'slabs',
          features: [
            {
              id: '44900000-0000-4000-8000-000000000077',
              layer: 'slabs',
              geometry: {type: 'Polygon', coordinates: []},
              bbox: [0, 0, 10, 4],
              properties: {},
            },
          ],
          nextCursor: null,
        },
      });
    });

    // Sub-tab 4 mocks
    const impacts: Array<Record<string, unknown>> = [];
    await page.route(`**/api/v1/projects/${projectId}/geometry-location-impacts`, async (r) => {
      if (r.request().method() === 'GET') {
        return r.fulfill({json: impacts});
      }
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      const body = r.request().postDataJSON();
      const created = {
        id: impactId,
        projectId,
        previousRouteVersionId: body.previousRouteVersionId,
        newRouteVersionId: body.newRouteVersionId,
        recordedAt: '2026-12-08T03:00:00Z',
        references: [
          {
            kind: 'FIELD_TASK',
            id: affectedTaskId,
            routeVersionId: body.previousRouteVersionId,
            segmentSetId,
            readiness: 'NEEDS_DECISION',
            missingReasonCodes: [],
          },
        ],
      };
      impacts.push(created);
      return r.fulfill({status: 201, json: created});
    });
    await page.route(`**/api/v1/projects/${projectId}/geometry-location-impacts/${impactId}`, (r) =>
      r.fulfill({json: impacts[0]}),
    );
    await page.route(`**/api/v1/projects/${projectId}/geometry-location-impacts/${impactId}/decisions`, async (r) => {
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      const body = r.request().postDataJSON();
      return r.fulfill({
        status: 201,
        json: {
          id: decisionId,
          impactId,
          taskId: body.taskId,
          action: body.action,
          reason: body.reason,
          occurredAt: '2026-12-08T03:05:00Z',
          executionStatus: 'APPLIED',
        },
      });
    });

    // Navigate to PM Alignment
    await page.goto(`/#/pm/projects/${projectId}/alignment`);
    await expect(page.getByRole('heading', {name: 'Công cụ hình học nâng cao'})).toBeVisible();
    expect(extRequestsBeforeExpand).toEqual([]);
    await assertPmDomQuality(page);

    // Expand extensions
    expanded = true;
    await page.getByRole('button', {name: 'Mở công cụ nâng cao'}).click();

    // 1. CRS & Route Systems
    await page.getByLabel('Mã hồ sơ').fill('VN2000-KD');
    await page.getByLabel('Tài liệu tham chiếu nguồn').fill('Hồ sơ khảo sát 01/2026');
    await page.getByRole('button', {name: 'Tạo mã băm'}).click();
    await page.getByRole('button', {name: 'Tạo hồ sơ hệ tọa độ'}).click();
    await expect(page.getByText(/Đã tạo hồ sơ hệ tọa độ VN2000-KD/)).toBeVisible();

    await page.getByLabel('Mã hệ thống').fill('HT-KD');
    await page.getByLabel('Tên hệ thống tuyến').fill('Hệ thống đường Kênh Đông');
    await page.getByRole('button', {name: 'Tạo hệ thống tuyến'}).click();
    await expect(page.getByText(/Đã tạo hệ thống tuyến Hệ thống đường Kênh Đông/)).toBeVisible();

    await page.getByLabel('Mã đoạn tuyến').fill('KD-NHANH-02');
    await page.getByLabel('Lý do khởi tạo đoạn tuyến').fill('Bổ sung đoạn nhánh');
    await page.getByRole('button', {name: 'Tạo đoạn tuyến'}).click();
    await expect(page.getByText(/Đã tạo đoạn tuyến/)).toBeVisible();

    await page.getByLabel('Lý do ban hành phiên bản mới').fill('Cập nhật tim tuyến hoàn công');
    await page.getByRole('button', {name: 'Tạo phiên bản tuyến'}).click();
    await expect(page.getByText(/Đã ban hành phiên bản/)).toBeVisible();
    await assertPmDomQuality(page);

    // 2. Pavement Plans & As-Built
    await page.getByRole('tab', {name: /Tấm bê tông & Hoàn công/}).click();
    await page.getByRole('button', {name: 'Tạo kế hoạch tấm'}).click();
    await expect(page.getByText(/Đã tạo Kế hoạch tấm/)).toBeVisible();

    await page.getByLabel('Lý do ghi nhận hoàn công').fill('Đo thực địa tấm 1');
    await page.getByRole('button', {name: 'Lưu bố trí hoàn công'}).click();
    await expect(page.getByText(/Đã lưu bố trí hoàn công/)).toBeVisible();
    await assertPmDomQuality(page);

    // 3. Map Publications
    await page.getByRole('tab', {name: /Công bố bản đồ/}).click();
    await page.getByLabel('Lý do công bố').fill('Công bố lớp tấm phục vụ kiểm tra');
    await page.getByRole('button', {name: 'Công bố bản đồ'}).click();
    await expect(page.getByRole('table', {name: 'Danh sách lớp dữ liệu bản đồ'})).toBeVisible();
    await page.getByRole('button', {name: 'Xem đối tượng'}).click();
    await expect(page.getByRole('table', {name: 'Bảng đối tượng lớp bản đồ'})).toBeVisible();
    await assertPmDomQuality(page);

    // 4. Location Impacts
    await page.getByRole('tab', {name: /Tác động vị trí/}).click();
    await page.getByLabel('Mã phiên bản tuyến cũ').fill(oldRouteVersionId);
    await page.getByLabel('Lý do đánh giá tác động').fill('Đánh giá tác động sau cập nhật tuyến');
    await page.getByRole('button', {name: 'Tạo đánh giá tác động'}).click();
    await expect(page.getByRole('table', {name: 'Danh sách hồ sơ chịu tác động'})).toBeVisible();

    await page.getByRole('button', {name: 'Chọn xử lý'}).click();
    await page.getByLabel('Lý do quyết định').fill('Yêu cầu xác minh lại vị trí hiện trường');
    await page.getByRole('button', {name: 'Xác nhận quyết định'}).click();
    await expect(page.getByText(/Đã ghi nhận quyết định:/)).toBeVisible();
    await assertPmDomQuality(page);

    // Check 1280x800 responsiveness & DOM quality
    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });

  test('Tạo yêu cầu khảo sát theo đoạn tuyến trong màn Khảo sát · không gọi thêm GET khi mount · 1920x1080 & 1280x800', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1920, height: 1080});
    await page.emulateMedia({reducedMotion: 'reduce'});

    const pageErrors: string[] = [];
    let workPackageCalls = 0;
    page.on('pageerror', (e) => pageErrors.push(e.message));

    await mockPmSession(page, projectId, {createSurveyPlan: true});
    await page.route(`**/api/v1/projects/${projectId}/survey-tasks*`, (r) =>
      r.fulfill({json: {items: [], nextCursor: null}}),
    );
    await page.route(`**/api/v1/projects/${projectId}/survey-plans*`, (r) =>
      r.fulfill({
        json: {
          items: [
            {
              id: surveyPlanId,
              projectId,
              surveyType: 'PERIODIC',
              status: 'PLANNED',
              plannedAt: '2026-12-15T01:00:00Z',
            },
          ],
          nextCursor: null,
        },
      }),
    );
    await page.route(`**/api/v1/projects/${projectId}/work-package`, (r) => {
      workPackageCalls += 1;
      return r.fulfill({
        json: {
          projectId,
          code: 'RG-KD-2026',
          name: 'Dự án Tuyến Kênh Đông',
          status: 'ACTIVE',
          roadSections: [
            {
              roadSectionId,
              code: 'KD-01',
              name: 'Tuyến Kênh Đông chính',
              currentVersionId: routeVersionId,
              versionNo: 1,
            },
          ],
        },
      });
    });

    await page.route(
      `**/api/v1/projects/${projectId}/road-sections/${roadSectionId}/survey-requests`,
      async (r) => {
        expect(r.request().headers()['x-csrf-token']).toBe('fixture-csrf');
        expect(r.request().headers()['idempotency-key']).toBeTruthy();
        const body = r.request().postDataJSON();
        expect(body.roadSectionVersionId).toBe(routeVersionId);
        expect(body.surveyType).toBe(2);
        expect(body.operationId).toBeTruthy();
        return r.fulfill({
          status: 201,
          json: {
            requestId: surveyRequestId,
            projectId,
            roadSectionId,
            roadSectionVersionId: routeVersionId,
            surveyPlanId: body.surveyPlanId,
            requestedByUserId: '11111111-1111-4111-8111-111111111111',
            surveyType: 2,
            status: 1,
            requestedAt: '2026-12-08T04:00:00Z',
            dueAt: body.dueAt ?? '2026-12-18T10:00:00Z',
            outputRequirements: body.outputRequirements,
          },
        });
      },
    );

    await page.goto(`/#/pm/projects/${projectId}/surveys`);
    await expect(page.getByRole('button', {name: 'Tạo yêu cầu khảo sát'})).toBeVisible();
    // Host shell may load work-package once; SurveyRequestCreate must not fire extra calls before opening
    const beforeOpenCalls = workPackageCalls;
    expect(beforeOpenCalls).toBeLessThanOrEqual(1);

    await page.getByRole('button', {name: 'Tạo yêu cầu khảo sát'}).click();
    const form = page.getByRole('form', {name: 'Tạo yêu cầu khảo sát theo đoạn tuyến'});
    await form.getByLabel('Đoạn tuyến khảo sát').selectOption(roadSectionId);
    await form.getByLabel('Kế hoạch liên kết (tùy chọn)').selectOption(surveyPlanId);
    await form.getByLabel('Yêu cầu đầu ra dữ liệu').fill('Video mặt đường 4K và tệp GPS đồng bộ');
    await form.getByRole('button', {name: 'Xác nhận gửi yêu cầu'}).click();

    await expect(form.getByText('Đã gửi yêu cầu khảo sát thành công.')).toBeVisible();
    await assertPmDomQuality(page);

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });
});
