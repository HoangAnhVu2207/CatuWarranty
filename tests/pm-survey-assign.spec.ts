import {expect, test} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';

const projectId = 'c48d9a93-2839-4d6c-9fe4-4b699608e465';
const planId = '34f0d460-6ed6-4f12-89c5-059b2dd7ff13';
const occurrenceId = '6e9b54b8-3d86-8b70-9265-c829b440ed61';
const operatorId = '72f84201-a001-4000-8000-000000000006';
const taskId = '316c323d-2a1f-49c5-8e36-45bd60f31f56';
const planPath = '/api/v1/survey-plans/' + planId;
const project = '/api/v1/projects/' + projectId;
const survey = '/#/pm/projects/' + projectId + '/surveys';
const operatorName = 'Nguyễn Thị Anh Thư – phụ trách điều khiển khu vực tuyến đường nối từ phía nam tới trung tâm thành phố';

test('Giao lượt khảo sát · tải, lỗi, rỗng, quyền, xung đột và gửi lại đúng yêu cầu · API mô phỏng', async ({page}, testInfo) => {
  const account = (await demoAccounts()).find(row => row.key === 'pm-kenh-dong');
  if (!account) throw Error('Thiếu tài khoản PM kiểm thử.');
  const scope = [{routeVersionId:'5619d0b6-b0c9-e45a-206e-8451e47133f9',
    segmentSetId:'6e9b54b8-3d86-8b70-9265-c829b440ed61',
    segmentIds:['749d40c0-064f-7826-0cbf-1611ea8c7432'], targetBand:'SURFACE'}];
  const task = {id:taskId, projectId, scope, operatorId, status:'NEW_ASSIGNED', version:'AAAAAAAAAAM=',
    dueAt:'2026-12-20T02:00:00.000Z', surveyType:'BASELINE'};
  const plan = {id:planId, projectId, scope, version:'AAAAAAAAAAE=', status:'PLANNED', surveyType:'BASELINE',
    plannedAt:'2026-12-10T01:00:00Z'};
  const occurrence = {id:occurrenceId, version:'AAAAAAAAAAI=', status:'PLANNED',
    plannedStartAt:'2026-12-10T01:00:00Z', plannedEndAt:'2026-12-10T02:00:00Z', surveyPlanId:planId};
  let members = 'loading';
  let writeMode = 'conflict';
  let saved = false;
  let release = () => {};
  const waiting = new Promise<void>(resolve => {release = resolve;});
  const writes: {key?: string; body: string | null}[] = [];
  await page.route('**/api/preview-config', async route => {
    const response = await route.fetch();
    const config = await response.json();
    await route.fulfill({json: {...config, capabilities: {...config.capabilities, assignSurveyTask: true}}});
  });
  await page.route('**' + planPath, route => route.fulfill({json: {...plan,
    status: saved ? 'IN_PROGRESS' : 'PLANNED', occurrences: [{...occurrence, status: saved ? 'IN_PROGRESS' : 'PLANNED'}]}}));
  await page.route('**' + project + '/members?role=OPERATOR&*', async route => {
    if (members === 'loading') {
      await waiting;
      return route.fulfill({status:503, json:{code:'internal_error'}});
    }
    if (members === 'denied') return route.fulfill({status:403, json:{code:'access_forbidden'}});
    return route.fulfill({json:{items: members === 'empty' ? [] : [{
      userId:operatorId, displayName:operatorName, membershipId:operatorId, role:'OPERATOR', status:'ACTIVE',
    }]}});
  });
  await page.route('**/api/v1/survey-tasks/' + taskId + '**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({json:path.endsWith('/work-package') ? {task, geometryRefs:[]} : path.endsWith('/datasets') ? {items:[]} : task});
  });
  await page.route('**' + project + '/survey-tasks', route => {
    const request = route.request();
    writes.push({key:request.headers()['idempotency-key'], body:request.postData()});
    expect(request.headers()['if-match']).toBeUndefined();
    expect(request.postDataJSON()).toMatchObject({planId, occurrenceId, scope, operatorId, surveyType:'BASELINE'});
    if (writeMode === 'conflict') return route.fulfill({status:409, json:{code:'survey_plan_state_conflict'}});
    if (writeMode === 'interrupted') return route.abort('connectionreset');
    saved = true;
    return route.fulfill({status:201, json:task});
  });

  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact:true}).fill(account.password);
  await page.getByRole('button', {name:'Đăng nhập'}).click();
  await page.locator('.pmWorkspace').waitFor();
  await page.goto(survey + '/plans/' + planId + '?tab=plans');
  await page.getByRole('link',{name:'Xem lượt'}).click();
  const trigger = page.getByRole('button',{name:'Giao nhiệm vụ cho lượt này',exact:true});
  const form = page.getByRole('form',{name:'Giao nhiệm vụ cho lượt này'});
  const retry = form.getByRole('button',{name:'Thử tải lại', exact:true});
  const submit = form.getByRole('button',{name:'Xác nhận giao nhiệm vụ'});
  const close = form.getByRole('button',{name:'Hủy',exact:true});
  await trigger.click();
  try {
    await expect(form.getByText('Đang tải người điều khiển của dự án…')).toBeVisible();
  } finally {
    release();
  }
  await expect(retry).toBeVisible();
  members = 'empty';
  await retry.click();
  await expect(form.getByText('Chưa có người điều khiển đủ điều kiện trong dự án.')).toBeVisible();
  await expect(submit).toBeDisabled();
  members = 'denied';
  await close.click();
  await trigger.click();
  await expect(form.getByText('Bạn chưa được cấp quyền xem hồ sơ này')).toBeVisible();
  await expect(submit).toBeDisabled();
  members = 'available';
  await close.click();
  await trigger.click();
  const member = form.getByRole('combobox',{name:'Người điều khiển'});
  const due = form.getByLabel('Hạn nộp (Việt Nam)');
  await member.selectOption(operatorId);
  await due.fill('2026-12-20T09:00');
  await expect(form.getByText(operatorName,{exact:true}).last()).toBeVisible();
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(/Hồ sơ vừa thay đổi/);
  await expect(member).toHaveValue(operatorId);
  await expect(due).toHaveValue('2026-12-20T09:00');
  writeMode = 'interrupted';
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(/Chưa xác minh được kết quả/);
  writeMode = 'saved';
  await form.getByRole('button',{name:'Gửi lại cùng yêu cầu'}).click();
  const result = form.getByRole('link',{name:'Mở nhiệm vụ vừa giao'});
  await expect(result).toBeVisible();
  expect(writes).toHaveLength(3);
  expect(writes[2]).toEqual(writes[1]);
  expect(writes[0].key).not.toBe(writes[1].key);
  expect(await form.evaluate(el => Array.from(el.querySelectorAll('label,select,input,button')).every(node =>
    node.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1) &&
    document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('1280-after-assign-verified.png')});
  await result.click();
  await expect(page.getByRole('heading',{name:'Thông tin nhiệm vụ'})).toBeVisible();
  await page.reload();
  await expect(page.getByText('Đã giao',{exact:true})).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading',{name:'Thông tin lượt bay'})).toBeVisible();
  await expect(trigger).toHaveCount(0);
});
