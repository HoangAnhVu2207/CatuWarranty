import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';

test.use({viewport: {width: 1280, height: 800}});

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const task = '12800000-0000-4000-8000-000000000001';
const assignment = '12800000-0000-4000-8000-000000000002';
const crew = '12800000-0000-4000-8000-000000000003';
const routeVersionId = '12800000-0000-4000-8000-000000000004';
const segmentSetId = '12800000-0000-4000-8000-000000000005';
const segmentId = '12800000-0000-4000-8000-000000000006';
const road = '12800000-0000-4000-8000-000000000007';
const policy = '12800000-0000-4000-8000-000000000008';
const grantId = '12800000-0000-4000-8000-000000000009';
const root = '/api/v1/projects/' + project;
const field = root + '/field-inspection-tasks/' + task;
const grants = field + '/observation-grants';
const date = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
const localInput = (days: number) => date(days).slice(0, 16);

test('PM cấp quyền, gửi lại khi mất phản hồi rồi thu hồi qua version mới · API mô phỏng', async ({page}, info) => {
  await mockPmSession(page, project, {manageObservationGrants: true});
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**' + field, r => r.fulfill({json: {
    id: task, projectId: project, taskCode: 'FIELD-QXLN', status: 'InProgress',
    assignmentId: assignment, assignedToUserId: crew, routeVersionId, segmentSetId, dueAt: date(4),
  }}));
  const segment = {id: segmentId, sequence: 1, fromOffsetMeters: 0, toOffsetMeters: 110};
  await page.route('**' + field + '/geometry', r => r.fulfill({json: {taskId: task, projectId: project, segments: [segment]}}));
  await page.route('**' + root + '/geometry-package?*', r => r.fulfill({json: {
    projectId: project, route: {roadSectionId: road, routeVersionId, isCurrent: true},
    segmentSet: {id: segmentSetId, routeVersionId, status: 'PUBLISHED', segments: [segment]},
  }}));
  await page.route('**' + root + '/task-assignees?*', r => r.fulfill({json: [{
    taskId: task, assignmentId: assignment, userId: crew, displayName: 'Đội bảo trì mặt đường và công trình dọc tuyến Kênh Đông',
    current: true, assignedAt: date(-4),
  }]}));
  await page.route('**' + root + '/repair-policies?*', r => r.fulfill({json: {
    items: [{id: policy, applicable: true, revision: 3, defectTypeCode: 'POTHOLE'}],
  }}));
  await page.route('**' + root + '/repair-policies/revisions/' + policy, r => r.fulfill({json: {
    id: policy, projectId: project, measurements: [{code: 'DepressionDepth'}],
  }}));
  let grant: Record<string, unknown> | undefined;
  let getStatus = 403;
  const issued: {body: string | null; key?: string}[] = [];
  const revoked: {etag?: string; key?: string; body: unknown}[] = [];
  await page.route('**' + grants, async r => {
    if (r.request().method() === 'GET') {
      if (getStatus !== 200) return r.fulfill({status: getStatus, json: {code: 'access_forbidden'}});
      return r.fulfill({json: grant ? [grant] : []});
    }
    const h = r.request().headers();
    expect(h['x-csrf-token']).toBeTruthy();
    expect(h['if-match']).toBeUndefined();
    issued.push({body: r.request().postData(), key: h['idempotency-key']});
    if (issued.length === 1) return r.abort('connectionreset');
    grant = {...r.request().postDataJSON(), id: grantId, parentAssignmentId: assignment, crewId: crew, version: 'AAAAAAAAAAA=', defectTypeCode: 'POTHOLE'};
    await r.fulfill({status: 201, json: grant});
  });
  await page.route('**' + grants + '/' + grantId + '/revoke', async r => {
    revoked.push({body: r.request().postDataJSON(), etag: r.request().headers()['if-match'], key: r.request().headers()['idempotency-key']});
    if (revoked.length === 1) {
      grant = {...grant, version: 'AAAAAAAAAAE='};
      return r.fulfill({status: 412, json: {code: 'concurrency_conflict'}});
    }
    grant = {...grant, revokedAt: date(0)};
    await r.fulfill({json: grant});
  });

  await page.goto('/#/pm/projects/' + project + '/field/tasks/' + task);
  await page.getByRole('button', {name: 'Quyền xử lý nhanh', exact: true}).click();
  await expect(page.getByText('Bạn chưa được cấp quyền xem quyền xử lý nhanh')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Cấp quyền mới'})).toHaveCount(0);
  getStatus = 200;
  await page.reload();
  await page.getByRole('button', {name: 'Quyền xử lý nhanh', exact: true}).click();
  await expect(page.getByText('Chưa cấp quyền xử lý nhanh cho nhiệm vụ này.')).toBeVisible();
  await page.getByRole('button', {name: 'Cấp quyền mới'}).click();
  const section = page.getByRole('region', {name: 'Quyền xử lý nhanh'});
  const table = section.getByRole('table', {name: 'Các quyền xử lý nhanh'});
  await expect(section.getByText('Đội bảo trì mặt đường và công trình dọc tuyến Kênh Đông')).toBeVisible();
  await section.getByLabel('Chính sách đã công bố').selectOption(policy);
  await section.getByLabel('Đoạn tuyến').selectOption(segmentId);
  await section.getByLabel('Từ mốc (m)', {exact: true}).fill('10');
  await section.getByLabel('Đến mốc (m)').fill('100');
  await section.getByLabel('Từ độ lệch ngang (m)').fill('0');
  await section.getByLabel('Đến độ lệch ngang (m)').fill('3');
  await section.getByLabel('Bắt đầu hiệu lực').fill(localInput(-1));
  await section.getByLabel('Hết hiệu lực').fill(localInput(2));
  await section.getByLabel('Phương án xử lý').fill('Làm sạch và vá ổ gà trong phạm vi đã kiểm tra.');
  await section.getByRole('button', {name: 'Xác nhận cấp quyền'}).click();
  await section.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
  await expect(table.getByText('Đang hiệu lực', {exact: true})).toBeVisible();
  expect(issued).toHaveLength(2);
  expect(issued[0].key).toBeTruthy();
  expect(issued[0]).toEqual(issued[1]);
  expect(JSON.parse(issued[0].body ?? '{}')).toMatchObject({
    assignmentId: assignment, policyRevisionId: policy, segmentId,
    scope: {physicalRoadId: road, routeVersionId, segmentSetId, fromMeters: 10, toMeters: 100},
  });
  await expect(table.getByText('Đội bảo trì mặt đường và công trình dọc tuyến Kênh Đông')).toBeVisible();
  await expect(table.getByText('Đang hiệu lực', {exact: true})).toBeInViewport({ratio: 1});
  await expect(table.locator('[data-grant-status]').filter({hasText: 'Đang hiệu lực'})).toBeFocused();
  await page.screenshot({path: info.outputPath('1280-after-grant.png')});
  await section.getByRole('button', {name: 'Thu hồi', exact: true}).click();
  await section.getByLabel('Lý do thu hồi').fill('Điều chỉnh phạm vi sau khi kiểm tra.');
  await section.getByRole('button', {name: 'Xác nhận thu hồi'}).click();
  await expect(section.getByText(/vừa thay đổi/)).toBeVisible();
  await expect(section.getByLabel('Lý do thu hồi')).toHaveValue('Điều chỉnh phạm vi sau khi kiểm tra.');
  await section.getByRole('button', {name: 'Xác nhận thu hồi'}).click();
  await expect(table.getByText('Đã thu hồi', {exact: true})).toBeVisible();
  expect(revoked.map(r => r.etag)).toEqual(['"AAAAAAAAAAA="', '"AAAAAAAAAAE="']);
  expect(revoked[0].key).not.toBe(revoked[1].key);
  expect(revoked[0].body).toEqual(revoked[1].body);
  await expect(table.getByText('Đã thu hồi', {exact: true})).toBeInViewport({ratio: 1});
  await expect(table.locator('[data-grant-status]').filter({hasText: 'Đã thu hồi'})).toBeFocused();
  await page.screenshot({path: info.outputPath('1280-after-revoke.png')});
  expect(await page.evaluate(() => ({
    width: innerWidth, height: innerHeight, scale: visualViewport?.scale,
    overflow: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
  }))).toEqual({width: 1280, height: 800, scale: 1, overflow: 0});
  expect(errors).toEqual([]);
});
