import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const roadId = '44800000-0000-4000-8000-000000000001';
const routeVersionId = '44800000-0000-4000-8000-000000000002';
const taskId = '44800000-0000-4000-8000-000000000003';
const planId = '44800000-0000-4000-8000-000000000004';
const fieldTaskId = '44800000-0000-4000-8000-000000000005';
const obsId = '44800000-0000-4000-8000-000000000006';
const packId = '44800000-0000-4000-8000-000000000007';
const itemId = '44800000-0000-4000-8000-000000000008';

for (const viewport of [
  {width: 1920, height: 1080, label: '1920'},
  {width: 1280, height: 800, label: '1280'},
]) {
  test(`Kiểm toán toàn bộ màn PM ở Chrome ${viewport.width}x${viewport.height} · API mô phỏng`, async ({page}, info) => {
    await page.setViewportSize({width: viewport.width, height: viewport.height});
    await page.emulateMedia({reducedMotion: 'reduce'});

    const pageErrors: string[] = [];
    const unexpectedConsole: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error') unexpectedConsole.push(m.text());
    });

    await mockPmSession(page, project, {
      produceRepairs: true,
      assignNormalRepair: true,
      reviewNormalRepair: true,
      createSurveyPlan: true,
      assignSurveyTask: true,
      manageSurveyTask: true,
      reviewFieldObservations: true,
      manageObservationGrants: true,
      reviewLateClaims: true,
      editRoadGeometryDrafts: true,
      createExport: true,
    });

    // Enrich overviews & work-package for realistic PM screens
    await page.route('**/api/v1/projects/overviews?*', r => r.fulfill({json: [{
      projectId: project,
      locality: 'Huyện Củ Chi, TP. Hồ Chí Minh',
      primaryProjectManagerName: 'Nguyễn Minh Quản Lý',
      totalLengthMeters: 12450,
      openDefects: {value: 4, availability: 'AVAILABLE'},
      warranties: [{startDate: '2026-01-01', endDate: '2027-12-31', status: 'ACTIVE'}],
    }]}));
    await page.route(`**/api/v1/projects/${project}/work-package`, r => r.fulfill({json: {
      projectId: project,
      code: 'RG-KD-2026',
      name: 'Dự án Tuyến Kênh Đông — Giai đoạn bảo hành 2026',
      description: 'Quản lý bảo trì định kỳ mặt đường và công trình phụ trợ.',
      status: 'ACTIVE',
      engineeringUtmSrid: 32648,
      warranties: [{id: '44800000-0000-4000-8000-000000000010', startDate: '2026-01-01', endDate: '2027-12-31', status: 'ACTIVE'}],
      roadSections: [{roadSectionId: roadId, code: 'KD-01', name: 'Tuyến Kênh Đông đoạn chính', currentVersionId: routeVersionId, versionNo: 1}],
    }}));
    await page.route(`**/api/v1/projects/${project}/primary-project-manager`, r => r.fulfill({json: {
      userId: '11111111-1111-4111-8111-111111111111', displayName: 'Nguyễn Minh Quản Lý',
    }}));
    await page.route(`**/api/v1/projects/${project}/road-geometry-submission`, r => r.fulfill({status: 404, json: {code: 'not_found'}}));
    await page.route(`**/api/v1/projects/${project}/geometry-package*`, r => r.fulfill({status: 404, json: {code: 'not_found'}}));
    await page.route(`**/api/v1/projects/${project}/road-geometry-drafts*`, r => r.fulfill({json: {items: [], nextCursor: null}}));
    await page.route(`**/api/v1/projects/${project}/road-sections/**`, r => r.fulfill({json: {items: [], nextCursor: null}}));
    await page.route(`**/api/v1/projects/${project}/pavement-layouts*`, r => r.fulfill({json: {items: [], nextCursor: null}}));
    await page.route(`**/api/v1/projects/${project}/survey-tasks*`, r => r.fulfill({json: {
      items: [{
        id: taskId, projectId: project, surveyType: 'PERIODIC', status: 'SUPPLEMENT_REQUIRED',
        dueAt: '2026-12-12T10:00:00Z', createdAt: '2026-12-01T01:00:00Z', scope: [],
      }],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/projects/${project}/survey-plans*`, r => r.fulfill({json: {
      items: [{
        id: planId, projectId: project, surveyType: 'PERIODIC', status: 'ACTIVE',
        cadence: 'MONTHLY', createdAt: '2026-12-01T01:00:00Z',
      }],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/projects/${project}/field-inspection-tasks*`, r => r.fulfill({json: {
      items: [{
        id: fieldTaskId, projectId: project, taskCode: 'FIELD-KD-01', purpose: 'MEASUREMENT',
        status: 'InProgress', dueAt: '2026-12-15T10:00:00Z',
      }],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/projects/${project}/field-observations*`, r => r.fulfill({json: {
      items: [{id: obsId, parentTaskId: fieldTaskId, state: 'PENDING_PM', createdAt: '2026-12-07T02:00:00Z', version: 'AAAAAAAAAAA='}],
      nextAfterId: null,
    }}));
    await page.route(`**/api/v1/projects/${project}/repair-packages?*`, r => r.fulfill({json: {
      items: [{id: packId, projectId: project, version: 'AAAAAAAAAAA='}],
    }}));
    await page.route(`**/api/v1/projects/${project}/repair-packages/${packId}/items?*`, r => r.fulfill({json: {
      items: [{
        id: itemId, projectId: project, mode: 'Normal', state: 'AwaitingApproval',
        version: 'AAAAAAAAAAA=', repairPlan: 'Vá mặt đường bê tông nhựa nóng', defectTypeCode: 'POTHOLE', stationLabel: 'Km 0+450',
      }],
    }}));
    await page.route(`**/api/v1/projects/${project}/reports/summary*`, r => r.fulfill({json: {
      projectId: project,
      metrics: [
        {code: 'openDefects', value: 4, availability: 'AVAILABLE'},
        {code: 'confirmedRepairs', value: 2, availability: 'AVAILABLE'},
        {code: 'surveyCoverage', value: 92.5, unit: '%', availability: 'AVAILABLE'},
        {code: 'overdueDuties', value: 0, availability: 'AVAILABLE'},
      ],
    }}));
    await page.route(`**/api/v1/projects/${project}/reports/items*`, r => r.fulfill({json: {items: [], nextCursor: null}}));
    await page.route(`**/api/v1/projects/${project}/reports/timeline*`, r => r.fulfill({json: {items: [], nextCursor: null}}));
    await page.route(`**/api/v1/projects/${project}/exports*`, r => r.fulfill({json: {items: [], nextCursor: null}}));
    await page.route(`**/api/v1/projects/${project}/offline/*`, r => r.fulfill({json: {items: [], nextCursor: null}}));

    // 1. Dashboard
    await page.goto('/#/pm/dashboard');
    await expect(page.getByRole('heading', {name: 'Tổng quan Quản lý dự án'})).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath(`pm-dashboard-${viewport.label}.png`)});

    // 2. Projects list
    await page.getByRole('navigation').getByRole('link', {name: 'Danh sách dự án'}).click();
    await expect(page.getByRole('heading', {level: 1, name: 'Danh sách dự án'})).toBeVisible();
    await assertPmDomQuality(page);

    // 3. Project detail
    await page.goto(`/#/pm/projects/${project}`);
    await expect(page.getByRole('heading', {level: 1, name: /Dự án Tuyến Kênh Đông/})).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath(`pm-project-detail-${viewport.label}.png`)});

    // 3b. Alignment
    await page.getByRole('navigation').getByRole('link', {name: 'Hình học tuyến'}).click();
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath(`pm-alignment-${viewport.label}.png`)});

    // 4. Surveys (Tasks + Plans tabs)
    await page.getByRole('navigation').getByRole('link', {name: 'Khảo sát'}).click();
    await expect(page.getByRole('tab', {name: /Nhiệm vụ khảo sát/})).toBeVisible();
    await assertPmDomQuality(page);
    await page.getByRole('tab', {name: /Kế hoạch khảo sát/}).click();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath(`pm-surveys-${viewport.label}.png`)});

    // 5. Field (Tasks + Observations tabs)
    await page.getByRole('navigation').getByRole('link', {name: 'Hiện trường'}).click();
    await expect(page.getByRole('tab', {name: 'Nhiệm vụ'})).toBeVisible();
    await assertPmDomQuality(page);
    await page.getByRole('tab', {name: 'Lỗi phát sinh'}).click();
    await expect(page.getByLabel('Lọc trạng thái lỗi phát sinh')).toHaveValue('PENDING_PM');
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath(`pm-field-${viewport.label}.png`)});

    // 6. Repairs
    await page.getByRole('navigation').getByRole('link', {name: 'Sửa chữa'}).click();
    await expect(page.getByRole('heading', {name: 'Sửa chữa'})).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath(`pm-repairs-${viewport.label}.png`)});

    // 7. Reports
    await page.getByRole('navigation').getByRole('link', {name: 'Báo cáo'}).click();
    await expect(page.getByRole('tab', {name: 'Tổng hợp'})).toBeVisible();
    await assertPmDomQuality(page);
    await page.getByRole('tab', {name: 'Tệp đã xuất'}).click();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath(`pm-reports-${viewport.label}.png`)});

    // 8. Offline
    await page.getByRole('navigation').getByRole('link', {name: 'Ngoại tuyến'}).click();
    await expect(page.getByRole('heading', {name: 'Điều phối ngoại tuyến'})).toBeVisible();
    await assertPmDomQuality(page);

    // Verify Back & F5
    await page.goBack();
    await expect(page).toHaveURL(/reports/);
    await page.reload();
    await expect(page.getByRole('tab', {name: 'Tệp đã xuất'})).toHaveAttribute('aria-selected', 'true');

    expect(pageErrors).toEqual([]);
    expect(unexpectedConsole.filter(msg => !/status of 404/.test(msg))).toEqual([]);
  });
}
