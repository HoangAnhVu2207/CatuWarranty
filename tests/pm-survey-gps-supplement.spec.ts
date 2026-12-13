import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const taskId = '11110000-0000-4000-8000-000000000011';
const supplementTaskId = '11110000-0000-4000-8000-000000000012';
const datasetId = '22220000-0000-4000-8000-000000000021';
const routeVersionId = '33330000-0000-4000-8000-000000000031';
const segmentSetId = '44440000-0000-4000-8000-000000000041';
const datasetSegId = '55550000-0000-4000-8000-000000000051';
const extraTaskSegId = '55550000-0000-4000-8000-000000000052';
const operatorId = '66660000-0000-4000-8000-000000000061';
const vPending = '77770000-0000-4000-8000-000000000071';
const vPassed = '77770000-0000-4000-8000-000000000072';
const vError = '77770000-0000-4000-8000-000000000073';
const vNoRecord = '77770000-0000-4000-8000-000000000074';
const v1 = 'AAAAAAAAAAA=';
const v2 = 'AQAAAAAAAAA=';
const v3 = 'AgAAAAAAAAA=';

test.describe('Survey GPS polling và bay bổ sung theo phạm vi dataset · API mô phỏng', () => {
  test('hiển thị đủ trạng thái GPS, polling không nhảy layout, dừng khi kết thúc và gửi POST supplements · 1920x1080', async ({page}, info) => {
    await page.setViewportSize({width: 1920, height: 1080});
    await page.addInitScript(() => {
      const orig = window.setInterval.bind(window);
      window.setInterval = ((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
        orig(fn, ms === 5000 ? 250 : ms, ...args)) as typeof window.setInterval;
    });
    const pageErrors: string[] = [];
    const unexpectedConsole: string[] = [];
    page.on('console', msg => {
      if (msg.type() === 'error' && !/ERR_FAILED|status of 412/.test(msg.text())) {
        unexpectedConsole.push(msg.text());
      }
    });
    page.on('pageerror', err => pageErrors.push(err.message));

    await mockPmSession(page, project, {manageSurveyTask: true, reviewSurveyDataset: true, completeSurveyTask: true});

    let currentTask = {
      id: taskId,
      projectId: project,
      surveyType: 'PERIODIC',
      status: 'SUBMITTED',
      operatorId,
      dueAt: '2026-12-20T10:00:00Z',
      version: v1,
      supplementTaskId: null as string | null,
      scope: [{routeVersionId, segmentSetId, segmentIds: [datasetSegId, extraTaskSegId], targetBand: 'SURFACE'}],
    };

    const childTask = {
      id: supplementTaskId,
      projectId: project,
      parentTaskId: taskId,
      surveyType: 'AD_HOC',
      status: 'NEW_ASSIGNED',
      operatorId,
      dueAt: '2026-12-22T10:00:00Z',
      version: v1,
      scope: [{routeVersionId, segmentSetId, segmentIds: [datasetSegId], targetBand: 'SURFACE'}],
    };

    let pollCount = 0;
    let gpsStage: 'PENDING' | 'SYSTEM_RETRY' | 'SUPPLEMENT_REQUIRED' = 'PENDING';
    const supplementAttempts: Array<{key: string; etag: string; csrf: string; body: unknown}> = [];

    await page.route(`**/api/v1/survey-tasks/${taskId}`, route => route.fulfill({json: currentTask}));
    await page.route(`**/api/v1/survey-tasks/${supplementTaskId}`, route => route.fulfill({json: childTask}));
    await page.route(`**/api/v1/survey-tasks/${taskId}/work-package`, route =>
      route.fulfill({json: {projectId: project, taskId, geometryRefs: []}}));
    await page.route(`**/api/v1/survey-tasks/${taskId}/datasets*`, route =>
      route.fulfill({json: {items: [{id: datasetId, surveyTaskId: taskId, versionNo: 1, integrityStatus: 'VERIFIED', submittedAt: '2026-12-08T01:00:00Z'}], nextCursor: null}}));
    await page.route(`**/api/v1/projects/${project}/members*`, route =>
      route.fulfill({json: {items: [{membershipId: '66660000-0000-4000-8000-000000000060', userId: operatorId, displayName: 'Nguyễn Văn Bay', role: 'OPERATOR', status: 'ACTIVE'}]}}));

    await page.route(`**/api/v1/datasets/${datasetId}`, route => {
      pollCount += 1;
      const dynamicStatus = gpsStage;
      return route.fulfill({
        headers: {ETag: `"${v1}"`},
        json: {
          id: datasetId,
          projectId: project,
          surveyTaskId: taskId,
          versionNo: 1,
          version: v1,
          submittedAt: '2026-12-08T01:00:00Z',
          integrityStatus: 'VERIFIED',
          scope: [{routeVersionId, segmentSetId, segmentIds: [datasetSegId], targetBand: 'SURFACE'}],
          sourceFiles: [
            {fileId: vPending, mediaType: 'video/mp4', purpose: 'VIDEO', sizeBytes: 1024, checksumSha256: 'a'.repeat(64)},
            {fileId: vPassed, mediaType: 'video/mp4', purpose: 'VIDEO', sizeBytes: 1024, checksumSha256: 'b'.repeat(64)},
            {fileId: vError, mediaType: 'video/mp4', purpose: 'VIDEO', sizeBytes: 1024, checksumSha256: 'c'.repeat(64)},
            {fileId: vNoRecord, mediaType: 'video/mp4', purpose: 'VIDEO', sizeBytes: 1024, checksumSha256: 'd'.repeat(64)},
          ],
          pairs: [],
          videoGpsChecks: [
            {videoFileId: vPending, status: dynamicStatus, reasonCode: dynamicStatus === 'SUPPLEMENT_REQUIRED' ? 'GPS_TRACK_MISSING' : null, requestId: null},
            {videoFileId: vPassed, status: 'PASSED', reasonCode: null, requestId: null},
            {videoFileId: vError, status: 'SYSTEM_ERROR', reasonCode: null, requestId: 'req-internal-999'},
          ],
        },
      });
    });

    await page.route(`**/api/v1/survey-tasks/${taskId}/supplements`, async route => {
      const req = route.request();
      const rec = {
        key: req.headers()['idempotency-key'] ?? '',
        etag: req.headers()['if-match'] ?? '',
        csrf: req.headers()['x-csrf-token'] ?? '',
        body: req.postDataJSON(),
      };
      supplementAttempts.push(rec);
      expect(rec.key).toBeTruthy();
      expect(rec.csrf).toBe('fixture-csrf');
      expect((rec.body as {scope: Array<{segmentIds: string[]}>}).scope).toEqual([
        {routeVersionId, segmentSetId, segmentIds: [datasetSegId], targetBand: 'SURFACE'},
      ]);

      if (supplementAttempts.length === 1) {
        return route.abort();
      }
      if (supplementAttempts.length === 2) {
        expect(supplementAttempts[1]).toEqual(supplementAttempts[0]);
        currentTask = {...currentTask, version: v2};
        return route.fulfill({status: 412, json: {code: 'concurrency_conflict'}});
      }
      expect(supplementAttempts[2].etag).toBe(`"${v2}"`);
      expect(supplementAttempts[2].key).not.toBe(supplementAttempts[0].key);
      currentTask = {...currentTask, status: 'SUPPLEMENT_REQUIRED', version: v3, supplementTaskId};
      return route.fulfill({status: 201, headers: {ETag: `"${v3}"`}, json: currentTask});
    });

    await page.goto(`/#/pm/projects/${project}/surveys/tasks/${taskId}?dataset=${datasetId}`);

    const card1 = page.locator(`[data-video-file-id="${vPending}"]`);
    const card2 = page.locator(`[data-video-file-id="${vPassed}"]`);
    const card3 = page.locator(`[data-video-file-id="${vError}"]`);
    const card4 = page.locator(`[data-video-file-id="${vNoRecord}"]`);

    await expect(card1).toContainText('Đang kiểm tra GPS');
    await expect(card2).toContainText('GPS đạt');
    await expect(card3).toContainText('Lỗi kiểm tra GPS');
    await expect(card4).toContainText('Chưa có bản ghi kiểm GPS');
    await expect(page.locator('.pmSurveyDatasetReview')).toHaveAttribute('data-gps-polling', 'true');

    const heightBeforePoll = await card1.boundingBox();
    const scrollBeforePoll = await page.evaluate(() => window.scrollY);

    gpsStage = 'SYSTEM_RETRY';
    await expect(card1).toContainText('Đang thử kiểm tra GPS lại');
    const heightDuringRetry = await card1.boundingBox();
    expect(Math.abs((heightDuringRetry?.height ?? 0) - (heightBeforePoll?.height ?? 0))).toBeLessThanOrEqual(2);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforePoll)).toBeLessThanOrEqual(2);

    gpsStage = 'SUPPLEMENT_REQUIRED';
    await expect(card1).toContainText('Cần bay bổ sung');
    await expect(page.locator('.pmSurveyDatasetReview')).toHaveAttribute('data-gps-polling', 'false');

    const pollsAtTerminal = pollCount;
    await page.waitForTimeout(800);
    expect(pollCount).toBe(pollsAtTerminal);

    await page.getByRole('button', {name: 'Yêu cầu bay bổ sung'}).click();
    await page.getByLabel('Tôi đã kiểm tra lại phạm vi và phân công bay bổ sung').check();
    await page.getByRole('button', {name: 'Gửi yêu cầu bay bổ sung'}).click();

    await expect(page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'})).toBeVisible();
    await page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();

    await expect(page.getByRole('alert')).toContainText('Hồ sơ vừa thay đổi');
    await page.getByRole('button', {name: 'Gửi yêu cầu bay bổ sung'}).click();

    await expect(page.getByText('Đã tạo nhiệm vụ bay bổ sung.')).toBeVisible();
    await expect(page.getByRole('link', {name: 'Mở nhiệm vụ bổ sung'})).toBeVisible();

    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('survey-gps-supplement-1920.png')});

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('survey-gps-supplement-1280.png')});

    await page.reload();
    await expect(page.getByText('Lượt nộp 1')).toBeVisible();
    expect(pageErrors).toEqual([]);
    expect(unexpectedConsole).toEqual([]);
  });

  test('chế độ chỉ đọc khóa form bay bổ sung GPS · 1920x1080', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    await mockPmSession(page, project, {manageSurveyTask: false, reviewSurveyDataset: false});
    await page.route(`**/api/v1/survey-tasks/${taskId}`, route => route.fulfill({
      json: {id: taskId, projectId: project, surveyType: 'PERIODIC', status: 'SUBMITTED', version: v1, scope: []},
    }));
    await page.route(`**/api/v1/survey-tasks/${taskId}/work-package`, route =>
      route.fulfill({json: {projectId: project, taskId, geometryRefs: []}}));
    await page.route(`**/api/v1/survey-tasks/${taskId}/datasets*`, route =>
      route.fulfill({json: {items: [{id: datasetId, surveyTaskId: taskId, versionNo: 1, integrityStatus: 'VERIFIED', submittedAt: '2026-12-08T01:00:00Z'}], nextCursor: null}}));
    await page.route(`**/api/v1/projects/${project}/members*`, route => route.fulfill({json: {items: []}}));
    await page.route(`**/api/v1/datasets/${datasetId}`, route => route.fulfill({
      headers: {ETag: `"${v1}"`},
      json: {
        id: datasetId, projectId: project, surveyTaskId: taskId, versionNo: 1, version: v1,
        submittedAt: '2026-12-08T01:00:00Z', integrityStatus: 'VERIFIED', scope: [],
        sourceFiles: [{fileId: vPending, mediaType: 'video/mp4', purpose: 'VIDEO', sizeBytes: 100, checksumSha256: 'a'.repeat(64)}],
        pairs: [],
        videoGpsChecks: [{videoFileId: vPending, status: 'SUPPLEMENT_REQUIRED', reasonCode: null, requestId: null}],
      },
    }));

    await page.goto(`/#/pm/projects/${project}/surveys/tasks/${taskId}?dataset=${datasetId}`);
    await expect(page.getByText('Phiên này chỉ có quyền xem, không thể gửi yêu cầu bay bổ sung.')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Yêu cầu bay bổ sung'})).toHaveCount(0);
    await assertPmDomQuality(page);
  });
});
