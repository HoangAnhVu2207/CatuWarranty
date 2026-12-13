import {expect, test, type Page, type TestInfo} from '@playwright/test';
import {openSupervisor} from '../tools/test-profile.mjs';

// Verified SUP project ID (DKD thực thuộc SUP); notifications-only route never intercepts /auth/web/*
const SUP_PROJECT = '72f84201-c001-4000-8000-000000000001';
const RAW_AS_OF = '2026-12-07T03:00:00.1234567Z';
const NEWER_AS_OF = '2026-12-07T03:05:00.0000000Z';

type MockNotif = {
  id: string;
  title: string;
  message: string;
  read: boolean;
  occurredAt: string;
  version: string;
};

function makeFixtureItems(): MockNotif[] {
  return [
    {id: '00000000-0000-4000-8000-000000000001', title: 'Cảnh báo tuyến', message: 'Fixture thông báo chưa đọc 1', read: false, occurredAt: '2026-12-07T02:50:00Z', version: 'djE='},
    {id: '00000000-0000-4000-8000-000000000002', title: 'Duyệt sửa chữa', message: 'Fixture thông báo chưa đọc 2', read: false, occurredAt: '2026-12-07T02:55:00Z', version: 'djI='},
    {id: '00000000-0000-4000-8000-000000000003', title: 'Hồ sơ cũ', message: 'Fixture thông báo đã đọc 3', read: true, occurredAt: '2026-12-07T01:00:00Z', version: 'djM='},
  ];
}

async function loginAndOpenInbox(
  page: Page,
  width: number,
  height: number,
  setupNotificationsRoute: () => Promise<void>,
) {
  await page.setViewportSize({width, height});
  // Register notifications-only route BEFORE openSupervisor so Bell receives fixture on initial mount
  // (never intercepts /auth/web/csrf or /auth/web/login)
  await setupNotificationsRoute();
  await openSupervisor(page);
  await page.goto(`/#/${SUP_PROJECT}/notifications`);
  await expect(page.getByRole('heading', {name: 'Thông báo', level: 1})).toBeVisible();
}

for (const {width, height} of [
  {width: 1920, height: 1080},
  {width: 1440, height: 900},
  {width: 375, height: 812},
]) {
  test(`Inbox & Bell multi-batch, GET chậm giữ dữ liệu & khóa lặp, nhập liệu & toggle Bell (${width}×${height})`, async ({page}, testInfo: TestInfo) => {
    const items = makeFixtureItems();
    const posts: {body: Record<string, unknown>; key: string; csrf: string}[] = [];
    let getCount = 0;
    let delayRefresh = false;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>(resolve => {
      releaseRefresh = resolve;
    });

    await loginAndOpenInbox(page, width, height, async () => {
      await page.route('**/api/v1/notifications**', async route => {
        const req = route.request();
        const url = new URL(req.url());
        if (req.method() === 'POST' && url.pathname.endsWith('/read-batch')) {
          const body = JSON.parse(req.postData() || '{}') as Record<string, unknown>;
          const key = req.headers()['idempotency-key'] || '';
          const csrf = req.headers()['x-csrf-token'] || '';
          posts.push({body, key, csrf});

          if (posts.length === 1) {
            items[0].read = true;
            await route.fulfill({
              json: {updated: 1, hasMore: true, through: RAW_AS_OF, snapshotVersion: 'snap-fixture-1'},
            });
          } else {
            items[1].read = true;
            delayRefresh = true;
            await route.fulfill({
              json: {updated: 1, hasMore: false, through: RAW_AS_OF, snapshotVersion: 'snap-fixture-1'},
            });
          }
          return;
        }

        getCount += 1;
        if (delayRefresh) {
          await refreshGate;
        }
        await route.fulfill({json: {items, asOf: RAW_AS_OF}});
      });
    });

    const bellBtn = page.getByRole('button', {name: /Thông báo \(2 chưa đọc\)/});
    await expect(bellBtn).toBeVisible();

    // Test typing in search input (scoped heading includes interpolated title — message) & toggling Bell
    const searchInput = page.getByRole('searchbox', {name: 'Tìm thông báo'});
    await searchInput.fill('chưa đọc 1');
    await expect(page.getByRole('heading', {name: /Fixture thông báo chưa đọc 1/})).toBeVisible();
    await searchInput.fill('');

    await bellBtn.click();
    await expect(page.locator('#sup-notif-popover')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#sup-notif-popover')).toHaveCount(0);

    const beforeScroll = await page.evaluate(() => window.scrollY);
    const markAllBtn = page.getByTestId('inbox-mark-all-read');
    await markAllBtn.focus();
    const getBeforeClick = getCount;
    await markAllBtn.click();

    // During slow GET refresh: old data is retained (bell does NOT flash 0), button stays aria-disabled
    await expect(page.getByText('Đã đánh dấu 2 thông báo là đã đọc.')).toBeVisible();
    await expect(page.getByRole('button', {name: /Thông báo \(2 chưa đọc\)/})).toBeVisible();
    await expect(markAllBtn).toHaveAttribute('aria-disabled', 'true');
    // Attempt repeat via keyboard Enter during slow GET — must NOT send extra POST
    await markAllBtn.press('Enter');
    expect(posts).toHaveLength(2);

    releaseRefresh();

    // After GET refresh completes: both Bell & Inbox update atomically
    await expect(page.getByRole('button', {name: 'Thông báo', exact: true})).toBeVisible();
    await expect(markAllBtn).toHaveCount(0);
    await expect(page.getByRole('heading', {name: 'Thông báo', level: 1})).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(beforeScroll);

    // Contract assertions
    expect(posts).toHaveLength(2);
    expect(posts[0].body).toEqual({through: RAW_AS_OF, limit: 100});
    expect(posts[1].body).toEqual({through: RAW_AS_OF, limit: 100, snapshotVersion: 'snap-fixture-1'});
    expect(posts[0].key).toBeTruthy();
    expect(posts[1].key).toBeTruthy();
    expect(posts[1].key).not.toBe(posts[0].key);
    expect(posts[0].csrf).toBeTruthy();
    expect(getCount - getBeforeClick).toBe(2);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    await page.screenshot({path: testInfo.outputPath(`inbox-after-read-batch-${width}x${height}.png`), fullPage: false});
  });
}

test('Đồng bộ khóa aria-disabled giữa Inbox và Bell, và không cướp focus khi đã chuyển chỗ khác', async ({page}, testInfo: TestInfo) => {
  const items = makeFixtureItems();
  let releasePost!: () => void;
  const postGate = new Promise<void>(resolve => {
    releasePost = resolve;
  });

  await loginAndOpenInbox(page, 1440, 900, async () => {
    await page.route('**/api/v1/notifications**', async route => {
      const req = route.request();
      if (req.method() === 'POST' && req.url().includes('/read-batch')) {
        await postGate;
        items.forEach(item => {
          item.read = true;
        });
        await route.fulfill({
          json: {updated: 2, hasMore: false, through: RAW_AS_OF, snapshotVersion: 'snap-bell'},
        });
        return;
      }
      await route.fulfill({json: {items, asOf: RAW_AS_OF}});
    });
  });

  // Start mark-all from Inbox, then open Bell before releasing POST to observe shared aria-disabled
  const inboxReadAll = page.getByTestId('inbox-mark-all-read');
  await inboxReadAll.click();
  await expect(inboxReadAll).toHaveAttribute('aria-disabled', 'true');

  await page.getByRole('button', {name: /Thông báo \(2 chưa đọc\)/}).click();
  const popover = page.locator('#sup-notif-popover');
  await expect(popover).toBeVisible();
  const bellReadAll = popover.getByTestId('bell-mark-all-read');
  await expect(bellReadAll).toHaveAttribute('aria-disabled', 'true');

  // Move focus to another button inside popover while request is in flight
  const unreadTab = popover.getByRole('button', {name: 'Chưa đọc'});
  await unreadTab.focus();
  releasePost();

  await expect(bellReadAll).toHaveCount(0);
  // Must NOT steal focus from unreadTab
  await expect(unreadTab).toBeFocused();
  await page.screenshot({path: testInfo.outputPath('bell-after-read-batch-1440x900.png'), fullPage: false});
});

test('Thiếu asOf vô hiệu hóa nút (aria-disabled), keyboard Enter 0 POST và phục hồi bằng nút Thử lại', async ({page}) => {
  const items = makeFixtureItems();
  let hasValidAsOf = false;
  let postCount = 0;

  await loginAndOpenInbox(page, 1440, 900, async () => {
    await page.route('**/api/v1/notifications**', async route => {
      if (route.request().method() === 'POST') {
        postCount += 1;
        await route.fulfill({status: 400, json: {}});
        return;
      }
      await route.fulfill({
        json: hasValidAsOf ? {items, asOf: RAW_AS_OF} : {items},
      });
    });
  });

  const markAllBtn = page.getByTestId('inbox-mark-all-read');
  await expect(markAllBtn).toHaveAttribute('aria-disabled', 'true');
  await markAllBtn.focus();
  await markAllBtn.press('Enter');
  await expect(page.getByText(/Chưa nhận được mốc thời gian hợp lệ/)).toBeVisible();
  expect(postCount).toBe(0);

  hasValidAsOf = true;
  await page.getByRole('button', {name: 'Thử lại'}).click();
  await expect(markAllBtn).toHaveAttribute('aria-disabled', 'false');
});

test('Partial progress, lỗi GET refresh hiện nút Thử lại ở cả Inbox và Bell, và giữ thông báo mới sau snapshot', async ({page}) => {
  const items = makeFixtureItems();
  let batch = 0;
  let failRefreshOnce = false;

  await loginAndOpenInbox(page, 1440, 900, async () => {
    await page.route('**/api/v1/notifications**', async route => {
      const req = route.request();
      if (req.method() === 'POST' && req.url().includes('/read-batch')) {
        batch += 1;
        if (batch === 1) {
          items[0].read = true;
          items.unshift({
            id: '00000000-0000-4000-8000-000000000099',
            title: 'Thông báo mới sau snapshot',
            message: 'Fixture mới tới sau mốc asOf',
            read: false,
            occurredAt: '2026-12-07T03:04:00Z',
            version: 'djk5',
          });
          failRefreshOnce = true;
          await route.fulfill({
            json: {updated: 1, hasMore: true, through: RAW_AS_OF, snapshotVersion: 'snap-partial'},
          });
          return;
        }
        await route.fulfill({status: 500, json: {code: 'internal_error'}});
        return;
      }
      if (failRefreshOnce) {
        await route.fulfill({status: 503, json: {code: 'service_unavailable'}});
        return;
      }
      await route.fulfill({json: {items, asOf: batch > 0 ? NEWER_AS_OF : RAW_AS_OF}});
    });
  });

  await page.getByTestId('inbox-mark-all-read').click();
  await expect(page.getByText(/Đã đánh dấu 1 thông báo trước khi gặp lỗi/)).toBeVisible();
  // Refresh GET failed (503): both Inbox and Bell keep old data, block writes on stale snapshot, and expose Thử lại
  const inboxReadAll = page.getByTestId('inbox-mark-all-read');
  await expect(inboxReadAll).toHaveAttribute('aria-disabled', 'true');
  const batchCountAtError = batch;
  await inboxReadAll.focus();
  await inboxReadAll.press('Enter');
  expect(batch).toBe(batchCountAtError);
  await expect(page.locator('.inboxRowActions button').first()).toBeDisabled();

  const inboxRetry = page.locator('.supInbox').getByRole('button', {name: 'Thử lại'});
  await expect(inboxRetry).toBeVisible();

  await page.getByRole('button', {name: /Thông báo \(2 chưa đọc\)/}).click();
  const bellRetry = page.locator('#sup-notif-popover').getByRole('button', {name: 'Thử lại'});
  await expect(bellRetry).toBeVisible();
  await expect(page.locator('#sup-notif-popover .supBellTick').first()).toBeDisabled();

  // Recover via Thử lại in Bell & Inbox
  failRefreshOnce = false;
  await bellRetry.click();
  await inboxRetry.click();
  await expect(page.getByRole('heading', {name: /Fixture mới tới sau mốc asOf/})).toBeVisible();
  await expect(page.getByRole('button', {name: /Thông báo \(2 chưa đọc\)/})).toBeVisible();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`Ảnh badge sắc nét sau chuyển unread->read với motion=${reducedMotion}`, async ({page}, testInfo: TestInfo) => {
    await page.emulateMedia({reducedMotion});
    const items = makeFixtureItems();
    await loginAndOpenInbox(page, 1440, 900, async () => {
      await page.route('**/api/v1/notifications**', async route => {
        const req = route.request();
        if (req.method() === 'POST' && req.url().includes('/read-batch')) {
          items.forEach(item => {
            item.read = true;
          });
          await route.fulfill({
            json: {updated: 2, hasMore: false, through: RAW_AS_OF, snapshotVersion: 'snap-motion'},
          });
          return;
        }
        await route.fulfill({json: {items, asOf: RAW_AS_OF}});
      });
    });

    await page.getByTestId('inbox-mark-all-read').click();
    await expect(page.getByTestId('inbox-mark-all-read')).toHaveCount(0);
    await expect(page.locator('.inboxCard[data-read="true"]')).toHaveCount(3);

    // Assert immediately (no wait): 1 crisp label per row and computed filter is none/blur(0px)
    const badgeMetrics = await page.locator('.inboxCard').evaluateAll(cards =>
      cards.map(card => {
        const pills = Array.from(card.querySelectorAll('.supStatus'));
        const filters = pills.flatMap(pill =>
          [pill, ...Array.from(pill.querySelectorAll('*'))].map(el => getComputedStyle(el).filter),
        );
        return {
          pillCount: pills.length,
          text: pills.map(p => (p.textContent || '').trim()),
          filters,
        };
      }),
    );
    for (const metric of badgeMetrics) {
      expect(metric.pillCount).toBe(1);
      expect(metric.text).toEqual(['Đã đọc']);
      for (const f of metric.filters) {
        expect(['none', 'blur(0px)']).toContain(f);
      }
    }
    await page.screenshot({path: testInfo.outputPath(`inbox-badges-immediate-${reducedMotion}.png`), fullPage: false});
  });
}
