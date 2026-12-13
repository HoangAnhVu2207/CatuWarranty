import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const packId = '22800000-0000-4000-8000-000000000001';
const itemId = '22800000-0000-4000-8000-000000000002';
const defectId = '22800000-0000-4000-8000-000000000003';
const routeVersionId = '22800000-0000-4000-8000-000000000004';
const segmentSetId = '22800000-0000-4000-8000-000000000005';
const crewId = '22800000-0000-4000-8000-000000000006';
const taskId = '22800000-0000-4000-8000-000000000007';
const assignmentId = '22800000-0000-4000-8000-000000000008';
const attemptId = '22800000-0000-4000-8000-000000000009';
const submissionId = '22800000-0000-4000-8000-000000000010';
const beforeFileId = '22800000-0000-4000-8000-000000000011';
const afterFileId = '22800000-0000-4000-8000-000000000012';
const v1 = 'AAAAAAAAAAA=';
const v2 = 'AQAAAAAAAAA=';
const v3 = 'AgAAAAAAAAA=';
const v4 = 'AwAAAAAAAAA=';
const v5 = 'BAAAAAAAAAA=';

const svgImage = '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="135"><rect width="240" height="135" fill="#7c2d12"/><text x="20" y="75" fill="#fff" font-size="18">RoadGuard</text></svg>';

test.describe('Sửa chữa thường · Phân công, xem kết quả, PM xem xét, lịch sử và bàn giao · API mô phỏng', () => {
  test('hoàn tất phân công Crew, xem kết quả/media/lịch sử và PM xem xét bàn giao SUP · 1920x1080 & 1280x800', async ({page}, info) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    const unexpectedConsole: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !/ERR_FAILED|status of 409|status of 412/.test(m.text())) {
        unexpectedConsole.push(m.text());
      }
    });

    await mockPmSession(page, project, {
      produceRepairs: true,
      assignNormalRepair: true,
      reviewNormalRepair: true,
      reviewLateClaims: true,
    });

    const itemBase = {
      id: itemId,
      projectId: project,
      defectId,
      obligationId: '22800000-0000-4000-8000-000000000099',
      mode: 'Normal',
      repairPlan: 'Cắt vuông mặt đường, vệ sinh đáy hố và bù vá bê tông nhựa nóng dày 5 cm',
      checklistVersion: 'checklist-2026.12',
      defectTypeCode: 'POTHOLE',
      stationLabel: 'Km 1+250',
      roadName: 'Tuyến Kênh Đông',
      sourceContext: {
        originProjectId: project,
        responsibilityProjectId: project,
        defectId,
        defectTypeCode: 'POTHOLE',
        defectStatus: 'VERIFIED',
        defectVersion: v1,
        routeVersionId,
        scope: {physicalRoadId: '22800000-0000-4000-8000-000000000050', routeVersionId, segmentSetId, layoutRevisionId: null, slabId: null, fromMeters: 1200, toMeters: 1300, offsetFromMeters: 0, offsetToMeters: 3.5},
      },
    };

    let currentItem: Record<string, unknown> = {...itemBase, state: 'ReadyToAssign', version: v1, currentBinding: null};
    let currentHistory: Record<string, unknown> = {
      decisions: [{id: '22800000-0000-4000-8000-000000000020', role: 'SUPERVISOR', result: 'APPROVED', reason: 'Phương án phù hợp tiêu chuẩn kỹ thuật.', at: '2026-12-07T08:00:00Z'}],
      attempts: [],
      intakeSubmissions: [],
      attemptReviews: [],
      reviewRequests: [],
    };

    const packsPath = `/api/v1/projects/${project}/repair-packages`;
    const itemPath = `${packsPath}/${packId}/items/${itemId}`;
    const assignCalls: Array<{key: string; etag: string; csrf: string; body: unknown}> = [];
    const reviewCalls: Array<{key: string; etag: string; csrf: string; body: unknown}> = [];

    await page.route(`**${packsPath}?*`, r => r.fulfill({json: {items: [{id: packId, projectId: project, version: v1}]}}));
    await page.route(`**${packsPath}/${packId}/items?*`, r => r.fulfill({json: {items: [currentItem]}}));
    await page.route(`**${itemPath}`, r => r.fulfill({json: currentItem}));
    await page.route(`**${itemPath}/history`, r => r.fulfill({json: currentHistory}));
    await page.route(`**/api/v1/projects/${project}/members*`, r => r.fulfill({json: {
      items: [{membershipId: '22800000-0000-4000-8000-000000000060', userId: crewId, displayName: 'Đội sửa chữa số 1 Kênh Đông', role: 'REPAIR_CREW', status: 'ACTIVE'}],
    }}));
    await page.route(`**/api/v1/projects/${project}/task-assignees*`, r => r.fulfill({json: [
      {taskId, assignmentId, userId: crewId, displayName: 'Đội sửa chữa số 1 Kênh Đông'},
    ]}));
    await page.route(`**${itemPath}/source-tasks/${taskId}/evidence/*/content`, r =>
      r.fulfill({contentType: 'image/svg+xml', body: svgImage}));

    await page.route(`**${itemPath}/assign`, async r => {
      const req = r.request();
      const entry = {
        key: req.headers()['idempotency-key'] ?? '',
        etag: req.headers()['if-match'] ?? '',
        csrf: req.headers()['x-csrf-token'] ?? '',
        body: req.postDataJSON(),
      };
      assignCalls.push(entry);
      expect(entry.key).toBeTruthy();
      expect(entry.csrf).toBe('fixture-csrf');
      expect((entry.body as {policyRevisionId: unknown; task: {purpose: string; assignedToUserId: string}})).toMatchObject({
        policyRevisionId: null,
        task: {purpose: 'POST_REPAIR', assignedToUserId: crewId, defectId, routeVersionId, segmentSetId},
      });
      if (assignCalls.length === 1) return r.abort();
      if (assignCalls.length === 2) {
        expect(assignCalls[1]).toEqual(assignCalls[0]);
        currentItem = {...currentItem, version: v2};
        return r.fulfill({status: 409, json: {code: 'concurrency_conflict'}});
      }
      expect(assignCalls[2].etag).toBe(`"${v2}"`);
      expect(assignCalls[2].key).not.toBe(assignCalls[0].key);
      currentItem = {...currentItem, state: 'Assigned', version: v3, currentBinding: {id: '22800000-0000-4000-8000-000000000070', taskId, assignmentId}};
      return r.fulfill({status: 201, headers: {ETag: `"${v3}"`}, json: {itemId, obligationId: itemBase.obligationId, taskId, assignmentId, mode: 'NORMAL', routeVersionId}});
    });

    await page.route(`**${itemPath}/tasks/${taskId}/attempts/reviews`, async r => {
      const req = r.request();
      const entry = {
        key: req.headers()['idempotency-key'] ?? '',
        etag: req.headers()['if-match'] ?? '',
        csrf: req.headers()['x-csrf-token'] ?? '',
        body: req.postDataJSON(),
      };
      reviewCalls.push(entry);
      expect(entry.key).toBeTruthy();
      expect(entry.csrf).toBe('fixture-csrf');
      expect(entry.body).toEqual({
        fieldSubmissionId: submissionId,
        decision: 'ACCEPT',
        reason: 'Ảnh trước/sau đầy đủ, mặt đường vá phẳng đúng yêu cầu.',
      });
      if (reviewCalls.length === 1) return r.abort();
      if (reviewCalls.length === 2) {
        expect(reviewCalls[1]).toEqual(reviewCalls[0]);
        currentItem = {...currentItem, version: v4};
        return r.fulfill({status: 412, json: {code: 'concurrency_conflict'}});
      }
      expect(reviewCalls[2].etag).toBe(`"${v4}"`);
      expect(reviewCalls[2].key).not.toBe(reviewCalls[0].key);
      currentItem = {...currentItem, state: 'Reviewed', version: v5};
      currentHistory = {
        ...currentHistory,
        attemptReviews: [{
          id: '22800000-0000-4000-8000-000000000080',
          attemptId,
          submissionId,
          role: 'PM',
          decision: 'ACCEPT',
          reason: 'Ảnh trước/sau đầy đủ, mặt đường vá phẳng đúng yêu cầu.',
          at: '2026-12-08T03:00:00Z',
          current: true,
        }],
      };
      return r.fulfill({status: 200, headers: {ETag: `"${v5}"`}, json: {reviewId: '22800000-0000-4000-8000-000000000080', itemId, submissionId, decision: 'ACCEPT'}});
    });

    // Step 1: Open Repairs list, filter and verify URL persistence on F5
    await page.goto(`/#/pm/projects/${project}/repairs`);
    await expect(page.getByRole('table', {name: 'Hạng mục sửa chữa'})).toBeVisible();
    await page.getByLabel('Lọc trạng thái hạng mục sửa chữa').selectOption('ReadyToAssign');
    await page.reload();
    await expect(page.getByLabel('Lọc trạng thái hạng mục sửa chữa')).toHaveValue('ReadyToAssign');
    await assertPmDomQuality(page);

    // Step 2: Open Repair Item and assign Crew (with lost response replay + 409 conflict)
    await page.getByRole('table', {name: 'Hạng mục sửa chữa'}).getByRole('link', {name: 'Mở hạng mục'}).click();
    await expect(page.getByText('Đang xử lý: Quản lý dự án')).toBeVisible();
    await expect(page.getByText('Giám sát viên đã duyệt phương án')).toBeVisible();

    const assignForm = page.getByRole('form', {name: 'Phân công đội sửa chữa'});
    await assignForm.getByLabel('Đội sửa chữa').selectOption(crewId);
    const futureDue = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 16);
    await assignForm.getByLabel('Hạn hoàn thành (Việt Nam)').fill(futureDue);
    await assignForm.getByLabel('Hướng dẫn hiện trường').fill('Đặt rào chắn an toàn và chụp đủ ảnh trước/sau.');
    await assignForm.getByLabel('Lý do phân công').fill('Giao đội số 1 xử lý trong tuần này.');

    await assignForm.getByRole('button', {name: 'Xác nhận phân công'}).click();
    await expect(assignForm.getByRole('button', {name: 'Gửi lại cùng yêu cầu'})).toBeVisible();
    await assignForm.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
    await expect(assignForm.getByRole('alert')).toContainText('Hồ sơ vừa thay đổi');
    await expect(assignForm.getByLabel('Lý do phân công')).toHaveValue('Giao đội số 1 xử lý trong tuần này.');
    await assignForm.getByRole('button', {name: 'Xác nhận phân công'}).click();

    await expect(page.getByText('Đã phân công đội sửa chữa thành công.')).toBeVisible();
    await expect(page.getByText('Đang xử lý: Đội sửa chữa')).toBeVisible();
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('repair-assigned-1920.png')});

    // Step 3: Simulate Crew submission -> PM opens Task Detail, inspects media/history, and reviews ACCEPT
    currentItem = {...currentItem, state: 'Submitted', version: v3};
    currentHistory = {
      ...currentHistory,
      attempts: [{
        id: attemptId,
        taskId,
        crewId,
        performed: true,
        startedAt: '2026-12-08T01:00:00Z',
        finishedAt: '2026-12-08T02:00:00Z',
        serverReceivedAt: '2026-12-08T02:05:00Z',
        timeProvenance: 'SERVER_VERIFIED',
        evidence: [
          {fileId: beforeFileId, purpose: 'BEFORE', capturedAt: '2026-12-08T01:05:00Z'},
          {fileId: afterFileId, purpose: 'AFTER', capturedAt: '2026-12-08T02:00:00Z'},
        ],
      }],
      intakeSubmissions: [{id: '22800000-0000-4000-8000-000000000081', attemptId, submissionId, taskId, effective: true}],
    };

    await page.getByRole('link', {name: 'Chi tiết nhiệm vụ', exact: true}).click();
    await expect(page.getByText('So sánh trước & sau sửa chữa')).toBeVisible();
    await expect(page.getByText('Đội sửa chữa nộp kết quả thi công')).toBeVisible();

    const reviewForm = page.getByRole('form', {name: 'PM xem xét kết quả sửa chữa'});
    await reviewForm.getByLabel('Quyết định xem xét').selectOption('ACCEPT');
    await reviewForm.getByLabel('Nhận xét & Lý do').fill('Ảnh trước/sau đầy đủ, mặt đường vá phẳng đúng yêu cầu.');

    await reviewForm.getByRole('button', {name: 'Xác nhận xem xét'}).click();
    await expect(reviewForm.getByRole('button', {name: 'Gửi lại cùng yêu cầu'})).toBeVisible();
    await reviewForm.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
    await expect(reviewForm.getByRole('alert')).toContainText('Hồ sơ vừa thay đổi');
    await expect(reviewForm.getByLabel('Nhận xét & Lý do')).toHaveValue('Ảnh trước/sau đầy đủ, mặt đường vá phẳng đúng yêu cầu.');
    await reviewForm.getByRole('button', {name: 'Xác nhận xem xét'}).click();

    await expect(page.getByText('Đã chấp nhận kết quả sửa chữa và chuyển Giám sát viên nghiệm thu.')).toBeVisible();
    await expect(page.getByText('Đang xử lý: Giám sát viên')).toBeVisible();
    await expect(page.getByText('PM chấp nhận kết quả sửa chữa')).toBeVisible();

    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('repair-reviewed-1920.png')});

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    await page.screenshot({path: info.outputPath('repair-reviewed-1280.png')});

    await page.goBack();
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(unexpectedConsole).toEqual([]);
  });

  test('chế độ chỉ đọc khóa phân công và xem xét kết quả sửa chữa · 1920x1080', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    await mockPmSession(page, project, {produceRepairs: false, assignNormalRepair: false, reviewNormalRepair: false});
    const itemPath = `/api/v1/projects/${project}/repair-packages/${packId}/items/${itemId}`;
    await page.route(`**${itemPath}`, r => r.fulfill({json: {
      id: itemId, projectId: project, defectId, mode: 'Normal', state: 'ReadyToAssign', version: v1, repairPlan: 'Vá mặt đường', currentBinding: null,
    }}));
    await page.route(`**${itemPath}/history`, r => r.fulfill({json: {decisions: [], attempts: [], intakeSubmissions: [], attemptReviews: [], reviewRequests: []}}));

    await page.goto(`/#/pm/projects/${project}/repairs/${packId}/${itemId}`);
    await expect(page.getByText('Phiên này chỉ có quyền xem, không thể phân công đội sửa chữa.')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Xác nhận phân công'})).toHaveCount(0);
    await assertPmDomQuality(page);
  });
});
