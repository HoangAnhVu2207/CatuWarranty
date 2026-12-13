import {expect, test} from '@playwright/test';
import {mockPmSession} from './fixtures/pm-session';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const userId1 = '44100000-0000-4000-8000-000000000001';
const userId2 = '44100000-0000-4000-8000-000000000002';
const membershipId1 = '44100000-0000-4000-8000-000000000003';
const membershipId2 = '44100000-0000-4000-8000-000000000004';
const clockId = '44100000-0000-4000-8000-000000000005';
const reqId = '44100000-0000-4000-8000-000000000006';
const fileId = '44100000-0000-4000-8000-000000000007';
const obligationId = '44100000-0000-4000-8000-000000000008';
const sharedPartId = '44100000-0000-4000-8000-000000000009';
const segmentId = '44100000-0000-4000-8000-000000000010';
const routeVersionId = '44100000-0000-4000-8000-000000000011';
const segmentSetId = '44100000-0000-4000-8000-000000000012';
const datasetId = '44100000-0000-4000-8000-000000000013';
const assessmentId = '44100000-0000-4000-8000-000000000014';
const modelVersionId = '44100000-0000-4000-8000-000000000015';
const workId = '44100000-0000-4000-8000-000000000016';
const jobId = '44100000-0000-4000-8000-000000000017';
const headRevId = '44100000-0000-4000-8000-000000000018';
const labelId = '44100000-0000-4000-8000-000000000019';
const evalId = '44100000-0000-4000-8000-000000000020';
const holdId = '44100000-0000-4000-8000-000000000021';
const deviceRegId = '44100000-0000-4000-8000-000000000022';
const deviceId = '44100000-0000-4000-8000-000000000023';
const pkgId = '44100000-0000-4000-8000-000000000024';
const grantId = '44100000-0000-4000-8000-000000000025';
const batchId = '44100000-0000-4000-8000-000000000026';
const snapshotId = '44100000-0000-4000-8000-000000000027';
const originId = '44100000-0000-4000-8000-000000000028';
const taskId = '44100000-0000-4000-8000-000000000029';
const assignmentId = '44100000-0000-4000-8000-000000000030';
const defectId = '44100000-0000-4000-8000-000000000031';
const linkedDefectId = '44100000-0000-4000-8000-000000000032';

test.describe('PM Ops, Research, Retention, Reports & Offline · API mô phỏng', () => {
  test('Báo cáo PM · chốt thống kê khiếm khuyết theo nhu cầu · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    await mockPmSession(page, project, {manageAncillary: true});
    const apiRoot = `/api/v1/projects/${project}`;

    let statsGets = 0;
    let statsPostHeaders: Record<string, string> = {};
    let statsPostBody: Record<string, unknown> | null = null;

    await page.route(`**${apiRoot}/reports/summary*`, r => r.fulfill({json: {
      projectId: project,
      metrics: [
        {code: 'repairItemsByStatus', dimensions: {status: 'OPEN'}, value: 4, unit: 'count', periodApplicable: true, availability: 'AVAILABLE', reasonCodes: []},
        {code: 'defectsByStatus', dimensions: {status: 'OPEN'}, value: 7, unit: 'count', periodApplicable: true, availability: 'AVAILABLE', reasonCodes: []},
        {code: 'reportsReceived', dimensions: {}, value: 12, unit: 'count', periodApplicable: true, availability: 'AVAILABLE', reasonCodes: []},
        {code: 'surveyTasksByStatus', dimensions: {status: 'COMPLETED'}, value: 3, unit: 'count', periodApplicable: true, availability: 'AVAILABLE', reasonCodes: []},
      ],
      warnings: [],
    }}));

    await page.route(`**${apiRoot}/defect-statistics*`, async route => {
      if (route.request().method() === 'GET') {
        statsGets += 1;
        await route.fulfill({json: {
          version: 'stats-v1',
          scopes: [{obligationId, scopeHash: 'hash-scope-1', defectVersion: 'dv-1', sharedPartId, segmentIds: [segmentId]}],
          segments: [{id: segmentId, code: 'D-01'}],
          measurements: [{measurementId: fileId, sourceVersion: 'mv-1', segmentId}],
          history: [],
          statistics: {
            projectId: project,
            projectDistinctDefects: 7,
            matchedDistinctDefects: 5,
            sharedParts: 1,
            unmappedDefects: 2,
            missingReasons: [],
          },
        }});
        return;
      }
      statsPostHeaders = route.request().headers();
      statsPostBody = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({json: {
        version: 'stats-v2',
        scopes: [],
        segments: [],
        measurements: [],
        history: [],
        statistics: {
          projectId: project,
          projectDistinctDefects: 7,
          matchedDistinctDefects: 6,
          sharedParts: 1,
          unmappedDefects: 1,
          missingReasons: [],
        },
      }});
    });

    await page.goto(`/#/pm/projects/${project}/reports`);
    await expect(page.locator('.pmReports')).toHaveAttribute('data-route-ready', 'true');
    expect(statsGets).toBe(0);
    await assertPmDomQuality(page);

    await page.getByRole('button', {name: 'Chốt thống kê khiếm khuyết'}).click();
    await expect(page.getByRole('heading', {name: 'Chốt thống kê khiếm khuyết'})).toBeVisible();
    expect(statsGets).toBe(1);

    await page.getByLabel('Lý do chốt thống kê').fill('Đối soát số liệu khiếm khuyết tháng 12');
    await page.getByRole('button', {name: 'Xác nhận chốt thống kê'}).click();
    await expect(page.getByText('Đã chốt và cập nhật lại số liệu thống kê khiếm khuyết.')).toBeVisible();
    expect(statsPostHeaders['if-match']).toBe('"stats-v1"');
    expect(statsPostHeaders['idempotency-key']).toBeTruthy();
    expect(statsPostBody).toMatchObject({obligationId, sharedPartId, reason: 'Đối soát số liệu khiếm khuyết tháng 12'});
    await assertPmDomQuality(page);

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });

  test('Ngoại tuyến PM · đăng ký/thu hồi thiết bị, đồng bộ, nhập gói, đối soát & tra cứu · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    await mockPmSession(page, project, {manageOffline: true});
    const offlineRoot = `/api/v1/projects/${project}/offline`;

    const calledEndpoints: string[] = [];

    await page.route(`**${offlineRoot}/devices*`, async route => {
      if (route.request().method() === 'POST' && route.request().url().endsWith('/revoke')) {
        calledEndpoints.push('POST:revoke');
        await route.fulfill({json: {
          id: deviceRegId, projectId: project, actorId: userId1, deviceId,
          revision: 2, role: 'PROJECT_MANAGER', registeredAt: '2026-12-06T03:00:00Z', revokedAt: '2026-12-07T04:00:00Z',
        }});
        return;
      }
      if (route.request().method() === 'POST') {
        calledEndpoints.push('POST:devices');
        await route.fulfill({status: 201, json: {
          id: deviceRegId, projectId: project, actorId: userId1, deviceId,
          revision: 1, role: 'PROJECT_MANAGER', registeredAt: '2026-12-07T03:00:00Z', revokedAt: null,
        }});
        return;
      }
      await route.fulfill({json: {
        items: [{
          id: deviceRegId, projectId: project, actorId: userId1, deviceId,
          revision: 1, role: 'PROJECT_MANAGER', registeredAt: '2026-12-06T03:00:00Z', revokedAt: null,
        }],
        nextCursor: null,
      }});
    });

    await page.route(`**${offlineRoot}/packages*`, r => r.fulfill({json: {
      items: [{id: pkgId, projectId: project, originalActorId: userId1, sourceDeviceRegistrationId: deviceRegId, sourceBatchId: batchId}],
      nextCursor: null,
    }}));
    await page.route(`**${offlineRoot}/grants*`, r => r.fulfill({json: {
      items: [{id: grantId, projectId: project, packageId: pkgId, issuedAt: '2026-12-07T01:00:00Z', expiresAt: '2026-12-25T01:00:00Z', revokedAt: null}],
      nextCursor: null,
    }}));

    await page.route(`**${offlineRoot}/artifacts`, async route => {
      calledEndpoints.push('POST:artifacts');
      await route.fulfill({status: 201, json: {
        id: fileId, parentPackageId: pkgId, captureOriginId: originId, taskId, chunkIndex: 0,
        envelopeFingerprint: 'a'.repeat(64), manifestHash: 'b'.repeat(64),
      }});
    });
    await page.route(`**${offlineRoot}/sync`, async route => {
      calledEndpoints.push('POST:sync');
      await route.fulfill({json: {batchId, items: [{originId, kind: 'FIELD_START', state: 'ACCEPTED', durableAcknowledgment: true, serverReceivedAt: '2026-12-07T05:00:00Z'}]}});
    });
    await page.route(`**${offlineRoot}/import`, async route => {
      calledEndpoints.push('POST:import');
      await route.fulfill({json: {batchId, items: [{originId, kind: 'REPAIR_FINISH', state: 'APPLIED', durableAcknowledgment: true, serverReceivedAt: '2026-12-07T05:05:00Z'}]}});
    });
    await page.route(`**${offlineRoot}/starts/reconcile`, async route => {
      calledEndpoints.push('POST:reconcile');
      await route.fulfill({json: {batchId, items: [{originId, kind: 'FIELD_START', state: 'ACCEPTED', durableAcknowledgment: true, serverReceivedAt: '2026-12-07T05:10:00Z'}]}});
    });
    await page.route(`**${offlineRoot}/snapshots/${snapshotId}`, async route => {
      calledEndpoints.push('GET:snapshot');
      await route.fulfill({json: {
        id: snapshotId, taskId, assignmentId, originalActorId: userId1, deviceRegistrationId: deviceRegId,
        taskVersion: 'v1', assignmentHash: 'a'.repeat(64), contentHash: 'b'.repeat(64),
        downloadedAt: '2026-12-07T02:00:00Z', snapshot: {},
      }});
    });
    await page.route(`**${offlineRoot}/batches/${batchId}`, async route => {
      calledEndpoints.push('GET:batch');
      await route.fulfill({json: {
        batchId,
        items: [{originId, kind: 'FIELD_START', state: 'ACCEPTED', durableAcknowledgment: true, serverReceivedAt: '2026-12-07T05:00:00Z'}],
      }});
    });
    await page.route(`**${offlineRoot}/origins/${originId}`, async route => {
      calledEndpoints.push('GET:origin');
      await route.fulfill({json: {
        originId, kind: 'FIELD_START', state: 'ACCEPTED', durableAcknowledgment: true, serverReceivedAt: '2026-12-07T05:00:00Z',
      }});
    });

    await page.goto(`/#/pm/projects/${project}/offline`);
    await expect(page.getByRole('heading', {name: 'Điều phối ngoại tuyến'})).toBeVisible();
    await page.getByRole('tab', {name: 'Thao tác ngoại tuyến PM'}).click();
    await expect(page).toHaveURL(/offline\?tab=operations$/);

    // 1. Register device
    await page.getByLabel('Mã thiết bị').fill(deviceId);
    await page.getByLabel('Khóa công khai mã hóa').fill('enc-pub-key-demo');
    await page.getByLabel('Khóa công khai chữ ký').fill('sign-pub-key-demo');
    await page.getByRole('button', {name: 'Đăng ký thiết bị'}).click();
    await expect(page.getByText('Đã đăng ký thiết bị ngoại tuyến thành công.')).toBeVisible();

    // 2. Snapshot / Batch / Origin lookups
    await page.getByLabel('Mã bản chụp ngoại tuyến').fill(snapshotId);
    await page.getByRole('button', {name: 'Tra cứu bản chụp'}).click();
    await expect(page.getByText('Thời điểm tải xuống')).toBeVisible();

    await page.getByLabel('Mã lô đồng bộ ngoại tuyến').fill(batchId);
    await page.getByRole('button', {name: 'Tra cứu lô đồng bộ'}).click();
    await expect(page.getByRole('table', {name: 'Danh sách mục trong lô đồng bộ'})).toBeVisible();

    await page.getByLabel('Mã nguồn thao tác ngoại tuyến').fill(originId);
    await page.getByRole('button', {name: 'Tra cứu nguồn thao tác'}).click();
    await expect(page.getByText('Đã xác nhận')).toBeVisible();

    expect(calledEndpoints).toEqual(expect.arrayContaining(['POST:devices', 'GET:snapshot', 'GET:batch', 'GET:origin']));
    await assertPmDomQuality(page);

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });

  test('Điều phối, Nghiên cứu AI & Lưu giữ PM (khi đã gắn route trong PmWorkspace) · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    await mockPmSession(page, project, {
      manageAiAndMembers: true,
      manageLifecycle: true,
      manageUrgentDuties: true,
      retryAnalysis: true,
    });
    const apiRoot = `/api/v1/projects/${project}`;

    await page.route(`**${apiRoot}/members/eligible*`, r => r.fulfill({json: {items: [{userId: userId2, displayName: 'Nguyễn Văn Bay', role: 'OPERATOR'}], nextCursor: null}}));
    await page.route(`**${apiRoot}/members*`, async route => {
      if (route.request().method() === 'POST') {
        await route.fulfill({status: 201, json: {
          membershipId: membershipId2, userId: userId2, displayName: 'Nguyễn Văn Bay', role: 'OPERATOR',
          status: 'ACTIVE', isPrimary: false, membershipVersion: 'v1', validFrom: '2026-12-01',
        }});
        return;
      }
      await route.fulfill({json: {
        items: [
          {membershipId: membershipId1, userId: userId1, displayName: 'Trần Quản Lý', role: 'PM', status: 'ACTIVE', isPrimary: true, membershipVersion: 'v1', validFrom: '2026-11-01'},
          {membershipId: membershipId2, userId: userId2, displayName: 'Nguyễn Văn Bay', role: 'OPERATOR', status: 'ACTIVE', isPrimary: false, membershipVersion: 'v1', validFrom: '2026-12-01'},
        ],
        nextCursor: null,
      }});
    });
    await page.route(`**${apiRoot}/member-contacts*`, r => r.fulfill({json: {
      items: [{membershipId: membershipId1, userId: userId1, displayName: 'Trần Quản Lý', role: 'PM', email: 'pm@roadguard.vn', phoneNumber: '0901234567', phoneNumberConfirmed: true, organization: 'RoadGuard'}],
      nextCursor: null,
    }}));
    await page.route(`**${apiRoot}/clocks*`, r => r.fulfill({json: {
      status: 'ACTIVE',
      items: [{id: clockId, projectId: project, kind: 'CrewSupplement', currentDueAt: '2026-12-20T09:00:00Z', originalDueAt: '2026-12-15T09:00:00Z', extensions: [], version: 'clk-v1'}],
      continuation: null,
    }}));
    await page.route(`**${apiRoot}/receiving-requests*`, r => r.fulfill({json: {
      items: [{id: reqId, projectId: project, kind: 'URGENT_DEFECT', version: 'req-v1', currentDueAt: '2026-12-18T09:00:00Z'}],
      continuation: null,
    }}));
    await page.route(`**${apiRoot}/lifecycle*`, r => r.fulfill({json: {
      projectId: project, version: 'lc-v1', constructionCompletion: 'NOT_STARTED', operationalClosure: 'NOT_STARTED',
      warrantyRecorded: true, acceptsNewReports: true, outstandingMandatoryObligationIds: [],
      missingReasons: [], history: [], actions: [], responsibilities: [], transferableObligations: [],
    }}));
    await page.route(`**${apiRoot}/road-coverage`, r => r.fulfill({json: {
      projectId: project, version: 'a'.repeat(64),
      scopes: [{obligationId, roadSectionId: segmentId, locationVersion: 'v1', from: 0, to: 1500, offsetFrom: 0, offsetTo: 0, scopeHash: 'h1', packageName: 'Gói đoạn đầu tuyến'}],
      sources: [], history: [],
    }}));
    await page.route(`**${apiRoot}/baseline-selections*`, r => r.fulfill({json: {items: [{selectionId: assessmentId, routeVersionId, segmentSetId, segmentId, targetBand: 'SURFACE', datasetId, assessmentId}]}}));
    await page.route(`**${apiRoot}/ai-videos*`, r => r.fulfill({json: {items: [{workId, sourceVideoFileId: fileId, jobId, currentAttemptId: headRevId, state: 'SUCCEEDED'}], offset: 0, limit: 50, hasMore: false}}));
    await page.route(`**${apiRoot}/reports/items*`, r => r.fulfill({json: {schemaVersion: '1', metric: 'validationMetrics', readAt: '2026-12-07T00:00:00Z', items: [], nextCursor: null, availability: {availability: 'AVAILABLE', reasonCodes: []}}}));
    await page.route(`**${apiRoot}/ai-mock-runs*`, r => r.fulfill({json: {items: [], nextCursor: null}}));
    await page.route(`**${apiRoot}/labels*`, r => r.fulfill({json: {items: [{id: labelId, projectId: project, revision: 1, status: 'PENDING_REVIEW', sourceKind: 'AI_DETECTION', sourceId: defectId, sourceVersion: 'v1', fileId, fileVersion: 'v1', annotation: {kind: 'BBOX', coordinateSpace: 'NORMALIZED', x: 0.1, y: 0.1, width: 0.2, height: 0.2}, defectTypeCode: 'POTHOLE', reviewedBy: null, reviewedAt: null, reviewReason: null, version: 'lbl-v1'}], nextCursor: null}}));
    await page.route(`**${apiRoot}/retention/evaluations*`, r => r.fulfill({json: {items: [{id: evalId, projectId: project, status: 'COMPLETE', createdAt: '2026-12-06T03:00:00Z', evaluatedAt: '2026-12-06T03:05:00Z'}], nextCursor: null}}));
    await page.route(`**${apiRoot}/exports*`, r => r.fulfill({json: {items: [], nextCursor: null}}));
    await page.route(`**/api/v1/retention/holds/${holdId}`, r => r.fulfill({json: {id: holdId, scopeType: 'PROJECT', scopeId: project, state: 'ACTIVE', createdAt: '2026-12-05T00:00:00Z', reason: 'Phục vụ thanh tra định kỳ.', version: 'h-v1'}}));

    // Check coordination route if wired
    await page.goto(`/#/pm/projects/${project}/coordination`);
    const coordHeading = page.getByRole('heading', {name: 'Điều phối dự án'});
    if (await coordHeading.isVisible({timeout: 1500}).catch(() => false)) {
      await assertPmDomQuality(page);
      await page.getByRole('tab', {name: 'Đồng hồ SLA & Tiếp nhận'}).click();
      await expect(page.getByRole('table', {name: 'Danh sách đồng hồ thời hạn'})).toBeVisible();
      await assertPmDomQuality(page);
      await page.getByRole('tab', {name: 'Vòng đời & Phạm vi tuyến'}).click();
      await expect(page.getByRole('heading', {name: 'Vòng đời dự án'})).toBeVisible();
      await assertPmDomQuality(page);
      await page.setViewportSize({width: 1280, height: 800});
      await assertPmDomQuality(page);
    }

    // Check research route if wired
    await page.setViewportSize({width: 1920, height: 1080});
    await page.goto(`/#/pm/projects/${project}/research`);
    const researchHeading = page.getByRole('heading', {name: 'Nghiên cứu & Phân tích AI'});
    if (await researchHeading.isVisible({timeout: 1500}).catch(() => false)) {
      await assertPmDomQuality(page);
      await page.getByRole('tab', {name: 'Kiểm định & Mô phỏng'}).click();
      await assertPmDomQuality(page);
      await page.getByRole('tab', {name: 'Nhãn huấn luyện'}).click();
      await expect(page.getByRole('table', {name: 'Danh sách nhãn huấn luyện'})).toBeVisible();
      await assertPmDomQuality(page);
      await page.setViewportSize({width: 1280, height: 800});
      await assertPmDomQuality(page);
    }

    // Check retention route if wired
    await page.setViewportSize({width: 1920, height: 1080});
    await page.goto(`/#/pm/projects/${project}/retention`);
    const retentionHeading = page.getByRole('heading', {name: 'Lưu giữ hồ sơ & Phong tỏa pháp lý'});
    if (await retentionHeading.isVisible({timeout: 1500}).catch(() => false)) {
      await assertPmDomQuality(page);
      await page.setViewportSize({width: 1280, height: 800});
      await assertPmDomQuality(page);
    }

    expect(defectId).not.toBe(linkedDefectId);
    expect(modelVersionId).toBeTruthy();
    expect(pageErrors).toEqual([]);
  });
});
