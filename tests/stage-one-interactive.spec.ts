import {expect, test} from '@playwright/test';
import {checkDom, interact, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const groups = ['Điều hành & Phê duyệt', 'Bản đồ & Hiện trường', 'Trí tuệ nhân tạo (AI)',
  'Dự án & Nguồn lực', 'Báo cáo & Kiểm toán'];
const calendarProject = '72f84201-c001-4000-8000-000000000001';
const longProject = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';

for (const viewport of [{width: 1280, height: 800}, {width: 1440, height: 900}]) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({viewport, reducedMotion: 'reduce'});

    test('Sidebar giữ từng icon và mở toàn bộ nhóm sau khi thu gọn', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto('/#/dashboard');
      await expect(page.getByRole('heading', {name: 'Tổng quan đa dự án'})).toBeVisible();
      const nav = page.locator('#sup-rail');
      await interact(nav.getByRole('button', {name: 'Thu gọn thanh điều hướng'}), page, info, 'sidebar-collapsed', async () => {
        await expect(page.locator('.railCompact')).toBeVisible();
        const dimensions = await nav.locator('.supNavGroupButton').evaluateAll(nodes => nodes.map(node => {
          const bounds = node.getBoundingClientRect();
          const icons = [...node.querySelectorAll('svg')].filter(icon => icon.getClientRects().length > 0);
          const icon = icons[0]?.getBoundingClientRect();
          return icons.length === 1 && icon && Math.abs((icon.left + icon.right - bounds.left - bounds.right) / 2) <= 1;
        }));
        expect(dimensions).toEqual(groups.map(() => true));
        await expect(nav.getByRole('button', {name: groups[0]})).toHaveAttribute('data-active', 'true');
      });
      for (const [index, group] of groups.entries()) {
        const trigger = nav.getByRole('button', {name: group});
        await trigger.hover();
        await expect(page.getByRole('tooltip', {name: group, exact: true})).toBeVisible();
        await interact(trigger, page, info, `sidebar-group-${index + 1}`, async () => {
          await expect(trigger).toHaveAttribute('aria-expanded', 'true');
          const flyout = nav.locator('#' + await trigger.getAttribute('aria-controls'));
          const link = flyout.getByRole('link').first();
          await expect(link).toBeVisible();
          expect(await link.evaluate(node => {
            const rect = node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
          })).toBe(true);
        });
        await page.keyboard.press('Escape');
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      }
      const mapGroup = nav.getByRole('button', {name: groups[1]});
      await interact(mapGroup, page, info, 'sidebar-open-map-group', async () => {
        await expect(mapGroup).toHaveAttribute('aria-expanded', 'true');
      });
      const links = nav.locator('#' + await mapGroup.getAttribute('aria-controls')).getByRole('link');
      const destination = await links.first().getAttribute('href');
      await interact(links.first(), page, info, 'sidebar-open-project-route', async () => {
        await expect(page).toHaveURL(url => url.hash === destination);
        await expect(mapGroup).toHaveAttribute('data-active', 'true');
      });
      await page.goBack();
      await interact(nav.getByRole('button', {name: 'Mở thanh điều hướng'}), page, info, 'sidebar-expanded', async () => {
        await expect(page.locator('.railCompact')).toHaveCount(0);
        await expect(nav.getByRole('link', {name: 'Tổng quan đa dự án', exact: true})).toBeVisible();
      });
      expect(errors).toEqual([]);
    });

    test('Tổng quan đổi Danh sách và Thẻ, giữ URL qua Back và F5', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto('/#/dashboard');
      const main = page.locator('main');
      await expect(main.getByRole('list', {name: 'Danh sách dự án'})).toBeVisible();
      await expect(page.locator('.supAccountBar .supProjectPickerWrap')).toHaveCount(0);
      expect(await page.evaluate(async () => (await document.fonts.load('600 15px "Be Vietnam Pro"', 'Giám sát tuyến đường')).length)).toBeGreaterThan(0);
      expect(await main.evaluate(node => getComputedStyle(node).fontFamily)).toContain('Be Vietnam Pro');
      for (const [filter, label] of [['defects', 'Có lỗi mở'], ['warranty', 'Đang bảo hành'], ['all', 'Tất cả']]) {
        await interact(main.getByText(label, {exact: true}).first(), page, info, `dashboard-filter-${filter}`, async () => {
          await expect(page).toHaveURL(url => filter === 'all' ? !url.hash.includes('filter=') : url.hash.includes(`filter=${filter}`));
        });
      }
      const search = main.getByRole('searchbox', {name: 'Tìm dự án'});
      await interact(search, page, info, 'dashboard-search-focused', async () => expect(search).toBeFocused());
      await search.fill('Không có kết quả ☐');
      await expect(main.getByRole('button', {name: 'Xóa bộ lọc'})).toBeVisible();
      await checkDom(page, info, 'dashboard-search-empty');
      await interact(main.getByRole('button', {name: 'Xóa bộ lọc'}), page, info, 'dashboard-search-cleared', async () => {
        await expect(search).toBeEmpty();
      });
      await search.fill('Tân Hòa');
      await expect(main.getByRole('list', {name: 'Danh sách dự án'}).getByRole('listitem')).toHaveCount(1);
      await checkDom(page, info, 'dashboard-search-long-name');
      await interact(main.getByRole('button', {name: 'Có lỗi mở'}), page, info, 'dashboard-search-filtered', async () => {
        await expect(page).toHaveURL(/filter=defects/);
        await expect(main.getByRole('list', {name: 'Danh sách dự án'}).getByRole('listitem')).toHaveCount(1);
      });
      await interact(main.getByRole('button', {name: 'Xem dạng lưới thẻ'}), page, info, 'dashboard-cards', async () => {
        await expect(page).toHaveURL(/view=cards/);
        const card = main.locator('.supDashCard').filter({hasText: 'Tân Hòa'});
        await expect(card).toHaveCount(1);
        await card.scrollIntoViewIfNeeded();
        await expect(card.locator('[data-preview-kind=route]')).toBeVisible();
      });
      const first = main.locator('.supDashCard').first();
      await interact(first.getByRole('button', {name: /Lối tắt/}), page, info, 'dashboard-card-menu', async () => {
        await expect(page.getByRole('menuitem', {name: 'Bản đồ tuyến'})).toBeVisible();
      });
      await page.keyboard.press('Escape');
      await interact(first.getByRole('heading', {level: 3}).getByRole('link'), page, info, 'dashboard-project-opened', async () => {
        await expect(page).toHaveURL(new RegExp(longProject + '/project$'));
        await expect(page.locator('.supAccountBar .supProjectPickerWrap')).toBeVisible();
      });
      await page.goBack();
      await expect(main.locator('.supDashCard').first()).toBeVisible();
      await expect(page).toHaveURL(/view=cards/);
      await expect(page).toHaveURL(/filter=defects/);
      await expect(search).toHaveValue('Tân Hòa');
      await checkDom(page, info, 'dashboard-cards-back');
      await page.reload();
      await expect(main.locator('.supDashCard').first()).toBeVisible();
      await expect(search).toHaveValue('Tân Hòa');
      await expect(main.getByRole('button', {name: 'Có lỗi mở'})).toHaveAttribute('aria-pressed', 'true');
      await checkDom(page, info, 'dashboard-cards-restored');
      await search.clear();
      await interact(main.getByRole('button', {name: 'Tất cả', exact: true}), page, info, 'dashboard-reset-filter-grid', async () => {
        await expect(page).not.toHaveURL(/filter=defects/);
      });
      await expect(main.locator('.supDashCard').nth(1)).toBeVisible();
      await checkDom(page, info, 'dashboard-grid-all-projects');
      await interact(main.getByRole('button', {name: 'Xem dạng danh sách'}), page, info, 'dashboard-list', async () => {
        await expect(main.getByRole('list', {name: 'Danh sách dự án'})).toBeVisible();
        await expect(page).toHaveURL(/#\/dashboard$/);
        await expect(page.locator('.supAccountBar .supProjectPickerWrap')).toHaveCount(0);
      });
      const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/projects' && response.ok());
      await interact(main.getByRole('button', {name: 'Làm mới', exact: true}), page, info, 'dashboard-refreshed', async () => {
        await refreshed;
        await expect(main.getByRole('list', {name: 'Danh sách dự án'})).toBeVisible();
      });
      await interact(main.getByRole('link', {name: 'Tạo dự án mới'}), page, info, 'dashboard-create-opened', async () => {
        await expect(page).toHaveURL(/projects\/new/);
        await expect(main.getByRole('heading', {name: /Tạo dự án/i}).first()).toBeVisible();
      });
      expect(errors).toEqual([]);
    });

    test('Tổng quan giữ mã dài và ba trạng thái tải, lỗi, thử lại', async ({page}, info) => {
      await openSupervisor(page);
      let releaseRequest!: () => void;
      const pending = new Promise<void>(resolve => { releaseRequest = resolve; });
      let fail = true;
      const longerCode = 'DEMO-SUP-20261204205555-WEB-DEMO-MX9OVSU7-BAO-HANH';
      await page.route(url => url.pathname === '/api/v1/projects', async route => {
        if (fail) {
          await pending;
          await route.fulfill({status: 503, json: {code: 'fixture_backend_unavailable', correlationId: longProject}});
          return;
        }
        const response = await route.fetch();
        const body = await response.json();
        const items = body.items.map((row: {projectId: string; projectCode: string}) => row.projectId === longProject
          ? {...row, projectCode: longerCode} : row);
        await route.fulfill({response, json: {...body, items}});
      });
      await page.evaluate(() => { location.hash = '#/dashboard?view=cards'; });
      await page.reload({waitUntil: 'domcontentloaded'});
      const main = page.locator('main');
      try {
        await expect(main.getByText('Đang tải danh sách dự án…')).toBeVisible();
        await expect(main.locator('.rgKpiCard').getByText('0', {exact: true})).toHaveCount(0);
        await checkDom(page, info, 'dashboard-loading-mock');
      } finally {
        releaseRequest();
      }
      await expect(main.getByRole('alert').filter({hasText: /Chưa tải được dữ liệu|Máy chủ chưa xử lý được yêu cầu|Không đọc được dữ liệu|kết nối/i}).first()).toBeVisible();
      await checkDom(page, info, 'dashboard-error-mock');
      fail = false;
      await interact(main.getByRole('button', {name: 'Thử tải lại'}).first(), page, info, 'dashboard-long-code-retry-mock', async () => {
        const card = main.locator('.supDashCard').filter({hasText: longerCode});
        await card.scrollIntoViewIfNeeded();
        await expect(card.getByText('1 lỗi mở')).toBeVisible();
        await expect(card.locator('.supId')).toBeVisible();
      });
    });

    test('Lịch mở sự kiện thật với giờ đọc được và nút mở hồ sơ đủ tương phản', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto('/#/' + calendarProject);
      const main = page.locator('main');
      await expect(main.getByRole('heading', {name: 'Lịch giám sát'})).toBeVisible();
      await expect(main.getByRole('button', {name: 'Tạo dự án'})).toHaveCount(0);
      await expect(main.locator('.agendaPriorityStrip').getByRole('button', {name: /Quá hạn/})).toBeInViewport({ratio: 1});
      const range = main.getByTestId('agenda-week');
      const thisWeek = await range.innerText();
      await interact(main.getByRole('button', {name: 'Tuần trước', exact: true}), page, info, 'agenda-previous-week', async () => {
        await expect(range).not.toHaveText(thisWeek);
      });
      await interact(main.getByRole('button', {name: 'Tuần sau', exact: true}), page, info, 'agenda-next-week', async () => {
        await expect(range).toHaveText(thisWeek);
      });
      await interact(main.getByRole('button', {name: 'Chọn ngày', exact: true}), page, info, 'agenda-date-picker-open', async () => {
        await expect(page.locator('.agendaMiniCalendar')).toBeVisible();
      });
      const mini = page.locator('.agendaMiniCalendar');
      const month = mini.getByText(/Tháng \d+ năm/);
      const thisMonth = await month.innerText();
      await interact(mini.getByRole('button', {name: 'Tháng trước'}), page, info, 'agenda-previous-month', async () => {
        await expect(month).not.toHaveText(thisMonth);
      });
      await interact(mini.getByRole('button', {name: 'Tháng sau'}), page, info, 'agenda-next-month', async () => {
        await expect(month).toHaveText(thisMonth);
      });
      await interact(mini.getByRole('button', {name: '15', exact: true}).first(), page, info, 'agenda-picked-date', async () => {
        await expect(range).not.toHaveText(thisWeek);
      });
      await interact(main.getByRole('button', {name: 'Hôm nay', exact: true}), page, info, 'agenda-today', async () => {
        await expect(range).toHaveText(thisWeek);
      });
      const filters = main.getByRole('region', {name: 'Bộ lọc loại lịch'});
      for (const [slug, kind] of [['survey', 'Khảo sát Drone'], ['field', 'Đo đạc hiện trường'], ['flight', 'Kế hoạch bay']]) {
        const button = filters.getByRole('button', {name: new RegExp(kind)});
        await interact(button, page, info, `agenda-filter-hide-${slug}`, async () => expect(button).toHaveAttribute('aria-pressed', 'false'));
        await interact(button, page, info, `agenda-filter-show-${slug}`, async () => expect(button).toHaveAttribute('aria-pressed', 'true'));
      }
      const selectList = main.getByRole('group', {name: 'Chế độ xem lịch'}).getByRole('button', {name: 'Danh sách'});
      const selectWeek = main.getByRole('group', {name: 'Chế độ xem lịch'}).getByRole('button', {name: 'Tuần', exact: true});
      await interact(selectList, page, info, 'agenda-list', async () => expect(selectList).toHaveAttribute('aria-pressed', 'true'));
      await interact(selectWeek, page, info, 'agenda-week', async () => expect(selectWeek).toHaveAttribute('aria-pressed', 'true'));
      const refreshed = page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/survey-tasks') && response.ok());
      await interact(main.getByRole('button', {name: 'Tải lại lịch'}), page, info, 'agenda-refreshed', async () => {
        await refreshed;
        await expect(main.getByTestId('agenda-week-count')).toBeVisible();
      });
      const calendar = page.getByLabel('Lịch giám sát theo tuần');
      const event = calendar.getByRole('button', {name: /\d\d:\d\d/}).first();
      await interact(event, page, info, 'agenda-event-popover', async () => {
        const popover = page.getByRole('dialog');
        const detail = popover.getByRole('link', {name: 'Mở hồ sơ chi tiết'});
        await expect(detail).toHaveCSS('color', 'rgb(255, 255, 255)');
        await expect(event.locator('time')).toHaveText(/^\d{2}:\d{2}$/);
        await expect(event.locator('time')).toHaveCSS('font-variant-numeric', 'tabular-nums');
        expect(await event.locator('time').evaluate(node => getComputedStyle(node).fontFamily)).toContain('IBM Plex Mono');
        expect(await event.locator('time').evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(14);
      });
      const detail = page.getByRole('dialog').getByRole('link', {name: 'Mở hồ sơ chi tiết'});
      const detailHref = await detail.getAttribute('href');
      await interact(detail, page, info, 'agenda-event-detail', async () => {
        await expect(page).toHaveURL(url => url.hash === detailHref);
        await expect(main.getByRole('heading').first()).toBeVisible();
      });
      await page.goBack();
      await expect(event).toBeVisible();
      const approvals = main.getByRole('link', {name: /Trung tâm Nghiệm thu/});
      await interact(approvals, page, info, 'agenda-approval-center', async () => {
        await expect(page).toHaveURL(/\/approvals/);
        await expect(main.getByRole('heading', {name: /Trung t\u00e2m Nghi\u1ec7m thu/i}).first()).toBeVisible();
        await expect(main.getByRole('tab', {name: /Tim tuy\u1ebfn/})).toHaveAttribute('aria-selected', 'true');
      });
      for (const [slug, tabName] of [
        ['repair-plan', /Ph\u01b0\u01a1ng \u00e1n s\u1eeda ch\u1eefa/],
        ['repair-final', /Nghi\u1ec7m thu s\u1eeda ch\u1eefa/],
        ['closure', /Thi c\u00f4ng & \u0110\u00f3ng d\u1ef1 \u00e1n/],
        ['transfer', /Chuy\u1ec3n giao ngh\u0129a v\u1ee5/],
        ['geometry', /Tim tuy\u1ebfn/],
      ] as const) {
        const tab = main.getByRole('tab', {name: tabName});
        await interact(tab, page, info, `approvals-tab-${slug}`, async () => {
          await expect(tab).toHaveAttribute('aria-selected', 'true');
        });
      }
      await page.goBack();
      await expect(main.getByRole('heading', {name: 'L\u1ecbch gi\u00e1m s\u00e1t'})).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('Tuy\u1ebfn b\u1ecf d\u00f2ng v\u00f4 danh v\u00e0 gi\u1eef layoutId h\u1ee3p l\u1ec7 khi t\u1ea3i b\u1ed1 tr\u00ed m\u1eb7t \u0111\u01b0\u1eddng \u00b7 mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const detailRequests: string[] = [];
      const validLayoutId = '11111111-2222-4333-8444-555555555555';
      await page.route(url => url.pathname.includes('/pavement-layouts'), async route => {
        const pathname = new URL(route.request().url()).pathname;
        if (pathname.endsWith('/pavement-layouts')) {
          await route.fulfill({
            status: 200,
            json: {
              items: [
                {name: 'B\u1ea3n ghi v\u00f4 danh kh\u00f4ng c\u00f3 ID'},
                {id: '   ', layoutId: validLayoutId, name: 'B\u1ed1 tr\u00ed m\u1eb7t \u0111\u01b0\u1eddng h\u1ee3p l\u1ec7', status: 'PUBLISHED', slabCount: 8},
              ],
            },
          });
          return;
        }
        detailRequests.push(pathname);
        if (pathname.endsWith('/pavement-layouts/' + validLayoutId)) {
          await route.fulfill({
            status: 200,
            json: {
              layoutId: validLayoutId,
              geoJson: {
                type: 'FeatureCollection',
                features: [{type: 'Feature', geometry: {type: 'LineString', coordinates: [[106.62, 10.77], [106.63, 10.78]]}, properties: {}}],
              },
            },
          });
          return;
        }
        await route.fulfill({status: 404, json: {code: 'not_found'}});
      });
      await page.goto('/#/' + calendarProject + '/geometry');
      const grid = page.locator('.routeReviewGrid');
      await expect(grid).toBeVisible();
      await expect(grid).toHaveAttribute('data-pavement-layouts', '1');
      expect(detailRequests).toEqual([`/api/v1/projects/${calendarProject}/pavement-layouts/${validLayoutId}`]);
      await checkDom(page, info, 'geometry-pavement-layout-fallback-mock');
      expect(errors).toEqual([]);
    });
  });
}
