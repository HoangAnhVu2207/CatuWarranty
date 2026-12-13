import {expect, test} from '@playwright/test';
import {checkDom, interact, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const calendarProject = '72f84201-c001-4000-8000-000000000001';
const longProject = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';

for (const viewport of [{width: 1280, height: 800}, {width: 1440, height: 900}]) {
  test.describe(`Chặng 2 · ${viewport.width}×${viewport.height}`, () => {
    test.use({viewport, reducedMotion: 'reduce'});

    test('06A · Thanh trên ưu tiên tên dự án, mã/bảo hành trong danh sách, tìm nhanh chuột & Ctrl+K · Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // 1. Dashboard ẩn bộ chọn dự án
      await page.goto('/#/dashboard');
      await expect(page.getByRole('heading', {name: 'Tổng quan đa dự án'})).toBeVisible();
      await expect(page.locator('.supAccountBar .supProjectPickerWrap')).toHaveCount(0);

      // 2. Vào màn có ngữ cảnh dự án: ưu tiên tên dự án trên trigger, mã & bảo hành nằm trong danh sách
      await page.goto('/#/' + calendarProject + '/project');
      const pickerWrap = page.locator('.supAccountBar .supProjectPickerWrap');
      await expect(pickerWrap).toBeVisible();
      const trigger = pickerWrap.locator('.supPickerTrigger');
      await expect(trigger.locator('.supPickerCode')).toHaveCount(0);
      await expect(trigger.locator('.supPickerWarranty')).toHaveCount(0);
      await expect(trigger.locator('.supPickerName')).toBeVisible();

      // Mở bộ chọn, kiểm tra mã & kỳ bảo hành trong danh sách, đổi sang dự án tên dài
      await interact(trigger, page, info, 's2-06a-picker-open', async () => {
        const popover = page.locator('#sup-project-popover');
        await expect(popover).toBeVisible();
        await expect(popover.locator('.supPickerCardCode').first()).toBeVisible();
        await expect(popover.getByText(/BH:|Chưa ghi kỳ bảo hành/).first()).toBeVisible();
      });

      const longOption = page.locator('#sup-project-popover .supPickerCard').filter({hasText: 'Tân Hòa'}).first();
      await interact(longOption, page, info, 's2-06a-switched-long-project', async () => {
        await expect(page).toHaveURL(new RegExp(longProject + '/project$'));
        await expect(trigger.locator('.supPickerName')).toContainText('Tân Hòa');
        await expect(page.locator('main').getByRole('heading').first()).toBeVisible();
      });

      // Kiểm lịch sử Back quay lại dự án trước
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(calendarProject + '/project$'));
      await checkDom(page, info, 's2-06a-back-previous-project');

      // 3. Icon tìm nhanh có nhãn tiếng Việt: mở/đóng bằng chuột và bằng Ctrl+K / Escape
      const quickBtn = page.getByRole('button', {name: 'Tìm nhanh (Ctrl+K)', exact: true});
      await expect(quickBtn).toBeVisible();
      await interact(quickBtn, page, info, 's2-06a-quickjump-click-open', async () => {
        await expect(page.getByRole('searchbox', {name: 'Từ khóa tìm nhanh màn hình'})).toBeVisible();
      });
      await interact(quickBtn, page, info, 's2-06a-quickjump-click-close', async () => {
        await expect(page.getByRole('searchbox', {name: 'Từ khóa tìm nhanh màn hình'})).toBeHidden();
      });

      await page.keyboard.press('Control+k');
      const quickInput = page.getByRole('searchbox', {name: 'Từ khóa tìm nhanh màn hình'});
      await expect(quickInput).toBeVisible();
      await checkDom(page, info, 's2-06a-quickjump-ctrlk-open');
      await page.keyboard.press('Escape');
      await expect(quickInput).toBeHidden();

      // 4. Mở/đóng sidebar vẫn giữ thanh trên ổn định
      const nav = page.locator('#sup-rail');
      await interact(nav.getByRole('button', {name: 'Thu gọn thanh điều hướng'}), page, info, 's2-06a-sidebar-collapsed', async () => {
        await expect(page.locator('.railCompact')).toBeVisible();
      });
      await interact(nav.getByRole('button', {name: 'Mở thanh điều hướng'}), page, info, 's2-06a-sidebar-expanded', async () => {
        await expect(page.locator('.railCompact')).toHaveCount(0);
      });
      expect(errors).toEqual([]);
    });

    test('07A · Tên dự án là lối vào duy nhất ở Danh sách & Thẻ, giữ Back/F5 và 1 lối tạo dự án · Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto('/#/dashboard');
      const main = page.locator('main');
      await expect(main.getByRole('list', {name: 'Danh sách dự án'})).toBeVisible();

      // Đúng 1 lối tạo dự án tại Tổng quan, không có nút Mở dự án trùng lặp
      await expect(page.getByRole('link', {name: /Tạo dự án/})).toHaveCount(1);
      await expect(main.getByRole('link', {name: 'Mở dự án'})).toHaveCount(0);

      // Lọc + tìm ở Danh sách, bấm tên dự án → Back & F5 giữ ngữ cảnh
      const search = main.getByRole('searchbox', {name: 'Tìm dự án'});
      await search.fill('Tân Hòa');
      await interact(main.getByRole('button', {name: 'Có lỗi mở'}), page, info, 's2-07a-list-filtered', async () => {
        await expect(page).toHaveURL(/filter=defects/);
        await expect(main.getByRole('list', {name: 'Danh sách dự án'}).getByRole('listitem')).toHaveCount(1);
      });
      const listRow = main.getByRole('list', {name: 'Danh sách dự án'}).getByRole('listitem').first();
      await expect(listRow.locator(`a[href*="/${longProject}/project"]`)).toHaveCount(1);
      await interact(listRow.getByRole('heading', {level: 3}).getByRole('link'), page, info, 's2-07a-list-name-opened', async () => {
        await expect(page).toHaveURL(new RegExp(longProject + '/project$'));
      });
      await page.goBack();
      await expect(search).toHaveValue('Tân Hòa');
      await expect(main.getByRole('button', {name: 'Có lỗi mở'})).toHaveAttribute('aria-pressed', 'true');
      await page.reload();
      await expect(search).toHaveValue('Tân Hòa');
      await checkDom(page, info, 's2-07a-list-restored-f5');

      // Chuyển sang Thẻ, kiểm tra chỉ có 1 lối vào hồ sơ (tên dự án) + menu phụ
      await interact(main.getByRole('button', {name: 'Xem dạng lưới thẻ'}), page, info, 's2-07a-cards-mode', async () => {
        await expect(page).toHaveURL(/view=cards/);
      });
      const card = main.locator('.supDashCard').first();
      await expect(card.locator(`a[href*="/${longProject}/project"]`)).toHaveCount(1);
      await interact(card.getByRole('button', {name: /Lối tắt/}), page, info, 's2-07a-card-menu', async () => {
        await expect(page.getByRole('menuitem', {name: 'Bản đồ tuyến'})).toBeVisible();
      });
      await page.keyboard.press('Escape');
      await interact(card.getByRole('heading', {level: 3}).getByRole('link'), page, info, 's2-07a-card-name-opened', async () => {
        await expect(page).toHaveURL(new RegExp(longProject + '/project$'));
      });
      await page.goBack();
      await expect(page).toHaveURL(/view=cards/);
      await expect(search).toHaveValue('Tân Hòa');

      // Kiểm URL tạo dự án cũ (#/projects/new) vẫn hoạt động
      await page.goto('/#/projects/new');
      await expect(main.getByRole('heading', {name: /Tạo dự án/i}).first()).toBeVisible();
      await checkDom(page, info, 's2-07a-legacy-create-url');
      expect(errors).toEqual([]);
    });

    test('07A · Thiếu quyền tạo dự án ẩn nút tạo và khóa URL #/projects/new · mock', async ({page}, info) => {
      await openSupervisor(page);
      await page.route(url => url.pathname === '/api/preview-config', async route => {
        const res = await route.fetch();
        const cfg = await res.json();
        await route.fulfill({response: res, json: {...cfg, capabilities: {...cfg.capabilities, createProject: false}}});
      });
      await page.evaluate(() => { location.hash = '#/dashboard'; });
      await page.reload({waitUntil: 'domcontentloaded'});
      const main = page.locator('main');
      await expect(main.getByRole('heading', {name: 'Tổng quan đa dự án'})).toBeVisible();
      await expect(page.getByRole('link', {name: /Tạo dự án/})).toHaveCount(0);
      await checkDom(page, info, 's2-07a-readonly-dashboard-mock');
      await page.goto('/#/projects/new');
      await expect(main.getByText('Chức năng tạo dự án chưa khả dụng.')).toBeVisible();
      await checkDom(page, info, 's2-07a-readonly-create-url-mock');
    });

    test('08A · Lịch ưu tiên Việc hôm nay, Quá hạn, Cần duyệt, Chọn ngày và giữ ngữ cảnh khi Back · Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto('/#/' + calendarProject);
      const main = page.locator('main');
      await expect(main.getByRole('heading', {name: 'Lịch giám sát'})).toBeVisible();

      // 1. Ba mục ưu tiên nằm trong vùng nhìn đầu
      const strip = main.locator('.agendaPriorityStrip');
      await expect(strip.getByRole('button', {name: /Việc hôm nay/})).toBeInViewport({ratio: 1});
      await expect(strip.getByRole('button', {name: /Quá hạn/})).toBeInViewport({ratio: 1});
      await expect(strip.getByRole('button', {name: /Cần duyệt/})).toBeInViewport({ratio: 1});

      // 2. Chọn ngày mở MiniCalendar, đổi tháng, chọn ngày 15 → kiểm URL, mở lại Chọn ngày thấy 15 đang chọn
      const range = main.getByTestId('agenda-week');
      const thisWeek = await range.innerText();
      const historyBefore = await page.evaluate(() => history.length);
      const pickBtn = main.getByRole('button', {name: 'Chọn ngày', exact: true});
      await interact(pickBtn, page, info, 's2-08a-date-picker-open', async () => {
        await expect(page.locator('.agendaMiniCalendar')).toBeVisible();
      });
      const mini = page.locator('.agendaMiniCalendar');
      const month = mini.getByText(/Tháng \d+ năm/);
      const thisMonth = await month.innerText();
      await interact(mini.getByRole('button', {name: 'Tháng trước'}), page, info, 's2-08a-prev-month', async () => {
        await expect(month).not.toHaveText(thisMonth);
      });
      await interact(mini.getByRole('button', {name: 'Tháng sau'}), page, info, 's2-08a-next-month', async () => {
        await expect(month).toHaveText(thisMonth);
      });
      await interact(mini.getByRole('button', {name: '15', exact: true}).first(), page, info, 's2-08a-picked-day-15', async () => {
        await expect(range).not.toHaveText(thisWeek);
        await expect(page).toHaveURL(/date=\d{4}-\d{2}-15/);
        await expect(mini).toBeHidden();
      });
      const pickedWeek = await range.innerText();

      // Mở lại Chọn ngày → xác nhận ngày 15 vẫn được đánh dấu đang chọn
      await interact(pickBtn, page, info, 's2-08a-date-picker-reopened-15', async () => {
        await expect(page.locator('.agendaMiniCalendar button[data-selected="true"]')).toHaveText('15');
      });
      await page.keyboard.press('Escape');

      // Ẩn Kế hoạch bay + chuyển Danh sách → kiểm URL + F5 giữ nguyên ngày/tuần, chế độ, loại lịch (không phình history)
      const filters = main.getByRole('region', {name: 'Bộ lọc loại lịch'});
      const planChip = filters.getByRole('button', {name: /Kế hoạch bay/});
      await interact(planChip, page, info, 's2-08a-hide-plan', async () => {
        await expect(planChip).toHaveAttribute('aria-pressed', 'false');
        await expect(page).toHaveURL(/kinds=survey(%2C|,)field/);
      });
      const listMode = main.getByRole('group', {name: 'Chế độ xem lịch'}).getByRole('button', {name: 'Danh sách'});
      await interact(listMode, page, info, 's2-08a-list-mode', async () => {
        await expect(listMode).toHaveAttribute('aria-pressed', 'true');
        await expect(page).toHaveURL(/mode=list/);
      });
      expect(await page.evaluate(() => history.length)).toBe(historyBefore);

      // F5 tải lại trang → giữ nguyên tuần đã chọn (ngày 15), chế độ Danh sách và bộ lọc Kế hoạch bay
      await page.reload();
      await expect(main.getByTestId('agenda-week')).toHaveText(pickedWeek);
      await expect(listMode).toHaveAttribute('aria-pressed', 'true');
      await expect(planChip).toHaveAttribute('aria-pressed', 'false');
      await checkDom(page, info, 's2-08a-f5-persisted');

      // Bấm Việc hôm nay → thật sự đưa về ngày hôm nay (xóa date= khỏi URL)
      await interact(strip.getByRole('button', {name: /Việc hôm nay/}), page, info, 's2-08a-today', async () => {
        await expect(range).toHaveText(thisWeek);
        await expect(page).not.toHaveURL(/date=/);
      });

      // Bấm Quá hạn bật/tắt lọc & Cần duyệt focus panel
      const overdueBtn = strip.getByRole('button', {name: /Quá hạn/});
      await interact(overdueBtn, page, info, 's2-08a-overdue-on', async () => {
        await expect(overdueBtn).toHaveAttribute('aria-pressed', 'true');
        await expect(page).toHaveURL(/overdue=1/);
      });
      await interact(overdueBtn, page, info, 's2-08a-overdue-off', async () => {
        await expect(overdueBtn).toHaveAttribute('aria-pressed', 'false');
        await expect(page).not.toHaveURL(/overdue=1/);
      });
      await interact(strip.getByRole('button', {name: /Cần duyệt/}), page, info, 's2-08a-approvals-focus', async () => {
        await expect(main.getByRole('heading', {name: 'Cần duyệt'})).toBeVisible();
      });

      // Mở sự kiện rồi Back → xác nhận giữ nguyên URL, chế độ Danh sách & bộ lọc Kế hoạch bay
      const event = page.getByLabel('Lịch giám sát theo tuần').getByRole('button', {name: /\d\d:\d\d/}).first();
      await interact(event, page, info, 's2-08a-event-popover', async () => {
        await expect(page.getByRole('dialog').getByRole('link', {name: 'Mở hồ sơ chi tiết'})).toBeVisible();
      });
      await interact(page.getByRole('dialog').getByRole('link', {name: 'Mở hồ sơ chi tiết'}), page, info, 's2-08a-event-detail', async () => {
        await expect(page).not.toHaveURL(new RegExp(calendarProject + '(\\?|$)'));
      });
      await page.goBack();
      await expect(page).toHaveURL(/mode=list/);
      await expect(page).toHaveURL(/kinds=survey(%2C|,)field/);
      await expect(main.getByTestId('agenda-week')).toHaveText(thisWeek);
      await expect(listMode).toHaveAttribute('aria-pressed', 'true');
      await expect(planChip).toHaveAttribute('aria-pressed', 'false');
      await checkDom(page, info, 's2-08a-back-context-preserved');
      expect(errors).toEqual([]);
    });

    test('08A · Quá hạn dựa trên hạn nộp thực tế (không suy từ giờ bay đã qua) · mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const pastFlight = new Date(Date.now() - 48 * 3600_000).toISOString();
      const futureDue = new Date(Date.now() + 72 * 3600_000).toISOString();
      const pastDue = new Date(Date.now() - 24 * 3600_000).toISOString();
      const planId = 'aaaaaaaa-1111-4111-8111-111111111111';
      await page.route(url => url.pathname.endsWith('/survey-plans') || url.pathname.endsWith('/survey-plans/' + planId), async route => {
        const pathname = new URL(route.request().url()).pathname;
        const plan = {
          id: planId,
          projectId: calendarProject,
          plannedAt: pastFlight,
          status: 'SCHEDULED',
          occurrences: [{id: 'occ-1', plannedStartAt: pastFlight, surveyPlanId: planId, status: 'SCHEDULED'}],
        };
        await route.fulfill({status: 200, json: pathname.endsWith('/survey-plans') ? {items: [plan]} : plan});
      });
      await page.route(url => /\/survey-tasks\/(bbbbbbbb|cccccccc)-.*\/datasets$/.test(url.pathname), async route => {
        await route.fulfill({status: 200, json: {items: []}});
      });
      await page.route(url => url.pathname.endsWith('/survey-tasks'), async route => {
        await route.fulfill({
          status: 200,
          json: {
            items: [
              {id: 'bbbbbbbb-2222-4222-8222-222222222222', projectId: calendarProject, planId, status: 'ASSIGNED', dueAt: futureDue, surveyType: 'PERIODIC'},
              {id: 'cccccccc-3333-4333-8333-333333333333', projectId: calendarProject, status: 'ASSIGNED', dueAt: pastDue, surveyType: 'AD_HOC'},
            ],
          },
        });
      });
      await page.goto('/#/' + calendarProject);
      const main = page.locator('main');
      const overdueBtn = main.locator('.agendaPriorityStrip').getByRole('button', {name: /Quá hạn/});
      await expect(overdueBtn.locator('strong')).toHaveText('1');
      await interact(overdueBtn, page, info, 's2-08a-overdue-real-due-mock', async () => {
        await expect(main.getByTestId('agenda-week-count')).toContainText('1 mục quá hạn');
        await expect(page.getByLabel('Lịch giám sát theo tuần').getByText('#cccc')).toBeVisible();
        await expect(page.getByLabel('Lịch giám sát theo tuần').getByText('#bbbb')).toHaveCount(0);
      });
      const surveyChip = main.getByRole('region', {name: 'Bộ lọc loại lịch'}).getByRole('button', {name: /Khảo sát Drone/});
      await interact(surveyChip, page, info, 's2-08a-overdue-filtered-hidden-mock', async () => {
        await expect(overdueBtn.locator('strong')).toHaveText('1');
        await expect(overdueBtn).toContainText('Đang hiện 0/1 mục theo bộ lọc');
        await expect(main.getByTestId('agenda-week-count')).toHaveText('0/1 mục quá hạn theo bộ lọc');
        const grid = page.getByLabel('Lịch giám sát theo tuần');
        await expect(grid.getByText('#cccc')).toHaveCount(0);
        await expect(grid.getByText('Không có mục quá hạn khớp bộ lọc.')).toBeVisible();
        await expect(grid.getByText(/Bật lại loại lịch/)).toBeVisible();
        await expect(grid.getByText('Không có hoạt động quá hạn trong dự án.')).toHaveCount(0);
      });
      expect(errors).toEqual([]);
    });

    test('08A · Phân biệt trạng thái tải và lỗi API lịch (không hiện 0 giả) · mock', async ({page}, info) => {
      await openSupervisor(page);
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      let fail = true;
      await page.route(url => /\/survey-tasks\/(bbbbbbbb|cccccccc)-.*\/datasets$/.test(url.pathname), async route => {
        await route.fulfill({status: 200, json: {items: []}});
      });
      await page.route(url => url.pathname.endsWith('/survey-tasks'), async route => {
        if (fail) {
          await pending;
          await route.fulfill({status: 503, json: {code: 'fixture_schedule_unavailable'}});
          return;
        }
        await route.continue();
      });
      await page.goto('/#/' + calendarProject);
      const main = page.locator('main');
      const strip = main.locator('.agendaPriorityStrip');
      try {
        await expect(main.getByText('Đang tải lịch khảo sát…')).toBeVisible();
        await expect(strip.getByRole('button', {name: /Việc hôm nay/}).locator('strong')).toHaveText('—');
        await expect(strip.getByRole('button', {name: /Quá hạn/}).locator('strong')).toHaveText('—');
        await checkDom(page, info, 's2-08a-loading-mock');
      } finally {
        release();
      }
      await expect(main.getByRole('alert').filter({hasText: /Chưa tải được dữ liệu|Máy chủ chưa xử lý được yêu cầu/i}).first()).toBeVisible();
      await expect(strip.getByRole('button', {name: /Việc hôm nay/}).locator('strong')).toHaveText('—');
      await expect(strip.getByRole('button', {name: /Quá hạn/}).locator('strong')).toHaveText('—');
      await checkDom(page, info, 's2-08a-error-mock');
      fail = false;
      await interact(main.getByRole('button', {name: 'Thử tải lại'}).first(), page, info, 's2-08a-retry-recovered-mock', async () => {
        await expect(main.getByTestId('agenda-week-count')).toContainText('hoạt động trong tuần');
      });
    });
  });
}
