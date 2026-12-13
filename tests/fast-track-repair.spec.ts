import {expect, test, type Page, type Route} from '@playwright/test';

const project = 'a1c12858-5323-4f6c-9368-fc6ec51b8e40';
const packet = '861ba4db-4153-4ed4-b911-adeb54a9d641';
const fast = 'eb486794-4ec0-4230-aba6-c130e4d5b6d5';
const normal = 'd13760f7-9546-4d33-b3ee-934f9dfb33a4';
const binding = 'ad2ddbc5-bf49-449c-b6a2-ba336fd653be';
const firstDecision = '4a6e8978-85d7-4636-b032-8d0c8616bba8';
const latestDecision = '110129fd-dba5-4483-8ae2-f28686e85b0e';
const correction = 'af897ff0-558b-4721-acab-c4262bcf3981';
const version = 'AAAAAAAAAAE=';
const newVersion = 'AAAAAAAAAAI=';
const timestamp = '2026-12-02T04:30:00Z';
const root = '/api/v1/projects/' + project + '/repair-packages';
const itemsPath = root + '/' + packet + '/items';
const pathFor = (id: string) => itemsPath + '/' + id;
const view = (id?: string) => '/#/' + project + '/repairs' + (id ? '/' + packet + '/' + id : '');
const json = (route: Route, value: unknown, status = 200) => route.fulfill({status, json: value});

function item(id: string, state: string, details: {version?: string; effectiveDecisionId?: string} = {}) {
  const mode = id === fast ? 'FastTrack' : 'Normal';
  return {
    id, projectId: project, mode, state, version, defectId: packet,
    currentBinding: state === 'ReadyToAssign' ? null : {id: binding},
    repairPlan: 'Hồ sơ ' + (id === fast ? 'Fast Track' : 'Normal'), ...details,
  };
}

function decision(id: string, result: string, role: string, details = {}) {
  return {id, result, role, reason: 'Biên bản kiểm tra đã lưu', at: timestamp, ...details};
}

function eligible(reasons: string[] = [], sourceMapping = 'CONFIRMED') {
  return {
    itemId: fast, bindingId: binding, eligible: reasons.length === 0,
    activation: reasons.length ? 'INELIGIBLE' : 'ELIGIBLE', sourceMapping,
    policyState: 'CONFIGURED', originalVerifiedStart: timestamp, executionExpiresAt: '2026-12-02T05:30:00Z',
    missingReasons: reasons, version: 'h4-eligibility-v1-' + 'a'.repeat(64),
  };
}

for (const [width, height] of [[1280, 800], [1440, 900]]) {
  test(`Cấp bách ở ${width}: kiểm tra điều kiện và quyền xem phân công`, async ({page}) => {
    await page.setViewportSize({width, height});
    let state = 'ReadyToAssign';
    let eligibilityStatus = 409;
    let eligibilityReads = 0;
    let assignmentReads = 0;
    let directoryReads = 0;
    const correlationId = 'f50333b6-dced-4b76-a7c4-a2819dfe4ce1';
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/preview-config') return json(route, {
        environment: 'docker', capabilities: {manageNotificationSupervisor: true, manageUrgentDuties: true},
      });
      if (path === '/api/v1/auth/web/session') return json(route, {
        user: {id: firstDecision, displayName: 'Giám sát thử nghiệm', role: 'SUPERVISOR'},
      });
      if (path === '/api/v1/projects') return json(route, {items: [{projectId: project, name: 'Đường Kênh Đông'}]});
      if (path === '/api/v1/users') {
        directoryReads++;
        return json(route, {items: [{id: firstDecision, displayName: 'Giám sát thử nghiệm'}]});
      }
      if (path.endsWith('/receiving-requests')) return json(route, {items: [{
        id: correction, kind: 'CrewSupplement', responsibleRole: 'RepairCrew', responsibleActorId: latestDecision,
      }]});
      if (path === root) return json(route, {items: [{id: packet}]});
      if (path === itemsPath) return json(route, {items: [item(fast, state)]});
      if (path === pathFor(fast) + '/eligibility') {
        eligibilityReads++;
        if (eligibilityStatus === 200) return json(route, eligible());
        return json(route, {
          code: eligibilityStatus === 409 ? 'repair_binding_not_current' : 'access_forbidden', correlationId,
        }, eligibilityStatus);
      }
      if (path === pathFor(fast) + '/notification-supervisor') {
        assignmentReads++;
        return json(route, {code: 'access_forbidden', correlationId}, 403);
      }
      await json(route, {items: []});
    });

    await page.goto('/#/' + project + '/urgent');
    const card = page.locator('.urgentItemCard').first();
    await card.getByRole('button', {name: 'Kiểm tra điều kiện'}).click();
    await expect(card.getByText(/Chưa có phân công đội sửa chữa hiện hành/)).toBeVisible();
    expect(eligibilityReads).toBe(0);
    await card.getByRole('button', {name: 'Giám sát cảnh báo'}).click();
    await expect(card.getByText(/Quản lý dự án phụ trách phân công/)).toBeVisible();
    await expect(card.getByRole('combobox')).toHaveCount(0);
    await expect(card.getByRole('button', {name: 'Cập nhật phân công'})).toHaveCount(0);
    expect(assignmentReads).toBe(0);

    state = 'Assigned';
    await page.reload();
    await card.getByRole('button', {name: 'Kiểm tra điều kiện'}).click();
    await expect(card.getByText(/Chưa có phân công đội sửa chữa hiện hành/)).toBeVisible();
    expect(eligibilityReads).toBe(1);
    eligibilityStatus = 403;
    await card.getByRole('button', {name: 'Kiểm tra điều kiện'}).click();
    await expect(card.getByText(/Bạn không có quyền thực hiện thao tác này/)).toBeVisible();
    await expect(card).not.toContainText(/HTTP [45]\d\d|repair_binding_not_current|access_forbidden/);
    await expect(card).not.toContainText(correlationId);

    eligibilityStatus = 200;
    await card.getByRole('button', {name: 'Kiểm tra điều kiện'}).click();
    await expect(card.getByText('Đủ điều kiện xử lý cấp bách', {exact: true})).toBeVisible();
    await expect(card.getByText('Hạn thi công:')).toBeVisible();
    expect(eligibilityReads).toBe(3);

    await page.getByRole('tab', {name: /Chờ tiếp nhận/}).click();
    await expect(card.getByText(/Yêu cầu này do Đội sửa chữa tiếp nhận/)).toBeVisible();
    await expect(card.getByRole('button', {name: /Xác nhận tiếp nhận|Chỉ định xử lý/})).toHaveCount(0);
    await expect(card.getByRole('combobox')).toHaveCount(0);
    expect(directoryReads).toBe(0);
  });
}

async function mockRepairs(page: Page, handler: (route: Route, pathname: string) => Promise<void>, writable = true) {
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/preview-config') return json(route, {
      environment: writable ? 'docker' : 'ubuntu',
      capabilities: {approveRepair: writable, confirmRepair: writable, correctRepair: writable},
    });
    if (path === '/api/v1/auth/web/session') return json(route, {
      user: {id: firstDecision, displayName: 'Giám sát thử nghiệm', role: 'SUPERVISOR'},
    });
    if (path === '/api/v1/auth/web/csrf') return json(route, {requestToken: 'repair-csrf'});
    if (path === '/api/v1/projects') return json(route, {items: [{projectId: project, name: 'Dự án thử nghiệm'}]});
    if (path.endsWith('/field-inspection-tasks')) return json(route, {items: []});
    await handler(route, path);
  });
}

test('Fast Track xuất hiện ở hàng đợi và Supervisor thấy đúng chặng tại 390 px', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const stateLabels = {
    ReadyToAssign: 'Chờ phân công đội sửa chữa',
    Assigned: 'Đã giao đội sửa chữa',
    InProgress: 'Đang sửa chữa',
    Submitted: 'Chờ quản lý dự án xem báo cáo',
    Reviewed: 'Chờ quản lý dự án xác nhận hoàn tất',
    Confirmed: 'Đã xác nhận hoàn tất',
    CorrectionRequired: 'Cần chỉnh hồ sơ',
    Cancelled: 'Đã hủy',
  };
  let state = 'ReadyToAssign';
  const writes: string[] = [];
  await mockRepairs(page, async (route, path) => {
    if (route.request().method() !== 'GET') writes.push(path);
    if (path === root) return json(route, {items: [{id: packet}]});
    if (path === itemsPath) return json(route, {items: [item(fast, state), item(normal, 'Reviewed')]});
    if (path === pathFor(fast)) return json(route, item(fast, state, {effectiveDecisionId: latestDecision}));
    if (path === pathFor(fast) + '/history') return json(route, {
      attempts: [],
      decisions: state === 'Confirmed' ? [decision(latestDecision, 'CONFIRMED', 'PROJECT_MANAGER')] : [],
    });
    if (path === pathFor(fast) + '/eligibility') {
      return state === 'ReadyToAssign' ? json(route, {code: 'repair_binding_not_current'}, 409) : json(route, eligible());
    }
    await json(route, {code: 'not_found'}, 404);
  });

  await page.goto(view());
  const normalRow = page.getByRole('article').filter({has: page.getByRole('heading', {name: 'Hồ sơ Normal'})});
  const fastRow = page.getByRole('article').filter({has: page.getByRole('heading', {name: 'Hồ sơ Fast Track'})});
  await expect(normalRow).toBeVisible();
  await expect(fastRow.getByText('Fast Track', {exact: true})).toBeVisible();
  await fastRow.getByRole('link', {name: 'Mở hồ sơ'}).click();
  await expect(page.getByTestId('repair-state')).toHaveText(stateLabels.ReadyToAssign);
  await expect(page.getByText('Chưa có phân công đang hiệu lực để kiểm tra điều kiện Fast Track.')).toBeVisible();

  for (const [value, label] of Object.entries(stateLabels).slice(1)) {
    state = value;
    await page.reload();
    await expect(page.getByTestId('repair-state')).toHaveText(label);
    await expect(page.getByRole('heading', {name: 'Điều kiện Fast Track'})).toBeVisible();
    await expect(page.getByRole('button', {name: /Duyệt phương án|Xác nhận hoàn tất sửa chữa|Gửi yêu cầu chỉnh/})).toHaveCount(0);
    await expect(page.getByText('Yêu cầu chỉnh hồ sơ', {exact: true})).toHaveCount(0);
    if (state === 'Confirmed') {
      await page.getByText('Lịch sử quyết định (1)').click();
      await expect(page.getByText('Quyết định hiện hành')).toBeVisible();
      await expect(page.getByText('Biên bản kiểm tra đã lưu')).toBeVisible();
    }
  }
  expect(writes).toEqual([]);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('Fast Track phân biệt hồ sơ mô phỏng, hết thời hạn và lỗi nguồn', async ({page}) => {
  let eligibilityStatus = 200;
  let response = eligible(['TEST_ONLY_SOURCE_NOT_EXECUTABLE', 'TEST_ONLY_MAPPING', 'EXECUTION_WINDOW_EXPIRED'], 'TEST_ONLY_MAPPING');
  await mockRepairs(page, async (route, path) => {
    if (path === pathFor(fast)) return json(route, item(fast, 'InProgress'));
    if (path === pathFor(fast) + '/history') return json(route, {attempts: [], decisions: []});
    if (path === pathFor(fast) + '/eligibility') {
      if (eligibilityStatus === 403) return json(route, {code: 'access_forbidden'}, 403);
      if (eligibilityStatus === 404) return json(route, {code: 'not_found'}, 404);
      return json(route, response);
    }
    await json(route, {code: 'not_found'}, 404);
  });
  await page.goto(view(fast));
  await expect(page.getByText('Chưa đủ điều kiện thực hiện')).toBeVisible();
  await expect(page.getByText('Hồ sơ bàn giao mô phỏng')).toBeVisible();
  await expect(page.getByText('Nguồn mô phỏng chỉ dùng để kiểm thử.')).toBeVisible();
  await expect(page.getByText('Đã hết thời hạn thực hiện tính từ lần bắt đầu được xác minh.')).toBeVisible();

  response = eligible();
  await page.reload();
  await expect(page.getByText('Đủ điều kiện thực hiện', {exact: true})).toBeVisible();
  await expect(page.getByText('Đã đối chiếu hồ sơ bàn giao')).toBeVisible();
  await expect(page.getByText('Hạn thực hiện')).toBeVisible();

  eligibilityStatus = 403;
  await page.reload();
  await expect(page.getByText('Bạn chưa được cấp quyền xem hồ sơ này')).toBeVisible();
  eligibilityStatus = 404;
  await page.reload();
  await expect(page.getByText('Không tìm thấy hồ sơ')).toBeVisible();
});

test('Yêu cầu chỉnh Normal chỉ gửi lại theo phiên bản và quyết định đã tải lại', async ({page}) => {
  let current = item(normal, 'Reviewed');
  let history: ReturnType<typeof decision>[] = [];
  const submissions: {headers: Record<string, string>; body: unknown}[] = [];
  await mockRepairs(page, async (route, path) => {
    if (path === pathFor(normal)) return json(route, current);
    if (path === pathFor(normal) + '/history') return json(route, {attempts: [], decisions: history});
    if (path === pathFor(normal) + '/corrections' && route.request().method() === 'POST') {
      submissions.push({headers: route.request().headers(), body: route.request().postDataJSON()});
      if (submissions.length === 1) {
        current = item(normal, 'Confirmed', {version: newVersion, effectiveDecisionId: latestDecision});
        history.push(decision(latestDecision, 'CONFIRMED', 'SUPERVISOR'));
        return json(route, {code: 'concurrency_conflict'}, 409);
      }
      current = item(normal, 'CorrectionRequired', {version: 'AAAAAAAAAAM=', effectiveDecisionId: correction});
      history.push(decision(correction, 'UNREPAIRED', 'SUPERVISOR', {
        supersedesDecisionId: latestDecision, basis: {text: 'Đo lại rãnh thoát nước', evidence: []},
      }));
      return json(route, {id: correction, itemId: normal, supersedesDecisionId: latestDecision, itemState: 'CorrectionRequired'}, 201);
    }
    await json(route, {code: 'not_found'}, 404);
  });
  await page.goto(view(normal));
  await expect(page.getByRole('button', {name: 'Xác nhận hoàn tất sửa chữa'})).toBeVisible();
  await expect(page.getByText('Yêu cầu chỉnh hồ sơ', {exact: true})).toHaveCount(0);

  current = item(normal, 'Confirmed', {effectiveDecisionId: firstDecision});
  history = [decision(firstDecision, 'CONFIRMED', 'SUPERVISOR')];
  await page.reload();
  await page.getByText('Yêu cầu chỉnh hồ sơ', {exact: true}).click();
  await page.getByLabel('Kết quả điều chỉnh').selectOption('UNREPAIRED');
  await page.getByLabel('Lý do yêu cầu chỉnh').fill('Hiện trường cần được kiểm tra lại');
  await page.getByLabel('Căn cứ điều chỉnh').fill('Đo lại rãnh thoát nước');
  const send = page.getByRole('button', {name: 'Gửi yêu cầu chỉnh'});
  await send.click();
  await expect(page.getByRole('status').filter({hasText: /Hồ sơ đã thay đổi/})).toBeVisible();
  await expect(page.getByLabel('Lý do yêu cầu chỉnh')).toHaveValue('Hiện trường cần được kiểm tra lại');
  await expect(page.getByRole('button', {name: 'Sao chép mã quyết định #' + latestDecision.slice(0, 4), exact: true})).toBeVisible();
  expect(submissions).toHaveLength(1);
  await send.click();
  await expect(page.getByTestId('repair-state')).toHaveText('Cần chỉnh hồ sơ');
  await expect(page.getByText('Đã lưu yêu cầu chỉnh.')).toBeVisible();
  await page.getByText('Lịch sử quyết định (3)').click();
  await expect(page.getByText('Quyết định hiện hành')).toBeVisible();
  await expect(page.getByText('Đo lại rãnh thoát nước')).toBeVisible();
  expect(submissions.map(({headers}) => headers['if-match'])).toEqual(['"' + version + '"', '"' + newVersion + '"']);
  expect(submissions.every(({headers}) => headers['x-csrf-token'] === 'repair-csrf')).toBe(true);
  expect(new Set(submissions.map(({headers}) => headers['idempotency-key'])).size).toBe(2);
  expect(submissions.map(({body}) => body)).toEqual([firstDecision, latestDecision].map(supersedesDecisionId => ({
    supersedesDecisionId, result: 'UNREPAIRED', reason: 'Hiện trường cần được kiểm tra lại',
    basis: {text: 'Đo lại rãnh thoát nước', evidenceReferenceIds: []},
  })));
});

test('Hồ sơ Ubuntu chỉ đọc không mở lệnh yêu cầu chỉnh Normal', async ({page}) => {
  await mockRepairs(page, async (route, path) => {
    if (path === pathFor(normal)) return json(route, item(normal, 'Confirmed', {effectiveDecisionId: firstDecision}));
    if (path === pathFor(normal) + '/history') return json(route, {attempts: [], decisions: []});
    await json(route, {code: 'not_found'}, 404);
  }, false);
  await page.goto(view(normal));
  await expect(page.getByTestId('repair-state')).toHaveText('Đã xác nhận hoàn tất');
  await expect(page.getByText('Yêu cầu chỉnh hồ sơ', {exact: true})).toHaveCount(0);
});

test('Đọc nghĩa vụ an toàn của đúng hạng mục, phân biệt rỗng và quyền đã đổi', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  let reads = 0;
  let status = 200;
  let items = [{safetyObligationId:binding,mandatory:true,resolved:false,scope:{routeLabel:'Đoạn thử',fromMeters:12,toMeters:30}}];
  await mockRepairs(page, async (route,path) => {
    if (path===pathFor(normal)) return json(route,item(normal,'Confirmed'));
    if (path===pathFor(normal)+'/history') return json(route,{attempts:[],decisions:[]});
    if (path===pathFor(normal)+'/temporary-safety-obligations') {
      reads++;
      expect(route.request().method()).toBe('GET');
      return status===200 ? json(route,{itemId:normal,packageId:packet,items}) : json(route,{code:'access_forbidden'},status);
    }
    await json(route,{code:'not_found'},404);
  }, false);
  await page.goto(view(normal));
  await expect(page.getByTestId('repair-state')).toHaveText('Đã xác nhận hoàn tất');
  expect(reads).toBe(0);
  await page.getByText('Nghĩa vụ an toàn tạm thời',{exact:true}).click();
  await expect(page.getByText('Đoạn thử',{exact:true})).toBeVisible();
  await expect(page.getByText('12–30 m',{exact:true})).toBeVisible();
  await expect(page.getByText('Bắt buộc · Chưa giải quyết')).toBeVisible();
  expect(reads).toBe(1);
  items=[];
  await page.reload();
  await page.getByText('Nghĩa vụ an toàn tạm thời',{exact:true}).click();
  await expect(page.getByText('Hạng mục này chưa có nghĩa vụ an toàn tạm thời.')).toBeVisible();
  status=403;
  await page.reload();
  await page.getByText('Nghĩa vụ an toàn tạm thời',{exact:true}).click();
  await expect(page.getByText('Bạn chưa được cấp quyền xem hồ sơ này')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
