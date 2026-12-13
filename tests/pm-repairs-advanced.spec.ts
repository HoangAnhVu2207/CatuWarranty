import {expect, test} from '@playwright/test';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';
import {mockPmSession} from './fixtures/pm-session';

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const packId = '22900000-0000-4000-8000-000000000001';
const normalItemId = '22900000-0000-4000-8000-000000000002';
const fastItemId = '22900000-0000-4000-8000-000000000003';
const defectId = '22900000-0000-4000-8000-000000000004';
const formalObligationId = '22900000-0000-4000-8000-000000000005';
const safetyObligationId = '22900000-0000-4000-8000-000000000006';
const measureId = '22900000-0000-4000-8000-000000000007';
const checkId = '22900000-0000-4000-8000-000000000008';
const evidenceLinkId = '22900000-0000-4000-8000-000000000009';
const draftId = '22900000-0000-4000-8000-000000000010';
const revisionId = '22900000-0000-4000-8000-000000000011';
const sup1Id = '22900000-0000-4000-8000-000000000012';
const sup2Id = '22900000-0000-4000-8000-000000000013';
const crewId = '22900000-0000-4000-8000-000000000014';
const roadId = '22900000-0000-4000-8000-000000000015';
const routeVersionId = '22900000-0000-4000-8000-000000000016';
const decisionId = '22900000-0000-4000-8000-000000000017';
const successorItemId = '22900000-0000-4000-8000-000000000018';
const assignmentId = '22900000-0000-4000-8000-000000000019';

const v1 = 'AAAAAAAAAAA=';
const v2 = 'AQAAAAAAAAA=';
const v3 = 'AgAAAAAAAAA=';
const v4 = 'AwAAAAAAAAA=';
const v5 = 'BAAAAAAAAAA=';
const v6 = 'BQAAAAAAAAA=';
const policyRevVersion = 'h4-policy-v1-' + 'a'.repeat(64);

test.describe('PM Sửa chữa nâng cao · Chính sách, Kế hoạch, Vòng đời, An toàn & Giám sát cảnh báo · API mô phỏng', () => {
  test('Chính sách sửa chữa (tạo, sửa, ban hành, thu hồi) và Kế hoạch gói sửa chữa · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error') pageErrors.push(m.text());
    });

    await mockPmSession(page, project, {
      produceRepairs: true,
      manageRepairOperations: true,
    });

    let policyRequests = 0;
    let packPlanningRequests = 0;
    let draftCreated = false;
    let draftPublished = false;
    let revRevoked = false;
    let draftVersion = v1;
    let draftChecklist = 'checklist-2026.12';
    let packPlanning = {
      id: packId,
      name: 'Gói vá mặt đường đợt 1',
      description: 'Xử lý điểm lún Km 1+200',
      plannedDueAt: '2026-12-20T10:00:00Z',
      createdAt: '2026-12-01T02:00:00Z',
      version: v1,
    };

    const packsPath = `/api/v1/projects/${project}/repair-packages`;
    await page.route(`**${packsPath}?*`, r => r.fulfill({json: {items: [{id: packId, projectId: project, defectId, version: v1}]}}));
    await page.route(`**${packsPath}/${packId}/items?*`, r => r.fulfill({json: {items: []}}));

    await page.route(`**/api/v1/projects/${project}/repair-policies?*`, r => {
      policyRequests++;
      const url = new URL(r.request().url());
      const kind = url.searchParams.get('kind');
      if (kind === 'DRAFT') {
        const items = draftCreated && !draftPublished ? [{
          id: draftId, kind: 'DRAFT', state: 'DRAFT', defectTypeCode: 'POTHOLE',
          checklistVersion: draftChecklist, revision: null, at: '2026-12-08T03:00:00Z',
          applicable: false, version: draftVersion,
        }] : [];
        return r.fulfill({json: {items, nextCursor: null}});
      }
      const items = draftPublished ? [{
        id: revisionId, kind: 'REVISION', state: revRevoked ? 'REVOKED' : 'PUBLISHED',
        defectTypeCode: 'POTHOLE', checklistVersion: draftChecklist, revision: 1,
        at: '2026-12-08T03:10:00Z', applicable: !revRevoked, version: policyRevVersion,
      }] : [];
      return r.fulfill({json: {items, nextCursor: null}});
    });

    await page.route(`**/api/v1/projects/${project}/repair-policies/drafts`, async r => {
      if (r.request().method() !== 'POST') return r.fallback();
      expect(r.request().headers()['x-csrf-token']).toBe('fixture-csrf');
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      const body = r.request().postDataJSON();
      expect(body.defectTypeCode).toBe('POTHOLE');
      draftCreated = true;
      draftChecklist = body.checklistVersion;
      return r.fulfill({status: 201, json: {
        id: draftId, projectId: project, defectTypeCode: body.defectTypeCode,
        checklistVersion: body.checklistVersion, measurements: body.measurements,
        stopConditions: body.stopConditions, state: 'DRAFT', actorId: sup1Id,
        at: '2026-12-08T03:00:00Z', reason: body.reason, version: draftVersion,
      }});
    });

    await page.route(`**/api/v1/projects/${project}/repair-policies/drafts/${draftId}`, async r => {
      if (r.request().method() === 'GET') {
        return r.fulfill({json: {
          id: draftId, projectId: project, defectTypeCode: 'POTHOLE',
          checklistVersion: draftChecklist,
          measurements: [{code: 'POTHOLE_DEPTH', unit: 'mm', minimum: 10, maximum: 80}],
          stopConditions: ['Mưa lớn gây ngập đáy hố'],
          state: 'DRAFT', actorId: sup1Id, at: '2026-12-08T03:00:00Z',
          reason: 'Khởi tạo bản nháp', version: draftVersion,
        }});
      }
      if (r.request().method() === 'PUT') {
        expect(r.request().headers()['if-match']).toBe(`"${draftVersion}"`);
        expect(r.request().headers()['idempotency-key']).toBeTruthy();
        const body = r.request().postDataJSON();
        draftChecklist = body.checklistVersion;
        draftVersion = v2;
        return r.fulfill({status: 201, json: {
          id: draftId, projectId: project, defectTypeCode: body.defectTypeCode,
          checklistVersion: draftChecklist, measurements: body.measurements,
          stopConditions: body.stopConditions, state: 'DRAFT', actorId: sup1Id,
          at: '2026-12-08T03:05:00Z', reason: body.reason, version: draftVersion,
        }});
      }
      return r.fallback();
    });

    await page.route(`**/api/v1/projects/${project}/repair-policies/drafts/${draftId}/publish`, async r => {
      expect(r.request().headers()['if-match']).toBe(`"${v2}"`);
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      draftPublished = true;
      return r.fulfill({status: 201, json: {
        id: revisionId, projectId: project, publishedRevisionId: revisionId, revision: 1,
        defectTypeCode: 'POTHOLE', checklistVersion: draftChecklist,
        measurements: [{code: 'POTHOLE_DEPTH', unit: 'mm', minimum: 10, maximum: 80}],
        stopConditions: ['Mưa lớn gây ngập đáy hố'], state: 'PUBLISHED', actorId: sup1Id,
        at: '2026-12-08T03:10:00Z', reason: r.request().postDataJSON().reason, version: policyRevVersion,
      }});
    });

    await page.route(`**/api/v1/projects/${project}/repair-policies/revisions/${revisionId}/revoke`, async r => {
      expect(r.request().headers()['if-match']).toBe(`"${policyRevVersion}"`);
      expect(r.request().headers()['idempotency-key']).toBeTruthy();
      revRevoked = true;
      return r.fulfill({status: 201, json: {
        id: revisionId, projectId: project, publishedRevisionId: revisionId, revision: 1,
        defectTypeCode: 'POTHOLE', checklistVersion: draftChecklist,
        measurements: [{code: 'POTHOLE_DEPTH', unit: 'mm', minimum: 10, maximum: 80}],
        stopConditions: ['Mưa lớn gây ngập đáy hố'], state: 'REVOKED', actorId: sup1Id,
        at: '2026-12-08T03:15:00Z', reason: r.request().postDataJSON().reason, version: policyRevVersion,
      }});
    });

    await page.route(`**${packsPath}/${packId}/planning`, async r => {
      if (r.request().method() === 'GET') {
        packPlanningRequests++;
        return r.fulfill({json: packPlanning});
      }
      if (r.request().method() === 'PUT') {
        expect(r.request().headers()['if-match']).toBe(`"${packPlanning.version}"`);
        expect(r.request().headers()['idempotency-key']).toBeTruthy();
        const body = r.request().postDataJSON();
        packPlanning = {...packPlanning, name: body.name, description: body.description, plannedDueAt: body.plannedDueAt, version: v2};
        return r.fulfill({json: {version: v2}});
      }
      return r.fallback();
    });

    // Default tab MUST NOT trigger policies or planning requests
    await page.goto(`/#/pm/projects/${project}/repairs`);
    await expect(page.getByRole('heading', {name: 'Sửa chữa', exact: true})).toBeVisible();
    expect(policyRequests).toBe(0);
    expect(packPlanningRequests).toBe(0);

    // Tab: Chính sách sửa chữa
    await page.getByRole('tab', {name: 'Chính sách sửa chữa'}).click();
    await expect(page.getByRole('heading', {name: 'Chính sách sửa chữa'})).toBeVisible();
    expect(policyRequests).toBeGreaterThan(0);

    await page.getByRole('button', {name: 'Tạo bản nháp chính sách'}).click();
    const createForm = page.getByRole('form', {name: 'Tạo bản nháp chính sách sửa chữa'});
    await createForm.getByLabel('Điều kiện dừng thi công (mỗi dòng một điều kiện)').fill('Mưa lớn gây ngập đáy hố');
    await createForm.getByLabel('Lý do tạo bản nháp').fill('Chuẩn hóa tiêu chuẩn vá ổ gà tuyến Kênh Đông.');
    await createForm.getByRole('button', {name: 'Lưu bản nháp chính sách'}).click();

    await expect(page.getByRole('heading', {name: 'Chi tiết bản nháp chính sách'})).toBeVisible();
    await page.getByRole('button', {name: 'Chỉnh sửa bản nháp'}).click();
    const editForm = page.getByRole('form', {name: 'Cập nhật bản nháp chính sách sửa chữa'});
    await editForm.getByLabel('Phiên bản checklist').fill('checklist-2026.12-r2');
    await editForm.getByLabel('Lý do cập nhật bản nháp').fill('Cập nhật phiên bản checklist.');
    await editForm.getByRole('button', {name: 'Cập nhật bản nháp'}).click();
    await expect(page.getByText('Đã cập nhật bản nháp chính sách.')).toBeVisible();

    const publishForm = page.getByRole('form', {name: 'Ban hành chính sách sửa chữa'});
    await publishForm.getByLabel('Lý do ban hành').fill('Áp dụng chính thức cho quý 4.');
    await publishForm.getByRole('button', {name: 'Ban hành chính sách'}).click();
    await expect(page.getByText('Đã ban hành chính sách sửa chữa thành công.')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Thu hồi phiên bản'})).toBeVisible();

    await assertPmDomQuality(page);

    await page.getByRole('button', {name: 'Thu hồi phiên bản'}).click();
    const revokeForm = page.getByRole('form', {name: 'Thu hồi phiên bản chính sách'});
    await revokeForm.getByLabel('Lý do thu hồi').fill('Thay thế bằng tiêu chuẩn mới.');
    await revokeForm.getByRole('button', {name: 'Xác nhận thu hồi'}).click();
    await expect(page.getByText('Đã thu hồi phiên bản chính sách sửa chữa.')).toBeVisible();

    // Tab: Kế hoạch gói sửa chữa
    await page.getByRole('tab', {name: 'Kế hoạch gói sửa chữa'}).click();
    await expect(page.getByRole('heading', {name: 'Kế hoạch gói sửa chữa'})).toBeVisible();
    const packForm = page.getByRole('form', {name: 'Cập nhật kế hoạch gói sửa chữa'});
    await packForm.getByLabel('Tên gói sửa chữa').fill('Gói vá mặt đường đợt 1 — ưu tiên');
    await packForm.getByLabel('Lý do cập nhật').fill('Cập nhật tiến độ theo lịch thi công.');
    await packForm.getByRole('button', {name: 'Lưu kế hoạch gói'}).click();
    await expect(page.getByText('Đã cập nhật kế hoạch gói sửa chữa.')).toBeVisible();
    await assertPmDomQuality(page);

    // Responsive check at 1280x800
    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });

  test('FastTrack xác nhận hoàn tất, đính chính, kế hoạch hạng mục, vòng đời và Giám sát cảnh báo · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' && !/status of 404/.test(m.text())) pageErrors.push(m.text());
    });

    await mockPmSession(page, project, {
      confirmRepair: true,
      correctRepair: true,
      manageRepairOperations: true,
      manageNotificationSupervisor: true,
    });

    let item: Record<string, unknown> = {
      id: fastItemId, projectId: project, defectId, obligationId: formalObligationId,
      mode: 'FastTrack', state: 'Reviewed', version: v1,
      repairPlan: 'Vá nóng khẩn cấp ổ gà nút giao Km 2+100', checklistVersion: 'checklist-2026.12',
      defectTypeCode: 'POTHOLE', stationLabel: 'Km 2+100', roadName: 'Tuyến Kênh Đông',
      effectiveDecisionId: null, currentBinding: null,
    };
    let itemPlanning = {id: fastItemId, plannedQuantity: 8, plannedUnit: 'm2', plannedMaterials: 'Bê tông nhựa nóng', version: v1};
    let notifSup: {assignmentId: string; supervisorId: string; status: string; assignedAt: string; revokedAt: string | null; version: string} | null = null;
    let notifRequests = 0;

    const itemPath = `/api/v1/projects/${project}/repair-packages/${packId}/items/${fastItemId}`;
    await page.route(`**${itemPath}`, r => r.fulfill({json: item}));
    await page.route(`**${itemPath}/history`, r => r.fulfill({json: {decisions: [], attempts: [], intakeSubmissions: [], attemptReviews: [], reviewRequests: []}}));
    await page.route(`**/api/v1/projects/${project}/members*`, r => r.fulfill({json: {
      items: [
        {membershipId: '1', userId: sup1Id, displayName: 'Trần Văn Giám Sát 1', role: 'SUPERVISOR', status: 'ACTIVE'},
        {membershipId: '2', userId: sup2Id, displayName: 'Nguyễn Thị Giám Sát 2', role: 'SUPERVISOR', status: 'ACTIVE'},
      ],
    }}));

    await page.route(`**${itemPath}/notification-supervisor`, async r => {
      const method = r.request().method();
      if (method === 'GET') {
        notifRequests++;
        return notifSup ? r.fulfill({json: notifSup}) : r.fulfill({status: 404, json: {code: 'not_found'}});
      }
      if (method === 'PUT') {
        const body = r.request().postDataJSON();
        if (!notifSup) {
          expect(r.request().headers()['if-none-match']).toBe('*');
          notifSup = {assignmentId, supervisorId: body.supervisorId, status: 'ACTIVE', assignedAt: '2026-12-08T03:00:00Z', revokedAt: null, version: v1};
          return r.fulfill({status: 201, json: notifSup});
        }
        expect(r.request().headers()['if-match']).toBe(`"${notifSup.version}"`);
        notifSup = {...notifSup, supervisorId: body.supervisorId, status: 'ACTIVE', revokedAt: null, version: v2};
        return r.fulfill({status: 200, json: notifSup});
      }
      if (method === 'DELETE') {
        expect(r.request().headers()['if-match']).toBe(`"${notifSup?.version}"`);
        notifSup = notifSup ? {...notifSup, status: 'REVOKED', revokedAt: '2026-12-08T03:05:00Z', version: v3} : null;
        return r.fulfill({status: 204, body: ''});
      }
      return r.fallback();
    });

    await page.route(`**${itemPath}/planning`, async r => {
      if (r.request().method() === 'GET') return r.fulfill({json: itemPlanning});
      if (r.request().method() === 'PUT') {
        expect(r.request().headers()['if-match']).toBe(`"${itemPlanning.version}"`);
        const body = r.request().postDataJSON();
        itemPlanning = {...itemPlanning, plannedQuantity: body.plannedQuantity, plannedUnit: body.plannedUnit, plannedMaterials: body.plannedMaterials, version: v2};
        return r.fulfill({json: {version: v2}});
      }
      return r.fallback();
    });

    await page.route(`**${itemPath}/final-confirmation`, async r => {
      expect(r.request().headers()['if-match']).toBe(`"${v1}"`);
      item = {...item, state: 'Confirmed', version: v2, effectiveDecisionId: decisionId};
      return r.fulfill({status: 200, json: item});
    });

    await page.route(`**${itemPath}/corrections`, async r => {
      expect(r.request().headers()['if-match']).toBe(`"${v2}"`);
      const body = r.request().postDataJSON();
      expect(body.supersedesDecisionId).toBe(decisionId);
      item = {...item, state: 'CorrectionRequired', version: v3};
      return r.fulfill({status: 201, json: {id: '22900000-0000-4000-8000-000000000090', itemId: fastItemId, supersedesDecisionId: decisionId, itemState: 'CorrectionRequired'}});
    });

    await page.route(`**${itemPath}/review-requests`, async r => {
      expect(r.request().headers()['if-match']).toBe(`"${v3}"`);
      item = {...item, version: v4};
      return r.fulfill({status: 201, json: {id: '22900000-0000-4000-8000-000000000091', itemId: fastItemId, decisionId, actorId: sup1Id, role: 'PM', reason: r.request().postDataJSON().reason, at: '2026-12-08T03:20:00Z', version: v4}});
    });

    await page.route(`**${itemPath}/normal-successors`, async r => {
      expect(r.request().headers()['if-match']).toBe(`"${v4}"`);
      item = {...item, version: v5};
      return r.fulfill({status: 201, json: {sourceItemId: fastItemId, successorItemId, obligationId: formalObligationId, sourceState: 'CorrectionRequired', successorState: 'AwaitingApproval', sourceVersion: v5, successorVersion: v1}});
    });

    await page.route(`**${itemPath}/cancellations`, async r => {
      expect(r.request().headers()['if-match']).toBe(`"${v5}"`);
      item = {...item, state: 'Cancelled', version: v6};
      return r.fulfill({status: 201, json: {sourceItemId: fastItemId, obligationId: formalObligationId, sourceState: 'Cancelled', sourceVersion: v6}});
    });

    await page.goto(`/#/pm/projects/${project}/repairs/${packId}/${fastItemId}`);
    await expect(page.getByRole('tab', {name: 'Giám sát cảnh báo'})).toBeVisible();
    expect(notifRequests).toBe(0);

    // Tab: Giám sát cảnh báo (GET 404 -> PUT If-None-Match -> PUT If-Match -> DELETE)
    await page.getByRole('tab', {name: 'Giám sát cảnh báo'}).click();
    await expect(page.getByText('Chưa phân công Giám sát viên nhận thông báo Fast Track')).toBeVisible();
    await page.getByLabel('Giám sát viên dự án').selectOption(sup1Id);
    await page.getByRole('button', {name: 'Lưu Giám sát viên nhận cảnh báo'}).click();
    await expect(page.getByText('Đã cập nhật Giám sát viên nhận thông báo Fast Track.')).toBeVisible();
    await expect(page.locator('dd', {hasText: 'Trần Văn Giám Sát 1'})).toBeVisible();

    await page.getByLabel('Giám sát viên dự án').selectOption(sup2Id);
    await page.getByRole('button', {name: 'Lưu Giám sát viên nhận cảnh báo'}).click();
    await expect(page.locator('dd', {hasText: 'Nguyễn Thị Giám Sát 2'})).toBeVisible();

    await page.getByRole('button', {name: 'Gỡ Giám sát viên'}).click();
    await expect(page.getByText('Đã gỡ Giám sát viên nhận thông báo Fast Track.')).toBeVisible();
    await assertPmDomQuality(page);

    // Tab: Vận hành & Kế hoạch
    await page.getByRole('tab', {name: 'Vận hành & Kế hoạch'}).click();
    const itemPlanForm = page.getByRole('form', {name: 'Cập nhật kế hoạch hạng mục'});
    await itemPlanForm.getByLabel('Khối lượng dự kiến').fill('12.5');
    await itemPlanForm.getByLabel('Lý do cập nhật').fill('Bổ sung diện tích cắt vá thực tế.');
    await itemPlanForm.getByRole('button', {name: 'Lưu kế hoạch hạng mục'}).click();
    await expect(page.getByText('Đã cập nhật kế hoạch hạng mục sửa chữa.')).toBeVisible();

    // FastTrack Final Confirmation -> Confirmed
    const confirmForm = page.getByRole('form', {name: 'Xác nhận hoàn tất Fast Track'});
    await confirmForm.getByLabel('Lý do xác nhận hoàn tất').fill('Ảnh sau sửa chữa đạt tiêu chuẩn độ bằng phẳng.');
    await confirmForm.getByRole('button', {name: 'Xác nhận hoàn tất'}).click();
    await expect(page.getByText('Đã xác nhận hoàn tất hạng mục Fast Track.')).toBeVisible();

    // FastTrack Correction -> CorrectionRequired
    const corrForm = page.getByRole('form', {name: 'Đính chính quyết định Fast Track'});
    await corrForm.getByLabel('Kết quả điều chỉnh').selectOption('REPORTED_AWAITING_REVIEW');
    await corrForm.getByLabel('Lý do đính chính').fill('Cần kiểm tra bổ sung mép vá phía lề phải.');
    await corrForm.getByLabel('Căn cứ đính chính').fill('Kiểm tra hiện trường sáng nay phát hiện bong nhẹ.');
    await corrForm.getByRole('button', {name: 'Gửi đính chính quyết định'}).click();
    await expect(page.getByText('Đã ghi nhận đính chính quyết định Fast Track.')).toBeVisible();

    // Review Request
    const reviewReqForm = page.getByRole('form', {name: 'Yêu cầu rà soát lại'});
    await reviewReqForm.getByLabel('Lý do yêu cầu rà soát lại').fill('Đề nghị đối chiếu lại hồ sơ ảnh sau sửa chữa.');
    await reviewReqForm.getByRole('button', {name: 'Gửi yêu cầu rà soát lại'}).click();
    await expect(page.getByText(/Đã gửi yêu cầu rà soát lại/)).toBeVisible();

    // Normal Successor
    const succForm = page.getByRole('form', {name: 'Tạo hạng mục kế tiếp quy trình thường'});
    await succForm.getByLabel('Lý do chuyển tiếp').fill('Chuyển sang quy trình sửa chữa thường có nghiệm thu đầy đủ.');
    await succForm.getByRole('button', {name: 'Tạo hạng mục kế tiếp'}).click();
    await expect(page.getByText(/Đã tạo hạng mục kế tiếp quy trình thường/)).toBeVisible();

    // Cancel Item
    const cancelForm = page.getByRole('form', {name: 'Hủy hạng mục sửa chữa'});
    await cancelForm.getByLabel('Lý do hủy hạng mục').fill('Đã chuyển toàn bộ sang hạng mục kế tiếp quy trình thường.');
    await cancelForm.getByRole('button', {name: 'Xác nhận hủy hạng mục'}).click();
    await expect(page.getByText('Đã hủy hạng mục sửa chữa.')).toBeVisible();

    await assertPmDomQuality(page);
    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });

  test('An toàn tạm thời: ghi nhận nghĩa vụ, lập biện pháp và xác nhận gỡ bỏ · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error') pageErrors.push(m.text());
    });

    await mockPmSession(page, project, {
      manageRepairOperations: true,
    });

    const normalItem = {
      id: normalItemId, projectId: project, defectId, obligationId: formalObligationId,
      mode: 'Normal', state: 'InProgress', version: v1,
      repairPlan: 'Gia cố lề và vá ổ gà', checklistVersion: 'checklist-2026.12',
      defectTypeCode: 'POTHOLE', stationLabel: 'Km 1+500', roadName: 'Tuyến Kênh Đông',
      currentBinding: {id: '22900000-0000-4000-8000-000000000099', taskId: '22900000-0000-4000-8000-000000000098'},
      sourceContext: {
        defectId, defectTypeCode: 'POTHOLE', defectStatus: 'VERIFIED', defectVersion: v1, routeVersionId,
        scope: {physicalRoadId: roadId, routeVersionId, segmentSetId: null, layoutRevisionId: null, slabId: null, fromMeters: 1500, toMeters: 1520, offsetFromMeters: 0, offsetToMeters: 3.5},
      },
    };

    let hasObligation = false;
    let hasMeasure = false;
    let measureResolved = false;

    const itemPath = `/api/v1/projects/${project}/repair-packages/${packId}/items/${normalItemId}`;
    await page.route(`**${itemPath}`, r => r.fulfill({json: normalItem}));
    await page.route(`**${itemPath}/history`, r => r.fulfill({json: {decisions: [], attempts: [], intakeSubmissions: [], attemptReviews: [], reviewRequests: []}}));
    await page.route(`**/api/v1/projects/${project}/task-assignees*`, r => r.fulfill({json: []}));
    await page.route(`**/api/v1/projects/${project}/members*`, r => r.fulfill({json: {
      items: [{membershipId: '1', userId: crewId, displayName: 'Đội sửa chữa số 1', role: 'REPAIR_CREW', status: 'ACTIVE'}],
    }}));

    const buildSources = () => ({
      packageId: packId, itemId: normalItemId, defectId, formalObligationId,
      responsibilityProjectId: project, packageVersion: v2, itemVersion: v1,
      formalScope: {physicalRoadId: roadId, locationVersion: 'v1', routeLabel: 'Tuyến Kênh Đông', fromMeters: 1500, toMeters: 1520, offsetFromMeters: 0, offsetToMeters: 3.5},
      binding: {crewId, routeVersionId},
      items: hasObligation ? [{
        safetyObligationId, formalObligationId, packageId: packId, itemId: normalItemId, defectId,
        kind: 'TEMPORARY_SAFETY', mandatory: true,
        scope: {physicalRoadId: roadId, locationVersion: 'v1', routeLabel: 'Tuyến Kênh Đông', fromMeters: 1500, toMeters: 1520, offsetFromMeters: 0, offsetToMeters: 3.5},
        resolved: measureResolved, originProjectId: project, responsibilityProjectId: project, version: v3,
      }] : [],
    });

    await page.route(`**${itemPath}/temporary-safety-obligations`, async r => {
      if (r.request().method() === 'GET') return r.fulfill({json: buildSources()});
      if (r.request().method() === 'POST') {
        expect(r.request().headers()['if-match']).toBe(`"${v2}"`);
        hasObligation = true;
        return r.fulfill({status: 201, json: buildSources()});
      }
      return r.fallback();
    });

    await page.route(`**${itemPath}/safety-measures`, async r => {
      if (r.request().method() === 'GET') return r.fulfill({json: {measureIds: hasMeasure ? [measureId] : []}});
      if (r.request().method() === 'POST') {
        expect(r.request().headers()['if-match']).toBe(`"${v1}"`);
        hasMeasure = true;
        return r.fulfill({status: 201, json: {
          id: measureId, projectId: project, defectId, formalObligationId, safetyObligationId,
          responsibleActorId: crewId, installedAt: '2026-12-08T01:00:00Z', firstCheckDueAt: '2026-12-09T01:00:00Z',
          currentCheckId: checkId, checks: [{id: checkId, actorId: crewId, at: '2026-12-08T02:00:00Z', result: 'Safe', findings: 'Rào chắn chắc chắn, đèn cảnh báo sáng.', evidenceLinkIds: [evidenceLinkId]}],
          warnings: [], acknowledgements: [], version: v4,
          obligation: {resolved: false, originProjectId: project, responsibilityProjectId: project, version: v3, scope: buildSources().formalScope},
        }});
      }
      return r.fallback();
    });

    await page.route(`**${itemPath}/safety-measures/${measureId}`, r => r.fulfill({json: {
      id: measureId, projectId: project, defectId, formalObligationId, safetyObligationId,
      responsibleActorId: crewId, installedAt: '2026-12-08T01:00:00Z', firstCheckDueAt: '2026-12-09T01:00:00Z',
      currentCheckId: checkId,
      checks: [{id: checkId, actorId: crewId, at: '2026-12-08T02:00:00Z', result: 'Safe', findings: 'Rào chắn chắc chắn, đèn cảnh báo sáng.', evidenceLinkIds: [evidenceLinkId]}],
      warnings: [], acknowledgements: [], version: measureResolved ? v5 : v4,
      obligation: {resolved: measureResolved, originProjectId: project, responsibilityProjectId: project, version: v3, scope: buildSources().formalScope},
      resolution: measureResolved ? {
        id: '22900000-0000-4000-8000-000000000095', actorId: sup1Id, at: '2026-12-08T04:00:00Z',
        outcome: 'REMOVED', checkId, reason: 'Mặt đường đã hoàn trả an toàn.', condition: 'Đạt chuẩn',
        checklistConfirmation: 'Đã thu hồi rào chắn', measureVersion: v5, obligationVersion: v3,
      } : null,
    }}));

    await page.route(`**${itemPath}/safety-measures/${measureId}/resolution`, async r => {
      expect(r.request().headers()['if-match']).toBe(`"${v4}"`);
      const body = r.request().postDataJSON();
      expect(body.checkId).toBe(checkId);
      expect(body.outcome).toBe('REMOVED');
      expect(body.obligationVersion).toBe(v3);
      expect(body.evidenceIds).toEqual([evidenceLinkId]);
      measureResolved = true;
      return r.fulfill({status: 201, json: {
        id: measureId, projectId: project, defectId, formalObligationId, safetyObligationId,
        responsibleActorId: crewId, checks: [], warnings: [], acknowledgements: [], version: v5,
      }});
    });

    await page.goto(`/#/pm/projects/${project}/repairs/${packId}/${normalItemId}`);
    await page.getByRole('tab', {name: 'An toàn tạm thời'}).click();
    await expect(page.getByRole('heading', {name: 'Nghĩa vụ an toàn tạm thời', exact: true})).toBeVisible();

    // 1. Add Temporary Safety Obligation
    const obForm = page.getByRole('form', {name: 'Ghi nhận nghĩa vụ an toàn tạm thời'});
    await obForm.getByLabel('Lý do ghi nhận').fill('Hố sâu gần làn xe máy cần đặt rào chắn phản quang.');
    await obForm.getByRole('button', {name: 'Ghi nhận nghĩa vụ an toàn'}).click();
    await expect(page.getByText('Đã ghi nhận nghĩa vụ an toàn tạm thời.')).toBeVisible();

    // 2. Create Safety Measure
    const measureForm = page.getByRole('form', {name: 'Lập biện pháp an toàn'});
    await measureForm.getByLabel('Lịch kiểm tra định kỳ').fill('Kiểm tra rào chắn và đèn cảnh báo mỗi 24 giờ');
    await measureForm.getByLabel('Điều kiện thay thế').fill('Thay mới ngay khi rào chắn nghiêng đổ');
    await measureForm.getByLabel('Điều kiện gỡ bỏ').fill('Gỡ bỏ sau khi hoàn tất vá mặt đường');
    await measureForm.getByLabel('Lý do lập biện pháp').fill('Đảm bảo an toàn giao thông ban đêm.');
    await measureForm.getByRole('button', {name: 'Lập biện pháp an toàn'}).click();
    await expect(page.getByText('Đã lập biện pháp an toàn tạm thời.')).toBeVisible();

    // 3. Resolve Safety Measure
    await page.getByRole('button', {name: 'Xác nhận gỡ bỏ / thay thế'}).click();
    const resForm = page.getByRole('form', {name: 'Xác nhận kết thúc biện pháp an toàn'});
    await resForm.getByLabel('Xác nhận đã đáp ứng đủ điều kiện gỡ bỏ / thay thế theo quy định').check();
    await resForm.getByLabel('Xác nhận checklist an toàn').fill('Đã thu hồi toàn bộ rào chắn và kiểm tra mặt đường');
    await resForm.getByLabel('Lý do kết thúc biện pháp').fill('Mặt đường đã hoàn trả an toàn.');
    await resForm.getByRole('button', {name: 'Xác nhận kết thúc biện pháp'}).click();
    await expect(page.getByText('Đã xác nhận kết thúc biện pháp an toàn tạm thời.')).toBeVisible();

    await assertPmDomQuality(page);
    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });
});
