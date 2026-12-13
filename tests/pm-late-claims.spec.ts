import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';

test.use({viewport: {width: 1280, height: 800}});

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const pack = '12800000-0000-4000-8000-000000000031';
const item = '12800000-0000-4000-8000-000000000032';
const task = '12800000-0000-4000-8000-000000000033';
const claim = '12800000-0000-4000-8000-000000000034';
const entry = '12800000-0000-4000-8000-000000000035';
const packs = '/api/v1/projects/' + project + '/repair-packages';
const items = packs + '/' + pack + '/items';
const path = items + '/' + item;
const claims = path + '/tasks/' + task + '/late-claims';
const time = '2026-12-05T02:30:00Z';
const version = 'AAAAAAAAAAA=';
const newerVersion = 'AQAAAAAAAAA=';
const photo = '12800000-0000-4000-8000-000000000036';

test('Hồ sơ khai báo muộn · PM xác nhận từng điều kiện · API mô phỏng', async ({page}, info) => {
  await mockPmSession(page, project, {reviewLateClaims: true});
  const repair = {id: item, projectId: project, mode: 'Normal', state: 'Assigned', version,
    repairPlan: 'Vá ổ gà ở phần tiếp giáp làn hỗn hợp và khu vực mép đường dẫn vào cầu', currentBinding: {id: entry, taskId: task}};
  const data = {id: claim, projectId: project, packageId: pack, itemId: item, taskId: task, state: 'PENDING_PM', version,
    createdAt: time, revision: 2, latestSubmissionId: entry, history: [{id: entry, kind: 'SUBMITTED', reason: 'Thiết bị đồng bộ sau thời hạn vì mất kết nối.',
      recordedAt: time, evidence: [{fileId: photo, claimedCapturedAt: time}], missingReasons: [], source: {
        claimedStartAt: '2026-12-05T00:10:00Z', startReceivedAt: time, originalWindowStart: '2026-12-05T00:00:00Z',
        originalWindowEnd: '2026-12-05T02:00:00Z', claimedFinishAt: '2026-12-05T01:30:00Z',
      }}]};
  let result = data;
  let itemReads = 0;
  let photoReads = 0;
  const attempts: {etag: string; key: string; body: string | null}[] = [];
  const photoRoute = path + '/source-tasks/' + task + '/evidence/' + photo + '/content';
  await page.route('**' + photoRoute, r => ++photoReads === 1
    ? r.fulfill({status: 404, contentType: 'application/problem+json', body: JSON.stringify({code: 'not_found'})})
    : r.fulfill({contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#686f6a"/></svg>'}));
  await page.route('**' + packs + '?*', r => r.fulfill({json: {items: [{id: pack}]}}));
  await page.route('**' + items + '?*', r => r.fulfill({json: {items: [repair]}}));
  await page.route('**' + path, r => {itemReads++; return r.fulfill({json: repair});});
  await page.route('**' + claims + '?*', r => r.fulfill({json: {items: [result]}}));
  await page.route('**' + claims + '/' + claim, r => r.fulfill({json: result}));
  await page.route('**' + claims + '/' + claim + '/decisions', async r => {
    const req = r.request();
    attempts.push({etag: req.headers()['if-match'], key: req.headers()['idempotency-key'], body: req.postData()});
    expect(req.headers()['idempotency-key']).toBeTruthy();
    expect(req.headers()['x-csrf-token']).toBeTruthy();
    expect(req.postDataJSON()).toEqual({decision: 'ACCEPT_RESULT', reason: 'Đã đối chiếu hiện trường.',
      evidenceReviewed: true, originalTimeUnverifiedAcknowledged: true, noRetroactiveAuthorityAcknowledged: true});
    if (attempts.length === 1) return r.abort();
    if (attempts.length === 2) {
      expect(attempts[1]).toEqual(attempts[0]);
      result = {...data, version: newerVersion};
      return r.fulfill({status: 409, json: {code: 'concurrency_conflict'}});
    }
    expect(attempts[2].etag).toBe('"' + newerVersion + '"');
    expect(attempts[2].key).not.toBe(attempts[0].key);
    result = {...data, state: 'ACCEPTED_RESULT_ONLY', version: 'AgAAAAAAAAA=',
      history: [...data.history, {...data.history[0], id: photo, kind: 'ACCEPT_RESULT', reason: 'Đã đối chiếu hiện trường.'}]};
    await r.fulfill({status: 201, json: result});
  });
  await page.goto('/#/pm/projects/' + project);
  await page.getByRole('navigation').getByRole('link', {name: 'Sửa chữa', exact: true}).click();
  await page.getByRole('table', {name: 'Hạng mục sửa chữa'}).getByRole('link', {name: 'Mở hạng mục'}).click();
  await page.getByRole('link', {name: 'Chi tiết nhiệm vụ', exact: true}).click();
  await page.getByRole('tab', {name: 'Hồ sơ khai báo muộn'}).click();
  await page.getByRole('table', {name: 'Danh sách hồ sơ khai báo muộn'}).getByRole('link', {name: 'Mở hồ sơ'}).click();
  await expect(page.getByText('Thiết bị đồng bộ sau thời hạn vì mất kết nối.', {exact: true}).first()).toBeVisible();
  for (const label of ['Giờ đội hiện trường khai báo', 'Giờ máy chủ nhận', 'Cửa sổ quyền gốc']) {
    await expect(page.getByText(label, {exact: true})).toBeVisible();
  }
  const width = page.viewportSize()?.width;
  await expect(page.getByText('Chưa tải được ảnh', {exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Mở ảnh 1'})).toHaveCount(0);
  await page.screenshot({path: info.outputPath(width + '-after-photo-unavailable.png')});
  await page.getByRole('button', {name: 'Tải lại ảnh 1'}).click();
  const preview = page.getByRole('img', {name: 'Ảnh sau sửa 1'});
  await expect(preview).toHaveAttribute('src', photoRoute);
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(160);
  await expect(page.getByRole('link', {name: 'Mở ảnh 1'})).toBeVisible();
  await page.screenshot({path: info.outputPath(width + '-after-retrying-photo.png')});
  await page.getByLabel('Quyết định của PM').selectOption('ACCEPT_RESULT');
  await page.getByLabel('Lý do quyết định').fill('Đã đối chiếu hiện trường.');
  const submit = page.getByRole('button', {name: 'Xác nhận quyết định'});
  await expect(submit).toBeDisabled();
  for (const box of await page.getByRole('checkbox').all()) await box.check();
  await submit.click();
  await page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
  await expect(page.getByRole('alert')).toContainText('Hồ sơ vừa thay đổi');
  await expect(page.getByLabel('Lý do quyết định')).toHaveValue('Đã đối chiếu hiện trường.');
  await expect(submit).toBeDisabled();
  for (const box of await page.getByRole('checkbox').all()) await box.check();
  await submit.scrollIntoViewIfNeeded();
  const mainScroll = () => page.locator('main').evaluate(main => main.scrollTop);
  const beforeSubmitScroll = await mainScroll();
  await submit.click();
  expect(attempts[0].etag).toBe('"' + version + '"');
  await expect(page.getByText('Đã ghi nhận kết quả ngoại lệ', {exact: true})).toBeVisible();
  await expect(page.getByText('Đã giao đội sửa chữa', {exact: true})).toBeVisible();
  expect(itemReads).toBeGreaterThan(1);
  const resultMessage = page.getByText('Đã lưu quyết định.', {exact: true});
  await expect(resultMessage).toBeFocused();
  await expect(resultMessage).toBeInViewport();
  expect(Math.abs((await mainScroll()) - beforeSubmitScroll)).toBeLessThanOrEqual(2);
  await page.screenshot({path: info.outputPath(width + '-after-late-claim-decision.png')});
  await page.goBack();
  await expect(page.getByRole('table', {name: 'Danh sách hồ sơ khai báo muộn'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('tab', {name: 'Hồ sơ khai báo muộn'})).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => [innerWidth, innerHeight, visualViewport?.scale]))
    .toEqual([width, page.viewportSize()?.height, 1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
