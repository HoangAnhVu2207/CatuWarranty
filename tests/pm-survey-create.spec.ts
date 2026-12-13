import {expect, test, type Page} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';

const projectId = 'c48d9a93-2839-4d6c-9fe4-4b699608e465';
const roadId = '1e5959b5-8705-fbd1-82f1-07ec714aed1f';
const routeVersionId = '5619d0b6-b0c9-e45a-206e-8451e47133f9';
const setId = '6e9b54b8-3d86-8b70-9265-c829b440ed61';
const segmentId = '749d40c0-064f-7826-0cbf-1611ea8c7432';
const warrantyId = '2f4461cc-96db-4bdf-b5a5-0ac505190942';
const planId = '34f0d460-6ed6-4f12-89c5-059b2dd7ff13';
const plans = '/api/v1/projects/' + projectId + '/survey-plans';
const workPackage = '/api/v1/projects/' + projectId + '/work-package';
const sets = '/api/v1/projects/' + projectId + '/road-sections/' + roadId + '/versions/' + routeVersionId + '/segment-sets';
const surveyHash = '/#/pm/projects/' + projectId + '/surveys?tab=plans';
const roadName = 'Tuyến kiểm thử tên dài quốc lộ đoạn đường dẫn từ trung tâm đến khu công nghiệp phía bắc, điểm cuối qua đường tránh phía tây';

async function openPlans(page: Page) {
  const account = (await demoAccounts()).find(row => row.key === 'pm-kenh-dong');
  if (!account) throw Error('Thiếu tài khoản PM kiểm thử.');
  await page.route('**/api/preview-config', async route => {
    const response = await route.fetch();
    const config = await response.json();
    await route.fulfill({json: {...config, capabilities: {...config.capabilities, createSurveyPlan: true}}});
  });
  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await page.locator('.pmWorkspace').waitFor();
  await page.goto(surveyHash);
  await expect(page.getByRole('tab', {name: /Kế hoạch khảo sát/, selected: true})).toBeVisible();
}

function workPackageData() {
  return {
    projectId, roadSections: [{roadSectionId: roadId, currentVersionId: routeVersionId, name: roadName}],
    warranties: [{warrantyId, roadSectionId: roadId, status: 'ACTIVE',
      warrantyStartDate: '2026-12-07', warrantyEndDate: '2026-12-31'}],
  };
}

test('Tạo kế hoạch · tải, rỗng, lỗi nguồn, thiếu quyền danh sách · API mô phỏng', async ({page}) => {
  let count = 0;
  let armed = false;
  let release = () => {};
  const waitForResponse = new Promise<void>(resolve => {release = resolve;});
  await page.route('**' + workPackage, async route => {
    if (!armed) return route.continue();
    count += 1;
    if (count === 1) {
      await waitForResponse;
      return route.fulfill({status: 503, json: {code: 'internal_error'}});
    }
    await route.fulfill({json: {projectId, roadSections: []}});
  });
  await openPlans(page);
  armed = true;
  try {
    await page.getByRole('button', {name: 'Tạo kế hoạch', exact: true}).click();
    await expect(page.getByText('Đang tải tuyến và bảo hành của dự án…')).toBeVisible();
  } finally {
    release();
  }
  const form = page.locator('.pmSurveyCreateForm');
  await expect(form.getByText('Máy chủ chưa xử lý được yêu cầu. Vui lòng thử lại.')).toBeVisible();
  await form.getByRole('button', {name: 'Thử tải lại'}).click();
  await expect(form.getByText('Chưa có tuyến hiện hành để lập kế hoạch.')).toBeVisible();
  await expect(form.getByRole('button', {name: 'Xác nhận tạo kế hoạch'})).toBeDisabled();
  await page.route('**' + plans + '?*', route => route.fulfill({status: 403, json: {code: 'access_forbidden'}}));
  await page.reload();
  await expect(page.getByText('Bạn chưa được cấp quyền xem hồ sơ này')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Tạo kế hoạch', exact: true})).toHaveCount(0);
});

test('Tạo kế hoạch · dữ liệu dài, gửi lại cùng yêu cầu, trùng và thiếu quyền ghi · API mô phỏng', async ({page}, testInfo) => {
  const attempts: {key?: string; body: string | null}[] = [];
  let mode: 'retry' | 'duplicate' | 'denied' = 'retry';
  const success = {id: planId, projectId, surveyType: 'BASELINE', status: 'PLANNED',
    plannedAt: '2026-12-10T01:00:00Z', occurrences: []};
  await page.route('**' + workPackage, route => route.fulfill({json: workPackageData()}));
  const segmentSet = {id: setId, routeVersionId, status: 'PUBLISHED'};
  await page.route('**' + sets + '?*', route => route.fulfill({json: {items: [segmentSet], nextCursor: null}}));
  await page.route('**' + sets + '/' + setId, route => route.fulfill({
    json: {...segmentSet, segments: [{id: segmentId, sequence: 1, startStationMeters: 0, endStationMeters: 1000}]},
  }));
  await page.route('**' + plans, async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    attempts.push({key: request.headers()['idempotency-key'], body: request.postData()});
    if (mode === 'duplicate') return route.fulfill({status: 409, json: {code: 'survey_active_plan_conflict'}});
    if (mode === 'denied') return route.fulfill({status: 403, json: {code: 'access_forbidden'}});
    if (attempts.length === 1) return route.abort('connectionreset');
    await route.fulfill({status: 201, json: success});
  });
  await page.route('**/api/v1/survey-plans/' + planId, route => route.fulfill({json: success}));
  await openPlans(page);
  const form = page.locator('.pmSurveyCreateForm');
  const submit = form.getByRole('button', {name: 'Xác nhận tạo kế hoạch'});
  async function fill() {
    await page.getByRole('button', {name: 'Tạo kế hoạch', exact: true}).click();
    await form.getByLabel(/Tuyến khảo sát/).selectOption(roadId);
    await form.getByLabel('Bộ đoạn đã công bố').selectOption(setId);
    await form.getByLabel('Giờ bắt đầu (Việt Nam)').fill('2026-12-10T08:00');
    await form.getByLabel('Thời hạn bảo hành').selectOption(warrantyId);
    await form.locator('input[name="segment"]').check();
    await form.getByLabel('Mặt đường', {exact: true}).check();
  }
  await fill();
  await expect(form.locator('.pmSurveySelectedRoad')).toHaveText(roadName);
  expect(await form.evaluate(el => {
    const right = el.getBoundingClientRect().right;
    const controls = [...el.querySelectorAll('select, input, label, .pmSurveySelectedRoad')];
    return controls.every(node => node.getBoundingClientRect().right <= right + 1) &&
      getComputedStyle(el.querySelector('.pmSurveyCreateFields')!).gridTemplateColumns.split(' ').length >= 2 &&
      getComputedStyle(el.querySelector('.pmSurveyCreateOptions label')!).display === 'flex' &&
      document.documentElement.scrollWidth <= document.documentElement.clientWidth;
  })).toBe(true);
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(/Chưa xác minh được kết quả/);
  await form.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
  await expect(form.getByRole('link', {name: 'Mở kế hoạch vừa tạo'})).toBeVisible();
  expect(attempts[0].key).toBeTruthy();
  expect(attempts[1]).toEqual(attempts[0]);
  await page.screenshot({path: testInfo.outputPath('1280-after-create-verified.png')});
  await form.getByRole('button', {name: 'Đóng', exact: true}).click();

  mode = 'duplicate';
  await fill();
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(/Đã có kế hoạch đang mở/);
  await expect(form.getByLabel('Giờ bắt đầu (Việt Nam)')).toHaveValue('2026-12-10T08:00');
  mode = 'denied';
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(/Bạn không có quyền/);
  await expect(submit).toBeDisabled();
  expect(attempts).toHaveLength(4);
});
