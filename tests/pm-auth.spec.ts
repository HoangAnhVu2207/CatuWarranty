import {expect, test, type Page} from '@playwright/test';
import {demoAccounts, supervisorAccount, supOrigin} from '../tools/test-profile.mjs';

type Account = {key: string; email: string; password: string};

const screenshotDir = 'test-results/pm-docker';

function pickPmAccounts(accounts: Account[]): {pmA: Account; pmB?: Account} {
  const pmA = accounts.find(a => a.key === 'pm-kenh-dong') ?? accounts.find(a => a.key.startsWith('pm-'));
  if (!pmA) throw Error('Thiếu tài khoản PM trong demoAccounts().');
  const pmB = accounts.find(a => a.key.startsWith('pm-') && a.key !== pmA.key);
  return {pmA, pmB};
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

function attachTrackers(page: Page) {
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

async function assertPmLayoutAndTypography(page: Page) {
  const metrics = await page.evaluate(() => {
    const h1 = document.querySelector('.pmWorkspace h1');
    const bodyFont = getComputedStyle(document.body).fontFamily;
    const h1Font = h1 ? getComputedStyle(h1).fontFamily : '';
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      bodyFont,
      h1Font,
      dataApp: document.documentElement.dataset.app,
    };
  });
  expect(metrics.overflow).toBe(false);
  expect(metrics.bodyFont).toMatch(/Be Vietnam Pro/i);
  expect(metrics.h1Font).toMatch(/Be Vietnam Pro/i);
  expect(metrics.dataApp).toBe('supervisor');
}

test.describe('CP1 · Docker thật · WebSession PM & đối chứng SUP (1280×800)', () => {
  test('PM login → Tổng quan → F5 → deep link & malformed URL → logout', async ({page}) => {
    const accounts = (await demoAccounts()) as Account[];
    const {pmA} = pickPmAccounts(accounts);
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);

    await page.goto(supOrigin);
    await expect(page.getByText('Cổng Giám sát & Quản lý dự án RoadGuard.')).toBeVisible();

    await signInViaForm(page, pmA);

    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell).toBeVisible();
    await expect(page).toHaveURL(/#\/pm\/dashboard$/);
    await expect(pmShell.getByRole('heading', {level: 1, name: 'Tổng quan Quản lý dự án'})).toBeVisible();

    const navLinks = pmShell.locator('#pm-rail nav a');
    await expect(navLinks.nth(0)).toHaveAttribute('href', '#/pm/dashboard');
    await expect(navLinks.nth(0)).toHaveAttribute('aria-current', 'page');
    await expect(navLinks.nth(1)).toHaveAttribute('href', '#/pm/projects');

    await assertPmLayoutAndTypography(page);
    await page.screenshot({path: `${screenshotDir}/cp1-pm-dashboard-1280.png`});

    // F5 keeps PM session and route
    await page.reload();
    await expect(pmShell).toBeVisible();
    await expect(page).toHaveURL(/#\/pm\/dashboard$/);

    // Real nav to #/pm/projects works, and clicking a real project opens CP3 detail screen
    await navLinks.nth(1).click();
    await expect(page).toHaveURL(/#\/pm\/projects$/);
    await expect(navLinks.nth(1)).toHaveAttribute('aria-current', 'page');
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();

    const firstProjectLink = pmShell.locator('.pmDashRow h3 a').first();
    await firstProjectLink.click();
    await expect(page).toHaveURL(/#\/pm\/projects\/[0-9a-f-]{36}$/i);
    await expect(pmShell.locator('.pmProjectDetail[data-route-ready="true"]')).toBeVisible();
    await pmShell.getByRole('link', {name: 'Tổng quan', exact: true}).click();
    await expect(page).toHaveURL(/#\/pm\/dashboard$/);
    await page.screenshot({path: `${screenshotDir}/cp1-pm-deeplink-back-1280.png`});

    // Malformed percent-encoding & non-UUID project route must not crash shell
    await page.goto(`${supOrigin}/#/pm/projects/%ZZ`);
    await expect(pmShell).toBeVisible();
    await expect(pmShell.getByRole('heading', {level: 1, name: 'Đường dẫn không hợp lệ'})).toBeVisible();
    await pmShell.getByRole('link', {name: 'Về Tổng quan Quản lý dự án'}).click();
    await expect(page).toHaveURL(/#\/pm\/dashboard$/);
    await page.screenshot({path: `${screenshotDir}/cp1-pm-malformed-recovery-1280.png`});

    // Real logout clears session and F5 stays logged out
    await pmShell.getByRole('button', {name: 'Đăng xuất'}).click();
    await expect(page.getByRole('button', {name: 'Đăng nhập'})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', {name: 'Đăng nhập'})).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });

  test('PM A logout → Back → PM B không rò rỉ shell hay state cũ', async ({page}) => {
    const accounts = (await demoAccounts()) as Account[];
    const {pmA, pmB} = pickPmAccounts(accounts);
    test.skip(!pmB, 'Cần tối thiểu 2 tài khoản PM để kiểm tra cô lập principal.');

    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);
    const pmShell = page.locator('.pmWorkspace');

    await page.goto(supOrigin);
    await signInViaForm(page, pmA);
    await expect(pmShell).toBeVisible();
    const pmAName = (await pmShell.locator('.pmAccountLabel').textContent())?.trim() ?? '';
    expect(pmAName.length).toBeGreaterThan(0);

    await pmShell.getByRole('button', {name: 'Đăng xuất'}).click();
    await expect(page.getByRole('button', {name: 'Đăng nhập'})).toBeVisible();

    await page.goBack();
    await expect(pmShell).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Đăng nhập'})).toBeVisible();

    await signInViaForm(page, pmB!);
    await expect(pmShell).toBeVisible();
    await expect(page).toHaveURL(/#\/pm\/dashboard$/);
    const pmBName = (await pmShell.locator('.pmAccountLabel').textContent())?.trim() ?? '';
    expect(pmBName.length).toBeGreaterThan(0);
    expect(pmBName).not.toBe(pmAName);

    await page.screenshot({path: `${screenshotDir}/cp1-pm-b-isolated-1280.png`});
    await pmShell.getByRole('button', {name: 'Đăng xuất'}).click();
    await expect(page.getByRole('button', {name: 'Đăng nhập'})).toBeVisible();

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });

  test('Song song 2 Chrome contexts (SUP + PM) & SUP Back vào namespace PM', async ({browser}) => {
    const accounts = (await demoAccounts()) as Account[];
    const sup = (await supervisorAccount()) as Account;
    const {pmA} = pickPmAccounts(accounts);

    const supCtx = await browser.newContext({viewport: {width: 1920, height: 1080}});
    const pmCtx = await browser.newContext({viewport: {width: 1280, height: 800}, deviceScaleFactor: 1});
    try {
      const supPage = await supCtx.newPage();
      const pmPage = await pmCtx.newPage();
      const supTrack = attachTrackers(supPage);
      const pmTrack = attachTrackers(pmPage);

      // Context 1: SUP login → landing Tổng quan → Lịch giám sát → F5 → thử vào #/pm/dashboard
      await supPage.goto(supOrigin);
      await signInViaForm(supPage, sup);
      await expect(supPage.locator('.supWorkspace:not(.pmWorkspace)')).toBeVisible();
      await expect(supPage.getByRole('heading', {level: 1, name: 'Tổng quan đa dự án'})).toBeVisible();

      await supPage.getByRole('link', {name: 'Lịch giám sát'}).click();
      await expect(supPage).toHaveURL(/#\/[a-f0-9-]{36}$/i);
      const calendarUrl = supPage.url();
      await supPage.reload();
      await expect(supPage).toHaveURL(calendarUrl);

      // SUP navigates to PM namespace → must replace back to SUP landing, never mount PM shell
      await supPage.goto(`${supOrigin}/#/pm/dashboard`);
      await expect(supPage).toHaveURL(/#\/dashboard$/);
      await expect(supPage.locator('.pmWorkspace')).toHaveCount(0);
      await expect(supPage.getByRole('heading', {level: 1, name: 'Tổng quan đa dự án'})).toBeVisible();
      await supPage.screenshot({path: `${screenshotDir}/cp1-sup-regression-1920.png`});

      // Context 2: PM login in parallel
      await pmPage.goto(supOrigin);
      await signInViaForm(pmPage, pmA);
      await expect(pmPage.locator('.pmWorkspace')).toBeVisible();
      await expect(pmPage).toHaveURL(/#\/pm\/dashboard$/);

      expect(supTrack.pageErrors).toEqual([]);
      expect(supTrack.consoleErrors).toEqual([]);
      expect(supTrack.networkErrors).toEqual([]);
      expect(pmTrack.pageErrors).toEqual([]);
      expect(pmTrack.consoleErrors).toEqual([]);
      expect(pmTrack.networkErrors).toEqual([]);
    } finally {
      await supCtx.close();
      await pmCtx.close();
    }
  });
});

test.describe('CP1 · Mock · Renew 401 & từ chối role ngoài {SUPERVISOR, PM}', () => {
  test('401 session → renew thành công → vào PM shell tại #/pm/dashboard', async ({page}) => {
    let sessionCalls = 0;
    let renewCalls = 0;
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);

    await page.route('**/api/v1/projects?*', route =>
      route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: [], nextCursor: null})}),
    );
    await page.route('**/api/v1/auth/web/csrf', route =>
      route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({requestToken: 'mock-csrf'})}),
    );
    await page.route('**/api/v1/auth/web/renew', route => {
      renewCalls += 1;
      return route.fulfill({status: 204, body: ''});
    });
    await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
    await page.route('**/api/v1/auth/web/session', route => {
      sessionCalls += 1;
      if (sessionCalls === 1) {
        return route.fulfill({status: 401, contentType: 'application/problem+json', body: JSON.stringify({code: 'session_expired'})});
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {id: '11111111-1111-1111-1111-111111111111', role: 'PM', displayName: 'PM Kiểm thử Renew'},
          mustChangePassword: false,
        }),
      });
    });

    await page.goto(`${supOrigin}/#/pm/dashboard`);
    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell).toBeVisible();
    await expect(pmShell.locator('.pmAccountLabel')).toContainText('PM Kiểm thử Renew');
    expect(renewCalls).toBe(1);
    expect(sessionCalls).toBe(2);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });

  test('Role ngoài {SUPERVISOR, PM} bị tự động logout và báo lỗi tiếng Việt', async ({page}) => {
    let logoutCalls = 0;
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);

    await page.route('**/api/v1/projects?*', route =>
      route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: [], nextCursor: null})}),
    );
    await page.route('**/api/v1/auth/web/csrf', route =>
      route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({requestToken: 'mock-csrf'})}),
    );
    await page.route('**/api/v1/auth/web/logout', route => {
      logoutCalls += 1;
      return route.fulfill({status: 204, body: ''});
    });
    await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
    await page.route('**/api/v1/auth/web/session', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {id: '22222222-2222-2222-2222-222222222222', role: 'OPERATOR', displayName: 'Operator Thử'},
          mustChangePassword: false,
        }),
      }),
    );

    await page.goto(supOrigin);
    await expect(page.getByRole('alert')).toContainText('Tài khoản này chưa được hỗ trợ trên cổng web RoadGuard.');
    await expect(page.locator('.pmWorkspace')).toHaveCount(0);
    await expect(page.locator('.supWorkspace')).toHaveCount(0);
    expect(logoutCalls).toBe(1);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });

  test('Đăng xuất PM tức thì khi danh sách đang tải không phát sinh 401 /projects/overviews; lỗi logout khôi phục workspace', async ({page}) => {
    let overviewsAfterLogout = 0;
    let loggedOut = false;
    let logoutAttempt = 0;
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);

    await page.route('**/api/v1/auth/web/csrf', route =>
      route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({requestToken: 'mock-csrf'})}),
    );
    await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
    await page.route('**/api/v1/auth/web/session', route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {id: '33333333-3333-3333-3333-333333333333', role: 'PM', displayName: 'PM Logout Race'},
          mustChangePassword: false,
        }),
      }),
    );
    await page.route('**/api/v1/projects?*', async route => {
      await new Promise(resolve => setTimeout(resolve, 150));
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [{projectId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', name: 'Dự án đang tải', projectCode: 'PRJ-RACE'}],
          nextCursor: null,
        }),
      });
    });
    await page.route('**/api/v1/projects/overviews?*', route => {
      if (loggedOut) {
        overviewsAfterLogout += 1;
        return route.fulfill({status: 401, contentType: 'application/problem+json', body: JSON.stringify({code: 'unauthorized'})});
      }
      return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify([])});
    });
    await page.route('**/api/v1/auth/web/logout', route => {
      logoutAttempt += 1;
      if (logoutAttempt === 1) {
        return route.fulfill({status: 500, contentType: 'application/problem+json', body: JSON.stringify({code: 'logout_failed'})});
      }
      loggedOut = true;
      return route.fulfill({status: 204, body: ''});
    });

    await page.goto(`${supOrigin}/#/pm/dashboard`);
    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell).toBeVisible();

    // 1. First logout fails (500) → restores PM workspace at same route with safe Vietnamese error
    await pmShell.getByRole('button', {name: 'Đăng xuất'}).click();
    await expect(pmShell).toBeVisible();
    await expect(page).toHaveURL(/#\/pm\/dashboard$/);
    await expect(pmShell.getByRole('alert')).toBeVisible();

    // 2. Second logout succeeds while list/overviews are in flight → must abort PM reads and never trigger 401 overviews
    await pmShell.getByRole('button', {name: 'Đăng xuất'}).click();
    await expect(page.getByRole('button', {name: 'Đăng nhập'})).toBeVisible();
    await page.waitForTimeout(250);

    expect(overviewsAfterLogout).toBe(0);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors.filter(e => !e.includes('/api/v1/auth/web/logout'))).toEqual([]);
    expect(networkErrors.filter(e => e !== '500 /api/v1/auth/web/logout')).toEqual([]);
  });
});
