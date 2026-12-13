import {expect, test, type Locator, type Page} from '@playwright/test';
import {mkdirSync} from 'node:fs';
import {demoAccounts, supOrigin} from '../tools/test-profile.mjs';

type Account = {key: string; email: string; password: string};

const SHOT_DIR = 'test-results/pm-docker/field-a';
const FIXTURE_SUPPLEMENT_PROJECT = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const FIXTURE_SUPPLEMENT_TASK_CODE = 'FIELD-fae0ee';
const FIXTURE_COMPLETED_PROJECT = 'a1ca34f7-47db-4947-832c-c0a7a2fb7d6c';
const TABLE_NAME = 'Danh sách nhiệm vụ hiện trường';

mkdirSync(SHOT_DIR, {recursive: true});

function pickPmKenhDong(accounts: Account[]): Account {
  const pm = accounts.find(a => a.key === 'pm-kenh-dong');
  if (!pm) throw Error('Thiếu tài khoản PM Kênh Đông trong bộ kiểm thử.');
  return pm;
}

function pickPmSecond(accounts: Account[]): Account | undefined {
  return (
    accounts.find(a => a.key === 'pm-duong-so-2') ??
    accounts.find(a => a.key.startsWith('pm-') && a.key !== 'pm-kenh-dong')
  );
}

function isExpectedBootstrap401(urlString: string, statusOrText: string | number): boolean {
  try {
    const pathname = new URL(urlString).pathname;
    return (
      (pathname === '/api/v1/auth/web/session' || pathname === '/api/v1/auth/web/renew') &&
      String(statusOrText).includes('401')
    );
  } catch {
    return false;
  }
}

function isKnownFavicon404(urlString: string, statusOrText: string | number): boolean {
  try {
    return new URL(urlString).pathname === '/favicon.ico' && String(statusOrText).includes('404');
  } catch {
    return false;
  }
}

function attachTrackers(
  page: Page,
  options: {allowedStatuses?: Array<{status: number; pathIncludes: string}>} = {},
) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const networkErrors: string[] = [];
  let signedIn = false;

  const isAllowed = (status: number, pathname: string) =>
    (options.allowedStatuses ?? []).some(
      rule => rule.status === status && pathname.includes(rule.pathIncludes),
    );

  page.on('console', msg => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const locUrl = msg.location().url || '';
    if (!signedIn && isExpectedBootstrap401(locUrl, text)) return;
    if (isKnownFavicon404(locUrl, text)) return;
    if (
      (options.allowedStatuses ?? []).some(
        rule => locUrl.includes(rule.pathIncludes) && text.includes(String(rule.status)),
      )
    ) {
      return;
    }
    consoleErrors.push(`${text}${locUrl ? ` (${locUrl})` : ''}`);
  });
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('response', res => {
    const status = res.status();
    const url = res.url();
    const pathname = new URL(url).pathname;
    if (res.ok() && pathname === '/api/v1/auth/web/session') signedIn = true;
    if (res.ok() && pathname === '/api/v1/auth/web/logout') signedIn = false;
    if (status < 400) return;
    if (!signedIn && isExpectedBootstrap401(url, status)) return;
    if (isKnownFavicon404(url, status)) return;
    if (isAllowed(status, pathname)) return;
    networkErrors.push(`${status} ${pathname}`);
  });

  return {consoleErrors, pageErrors, networkErrors};
}

async function signInViaForm(page: Page, account: Account) {
  const submit = page.getByRole('button', {name: 'Đăng nhập'});
  await submit.waitFor();
  await page.waitForFunction(
    () => !document.querySelector('form button[type="submit"]')?.hasAttribute('disabled'),
  );
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
  await submit.click();
  await expect(page.locator('.pmWorkspace')).toBeVisible();
}

function visibleFieldTable(screen: Locator): Locator {
  return screen.getByRole('table', {name: TABLE_NAME});
}

function taskCodeButton(table: Locator | Page, code: string, exact = true): Locator {
  return table.getByRole('button', {name: `Sao chép mã nhiệm vụ ${code}`, exact});
}

test('Docker thật · mở nhiệm vụ hiện trường đã lọc và trở lại đúng liên kết ở 1280×800', async ({page}, testInfo) => {
  const tracker = attachTrackers(page);
  await page.goto(supOrigin);
  await signInViaForm(page, pickPmKenhDong(await demoAccounts()));

  const fieldHash = `#/pm/projects/${FIXTURE_SUPPLEMENT_PROJECT}/field`;
  await page.goto(`${supOrigin}/${fieldHash}`);
  const screen = page.locator('.pmFieldList');
  const status = screen.getByLabel('Lọc theo trạng thái nhiệm vụ hiện trường');
  await status.selectOption('SupplementRequired');
  const search = screen.getByLabel('Tìm theo mã nhiệm vụ');
  await search.fill(FIXTURE_SUPPLEMENT_TASK_CODE);
  await search.press('Enter');
  await expect(page).toHaveURL(/search=FIELD-fae0ee/);

  const record = visibleFieldTable(screen).getByRole('row').filter({
    has: taskCodeButton(page, FIXTURE_SUPPLEMENT_TASK_CODE, false),
  });
  const open = record.getByRole('link', {name: /Chi tiết/});
  await expect(open).toBeVisible();
  await open.scrollIntoViewIfNeeded();
  await page.screenshot({path: testInfo.outputPath('1280-after-field-detail-filter.png')});

  const previousUrl = page.url();
  const reads: string[] = [];
  page.on('request', request => {
    const {pathname} = new URL(request.url());
    if (pathname.startsWith(`/api/v1/projects/${FIXTURE_SUPPLEMENT_PROJECT}/`)) reads.push(pathname);
  });
  const detailResponse = page.waitForResponse(response => response.ok() &&
    /\/field-inspection-tasks\/[0-9a-f-]{36}$/i.test(new URL(response.url()).pathname),
  );
  await open.click();
  const response = await detailResponse;
  const detailPath = new URL(response.url()).pathname;
  const task = await response.json();
  expect(reads.indexOf(detailPath)).toBeGreaterThan(
    reads.indexOf(`/api/v1/projects/${FIXTURE_SUPPLEMENT_PROJECT}/work-package`),
  );
  expect(reads).toContain(`/api/v1/projects/${FIXTURE_SUPPLEMENT_PROJECT}/work-package`);
  expect(task.taskCode).toContain(FIXTURE_SUPPLEMENT_TASK_CODE);
  const main = page.getByRole('main');
  await expect(main).toContainText('Chờ bổ sung');
  await expect(page.getByRole('link', {name: 'Hiện trường', exact: true})).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(new RegExp(`/field/tasks/${task.id}(?:\\?|$)`));
  await expect.poll(() => main.evaluate(el => {
    const limit = el.getBoundingClientRect().right;
    return Math.max(document.documentElement.scrollWidth - innerWidth, ...[...el.querySelectorAll('h1, button, a')]
      .filter(node => node.getClientRects().length).map(node => node.getBoundingClientRect().right - limit));
  })).toBeLessThanOrEqual(1);
  await expect(page.locator('.fieldDetail')).toHaveAttribute('data-route-ready', 'true');
  const factLayout = await main.locator('.fieldDetailFacts').evaluateAll(lists => lists.map(list =>
    Array.from(list.querySelectorAll('dt, dd, button')).some(fact => {
      const card = list.closest('.fieldDetailCard')!.getBoundingClientRect();
      const {left, right} = fact.getBoundingClientRect();
      return left < card.left - 1 || right > card.right + 1;
    }),
  ));
  expect(factLayout.length).toBeGreaterThan(0);
  expect(factLayout).not.toContain(true);
  await page.screenshot({path: testInfo.outputPath('1280-after-open-field-detail.png')});
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await taskCodeButton(main, task.taskCode).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(task.taskCode);

  await page.reload();
  await expect(main).toContainText('Chờ bổ sung');
  await page.goBack();
  await expect(page).toHaveURL(previousUrl);
  await expect(status).toHaveValue('SupplementRequired');
  await expect(search).toHaveValue(FIXTURE_SUPPLEMENT_TASK_CODE);
  await expect(open).toBeFocused();
  await page.screenshot({path: testInfo.outputPath('1280-after-back-field-detail.png')});
  expect(tracker.pageErrors).toEqual([]);
  expect(tracker.networkErrors).toEqual([]);
});

async function assertPm1280DomGate(page: Page, screen: Locator) {
  const vp = await page.evaluate(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
    dpr: Math.round(window.devicePixelRatio * 100) / 100,
    scale: window.visualViewport?.scale ?? 1,
    docOverflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  expect(vp.width).toBe(1280);
  expect(vp.height).toBe(800);
  expect(vp.dpr).toBe(1);
  expect(vp.scale).toBe(1);
  expect(vp.docOverflow).toBeLessThanOrEqual(1);

  const sidebar = page.locator('#pm-rail');
  const main = page.locator('#sup-main');
  await expect(sidebar).toBeVisible();
  await expect(main).toBeVisible();

  const layoutReport = await page.evaluate(() => {
    const railRect = document.querySelector('#pm-rail')!.getBoundingClientRect();
    const mainEl = document.querySelector('#sup-main')!;
    const mainRect = mainEl.getBoundingClientRect();
    const rightLimit = Math.min(mainRect.right, document.documentElement.clientWidth);

    const checkSelectors = [
      '.rgPageHeader',
      '.rgKpiCard',
      '.pmFieldToolbar',
      '.pmFieldSearchForm',
      '.pmFieldSelect',
      '.pmFieldResetBtn',
      '.pmFieldRefreshBtn',
      '.rgTableWrap',
      '.rgTableScroll',
      '.pmFieldPager',
      '.resourceErrorAlert',
    ];
    const rightEdgeViolations: string[] = [];
    for (const sel of checkSelectors) {
      for (const el of mainEl.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        if (r.right > rightLimit + 1 || r.left < mainRect.left - 1) {
          rightEdgeViolations.push(`${sel}(right=${Math.round(r.right)} > ${Math.round(rightLimit)})`);
        }
      }
    }

    // Check hidden overflow text clipping on visible elements
    const clippedText: string[] = [];
    for (const el of mainEl.querySelectorAll('h1, h2, p, button, a, td, th, .rgKpiCard span, .rgKpiCard small')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const style = getComputedStyle(el);
      if (style.overflowY === 'hidden' || style.overflow === 'hidden') {
        if (el.scrollHeight > el.clientHeight + 2 && el.clientHeight > 0) {
          clippedText.push(el.textContent?.trim().slice(0, 40) || el.tagName);
        }
      }
    }

    // Check sibling overlap > 1px among KPI cards and toolbar controls
    const overlaps: string[] = [];
    const checkGroupOverlap = (selector: string, label: string) => {
      const boxes = [...mainEl.querySelectorAll(selector)]
        .map(el => el.getBoundingClientRect())
        .filter(r => r.width > 0 && r.height > 0);
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const xOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const yOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (xOverlap > 1 && yOverlap > 1) {
            overlaps.push(`${label}[${i},${j}]`);
          }
        }
      }
    };
    checkGroupOverlap('.rgKpiCard', 'kpi');
    checkGroupOverlap('.pmFieldControls > *', 'toolbar');

    // Check no raw HTTP codes / UUIDs / technical enum codes leaked in error alerts
    const rawErrorLeaks: string[] = [];
    for (const alert of mainEl.querySelectorAll('[role="alert"], .resourceErrorAlert')) {
      const text = alert.textContent ?? '';
      if (/\b(?:HTTP\s+\d{3}|400|401|403|404|409|412|428|500|502|503)\b/.test(text)) {
        rawErrorLeaks.push(`status:${text.slice(0, 80)}`);
      }
      if (/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.test(text)) {
        rawErrorLeaks.push(`uuid:${text.slice(0, 80)}`);
      }
      if (/\b[a-z]+_[a-z0-9_]+\b/.test(text)) {
        rawErrorLeaks.push(`code:${text.slice(0, 80)}`);
      }
    }

    // Check primary solid button WCAG contrast >= 4.5:1
    const lowContrastButtons: string[] = [];
    const parseRgb = (raw: string): [number, number, number] | null => {
      const m = raw.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
    };
    const relLum = ([r, g, b]: [number, number, number]) => {
      const lin = [r, g, b].map(v => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    };
    for (const btn of mainEl.querySelectorAll('button.primary, button.pmFieldSearchSubmit, a.primary')) {
      const r = btn.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      const style = getComputedStyle(btn);
      const fg = parseRgb(style.color);
      const bg = parseRgb(style.backgroundColor);
      if (fg && bg) {
        const l1 = Math.max(relLum(fg), relLum(bg));
        const l2 = Math.min(relLum(fg), relLum(bg));
        const ratio = (l1 + 0.05) / (l2 + 0.05);
        if (ratio < 4.5) {
          lowContrastButtons.push(`${btn.textContent?.trim() || 'btn'}:${ratio.toFixed(2)}`);
        }
      }
    }

    return {
      sidebarWidth: Math.round(railRect.width),
      mainWidth: Math.round(mainRect.width),
      rightEdgeViolations,
      clippedText,
      overlaps,
      rawErrorLeaks,
      lowContrastButtons,
    };
  });

  expect(layoutReport.sidebarWidth).toBeGreaterThan(0);
  expect(layoutReport.mainWidth).toBeGreaterThan(0);
  expect(layoutReport.rightEdgeViolations).toEqual([]);
  expect(layoutReport.clippedText).toEqual([]);
  expect(layoutReport.overlaps).toEqual([]);
  expect(layoutReport.rawErrorLeaks).toEqual([]);
  expect(layoutReport.lowContrastButtons).toEqual([]);
}

async function mockPmSession(page: Page, displayName = 'PM Kiểm thử Hiện trường') {
  await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
  await page.route('**/api/v1/auth/web/session', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {id: '11111111-1111-1111-1111-111111111111', role: 'PM', displayName},
        mustChangePassword: false,
      }),
    }),
  );
  await page.route('**/api/v1/projects?*', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            projectId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            projectCode: 'MOCK-FIELD-A',
            name: 'Tuyến đường ven kênh Tân Hòa - Lò Gốm đoạn mở rộng phía Nam kiểm thử tên rất dài trên màn hình 1280',
            status: 'Active',
          },
          {
            projectId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            projectCode: 'MOCK-FIELD-B',
            name: 'Tuyến kiểm thử dự án B',
            status: 'Active',
          },
        ],
        nextCursor: null,
      }),
    }),
  );
  await page.route('**/api/v1/projects/overviews?*', route =>
    route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify([])}),
  );
}

test.describe('[API DOCKER THẬT] Task A · PM Hiện trường Danh sách & Entry (1280×800)', () => {
  test('PM Kênh Đông · điều hướng thật, cột đầy đủ 1280, lọc canonical SupplementRequired + FIELD-fae0ee, F5/Back và chuyển dự án Completed', async ({page}) => {
    const accounts = (await demoAccounts()) as Account[];
    const pmKenhDong = pickPmKenhDong(accounts);
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);

    const fieldRequests: URL[] = [];
    page.on('request', req => {
      const url = new URL(req.url());
      if (url.pathname.endsWith('/field-inspection-tasks')) {
        fieldRequests.push(url);
      }
    });

    await page.goto(supOrigin);
    await signInViaForm(page, pmKenhDong);

    await page.goto(`${supOrigin}/#/pm/projects/${FIXTURE_SUPPLEMENT_PROJECT}`);
    const nav = page.getByRole('navigation', {name: 'Danh mục Quản lý dự án'});
    const fieldLink = nav.getByRole('link', {name: 'Hiện trường', exact: true});
    await expect(fieldLink).toBeVisible();
    await fieldLink.click();

    await expect(page).toHaveURL(new RegExp(`#/pm/projects/${FIXTURE_SUPPLEMENT_PROJECT}/field$`));
    const screen = page.locator('.pmFieldList');
    await expect(screen).toHaveAttribute('data-route-ready', 'true');

    // Placeholder must only promise taskCode search
    const searchInput = screen.getByRole('searchbox', {name: 'Tìm theo mã nhiệm vụ'}).or(
      screen.getByRole('textbox', {name: 'Tìm theo mã nhiệm vụ'}),
    );
    await expect(searchInput).toHaveAttribute('placeholder', 'Tìm theo mã nhiệm vụ…');

    // Toolbar controls align cleanly on the same horizontal axis
    const toolbarCenters = await screen
      .locator('.pmFieldSearchForm, .pmFieldSelect select')
      .evaluateAll(nodes =>
        nodes.map(n => {
          const r = n.getBoundingClientRect();
          return r.y + r.height / 2;
        }),
      );
    expect(toolbarCenters.length).toBeGreaterThanOrEqual(2);
    expect(Math.abs(toolbarCenters[0] - toolbarCenters[1])).toBeLessThanOrEqual(1.5);

    // KPI typography check (>= 24px, tabular-nums)
    const kpiNumbers = screen.locator('.rgKpiCard .pmFieldKpiNum');
    await expect(kpiNumbers.first()).toBeVisible();
    const typo = await kpiNumbers.evaluateAll(nodes =>
      nodes.map(el => {
        const s = getComputedStyle(el);
        return [parseFloat(s.fontSize), s.fontVariantNumeric] as const;
      }),
    );
    expect(typo.every(([size, num]) => size >= 24 && num === 'tabular-nums')).toBe(true);

    // Table at 1280×800 must show ALL columns cleanly without cutting off the rightmost column
    const table = visibleFieldTable(screen);
    await expect(table).toBeVisible();
    const firstDetailLink = table.getByRole('link', {name: 'Chi tiết'}).first();
    await expect(firstDetailLink).toHaveAttribute('href', new RegExp(
      `^#/pm/projects/${FIXTURE_SUPPLEMENT_PROJECT}/field/tasks/[0-9a-f-]{36}$`, 'i',
    ));
    const tableFit = await table.evaluate(el => {
      const scroll = el.parentElement!;
      const lastTh = el.querySelector('thead th:last-child')!.getBoundingClientRect();
      const scrollRect = scroll.getBoundingClientRect();
      return {
        overflow: scroll.scrollWidth - scroll.clientWidth,
        lastColInside: lastTh.right <= scrollRect.right + 1,
      };
    });
    expect(tableFit.overflow).toBeLessThanOrEqual(1);
    expect(tableFit.lastColInside).toBe(true);

    // Task code chip must stay single-line (no multi-line wrapping)
    const firstCodeHeight = await table.locator('.fieldTaskCodeButton').first().evaluate(el => el.getBoundingClientRect().height);
    expect(firstCodeHeight).toBeLessThanOrEqual(40);

    await assertPm1280DomGate(page, screen);
    await page.screenshot({path: `${SHOT_DIR}/taskA-live-kenh-dong-list.png`});

    // Filter by canonical status SupplementRequired ("Chờ bổ sung") + search FIELD-fae0ee
    const statusSelect = screen.getByLabel('Lọc theo trạng thái nhiệm vụ hiện trường');
    const statusResponse = page.waitForResponse(res => {
      const u = new URL(res.url());
      return (
        u.pathname.includes(FIXTURE_SUPPLEMENT_PROJECT) &&
        u.pathname.endsWith('/field-inspection-tasks') &&
        u.searchParams.get('status') === 'SupplementRequired'
      );
    });
    await statusSelect.selectOption('SupplementRequired');
    await statusResponse;

    const searchResponse = page.waitForResponse(res => {
      const u = new URL(res.url());
      return (
        u.pathname.includes(FIXTURE_SUPPLEMENT_PROJECT) &&
        u.pathname.endsWith('/field-inspection-tasks') &&
        u.searchParams.get('status') === 'SupplementRequired' &&
        u.searchParams.get('search') === FIXTURE_SUPPLEMENT_TASK_CODE
      );
    });
    await searchInput.fill(`  ${FIXTURE_SUPPLEMENT_TASK_CODE}  `);
    await searchInput.press('Enter');
    await searchResponse;

    await expect(page).toHaveURL(
      new RegExp(`status=SupplementRequired&search=${FIXTURE_SUPPLEMENT_TASK_CODE}|search=${FIXTURE_SUPPLEMENT_TASK_CODE}&status=SupplementRequired`),
    );
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await expect(taskCodeButton(table, FIXTURE_SUPPLEMENT_TASK_CODE, false)).toBeVisible();
    await expect(table.getByText('Đo đạc trước sửa chữa').first()).toBeVisible();
    await expect(table.getByText('Chờ bổ sung').first()).toBeVisible();

    const filteredReq = fieldRequests.find(
      u =>
        u.pathname.includes(FIXTURE_SUPPLEMENT_PROJECT) &&
        u.searchParams.get('status') === 'SupplementRequired' &&
        u.searchParams.get('search') === FIXTURE_SUPPLEMENT_TASK_CODE,
    );
    expect(filteredReq).toBeTruthy();

    await assertPm1280DomGate(page, screen);
    await page.screenshot({path: `${SHOT_DIR}/taskA-live-kenh-dong-filtered.png`});

    // F5 reload preserves project + filter + search
    await page.reload();
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await expect(statusSelect).toHaveValue('SupplementRequired');
    await expect(searchInput).toHaveValue(FIXTURE_SUPPLEMENT_TASK_CODE);
    await expect(taskCodeButton(table, FIXTURE_SUPPLEMENT_TASK_CODE, false)).toBeVisible();
    await assertPm1280DomGate(page, screen);

    // Invalid status in URL must NEVER be sent as invalid status to BE; >80 search clamped
    const beforeInvalidCount = fieldRequests.length;
    const normalizedInvalidResponse = page.waitForResponse(res => {
      const u = new URL(res.url());
      return (
        u.pathname.includes(FIXTURE_SUPPLEMENT_PROJECT) &&
        u.pathname.endsWith('/field-inspection-tasks') &&
        u.searchParams.get('search') === 'A'.repeat(80)
      );
    });
    await page.goto(`${supOrigin}/#/pm/projects/${FIXTURE_SUPPLEMENT_PROJECT}/field?status=ASSIGNED&search=${'A'.repeat(110)}`);
    await normalizedInvalidResponse;
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    const afterInvalidReqs = fieldRequests.slice(beforeInvalidCount);
    expect(afterInvalidReqs.length).toBeGreaterThan(0);
    for (const reqUrl of afterInvalidReqs) {
      expect(reqUrl.searchParams.get('status')).toBeNull();
      const s = reqUrl.searchParams.get('search') ?? '';
      expect(s.length).toBeLessThanOrEqual(80);
    }

    // Switch to real Completed fixture project
    const completedResponse = page.waitForResponse(res => {
      const u = new URL(res.url());
      return (
        u.pathname.includes(FIXTURE_COMPLETED_PROJECT) &&
        u.pathname.endsWith('/field-inspection-tasks') &&
        u.searchParams.get('status') === 'Completed'
      );
    });
    await page.goto(`${supOrigin}/#/pm/projects/${FIXTURE_COMPLETED_PROJECT}/field?status=Completed`);
    await completedResponse;
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await expect(statusSelect).toHaveValue('Completed');
    await expect(visibleFieldTable(screen).locator('tbody tr').first()).toBeVisible();
    await assertPm1280DomGate(page, screen);

    // Back returns to previous URL state cleanly
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`#/pm/projects/${FIXTURE_SUPPLEMENT_PROJECT}/field\\?`));
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await assertPm1280DomGate(page, screen);

    // Alias #/pm/field keeps active project and resolves to /projects/:id/field
    await page.goto(`${supOrigin}/#/pm/field`);
    await expect(page).toHaveURL(/#\/pm\/projects\/[0-9a-f-]{36}\/field$/i);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });

  test('PM Đường số 2 (context riêng) · empty state thật 200 [] và kiểm khác quyền 403/404 dự án PM Kênh Đông', async ({browser}) => {
    const accounts = (await demoAccounts()) as Account[];
    const pmSecond = pickPmSecond(accounts);
    test.skip(!pmSecond, 'Không có tài khoản PM thứ hai trong bộ kiểm thử.');

    const context = await browser.newContext({viewport: {width: 1280, height: 800}, deviceScaleFactor: 1});
    const page = await context.newPage();
    try {
      const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page, {
        allowedStatuses: [
          {status: 403, pathIncludes: FIXTURE_SUPPLEMENT_PROJECT},
          {status: 404, pathIncludes: FIXTURE_SUPPLEMENT_PROJECT},
        ],
      });

      await page.goto(supOrigin);
      await signInViaForm(page, pmSecond!);

      const nav = page.getByRole('navigation', {name: 'Danh mục Quản lý dự án'});
      await nav.getByRole('button', {name: 'Chọn dự án'}).click();
      const firstOption = nav.getByRole('listbox').getByRole('option').first();
      await expect(firstOption).toBeVisible();
      await firstOption.click();

      await nav.getByRole('link', {name: 'Hiện trường', exact: true}).click();
      const screen = page.locator('.pmFieldList');
      await expect(screen).toHaveAttribute('data-route-ready', 'true');
      await expect(screen.getByText('Chưa có nhiệm vụ hiện trường nào trong dự án này.')).toBeVisible();
      await assertPm1280DomGate(page, screen);
      await page.screenshot({path: `${SHOT_DIR}/taskA-live-duong-so-2-empty.png`});

      let fetchedForbiddenList = false;
      page.on('request', req => {
        const u = new URL(req.url());
        if (u.pathname.includes(FIXTURE_SUPPLEMENT_PROJECT) && u.pathname.endsWith('/field-inspection-tasks')) {
          fetchedForbiddenList = true;
        }
      });

      await page.goto(`${supOrigin}/#/pm/projects/${FIXTURE_SUPPLEMENT_PROJECT}/field`);
      await expect(page.locator('.resourceErrorAlert')).toBeVisible();
      expect(fetchedForbiddenList).toBe(false);
      await assertPm1280DomGate(page, page.locator('#sup-main'));
      await page.screenshot({path: `${SHOT_DIR}/taskA-live-pmb-forbidden.png`});

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(networkErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});

test.describe('[MÔ PHỎNG] Task A · Contract, loading không nháy 0, pagination, PostRepair purpose, cuộn bảng hẹp, 403/5xx Retry & race đổi dự án', () => {
  test('Loading không nháy 0, giữ PreMeasurement & PostRepair (DTO thật), pagination nextCursor->afterId, cuộn bảng vùng hẹp & reduced-motion', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);
    await mockPmSession(page);

    const projectA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const nextCursorId = '33333333-3333-4333-8333-333333333333';
    let releaseFirstList: (() => void) | null = null;
    let markFirstStarted: (() => void) | null = null;
    const firstListStarted = new Promise<void>(resolve => {
      markFirstStarted = resolve;
    });
    const seenListUrls: URL[] = [];

    await page.route(`**/api/v1/projects/${projectA}/work-package`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          projectId: projectA,
          name: 'Tuyến đường ven kênh Tân Hòa - Lò Gốm đoạn mở rộng phía Nam kiểm thử tên rất dài trên màn hình 1280',
          code: 'MOCK-FIELD-A',
          status: 'Active',
        }),
      }),
    );

    await page.route(`**/api/v1/projects/${projectA}/field-inspection-tasks*`, async route => {
      const u = new URL(route.request().url());
      seenListUrls.push(u);
      const afterId = u.searchParams.get('afterId');
      if (!afterId && !releaseFirstList) {
        markFirstStarted?.();
        await new Promise<void>(resolve => {
          releaseFirstList = resolve;
        });
      }
      if (afterId === nextCursorId) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                id: '44444444-4444-4444-8444-444444444444',
                projectId: projectA,
                taskCode: 'FIELD-page02',
                purpose: 'PreMeasurement',
                mode: 'MEASURE_ONLY',
                status: 'Completed',
                dueAt: '2026-12-15T10:00:00Z',
              },
            ],
            nextCursor: null,
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              projectId: projectA,
              taskCode: 'FIELD-2026-LONGCODE-0001',
              purpose: 'PreMeasurement',
              mode: 'MEASURE_ONLY',
              status: 'SupplementRequired',
              assignedToUserId: '10101010-1010-4010-8010-101010101010',
              latestSubmissionId: '20202020-2020-4020-8020-202020202020',
              dueAt: '2026-12-10T10:00:00Z',
            },
            {
              id: nextCursorId,
              projectId: projectA,
              taskCode: 'REPAIR-post-02',
              purpose: 'PostRepair',
              mode: 'NORMAL',
              status: 'InProgress',
              assignedToUserId: '30303030-3030-4030-8030-303030303030',
              dueAt: '2026-12-12T10:00:00Z',
              repairContext: {
                packageId: '66666666-6666-4666-8666-666666666666',
                itemId: '77777777-7777-4777-8777-777777777777',
                bindingId: '12121212-1212-4121-8121-121212121212',
                mode: 'NORMAL',
                status: 'InProgress',
              },
            },
          ],
          nextCursor: nextCursorId,
        }),
      });
    });

    await page.goto(`${supOrigin}/#/pm/projects/${projectA}/field`);
    await firstListStarted;
    const screen = page.locator('.pmFieldList');
    await expect(screen).toBeVisible();

    // While loading, KPI cards must NOT flash 0
    await expect(screen.locator('.rgKpiCard .pmFieldKpiNum')).toHaveCount(0);
    await expect(screen.locator('.rgKpiCard .pmFieldKpiText').first()).toHaveText('—');
    await page.screenshot({path: `${SHOT_DIR}/taskA-mock-loading-no-zero.png`});

    // Release delayed response
    expect(releaseFirstList).toBeTruthy();
    releaseFirstList!();

    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    const table = visibleFieldTable(screen);
    await expect(table.locator('tbody tr')).toHaveCount(2);

    // Long taskCode is shortened visually on 1 line while preserving full code in aria-label/title
    await expect(taskCodeButton(table, 'FIELD-2026-LONGCODE-0001')).toBeVisible();
    await expect(taskCodeButton(table, 'REPAIR-post-02')).toBeVisible();
    await expect(table.getByText('Đo đạc trước sửa chữa')).toBeVisible();
    await expect(table.getByText('Kiểm tra sau sửa chữa')).toBeVisible();
    await expect(table.getByText('Thuộc sửa chữa · Sửa chữa thường')).toBeVisible();

    await assertPm1280DomGate(page, screen);
    await page.screenshot({path: `${SHOT_DIR}/taskA-mock-pagination-purposes.png`});

    // Narrow content area test: force narrow wrapper inside main to verify scroll stays inside .rgTableScroll
    const scrollInfo = await screen.evaluate(el => {
      const wrap = el.querySelector<HTMLElement>('.rgTableWrap')!;
      const scroll = el.querySelector<HTMLElement>('.rgTableScroll')!;
      const prevMaxWidth = wrap.style.maxWidth;
      wrap.style.maxWidth = '640px';
      const canScroll = scroll.scrollWidth > scroll.clientWidth;
      scroll.scrollLeft = scroll.scrollWidth - scroll.clientWidth;
      const lastTh = scroll.querySelector('thead th:last-child')!.getBoundingClientRect();
      const scrollRect = scroll.getBoundingClientRect();
      const lastColVisibleAfterScroll = lastTh.right <= scrollRect.right + 1;
      const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
      return {canScroll, lastColVisibleAfterScroll, docOverflow, prevMaxWidth};
    });
    expect(scrollInfo.canScroll).toBe(true);
    expect(scrollInfo.lastColVisibleAfterScroll).toBe(true);
    expect(scrollInfo.docOverflow).toBeLessThanOrEqual(1);
    await page.screenshot({path: `${SHOT_DIR}/taskA-mock-table-scroll-end.png`});
    await screen.evaluate((el, prev) => {
      el.querySelector<HTMLElement>('.rgTableWrap')!.style.maxWidth = prev;
    }, scrollInfo.prevMaxWidth);

    // Next page uses nextCursor -> afterId
    const nextBtn = screen.getByRole('button', {name: 'Trang tiếp theo'});
    await expect(nextBtn).toBeEnabled();
    const page2Response = page.waitForResponse(res =>
      new URL(res.url()).searchParams.get('afterId') === nextCursorId && res.ok(),
    );
    await nextBtn.click();
    await page2Response;
    await expect(page).toHaveURL(new RegExp(`afterId=${nextCursorId}`));
    await expect(taskCodeButton(table, 'FIELD-page02')).toBeVisible();

    // Changing status resets afterId
    const statusSelect = screen.getByLabel('Lọc theo trạng thái nhiệm vụ hiện trường');
    const resetResponse = page.waitForResponse(res => {
      const u = new URL(res.url());
      return u.pathname.endsWith('/field-inspection-tasks') && u.searchParams.get('status') === 'Completed';
    });
    await statusSelect.selectOption('Completed');
    await resetResponse;
    await expect(page).not.toHaveURL(/afterId=/);
    expect(seenListUrls.at(-1)?.searchParams.get('afterId')).toBeNull();
    expect(seenListUrls.at(-1)?.searchParams.get('status')).toBe('Completed');

    // Keyboard Tab focus progression on toolbar
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await statusSelect.focus();
    await expect(statusSelect).toBeFocused();
    await statusSelect.press('Tab');
    await expect(screen.getByRole('button', {name: 'Xóa bộ lọc'})).toBeFocused();

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });

  test('500 + Retry phục hồi nội dung & 403 không bị che thành rỗng', async ({page}) => {
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page, {
      allowedStatuses: [
        {status: 500, pathIncludes: '/field-inspection-tasks'},
        {status: 403, pathIncludes: '/field-inspection-tasks'},
      ],
    });
    await mockPmSession(page);

    const projectA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const projectB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    let attemptA = 0;

    await page.route(`**/api/v1/projects/${projectA}/work-package`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({projectId: projectA, name: 'Dự án A', status: 'Active'}),
      }),
    );
    await page.route(`**/api/v1/projects/${projectB}/work-package`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({projectId: projectB, name: 'Dự án B', status: 'Active'}),
      }),
    );

    await page.route(`**/api/v1/projects/${projectA}/field-inspection-tasks*`, route => {
      attemptA += 1;
      if (attemptA === 1) {
        return route.fulfill({
          status: 500,
          contentType: 'application/problem+json',
          body: JSON.stringify({status: 500, code: 'internal_error'}),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              id: '55555555-5555-4555-8555-555555555555',
              projectId: projectA,
              taskCode: 'FIELD-retry-ok',
              purpose: 'PreMeasurement',
              mode: 'MEASURE_ONLY',
              status: 'Submitted',
            },
          ],
          nextCursor: null,
        }),
      });
    });

    await page.route(`**/api/v1/projects/${projectB}/field-inspection-tasks*`, route =>
      route.fulfill({
        status: 403,
        contentType: 'application/problem+json',
        body: JSON.stringify({status: 403, code: 'access_forbidden'}),
      }),
    );

    await page.goto(`${supOrigin}/#/pm/projects/${projectA}/field`);
    const screen = page.locator('.pmFieldList');
    await expect(screen.locator('.resourceErrorAlert')).toBeVisible();
    await assertPm1280DomGate(page, screen);

    const retryResponse = page.waitForResponse(res =>
      res.url().includes(`/projects/${projectA}/field-inspection-tasks`) && res.status() === 200,
    );
    await screen.getByRole('button', {name: 'Thử tải lại'}).click();
    await retryResponse;
    await expect(taskCodeButton(visibleFieldTable(screen), 'FIELD-retry-ok')).toBeVisible();
    await assertPm1280DomGate(page, screen);
    await page.screenshot({path: `${SHOT_DIR}/taskA-mock-error-and-retry.png`});

    await page.goto(`${supOrigin}/#/pm/projects/${projectB}/field`);
    await expect(screen.locator('.resourceErrorAlert')).toBeVisible();
    await expect(screen.getByText('Bạn chưa được cấp quyền xem hồ sơ này')).toBeVisible();
    await assertPm1280DomGate(page, screen);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });

  test('Work-package pin mismatch chặn gọi list & đổi dự án lúc đang tải không ghi đè dữ liệu cũ', async ({page}) => {
    const {consoleErrors, pageErrors, networkErrors} = attachTrackers(page);
    await mockPmSession(page);

    const projectA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const projectB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    let listCalledOnBadPin = false;

    await page.route(`**/api/v1/projects/${projectA}/work-package`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({projectId: projectB, name: 'Sai dự án', status: 'Active'}),
      }),
    );
    await page.route(`**/api/v1/projects/${projectA}/field-inspection-tasks*`, route => {
      listCalledOnBadPin = true;
      return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: [], nextCursor: null})});
    });

    await page.goto(`${supOrigin}/#/pm/projects/${projectA}/field`);
    await expect(page.locator('.resourceErrorAlert')).toBeVisible();
    expect(listCalledOnBadPin).toBe(false);

    await page.unroute(`**/api/v1/projects/${projectA}/work-package`);
    await page.unroute(`**/api/v1/projects/${projectA}/field-inspection-tasks*`);

    await page.route(`**/api/v1/projects/${projectB}/work-package`, route =>
      route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({projectId: projectB, name: 'Dự án B chậm', status: 'Active'})}),
    );
    let resolveSlowB: (() => void) | null = null;
    let markSlowStarted: (() => void) | null = null;
    const slowStarted = new Promise<void>(resolve => {
      markSlowStarted = resolve;
    });
    let markSlowFulfilled: (() => void) | null = null;
    const slowFulfilled = new Promise<void>(resolve => {
      markSlowFulfilled = resolve;
    });
    await page.route(`**/api/v1/projects/${projectB}/field-inspection-tasks*`, async route => {
      markSlowStarted?.();
      await new Promise<void>(resolve => {
        resolveSlowB = resolve;
      });
      try {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [{id: '99999999-9999-4999-8999-999999999999', projectId: projectB, taskCode: 'FIELD-stale-B', purpose: 'PreMeasurement', status: 'NewAssigned'}],
            nextCursor: null,
          }),
        });
      } catch {
        // Expected when AbortController cancels the stale projectB request on navigation.
      } finally {
        markSlowFulfilled?.();
      }
    });
    await page.route(`**/api/v1/projects/${projectA}/work-package`, route =>
      route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({projectId: projectA, name: 'Dự án A mới', status: 'Active'})}),
    );
    await page.route(`**/api/v1/projects/${projectA}/field-inspection-tasks*`, route =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [{id: '88888888-8888-4888-8888-888888888888', projectId: projectA, taskCode: 'FIELD-fresh-A', purpose: 'PreMeasurement', status: 'Accepted'}],
          nextCursor: null,
        }),
      }),
    );

    await page.goto(`${supOrigin}/#/pm/projects/${projectB}/field`);
    await slowStarted;
    const freshAResponse = page.waitForResponse(res =>
      new URL(res.url()).pathname.includes(`/projects/${projectA}/field-inspection-tasks`) && res.ok(),
    );
    await page.goto(`${supOrigin}/#/pm/projects/${projectA}/field`);
    await freshAResponse;

    const screen = page.locator('.pmFieldList');
    const table = visibleFieldTable(screen);
    await expect(taskCodeButton(table, 'FIELD-fresh-A')).toBeVisible();
    resolveSlowB?.();
    await slowFulfilled;
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await expect(taskCodeButton(table, 'FIELD-fresh-A')).toBeVisible();
    await expect(taskCodeButton(table, 'FIELD-stale-B')).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(networkErrors).toEqual([]);
  });
});
