import {expect, test} from '@playwright/test';
import {openSupervisor} from '../tools/test-profile.mjs';
import {checkDom, interact, observeUnexpectedErrors} from './stage-one-checks';

const calendarProject = '72f84201-c001-4000-8000-000000000001';
const coverageProject = '6f039840-13dd-4161-b7c5-7c318df89621';
const exportProject = '47478dec-1975-47e6-acc7-13b9a6fd9c42';
const longProject = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const flight = {
  project: 'b3a871ad-97f6-4d32-921e-aaa5a5ccaceb',
  task: 'e4c5b41b-c80b-43be-8ce1-28094f7aa066',
  dataset: 'a049bd62-025c-4343-a679-938a9e7f89ba',
  work: '338a278a-03be-48b1-951d-bf156a36c9b5',
  pack: 'e74854d4-28d2-4696-af4b-97f6ff0fa470',
  item: '90444660-95ed-4c1c-bacc-a8acf3e8730c',
};

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test.describe(`Chặng 4 · ${width}×${height}`, () => {
    test.use({viewport: {width, height}, reducedMotion: 'reduce'});

    test('F3 · ResourceState chỉ có đúng 1 role=alert duy nhất (503 có Thử tải lại, 403 không có) · mock', async ({page}, info) => {
      await openSupervisor(page);
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      let step = 0;
      await page.route('**/api/v1/drones*', async route => {
        step += 1;
        if (step === 1) {
          await pending;
          await route.fulfill({status: 503, json: {code: 'fixture_drones_down', correlationId: calendarProject}});
          return;
        }
        if (new URL(route.request().url()).searchParams.has('status')) {
          await route.fulfill({status: 403, json: {code: 'forbidden_scope'}});
          return;
        }
        await route.fulfill({status: 200, json: {items: []}});
      });

      await page.goto(`/#/${calendarProject}/drones`);
      const main = page.locator('main');
      try {
        await expect(main.getByRole('status').filter({hasText: 'Đang tải danh sách thiết bị'})).toBeVisible();
        await checkDom(page, info, 's4-f3-loading-mock');
      } finally {
        release();
      }

      // Strictly 1 role=alert (no nested alert!), no "Chi tiết kỹ thuật", and no raw HTTP/snake_case/UUID
      const alert = main.getByRole('alert');
      await expect(alert).toHaveCount(1);
      await expect(alert).toContainText('Chưa tải được dữ liệu');
      await expect(alert.locator('details, summary')).toHaveCount(0);
      await expect(alert).not.toContainText(/Chi tiết kỹ thuật|HTTP\s*\d{3}|503|fixture_drones_down|72f84201|[a-f0-9]{8}-[a-f0-9]{4}-/i);
      await checkDom(page, info, 's4-f3-single-alert-503-mock');

      await interact(main.getByRole('button', {name: 'Thử tải lại'}), page, info, 's4-f3-retry-empty-mock', async () => {
        await expect(main.getByText('Chưa có thiết bị.', {exact: true})).toBeVisible();
      });

      await main.getByRole('combobox', {name: 'Trạng thái'}).selectOption('ACTIVE');
      await expect(main.getByRole('alert')).toHaveCount(1);
      await expect(main.getByRole('alert')).toContainText('Bạn chưa được cấp quyền xem hồ sơ này');
      await expect(main.getByRole('alert').locator('details, summary')).toHaveCount(0);
      await expect(main.getByRole('alert')).not.toContainText(/Chi tiết kỹ thuật|HTTP\s*\d{3}|403|forbidden_scope/i);
      await expect(main.getByRole('button', {name: 'Thử tải lại'})).toHaveCount(0);
      await checkDom(page, info, 's4-f3-single-alert-403-mock');
    });

    test('F1 · Lịch có hành động Cần duyệt, Kế hoạch bay (2 lượt cùng ngày) & empty state rõ phạm vi · mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const planId = '7851f7ed-edda-4fb1-b6e0-620c77557740';
      const todayIso = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
      const occ1 = '7851f7ed-edda-4fb1-b6e0-620c77557741';
      const occ2 = '7851f7ed-edda-4fb1-b6e0-620c77557742';

      await page.route(url => url.pathname.endsWith(`/projects/${calendarProject}/survey-plans`), route =>
        route.fulfill({status: 200, json: {items: [{id: planId}]}}));
      await page.route(url => url.pathname === `/api/v1/survey-plans/${planId}`, route =>
        route.fulfill({
          status: 200,
          json: {
            projectId: calendarProject,
            id: planId,
            status: 'PLANNED',
            plannedAt: `${todayIso}T08:00:00+07:00`,
            occurrences: [
              {id: occ1, plannedStartAt: `${todayIso}T08:00:00+07:00`, status: 'PLANNED', version: 'v1'},
              {id: occ2, plannedStartAt: `${todayIso}T09:00:00+07:00`, status: 'PLANNED', version: 'v2'},
            ],
          },
        }));

      await page.goto(`/#/${calendarProject}`);
      const main = page.locator('main');
      await interact(main.locator('.agendaPriorityStrip').getByRole('button', {name: /Cần duyệt/}), page, info, 's4-f1-approvals-focus', async () => {
        await expect(main.getByRole('heading', {name: 'Cần duyệt'})).toBeFocused();
      });

      const listBtn = main.getByRole('group', {name: 'Chế độ xem lịch'}).getByRole('button', {name: 'Danh sách'});
      await interact(listBtn, page, info, 's4-f1-list-plans', async () => {
        await expect(listBtn).toHaveAttribute('aria-pressed', 'true');
      });

      const planEvent = page.getByLabel('Lịch giám sát theo tuần').getByRole('button', {name: /08:00/}).first();
      await interact(planEvent, page, info, 's4-f1-plan-popover', async () => {
        await expect(page.getByRole('dialog').getByRole('link', {name: 'Mở hồ sơ chi tiết'})).toHaveAttribute('href', `#/${calendarProject}/plan/${planId}/${occ1}`);
      });
      await interact(page.getByRole('dialog').getByRole('link', {name: 'Mở hồ sơ chi tiết'}), page, info, 's4-f1-plan-detail', async () => {
        await expect(page).toHaveURL(new RegExp(`/plan/${planId}/${occ1}$`));
        await expect(main.getByRole('heading', {name: 'Thông tin lượt bay'})).toBeVisible();
      });
      await page.goBack();
      await expect(listBtn).toHaveAttribute('aria-pressed', 'true');
      await checkDom(page, info, 's4-f1-plan-back');
      expect(errors).toEqual([]);
    });

    test('F2 · Đường vào Khảo sát → Video AI tách rõ 3 trạng thái: chưa có clip, chưa có run, có run thật · Docker + mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const emptyClipTask = 'aaaa0000-1111-4111-8111-111111111111';
      const emptyRunDataset = 'bbbb0000-2222-4222-8222-222222222222';

      await page.route(url => url.pathname === `/api/v1/survey-tasks/${emptyClipTask}`, route =>
        route.fulfill({status: 200, json: {id: emptyClipTask, projectId: calendarProject, surveyType: 'PERIODIC', status: 'ASSIGNED'}}));
      await page.route(url => url.pathname === `/api/v1/survey-tasks/${emptyClipTask}/datasets`, route =>
        route.fulfill({status: 200, json: {items: []}}));
      await page.route(url => url.pathname === `/api/v1/datasets/${emptyRunDataset}`, route =>
        route.fulfill({status: 200, json: {projectId: calendarProject, surveyTaskId: emptyClipTask}}));
      await page.route(url => url.pathname === `/api/v1/datasets/${emptyRunDataset}/coverage`, route =>
        route.fulfill({status: 200, json: {methodVersion: '1', items: []}}));
      await page.route(url => url.pathname === `/api/v1/projects/${calendarProject}/ai-videos` && url.searchParams.get('datasetId') === emptyRunDataset, route =>
        route.fulfill({status: 200, json: {items: [], hasMore: false}}));

      // (a) Task with 0 clips → clear empty state
      await page.goto(`/#/${calendarProject}/surveys/${emptyClipTask}`);
      const main = page.locator('main');
      await expect(main.getByText('Chưa có lượt nộp video.')).toBeVisible();
      await checkDom(page, info, 's4-f2-no-clip-mock');

      // (b) Dataset with 0 runs → clear empty state + Back link to exact source task
      await page.goto(`/#/${calendarProject}/dataset/${emptyRunDataset}`);
      await expect(main.getByText('Chưa có lượt phân tích cho video đã nộp.')).toBeVisible();
      await expect(main.getByRole('link', {name: 'Về nhiệm vụ khảo sát'})).toHaveAttribute('href', `#/${calendarProject}/surveys/${emptyClipTask}`);
      await checkDom(page, info, 's4-f2-no-run-mock');

      // (c) Real Docker dataset with valid run → opens straight into player and Back returns to survey task
      await page.goto(`/#/${flight.project}/surveys/${flight.task}`);
      const dsLink = main.locator(`a[data-testid="dataset"][href="#/${flight.project}/dataset/${flight.dataset}"]`);
      await interact(dsLink, page, info, 's4-f2-real-run-player', async () => {
        await expect(main.getByRole('heading', {name: 'Video khảo sát'})).toBeVisible();
        await expect(page).toHaveURL(new RegExp(flight.work));
      });
      await page.goBack();
      await expect(dsLink).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('F4 · Một ProjectPicker duy nhất, đổi dự án từ hồ sơ sâu giữ section bỏ ID cũ, thu gọn sidebar · Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // Hidden on dashboard & profile
      await page.goto('/#/dashboard');
      await expect(page.locator('.supAccountBar .supProjectPickerWrap')).toHaveCount(0);
      await page.goto('/#/profile');
      await expect(page.locator('.supAccountBar .supProjectPickerWrap')).toHaveCount(0);

      // Deep dossier route: exactly 1 ProjectPicker, collapse/expand sidebar, switch project keeps section & drops old item ID
      await page.goto(`/#/${flight.project}/repairs/${flight.pack}/${flight.item}`);
      await expect(page.locator('.supAccountBar .supProjectPickerWrap')).toHaveCount(1);

      const collapseBtn = page.getByRole('button', {name: 'Thu gọn thanh điều hướng'});
      await interact(collapseBtn, page, info, 's4-f4-sidebar-collapsed', async () => {
        await expect(page.getByRole('button', {name: 'Mở rộng thanh điều hướng'}).or(page.getByRole('button', {name: 'Mở thanh điều hướng'})).first()).toBeVisible();
      });
      await interact(page.getByRole('button', {name: /Mở.*thanh điều hướng/}).first(), page, info, 's4-f4-sidebar-expanded', async () => {
        await expect(collapseBtn).toBeVisible();
      });

      const trigger = page.locator('.supAccountBar .supPickerTrigger');
      await interact(trigger, page, info, 's4-f4-picker-open', async () => {
        await expect(page.locator('#sup-project-popover')).toBeVisible();
      });
      const targetOption = page.locator('#sup-project-popover .supPickerCard').filter({hasText: 'Tân Hòa'}).first();
      await interact(targetOption, page, info, 's4-f4-switched-from-deep', async () => {
        await expect(page).toHaveURL(new RegExp(`#/${longProject}/repairs$`));
        await expect(page.locator('main').getByRole('heading', {name: 'Hồ sơ sửa chữa'})).toBeVisible();
        await expect(trigger.locator('.supPickerName')).toHaveAttribute('title', /Tân Hòa/);
      });
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${flight.item}$`));
      await checkDom(page, info, 's4-f4-back-deep');
      expect(errors).toEqual([]);
    });

    test('16B · Hồ sơ dự án 3 tab, 5 trạng thái dữ liệu, ghim hạn bảo hành, /lifecycle & form tạo dự án · Docker + mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // 1. Real Docker project with active warranty + 3 tabs + F5/Back + legacy /lifecycle
      await page.goto(`/#/${coverageProject}/project`);
      const main = page.locator('main');
      const pin = main.locator('.projectWarrantyPin');
      await expect(pin).toBeVisible();
      await expect(pin).toHaveAttribute('data-warranty-state', 'active');
      const pinTextBefore = (await pin.textContent()) ?? '';
      await checkDom(page, info, 's4-16b-project-info');

      await interact(main.getByRole('tab', {name: /Bàn giao & bảo hành/}), page, info, 's4-16b-tab-handover', async () => {
        await expect(page).toHaveURL(/tab=handover/);
        await expect(pin).toHaveText(pinTextBefore);
      });

      await interact(main.getByRole('tab', {name: 'Vòng đời'}), page, info, 's4-16b-tab-lifecycle', async () => {
        await expect(page).toHaveURL(/tab=lifecycle/);
        await expect(pin).toHaveText(pinTextBefore);
        await expect(main.locator('.lifecycleStepper')).toBeVisible();
      });

      await page.reload();
      await expect(main.getByRole('tab', {name: 'Vòng đời'})).toHaveAttribute('aria-selected', 'true');
      await page.goto(`/#/${coverageProject}/lifecycle`);
      await expect(main.getByRole('tab', {name: 'Vòng đời'})).toHaveAttribute('aria-selected', 'true');
      await checkDom(page, info, 's4-16b-legacy-lifecycle');

      // 2. Long name project (Docker)
      await page.goto(`/#/${longProject}/project`);
      await expect(main.locator('.projectDetails h1')).toContainText('Tân Hòa');
      await checkDom(page, info, 's4-16b-long-name-docker');

      // 3. Loading → 503 Error → Retry → Empty (missing warranty) & Expired warranty + Read-only
      let releaseOv!: () => void;
      const holdOv = new Promise<void>(resolve => { releaseOv = resolve; });
      let ovMode: 'hold-fail' | 'empty' | 'expired' = 'hold-fail';
      await page.route(url => url.pathname.endsWith('/projects/overviews'), async route => {
        if (ovMode === 'hold-fail') {
          await holdOv;
          await route.fulfill({status: 503, json: {code: 'overview_unavailable'}});
          return;
        }
        if (ovMode === 'empty') {
          await route.fulfill({status: 200, json: [{projectId: calendarProject, locality: '', version: '1', warranties: []}]});
          return;
        }
        await route.fulfill({status: 200, json: [{projectId: calendarProject, locality: 'TP.HCM', version: '1', warranties: [{id: 'w-1', startDate: '2024-01-01', endDate: '2025-01-01', status: 'EXPIRED'}]}]});
      });

      await page.goto(`/#/${calendarProject}/project`);
      try {
        await expect(main.locator('.projectWarrantyPin')).toHaveAttribute('data-warranty-state', 'loading');
        await checkDom(page, info, 's4-16b-loading-mock');
      } finally {
        releaseOv();
      }
      await expect(main.getByRole('alert')).toHaveCount(1);
      await expect(main.locator('.projectWarrantyPin')).toHaveAttribute('data-warranty-state', 'error');
      await expect(main.locator('.projectWarrantyPin')).toContainText('Chưa tải được thông tin bảo hành');
      await checkDom(page, info, 's4-16b-error-mock');

      ovMode = 'empty';
      await interact(main.locator('.projectWarrantyPin').getByRole('button', {name: 'Thử tải lại bảo hành'}), page, info, 's4-16b-missing-warranty-mock', async () => {
        await expect(main.locator('.projectWarrantyPin')).toHaveAttribute('data-warranty-state', 'missing');
      });

      ovMode = 'expired';
      await page.reload();
      await expect(main.locator('.projectWarrantyPin')).toHaveAttribute('data-warranty-state', 'expired');
      await checkDom(page, info, 's4-16b-warranty-expired-mock');

      // 4. Create Project form: date & invalid %PDF- header validation without mutating BE
      await page.goto('/#/projects/new');
      await expect(main.getByText('Định dạng: PDF (.pdf) · Dung lượng tối đa: 20 MB.')).toBeVisible();
      await main.locator('input[name="name"]').fill('Dự án kiểm thử cục bộ');
      await main.locator('input[name="code"]').fill('TEST-LOCAL-16B');
      const pmSelect = main.locator('select[name="pm"]');
      await expect(pmSelect.locator('option').nth(1)).toBeAttached();
      const pmVal = await pmSelect.locator('option').nth(1).getAttribute('value');
      if (pmVal) await pmSelect.selectOption(pmVal);
      await main.locator('input[name="from"]').fill('2026-01-01');
      await main.locator('input[name="to"]').fill('2027-01-01');
      await main.locator('input[name="pdf"]').setInputFiles({
        name: 'fake-handover.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('NOT-A-REAL-PDF-HEADER'),
      });
      await interact(main.getByRole('button', {name: 'Lưu dự án'}), page, info, 's4-16b-create-invalid-pdf', async () => {
        await expect(main.locator('#project-pdf-error')).toContainText('%PDF-');
      });

      // Read-only create-project lock
      await page.route('**/api/preview-config', route => route.fulfill({status: 200, json: {environment: 'docker', capabilities: {createProject: false, manageProject: false}}}));
      await page.reload();
      await expect(main.getByText('Chức năng tạo dự án chưa khả dụng.')).toBeVisible();
      await checkDom(page, info, 's4-16b-readonly-mock');
      expect(errors.filter(e => e !== '503 /api/v1/projects/overviews')).toEqual([]);
    });

    test('17B · Ngoại tuyến tiến trình 3 bước, 3 lối tra cứu & 5 trạng thái dữ liệu · Docker + mock', async ({page}, info) => {
      await openSupervisor(page);

      // Empty real Docker state
      await page.goto(`/#/${calendarProject}/offline`);
      const main = page.locator('main');
      const stepper = main.locator('.offlineStepper');
      await expect(stepper).toContainText('Đăng ký thiết bị');
      await expect(stepper).toContainText('Xuất gói');
      await expect(stepper).toContainText('Cấp quyền');
      await checkDom(page, info, 's4-17b-offline-empty-docker');

      await interact(stepper.getByRole('button', {name: /Bước 1/}), page, info, 's4-17b-step-devices', async () => {
        await expect(main.getByRole('tab', {name: /Thiết bị ngoại tuyến/})).toHaveAttribute('aria-selected', 'true');
      });
      await interact(stepper.getByRole('button', {name: /Bước 2/}), page, info, 's4-17b-step-packages', async () => {
        await expect(main.getByRole('tab', {name: /Gói dữ liệu/})).toHaveAttribute('aria-selected', 'true');
      });
      await interact(stepper.getByRole('button', {name: /Bước 3/}), page, info, 's4-17b-step-grants', async () => {
        await expect(main.getByRole('tab', {name: /Quyền bàn giao/})).toHaveAttribute('aria-selected', 'true');
      });

      // Loading + 503 error on packages + revoked grant + read-only (0 buttons causing 403)
      await page.route('**/api/preview-config', route => route.fulfill({status: 200, json: {environment: 'docker', capabilities: {manageOffline: false}}}));
      await page.route(url => url.pathname.endsWith('/offline/packages'), route =>
        route.fulfill({status: 503, json: {code: 'offline_pkg_error'}}));
      await page.route(url => url.pathname.endsWith('/offline/grants'), route => route.fulfill({
        status: 200,
        json: {items: [{id: 'g-1', packageId: 'p-1', originalActorId: 'u-1', sourceDeviceRegistrationId: 'd-1', createdAt: '2026-12-01T08:00:00Z', revokedAt: '2026-12-02T09:00:00Z'}]},
      }));
      await page.reload();
      await expect(main.locator('.offlineStepper')).toContainText('Chưa tải được gói dữ liệu');
      await expect(main.locator('.offlineStepper')).toContainText('Đã thu hồi (1 quyền)');
      await expect(main.getByText('--read-only')).toHaveCount(0);
      await expect(main.getByRole('button', {name: 'Cấp quyền bàn giao'})).toHaveCount(0);
      await checkDom(page, info, 's4-17b-error-readonly-mock');
    });

    test('18A · Nhân sự, Thiết bị bay & Tài khoản: trường dài, drawer Escape focus, vai trò tiếng Việt & 5 trạng thái · Docker + mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // Personnel: real Docker + search empty + drawer Escape focus return
      await page.goto(`/#/${calendarProject}/personnel`);
      const main = page.locator('main');
      await expect(main.getByRole('link', {name: 'Tài khoản của tôi'})).toHaveAttribute('href', '#/profile');
      await expect(main.locator('th').filter({hasText: 'Mã nhân sự'})).toHaveCount(0);
      await checkDom(page, info, 's4-18a-personnel-list');

      const searchBox = main.getByRole('searchbox', {name: 'Tìm theo tên'});
      await searchBox.fill('khong-co-nhan-su-5b17');
      await expect(main.getByText('Không tìm thấy nhân sự theo bộ lọc.')).toBeVisible();
      await interact(main.getByRole('button', {name: 'Xóa bộ lọc'}), page, info, 's4-18a-personnel-cleared', async () => {
        await expect(searchBox).toBeEmpty();
      });

      const openPerson = main.locator('tbody button', {hasText: 'Xem hồ sơ'}).first();
      if (await openPerson.count()) {
        await interact(openPerson, page, info, 's4-18a-personnel-drawer', async () => {
          await expect(page.getByRole('dialog')).toBeVisible();
        });
        await page.keyboard.press('Escape');
        await expect(openPerson).toBeFocused();
      }

      // Long fields mock in Drones + read-only hides Thêm thiết bị
      await page.route('**/api/preview-config', route => route.fulfill({status: 200, json: {environment: 'docker', capabilities: {manageDrones: false}}}));
      await page.route('**/api/v1/drones*', route => route.fulfill({
        status: 200,
        json: {
          items: [{
            id: 'd1111111-2222-4333-8444-555555555555',
            model: 'DJI Matrice 350 RTK Phiên bản Khảo sát Đường bộ Chuyên dụng Tuyến Ven Kênh Dài',
            serialNo: 'RG-DRONE-SERIAL-LONG-20261206-MX99-EXTENDED-0001',
            status: 'ACTIVE',
            checklistVersion: 'v2.4-TCVN-EXTENDED',
            version: 'v1',
          }],
        },
      }));
      await page.goto(`/#/${calendarProject}/drones`);
      await page.reload();
      await expect(main.getByText('RG-DRONE-SERIAL-LONG-20261206-MX99-EXTENDED-0001', {exact: true})).toBeVisible();
      await expect(main.locator('th').filter({hasText: 'Mã thiết bị'})).toHaveCount(0);
      await expect(main.getByRole('button', {name: 'Thêm thiết bị'})).toHaveCount(0);
      await checkDom(page, info, 's4-18a-drones-long-readonly-mock');

      // Profile: pure Vietnamese role + Mã tài khoản
      await page.goto('/#/profile');
      await expect(main.getByText('(SUPERVISOR)')).toHaveCount(0);
      await expect(main.getByText('Mã tài khoản')).toBeVisible();
      await checkDom(page, info, 's4-18a-profile');
      expect(errors).toEqual([]);
    });

    test('19B · Báo cáo 3 tab, giữ URL qua F5/Back, nối Nhật ký, nút nguồn rõ loại & 5 trạng thái tệp xuất · Docker + mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // 1. Real Docker exports on exportProject (47478dec has 5 real exports!)
      await page.goto(`/#/${exportProject}/reports`);
      const main = page.locator('main');
      await expect(main.getByRole('tab', {name: 'Tổng hợp'})).toHaveAttribute('aria-selected', 'true');
      await checkDom(page, info, 's4-19b-reports-summary');

      await interact(main.getByRole('button', {name: '30 ngày'}), page, info, 's4-19b-range-30d', async () => {
        await expect(page).toHaveURL(/from=/);
        await expect(page).toHaveURL(/to=/);
      });
      await interact(main.getByRole('tab', {name: 'Đối chiếu'}), page, info, 's4-19b-tab-comparison', async () => {
        await expect(page).toHaveURL(/tab=comparison/);
      });
      await page.reload();
      await expect(main.getByRole('tab', {name: 'Đối chiếu'})).toHaveAttribute('aria-selected', 'true');
      await expect(page).toHaveURL(/from=/);

      // Jump to ActivityLog with active date range & verify specific source button names (no generic "Mở")
      await interact(main.getByRole('link', {name: /Mở Nhật ký theo chỉ số & ngày/}), page, info, 's4-19b-activity-from-report', async () => {
        await expect(page).toHaveURL(/\/activity\?/);
        await expect(main.getByTestId('activity-report-context')).toBeVisible();
        await expect(main.locator('.activityJump').filter({hasText: /^Mở$/})).toHaveCount(0);
      });

      await page.goBack();
      await expect(main.getByRole('tab', {name: 'Đối chiếu'})).toHaveAttribute('aria-selected', 'true');

      // Real Docker Tệp đã xuất on exportProject
      await interact(main.getByRole('tab', {name: 'Tệp đã xuất'}), page, info, 's4-19b-exports-docker', async () => {
        await expect(page).toHaveURL(/tab=exports/);
        await expect(main.locator('.reportExportList')).toBeVisible();
      });

      // Mock 3 export statuses (RUNNING, SUCCEEDED, EXPIRED) on calendarProject
      await page.route(url => url.pathname === `/api/v1/projects/${calendarProject}/exports`, route => route.fulfill({
        status: 200,
        json: {
          items: [
            {id: '22222222-2222-4222-8222-222222222222', projectId: calendarProject, kind: 'DOSSIER', format: 'PDF', status: 'RUNNING', createdAt: '2026-12-05T08:00:00Z', completeness: 'FULL', missingSections: []},
            {id: '11111111-1111-4111-8111-111111111111', projectId: calendarProject, kind: 'DOSSIER', format: 'PDF', status: 'SUCCEEDED', createdAt: '2026-12-05T07:00:00Z', expiresAt: '2026-12-30T00:00:00Z', completeness: 'FULL', missingSections: []},
            {id: '33333333-3333-4333-8333-333333333333', projectId: calendarProject, kind: 'DOSSIER', format: 'ZIP', status: 'SUCCEEDED', createdAt: '2026-11-01T07:00:00Z', expiresAt: '2026-11-02T00:00:00Z', completeness: 'FULL', missingSections: []},
          ],
        },
      }));
      await page.goto(`/#/${calendarProject}/reports?tab=exports`);
      await expect(main.getByText('Đang tạo tệp')).toBeVisible();
      await expect(main.getByText('Sẵn sàng tải')).toBeVisible();
      await expect(main.getByText('Đã hết hạn')).toBeVisible();
      await checkDom(page, info, 's4-19b-exports-3states-mock');
      expect(errors).toEqual([]);
    });

    test('20B · Danh mục song ngữ & Phong tỏa lưu giữ: đổi phạm vi PROJECT/FILE, 5 trạng thái & chỉ đọc 0 nút gây 403 · Docker + mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      await page.goto(`/#/${calendarProject}/system`);
      const main = page.locator('main');
      await expect(main.getByRole('tab', {name: 'Danh mục khiếm khuyết'})).toHaveAttribute('aria-selected', 'true');
      await checkDom(page, info, 's4-20b-catalog');

      await interact(main.getByRole('tab', {name: 'Phong tỏa và lưu giữ'}), page, info, 's4-20b-governance', async () => {
        await expect(page).toHaveURL(/tab=governance/);
        await expect(main.getByRole('heading', {name: 'Phong tỏa pháp lý'})).toBeVisible();
      });
      await page.reload();
      await expect(main.getByRole('tab', {name: 'Phong tỏa và lưu giữ'})).toHaveAttribute('aria-selected', 'true');

      // Open Legal Hold confirmation form & verify scope switch PROJECT <-> FILE
      const openHoldBtn = main.getByRole('button', {name: 'Thiết lập lệnh phong tỏa mới'});
      if (await openHoldBtn.count()) {
        await interact(openHoldBtn, page, info, 's4-20b-hold-form-project', async () => {
          const confirm = main.locator('.legalHoldConfirmCard');
          await expect(confirm).toHaveAttribute('data-scope-type', 'PROJECT');
          await expect(confirm).toContainText('Toàn bộ dự án');
        });
        await main.locator('select[name="scope"]').selectOption('FILE');
        // Never leak technical "UUID" label or validation message on UI
        await expect(main).not.toContainText(/\bUUID\b/);
        await main.locator('input[name="fileId"]').fill('khong-hop-le');
        await main.locator('textarea[name="reason"]').fill('Bảo toàn chứng cứ kiểm tra');
        await main.getByRole('button', {name: 'Áp dụng lệnh giữ'}).click();
        await expect(main.getByRole('alert')).toContainText('Vui lòng nhập đúng định dạng mã tệp');
        await expect(main).not.toContainText(/\bUUID\b/);
        const testUuid = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
        await main.locator('input[name="fileId"]').fill(testUuid);
        const confirm = main.locator('.legalHoldConfirmCard');
        await expect(confirm).toHaveAttribute('data-scope-type', 'FILE');
        await expect(confirm).toHaveAttribute('data-target-id', testUuid);
        await expect(confirm).toContainText('Tệp minh chứng cụ thể');
        await checkDom(page, info, 's4-20b-hold-form-file');
        await main.getByRole('button', {name: 'Đóng biểu mẫu'}).click();
      }

      // Read-only mock across BOTH tabs: 0 write buttons, clean LockHint, no --read-only
      await page.route('**/api/preview-config', route => route.fulfill({status: 200, json: {environment: 'docker', capabilities: {manageAncillary: false}}}));
      await page.reload();
      await expect(main.getByText('Thiết lập / Gỡ lệnh phong tỏa pháp lý đang khóa')).toBeVisible();
      await expect(main.getByRole('button', {name: 'Thiết lập lệnh phong tỏa mới'})).toHaveCount(0);
      await expect(main.getByText('--read-only')).toHaveCount(0);
      await checkDom(page, info, 's4-20b-readonly-governance-mock');

      await interact(main.getByRole('tab', {name: 'Danh mục khiếm khuyết'}), page, info, 's4-20b-readonly-catalog-mock', async () => {
        await expect(main.getByText('Danh mục khiếm khuyết đang ở chế độ chỉ đọc')).toBeVisible();
        await expect(main.getByRole('button', {name: 'Thêm loại khiếm khuyết'})).toHaveCount(0);
      });
      expect(errors).toEqual([]);
    });
  });
}
