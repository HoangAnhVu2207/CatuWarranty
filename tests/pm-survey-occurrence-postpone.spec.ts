import {expect, test} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';

const projectId = 'c48d9a93-2839-4d6c-9fe4-4b699608e465';
const planId = '34f0d460-6ed6-4f12-89c5-059b2dd7ff13';
const occurrenceId = '6e9b54b8-3d86-8b70-9265-c829b440ed61';
const planPath = '/api/v1/survey-plans/' + planId;
const planHash = '/#/pm/projects/' + projectId + '/surveys/plans/' + planId + '?tab=plans';

test('Dời lịch lượt dự kiến · giữ lịch gốc của kế hoạch và khóa lượt đã giao · API mô phỏng', async ({page}, testInfo) => {
  const account = (await demoAccounts()).find(row => row.key === 'pm-kenh-dong');
  if (!account) throw Error('Thiếu tài khoản PM kiểm thử.');
  const plan = {id: planId, projectId, version: 'AAAAAAAAAAE=', status: 'PLANNED', surveyType: 'BASELINE',
    plannedAt: '2026-12-10T01:00:00Z'};
  let occurrence = {id: occurrenceId, version: 'AAAAAAAAAAI=', status: 'Scheduled',
    plannedStartAt: '2026-12-17T01:00:00Z', plannedEndAt: '2026-12-17T02:00:00Z', surveyPlanId: null as string | null};
  await page.route('**/api/preview-config', async route => {
    const response = await route.fetch();
    const config = await response.json();
    await route.fulfill({json: {...config, capabilities: {...config.capabilities, postponeSurveyOccurrence: true}}});
  });
  await page.route('**' + planPath, route => route.fulfill({json: {...plan, occurrences: [occurrence]}}));
  let writeCount = 0;
  await page.route('**' + planPath + '/occurrences/' + occurrenceId + '/postpone', route => {
    const request = route.request();
    expect(request.headers()['if-match']).toBe('"AAAAAAAAAAI="');
    expect(request.headers()['idempotency-key']).toBeTruthy();
    expect(request.postDataJSON()).toEqual({plannedAt: '2026-12-19T02:30:00.000Z', reason: 'Đổi ngày theo thời tiết.'});
    writeCount += 1;
    occurrence = {...occurrence, plannedStartAt: '2026-12-19T02:30:00Z', version: 'AAAAAAAAAAM='};
    return route.fulfill({json: occurrence});
  });
  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await page.locator('.pmWorkspace').waitFor();
  await page.goto(planHash);
  await page.getByRole('link', {name: 'Xem lượt'}).click();
  await page.getByRole('button', {name: 'Dời lịch lượt khảo sát', exact: true}).click();
  const form = page.getByRole('form', {name: 'Dời lịch lượt khảo sát'});
  await form.getByLabel('Lý do').fill('Đổi ngày theo thời tiết.');
  await form.getByLabel('Giờ bắt đầu mới (Việt Nam)').fill('2026-12-19T09:30');
  await form.getByRole('button', {name: 'Xác nhận dời lịch'}).click();
  await expect(form.getByRole('status')).toHaveText('Đã dời lịch lượt khảo sát.');
  await expect(page.getByText('19/12/2026 09:30', {exact: true}).first()).toBeVisible();
  expect(writeCount).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path: testInfo.outputPath('1280-after-occurrence-postpone.png')});
  await page.reload();
  await expect(page.getByText('19/12/2026 09:30', {exact: true}).first()).toBeVisible();
  await page.goBack();
  await expect(page.getByText('10/12/2026 08:00', {exact: true})).toBeVisible();
  occurrence = {...occurrence, surveyPlanId: planId};
  await page.getByRole('link', {name: 'Xem lượt'}).click();
  await expect(page.getByRole('heading', {name: 'Thông tin lượt bay'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Dời lịch lượt khảo sát', exact: true})).toHaveCount(0);
});
