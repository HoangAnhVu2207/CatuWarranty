import {expect, test, type Page, type Route} from '@playwright/test';

const projectA = '40258e5d-3df7-439e-909c-cc00de1e0821';
const projectB = '2bc3d599-90f6-4283-8a6b-c77c21acd674';
const datasetId = '9a1b2c3d-1000-4000-8000-000000000010';
const workId = '9a1b2c3d-2000-4000-8000-000000000020';
const jobId = '9a1b2c3d-2500-4000-8000-000000000025';
const attemptId = '9a1b2c3d-2600-4000-8000-000000000026';
const fileId = '9a1b2c3d-3000-4000-8000-000000000030';
const taskId = '42f10000-4000-4000-8000-000000000001';
const userId1 = '72f84201-a001-4000-8000-000000000101';
const userId2 = '72f84201-a001-4000-8000-000000000102';
const droneId = 'd1000000-a001-4000-8000-000000000001';

const json = (route: Route, data: unknown, status = 200) => route.fulfill({status, json: data});
const list = (route: Route, items: unknown[]) => json(route, {items});

async function setupMock24(page: Page, extra?: (route: Route, url: URL) => Promise<boolean>) {
  let readBatchCalled = false;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (extra && await extra(route, url)) return;
    if (url.pathname === '/api/preview-config') {
      await json(route, {
        environment: 'docker',
        capabilities: {
          createProject: true, manageProject: true, manageLifecycle: true,
          decideRoadGeometry: true, approveRepair: true, confirmRepair: true,
          markNotificationRead: true, createExport: true, manageAncillary: true,
          managePersonnel: false, manageDrones: false, decideCase: true,
        },
      });
      return;
    }
    if (url.pathname === '/api/v1/auth/web/session') {
      await json(route, {user: {id: userId1, displayName: 'Giám sát A', role: 'SUPERVISOR'}});
      return;
    }
    if (url.pathname === '/api/v1/auth/web/csrf') {
      await json(route, {requestToken: 'csrf-24inch'});
      return;
    }
    if (url.pathname === '/api/v1/projects') {
      await list(route, [
        {projectId: projectA, projectCode: 'PRJ-KD-2026-001', name: 'Dự án Đường Kênh Đông 2026', status: 'ACTIVE'},
        {projectId: projectB, projectCode: 'KD-KENHDONG', name: 'Tuyến Kênh Đông mở rộng', status: 'ACTIVE'},
      ]);
      return;
    }
    if (url.pathname === '/api/v1/projects/overviews') {
      await json(route, [
        {
          projectId: projectA, projectCode: 'PRJ-KD-2026-001', name: 'Dự án Đường Kênh Đông 2026',
          locality: 'TP. Hồ Chí Minh', openDefects: {value: 35, availability: 'AVAILABLE'}, totalLengthMeters: 2450,
          warranties: [{id: 'w1', startDate: '2026-01-01', endDate: '2026-12-31', status: 'ACTIVE'}],
        },
        {
          projectId: projectB, projectCode: 'KD-KENHDONG', name: 'Tuyến Kênh Đông mở rộng',
          locality: 'Bình Dương', openDefects: {value: 5, availability: 'AVAILABLE'}, totalLengthMeters: 1200,
          warranties: [{id: 'w2', startDate: '2026-03-01', endDate: '2027-03-01', status: 'ACTIVE'}],
        },
      ]);
      return;
    }
    if (url.pathname === '/api/v1/notifications') {
      await list(route, [
        {id: 'n1', message: 'Lượt bay #42f1 đã hoàn tất phân tích AI', read: readBatchCalled, occurredAt: '2026-12-05T03:00:00Z', version: 'v1'},
        {id: 'n2', message: 'Hạng mục sửa chữa chờ xác nhận', read: true, occurredAt: '2026-12-04T08:00:00Z', version: 'v1'},
      ]);
      return;
    }
    if (url.pathname === '/api/v1/notifications/read-batch' && route.request().method() === 'POST') {
      readBatchCalled = true;
      await json(route, {updated: 1});
      return;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/survey-plans`) { await list(route, []); return; }
    if (url.pathname === `/api/v1/projects/${projectA}/survey-tasks`) {
      await list(route, [{
        id: taskId, projectId: projectA, status: 'SUBMITTED', dueAt: '2026-12-10T10:00:00Z',
        operatorDisplayName: 'Kỹ thuật bay 01', instructions: 'Bay dọc tuyến Kênh Đông',
      }]);
      return;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/field-inspection-tasks`) { await list(route, []); return; }
    if (url.pathname === `/api/v1/projects/${projectA}/repair-packages`) { await list(route, []); return; }
    if (url.pathname === `/api/v1/projects/${projectA}/road-geometry-submission`) { await json(route, {}, 404); return; }
    if (url.pathname === `/api/v1/projects/${projectA}/members`) {
      await list(route, [
        {userId: userId1, membershipId: 'm1', displayName: 'Nguyễn Giám Sát', role: 'SUPERVISOR', status: 'ACTIVE', isPrimary: true},
        {userId: userId2, membershipId: 'm2', displayName: 'Trần Quản Lý', role: 'PM', status: 'ACTIVE', isPrimary: false},
      ]);
      return;
    }
    if (url.pathname === '/api/v1/drones') {
      await list(route, [
        {id: droneId, serialNo: 'DJI-M350-001', model: 'DJI Matrice 350 RTK', status: 'ACTIVE', checklistVersion: 'v2.1', version: 'v1'},
      ]);
      return;
    }
    if (url.pathname === '/api/v1/drones/' + droneId) {
      await json(route, {id: droneId, serialNo: 'DJI-M350-001', model: 'DJI Matrice 350 RTK', status: 'ACTIVE', checklistVersion: 'v2.1', version: 'v1'});
      return;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/reports/summary`) {
      await json(route, {
        projectId: projectA, readAt: '2026-12-05T05:00:00Z', warnings: [],
        metrics: [
          {code: 'defectsByStatus', dimensions: {status: 'OPEN'}, value: 35, unit: 'count', availability: 'AVAILABLE', reasonCodes: []},
          {code: 'repairItemsByStatus', dimensions: {status: 'CONFIRMED'}, value: 3, unit: 'count', availability: 'AVAILABLE', reasonCodes: []},
          {code: 'surveyTasksByStatus', dimensions: {status: 'COMPLETED'}, value: 2, unit: 'count', availability: 'AVAILABLE', reasonCodes: []},
          {code: 'casesByStatus', dimensions: {status: 'OPEN'}, value: 3, unit: 'count', availability: 'AVAILABLE', reasonCodes: []},
        ],
      });
      return;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/reports/timeline`) {
      await json(route, {
        readAt: '2026-12-05T05:00:00Z',
        availability: {availability: 'AVAILABLE', reasonCodes: []},
        items: [{
          eventId: 'e1', occurredAt: '2026-12-05T04:15:00Z', actorName: 'Giám sát A', actorRole: 'SUPERVISOR',
          eventType: 'REPAIR_CONFIRMED', summary: 'Xác nhận hoàn tất hạng mục vá ổ gà', sourceType: 'RepairItem', sourceId: taskId,
        }],
      });
      return;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/exports`) { await list(route, []); return; }
    if (url.pathname === '/api/v1/catalog/defect-types/admin') {
      await json(route, [{code: 'POTHOLE', name: 'Ổ gà mặt đường', description: 'TCVN 8865', isActive: true, version: 'v1'}]);
      return;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/retention/evaluations`) { await list(route, []); return; }
    await json(route, {}, 404);
  });
}

test('24-inch (1920×1000) · ProjectPicker dạng thẻ, NotificationBell Popover, Agenda hạn nộp & mã', async ({page}) => {
  await page.setViewportSize({width: 1920, height: 1000});
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  await setupMock24(page);
  await page.goto('/#/' + projectA);
  await expect(page.getByRole('heading', {name: 'Lịch giám sát'})).toBeVisible();

  // 1. ProjectPicker card dropdown shows code, full name & warranty
  const pickerBtn = page.locator('button.supPickerTrigger');
  await expect(pickerBtn).toContainText('PRJ-KD-2026-001');
  await pickerBtn.click();
  const pickerRegion = page.getByRole('region', {name: 'Danh sách dự án'});
  await expect(pickerRegion).toBeVisible();
  await expect(pickerRegion).toContainText('Dự án Đường Kênh Đông 2026');
  await expect(pickerRegion).toContainText('01/01/2026');
  await expect(pickerRegion).toContainText('31/12/2026');
  await page.keyboard.press('Escape');
  await expect(pickerRegion).toHaveCount(0);

  // 2. NotificationBell popover opens in-place & marks all read
  const bellBtn = page.getByRole('button', {name: /Thông báo/});
  await bellBtn.click();
  const notifRegion = page.getByRole('region', {name: 'Thông báo gần đây'});
  await expect(notifRegion).toBeVisible();
  await expect(notifRegion).toContainText('Lượt bay #42f1 đã hoàn tất phân tích AI');
  await notifRegion.getByRole('button', {name: 'Đánh dấu tất cả đã đọc'}).click();
  await page.keyboard.press('Escape');
  await expect(notifRegion).toHaveCount(0);

  // 3. Agenda highlights Hạn nộp & code tag
  await expect(page.getByText(/Hạn nộp:/).first()).toBeVisible();
  await expect(page.getByText('#42f1').first()).toBeVisible();

  // 4. Zero horizontal overflow on 1920px
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1920);
  expect(errors).toEqual([]);
});

test('24-inch (1536×864) · Video AI sắp xếp lỗi tăng dần theo timestampMs, Reports 4 KPI & SystemAdmin, Personnel & Drones', async ({page}) => {
  await page.setViewportSize({width: 1536, height: 864});
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));

  const detLate = 'd0000001-0000-4000-8000-000000000001';
  const detEarly = 'd0000002-0000-4000-8000-000000000002';
  const detMid = 'd0000003-0000-4000-8000-000000000003';

  await setupMock24(page, async (route, url) => {
    if (url.pathname === `/api/v1/datasets/${datasetId}`) {
      await json(route, {id: datasetId, projectId: projectA, surveyTaskId: taskId});
      return true;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/ai-videos`) {
      await json(route, {
        hasMore: false,
        items: [{workId, sourceVideoFileId: fileId, jobId, currentAttemptId: attemptId, state: 'Ingested'}],
      });
      return true;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/ai-jobs/${jobId}/detections`) {
      // Intentionally return UNSORTED detections (2:45, 0:12, 0:45) to verify chronological sort
      await json(route, {
        jobId, attemptId, hasMore: false,
        items: [
          {detectionId: detLate, typeCode: 'POTHOLE', confidence: 0.91, frameFileId: fileId},
          {detectionId: detEarly, typeCode: 'CRACK', confidence: 0.85, frameFileId: fileId},
          {detectionId: detMid, typeCode: 'RUTTING', confidence: 0.78, frameFileId: fileId},
        ],
      });
      return true;
    }
    const tsMap: Record<string, {ts: number; type: string; conf: number}> = {
      [detLate]: {ts: 165000, type: 'POTHOLE', conf: 0.91},
      [detEarly]: {ts: 12000, type: 'CRACK', conf: 0.85},
      [detMid]: {ts: 45000, type: 'RUTTING', conf: 0.78},
    };
    const match = url.pathname.match(/\/ai-candidates\/([^/]+)$/);
    if (match && tsMap[match[1]]) {
      const info = tsMap[match[1]];
      await json(route, {
        detectionId: match[1], frameFileId: fileId, projectId: projectA, jobId, runId: workId, attemptId,
        sourceVideoFileId: fileId, typeCode: info.type, confidence: info.conf, timestampMs: info.ts,
        boundingBox: {x: 0.2, y: 0.3, width: 0.2, height: 0.2},
      });
      return true;
    }
    if (url.pathname.endsWith('/preview')) {
      await json(route, {sourceVideoFileId: fileId, status: 'ABSENT'});
      return true;
    }
    if (url.pathname.endsWith('/track')) {
      await json(route, {workId, attemptId, sourceVideoFileId: fileId, positionMeaning: 'DRONE', measuredTelemetryStatus: 'NONE', intervals: []});
      return true;
    }
    if (url.pathname.endsWith('/baseline-selections')) {
      await list(route, []);
      return true;
    }
    return false;
  });

  // 1. Video AI chronological sorting check
  await page.goto(`/#/${projectA}/dataset/${datasetId}/runs/${workId}`);
  const cards = page.locator('.analysisItemBtn');
  await expect(cards).toHaveCount(3);
  await expect.poll(async () => {
    const texts = await page.locator('.analysisItemBtn .analysisItemTime').allTextContents();
    return texts.map(t => t.trim());
  }).toEqual(['00:12', '00:45', '02:45']);

  // Mode toggle visible
  await expect(page.getByRole('button', {name: 'Bản đồ GIS'})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1536);

  // 2. Reports 4 KPIs + full-width timeline table + link to SystemAdmin
  await page.goto(`/#/${projectA}/reports`);
  await expect(page.locator('.reportKpiCard')).toHaveCount(4);
  await page.getByRole('button', {name: 'Lịch sử dự án'}).click();
  await expect(page.locator('table.reportTimelineTable')).toBeVisible();
  await expect(page.locator('table.reportTimelineTable tbody tr')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1536);

  // 3. SystemAdmin standalone route with 2 tabs
  await page.goto(`/#/${projectA}/system`);
  await expect(page.getByRole('heading', {name: 'Quản trị hệ thống'})).toBeVisible();
  await page.getByRole('tab', {name: /Danh mục khiếm khuyết TCVN/}).click();
  await expect(page.getByText('Ổ gà mặt đường')).toBeVisible();

  // 4. Personnel disambiguated ShortId (#72f8…0101 and #72f8…0102)
  await page.goto(`/#/${projectA}/personnel`);
  const peopleTable = page.locator('table.rgTable');
  await expect(peopleTable).toBeVisible();
  await expect(peopleTable.getByRole('button', {name: /#72f8…0101/})).toBeVisible();
  await expect(peopleTable.getByRole('button', {name: /#72f8…0102/})).toBeVisible();

  // 5. DroneRegistry uses DataTable + opens Drawer (not inline duplicate)
  await page.goto(`/#/${projectA}/drones`);
  await expect(page.locator('table.rgTable')).toBeVisible();
  await page.getByRole('button', {name: 'Xem thiết bị DJI-M350-001'}).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(drawer).toContainText('DJI-M350-001');
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1536);
  expect(errors).toEqual([]);
});

test('24-inch (1920×1000) · Bản đồ MapLibre Vector (không OSM) và góc nhìn tuyến 180 độ khi nhấp vào tuyến', async ({page}) => {
  await page.setViewportSize({width: 1920, height: 1000});
  const osmRequests: string[] = [];
  page.on('request', req => {
    if (req.url().includes('tile.openstreetmap.org')) osmRequests.push(req.url());
  });
  await page.route('https://tiles.openfreemap.org/**', route => route.fulfill({
    json: {version: 8, name: 'Mock-MapLibre-Vector', sources: {}, layers: [{id: 'bg', type: 'background', paint: {'background-color': '#efece3'}}]},
  }));

  const draftId = '71d00000-0000-4000-8000-000000000001';
  const roadSectionId = '71d00000-0000-4000-8000-000000000002';
  const routeVersionId = '71d00000-0000-4000-8000-000000000003';
  const segmentSetId = '71d00000-0000-4000-8000-000000000004';
  const seg1Id = '71d00000-0000-4000-8000-000000000011';
  const line = {type: 'LineString', coordinates: [[106.700, 10.740], [106.703, 10.741]]};

  await setupMock24(page, async (route, url) => {
    if (url.pathname === `/api/v1/projects/${projectA}/road-geometry-submission`) {
      await json(route, {projectId: projectA, draftId, roadSectionId, status: 'CONFIRMED', confirmedRouteVersionId: routeVersionId, version: 'v1'});
      return true;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/road-geometry-drafts/${draftId}`) {
      await json(route, {id: draftId, projectId: projectA, roadName: 'Tuyến #1', roadCode: 'T1', version: 'v1', status: 'CONFIRMED', sourceCrs: 4326, editedCoordinates: []});
      return true;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/road-sections/${roadSectionId}/versions/${routeVersionId}/geometry`) {
      await json(route, {projectId: projectA, roadSectionId, routeVersionId, wgs84Centerline: line, sampleOnly: false, widthProfile: []});
      return true;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/road-sections/${roadSectionId}/versions/${routeVersionId}/segment-sets`) {
      await list(route, [{id: segmentSetId, routeVersionId, status: 'PUBLISHED', version: 'v1'}]);
      return true;
    }
    if (url.pathname === `/api/v1/projects/${projectA}/geometry-package`) {
      await json(route, {
        projectId: projectA,
        route: {projectId: projectA, roadSectionId, routeVersionId, wgs84Centerline: line, sampleOnly: false, widthProfile: []},
        segmentSet: {
          id: segmentSetId, routeVersionId, status: 'PUBLISHED', version: 'v1',
          segments: [{id: seg1Id, sequence: 1, startStationMeters: 0, endStationMeters: 350, wgs84Geometry: line}],
        },
      });
      return true;
    }
    return false;
  });

  await page.goto(`/#/${projectA}/geometry`);
  const map = page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
  await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 15000});
  await expect(page.getByRole('button', {name: 'Bản đồ nền'})).toHaveAttribute('aria-pressed', 'true');
  expect(osmRequests).toEqual([]);

  // Nhấp vào tuyến đường trên bản đồ -> tự động vào chế độ Góc nhìn 180°
  const canvas = map.locator('canvas');
  const box = (await canvas.boundingBox())!;
  await canvas.click({position: {x: box.width / 2, y: box.height / 2}});
  await expect(map).toHaveAttribute('data-view-mode', '180');

  const hud = page.getByRole('region', {name: 'Điều khiển góc nhìn 180 độ từ trên xuống dọc tuyến'});
  await expect(hud).toBeVisible();
  const slider = hud.getByRole('slider', {name: 'Xoay góc nhìn 180 độ dọc tuyến'});
  await expect(slider).toHaveAttribute('min', '-90');
  await expect(slider).toHaveAttribute('max', '90');

  await hud.getByRole('button', {name: '+90°'}).click();
  await expect(map).toHaveAttribute('data-bearing-offset', '90');
  await hud.getByRole('button', {name: '-90°'}).click();
  await expect(map).toHaveAttribute('data-bearing-offset', '-90');

  await page.getByRole('button', {name: 'Toàn tuyến'}).click();
  await expect(map).toHaveAttribute('data-view-mode', '2d');
});
