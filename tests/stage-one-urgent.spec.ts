import {expect, test} from '@playwright/test';
import {openSupervisor} from '../tools/test-profile.mjs';
import {checkDom, interact, observeUnexpectedErrors} from './stage-one-checks';

const project = process.env.RG_STAGE_ONE_URGENT_PROJECT;
const item = 'e4e88947-54e3-4044-9219-d1503cc86077';
const boundProject = '8561257b-9581-4bdb-af89-295cac687a3f';
const boundItem = 'c82f63a6-9a7c-4e29-8a71-c0c7af227712';
const overdueProject = '6f039840-13dd-4161-b7c5-7c318df89621';

for (const viewport of [{width: 1280, height: 800}, {width: 1440, height: 900}]) {
  test.describe(`${viewport.width}×${viewport.height}`, () => {
    test.use({viewport, reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write']});
    test.skip(!project, 'Cần dữ liệu kiểm thử Chặng 1 trên Docker (RG_STAGE_ONE_URGENT_PROJECT).');

    test('Cấp bách mở điều kiện, quyền nhận cảnh báo, hồ sơ và các phân mục', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const restrictedCalls: string[] = [];
      page.on('request', req => {
        const url = new URL(req.url());
        if (url.pathname.endsWith('/notification-supervisor') || (url.pathname.includes(item) && url.pathname.endsWith('/eligibility')) ||
            url.pathname.includes('/receiving-requests/') || (url.pathname.endsWith('/users') && url.searchParams.has('role'))) {
          restrictedCalls.push(`${req.method()} ${url.pathname}`);
        }
      });

      const urgent = '/#/' + project + '/urgent';
      await page.goto(urgent);
      const main = page.locator('main');
      await expect(main.getByRole('heading', {name: 'Xử lý cấp bách & An toàn'})).toBeVisible();
      const copy = page.getByRole('button', {name: 'Sao chép mã hạng mục #' + item.slice(0, 4), exact: true});
      const card = main.locator('.urgentItemCard').filter({has: copy});
      await expect(card.getByText('Chờ phân công đội sửa chữa')).toBeVisible();

      await interact(copy, page, info, 'urgent-copied', async () => {
        await expect(copy).toHaveAttribute('data-copy-state', 'copied');
        await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(item);
      });
      await interact(card.getByRole('button', {name: 'Kiểm tra điều kiện'}), page, info, 'urgent-action-clicked', async () => {
        await expect(card.getByRole('status').filter({hasText: /Chưa có phân công đội sửa chữa hiện hành/})).toBeVisible();
      });
      const assignment = card.getByRole('button', {name: 'Giám sát cảnh báo'});
      await interact(assignment, page, info, 'urgent-alert-assignment', async () => {
        await expect(assignment).toHaveAttribute('aria-expanded', 'true');
        await expect(card.getByText(/Quản lý dự án phụ trách phân công và xác nhận/)).toBeVisible();
        await expect(card.getByRole('combobox')).toHaveCount(0);
        await expect(card.getByRole('button', {name: 'Cập nhật phân công'})).toHaveCount(0);
      });
      await interact(assignment, page, info, 'urgent-alert-assignment-closed', async () => {
        await expect(assignment).toHaveAttribute('aria-expanded', 'false');
        await expect(card.getByText(/Quản lý dự án phụ trách phân công và xác nhận/)).toBeHidden();
      });
      await interact(card.getByRole('link', {name: 'Mở hồ sơ', exact: true}), page, info, 'urgent-item-opened', async () => {
        await expect(page).toHaveURL(new RegExp(item + '$'));
        await expect(main.getByTestId('repair-state')).toHaveText('Chờ phân công đội sửa chữa');
        await expect(main.getByText(/Chưa có phân công đang hiệu lực/)).toBeVisible();
      });
      await page.goBack();
      await expect(card).toBeVisible();
      await checkDom(page, info, 'urgent-returned');
      await interact(main.getByRole('link', {name: 'Mở toàn bộ Hồ sơ sửa chữa'}), page, info, 'urgent-all-repairs', async () => {
        await expect(page).toHaveURL(/\/repairs$/);
        await expect(main.getByRole('table', {name: 'Danh sách hồ sơ sửa chữa'}).getByText('Fast Track', {exact: true})).toBeVisible();
      });
      await page.goBack();
      await expect(card).toBeVisible();

      await interact(main.getByRole('tab', {name: 'An toàn tạm thời'}), page, info, 'urgent-safety-tab', async () => {
        await expect(main.getByRole('heading', {name: 'Nghĩa vụ & Biện pháp an toàn tạm thời'})).toBeVisible();
        await expect(main.getByText(/Đang rà soát nghĩa vụ an toàn tạm thời/)).toBeHidden();
      });
      await interact(main.getByRole('tab', {name: /Chờ tiếp nhận/}), page, info, 'urgent-receiving-tab', async () => {
        await expect(main.getByRole('heading', {name: 'Yêu cầu chờ tiếp nhận'})).toBeVisible();
        const crew = main.locator('.urgentItemCard').filter({has: page.getByRole('button', {name: 'Sao chép mã yêu cầu #0912'})});
        await expect(crew.getByText('Yêu cầu này do Đội sửa chữa tiếp nhận.')).toBeVisible();
        await expect(crew.getByRole('button', {name: /Xác nhận tiếp nhận|Chỉ định xử lý/})).toHaveCount(0);
      });

      await interact(main.getByRole('tab', {name: /Quá hạn/}), page, info, 'urgent-overdue-tab', async () => {
        await expect(main.getByRole('heading', {name: 'Nghĩa vụ quá hạn', exact: true})).toBeVisible();
        await expect(main.getByText('Đang tải nghĩa vụ…', {exact: true})).toBeHidden();
      });
      await interact(main.getByRole('tab', {name: /Sửa chữa cấp bách/}), page, info, 'urgent-fast-track-tab', async () => {
        await expect(card).toBeVisible();
      });
      const reloadRequest = page.waitForResponse(res => new URL(res.url()).pathname.endsWith('/repair-packages') && res.ok());
      await interact(main.getByRole('button', {name: 'Làm mới', exact: true}), page, info, 'urgent-refreshed', async () => {
        await reloadRequest;
        await expect(card).toBeVisible();
      });

      await page.goto('/#/' + boundProject + '/urgent');
      const boundCard = main.locator('.urgentItemCard').filter({
        has: page.getByRole('button', {name: 'Sao chép mã hạng mục #' + boundItem.slice(0, 4), exact: true}),
      });
      const eligibility = page.waitForResponse(res => new URL(res.url()).pathname.endsWith('/' + boundItem + '/eligibility'));
      await interact(boundCard.getByRole('button', {name: 'Kiểm tra điều kiện'}), page, info, 'urgent-eligibility-result', async () => {
        expect((await eligibility).status()).toBe(200);
        await expect(boundCard.getByText('Chưa đủ điều kiện xử lý cấp bách', {exact: true})).toBeVisible();
        await expect(boundCard.getByText(/Chưa có đánh giá trước sửa chữa/)).toBeVisible();
        await expect(boundCard.getByText(/Chưa xác minh lần bắt đầu đầu tiên/)).toBeVisible();
      });
      expect(restrictedCalls).toEqual([]);
      expect(errors).toEqual([]);
    });

    test('Quá hạn tìm, xóa từ khóa và sắp xếp bảng nghĩa vụ thật', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto('/#/' + overdueProject + '/urgent/overdue');
      const main = page.locator('main');
      const table = main.getByRole('table', {name: 'Danh sách nghĩa vụ và thời hạn'});
      await expect(table).toBeVisible();
      const search = main.getByRole('searchbox', {name: /Tìm theo tên nghĩa vụ/});
      await search.click();
      await search.fill('Không có kết quả kiểm thử');
      await expect(table).toBeHidden();
      await checkDom(page, info, 'urgent-overdue-filtered');
      await interact(main.getByRole('button', {name: 'Xóa từ khóa'}), page, info, 'urgent-overdue-search-cleared', async () => {
        await expect(table).toBeVisible();
        await expect(search).toHaveValue('');
      });
      for (const [name, slug] of [['Nghĩa vụ', 'kind'], ['Hạn xử lý', 'date'], ['Trạng thái', 'state']]) {
        const button = table.getByRole('button', {name, exact: true});
        await interact(button, page, info, 'urgent-overdue-sorted-by-' + slug, async () => {
          await expect(button.locator('.rgSortIdle')).toHaveCount(0);
        });
      }
      expect(errors).toEqual([]);
    });
  });
}
