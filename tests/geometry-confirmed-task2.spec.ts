import {expect, test, type Page} from '@playwright/test';
import {openSupervisor, supOrigin} from '../tools/test-profile.mjs';

const PROJECT = '72f84201-c001-4000-8000-000000000001';
const SECTION_A = '11111111-1111-4111-8111-111111111111';
const SECTION_B = '22222222-2222-4222-8222-222222222222';
const VERSION_A = 'c48d9a93-1111-4111-8111-111111111111';
const VERSION_B = 'aaaaaaaa-2222-4222-8222-222222222222';
const DRAFT_A = 'dddddddd-1111-4111-8111-111111111111';
const SET_A = 'eeeeeeee-1111-4111-8111-111111111111';
const SET_B = 'eeeeeeee-2222-4222-8222-222222222222';
const SEG_1 = 'ffffffff-1111-4111-8111-111111111111';
const SEG_2 = 'ffffffff-2222-4222-8222-222222222222';

const LINE_A = {
  type: 'LineString',
  coordinates: [
    [106.700, 10.740],
    [106.702, 10.740],
    [106.704, 10.741],
  ],
};
const LINE_B = {
  type: 'LineString',
  coordinates: [
    [106.710, 10.750],
    [106.713, 10.752],
  ],
};

const SEGMENTS_A = [
  {
    id: SEG_1,
    sequence: 1,
    startStationMeters: 0,
    endStationMeters: 250,
    wgs84Geometry: {type: 'LineString', coordinates: [[106.700, 10.740], [106.702, 10.740]]},
  },
  {
    id: SEG_2,
    sequence: 2,
    startStationMeters: 250,
    endStationMeters: 500,
    wgs84Geometry: {type: 'LineString', coordinates: [[106.702, 10.740], [106.704, 10.741]]},
  },
];

const VIEWPORTS = [
  {name: '1920x1080', width: 1920, height: 1080},
  {name: '1440x900', width: 1440, height: 900},
  {name: '375x812', width: 375, height: 812},
] as const;

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TECH_RE = /\b(?:HTTP\s*\d{3}|403|404|500|502|503|504|access_forbidden|project_not_found)\b/i;

async function openGeometryDirect(page: Page, query = '', viewport: {width: number; height: number} = VIEWPORTS[1]) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await openSupervisor(page);
  const hash = `#/${PROJECT}/geometry${query ? '?' + query : ''}`;
  await page.goto(`${supOrigin}/${hash}`);
  await expect(page.getByRole('heading', {name: 'Tuyến & Phạm vi bảo hành'})).toBeVisible({timeout: 15000});
}

test.describe('Task 2 — Dữ liệu thật Docker (sampleOnly / CANDIDATE)', () => {
  for (const vp of VIEWPORTS) {
    test(`Docker thật báo trạng thái mẫu, không vẽ trong khung chính thức và giữ lý trình (${vp.name})`, async ({page}) => {
      await openGeometryDirect(page, '', vp);
      await expect(page.locator('[data-geometry-status="sample"]')).toBeVisible({timeout: 15000});
      await expect(page.getByText('Hình học minh họa · Hệ tọa độ chưa xác thực')).toBeVisible();
      await expect(page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveCount(0);
      await expect(page.locator('[data-authorized-sections]')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(vp.width);
    });
  }
});

test.describe('Task 2 — GET mô phỏng cùng project (valid / empty / 403 / 503 / mismatch / conflict / URL)', () => {
  test('Canonical WGS84 hợp lệ tự vẽ độc lập khi segment-sets 403, geometry-package 503 (+ retry cục bộ) và 200 mismatch', async ({page}) => {
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({status: 403, json: {code: 'access_forbidden'}}));
    await page.route(`**/api/v1/projects/${PROJECT}/work-package`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          name: 'Đường Kênh Đông',
          status: 'ACTIVE',
          rowVersion: 'v1',
          roadSections: [{roadSectionId: SECTION_A, code: 'KD-01', name: 'Tuyến Kênh Đông', currentVersionId: VERSION_A, versionNo: 1}],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/geometry`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          roadSectionId: SECTION_A,
          routeVersionId: VERSION_A,
          isCurrent: true,
          sampleOnly: false,
          crsStatus: null,
          wgs84Centerline: LINE_A,
          widthProfile: [],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`, route =>
      route.fulfill({status: 403, json: {code: 'access_forbidden'}}));

    await openGeometryDirect(page, '', VIEWPORTS[1]);
    // Bản trình 403 hiện đúng block và ẩn duyệt, không lộ HTTP/UUID
    const draftNotice = page.locator('[data-draft-status="forbidden"]');
    await expect(draftNotice).toBeVisible();
    const draftText = await draftNotice.innerText();
    expect(draftText).not.toMatch(UUID_RE);
    expect(draftText).not.toMatch(TECH_RE);
    await expect(page.getByRole('button', {name: 'Xác nhận tim tuyến'})).toHaveCount(0);

    // Canonical vẫn vẽ & fit trọn tuyến dù segment-sets 403
    const map = page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
    await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    await expect(map).toHaveAttribute('data-centerline-count', '1');
    await expect(page.locator('[data-segment-sets-status="forbidden"]')).toBeVisible();

    // Kiểm geometry-package 503 -> canonical vẫn vẽ, retry trễ 1.4s giữ nguyên canvas/bản đồ, đếm không giả 0
    let pkgAttempts = 0;
    await page.unroute(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`);
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`, route =>
      route.fulfill({json: {items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]}}));
    await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, async route => {
      pkgAttempts += 1;
      if (pkgAttempts === 1) return route.fulfill({status: 503, json: {code: 'service_unavailable'}});
      await new Promise(resolve => setTimeout(resolve, 1400));
      // Lần 2: 200 sai danh tính -> fallback GET detail, canonical vẫn giữ
      return route.fulfill({
        json: {
          projectId: PROJECT,
          route: {projectId: PROJECT, roadSectionId: SECTION_A, routeVersionId: VERSION_B, sampleOnly: false, wgs84Centerline: LINE_B},
          segmentSet: {id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1', segments: SEGMENTS_A},
        },
      });
    });
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets/${SET_A}`, route =>
      route.fulfill({json: {id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1', segments: SEGMENTS_A}}));
    await page.route(`**/pavement-layouts*`, route => route.fulfill({json: {items: []}}));

    await page.getByRole('button', {name: 'Tải lại'}).click();
    await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    await expect(page.locator('[data-segment-detail-status="unavailable"]')).toBeVisible();
    await expect(page.locator('[data-segment-count]')).toHaveText('—');

    // Ghi nhận đúng node canvas trước khi retry bộ đoạn
    await page.evaluate(() => {
      (window as unknown as {__task2Canvas?: Element | null}).__task2Canvas = document.querySelector('.routeDrawing canvas');
    });
    await page.getByRole('button', {name: 'Thử tải lại bộ đoạn'}).click();

    // Trong lúc retry trễ 1.4s: bản đồ KHÔNG unmount, giữ đúng cùng canvas, tiến độ chỉ ở panel đoạn, đếm là "…"
    await expect(page.locator('aside.routeSegments').getByText('Đang tải lại bộ đoạn…')).toBeVisible();
    await expect(page.locator('[data-segment-count]')).toHaveText('…');
    const duringLoad = await page.evaluate(() => ({
      mapCountDuringLoad: document.querySelectorAll('[aria-label="Bản đồ tim tuyến và đoạn đường"]').length,
      sameCanvas: document.querySelector('.routeDrawing canvas') === (window as unknown as {__task2Canvas?: Element | null}).__task2Canvas,
    }));
    expect(duringLoad.mapCountDuringLoad).toBe(1);
    expect(duringLoad.sameCanvas).toBe(true);

    await expect(page.locator('[data-segment-warning="true"]')).toBeVisible({timeout: 10000});
    await expect(map).toHaveAttribute('data-ready', 'true');
    await expect(page.locator('[data-segment-count]')).toHaveText('2');
    await expect(page.getByRole('button', {name: /^Đoạn 1 ·/})).toBeVisible();
  });

  test('Xung đột sample/CRS cùng danh tính chặn vẽ chính thức nhưng giữ danh sách đoạn', async ({page}) => {
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({status: 404, json: {code: 'road_geometry_submission_not_found'}}));
    await page.route(`**/api/v1/projects/${PROJECT}/work-package`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          name: 'Đường Kênh Đông',
          status: 'ACTIVE',
          rowVersion: 'v1',
          roadSections: [{roadSectionId: SECTION_A, code: 'KD-01', name: 'Tuyến Kênh Đông', currentVersionId: VERSION_A, versionNo: 1}],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/geometry`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          roadSectionId: SECTION_A,
          routeVersionId: VERSION_A,
          isCurrent: true,
          sampleOnly: false,
          crsStatus: 'APPROVED',
          wgs84Centerline: LINE_A,
          widthProfile: [],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`, route =>
      route.fulfill({json: {items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]}}));
    await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          route: {
            projectId: PROJECT,
            roadSectionId: SECTION_A,
            routeVersionId: VERSION_A,
            isCurrent: true,
            sampleOnly: true,
            crsStatus: 'CANDIDATE',
            wgs84Centerline: LINE_A,
          },
          segmentSet: {id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1', segments: SEGMENTS_A},
        },
      }));

    await openGeometryDirect(page, '', VIEWPORTS[1]);
    await expect(page.locator('[data-geometry-status="conflict"]')).toBeVisible();
    await expect(page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveCount(0);
    await expect(page.getByRole('button', {name: /^Đoạn 1 ·/})).toBeVisible();
  });

  test('Verified empty hiện đúng thông báo; bản trình 403/503 với WP rỗng không suy ra empty', async ({page}) => {
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({status: 404, json: {code: 'road_geometry_submission_not_found'}}));
    await page.route(`**/api/v1/projects/${PROJECT}/work-package`, route =>
      route.fulfill({json: {projectId: PROJECT, name: 'Đường Kênh Đông', status: 'ACTIVE', rowVersion: 'v1', roadSections: []}}));

    await openGeometryDirect(page, '', VIEWPORTS[1]);
    await expect(page.getByText('Dự án chưa có tuyến đã xác nhận.', {exact: true})).toBeVisible();

    await page.unroute(`**/api/v1/projects/${PROJECT}/road-geometry-submission`);
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({status: 503, json: {code: 'service_unavailable'}}));
    await page.getByRole('button', {name: 'Tải lại'}).click();
    await expect(page.getByText('Dự án chưa có tuyến đã xác nhận.', {exact: true})).toHaveCount(0);
    await expect(page.locator('[data-geometry-status="unverified"]')).toBeVisible();
  });

  test('Nhiều tuyến current không tự chọn, đồng bộ URL + giữ query khác + xóa segment/layout cũ + Back/F5 + chọn đoạn hai nền', async ({page}) => {
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({status: 404, json: {code: 'road_geometry_submission_not_found'}}));
    await page.route(`**/api/v1/projects/${PROJECT}/work-package`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          name: 'Đường Kênh Đông',
          status: 'ACTIVE',
          rowVersion: 'v1',
          roadSections: [
            {roadSectionId: SECTION_A, code: 'KD-01', name: 'Tuyến nhánh A', currentVersionId: VERSION_A, versionNo: 1},
            {roadSectionId: SECTION_B, code: 'KD-02', name: 'Tuyến nhánh B', currentVersionId: VERSION_B, versionNo: 2},
          ],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/geometry`, route =>
      route.fulfill({
        json: {projectId: PROJECT, roadSectionId: SECTION_A, routeVersionId: VERSION_A, isCurrent: true, sampleOnly: false, crsStatus: null, wgs84Centerline: LINE_A, widthProfile: []},
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_B}/versions/${VERSION_B}/geometry`, route =>
      route.fulfill({
        json: {projectId: PROJECT, roadSectionId: SECTION_B, routeVersionId: VERSION_B, isCurrent: true, sampleOnly: false, crsStatus: 'APPROVED', wgs84Centerline: LINE_B, widthProfile: []},
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`, route =>
      route.fulfill({json: {items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]}}));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_B}/versions/${VERSION_B}/segment-sets?*`, route =>
      route.fulfill({json: {items: [{id: SET_B, routeVersionId: VERSION_B, status: 'PUBLISHED', version: 'v1'}]}}));
    await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, route => {
      const u = new URL(route.request().url());
      if (u.searchParams.get('routeVersionId') === VERSION_A) {
        return route.fulfill({
          json: {
            projectId: PROJECT,
            route: {projectId: PROJECT, roadSectionId: SECTION_A, routeVersionId: VERSION_A, isCurrent: true, sampleOnly: false, crsStatus: null, wgs84Centerline: LINE_A},
            segmentSet: {id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1', segments: SEGMENTS_A},
          },
        });
      }
      return route.fulfill({
        json: {
          projectId: PROJECT,
          route: {projectId: PROJECT, roadSectionId: SECTION_B, routeVersionId: VERSION_B, isCurrent: true, sampleOnly: false, crsStatus: 'APPROVED', wgs84Centerline: LINE_B},
          segmentSet: {id: SET_B, routeVersionId: VERSION_B, status: 'PUBLISHED', version: 'v1', segments: []},
        },
      });
    });
    await page.route(`**/pavement-layouts*`, route => route.fulfill({json: {items: []}}));

    // Mở với query ngoài tuyến + segmentSet/layout cũ -> chưa tự chọn tuyến
    await openGeometryDirect(page, 'keep=1&segmentSet=oldSet&layout=oldLay', VIEWPORTS[0]);
    await expect(page.locator('[data-route-picker="picker"]')).toBeVisible();
    await expect(page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveCount(0);

    // Chọn tuyến A -> ghi roadSectionId + routeVersionId, giữ keep=1, xóa segmentSet/layout cũ
    await page.getByRole('button', {name: /Tuyến nhánh A/}).click();
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('roadSectionId')).toBe(SECTION_A);
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('routeVersionId')).toBe(VERSION_A);
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('keep')).toBe('1');
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('segmentSet')).toBeNull();
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('layout')).toBeNull();

    // Chọn đoạn 1 và đối chiếu trên cả Bản đồ nền và Vệ tinh
    const map = page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
    await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    const seg1Btn = page.getByRole('button', {name: /^Đoạn 1 ·/});
    await seg1Btn.click();
    await expect(seg1Btn).toHaveAttribute('aria-pressed', 'true');
    await expect(map).toHaveAttribute('data-segment', SEG_1);
    await expect(page.getByRole('button', {name: 'Bản đồ nền'})).toHaveAttribute('aria-pressed', 'true');

    await page.getByRole('button', {name: 'Vệ tinh'}).click();
    await expect(page.getByRole('button', {name: 'Vệ tinh'})).toHaveAttribute('aria-pressed', 'true');
    await expect(map).toHaveAttribute('data-segment', SEG_1);
    await expect(seg1Btn).toHaveAttribute('aria-pressed', 'true');

    // Chuyển tuyến B -> xóa segment cũ, giữ keep=1
    await page.getByRole('button', {name: /Tuyến nhánh B/}).click();
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('roadSectionId')).toBe(SECTION_B);
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('segment')).toBeNull();
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('keep')).toBe('1');

    // Back -> phục hồi tuyến A
    await page.goBack();
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('roadSectionId')).toBe(SECTION_A);
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('routeVersionId')).toBe(VERSION_A);
    await expect.poll(() => new URLSearchParams(page.url().split('?')[1] ?? '').get('keep')).toBe('1');

    // F5 (reload) -> vẫn giữ đúng tuyến A và keep=1
    await page.reload();
    await expect(page.locator(`.routeReviewGrid[data-route-section="${SECTION_A}"][data-route-version="${VERSION_A}"]`)).toBeVisible({timeout: 15000});
    expect(new URLSearchParams(page.url().split('?')[1] ?? '').get('keep')).toBe('1');

    // URL thiếu/sai cặp -> báo lỗi tham chiếu, không tự fallback
    await page.goto(`${supOrigin}/#/${PROJECT}/geometry?roadSectionId=${SECTION_A}&keep=1`);
    await expect(page.locator('[data-geometry-status="reference-error"]')).toBeVisible({timeout: 15000});
    await expect(page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveCount(0);
  });

  test('Draft SUBMITTED giữ ưu tiên luồng duyệt và cho xem tuyến hiện hành cũ khi chọn rõ ràng', async ({page}) => {
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({
        json: {projectId: PROJECT, draftId: DRAFT_A, roadSectionId: SECTION_A, status: 'SUBMITTED', version: 'v1'},
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-drafts/${DRAFT_A}`, route =>
      route.fulfill({
        json: {
          id: DRAFT_A,
          projectId: PROJECT,
          roadName: 'Bản trình mới Kênh Đông',
          roadCode: 'KD-NEW',
          version: 'v1',
          status: 'SUBMITTED',
          sourceCrs: 4326,
          editedCoordinates: [{x: 106.7, y: 10.74}, {x: 106.703, y: 10.741}],
          readiness: {ready: true, missingFields: [], errors: [], warnings: [], crsStatus: 'APPROVED', sampleOnly: false},
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/work-package`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          name: 'Đường Kênh Đông',
          status: 'ACTIVE',
          rowVersion: 'v1',
          roadSections: [{roadSectionId: SECTION_A, code: 'KD-OLD', name: 'Tuyến cũ Kênh Đông', currentVersionId: VERSION_A, versionNo: 1}],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/geometry`, route =>
      route.fulfill({
        json: {projectId: PROJECT, roadSectionId: SECTION_A, routeVersionId: VERSION_A, isCurrent: true, sampleOnly: false, crsStatus: null, wgs84Centerline: LINE_A, widthProfile: []},
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`, route =>
      route.fulfill({json: {items: []}}));

    await openGeometryDirect(page, '', VIEWPORTS[1]);
    await expect(page.getByRole('heading', {name: 'Bản đồ tim tuyến đang trình'})).toBeVisible();
    await expect(page.locator('[data-route-picker="old-current"]')).toBeVisible();

    // Chọn tường minh tuyến hiện hành cũ -> hiện banner phân biệt rõ, không gắn nhãn bản trình SUBMITTED hay mã draft không liên quan
    await page.getByRole('button', {name: /Tuyến cũ Kênh Đông/}).click();
    await expect(page.locator('[data-old-current-banner="true"]')).toBeVisible();
    await expect(page.getByRole('heading', {name: 'Bản đồ tuyến hiện hành trước đó'})).toBeVisible();
    const identityCard = page.locator('.routeIdentity');
    await expect(identityCard).toContainText('Tuyến hiện hành cũ');
    await expect(identityCard).not.toContainText('Chờ giám sát duyệt');
    await expect(identityCard).not.toContainText(DRAFT_A.slice(0, 4));
    await expect(page.getByRole('button', {name: 'Xác nhận tim tuyến'})).toHaveCount(0);
    await page.getByRole('button', {name: 'Quay lại bản trình đang chờ duyệt'}).click();
    await expect(page.getByRole('heading', {name: 'Bản đồ tim tuyến đang trình'})).toBeVisible();
  });

  test('Cặp URL tường minh khớp CONFIRMED nhưng Work Package 403/503 không gọi geometry/segments và hiện đúng trạng thái quyền/lỗi', async ({page}) => {
    let geometryCalls = 0;
    let segmentCalls = 0;
    let wpStatus = 403;

    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          draftId: DRAFT_A,
          roadSectionId: SECTION_A,
          confirmedRouteVersionId: VERSION_A,
          status: 'CONFIRMED',
          version: 'v1',
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-drafts/${DRAFT_A}`, route =>
      route.fulfill({
        json: {
          id: DRAFT_A,
          projectId: PROJECT,
          roadName: 'Đường Kênh Đông',
          roadCode: 'KD-01',
          version: 'v1',
          status: 'CONFIRMED',
          sourceCrs: 4326,
          editedCoordinates: [],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/work-package`, route =>
      route.fulfill({status: wpStatus, json: {code: wpStatus === 403 ? 'access_forbidden' : 'service_unavailable'}}));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/geometry`, route => {
      geometryCalls += 1;
      return route.fulfill({status: 500, json: {}});
    });
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`, route => {
      segmentCalls += 1;
      return route.fulfill({status: 500, json: {}});
    });

    await openGeometryDirect(page, `roadSectionId=${SECTION_A}&routeVersionId=${VERSION_A}`, VIEWPORTS[1]);
    await expect(page.locator('[data-geometry-status="unverified"]')).toBeVisible({timeout: 15000});
    await expect(page.locator('.routeReviewGrid')).toHaveCount(0);
    await expect(page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveCount(0);
    await expect(page.locator('[data-geometry-status="unverified"] button')).toHaveCount(0);
    expect(geometryCalls).toBe(0);
    expect(segmentCalls).toBe(0);

    wpStatus = 503;
    await page.getByRole('button', {name: 'Tải lại'}).click();
    await expect(page.locator('[data-geometry-status="unverified"]')).toBeVisible();
    await expect(page.locator('[data-geometry-status="unverified"]').getByRole('button', {name: 'Thử tải lại'})).toBeVisible();
    expect(geometryCalls).toBe(0);
    expect(segmentCalls).toBe(0);
  });
});
