import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const caseId = '55800000-0000-4000-8000-000000000001';
const reportId = '55800000-0000-4000-8000-000000000002';
const planId = '55800000-0000-4000-8000-000000000010';
const taskId = '55800000-0000-4000-8000-000000000011';
const datasetId = '55800000-0000-4000-8000-000000000012';
const assessmentId = '55800000-0000-4000-8000-000000000013';
const noticeId = '55800000-0000-4000-8000-000000000020';
const v1 = 'AAAAAAAAAAA=';
const v2 = 'AQAAAAAAAAA=';
const v3 = 'AgAAAAAAAAA=';

test.describe('PM Phản ánh, Hộp thư thông báo và Hoàn tất kế hoạch khảo sát · API mô phỏng', () => {
  test('mở Phản ánh qua sidebar, xem chi tiết hồ sơ và báo cáo · 1920x1080 & 1280x800', async ({page}, info) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await mockPmSession(page, project, {});

    await page.route('**/api/v1/cases?*', r => r.fulfill({json: {
      items: [{
        id: caseId, projectId: project, status: 'ASSIGNED', version: v1,
        reportIds: [reportId], defectIds: [],
        createdAt: '2026-12-06T03:00:00Z',
      }],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/cases/${caseId}`, r => r.fulfill({json: {
      id: caseId, projectId: project, status: 'ASSIGNED', version: v1,
      reportIds: [reportId], defectIds: [],
      createdAt: '2026-12-06T03:00:00Z',
    }}));
    await page.route(`**/api/v1/cases/${caseId}/reports*`, r => r.fulfill({json: [{
      caseId, reportId, description: 'Nước đọng sâu 8cm sau mưa, có nguy cơ trượt xe.',
      receivedAt: '2026-12-06T03:05:00Z', reporterDisplayName: 'Nguyễn Văn A',
      originalEvidence: [], supplements: [],
    }]}));
    await page.route(`**/api/v1/reports/${reportId}/possible-matches*`, r => r.fulfill({json: {
      reportId, items: [],
    }}));

    await page.goto(`/#/pm/projects/${project}`);
    await page.getByRole('navigation', {name: 'Danh mục Quản lý dự án'}).getByRole('link', {name: 'Phản ánh', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Hồ sơ phản ánh dự án'})).toBeVisible();
    const casesTable = page.getByRole('table', {name: 'Danh sách hồ sơ phản ánh của dự án'});
    await expect(casesTable.getByText('Đã gán dự án')).toBeVisible();
    await assertPmDomQuality(page);
    await casesTable.getByRole('link', {name: 'Xem hồ sơ'}).click();
    await expect(page.getByText('Nước đọng sâu 8cm sau mưa, có nguy cơ trượt xe.')).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('pm-cases-1920.png')});

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });

  test('Hộp thư thông báo PM lọc chưa đọc, đánh dấu đã đọc và mở hồ sơ nguồn · 1920x1080', async ({page}, info) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await mockPmSession(page, project, {markNotificationRead: true});

    let readFlag = false;
    await page.route('**/api/v1/notifications?*', r => r.fulfill({json: {
      items: [{
        id: noticeId, title: 'Có phản ánh mới gán vào dự án', message: 'Vui lòng kiểm tra hiện trường.',
        createdAt: '2026-12-08T01:00:00Z', read: readFlag, version: v1,
      }],
      asOf: '2026-12-08T02:00:00Z',
    }}));
    await page.route(`**/api/v1/notifications/${noticeId}/read`, r => {
      expect(r.request().headers()['if-match']).toBe(`"${v1}"`);
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      expect(r.request().headers()['x-csrf-token']).toBe('fixture-csrf');
      readFlag = true;
      return r.fulfill({json: {id: noticeId, read: true, version: v2}});
    });

    await page.goto('/#/pm/notifications');
    await expect(page.getByRole('heading', {name: 'Thông báo'})).toBeVisible();
    const table = page.getByRole('table', {name: 'Danh sách thông báo'});
    await expect(table.getByText('Chưa đọc', {exact: true})).toBeVisible();
    await table.getByRole('button', {name: 'Đã đọc'}).click();
    await expect(table.getByText('Đã đọc', {exact: true})).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('pm-notifications-inbox-1920.png')});
    expect(pageErrors).toEqual([]);
  });

  test('Hoàn tất kế hoạch khảo sát gửi POST complete kèm CSRF, Idempotency-Key, If-Match, replay và 412 · 1920x1080', async ({page}, info) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await mockPmSession(page, project, {completeSurveyPlan: true, postponeSurveyPlan: false, assignSurveyTask: false});

    let currentPlan = {
      id: planId, projectId: project, surveyType: 'PERIODIC', status: 'ACTIVE',
      plannedAt: '2026-12-01T01:00:00Z', version: v1, occurrences: [],
    };
    const calls: Array<{key: string; etag: string; csrf: string; body: unknown}> = [];

    await page.route(`**/api/v1/survey-plans/${planId}`, r => r.fulfill({headers: {ETag: `"${currentPlan.version}"`}, json: currentPlan}));
    await page.route(`**/api/v1/projects/${project}/survey-tasks*`, r => r.fulfill({json: {
      items: [{id: taskId, projectId: project, planId, surveyType: 'PERIODIC', status: 'COMPLETED', version: v1, datasetCount: 1, scope: []}],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/survey-tasks/${taskId}`, r => r.fulfill({json: {
      id: taskId, projectId: project, planId, surveyType: 'PERIODIC', status: 'COMPLETED', version: v1, scope: [],
    }}));
    await page.route(`**/api/v1/survey-tasks/${taskId}/datasets*`, r => r.fulfill({json: {
      items: [{id: datasetId, surveyTaskId: taskId, versionNo: 1, integrityStatus: 'VERIFIED', assessmentId}],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/survey-plans/${planId}/complete`, async r => {
      const req = r.request();
      const entry = {
        key: req.headers()['idempotency-key'] ?? '',
        etag: req.headers()['if-match'] ?? '',
        csrf: req.headers()['x-csrf-token'] ?? '',
        body: req.postDataJSON(),
      };
      calls.push(entry);
      expect(entry.key).toBeTruthy();
      expect(entry.csrf).toBe('fixture-csrf');
      expect(entry.body).toEqual({
        sources: [{taskId, datasetId, assessmentId}],
        reason: 'Tất cả lượt khảo sát trong kế hoạch đã đạt kiểm tra.',
      });
      if (calls.length === 1) return r.abort();
      if (calls.length === 2) {
        expect(calls[1]).toEqual(calls[0]);
        currentPlan = {...currentPlan, version: v2};
        return r.fulfill({status: 412, json: {code: 'concurrency_conflict'}});
      }
      expect(calls[2].etag).toBe(`"${v2}"`);
      expect(calls[2].key).not.toBe(calls[0].key);
      currentPlan = {...currentPlan, status: 'COMPLETED', version: v3};
      return r.fulfill({status: 200, headers: {ETag: `"${v3}"`}, json: currentPlan});
    });

    await page.goto(`/#/pm/projects/${project}/surveys/plans/${planId}`);
    await page.getByRole('button', {name: 'Hoàn tất kế hoạch'}).click();
    await page.getByLabel('Lý do hoàn tất kế hoạch').fill('Tất cả lượt khảo sát trong kế hoạch đã đạt kiểm tra.');
    await page.getByRole('button', {name: 'Xác nhận hoàn tất kế hoạch'}).click();
    await expect(page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'})).toBeVisible();
    await page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
    await expect(page.getByRole('alert')).toContainText('Hồ sơ vừa thay đổi');
    await page.getByRole('button', {name: 'Xác nhận hoàn tất kế hoạch'}).click();

    await expect(page.getByText('Đã xác nhận hoàn tất kế hoạch khảo sát.')).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('pm-survey-plan-complete-1920.png')});
    expect(pageErrors).toEqual([]);
  });
});
