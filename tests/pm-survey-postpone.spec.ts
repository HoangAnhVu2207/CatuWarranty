import {expect, test} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';

const projectId = 'c48d9a93-2839-4d6c-9fe4-4b699608e465';
const planId = '34f0d460-6ed6-4f12-89c5-059b2dd7ff13';
const planPath = '/api/v1/survey-plans/' + planId;
const planHash = '/#/pm/projects/' + projectId + '/surveys/plans/' + planId + '?tab=plans';
const initial = 'AAAAAAAAAAE=';
const updated = 'AAAAAAAAAAI=';
const moved = 'AAAAAAAAAAM=';

test('Dời lịch kế hoạch · phiên bản cũ, gửi lại cùng yêu cầu và đọc lại · API mô phỏng', async ({page}, testInfo) => {
  const account = (await demoAccounts()).find(row => row.key === 'pm-kenh-dong');
  if (!account) throw Error('Thiếu tài khoản PM kiểm thử.');
  let plan = {id: planId, projectId, version: initial, status: 'PLANNED', surveyType: 'BASELINE',
    plannedAt: '2026-12-10T01:00:00Z', occurrences: []};
  const sent: {version?: string; key?: string; body: string | null}[] = [];
  await page.route('**/api/preview-config', async route => {
    const response = await route.fetch();
    const config = await response.json();
    await route.fulfill({json: {...config, capabilities: {...config.capabilities, postponeSurveyPlan: true}}});
  });
  await page.route('**' + planPath, route => route.fulfill({json: plan}));
  await page.route('**' + planPath + '/postpone', route => {
    const request = route.request();
    const headers = request.headers();
    sent.push({version: headers['if-match'], key: headers['idempotency-key'], body: request.postData()});
    if (sent.length === 1) {
      plan = {...plan, version: updated, plannedAt: '2026-12-10T02:00:00Z'};
      return route.fulfill({status: 412, json: {code: 'concurrency_conflict'}});
    }
    if (sent.length === 2) return route.abort('connectionreset');
    plan = {...plan, version: moved, plannedAt: request.postDataJSON().plannedAt};
    return route.fulfill({json: plan});
  });
  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await page.locator('.pmWorkspace').waitFor();
  await page.goto(planHash);
  await page.getByRole('button', {name: 'Dời lịch kế hoạch', exact: true}).click();
  const form = page.getByRole('form', {name: 'Dời lịch kế hoạch'});
  const reason = 'Điều chỉnh theo lịch hiện trường của dự án.';
  await form.getByLabel('Lý do').fill(reason);
  await form.getByLabel('Giờ bắt đầu mới (Việt Nam)').fill('2026-12-12T09:30');
  await form.getByRole('button', {name: 'Xác nhận dời lịch'}).click();
  await expect(form.getByRole('alert')).toHaveText(/Hồ sơ vừa thay đổi/);
  await expect(page.getByText('10/12/2026 09:00', {exact: true})).toBeVisible();
  await expect(form.getByLabel('Lý do')).toHaveValue(reason);
  await form.getByRole('button', {name: 'Xác nhận dời lịch'}).click();
  await form.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
  await expect(form.getByRole('status')).toHaveText('Đã dời lịch kế hoạch.');
  expect(sent[0].version).toBe('"' + initial + '"');
  expect(sent[1].version).toBe('"' + updated + '"');
  expect(sent[1].key).not.toBe(sent[0].key);
  expect(sent[2]).toEqual(sent[1]);
  expect(JSON.parse(sent[1].body!)).toEqual({reason, plannedAt: '2026-12-12T02:30:00.000Z'});
  await expect(page.getByText('12/12/2026 09:30', {exact: true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path: testInfo.outputPath('1280-after-plan-postpone.png')});
  await page.reload();
  await expect(page.getByText('12/12/2026 09:30', {exact: true})).toBeVisible();
  await expect(page).toHaveURL(new RegExp(planId + '\\?tab=plans$'));
});
