import {expect, test} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';

const projectId = 'c48d9a93-2839-4d6c-9fe4-4b699608e465';
const taskId = '316c323d-2a1f-49c5-8e36-45bd60f31f56';
const operatorId = '72f84201-a001-4000-8000-000000000007';
const oldOperator = '72f84201-a001-4000-8000-000000000006';
const taskPath = '/api/v1/survey-tasks/' + taskId;
const membersPath = '/api/v1/projects/' + projectId + '/members';

test('Điều phối nhiệm vụ · đổi người, xung đột, mất phản hồi và khóa hủy khi thiếu quyền · API mô phỏng', async ({page}, testInfo) => {
  const account = (await demoAccounts()).find(row => row.key === 'pm-kenh-dong');
  if (!account) throw Error('Thiếu tài khoản PM kiểm thử.');
  const name = 'Nguyễn Thị Anh Thư – phụ trách khảo sát tuyến đường nối khu công nghiệp từ phía nam tới trung tâm';
  const scope = [{routeVersionId:'5619d0b6-b0c9-e45a-206e-8451e47133f9', segmentSetId:'6e9b54b8-3d86-8b70-9265-c829b440ed61',
    segmentIds:['749d40c0-064f-7826-0cbf-1611ea8c7432'], targetBand:'SURFACE'}];
  let task = {id:taskId, projectId, scope, operatorId:oldOperator, status:'NEW_ASSIGNED', version:'AAAAAAAAAAE=', surveyType:'AD_HOC'};
  let mode = 'conflict';
  const writes: {key?: string; version?: string; body: string | null}[] = [];
  await page.route('**/api/preview-config', async route => {
    const config = await (await route.fetch()).json();
    await route.fulfill({json:{...config, capabilities:{...config.capabilities, manageSurveyTask:true}}});
  });
  await page.route('**' + membersPath + '?*', route => route.fulfill({json:{items:[
    {userId:operatorId, membershipId:operatorId, displayName:name, role:'OPERATOR', status:'ACTIVE'},
    {userId:oldOperator, membershipId:oldOperator, displayName:'Người điều khiển cũ', role:'OPERATOR', status:'ACTIVE'},
  ]}}));
  await page.route('**' + taskPath, route => route.fulfill({json:task}));
  await page.route('**' + taskPath + '/datasets?*', route => route.fulfill({json:{items:[]}}));
  await page.route('**' + taskPath + '/work-package', route => route.fulfill({json:{task, geometryRefs:[],
    scopeVersion:task.version, schemaVersion:'anh01.survey-work.v1'}}));
  await page.route('**' + taskPath + '/reassign', route => {
    const request = route.request();
    writes.push({key:request.headers()['idempotency-key'], version:request.headers()['if-match'], body:request.postData()});
    if (mode === 'conflict') {
      task = {...task, version:'AAAAAAAAAAI='};
      return route.fulfill({status:412, json:{code:'concurrency_conflict'}});
    }
    if (mode === 'timeout') return route.abort('connectionreset');
    task = {...task, operatorId, status:'REASSIGNED', version:'AAAAAAAAAAM='};
    return route.fulfill({json:task});
  });
  await page.route('**' + taskPath + '/cancel', route => route.fulfill({status:403, json:{code:'access_forbidden'}}));
  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Đăng nhập'}).click();
  await page.locator('.pmWorkspace').waitFor();
  await page.goto('/#/pm/projects/' + projectId + '/surveys/tasks/' + taskId + '?tab=tasks');
  await page.getByRole('button',{name:'Đổi người điều khiển',exact:true}).click();
  const form = page.getByRole('form',{name:'Đổi người điều khiển'});
  const member = form.getByRole('combobox',{name:'Người điều khiển mới'});
  const submit = form.getByRole('button',{name:'Xác nhận đổi người'});
  await expect(submit).toBeDisabled();
  await member.selectOption(operatorId);
  await form.getByLabel('Lý do').fill('Đổi người trực để bảo đảm kịp thời hạn.');
  await form.getByLabel('Hạn nộp mới (Việt Nam)').fill('2026-12-22T09:00');
  await form.getByRole('checkbox').check();
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(/Hồ sơ vừa thay đổi/);
  await expect(member).toHaveValue(operatorId);
  await expect(form.getByLabel('Lý do')).toHaveValue('Đổi người trực để bảo đảm kịp thời hạn.');
  mode = 'timeout';
  await submit.click();
  await expect(form.getByRole('alert')).toHaveText(/Chưa xác minh được kết quả/);
  mode = 'saved';
  await form.getByRole('button',{name:'Gửi lại cùng yêu cầu'}).click();
  await expect(form.getByRole('status')).toHaveText('Đã đổi người điều khiển.');
  await expect(member).toHaveValue(operatorId);
  await expect(form.getByText(name,{exact:true}).last()).toBeVisible();
  await expect(page.getByText('anh01.survey-work.v1',{exact:true})).toHaveCount(0);
  expect(writes[0].version).toBe('"AAAAAAAAAAE="');
  expect(writes[1].version).toBe('"AAAAAAAAAAI="');
  expect(writes[2]).toEqual(writes[1]);
  expect(writes[0].key).not.toBe(writes[1].key);
  expect(await form.evaluate(el => [...el.querySelectorAll('label, select, input, textarea, button')]
    .every(node => node.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1) &&
    document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({path:testInfo.outputPath('1280-after-reassign.png')});
  await form.getByRole('button',{name:'Đóng'}).click();
  await page.reload();
  await expect(page.getByText('Đã luân chuyển',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Hủy nhiệm vụ',exact:true}).click();
  const cancel = page.getByRole('form',{name:'Hủy nhiệm vụ'});
  await cancel.getByLabel('Lý do').fill('Hủy vì không còn kế hoạch bay.');
  await cancel.getByRole('checkbox').check();
  await cancel.getByRole('button',{name:'Xác nhận hủy nhiệm vụ'}).click();
  await expect(cancel.getByRole('alert')).toHaveText(/Bạn không có quyền/);
  await expect(cancel.getByRole('button',{name:'Xác nhận hủy nhiệm vụ'})).toBeDisabled();
});
