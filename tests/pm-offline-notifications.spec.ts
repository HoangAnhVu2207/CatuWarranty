import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const deviceRegId = '33800000-0000-4000-8000-000000000001';
const deviceId = '33800000-0000-4000-8000-000000000002';
const actorId = '33800000-0000-4000-8000-000000000003';
const pkgId = '33800000-0000-4000-8000-000000000004';
const batchId = '33800000-0000-4000-8000-000000000005';
const grantId = '33800000-0000-4000-8000-000000000006';
const originId = '33800000-0000-4000-8000-000000000007';
const taskId = '33800000-0000-4000-8000-000000000008';
const assignmentId = '33800000-0000-4000-8000-000000000009';
const snapshotId = '33800000-0000-4000-8000-000000000010';
const packId = '33800000-0000-4000-8000-000000000011';
const itemId = '33800000-0000-4000-8000-000000000012';
const surveyTaskId = '33800000-0000-4000-8000-000000000013';
const datasetId = '33800000-0000-4000-8000-000000000014';

test.describe('PM Ngoại tuyến & Thông báo đa nguồn · API mô phỏng', () => {
  test('mở Ngoại tuyến qua sidebar, chuyển 3 tab, xem chi tiết gói/quyền, Back/F5 · 1920x1080 & 1280x800', async ({page}, info) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    await mockPmSession(page, project, {});
    const offlineRoot = `/api/v1/projects/${project}/offline`;

    await page.route(`**${offlineRoot}/devices*`, r => r.fulfill({json: {
      items: [{
        id: deviceRegId, projectId: project, actorId, deviceId,
        revision: 2, role: 'REPAIR_CREW', registeredAt: '2026-12-06T03:00:00Z', revokedAt: null,
      }],
      nextCursor: null,
    }}));
    await page.route(`**${offlineRoot}/packages?*`, r => r.fulfill({json: {
      items: [{
        id: pkgId, projectId: project, originalActorId: actorId,
        sourceDeviceRegistrationId: deviceRegId, sourceBatchId: batchId,
      }],
      nextCursor: null,
    }}));
    await page.route(`**${offlineRoot}/packages/${pkgId}`, r => r.fulfill({json: {
      id: pkgId, projectId: project, version: 'AAAAAAAAAAA=',
      items: [{
        originId, kind: 'REPAIR_FINISH', corePayloadHash: 'a'.repeat(64), envelopeHash: 'b'.repeat(64),
        taskId, assignmentId, snapshotId, repairResourceId: itemId,
      }],
    }}));
    await page.route(`**${offlineRoot}/grants?*`, r => r.fulfill({json: {
      items: [{
        id: grantId, projectId: project, packageId: pkgId,
        issuedAt: '2026-12-07T01:00:00Z', expiresAt: '2026-12-20T01:00:00Z', revokedAt: null,
      }],
      nextCursor: null,
    }}));
    await page.route(`**${offlineRoot}/grants/${grantId}`, r => r.fulfill({json: {
      id: grantId, projectId: project, packageId: pkgId,
      issuedAt: '2026-12-07T01:00:00Z', expiresAt: '2026-12-20T01:00:00Z', revokedAt: null,
      recipientDeviceRegistrationId: deviceRegId, reason: 'Bàn giao thiết bị dự phòng cho tổ sửa chữa.',
    }}));

    await page.goto(`/#/pm/projects/${project}`);
    await page.getByRole('navigation').getByRole('link', {name: 'Ngoại tuyến', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Điều phối ngoại tuyến'})).toBeVisible();
    await expect(page.getByRole('table', {name: 'Danh sách thiết bị ngoại tuyến'}).getByText('Đang hoạt động', {exact: true})).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('pm-offline-devices-1920.png')});

    await page.getByRole('tab', {name: 'Gói dữ liệu'}).click();
    await expect(page).toHaveURL(/offline\?tab=packages$/);
    await page.getByRole('table', {name: 'Danh sách gói dữ liệu ngoại tuyến'}).getByRole('button', {name: 'Xem chi tiết'}).click();
    await expect(page.getByRole('table', {name: 'Danh sách mục trong gói dữ liệu'}).getByText('Hoàn tất thi công sửa chữa')).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('pm-offline-packages-1920.png')});

    await page.getByRole('tab', {name: 'Quyền bàn giao'}).click();
    await expect(page).toHaveURL(/offline\?tab=grants$/);
    await page.getByRole('table', {name: 'Danh sách quyền bàn giao ngoại tuyến'}).getByRole('button', {name: 'Xem chi tiết'}).click();
    await expect(page.getByText('Bàn giao thiết bị dự phòng cho tổ sửa chữa.')).toBeVisible();
    await assertPmDomQuality(page);

    await page.reload();
    await expect(page.getByRole('tab', {name: 'Quyền bàn giao'})).toHaveAttribute('aria-selected', 'true');
    await page.goBack();
    await expect(page.getByRole('tab', {name: 'Gói dữ liệu'})).toHaveAttribute('aria-selected', 'true');

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('pm-offline-1280.png')});
    expect(pageErrors).toEqual([]);
  });

  test('thông báo đa nguồn mở đúng SurveyTask kèm dataset và RepairWork · 1920x1080', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await mockPmSession(page, project, {});

    const surveyNoticeId = '33800000-0000-4000-8000-000000000091';
    const repairNoticeId = '33800000-0000-4000-8000-000000000092';

    await page.route(`**/api/v1/notifications/${surveyNoticeId}/scope`, r => r.fulfill({json: {
      notificationId: surveyNoticeId, projectId: project, sourceKind: 'SurveyTask', sourceId: surveyTaskId, taskId: surveyTaskId, datasetId,
    }}));
    await page.route(`**/api/v1/survey-tasks/${surveyTaskId}`, r => r.fulfill({json: {
      id: surveyTaskId, projectId: project, surveyType: 'PERIODIC', status: 'SUBMITTED', version: 'AAAAAAAAAAA=', scope: [],
    }}));
    await page.route(`**/api/v1/survey-tasks/${surveyTaskId}/work-package`, r => r.fulfill({json: {projectId: project, taskId: surveyTaskId, geometryRefs: []}}));
    await page.route(`**/api/v1/survey-tasks/${surveyTaskId}/datasets*`, r => r.fulfill({json: {items: [{id: datasetId, surveyTaskId, versionNo: 1, integrityStatus: 'VERIFIED'}], nextCursor: null}}));
    await page.route(`**/api/v1/datasets/${datasetId}`, r => r.fulfill({headers: {ETag: '"AAAAAAAAAAA="'}, json: {
      id: datasetId, projectId: project, surveyTaskId, versionNo: 1, integrityStatus: 'VERIFIED', sourceFiles: [], pairs: [], scope: [], videoGpsChecks: [],
    }}));
    await page.route(`**/api/v1/projects/${project}/members*`, r => r.fulfill({json: {items: []}}));

    await page.goto(`/#/pm/notifications/${surveyNoticeId}`);
    await expect(page).toHaveURL(new RegExp(`surveys/tasks/${surveyTaskId}\\?dataset=${datasetId}$`));
    await expect(page.getByText('Lượt nộp 1')).toBeVisible();

    await page.route(`**/api/v1/notifications/${repairNoticeId}/scope`, r => r.fulfill({json: {
      notificationId: repairNoticeId, projectId: project, sourceKind: 'RepairWork', sourceId: itemId,
    }}));
    await page.route(`**/api/v1/projects/${project}/repair-packages?*`, r => r.fulfill({json: {items: [{id: packId}]}}));
    await page.route(`**/api/v1/projects/${project}/repair-packages/${packId}/items?*`, r => r.fulfill({json: {items: [{
      id: itemId, projectId: project, mode: 'Normal', state: 'AwaitingApproval', version: 'AAAAAAAAAAA=', repairPlan: 'Vá ổ gà',
    }]}}));
    await page.route(`**/api/v1/projects/${project}/repair-packages/${packId}/items/${itemId}`, r => r.fulfill({json: {
      id: itemId, projectId: project, mode: 'Normal', state: 'AwaitingApproval', version: 'AAAAAAAAAAA=', repairPlan: 'Vá ổ gà',
    }}));

    await page.goto(`/#/pm/notifications/${repairNoticeId}`);
    await expect(page).toHaveURL(new RegExp(`repairs/${packId}/${itemId}$`));
    await expect(page.getByText('Chờ duyệt phương án', {exact: true})).toBeVisible();
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });
});
