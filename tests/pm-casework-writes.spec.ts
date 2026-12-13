import {expect, test} from '@playwright/test';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';
import {mockPmSession} from './fixtures/pm-session';

const project = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const caseA = '55900000-0000-4000-8000-000000000001';
const caseB = '55900000-0000-4000-8000-000000000002';
const splitCaseId = '55900000-0000-4000-8000-000000000003';
const reportA = '55900000-0000-4000-8000-000000000011';
const reportB = '55900000-0000-4000-8000-000000000012';
const evidenceA = '55900000-0000-4000-8000-000000000021';
const defectA = '55900000-0000-4000-8000-000000000031';
const segmentA = '55900000-0000-4000-8000-000000000041';
const publicationA = '55900000-0000-4000-8000-000000000051';
const confirmationA = '55900000-0000-4000-8000-000000000061';
const actorPm = '11111111-1111-4111-8111-111111111111';

const v1 = 'AAAAAAAAAAA=';
const v2 = 'AQAAAAAAAAA=';
const v3 = 'AgAAAAAAAAA=';
const v4 = 'AwAAAAAAAAA=';
const v5 = 'BAAAAAAAAAA=';
const v6 = 'BQAAAAAAAAA=';

test.describe('PM Casework Writes & Matching Location · API mô phỏng', () => {
  test('chế độ chỉ đọc hiển thị ReadOnlyBanner và chỉ gọi matching-location khi mở theo yêu cầu · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await mockPmSession(page, project, {managePmCases: false});

    let matchingLocationGets = 0;
    await page.route('**/api/v1/cases?*', r => r.fulfill({json: {
      items: [{
        id: caseA, projectId: project, status: 'OPEN', version: v1,
        reportIds: [reportA], defectIds: [], createdAt: '2026-12-07T02:00:00Z',
      }],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/cases/${caseA}`, r => r.fulfill({json: {
      id: caseA, projectId: project, status: 'OPEN', version: v1,
      reportIds: [reportA], defectIds: [], createdAt: '2026-12-07T02:00:00Z',
    }}));
    await page.route(`**/api/v1/cases/${caseA}/reports*`, r => r.fulfill({json: [{
      caseId: caseA, reportId: reportA, description: 'Mặt đường xuất hiện ổ gà sâu tại làn phải.',
      receivedAt: '2026-12-07T02:05:00Z', reporterDisplayName: 'Trần Minh Quân',
      originalEvidence: [{
        evidenceId: evidenceA,
        locationSource: 'EXIF',
        location: {latitude: 10.7769, longitude: 106.7009, accuracyMeters: 4.5},
      }],
      supplements: [],
    }]}));
    await page.route(`**/api/v1/projects/${project}/reports/${reportA}/matching-location`, r => {
      matchingLocationGets += 1;
      return r.fulfill({json: {
        reportId: reportA,
        sourceVersion: 'src-v1',
        geometryVersion: 'geom-v1',
        status: 'GPS_UNCONFIRMED',
        confirmation: null,
        evidence: [{
          evidenceId: evidenceA,
          latitude: 10.7769,
          longitude: 106.7009,
          accuracyMeters: 4.5,
          locationSource: 'EXIF',
        }],
      }});
    });

    await page.goto(`/#/pm/projects/${project}/cases?caseId=${caseA}`);
    await expect(page.getByText('Mặt đường xuất hiện ổ gà sâu tại làn phải.')).toBeVisible();
    await expect(page.getByText('Phiên này chỉ có quyền xem, không thể thực hiện thao tác xử lý hồ sơ phản ánh.')).toBeVisible();
    expect(matchingLocationGets).toBe(0);
    await assertPmDomQuality(page);

    await page.getByRole('button', {name: 'Xác nhận vị trí đối chiếu'}).click();
    await expect(page.getByText('Có GPS, chưa xác nhận đối chiếu')).toBeVisible();
    await expect(page.getByText('Phiên này chỉ có quyền xem, không thể xác nhận vị trí đối chiếu của báo cáo.')).toBeVisible();
    expect(matchingLocationGets).toBe(1);
    await assertPmDomQuality(page);

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });

  test('gộp phản ánh (replay + 412 giữ input), tách hồ sơ, kết luận và công bố kết quả · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await mockPmSession(page, project, {managePmCases: true});

    type CaseState = {
      id: string;
      projectId: string;
      status: string;
      version: string;
      reportIds: string[];
      defectIds: string[];
      verificationMethod?: string;
      conclusion?: {
        id: string;
        outcome: string;
        reason: string;
        concludedAt: string;
        defectIds: string[];
        evidenceIds: string[];
      } | null;
      createdAt: string;
    };

    let stateA: CaseState = {
      id: caseA, projectId: project, status: 'OPEN', version: v1,
      reportIds: [reportA], defectIds: [], verificationMethod: 'EXISTING_EVIDENCE',
      conclusion: null, createdAt: '2026-12-07T02:00:00Z',
    };
    let stateB: CaseState = {
      id: caseB, projectId: project, status: 'OPEN', version: v1,
      reportIds: [reportB], defectIds: [], verificationMethod: 'EXISTING_EVIDENCE',
      conclusion: null, createdAt: '2026-12-07T02:10:00Z',
    };

    const reportDetails: Record<string, object> = {
      [reportA]: {
        caseId: caseA, reportId: reportA, description: 'Nứt dọc mặt đường đoạn Km12+300.',
        receivedAt: '2026-12-07T02:05:00Z', reporterDisplayName: 'Nguyễn Văn An',
        originalEvidence: [{
          evidenceId: evidenceA,
          locationSource: 'EXIF',
          location: {latitude: 10.7769, longitude: 106.7009, accuracyMeters: 5},
        }],
        supplements: [],
      },
      [reportB]: {
        caseId: caseA, reportId: reportB, description: 'Phản ánh trùng vị trí Km12+300 chiều ngược lại.',
        receivedAt: '2026-12-07T02:15:00Z', reporterDisplayName: 'Lê Thị Bình',
        originalEvidence: [],
        supplements: [],
      },
    };

    await page.route('**/api/v1/cases?*', r => r.fulfill({json: {
      items: [stateA, stateB],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/cases/${caseA}`, r => r.fulfill({
      headers: {ETag: `"${stateA.version}"`},
      json: stateA,
    }));
    await page.route(`**/api/v1/cases/${caseA}/reports*`, r => r.fulfill({
      json: stateA.reportIds.map(id => reportDetails[id]).filter(Boolean),
    }));

    const linkCalls: Array<{key: string; etag: string; csrf: string; body: unknown}> = [];
    await page.route(`**/api/v1/cases/${caseA}/report-links`, async r => {
      const req = r.request();
      const entry = {
        key: req.headers()['idempotency-key'] ?? '',
        etag: req.headers()['if-match'] ?? '',
        csrf: req.headers()['x-csrf-token'] ?? '',
        body: req.postDataJSON(),
      };
      linkCalls.push(entry);
      expect(entry.key).toBeTruthy();
      expect(entry.csrf).toBe('fixture-csrf');
      expect(entry.body).toEqual({
        reportIds: [reportB],
        sourceCaseVersions: {[caseB]: stateB.version},
        reason: 'Hai phản ánh thuộc cùng một điểm hư hỏng Km12+300.',
      });
      if (linkCalls.length === 1) return r.abort();
      if (linkCalls.length === 2) {
        expect(linkCalls[1]).toEqual(linkCalls[0]);
        stateA = {...stateA, version: v2};
        return r.fulfill({status: 412, json: {code: 'concurrency_conflict'}});
      }
      expect(linkCalls[2].etag).toBe(`"${v2}"`);
      expect(linkCalls[2].key).not.toBe(linkCalls[0].key);
      stateA = {...stateA, version: v3, reportIds: [reportA, reportB]};
      stateB = {...stateB, status: 'LINKED', version: v2, reportIds: []};
      return r.fulfill({status: 200, headers: {ETag: `"${v3}"`}, json: stateA});
    });

    let splitCalled = false;
    await page.route(`**/api/v1/cases/${caseA}/report-splits`, async r => {
      splitCalled = true;
      const req = r.request();
      expect(req.headers()['if-match']).toBe(`"${v3}"`);
      expect(req.headers()['idempotency-key']).toBeTruthy();
      expect(req.headers()['x-csrf-token']).toBe('fixture-csrf');
      expect(req.postDataJSON()).toEqual({
        reportIds: [reportB],
        reason: 'Kiểm tra hiện trường xác định thuộc lý trình khác nên tách hồ sơ.',
      });
      stateA = {...stateA, version: v4, reportIds: [reportA]};
      return r.fulfill({
        status: 201,
        headers: {ETag: `"${v1}"`},
        json: {
          id: splitCaseId, projectId: project, status: 'OPEN', version: v1,
          reportIds: [reportB], defectIds: [], createdAt: '2026-12-07T03:00:00Z',
        },
      });
    });

    let concludeCalled = false;
    await page.route(`**/api/v1/cases/${caseA}/conclusions`, async r => {
      concludeCalled = true;
      const req = r.request();
      expect(req.headers()['if-match']).toBe(`"${v4}"`);
      expect(req.headers()['idempotency-key']).toBeTruthy();
      expect(req.headers()['x-csrf-token']).toBe('fixture-csrf');
      expect(req.postDataJSON()).toEqual({
        outcome: 'CONFIRMED',
        defectIds: [defectA],
        evidenceIds: [evidenceA],
        reason: 'Đã đối chiếu ảnh hiện trường và xác nhận khiếm khuyết nứt dọc.',
      });
      stateA = {
        ...stateA,
        status: 'CONCLUDED',
        version: v5,
        defectIds: [defectA],
        conclusion: {
          id: '55900000-0000-4000-8000-000000000099',
          outcome: 'CONFIRMED',
          reason: 'Đã đối chiếu ảnh hiện trường và xác nhận khiếm khuyết nứt dọc.',
          concludedAt: '2026-12-07T03:10:00Z',
          defectIds: [defectA],
          evidenceIds: [evidenceA],
        },
      };
      return r.fulfill({status: 200, headers: {ETag: `"${v5}"`}, json: stateA});
    });

    let publishCalled = false;
    await page.route(`**/api/v1/cases/${caseA}/publications`, async r => {
      publishCalled = true;
      const req = r.request();
      expect(req.headers()['if-match']).toBe(`"${v5}"`);
      expect(req.headers()['idempotency-key']).toBeTruthy();
      expect(req.headers()['x-csrf-token']).toBe('fixture-csrf');
      expect(req.postDataJSON()).toEqual({
        reportIds: [reportA],
        defectIds: [defectA],
        evidenceIds: [evidenceA],
        summary: 'Đơn vị quản lý tuyến đang triển khai vá nứt mặt đường tại Km12+300.',
        repairProgressStatus: 'IN_PROGRESS',
      });
      stateA = {...stateA, version: v6};
      return r.fulfill({
        status: 201,
        headers: {ETag: `"${v6}"`},
        json: {id: publicationA, caseId: caseA, status: 'PUBLISHED', version: v6},
      });
    });

    await page.goto(`/#/pm/projects/${project}/cases?caseId=${caseA}`);
    await expect(page.getByText('Nứt dọc mặt đường đoạn Km12+300.')).toBeVisible();

    // 1. Link reports (with network replay + 412 refresh keeping inputs + success)
    await page.getByRole('tab', {name: 'Gộp phản ánh'}).click();
    const linkReason = page.getByLabel('Lý do gộp phản ánh');
    await linkReason.fill('Hai phản ánh thuộc cùng một điểm hư hỏng Km12+300.');
    await page.getByRole('button', {name: 'Xác nhận gộp phản ánh'}).click();
    await expect(page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'})).toBeVisible();
    await page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
    await expect(page.getByRole('alert')).toContainText('Hồ sơ vừa thay đổi');
    await expect(linkReason).toHaveValue('Hai phản ánh thuộc cùng một điểm hư hỏng Km12+300.');
    await page.getByRole('button', {name: 'Xác nhận gộp phản ánh'}).click();
    await expect(page.getByText('Đã gộp phản ánh vào hồ sơ hiện tại.')).toBeVisible();
    await expect(page.getByText('Phản ánh trùng vị trí Km12+300 chiều ngược lại.')).toBeVisible();
    await assertPmDomQuality(page);

    // 2. Split report into separate case
    await page.getByRole('tab', {name: 'Tách hồ sơ'}).click();
    await page.getByLabel('Lý do tách hồ sơ').fill('Kiểm tra hiện trường xác định thuộc lý trình khác nên tách hồ sơ.');
    await page.getByRole('button', {name: 'Xác nhận tách hồ sơ'}).click();
    await expect(page.getByText('Đã tách phản ánh sang hồ sơ mới.')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Mở hồ sơ mới tách'})).toBeVisible();
    expect(splitCalled).toBe(true);
    await assertPmDomQuality(page);

    // 3. Conclude case (CONFIRMED)
    await page.getByRole('tab', {name: 'Kết luận'}).click();
    await page.getByLabel('Nhập mã khiếm khuyết để thêm').fill(defectA);
    await page.getByRole('button', {name: 'Thêm mã'}).click();
    await page.getByLabel('Lý do kết luận').fill('Đã đối chiếu ảnh hiện trường và xác nhận khiếm khuyết nứt dọc.');
    await page.getByRole('button', {name: 'Xác nhận kết luận'}).click();
    await expect(page.getByText('Đã ghi nhận kết luận cho hồ sơ phản ánh.')).toBeVisible();
    await expect(page.getByLabel('Kết luận hồ sơ hiện tại')).toContainText('Xác nhận có khiếm khuyết');
    expect(concludeCalled).toBe(true);
    await assertPmDomQuality(page);

    // 4. Publish case result
    await page.getByRole('tab', {name: 'Công bố'}).click();
    await page.getByLabel('Tiến độ sửa chữa đính kèm (tùy chọn)').selectOption('IN_PROGRESS');
    await page.getByLabel('Nội dung công bố kết quả').fill('Đơn vị quản lý tuyến đang triển khai vá nứt mặt đường tại Km12+300.');
    await page.getByRole('button', {name: 'Công bố kết quả xử lý'}).click();
    await expect(page.getByText('Đã công bố kết quả xử lý phản ánh.')).toBeVisible();
    expect(publishCalled).toBe(true);
    await assertPmDomQuality(page);

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });

  test('xác nhận vị trí đối chiếu báo cáo (GET on-demand, POST replay, 409 refresh giữ input, GET đọc lại) · 1920x1080 & 1280x800', async ({page}) => {
    await page.setViewportSize({width: 1920, height: 1080});
    const pageErrors: string[] = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await mockPmSession(page, project, {managePmCases: true});

    await page.route('**/api/v1/cases?*', r => r.fulfill({json: {
      items: [{
        id: caseA, projectId: project, status: 'OPEN', version: v1,
        reportIds: [reportA], defectIds: [], createdAt: '2026-12-07T02:00:00Z',
      }],
      nextCursor: null,
    }}));
    await page.route(`**/api/v1/cases/${caseA}`, r => r.fulfill({json: {
      id: caseA, projectId: project, status: 'OPEN', version: v1,
      reportIds: [reportA], defectIds: [], createdAt: '2026-12-07T02:00:00Z',
    }}));
    await page.route(`**/api/v1/cases/${caseA}/reports*`, r => r.fulfill({json: [{
      caseId: caseA, reportId: reportA, description: 'Sụt lún lề đường gần cầu vượt.',
      receivedAt: '2026-12-07T02:05:00Z', reporterDisplayName: 'Phạm Quốc Huy',
      originalEvidence: [{
        evidenceId: evidenceA,
        locationSource: 'CAPTURE',
        location: {latitude: 10.7769, longitude: 106.7009, accuracyMeters: 3.2},
      }],
      supplements: [],
    }]}));

    let matchingState = {
      reportId: reportA,
      sourceVersion: 'src-v1',
      geometryVersion: 'geom-v1',
      status: 'GPS_UNCONFIRMED',
      confirmation: null as null | {
        id: string;
        sequence: number;
        actorId: string;
        confirmedAt: string;
        reason: string;
        evidenceId: string | null;
        segmentIds: string[];
        latitude: number | null;
        longitude: number | null;
        accuracyMeters: number | null;
      },
      evidence: [{
        evidenceId: evidenceA,
        latitude: 10.7769,
        longitude: 106.7009,
        accuracyMeters: 3.2,
        locationSource: 'CAPTURE',
      }],
    };

    let getCount = 0;
    const postCalls: Array<{key: string; csrf: string; body: unknown}> = [];
    await page.route(`**/api/v1/projects/${project}/reports/${reportA}/matching-location`, async r => {
      const req = r.request();
      if (req.method() === 'GET') {
        getCount += 1;
        return r.fulfill({json: matchingState});
      }
      const entry = {
        key: req.headers()['idempotency-key'] ?? '',
        csrf: req.headers()['x-csrf-token'] ?? '',
        body: req.postDataJSON(),
      };
      postCalls.push(entry);
      expect(entry.key).toBeTruthy();
      expect(entry.csrf).toBe('fixture-csrf');
      if (postCalls.length === 1) return r.abort();
      if (postCalls.length === 2) {
        expect(postCalls[1]).toEqual(postCalls[0]);
        matchingState = {...matchingState, sourceVersion: 'src-v2', geometryVersion: 'geom-v2'};
        return r.fulfill({status: 409, json: {code: 'candidate_stale'}});
      }
      expect(postCalls[2].key).not.toBe(postCalls[0].key);
      expect(postCalls[2].body).toEqual({
        sourceVersion: 'src-v2',
        geometryVersion: 'geom-v2',
        evidenceId: evidenceA,
        segmentIds: [segmentA],
        reason: 'Xác nhận ảnh GPS gốc và đoạn tuyến tương ứng.',
      });
      matchingState = {
        ...matchingState,
        status: 'GPS_CONFIRMED',
        confirmation: {
          id: confirmationA,
          sequence: 1,
          actorId: actorPm,
          confirmedAt: '2026-12-07T04:00:00Z',
          reason: 'Xác nhận ảnh GPS gốc và đoạn tuyến tương ứng.',
          evidenceId: evidenceA,
          segmentIds: [segmentA],
          latitude: 10.7769,
          longitude: 106.7009,
          accuracyMeters: 3.2,
        },
      };
      return r.fulfill({status: 200, json: matchingState});
    });

    await page.goto(`/#/pm/projects/${project}/cases?caseId=${caseA}`);
    await expect(page.getByText('Sụt lún lề đường gần cầu vượt.')).toBeVisible();
    expect(getCount).toBe(0);

    await page.getByRole('button', {name: 'Xác nhận vị trí đối chiếu'}).click();
    await expect(page.getByText('Có GPS, chưa xác nhận đối chiếu')).toBeVisible();
    expect(getCount).toBe(1);

    await page.getByLabel('Nhập mã đoạn tuyến để thêm').fill(segmentA);
    await page.getByRole('button', {name: 'Thêm đoạn'}).click();
    const reasonField = page.getByLabel('Lý do xác nhận vị trí đối chiếu');
    await reasonField.fill('Xác nhận ảnh GPS gốc và đoạn tuyến tương ứng.');
    await page.getByRole('button', {name: 'Lưu vị trí đối chiếu'}).click();

    await expect(page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'})).toBeVisible();
    await page.getByRole('button', {name: 'Gửi lại cùng yêu cầu'}).click();
    await expect(page.getByRole('alert')).toContainText('Hồ sơ vừa thay đổi');
    await expect(reasonField).toHaveValue('Xác nhận ảnh GPS gốc và đoạn tuyến tương ứng.');

    await page.getByRole('button', {name: 'Lưu vị trí đối chiếu'}).click();
    await expect(page.getByText('Đã xác nhận vị trí đối chiếu cho báo cáo.')).toBeVisible();
    await expect(page.getByText('Đã xác nhận tọa độ GPS')).toBeVisible();
    await expect(page.getByText('Lần xác nhận #1')).toBeVisible();
    expect(getCount).toBeGreaterThanOrEqual(3);
    await assertPmDomQuality(page);

    await page.setViewportSize({width: 1280, height: 800});
    await assertPmDomQuality(page);
    expect(pageErrors).toEqual([]);
  });
});
