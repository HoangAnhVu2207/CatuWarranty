import {expect, test} from '@playwright/test';

const project = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const pack = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const obligation = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const item = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const version = 'AAAAAAAAAAA=';
const defect = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const road = '11111111-1111-4111-8111-111111111111';
const routeVersion = '22222222-2222-4222-8222-222222222222';
const segmentSet = '33333333-3333-4333-8333-333333333333';
const proposed = {id: item, projectId: project, defectId: defect, obligationId: obligation, state: 'AwaitingApproval', mode: 'Normal', version};
const roadName = 'Đường Nguyễn Văn Linh nối dài qua khu dân cư phía Đông đến nút giao đường Vành đai ngoài';

async function mockPmSession(page: import('@playwright/test').Page, produceRepairs = true) {
  await page.route('**/api/preview-config', route => route.fulfill({json: {environment: 'docker', capabilities: {produceRepairs}}}));
  await page.route('**/api/v1/auth/web/session', route => route.fulfill({status: 200, json: {
    user: {id: '11111111-1111-1111-1111-111111111111', role: 'PM', displayName: 'PM kiểm thử'},
    mustChangePassword: false,
  }}));
  await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
  await page.route('**/api/v1/projects?*', route => route.fulfill({json: {items: [{
    projectId: project, projectCode: 'MOCK-REPAIR', name: 'Dự án sửa chữa kiểm thử', status: 'Active',
  }], nextCursor: null}}));
  await page.route('**/api/v1/projects/overviews?*', route => route.fulfill({json: []}));
  await page.route(`**/api/v1/projects/${project}/defects?*`, route => route.fulfill({json: {items: [{
    id: defect, projectId: project, roadSectionVersionId: routeVersion, defectTypeCode: 'POTHOLE', status: 'VERIFIED', version,
  }]}}));
  await page.route(`**/api/v1/projects/${project}/work-package`, route => route.fulfill({json: {
    projectId: project, status: 'ACTIVE', roadSections: [{roadSectionId: road, code: 'TẠ-01', name: roadName, currentVersionId: routeVersion}],
  }}));
  await page.route(`**/api/v1/projects/${project}/road-sections/${road}/versions/${routeVersion}/segment-sets?*`, route =>
    route.fulfill({json: {items: [{id: segmentSet, routeVersionId: routeVersion, status: 'PUBLISHED'}]}}));
}

async function fillPackageForm(page: import('@playwright/test').Page) {
  await page.getByRole('button', {name: 'Mở biểu mẫu tạo gói'}).click();
  await page.getByRole('combobox', {name: /^Khiếm khuyết/}).selectOption(defect);
  await page.getByRole('combobox', {name: /^Bộ đoạn công bố/}).selectOption(segmentSet);
  await page.getByLabel('Mốc đầu (m)').fill('123.125');
  await page.getByLabel('Mốc cuối (m)').fill('125.375');
  await page.getByLabel('Lệch đầu (m)').fill('0');
  await page.getByLabel('Lệch cuối (m)').fill('1');
  await page.getByLabel('Lý do tạo gói').fill('Xác minh khiếm khuyết tại hiện trường.');
}

test('PM đọc danh sách sửa chữa khi môi trường chỉ cho đọc', async ({page}) => {
  await mockPmSession(page, false);
  await page.route(`**/api/v1/projects/${project}/repair-packages?*`, route => route.fulfill({json: {items: [], nextCursor: null}}));
  await page.goto(`/#/pm/projects/${project}/repairs`);
  await expect(page.getByText('Dự án chưa có hạng mục sửa chữa.')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Mở biểu mẫu tạo gói'})).toHaveCount(0);
});

test('PM tạo gói và đề xuất NORMAL · hợp đồng mutation và layout 1280×800', async ({page}, info) => {
  await mockPmSession(page);
  const calls: Array<{path: string; headers: Record<string, string>; body: unknown}> = [];
  await page.route('**/api/v1/auth/web/csrf', route => route.fulfill({json: {requestToken: 'csrf-test'}}));
  let created = false;
  let submitted = false;
  await page.route(`**/api/v1/projects/${project}/repair-packages?*`, route => route.fulfill({json: {
    items: created ? [{id: pack, projectId: project, defectId: defect, allMandatoryResolved: false, version}] : [], nextCursor: null,
  }}));
  await page.route(`**/api/v1/projects/${project}/repair-packages/${pack}/items?*`, route => route.fulfill({json: {
    items: submitted ? [proposed] : [], nextCursor: null,
  }}));
  await page.route(`**/api/v1/projects/${project}/repair-packages/${pack}/items/${item}`, route =>
    route.fulfill({json: proposed}));
  await page.route(`**/api/v1/projects/${project}/repair-packages`, async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    calls.push({path: route.request().url(), headers: route.request().headers(), body: route.request().postDataJSON()});
    created = true;
    await route.fulfill({status: 201, json: {
      id: pack, projectId: project, defectId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      allMandatoryResolved: false, unresolvedMandatoryObligationIds: [obligation], items: [], version,
    }});
  });
  await page.route(`**/api/v1/projects/${project}/repair-packages/${pack}/items`, async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    calls.push({path: route.request().url(), headers: route.request().headers(), body: route.request().postDataJSON()});
    submitted = true;
    await route.fulfill({status: 201, headers: {etag: '"' + version + '"'}, json: proposed});
  });

  await page.goto(`/#/pm/projects/${project}/repairs`);
  const listUrl = page.url();
  const pageErrors: string[] = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') pageErrors.push(message.text()); });
  await expect(page.getByRole('heading', {name: 'Sửa chữa', exact: true})).toBeVisible();
  await fillPackageForm(page);
  await expect(page.getByText(roadName, {exact: true})).toBeVisible();
  await page.screenshot({path: info.outputPath('pm-repair-producing-open-1280x800.png')});
  await page.getByRole('button', {name: 'Tạo gói sửa chữa', exact: true}).click();
  await expect(page.getByText(/Đã tạo gói sửa chữa/)).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(calls[0].headers['x-csrf-token']).toBe('csrf-test');
  expect(calls[0].headers['idempotency-key']).toBeTruthy();
  expect(calls[0].headers['if-match']).toBe('"' + version + '"');
  expect(calls[0].body).toMatchObject({defectId: defect, defectVersion: version, obligations: [{
    kind: 'FORMAL_REPAIR', scope: {physicalRoadId: road, routeVersionId: routeVersion, segmentSetId: segmentSet,
      layoutRevisionId: null, fromMeters: 123.125, toMeters: 125.375},
  }]});

  await page.reload();
  await expect(page).toHaveURL(listUrl);
  await expect(page.getByLabel('Nghĩa vụ bắt buộc')).toBeEnabled();
  const option = page.getByLabel('Nghĩa vụ bắt buộc').locator('option').nth(1);
  await expect(option).toHaveText('Nghĩa vụ bắt buộc 1');
  await expect(page.locator('body')).not.toContainText(obligation);
  await page.getByLabel('Nghĩa vụ bắt buộc').selectOption(obligation);
  await page.getByLabel('Phương án sửa chữa').fill('Vá và gia cố mặt đường theo phạm vi đã xác minh.');
  await page.getByLabel('Phiên bản checklist').fill('checklist-2026.12');
  await page.getByLabel('Lý do đề xuất').fill('Đề xuất phương án thường.');
  await page.getByRole('button', {name: 'Đề xuất hạng mục', exact: true}).click();
  await expect(page.getByText(/Đã đề xuất hạng mục/)).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[1].headers['x-csrf-token']).toBe('csrf-test');
  expect(calls[1].headers['if-match']).toBe('"' + version + '"');
  expect(calls[1].body).toMatchObject({obligationId: obligation, mode: 'NORMAL'});
  const table = page.getByRole('table', {name: 'Hạng mục sửa chữa'});
  await expect(table.getByText('Chờ duyệt phương án')).toBeVisible();
  await expect(page.getByText('Dự án chưa có hạng mục sửa chữa.')).toHaveCount(0);

  const layout = await page.evaluate(() => ({
    width: innerWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    right: [...document.querySelectorAll<HTMLElement>('.pmRepairProducingForm')]
      .map(el => el.getBoundingClientRect().right - document.documentElement.clientWidth),
  }));
  expect(layout.width).toBe(1280);
  expect(layout.overflow).toBeLessThanOrEqual(1);
  expect(layout.right.every(value => value <= 1)).toBe(true);
  await page.screenshot({path: info.outputPath('pm-repair-producing-after-submit.png')});
  await table.getByRole('link', {name: 'Mở hạng mục'}).click();
  await expect(page.getByRole('heading', {name: 'Hạng mục sửa chữa', exact: true})).toBeVisible();
  await expect(page.getByText('Chờ duyệt phương án', {exact: true})).toBeVisible();
  await page.screenshot({path: info.outputPath('pm-repair-producing-detail.png')});
  await page.goBack();
  await expect(page).toHaveURL(listUrl);
  await expect(table.getByText('Chờ duyệt phương án')).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL(listUrl);
  await expect(table.getByText('Chờ duyệt phương án')).toBeVisible();
  await page.screenshot({path: info.outputPath('pm-repair-producing-after-back-reload.png')});
  expect(pageErrors).toEqual([]);
});

test('PM giữ form khi xung đột phiên bản · không lộ mã kỹ thuật', async ({page}) => {
  await mockPmSession(page);
  await page.route('**/api/v1/auth/web/csrf', route => route.fulfill({json: {requestToken: 'csrf-test'}}));
  let packageReads = 0;
  let itemAttempts = 0;
  const refreshedVersion = 'AAAAAAAAAAE=';
  await page.route(`**/api/v1/projects/${project}/repair-packages?*`, route => {
    packageReads += 1;
    return route.fulfill({json: packageReads === 1
      ? {items: [], nextCursor: null}
      : {items: [{id: pack, projectId: project, defectId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', allMandatoryResolved: false, version: refreshedVersion}], nextCursor: null}});
  });
  await page.route(`**/api/v1/projects/${project}/repair-packages/${pack}/items?*`, route => route.fulfill({json: {
    items: itemAttempts === 2 ? [proposed] : [], nextCursor: null,
  }}));
  await page.route(`**/api/v1/projects/${project}/repair-packages`, route => route.request().method() === 'POST'
    ? route.fulfill({status: 201, json: {id: pack, projectId: project, defectId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', allMandatoryResolved: false, unresolvedMandatoryObligationIds: [obligation], items: [], version}})
    : route.fallback());
  const itemVersions: string[] = [];
  await page.route(`**/api/v1/projects/${project}/repair-packages/${pack}/items`, route => {
    if (route.request().method() !== 'POST') return route.fallback();
    itemAttempts += 1;
    itemVersions.push(route.request().headers()['if-match'] ?? '');
    return itemAttempts === 1
      ? route.fulfill({status: 409, json: {code: 'concurrency_conflict'}})
      : route.fulfill({status: 201, json: proposed});
  });
  await page.goto(`/#/pm/projects/${project}/repairs`);
  await fillPackageForm(page);
  await page.getByRole('button', {name: 'Tạo gói sửa chữa', exact: true}).click();
  await expect(page.getByLabel('Nghĩa vụ bắt buộc')).toBeVisible();
  await page.getByLabel('Nghĩa vụ bắt buộc').selectOption(obligation);
  await page.getByLabel('Phương án sửa chữa').fill('Giữ nguyên nội dung để đối chiếu sau xung đột.');
  await page.getByLabel('Phiên bản checklist').fill('checklist-2026.12');
  await page.getByLabel('Lý do đề xuất').fill('Cần đối chiếu lại phiên bản.');
  await page.getByRole('button', {name: 'Đề xuất hạng mục', exact: true}).click();
  await expect(page.getByRole('alert')).toContainText('Hồ sơ vừa thay đổi');
  await expect(page.getByText(/Đã cập nhật phiên bản gói/)).toBeVisible();
  await expect(page.getByLabel('Phương án sửa chữa')).toHaveValue('Giữ nguyên nội dung để đối chiếu sau xung đột.');
  await expect(page.getByLabel('Lý do đề xuất')).toHaveValue('Cần đối chiếu lại phiên bản.');
  await expect(page.locator('body')).not.toContainText('concurrency_conflict');
  await page.screenshot({path: test.info().outputPath('pm-repair-producing-conflict-1280x800.png')});
  await page.getByRole('button', {name: 'Đề xuất hạng mục', exact: true}).click();
  await expect(page.getByText(/Đã đề xuất hạng mục/)).toBeVisible();
  await expect(page.getByRole('table', {name: 'Hạng mục sửa chữa'}).getByText('Chờ duyệt phương án')).toBeVisible();
  await expect(page.getByText(/Đã cập nhật phiên bản gói/)).toHaveCount(0);
  await page.screenshot({path: test.info().outputPath('pm-repair-producing-retry-1280x800.png')});
  expect(packageReads).toBeGreaterThanOrEqual(2);
  expect(itemAttempts).toBe(2);
  expect(itemVersions).toEqual(['"' + version + '"', '"' + refreshedVersion + '"']);
});

test('PM gửi lại đúng lệnh khi mất phản hồi và khóa đề xuất khi thiếu quyền', async ({page}, info) => {
  await mockPmSession(page);
  await page.route('**/api/v1/auth/web/csrf', route => route.fulfill({json: {requestToken: 'csrf-test'}}));
  await page.route(`**/api/v1/projects/${project}/repair-packages?*`, route => route.fulfill({json: {items: []}}));
  const requests: Array<{key: string; body: string | null; version: string}> = [];
  await page.route(`**/api/v1/projects/${project}/repair-packages`, route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fallback();
    const headers = request.headers();
    requests.push({key: headers['idempotency-key'], body: request.postData(), version: headers['if-match']});
    return requests.length === 1 ? route.abort('failed') : route.fulfill({status: 201, json: {
      id: pack, projectId: project, defectId: defect, allMandatoryResolved: false,
      unresolvedMandatoryObligationIds: [obligation], items: [], version,
    }});
  });
  await page.route(`**/api/v1/projects/${project}/repair-packages/${pack}/items`, route =>
    route.fulfill({status: 403, json: {code: 'access_forbidden'}}));
  await page.goto(`/#/pm/projects/${project}/repairs`);
  await fillPackageForm(page);
  await page.getByRole('form', {name: 'Tạo gói sửa chữa'}).evaluate(form => {
    (form as HTMLFormElement).requestSubmit();
    (form as HTMLFormElement).requestSubmit();
  });
  const retry = page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'});
  await expect(retry).toBeVisible();
  expect(requests).toHaveLength(1);
  await expect(page.getByLabel('Lý do tạo gói')).toHaveValue('Xác minh khiếm khuyết tại hiện trường.');
  await retry.click();
  await expect(page.getByLabel('Nghĩa vụ bắt buộc')).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[0].key).toBeTruthy();
  expect(requests[1]).toEqual(requests[0]);
  await page.getByLabel('Nghĩa vụ bắt buộc').selectOption(obligation);
  await page.getByLabel('Phương án sửa chữa').fill('Vá và gia cố mặt đường.');
  await page.getByLabel('Phiên bản checklist').fill('checklist-2026.12');
  await page.getByLabel('Lý do đề xuất').fill('Đề xuất phương án thường.');
  const submit = page.getByRole('button', {name: 'Đề xuất hạng mục', exact: true});
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('Bạn không có quyền thực hiện thao tác này');
  await expect(submit).toBeDisabled();
  await expect(page.locator('body')).not.toContainText('access_forbidden');
  await page.screenshot({path: info.outputPath('pm-repair-producing-forbidden.png')});
});

test('PM phân biệt đang tải, lỗi và danh sách khiếm khuyết rỗng', async ({page}, info) => {
  await mockPmSession(page);
  await page.route(`**/api/v1/projects/${project}/repair-packages?*`, route => route.fulfill({json: {items: []}}));
  let finishLoading = () => {};
  const pending = new Promise<void>(resolve => {finishLoading = resolve;});
  let reads = 0;
  await page.route(`**/api/v1/projects/${project}/defects?*`, async route => {
    reads += 1;
    if (reads > 1) return route.fulfill({json: {items: []}});
    await pending;
    return route.fulfill({status: 500, json: {code: 'internal_server_error'}});
  });
  await page.goto(`/#/pm/projects/${project}/repairs`);
  await page.getByRole('button', {name: 'Mở biểu mẫu tạo gói'}).click();
  const form = page.getByRole('form', {name: 'Tạo gói sửa chữa'});
  const submit = form.getByRole('button', {name: 'Tạo gói sửa chữa', exact: true});
  await expect(form.getByText('Đang tải khiếm khuyết và tuyến…', {exact: true})).toBeVisible();
  await expect(submit).toBeDisabled();
  finishLoading();
  await expect(form.getByRole('alert')).toContainText('Chưa tải được dữ liệu');
  await expect(form).not.toContainText('internal_server_error');
  await form.getByRole('button', {name: 'Thử tải lại'}).click();
  await expect(form.getByText(/Chưa có khiếm khuyết mở/)).toBeVisible();
  await expect(submit).toBeDisabled();
  await page.screenshot({path: info.outputPath('pm-repair-producing-empty-after-retry.png')});
});
