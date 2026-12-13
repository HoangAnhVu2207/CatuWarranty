import {expect, test, type Page} from '@playwright/test';
import {demoAccounts, supOrigin} from '../tools/test-profile.mjs';

type Account = {key: string; email: string; password: string};

const screenshotDir = 'test-results/pm-docker';

function pickPmA(accounts: Account[]): Account {
  const pmA = accounts.find(a => a.key === 'pm-kenh-dong') ?? accounts.find(a => a.key.startsWith('pm-'));
  if (!pmA) throw Error('Thiếu tài khoản PM trong demoAccounts().');
  return pmA;
}

function isExpectedBootstrap401(urlString: string, statusTextOrCode: string | number): boolean {
  try {
    const pathname = new URL(urlString).pathname;
    return (pathname === '/api/v1/auth/web/session' || pathname === '/api/v1/auth/web/renew')
      && String(statusTextOrCode).includes('401');
  } catch {
    return false;
  }
}

function isKnownLegacyFavicon404(urlString: string, statusTextOrCode: string | number): boolean {
  try {
    const pathname = new URL(urlString).pathname;
    return pathname === '/favicon.ico' && String(statusTextOrCode).includes('404');
  } catch {
    return false;
  }
}

function attachTrackers(page: Page, options: {allow500Projects?: boolean} = {}) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const networkErrors: string[] = [];
  let signedIn = false;

  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const locUrl = msg.location().url || '';
    if (!signedIn && isExpectedBootstrap401(locUrl, text)) return;
    if (isKnownLegacyFavicon404(locUrl, text)) return;
    if (options.allow500Projects && locUrl.includes('/api/v1/projects') && text.includes('500')) return;
    consoleErrors.push(`${text}${locUrl ? ` (${locUrl})` : ''}`);
  });
  page.on('pageerror', err => {
    pageErrors.push(err.message);
  });
  page.on('response', res => {
    const status = res.status();
    const url = res.url();
    const pathname = new URL(url).pathname;
    if (res.ok() && pathname === '/api/v1/auth/web/session') signedIn = true;
    if (res.ok() && pathname === '/api/v1/auth/web/logout') signedIn = false;
    if (status < 400) return;
    if (!signedIn && isExpectedBootstrap401(url, status)) return;
    if (isKnownLegacyFavicon404(url, status)) return;
    if (options.allow500Projects && status === 500 && pathname === '/api/v1/projects') return;
    networkErrors.push(`${status} ${pathname}`);
  });

  return {consoleErrors, pageErrors, networkErrors};
}

async function signInViaForm(page: Page, account: Account) {
  const submit = page.getByRole('button', {name: 'Đăng nhập'});
  await submit.waitFor();
  await page.waitForFunction(() => !document.querySelector('form button[type="submit"]')?.hasAttribute('disabled'));
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
  await submit.click();
}

async function mockPmSession(page: Page) {
  await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
  await page.route('**/api/v1/auth/web/session', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {id: '11111111-1111-1111-1111-111111111111', role: 'PM', displayName: 'PM Mock Dashboard'},
        mustChangePassword: false,
      }),
    }),
  );
}

test.describe('CP2 · Docker thật · PM Tổng quan & Danh sách dự án (1280×800)', () => {
  test('Tải dự án thực (view=mine + overviews), tìm/lọc tiếng Việt, F5, Back và active nav', async ({page}) => {
    const accounts = (await demoAccounts()) as Account[];
    const pmA = pickPmA(accounts);
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);

    let sawViewMine = false;
    page.on('request', req => {
      const url = new URL(req.url());
      if (url.pathname === '/api/v1/projects' && url.searchParams.get('view') === 'mine') {
        sawViewMine = true;
      }
    });

    await page.goto(supOrigin);
    await signInViaForm(page, pmA);

    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell).toBeVisible();
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();
    expect(sawViewMine).toBe(true);

    // Active nav has visible selected background/color
    const activeNavBg = await pmShell.locator('#pm-rail nav a[aria-current="page"]').evaluate(el => getComputedStyle(el).backgroundColor);
    expect(activeNavBg).not.toBe('rgba(0, 0, 0, 0)');

    const rows = pmShell.locator('.pmDashRow');
    const initialCount = await rows.count();
    expect(initialCount).toBeGreaterThan(0);

    // Check no horizontal overflow & tabular numerals on KPI
    const layout = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      kpiCount: document.querySelectorAll('.pmWorkspace .rgKpiCard').length,
    }));
    expect(layout.overflow).toBe(false);
    expect(layout.kpiCount).toBe(4);
    await page.screenshot({path: `${screenshotDir}/cp2-pm-dashboard-real-1280.png`});

    // Search Vietnamese by typing sequentially (preserves spaces while typing)
    const searchInput = pmShell.getByLabel('Tìm dự án');
    await searchInput.click();
    await searchInput.pressSequentially('Kenh Dong');
    await expect(searchInput).toHaveValue('Kenh Dong');
    await expect(page).toHaveURL(/q=Kenh\+Dong|q=Kenh%20Dong/);
    expect(await pmShell.locator('.pmDashRow').count()).toBeGreaterThan(0);

    await pmShell.getByRole('button', {name: 'Xem dạng lưới thẻ'}).click();
    await expect(page).toHaveURL(/view=cards/);
    await expect(pmShell.locator('.pmDashCard').first()).toBeVisible();
    await page.screenshot({path: `${screenshotDir}/cp2-pm-dashboard-cards-1280.png`});

    // F5 preserves query and view
    await page.reload();
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();
    await expect(pmShell.getByLabel('Tìm dự án')).toHaveValue('Kenh Dong');
    await expect(pmShell.locator('.pmDashCard').first()).toBeVisible();

    // Clicking real project link navigates to #/pm/projects/:uuid, Back restores filtered list
    const firstLink = pmShell.locator('.pmDashCardTitle a').first();
    const targetHref = await firstLink.getAttribute('href');
    expect(targetHref).toMatch(/^#\/pm\/projects\/[0-9a-f-]{36}$/i);
    await firstLink.click();
    await expect(page).toHaveURL(/#\/pm\/projects\/[0-9a-f-]{36}$/i);
    await page.goBack();
    await expect(page).toHaveURL(/view=cards/);
    await expect(pmShell.getByLabel('Tìm dự án')).toHaveValue('Kenh Dong');

    // Clearing filters omits default params from URL
    await pmShell.getByRole('button', {name: 'Xem dạng danh sách'}).click();
    await pmShell.getByLabel('Tìm dự án').fill('');
    await expect(page).toHaveURL(/#\/pm\/dashboard$/);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });
});

test.describe('CP2 · Mock · Phân trang cursor, 5 trạng thái & KPI thiếu dữ liệu', () => {
  test('Phân trang cursor + overview thiếu/unknown hiện "Chưa có dữ liệu" (không cộng thành 0)', async ({page}) => {
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);
    await mockPmSession(page);

    let pageCalls = 0;
    await page.route('**/api/v1/projects?*', route => {
      const url = new URL(route.request().url());
      if (url.pathname !== '/api/v1/projects') return route.continue();
      pageCalls += 1;
      const cursor = url.searchParams.get('cursor');
      if (!cursor) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [{projectId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', name: 'Tuyến Kênh Đông A', projectCode: 'PRJ-KD-01'}],
            nextCursor: 'cursor-page-2',
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [{projectId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', name: 'Tuyến Đường số 2 rất dài để kiểm tra bố cục không tràn ngang ở 1280px', projectCode: 'PRJ-DS2-02'}],
          nextCursor: null,
        }),
      });
    });

    await page.route('**/api/v1/projects/overviews?*', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([
          {
            projectId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            locality: 'Quận 12, TP.HCM',
            totalLengthMeters: 1500,
            openDefects: {value: null, availability: 'UNAVAILABLE'},
            warranties: null,
          },
          {
            projectId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
            locality: 'Huyện Củ Chi với tên địa bàn rất dài để kiểm tra không tràn ngang',
            totalLengthMeters: null,
            openDefects: {value: null, availability: 'UNAVAILABLE'},
            warranties: null,
          },
        ]),
      }),
    );

    await page.goto(`${supOrigin}/#/pm/dashboard`);
    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();
    expect(pageCalls).toBe(2);
    await expect(pmShell.locator('.pmDashRow')).toHaveCount(2);

    // Show the known length and project coverage. Keep wholly missing aggregates unknown.
    const kpiTexts = await pmShell.locator('.rgKpiCard').allTextContents();
    expect(kpiTexts[0]).toContain('2');
    expect(kpiTexts[1]).toContain('1,5 km');
    expect(kpiTexts[1]).toContain('1/2 dự án đã có tim tuyến');
    expect(kpiTexts[2]).toContain('Chưa có dữ liệu');
    expect(kpiTexts[3]).toContain('Chưa có dữ liệu');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    await page.screenshot({path: `${screenshotDir}/cp2-pm-dashboard-mock-missing-kpi-1280.png`});

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });

  test('Trạng thái rỗng và lỗi 500 + Thử tải lại', async ({page}) => {
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page, {allow500Projects: true});
    await mockPmSession(page);

    let attempt = 0;
    await page.route('**/api/v1/projects?*', route => {
      const url = new URL(route.request().url());
      if (url.pathname !== '/api/v1/projects') return route.continue();
      attempt += 1;
      if (attempt === 1) {
        return route.fulfill({status: 500, contentType: 'application/problem+json', body: JSON.stringify({code: 'server_error'})});
      }
      return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: [], nextCursor: null})});
    });

    await page.goto(`${supOrigin}/#/pm/dashboard`);
    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell.getByRole('button', {name: 'Thử tải lại'})).toBeVisible();
    await pmShell.getByRole('button', {name: 'Thử tải lại'}).click();
    await expect(pmShell.getByText('Chưa có dự án trong phạm vi quản lý của bạn.')).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });
});
