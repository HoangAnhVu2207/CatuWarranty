import {expect, test, type Locator, type Page} from '@playwright/test';
import {openSupervisor} from '../tools/test-profile.mjs';

const dashboard = '/#/dashboard';
const widths = [{width: 1280, height: 800}, {width: 1440, height: 900}];
const longName = 'Tuyến đường ven kênh Đông qua khu dân cư Nguyễn Đình Chiểu, đoạn từ cầu Hòa Bình đến nút giao Trường Sơn';

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

async function projectPath(page: Page) {
  await page.goto(dashboard);
  const link = page.getByRole('link', {name: 'Mở dự án'}).first();
  await expect(link).toBeVisible();
  return '/' + (await link.getAttribute('href'))!.replace(/\/project$/, '');
}

async function tabCount(tab: Locator) {
  const badge = tab.locator('.rgTabCount');
  await expect(badge).toHaveText(/^\d+$/);
  return Number(await badge.textContent());
}

function observeErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    const url = message.location().url;
    if (message.type() === 'error' && !url.includes('/api/v1/')) errors.push(message.text());
  });
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    const status = response.status();
    const emptyGeometry = status === 404 && path.endsWith('/road-geometry-submission');
    if (path.startsWith('/api/v1/') && status >= 400 && !emptyGeometry) errors.push(`${status} ${path}`);
  });
  page.on('requestfailed', request => {
    const reason = request.failure()?.errorText;
    if (reason !== 'net::ERR_ABORTED') errors.push(`${reason} ${new URL(request.url()).pathname}`);
  });
  return errors;
}

for (const viewport of widths) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({viewport, reducedMotion: 'reduce'});

    test('01A / 05A giữ tên dự án, menu và bộ lọc khi quay lại', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeErrors(page);
      await page.goto(dashboard);
      const list = page.getByRole('list', {name: 'Danh sách dự án'});
      await expect(list).toBeVisible();
      const rows = list.getByRole('listitem');
      const first = rows.first();
      const title = first.getByRole('heading', {level: 3});
      await expect(title).toBeVisible();
      await expect(page.locator('.rgKpiCard').filter({hasText: 'Khiếm khuyết đang mở'}).locator('strong')).toHaveText(/^\d+$/);
      expect(await first.locator('.supDashMetricCell').evaluateAll(cells => cells.every(cell => cell.scrollWidth <= cell.clientWidth))).toBe(true);
      const find = page.getByRole('searchbox', {name: 'Tìm dự án'});
      expect(await find.evaluate(input => getComputedStyle(input.parentElement!).display)).toBe('flex');
      expect((await first.locator('.supDashRowMain').boundingBox())?.width).toBeGreaterThan(240);
      expect(await title.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      const activity = page.getByRole('complementary', {name: 'Hoạt động gần đây'});
      await expect(activity.getByRole('link').first()).toBeVisible();
      const timeline = await activity.boundingBox();
      const listBox = await list.boundingBox();
      expect(timeline!.y).toBeGreaterThanOrEqual(listBox!.y + listBox!.height);
      await fits(page);
      await page.screenshot({path: info.outputPath('dashboard.png')});
      await activity.evaluate(node => {
        window.scrollBy({top: node.getBoundingClientRect().top - 76, behavior: 'instant'});
      });
      await page.screenshot({path: info.outputPath('dashboard-activity.png')});

      const projectHref = (await first.getByRole('link', {name: /Mở dự án/}).getAttribute('href'))!.replace(/\/project$/, '');
      await first.getByRole('button', {name: /Lối tắt/}).press('Enter');
      for (const [label, suffix] of [['Bản đồ tuyến', '/geometry'], ['Nghiệm thu', '/approvals'], ['Lịch giám sát', '']]) {
        const item = page.getByRole('menuitem', {name: label, exact: true});
        await expect(item).toBeVisible();
        await expect(item).toHaveAttribute('href', projectHref + suffix);
      }
      await page.keyboard.press('Escape');
      await expect(first.getByRole('button', {name: /Lối tắt/})).toBeFocused();
      await page.getByRole('button', {name: 'Có lỗi mở', exact: true}).click();
      const query = (await rows.first().getByRole('heading', {level: 3}).innerText()).split(' ').slice(0, 2).join(' ');
      await page.getByRole('searchbox', {name: 'Tìm dự án'}).fill(query);
      await page.getByRole('button', {name: 'Xem dạng lưới thẻ'}).click();
      const savedUrl = page.url();
      const params = new URLSearchParams(new URL(savedUrl).hash.split('?')[1]);
      expect(Object.fromEntries(params)).toEqual({filter: 'defects', q: query, view: 'cards'});
      const before = await page.locator('.supDashCountPill').first().innerText();
      await page.getByRole('link', {name: 'Mở dự án'}).first().click();
      await expect(page).toHaveURL(/\/project$/);
      await page.goBack();
      await expect(page).toHaveURL(savedUrl);
      await expect(page.getByRole('searchbox', {name: 'Tìm dự án'})).toHaveValue(query);
      await expect(page.getByRole('button', {name: 'Xem dạng lưới thẻ'})).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('.supDashCountPill').first()).toHaveText(before);
      await page.reload();
      await expect(page.getByRole('searchbox', {name: 'Tìm dự án'})).toHaveValue(query);
      await expect(page.locator('.supDashCountPill').first()).toHaveText(before);
      expect(errors).toEqual([]);
    });

    test('02A phân biệt đang tải, dữ liệu dài, lỗi và danh sách rỗng', async ({page}, info) => {
      await openSupervisor(page);
      const projectId = '00000000-0000-4000-8000-000000000001';
      const otherId = '00000000-0000-4000-8000-000000000002';
      let mode: 'long' | 'empty' | 'partial' = 'long';
      await page.route(url => url.pathname === '/api/v1/projects', route => {
        const items = mode === 'empty' ? [] : [{projectId, name: longName, projectCode: 'RG-01'}];
        if (mode === 'partial') items.push({projectId: otherId, name: 'Tuyến thiếu số liệu', projectCode: 'RG-02'});
        return route.fulfill({json: {items}});
      });
      await page.route('**/reports/timeline?**', route => route.fulfill({json: {items: []}}));
      let release!: () => void;
      const pending = new Promise<void>(resolve => { release = resolve; });
      let fail = true;
      await page.route('**/projects/overviews?**', async route => {
        await pending;
        if (fail) await route.fulfill({status: 503, json: {}});
        else await route.fulfill({json: [{
          projectId, warranties: [], openDefects: {availability: 'AVAILABLE', value: mode === 'partial' ? 2 : 0},
        }]});
      });
      try {
        await page.goto(dashboard);
        await page.reload();
        const metric = page.locator('.rgKpiCard').filter({hasText: 'Khiếm khuyết đang mở'});
        await expect(metric).toContainText('Đang tải số liệu');
        await expect(metric.locator('strong')).not.toHaveText('0');
        const title = page.getByRole('link', {name: longName, exact: true});
        await expect(title).toBeVisible();
        expect(await title.evaluate(node => {
          const parent = node.parentElement!;
          return parent.scrollWidth <= parent.clientWidth && getComputedStyle(parent).whiteSpace !== 'nowrap';
        })).toBe(true);
        await fits(page);
        await page.screenshot({path: info.outputPath('dashboard-long-loading.png')});
        release();
        await expect(metric).toContainText('Chưa tải được số liệu');
        await expect(metric.locator('strong')).not.toHaveText('0');
        fail = false;
        await page.getByRole('button', {name: 'Làm mới', exact: true}).click();
        await expect(metric.locator('strong')).toHaveText('0');
        mode = 'partial';
        await page.reload();
        await expect(metric).toContainText('Chưa đủ số liệu');
        await expect(metric.locator('strong')).toHaveText('—');
        await page.getByRole('button', {name: 'Có lỗi mở', exact: true}).click();
        await expect(page.getByText('Một số dự án chưa đủ số liệu để lọc.', {exact: false})).toBeVisible();
        await expect(title).toBeVisible();
        mode = 'empty';
        await page.reload();
        await expect(page.getByText('Chưa có dự án trong phạm vi Giám sát.', {exact: true})).toBeVisible();
        await expect(metric.locator('strong')).toHaveText('0');
        await fits(page);
      } finally {
        release();
      }
    });

    test('03B tách hai danh sách, 04A giữ đúng lối tắt Lịch', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeErrors(page);
      const project = await projectPath(page);
      await page.goto(project + '/urgent');
      const receiving = page.getByRole('tab', {name: /^Chờ tiếp nhận/});
      const overdue = page.getByRole('tab', {name: /^Quá hạn/});
      const waiting = await tabCount(receiving);
      const late = await tabCount(overdue);
      await tabCount(page.getByRole('tab', {name: /^Sửa chữa cấp bách/}));
      const initialY = (await receiving.boundingBox())?.y;
      await receiving.click();
      await expect(page.getByRole('heading', {name: 'Yêu cầu chờ tiếp nhận'})).toBeVisible();
      await expect(page.getByRole('heading', {name: 'Nghĩa vụ quá hạn'})).toHaveCount(0);
      await expect(page.locator('.urgentCardList article')).toHaveCount(waiting);
      if (waiting === 0) await expect(page.getByText('Không có yêu cầu tiếp nhận xử lý nào đang chờ.')).toBeVisible();
      await fits(page);
      await page.screenshot({path: info.outputPath('urgent-receiving.png')});
      await overdue.click();
      await expect(page.getByRole('heading', {name: 'Nghĩa vụ quá hạn'})).toBeVisible();
      expect(Math.abs((await receiving.boundingBox())!.y - initialY!)).toBeLessThanOrEqual(2);
      await expect(page.getByRole('heading', {name: 'Yêu cầu chờ tiếp nhận'})).toHaveCount(0);
      await expect(page.getByRole('table', {name: 'Danh sách nghĩa vụ và thời hạn'}).locator('tbody tr')).toHaveCount(late);
      if (late === 0) await expect(page.getByText('Không có nghĩa vụ quá hạn.')).toBeVisible();
      await fits(page);
      await page.screenshot({path: info.outputPath('urgent.png')});

      await page.goto(project);
      await expect(page.getByRole('heading', {name: 'Lịch giám sát'})).toBeVisible();
      const shortcut = page.getByRole('link', {name: /Trung tâm Nghiệm thu.*Xem hồ sơ chờ duyệt/});
      await expect(shortcut).toHaveAttribute('href', project.slice(1) + '/approvals');
      await expect(page.getByText('5 mục PM trình duyệt')).toHaveCount(0);
      await expect(page.getByRole('heading', {name: 'Cần duyệt', exact: true}).locator('..')).toHaveText(/^Cần duyệt\d+$/);
      await expect(page.getByText(/^Đang tải lịch (khảo sát|hiện trường)/)).toHaveCount(0);
      await expect(page.getByText('Đang tải kế hoạch bay…')).toHaveCount(0);
      await fits(page);
      await page.screenshot({path: info.outputPath('agenda.png')});
      const calendarModes = page.getByRole('group', {name: 'Chế độ xem lịch'});
      await calendarModes.getByRole('button', {name: 'Danh sách', exact: true}).click();
      await fits(page);
      await shortcut.click();
      await expect(page).toHaveURL(/\/approvals$/);
      await page.goBack();
      await expect(page.getByRole('heading', {name: 'Lịch giám sát'})).toBeVisible();
      await expect(calendarModes.getByRole('button', {name: 'Danh sách', exact: true})).toHaveAttribute('aria-pressed', 'true');
      expect(errors).toEqual([]);
    });

    test('03B đọc hết các trang, giữ từ khóa; 04A hiện số khi đã biết', async ({page}) => {
      await openSupervisor(page);
      const project = await projectPath(page);
      const due = '2024-01-02T09:00:00Z';
      const clock = (id: string, kind: string, extra = {}) => ({
        id, kind, originalDueAt: due, currentDueAt: due, overdue: true, extensions: [], ...extra,
      });
      await page.route('**/clocks?**', route => {
        const next = new URL(route.request().url()).searchParams.has('cursor');
        return route.fulfill({json: {
          status: 'OK',
          items: next ? [clock('late-2', 'FirstSafetyCheck')] : [
            clock('late-1', 'FinishedDataSync'), clock('done', 'DeviceHandover', {completedAt: due}),
            clock('active', 'CrewSupplement', {overdue: false}),
          ],
          continuation: next ? null : {cursor: 'next'},
        }});
      });
      let fail = true;
      await page.route('**/receiving-requests?**', route => {
        if (fail) return route.fulfill({status: 503, json: {}});
        const next = new URL(route.request().url()).searchParams.has('after');
        return route.fulfill({json: {items: next ? [{id: 'waiting-2', kind: 'FirstSafetyCheck'}] : [
          {id: 'waiting-1', kind: 'FinishedDataSync'}, {id: 'accepted', acknowledgmentId: 'ack'}, {id: 'done', completedAt: due},
        ], continuation: next ? null : 'next'}});
      });
      await page.goto(project + '/urgent');
      const receiving = page.getByRole('tab', {name: /^Chờ tiếp nhận/});
      const overdue = page.getByRole('tab', {name: /^Quá hạn/});
      await receiving.click();
      await expect(page.getByText('Chưa tải được dữ liệu', {exact: true})).toBeVisible();
      await expect(receiving.locator('.rgTabCount')).toBeEmpty();
      fail = false;
      await page.getByRole('button', {name: 'Thử tải lại'}).click();
      expect(await tabCount(receiving)).toBe(2);
      await expect(page.locator('.urgentCardList article')).toHaveCount(2);
      await overdue.click();
      expect(await tabCount(overdue)).toBe(2);
      const rows = page.getByRole('table').locator('tbody tr');
      await expect(rows).toHaveCount(2);
      await expect(rows.getByText('Kiểm tra an toàn lần đầu')).toBeVisible();
      const search = page.getByRole('searchbox', {name: /^Tìm theo tên nghĩa vụ/});
      await search.fill('Đồng bộ');
      await expect(rows).toHaveCount(1);
      await receiving.click();
      await overdue.click();
      await expect(search).toHaveValue('Đồng bộ');
      await expect(rows).toHaveCount(1);

      fail = true;
      await page.route('**/repair-packages?**', route => route.fulfill({json: {items: []}}));
      await page.route('**/field-inspection-tasks?**', route => route.fulfill({json: {items: [{
        id: '00000000-0000-4000-8000-000000000010', dueAt: new Date().toISOString(), status: 'NEEDS_SUPPLEMENT',
      }]}}));
      await page.route('**/road-geometry-submission', route => fail
        ? route.fulfill({status: 503, json: {}})
        : route.fulfill({json: {status: 'Submitted'}}));
      await page.goto(project);
      const queueHeading = page.getByRole('heading', {name: 'Cần duyệt', exact: true});
      await expect(page.getByText('Chưa tải được dữ liệu', {exact: true})).toBeVisible();
      await expect(queueHeading.locator('..')).toHaveText('Cần duyệt');
      fail = false;
      await page.getByRole('button', {name: 'Thử tải lại'}).click();
      await expect(queueHeading.locator('..')).toHaveText('Cần duyệt1');
      const calendar = page.locator('[aria-label="Lịch giám sát theo tuần"]');
      const event = calendar.getByRole('button', {name: /Hạn đo đạc/});
      await expect(event).toBeVisible();
      expect(await event.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await event.click();
      await expect(page.getByRole('link', {name: 'Mở hồ sơ chi tiết'})).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByRole('group', {name: 'Chế độ xem lịch'}).getByRole('button', {name: 'Danh sách'}).click();
      await expect(event).toBeVisible();
      expect(await event.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    });
  });
}
