import {expect, test, type Page} from '@playwright/test';
import {demoAccounts, supOrigin} from '../tools/test-profile.mjs';

type Account = {key: string; email: string; password: string};

const screenshotDir = 'test-results/pm-docker';

function pickPmAccounts(accounts: Account[]): {pmA: Account; pmB: Account} {
  const pmA = accounts.find(a => a.key === 'pm-kenh-dong') ?? accounts.find(a => a.key.startsWith('pm-'));
  if (!pmA) throw Error('Thiếu tài khoản PM chính (pm-kenh-dong) trong demoAccounts().');
  const pmB = accounts.find(a => a.key.startsWith('pm-') && a.key !== pmA.key);
  if (!pmB) throw Error('Thiếu tài khoản PM thứ hai trong demoAccounts() để kiểm tra chặn 403 chéo PM.');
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

function attachTrackers(
  page: Page,
  options: {allowStatuses?: Array<{status: number; pathPattern: RegExp}>} = {},
) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const networkErrors: string[] = [];
  const forbiddenApiCalls: string[] = [];
  let signedIn = false;

  const isAllowed = (urlString: string, statusTextOrCode: string | number) => {
    try {
      const pathname = new URL(urlString).pathname;
      return Boolean(
        options.allowStatuses?.some(
          rule => String(statusTextOrCode).includes(String(rule.status)) && rule.pathPattern.test(pathname),
        ),
      );
    } catch {
      return false;
    }
  };

  page.on('request', req => {
    const url = new URL(req.url());
    if (req.method() !== 'GET') return;
    if (
      /^\/api\/v1\/projects\/[0-9a-f-]{36}$/i.test(url.pathname) ||
      /^\/api\/v1\/projects\/[0-9a-f-]{36}\/(road-sections|warranties|handover-documents)$/i.test(url.pathname)
    ) {
      forbiddenApiCalls.push(`${req.method()} ${url.pathname}`);
    }
  });

  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const locUrl = msg.location().url || '';
    if (!signedIn && isExpectedBootstrap401(locUrl, text)) return;
    if (isKnownLegacyFavicon404(locUrl, text)) return;
    if (isAllowed(locUrl, text)) return;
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
    if (isAllowed(url, status)) return;
    networkErrors.push(`${status} ${pathname}`);
  });

  return {consoleErrors, pageErrors, networkErrors, forbiddenApiCalls};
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
  await page.route(url => url.pathname === '/api/v1/projects' && url.searchParams.get('view') === 'mine', route =>
    route.fulfill({json: {items: []}}),
  );
  await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
  await page.route('**/api/v1/auth/web/session', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {id: '11111111-1111-1111-1111-111111111111', role: 'PM', displayName: 'PM Mock Detail'},
        mustChangePassword: false,
      }),
    }),
  );
}

test.describe('CP3 · Docker thật · Chi tiết dự án PM, PDF, Back/F5 & chặn 403 chéo PM (1280×800)', () => {
  test('PM A mở hồ sơ dưới fold → Back cùng document & Back sau F5 khôi phục scroll/focus, mở PDF Kenh Dong, PM B bị chặn 403', async ({page}) => {
    const accounts = (await demoAccounts()) as Account[];
    const {pmA, pmB} = pickPmAccounts(accounts);
    const tracker = attachTrackers(page, {
      allowStatuses: [{status: 403, pathPattern: /^\/api\/v1\/projects\/[0-9a-f-]{36}\/work-package$/i}],
    });

    await page.goto(supOrigin);
    await signInViaForm(page, pmA);

    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();

    // 1. Scroll to a project link below the fold and test same-document Back
    const rows = pmShell.locator('.pmDashRow');
    const rowCount = await rows.count();
    expect(rowCount).toBeGreaterThan(5);
    const targetIndex = Math.min(rowCount - 1, 10);
    const targetLink = rows.nth(targetIndex).locator('h3 a');
    await targetLink.scrollIntoViewIfNeeded();
    const scrollBeforeClick = await page.evaluate(() => window.scrollY);
    expect(scrollBeforeClick).toBeGreaterThan(50);
    const pmAProjectHref = (await targetLink.getAttribute('href')) ?? '';
    expect(pmAProjectHref).toMatch(/^#\/pm\/projects\/[0-9a-f-]{36}$/i);

    await targetLink.click();
    await expect(pmShell.locator('.pmProjectDetail[data-route-ready="true"]')).toBeVisible();
    await page.screenshot({path: `${screenshotDir}/cp3-pm-detail-real-1280.png`});

    // Same-document Back restores scroll and focus
    await page.goBack();
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();
    await expect(targetLink).toBeFocused();
    await page.waitForFunction(
      expected => Math.abs(window.scrollY - expected) <= 40 && window.scrollY > 50,
      scrollBeforeClick,
      {timeout: 5000},
    );

    // 2. Re-enter detail, F5 reload, then Back after F5 must STILL restore scroll & focus
    await targetLink.click();
    await expect(pmShell.locator('.pmProjectDetail[data-route-ready="true"]')).toBeVisible();
    await page.reload();
    await expect(pmShell.locator('.pmProjectDetail[data-route-ready="true"]')).toBeVisible();

    await page.goBack();
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();
    await expect(targetLink).toBeFocused();
    await page.waitForFunction(
      expected => Math.abs(window.scrollY - expected) <= 40 && window.scrollY > 50,
      scrollBeforeClick,
      {timeout: 5000},
    );
    await page.screenshot({path: `${screenshotDir}/cp3-pm-detail-back-1280.png`});

    // 3. Filter Kenh Dong → open real DKD project → assert warranty date & open real warranty PDF in inline viewer
    await page.evaluate(() => window.scrollTo(0, 0));
    const searchInput = pmShell.getByLabel('Tìm dự án');
    await searchInput.click();
    await searchInput.pressSequentially('Kenh Dong');
    const kdLink = pmShell.locator('.pmDashRow h3 a').first();
    const kdHref = (await kdLink.getAttribute('href')) ?? '';
    expect(kdHref).toMatch(/^#\/pm\/projects\/[0-9a-f-]{36}$/i);
    await kdLink.click();
    await expect(pmShell.locator('.pmProjectDetail[data-route-ready="true"]')).toBeVisible();

    const warrantyValue = pmShell.locator('.pmMetaList dt', {hasText: 'Hạn bảo hành'}).locator('..').locator('dd');
    await expect(warrantyValue).toHaveText(/\d{2}\/\d{2}\/\d{4}/);
    const deadline = page.locator('main .pmDetailWarrantyValue');
    await expect(deadline).toHaveText(/\d{2}\/\d{2}\/\d{4}/);
    await expect(deadline).toBeInViewport();
    expect(await deadline.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    await expect(page.locator('main').getByRole('link', {name: /^(Hình học tuyến|Khảo sát|Báo cáo)$/})).toHaveCount(0);
    await page.screenshot({path: `${screenshotDir}/cp3-pm-detail-dkd-deadline-1280.png`});

    const pdfButton = pmShell.getByRole('button', {name: /Mở PDF bảo hành/}).first();
    await expect(pdfButton).toBeVisible();
    const pdfResPromise = page.waitForResponse(
      res => /\/api\/v1\/files\/[0-9a-f-]{36}\/content$/i.test(new URL(res.url()).pathname),
    );
    await pdfButton.click();
    const pdfRes = await pdfResPromise;
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()['content-type'] ?? '').toMatch(/application\/pdf/i);
    await expect(pmShell.locator('dialog.pmPdfDialog[open] iframe.pmPdfFrame')).toBeVisible();
    const dialogBox = await pmShell.locator('dialog.pmPdfDialog[open]').boundingBox();
    expect(dialogBox).not.toBeNull();
    const viewport = page.viewportSize()!;
    expect(dialogBox!.x).toBeGreaterThanOrEqual(12);
    expect(dialogBox!.x + dialogBox!.width).toBeLessThanOrEqual(viewport.width - 12);
    expect(dialogBox!.y).toBeGreaterThanOrEqual(12);
    expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(viewport.height - 12);
    await expect(pmShell.getByRole('link', {name: /Tải xuống PDF/})).toHaveAttribute('href', /^blob:/);
    await expect(pmShell.getByRole('link', {name: /Mở tab mới/})).toHaveAttribute('href', /^blob:/);
    await page.screenshot({path: `${screenshotDir}/cp3-pm-detail-pdf-1280.png`});
    await page.keyboard.press('Escape');
    await expect(pmShell.locator('dialog.pmPdfDialog[open]')).toHaveCount(0);
    await expect(pdfButton).toBeFocused();

    // Back to filtered list preserves query
    await page.goBack();
    await expect(pmShell.getByLabel('Tìm dự án')).toHaveValue('Kenh Dong');

    // 4. Switch to PM B (mandatory) and open PM A's project URL → blocked by 403, no optional APIs called
    let pmBOptionalCalls = 0;
    page.on('request', req => {
      const pathname = new URL(req.url()).pathname;
      if (pathname === '/api/v1/projects/overviews' || pathname.endsWith('/primary-project-manager')) {
        pmBOptionalCalls += 1;
      }
    });

    await pmShell.getByRole('button', {name: 'Đăng xuất'}).click();
    await expect(page.getByRole('button', {name: 'Đăng nhập'})).toBeVisible();
    await signInViaForm(page, pmB);
    await expect(pmShell).toBeVisible();
    await page.locator('#pm-rail').getByRole('link', {name: 'Danh sách dự án', exact: true}).click();
    const ds2 = page.locator('main .pmDashRow').filter({hasText: 'DS2'}).getByRole('heading').getByRole('link');
    await ds2.click();
    await expect(page.locator('main').getByText('Chưa ghi nhận kỳ bảo hành cho dự án này.')).toBeVisible();
    await expect(page.locator('main').getByRole('button', {name: /Mở PDF bảo hành/})).toHaveCount(0);
    await page.screenshot({path: `${screenshotDir}/cp3-pm-detail-ds2-1280.png`});

    pmBOptionalCalls = 0;
    await page.goto(`${supOrigin}/${kdHref}`);
    await expect(pmShell.locator('.pmProjectDetail[data-route-ready="true"]')).toBeVisible();
    await expect(pmShell.getByText('Dự án nằm ngoài phạm vi quản lý của bạn')).toBeVisible();
    await expect(pmShell.getByRole('link', {name: 'Về Tổng quan Quản lý dự án'})).toBeVisible();
    expect(pmBOptionalCalls).toBe(0);

    expect(tracker.forbiddenApiCalls).toEqual([]);
    expect(tracker.pageErrors).toEqual([]);
    expect(tracker.consoleErrors).toEqual([]);
    expect(tracker.networkErrors).toEqual([]);
  });
});

test.describe('CP3 · Mock · 403 / 404 / 503+retry / lỗi optional & PDF 403', () => {
  const projectId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const fileId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

  test('503 work-package → Thử tải lại thành công + lỗi optional không làm mất detail + PDF 403 báo inline', async ({page}) => {
    const tracker = attachTrackers(page, {
      allowStatuses: [
        {status: 503, pathPattern: /^\/api\/v1\/projects\/[0-9a-f-]{36}\/work-package$/i},
        {status: 503, pathPattern: /^\/api\/v1\/projects\/overviews$/i},
        {status: 503, pathPattern: /^\/api\/v1\/projects\/[0-9a-f-]{36}\/primary-project-manager$/i},
        {status: 403, pathPattern: /^\/api\/v1\/files\/[0-9a-f-]{36}\/content$/i},
      ],
    });
    await mockPmSession(page);

    let wpAttempt = 0;
    let overviewCalls = 0;
    let managerCalls = 0;
    await page.route(`**/api/v1/projects/${projectId}/work-package`, route => {
      wpAttempt += 1;
      if (wpAttempt === 1) {
        return route.fulfill({status: 503, contentType: 'application/problem+json', body: JSON.stringify({code: 'unavailable'})});
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          projectId,
          name: 'Dự án kiểm thử Fallback & PDF',
          code: 'PRJ-FB-01',
          status: 'ACTIVE',
          engineeringUtmSrid: 32648,
          roadSections: [{roadSectionId: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', code: 'RS-01', name: 'Đoạn 1', versionNo: 2}],
          warranties: [{id: 'w-1', warrantyStartDate: '2026-01-01', warrantyEndDate: '2028-01-01', status: 'ACTIVE', sourceDocumentId: fileId}],
        }),
      });
    });

    await page.route('**/api/v1/projects/overviews?*', route => {
      overviewCalls += 1;
      return route.fulfill({status: 503, contentType: 'application/problem+json', body: JSON.stringify({code: 'unavailable'})});
    });

    await page.route(`**/api/v1/projects/${projectId}/primary-project-manager`, route => {
      managerCalls += 1;
      return route.fulfill({status: 503, contentType: 'application/problem+json', body: JSON.stringify({code: 'unavailable'})});
    });

    await page.route(`**/api/v1/files/${fileId}/content`, route =>
      route.fulfill({status: 403, contentType: 'application/problem+json', body: JSON.stringify({code: 'access_forbidden'})}),
    );

    await page.goto(`${supOrigin}/#/pm/projects/${projectId}`);
    const pmShell = page.locator('.pmWorkspace');

    // Before work-package succeeds, neither optional API may be called
    await expect(pmShell.getByRole('button', {name: 'Thử tải lại'})).toBeVisible();
    expect(overviewCalls).toBe(0);
    expect(managerCalls).toBe(0);

    // Retry succeeds → work-package renders completely even though optional APIs return 503
    await pmShell.getByRole('button', {name: 'Thử tải lại'}).click();
    await expect(pmShell.getByRole('heading', {level: 1, name: 'Dự án kiểm thử Fallback & PDF'})).toBeVisible();
    await expect(pmShell.getByText('Chưa tải được dữ liệu tổng quan bổ trợ.')).toBeVisible();
    await expect(pmShell.getByText('EPSG:32648')).toBeVisible();
    await page.screenshot({path: `${screenshotDir}/cp3-pm-detail-retry-1280.png`});

    // Clicking PDF when 403 shows inline Vietnamese error and does NOT navigate away
    await pmShell.getByRole('button', {name: /Mở PDF bảo hành/}).click();
    await expect(page.getByRole('region', {name: 'Hồ sơ bảo hành'}).getByRole('alert'))
      .toContainText('Bạn chưa được cấp quyền xem tệp PDF bảo hành này.');
    await expect(page).toHaveURL(new RegExp(`#/pm/projects/${projectId}$`));

    expect(tracker.forbiddenApiCalls).toEqual([]);
    expect(tracker.pageErrors).toEqual([]);
    expect(tracker.consoleErrors).toEqual([]);
    expect(tracker.networkErrors).toEqual([]);
  });

  test('404 work-package không gọi cả hai optional API và hiện thông báo tiếng Việt sạch', async ({page}) => {
    const tracker = attachTrackers(page, {
      allowStatuses: [
        {status: 404, pathPattern: /^\/api\/v1\/projects\/[0-9a-f-]{36}\/work-package$/i},
      ],
    });
    await mockPmSession(page);

    let overviewCalls = 0;
    let managerCalls = 0;
    await page.route('**/api/v1/projects/overviews?*', route => {
      overviewCalls += 1;
      return route.fulfill({status: 200, contentType: 'application/json', body: '[]'});
    });
    await page.route(`**/api/v1/projects/${projectId}/primary-project-manager`, route => {
      managerCalls += 1;
      return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({primaryProjectManager: null})});
    });

    await page.route(`**/api/v1/projects/${projectId}/work-package`, route =>
      route.fulfill({status: 404, contentType: 'application/problem+json', body: JSON.stringify({code: 'not_found'})}),
    );

    await page.goto(`${supOrigin}/#/pm/projects/${projectId}`);
    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell.getByText('Không tìm thấy hồ sơ dự án')).toBeVisible();
    await expect(pmShell.getByRole('link', {name: 'Về Tổng quan Quản lý dự án'})).toBeVisible();
    expect(overviewCalls).toBe(0);
    expect(managerCalls).toBe(0);

    expect(tracker.forbiddenApiCalls).toEqual([]);
    expect(tracker.pageErrors).toEqual([]);
    expect(tracker.consoleErrors).toEqual([]);
    expect(tracker.networkErrors).toEqual([]);
  });
});
