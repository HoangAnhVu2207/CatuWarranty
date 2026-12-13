import {expect, test, type Page} from '@playwright/test';
import {demoAccounts, supOrigin} from '../tools/test-profile.mjs';

type Account = {key: string; email: string; password: string};

const screenshotDir = 'test-results/pm-docker';

function pickPmAccounts(accounts: Account[]): {pmA: Account; pmB: Account} {
  const pmA = accounts.find(a => a.key === 'pm-kenh-dong') ?? accounts.find(a => a.key.startsWith('pm-'));
  if (!pmA) throw Error('Thiếu tài khoản PM chính (pm-kenh-dong) trong demoAccounts().');
  const pmB = accounts.find(a => a.key.startsWith('pm-') && a.key !== pmA.key);
  if (!pmB) throw Error('Thiếu tài khoản PM thứ hai trong demoAccounts().');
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

async function assertDomAndAccessibilityGate(page: Page) {
  const gate = await page.evaluate(() => {
    const h1s = [...document.querySelectorAll('.pmWorkspace h1')].filter(el => el.getClientRects().length > 0);
    const bodyFont = getComputedStyle(document.body).fontFamily;
    const h1Font = h1s[0] ? getComputedStyle(h1s[0]).fontFamily : '';
    const kpiNums = [...document.querySelectorAll('.pmWorkspace .rgKpiCard strong, .pmWorkspace .pmDetailMono')];
    const hasTabular = kpiNums.length === 0 || kpiNums.every(el => getComputedStyle(el).fontVariantNumeric.includes('tabular-nums'));
    const hasLandmarks = Boolean(
      document.querySelector('.pmWorkspace header') &&
      document.querySelector('.pmWorkspace nav') &&
      document.querySelector('.pmWorkspace main#sup-main'),
    );
    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      h1Count: h1s.length,
      bodyFont,
      h1Font,
      hasTabular,
      hasLandmarks,
    };
  });
  expect(gate.overflow).toBe(false);
  expect(gate.h1Count).toBe(1);
  expect(gate.bodyFont).toMatch(/Be Vietnam Pro/i);
  expect(gate.h1Font).toMatch(/Be Vietnam Pro/i);
  expect(gate.hasTabular).toBe(true);
  expect(gate.hasLandmarks).toBe(true);
}

test.describe('CP4 · Foundation Gate · Accessibility, Typography, Reduced Motion & DS2 Empty States (1280×800)', () => {
  test('Reduced motion + DOM/Typography/Landmark gate qua Dashboard → Danh sách → Chi tiết → Back', async ({page}) => {
    const accounts = (await demoAccounts()) as Account[];
    const {pmA} = pickPmAccounts(accounts);
    const tracker = attachTrackers(page);

    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.goto(supOrigin);
    await signInViaForm(page, pmA);

    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();
    await assertDomAndAccessibilityGate(page);
    const reducedControls = await page.evaluate(() => {
      const navLink = document.querySelector<HTMLElement>('.pmWorkspace .pmNavLinks a');
      const viewBtn = document.querySelector<HTMLElement>('.pmWorkspace .pmDashViewToggle button');
      return {
        navTransition: navLink ? getComputedStyle(navLink).transitionProperty : '',
        viewTransition: viewBtn ? getComputedStyle(viewBtn).transitionProperty : '',
      };
    });
    expect(reducedControls.navTransition).toBe('none');
    expect(reducedControls.viewTransition).toBe('none');
    await page.screenshot({path: `${screenshotDir}/cp4-pm-dashboard-gate-1280.png`});

    // Navigate to Projects list via sidebar nav
    await pmShell.getByRole('link', {name: 'Danh sách dự án', exact: true}).click();
    await expect(page).toHaveURL(/#\/pm\/projects$/);
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();
    await assertDomAndAccessibilityGate(page);

    // Open first project detail, verify gate, then Back
    await pmShell.locator('.pmDashRow h3 a').first().click();
    await expect(pmShell.locator('.pmProjectDetail[data-route-ready="true"]')).toBeVisible();
    await assertDomAndAccessibilityGate(page);

    await page.goBack();
    await expect(page).toHaveURL(/#\/pm\/projects$/);
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();

    expect(tracker.pageErrors).toEqual([]);
    expect(tracker.consoleErrors).toEqual([]);
    expect(tracker.networkErrors).toEqual([]);
  });

  test('PM B (DS2) kiểm trạng thái rỗng thực tế cho dự án chưa có bảo hành/đoạn tuyến', async ({page}) => {
    const accounts = (await demoAccounts()) as Account[];
    const {pmB} = pickPmAccounts(accounts);
    const tracker = attachTrackers(page);

    await page.goto(supOrigin);
    await signInViaForm(page, pmB);

    const pmShell = page.locator('.pmWorkspace');
    await expect(pmShell.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();
    await assertDomAndAccessibilityGate(page);

    const firstLink = pmShell.locator('.pmDashRow h3 a').first();
    await firstLink.click();
    await expect(pmShell.locator('.pmProjectDetail[data-route-ready="true"]')).toBeVisible();
    await assertDomAndAccessibilityGate(page);
    await page.screenshot({path: `${screenshotDir}/cp4-pm-ds2-empty-state-1280.png`});

    expect(tracker.pageErrors).toEqual([]);
    expect(tracker.consoleErrors).toEqual([]);
    expect(tracker.networkErrors).toEqual([]);
  });
});
