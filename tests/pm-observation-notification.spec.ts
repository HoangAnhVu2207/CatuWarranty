import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';

test.use({viewport: {width: 1280, height: 800}});

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const noticeId = '12800000-0000-4000-8000-000000000061';
const deniedId = '12800000-0000-4000-8000-000000000062';
const observationId = '12800000-0000-4000-8000-000000000063';
const createdAt = '2026-12-06T02:00:00Z';
const noticeTitle = 'Lỗi phát sinh cần xem xét';
const deniedTitle = 'Thông báo đã đổi quyền truy cập';
const description = 'Mặt đường bị bong tróc sát vạch tim tuyến.';

test('PM mở hồ sơ Lỗi phát sinh từ thông báo theo phạm vi BE · API mô phỏng', async ({page}, info) => {
  await mockPmSession(page, project, {});
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {
    items: [
      {id: noticeId, title: noticeTitle, createdAt, read: true},
      {id: deniedId, title: deniedTitle, createdAt, read: true},
    ],
    asOf: createdAt,
  }}));
  await page.route('**/api/v1/notifications/' + noticeId + '/scope', route => route.fulfill({json: {
    notificationId: noticeId, sourceKind: 'FieldObservation', projectId: project, sourceId: observationId,
  }}));
  await page.route('**/api/v1/notifications/' + deniedId + '/scope', route => route.fulfill({status: 404, json: {
    code: 'notification_not_found',
  }}));
  await page.route('**/api/v1/projects/' + project + '/field-observations/' + observationId, route => route.fulfill({json: {
    id: observationId, projectId: project, createdAt, state: 'PENDING_PM', reasonCodes: [],
    version: 'AAAAAAAAAAA=', history: [{id: noticeId, kind: 'SUBMISSION', recordedAt: createdAt, payload: {description}}],
  }}));

  await page.goto('/');
  await expect(page).toHaveURL(/#\/pm\/dashboard$/);
  const origin = page.url();
  const unexpectedResponses: string[] = [];
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    const expectedDenied = path === '/api/v1/notifications/' + deniedId + '/scope' && response.status() === 404;
    if (response.status() >= 400 && path.startsWith('/api/v1/') && !expectedDenied) {
      unexpectedResponses.push(`${response.status()} ${path}`);
    }
  });

  const bell = page.getByRole('button', {name: /^Thông báo/});
  await bell.click({timeout: 4000});
  await expect(page.getByRole('link', {name: new RegExp(noticeTitle)})).toBeVisible();
  await page.screenshot({path: info.outputPath('1280-after-pm-bell.png')});
  await page.getByRole('link', {name: new RegExp(noticeTitle)}).click();
  await expect(page.getByRole('heading', {name: 'Hồ sơ lỗi phát sinh'})).toBeVisible();
  await expect(page.getByText(description, {exact: true})).toBeVisible();
  await expect(page).toHaveURL(new RegExp('/field/observations/' + observationId + '$'));
  expect(await page.evaluate(() => [innerWidth, innerHeight, visualViewport?.scale])).toEqual([1280, 800, 1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path: info.outputPath('1280-after-notification-observation.png')});

  await page.reload();
  await expect(page.getByText(description, {exact: true})).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(origin);
  await bell.click();
  await page.getByRole('link', {name: new RegExp(deniedTitle)}).click();
  await expect(page.getByText('Không mở được thông báo', {exact: true})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Hồ sơ lỗi phát sinh'})).toHaveCount(0);
  await page.screenshot({path: info.outputPath('1280-after-notification-denied.png')});
  expect(errors).toEqual([]);
  expect(unexpectedResponses).toEqual([]);
});
