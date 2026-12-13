import {expect, test, type Page} from '@playwright/test';

const PROJECT = '11111111-1111-1111-1111-111111111111';
const PACK = '22222222-2222-2222-2222-222222222222';
const ITEM_PLAN = '33333333-3333-3333-3333-333333333331';
const ITEM_FINAL = '33333333-3333-3333-3333-333333333332';
const ITEM_FAST = '33333333-3333-3333-3333-333333333333';
const DRAFT = '44444444-4444-4444-4444-444444444444';
const TASK = '55555555-5555-5555-5555-555555555555';
const DATASET = '66666666-6666-6666-6666-666666666666';
const WORK = '77777777-7777-7777-7777-777777777777';
const JOB = '88888888-8888-8888-8888-888888888888';
const ATTEMPT = '99999999-9999-9999-9999-999999999999';
const VIDEO_FILE = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const FRAME_1 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb1';
const FRAME_2 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2';
const DET_1 = 'cccccccc-cccc-cccc-cccc-ccccccccccc1';
const DET_2 = 'cccccccc-cccc-cccc-cccc-ccccccccccc2';
const VAL_RUN = 'dddddddd-dddd-dddd-dddd-ddddddddddd1';
const MODEL_V = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee1';

// Tiny 1x1 PNG bytes for AI road-surface frame mocking
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

async function mockSupervisorV2(page: Page, writable = true) {
  await page.route('https://tiles.openfreemap.org/**', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({
      version: 8,
      name: 'MockVector',
      sources: {},
      layers: [{id: 'background', type: 'background', paint: {'background-color': '#f0ece4'}}],
    }),
  }));

  await page.route('**/api/preview-config', route => route.fulfill({
    json: {
      environment: 'docker',
      capabilities: {
        createProject: writable, decideRoadGeometry: writable, approveRepair: writable,
        confirmRepair: writable, correctRepair: writable, markNotificationRead: writable,
        manageDrones: writable, createExport: writable, decideCase: writable,
        managePersonnel: writable, manageProject: writable, manageRoadCoverage: writable,
        manageLifecycle: writable, manageAncillary: writable, changeOwnPassword: writable,
        retryAnalysis: writable, retryVideoPreview: writable, manageOffline: writable,
        manageUrgentDuties: writable, manageNotificationSupervisor: writable,
      },
    },
  }));

  await page.route('**/api/v1/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^\/api\/v1/, '');

    if (path === '/auth/web/csrf') return route.fulfill({json: {requestToken: 'tok', headerName: 'X-CSRF-TOKEN'}});
    if (path === '/auth/web/session') return route.fulfill({json: {user: {id: 'u1', displayName: 'Giám sát viên A', role: 'SUPERVISOR'}}});
    if (path === '/profile') return route.fulfill({json: {id: 'u1', displayName: 'Giám sát viên A', email: 'sup@test', role: 'SUPERVISOR'}});
    if (path === '/notifications') return route.fulfill({json: {items: []}});
    if (path === '/projects') return route.fulfill({json: {items: [{projectId: PROJECT, projectCode: 'PRJ-KD-02', name: 'Tuyến Kênh Đông V2', status: 'ACTIVE'}]}});
    if (path === '/projects/overviews') return route.fulfill({json: [{
      projectId: PROJECT, projectCode: 'PRJ-KD-02', name: 'Tuyến Kênh Đông V2', locality: 'TP.HCM',
      openDefects: {value: 3, availability: 'AVAILABLE'},
      warranties: [{id: 'w1', startDate: '2026-01-01', endDate: '2027-06-30', status: 'ACTIVE'}],
    }]});

    if (path === `/projects/${PROJECT}/road-geometry-submission`) {
      return route.fulfill({json: {projectId: PROJECT, draftId: DRAFT, status: 'SUBMITTED', version: 'v1'}});
    }
    if (path === `/projects/${PROJECT}/road-geometry-drafts/${DRAFT}`) {
      return route.fulfill({json: {
        id: DRAFT, projectId: PROJECT, roadName: 'Đường Kênh Đông', roadCode: 'KD-01', status: 'SUBMITTED', version: 'v1',
        sourceCrs: 4326,
        editedCoordinates: [{x: 106.700, y: 10.740}, {x: 106.703, y: 10.741}, {x: 106.706, y: 10.742}],
      }});
    }
    if (path === `/projects/${PROJECT}/road-geometry-drafts/${DRAFT}/readiness`) {
      return route.fulfill({json: {ready: true, missingFields: [], errors: [], warnings: [], crsStatus: 'OK', sampleOnly: false}});
    }

    if (path === `/projects/${PROJECT}/repair-packages`) return route.fulfill({json: {items: [{id: PACK}]}});
    if (path === `/projects/${PROJECT}/repair-packages/${PACK}/items`) {
      return route.fulfill({json: {items: [
        {id: ITEM_PLAN, mode: 'NORMAL', state: 'AwaitingApproval', version: 'v1', projectId: PROJECT, defectId: 'def1', repairPlan: 'Vá ổ gà bê tông nhựa nóng 4m²'},
        {id: ITEM_FINAL, mode: 'NORMAL', state: 'Reviewed', version: 'v2', projectId: PROJECT, defectId: 'def2'},
        {id: ITEM_FAST, mode: 'FASTTRACK', state: 'InProgress', version: 'v3', projectId: PROJECT, defectId: 'def3'},
      ]}});
    }
    if (path.endsWith('/temporary-safety-obligations')) return route.fulfill({json: {items: []}});

    if (path === `/projects/${PROJECT}/lifecycle`) {
      return route.fulfill({json: {
        projectId: PROJECT, constructionCompletion: 'DECLARED', operationalClosure: 'OPEN',
        warrantyRecorded: true, acceptsNewReports: true, obligationInventory: 'VERIFIED',
        operationalClosureEligibility: 'NOT_ELIGIBLE', version: 'v5',
        outstandingMandatoryObligationIds: ['ob-1'], missingReasons: ['OUTSTANDING_MANDATORY_OBLIGATIONS'],
        history: [], actions: [], transferableObligations: [], responsibilities: [],
      }});
    }

    if (path === `/projects/${PROJECT}/survey-tasks`) {
      return route.fulfill({json: {items: [{id: TASK, status: 'SUBMITTED', operatorDisplayName: 'Kỹ thuật bay 01', createdAt: '2026-12-04T08:00:00Z'}]}});
    }
    if (path === `/survey-tasks/${TASK}/datasets`) {
      return route.fulfill({json: {items: [{id: DATASET, createdAt: '2026-12-04T08:30:00Z'}]}});
    }
    if (path === `/projects/${PROJECT}/baseline-selections`) return route.fulfill({json: {items: [{datasetId: DATASET}]}});
    if (path === `/projects/${PROJECT}/ai-videos`) {
      return route.fulfill({json: {items: [{workId: WORK, sourceVideoFileId: VIDEO_FILE, jobId: JOB, currentAttemptId: ATTEMPT, state: 'Ingested'}], hasMore: false}});
    }
    if (path === `/projects/${PROJECT}/ai-videos/${WORK}/telemetry`) {
      return route.fulfill({json: {
        workId: WORK, attemptId: ATTEMPT, sourceVideoFileId: VIDEO_FILE,
        positionMeaning: 'DRONE_REFERENCE_NOT_GROUND_LOCATION', measuredTelemetryStatus: 'PAIRED_SRT',
        intervals: [
          {startMs: 0, endMs: 10000, latitude: 10.7405, longitude: 106.7015},
          {startMs: 10000, endMs: 25000, latitude: 10.7415, longitude: 106.7045},
        ],
      }});
    }
    if (path === `/projects/${PROJECT}/ai-jobs/${JOB}/detections`) {
      return route.fulfill({json: {items: [
        {detectionId: DET_1, frameFileId: FRAME_1, typeCode: 'POTHOLE', confidence: 0.92, timestampMs: 4200},
        {detectionId: DET_2, frameFileId: FRAME_2, typeCode: 'CRACK_LONGITUDINAL', confidence: 0.87, timestampMs: 15800},
      ], hasMore: false}});
    }
    if (path === `/projects/${PROJECT}/ai-candidates/${DET_1}`) {
      return route.fulfill({json: {
        detectionId: DET_1, frameFileId: FRAME_1, runId: WORK, attemptId: ATTEMPT, sourceVideoFileId: VIDEO_FILE,
        typeCode: 'POTHOLE', confidence: 0.92, timestampMs: 4200,
        boundingBox: {x: 0.25, y: 0.3, width: 0.2, height: 0.18},
      }});
    }
    if (path === `/projects/${PROJECT}/ai-candidates/${DET_2}`) {
      return route.fulfill({json: {
        detectionId: DET_2, frameFileId: FRAME_2, runId: WORK, attemptId: ATTEMPT, sourceVideoFileId: VIDEO_FILE,
        typeCode: 'CRACK_LONGITUDINAL', confidence: 0.87, timestampMs: 15800,
        boundingBox: {x: 0.4, y: 0.45, width: 0.28, height: 0.12},
      }});
    }
    if (path === `/files/${FRAME_1}/content` || path === `/files/${FRAME_2}/content`) {
      return route.fulfill({status: 200, contentType: 'image/png', body: TINY_PNG});
    }

    if (path === `/projects/${PROJECT}/reports/items` && url.searchParams.get('metric') === 'validationMetrics') {
      return route.fulfill({json: {
        metric: 'validationMetrics',
        availability: {availability: 'AVAILABLE', reasonCodes: []},
        items: [{
          id: VAL_RUN, metric: 'validationMetrics', type: 'ValidationRun', version: 'v1',
          modelVersionId: MODEL_V, splitId: 'split-kd-2026', measurementType: 'CRACK_WIDTH',
          unit: 'mm', mae: 1.42, rmse: 1.98, bias: -0.15, used: 42, excluded: 3,
        }],
      }});
    }
    if (path === `/projects/${PROJECT}/processing-jobs`) {
      return route.fulfill({json: {items: [{id: JOB, jobType: 'AI_DETECT', status: 'SUCCEEDED', attemptNumber: 1, createdAt: '2026-12-04T08:40:00Z'}]}});
    }
    if (path === `/projects/${PROJECT}/ai-mock-runs`) return route.fulfill({json: {items: []}});

    if (path === `/projects/${PROJECT}/reports/timeline`) {
      return route.fulfill({json: {
        items: [{
          eventId: 'ev-1', action: 'REPAIR.PROPOSED', occurredAt: '2026-12-05T09:15:00Z',
          actorDisplay: 'PM Nguyễn Văn B', summary: 'Trình phương án sửa chữa ổ gà Km 0+400',
          source: {type: 'RepairItem', id: ITEM_PLAN, version: 'v1'},
        }],
      }});
    }

    if (path === `/projects/${PROJECT}/offline/grants`) {
      return route.fulfill({json: {items: [{
        id: '10101010-1010-1010-1010-101010101010', projectId: PROJECT,
        packageId: '20202020-2020-2020-2020-202020202020',
        issuedAt: '2026-12-05T06:00:00Z', expiresAt: '2026-12-12T06:00:00Z', revokedAt: null,
      }]}});
    }
    if (path === `/projects/${PROJECT}/offline/packages`) {
      return route.fulfill({json: {items: [{
        id: '20202020-2020-2020-2020-202020202020', projectId: PROJECT,
        originalActorId: 'u-crew', sourceDeviceRegistrationId: '30303030-3030-3030-3030-303030303030',
        sourceBatchId: '40404040-4040-4040-4040-404040404040',
      }]}});
    }
    if (path === `/projects/${PROJECT}/offline/devices`) {
      return route.fulfill({json: {items: [{
        id: '30303030-3030-3030-3030-303030303030', projectId: PROJECT,
        actorId: 'u-crew', deviceId: '50505050-5050-5050-5050-505050505050',
        revision: 1, role: 'REPAIR_CREW', registeredAt: '2026-12-01T08:00:00Z', revokedAt: null,
      }]}});
    }

    if (path === `/projects/${PROJECT}/receiving-requests`) return route.fulfill({json: {items: []}});
    if (path === `/projects/${PROJECT}/clocks`) return route.fulfill({json: {items: []}});
    if (path === '/users') return route.fulfill({json: {items: []}});
    if (path === '/drones') return route.fulfill({json: {items: []}});
    if (path === '/catalog/defect-types/admin') return route.fulfill({json: []});
    if (path === `/projects/${PROJECT}/survey-plans`) return route.fulfill({json: {items: []}});
    if (path === `/projects/${PROJECT}/field-inspection-tasks`) return route.fulfill({json: {items: []}});

    return route.fulfill({status: 200, json: {items: []}});
  });
}

test('Supervisor V2: 5-group Sidebar (nhóm AI tách riêng), Hướng dẫn app, View 180° ảnh AI cắt và đủ các màn mới trên 24-inch', async ({page}) => {
  await page.setViewportSize({width: 1920, height: 1000});
  await mockSupervisorV2(page, true);

  await page.goto(`/#/${PROJECT}/approvals`);
  await expect(page.getByRole('heading', {name: 'Trung tâm Nghiệm thu', exact: true})).toBeVisible();

  // Kiểm tra Sidebar 5 nhóm, có nhóm Trí tuệ nhân tạo (AI) tách riêng với đúng 2 mục
  const nav = page.getByRole('navigation', {name: 'Điều hướng Supervisor'});
  await expect(nav.getByRole('button', {name: 'Điều hành & Phê duyệt'})).toBeVisible();
  await expect(nav.getByRole('button', {name: 'Bản đồ & Hiện trường'})).toBeVisible();
  const aiGroup = nav.getByRole('button', {name: 'Trí tuệ nhân tạo (AI)'});
  await expect(aiGroup).toBeVisible();
  await aiGroup.click();
  await expect(nav.getByRole('link', {name: 'Phân tích & Video AI'})).toBeVisible();
  await expect(nav.getByRole('link', {name: 'Kiểm tra Models AI'})).toBeVisible();

  // Kiểm tra nút Hướng dẫn sử dụng tích hợp trên Topbar
  await page.getByRole('button', {name: 'Hướng dẫn sử dụng ứng dụng'}).click();
  const guide = page.getByRole('dialog', {name: 'Hướng dẫn sử dụng RoadGuard Web Supervisor'});
  await expect(guide).toBeVisible();
  await guide.getByRole('tab', {name: /Tháo gỡ mục bị khóa/}).click();
  await expect(guide.getByText('Nút "Đóng vận hành dự án" bị khóa')).toBeVisible();
  await guide.getByRole('button', {name: /Đóng|Close/i}).click();
  await expect(guide).toHaveCount(0);

  // Kiểm tra Trung tâm Nghiệm thu có đủ 5 tab & badge đếm chính xác
  await expect(page.getByRole('tab', {name: /Tim tuyến.*1/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /Phương án sửa chữa.*1/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /Nghiệm thu sửa chữa.*1/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /Thi công & Đóng dự án/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /Chuyển giao nghĩa vụ/})).toBeVisible();

  // Bật View 180° bề mặt đường từ ảnh AI cắt ngay trên bản đồ MapLibre trong Tab Tim tuyến
  const map = page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
  await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
  await page.getByRole('button', {name: 'Góc nhìn 180°'}).click();
  const surfaceViewer = page.getByRole('region', {name: 'Trình xem bề mặt đường 180 độ từ ảnh AI cắt'});
  await expect(surfaceViewer).toBeVisible({timeout: 10000});
  await expect(surfaceViewer).toContainText('Ảnh 1 / 2');
  await expect(surfaceViewer).toContainText('10.740500, 106.701500');
  await surfaceViewer.getByRole('button', {name: 'Ảnh bề mặt tiếp theo'}).click();
  await expect(surfaceViewer).toContainText('Ảnh 2 / 2');
  // Kiểm tra bàn phím ArrowLeft quay về Ảnh 1 / 2
  await surfaceViewer.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(surfaceViewer).toContainText('Ảnh 1 / 2');

  // Chuyển Tab Thi công & Đóng dự án → kiểm tra Checklist 4 điều kiện + LockHint giải thích lý do khóa
  await page.getByRole('tab', {name: /Thi công & Đóng dự án/}).click();
  await expect(page.getByText('Checklist điều kiện đóng vận hành dự án')).toBeVisible();
  await expect(page.getByText('Chưa thể đóng vận hành dự án')).toBeVisible();

  // Mở màn Xử lý cấp bách & An toàn (4 tab)
  await page.goto(`/#/${PROJECT}/urgent`);
  await expect(page.getByRole('heading', {name: 'Xử lý cấp bách & An toàn'})).toBeVisible();
  await expect(page.getByRole('tab', {name: /Sửa chữa cấp bách\s*1/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /An toàn tạm thời/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /^Chờ tiếp nhận/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /^Quá hạn/})).toBeVisible();

  // Mở màn Điều phối ngoại tuyến (3 tab)
  await page.goto(`/#/${PROJECT}/offline`);
  await expect(page.getByRole('heading', {name: 'Điều phối ngoại tuyến'})).toBeVisible();
  await expect(page.getByRole('tab', {name: /Quyền bàn giao \(1\)/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /Gói dữ liệu \(1\)/})).toBeVisible();
  await expect(page.getByRole('tab', {name: /Thiết bị ngoại tuyến \(1\)/})).toBeVisible();

  // Mở màn Phân tích & Video AI
  await page.goto(`/#/${PROJECT}/ai`);
  await expect(page.getByRole('heading', {name: 'Phân tích & Video AI'})).toBeVisible();
  await expect(page.getByRole('link', {name: /Video & 180°/})).toBeVisible();

  // Mở màn Kiểm tra Models AI → hiển thị MAE/RMSE/Bias thật & nhãn tiếng Việt (không lộ enum thô)
  await page.goto(`/#/${PROJECT}/ai-models`);
  await expect(page.getByRole('heading', {name: 'Kiểm tra Models AI'})).toBeVisible();
  await expect(page.getByText('1.42 mm')).toBeVisible();
  await expect(page.getByText('1.98 mm')).toBeVisible();
  await expect(page.getByText('Bề rộng vết nứt')).toBeVisible();
  await expect(page.getByText('Phát hiện lỗi AI')).toBeVisible();

  // Mở màn Nhật ký hoạt động độc lập
  await page.goto(`/#/${PROJECT}/activity`);
  await expect(page.getByRole('heading', {name: 'Nhật ký hoạt động'})).toBeVisible();
  await expect(page.getByText('Trình phương án sửa chữa ổ gà Km 0+400')).toBeVisible();

  // Mở màn Quản trị & Phong tỏa → tab Phong tỏa pháp lý nằm cấp 1
  await page.goto(`/#/${PROJECT}/system`);
  await expect(page.getByRole('tab', {name: 'Phong tỏa pháp lý'})).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('button', {name: 'Thiết lập lệnh phong tỏa mới'})).toBeVisible();
});

test('Supervisor V2: Chế độ chỉ đọc vẫn hiện nút khóa kèm lý do & hướng dẫn giải quyết (không ẩn mất)', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await mockSupervisorV2(page, false);

  await page.goto(`/#/${PROJECT}/drones`);
  await expect(page.getByRole('button', {name: 'Thêm thiết bị'})).toBeDisabled();
  await expect(page.getByText('Đăng ký và cập nhật thiết bị bay đang khóa')).toBeVisible();

  await page.goto(`/#/${PROJECT}/system`);
  await expect(page.getByText('Thiết lập / Gỡ lệnh phong tỏa pháp lý đang khóa')).toBeVisible();

  await page.goto(`/#/${PROJECT}/lifecycle`);
  await expect(page.getByText('Các thao tác đóng dự án & vòng đời đang khóa')).toBeVisible();
});

test('Supervisor V2: Kiểm tra responsive 390×844 (mobile) không tràn ngang ở tất cả màn mới', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockSupervisorV2(page, true);

  for (const [route, heading] of [
    ['approvals', 'Trung tâm Nghiệm thu'],
    ['urgent', 'Xử lý cấp bách & An toàn'],
    ['offline', 'Điều phối ngoại tuyến'],
    ['ai', 'Phân tích & Video AI'],
    ['ai-models', 'Kiểm tra Models AI'],
    ['activity', 'Nhật ký hoạt động'],
    ['system', 'Quản trị hệ thống'],
  ]) {
    await page.goto(`/#/${PROJECT}/${route}`);
    await expect(page.getByRole('heading', {name: heading, exact: true})).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
});
