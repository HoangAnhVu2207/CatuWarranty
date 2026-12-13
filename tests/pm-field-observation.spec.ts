import {test, expect} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';

test.use({viewport: {width: 1280, height: 800}});

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const id = '12800000-0000-4000-8000-000000000011';
const later = '12800000-0000-4000-8000-000000000012';
const parentTaskId = '12800000-0000-4000-8000-000000000013';
const root = '/api/v1/projects/' + project + '/field-observations';
const createdAt = '2026-12-06T02:00:00Z';
const defectId = '12800000-0000-4000-8000-000000000021';
const decisions = [
  {decision: 'REQUEST_SUPPLEMENT', state: 'SUPPLEMENT_REQUIRED', reason: 'Thêm ảnh mép đường', label: 'Chờ bổ sung'},
  {decision: 'KEEP_NEW', state: 'KEEP_NEW', reason: 'Hồ sơ có đủ bằng chứng về lỗi mới', label: 'Đã ghi nhận lỗi mới'},
  {decision: 'LINK_EXISTING', state: 'LINK_EXISTING', reason: 'Đã đối chiếu với lỗi ở cùng vị trí', label: 'Đã liên kết lỗi'},
  {decision: 'REJECT', state: 'REJECT', reason: 'Hồ sơ trùng với phản ánh đã xử lý', label: 'Đã từ chối'},
];

test.describe('Lỗi phát sinh · Ảnh trước sửa', () => {
  test('giữ lý do và gửi yêu cầu bổ sung sau khi máy chủ từ chối ghi nhận lỗi', async ({page}, info) => {
    await mockPmSession(page, project, {reviewFieldObservations: true});

    const resource = `${root}/${id}`;
    const row = {id, projectId: project, parentTaskId, state: 'PENDING_PM', createdAt, version: 'AAAAAAAAAAA=',
      history: [], reasonCodes: [], defectId: null};
    const writes: Array<{key: string; decision: string}> = [];
    const reason = 'Vui lòng gửi thêm ảnh trước sửa từ mép phải của đoạn đường.';
    let reads = 0;
    await page.route(`**${resource}`, route => {
      reads++;
      return route.fulfill({json: row});
    });
    await page.route(`**${resource}/decisions`, route => {
      const request = route.request();
      const {decision} = request.postDataJSON();
      const headers = request.headers();
      expect(request.postDataJSON()).toMatchObject({reason});
      expect(headers['if-match']).toBe('"AAAAAAAAAAA="');
      expect(headers['x-csrf-token']).toBe('fixture-csrf');
      expect(headers['idempotency-key']).toBeTruthy();
      writes.push({key: headers['idempotency-key'], decision});
      if (decision === 'KEEP_NEW') {
        return route.fulfill({status: 409, json: {code: 'field_observation_before_photo_required'}});
      }
      row.state = 'SUPPLEMENT_REQUIRED';
      return route.fulfill({status: 201, json: row});
    });

    await page.goto(`/#/pm/projects/${project}/field/observations/${id}`);
    const select = page.getByLabel('Quyết định của PM');
    const note = page.getByLabel('Lý do quyết định');
    const submit = page.getByRole('button', {name: 'Xác nhận quyết định'});
    await select.selectOption('KEEP_NEW');
    await note.fill(reason);
    await submit.click();
    const missingPhoto = page.getByRole('alert').filter({hasText: 'Chưa có ảnh trước sửa đã được xác minh.'});
    await expect(missingPhoto).toBeVisible();
    await expect(note).toHaveValue(reason);
    await expect(select).toBeEnabled();
    expect(reads).toBe(1);
    expect(await page.evaluate(() => [innerWidth, innerHeight, visualViewport?.scale])).toEqual([1280, 800, 1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({path: info.outputPath('1280-after-missing-before-photo.png')});

    await select.selectOption('REQUEST_SUPPLEMENT');
    await expect(missingPhoto).toHaveCount(0);
    await expect(note).toHaveValue(reason);
    await submit.click();
    await expect(page.getByText('Đã lưu quyết định.')).toBeVisible();
    await expect(page.getByText('Chờ bổ sung', {exact: true})).toBeVisible();
    expect(writes.map(write => write.decision)).toEqual(['KEEP_NEW', 'REQUEST_SUPPLEMENT']);
    expect(writes[1].key).not.toBe(writes[0].key);
    await expect.poll(() => reads).toBeGreaterThan(1);
    await page.screenshot({path: info.outputPath('1280-after-request-supplement.png')});
    await page.reload();
    await expect(page.getByText('Chờ bổ sung', {exact: true})).toBeVisible();
    await expect(select).toHaveCount(0);
  });
});

for (const {decision, state: decidedState, reason, label} of decisions) {
  test('Lỗi phát sinh · ' + label + ' · Chrome 1280 · API mô phỏng', async ({page}, info) => {
    await mockPmSession(page, project, {reviewFieldObservations: true});
    const row = {id, parentTaskId, state: 'PENDING_PM', createdAt, version: 'AAAAAAAAAAA='};
    const history = [{id: later, kind: 'SUBMISSION', recordedAt: createdAt, reasonCodes: [], payload: {
      description: 'Ổ gà tại mép phải và cần kiểm tra thêm ảnh mặt đường cạnh đoạn chắn.',
      severity: 3, defectTypeCode: 'POTHOLE', observedAt: createdAt, locationProof: {observedChainageMeters: 166},
    }}];
    let state = row.state;
    const resultingDefect = decision === 'LINK_EXISTING' || decision === 'KEEP_NEW' ? defectId : null;
    const detail = () => ({...row, id: later, projectId: project, history, state, reasonCodes: [],
      defectId: state === row.state ? null : resultingDefect});
    const defects = '/api/v1/projects/' + project + '/defects';
    await page.route('**' + defects + '?*', r => r.fulfill({json: {items: [{id: defectId, status: 'OPEN', defectTypeCode: 'POTHOLE'}]}}));
    await page.route('**' + defects + '/' + defectId + '/sources?*', r => r.fulfill({json: {
      items: [{sourceId: later, sourceKind: 'FIELD_OBSERVATION'}],
    }}));
    const requests: URLSearchParams[] = [];
    await page.route('**' + root + '?*', async r => {
      const query = new URL(r.request().url()).searchParams;
      requests.push(query);
      const items = query.has('afterId') ? [{...row, id: later}] : [row];
      await r.fulfill({json: {items, nextAfterId: query.has('afterId') ? null : id}});
    });
    await page.route('**' + root + '/' + later, r => r.fulfill({json: detail()}));
    await page.route('**' + root + '/' + later + '/decisions', async r => {
      const request = r.request();
      expect(request.headers()['if-match']).toBe('"AAAAAAAAAAA="');
      expect(request.headers()['idempotency-key']).toBeTruthy();
      expect(request.headers()['x-csrf-token']).toBeTruthy();
      expect(request.postDataJSON()).toMatchObject({decision, reason, defectId: decision === 'LINK_EXISTING' ? defectId : null});
      state = decidedState;
      await r.fulfill({status: 201, json: detail()});
    });
    await page.goto('/#/pm/projects/' + project + '/field');
    await page.getByRole('tab', {name: 'Lỗi phát sinh'}).click();
    await expect(page.getByLabel('Lọc trạng thái lỗi phát sinh')).toHaveValue('PENDING_PM');
    await expect(page.getByRole('table', {name: 'Danh sách lỗi phát sinh'})).toBeVisible();
    await page.screenshot({path: info.outputPath('1280-after-observation-tab.png')});
    await page.getByLabel('Lọc trạng thái lỗi phát sinh').selectOption('');
    await page.getByRole('button', {name: 'Trang sau'}).click();
    await expect.poll(() => requests.at(-1)?.get('afterId')).toBe(id);
    const table = page.getByRole('table', {name: 'Danh sách lỗi phát sinh'});
    await table.getByRole('link', {name: 'Mở hồ sơ'}).click();
    await expect(page.getByText('Ổ gà tại mép phải và cần kiểm tra thêm ảnh mặt đường cạnh đoạn chắn.')).toBeVisible();
    await page.screenshot({path: info.outputPath('1280-after-observation-detail.png')});
    await page.getByLabel('Quyết định của PM').selectOption(decision);
    if (decision === 'LINK_EXISTING') await page.getByRole('combobox', {name: 'Lỗi trong dự án', exact: true}).selectOption(defectId);
    await page.getByLabel('Lý do quyết định').fill(reason);
    await page.getByRole('button', {name: 'Xác nhận quyết định'}).click();
    await expect(page.getByRole('main').getByText(label, {exact: true})).toBeVisible();
    if (resultingDefect) await expect(page.getByText('Hồ sơ xuất hiện trong danh sách nguồn của lỗi.')).toBeVisible();
    await page.screenshot({path: info.outputPath('1280-after-observation-decision.png')});
    await page.goBack();
    await expect(page.getByLabel('Lọc trạng thái lỗi phát sinh')).toHaveValue('');
    await page.reload();
    await expect(page.getByLabel('Lọc trạng thái lỗi phát sinh')).toHaveValue('');
    expect(await page.evaluate(() => [innerWidth, innerHeight, visualViewport?.scale])).toEqual([1280, 800, 1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  });
}
