import {expect, test, type Locator, type Page} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';

const projectId = '72f84201-c001-4000-8000-000000000001';
const reportsHash = `#/pm/projects/${projectId}/reports`;
const apiRoot = `/api/v1/projects/${projectId}`;

async function signIn(page: Page) {
  const account = (await demoAccounts()).find(candidate => candidate.key === 'pm-kenh-dong');
  if (!account) throw Error('Thiếu tài khoản PM kiểm thử.');
  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.locator('.pmWorkspace')).toBeVisible();
}

async function checkLayout(screen: Locator) {
  const layout = await screen.evaluate(element => {
    const outer = element.getBoundingClientRect();
    const main = element.closest('main')!.getBoundingClientRect();
    const left = Math.max(outer.left, main.left);
    const right = Math.min(outer.right, main.right, document.documentElement.clientWidth);
    const blocks = '.rgPageHeader, [role=tablist], [role=tab], .pmReportsFilterBar, .pmReportsField, .pmReportsFilterBar button, .pmReportsKpiCard, .pmReportsKpiValue, .pmReportsModeBtn, .pmReportsTableWrap, .pmReportsSecCard, .pmExportRow, .pmExportRowActions button';
    const clipped = [...element.querySelectorAll(blocks)].filter(node => {
      const rect = node.getBoundingClientRect();
      return rect.right > right + 1 || rect.left < left - 1 || node.scrollWidth > node.clientWidth + 2 && !node.matches('.pmReportsTableWrap');
    }).map(node => node.textContent?.trim());
    return {
      viewport: [innerWidth, innerHeight, Math.round(devicePixelRatio * 100) / 100, visualViewport?.scale],
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      clipped,
    };
  });
  expect(layout.viewport).toEqual([1280, 800, 1, 1]);
  expect(layout.pageOverflow).toBeLessThanOrEqual(1);
  expect(layout.clipped).toEqual([]);
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`Docker thật · Báo cáo, lọc kỳ và đối chiếu ở 1280×800 (${motion})`, async ({page}, testInfo) => {
    await page.emulateMedia({reducedMotion: motion});
    const errors: string[] = [];
    const failed: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await signIn(page);
    page.on('response', response => {
      const {pathname} = new URL(response.url());
      if (response.status() >= 400 && pathname.startsWith('/api/v1/')) failed.push(`${response.status()} ${pathname}`);
    });
    const summary = page.waitForResponse(response => new URL(response.url()).pathname === apiRoot + '/reports/summary' && response.ok());
    await page.goto('/' + reportsHash);
    await summary;
    const screen = page.locator('.pmReports');
    const summaryTab = screen.getByRole('tab', {name: 'Tổng hợp'});
    const comparisonTab = screen.getByRole('tab', {name: 'Đối chiếu'});
    const exportTab = screen.getByRole('tab', {name: 'Tệp đã xuất'});
    await expect(summaryTab).toHaveAttribute('aria-selected', 'true');
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await checkLayout(screen);
    const values = screen.locator('.pmReportsKpiValue');
    await expect(values).toHaveCount(4);
    const styles = await values.evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      return [Number.parseFloat(style.fontSize), style.fontVariantNumeric] as const;
    }));
    expect(styles.every(([size, numbers]) => size >= 24 && numbers === 'tabular-nums')).toBe(true);

    await screen.getByLabel('Từ ngày').fill('2026-12-07');
    await screen.getByLabel('Đến ngày').fill('2026-12-01');
    await screen.getByRole('button', {name: 'Áp dụng'}).click();
    await expect(screen.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(reportsHash + '$'));
    await screen.getByLabel('Từ ngày').fill('2026-11-01');
    const filteredSummary = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === apiRoot + '/reports/summary' && url.searchParams.has('from') && response.ok();
    });
    await screen.getByRole('button', {name: 'Áp dụng'}).click();
    const params = new URL((await filteredSummary).url()).searchParams;
    expect(params.get('from')).toBe('2026-10-31T17:00:00.000Z');
    expect(params.get('to')).toBe('2026-12-01T16:59:59.999Z');
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await checkLayout(screen);
    await page.screenshot({path: testInfo.outputPath('1280-after-report-filter.png')});

    const filteredUrl = page.url();
    await summaryTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(comparisonTab).toBeFocused();
    await expect(page).toHaveURL(filteredUrl);
    const timelineResponse = page.waitForResponse(response => new URL(response.url()).pathname === apiRoot + '/reports/timeline' && response.ok());
    await page.keyboard.press('Enter');
    const timelineParams = new URL((await timelineResponse).url()).searchParams;
    expect(timelineParams.get('from')).toBe(params.get('from'));
    expect(timelineParams.get('to')).toBe(params.get('to'));
    await expect(comparisonTab).toHaveAttribute('aria-selected', 'true');
    await expect(screen.getByRole('button', {name: 'Dòng thời gian'})).toHaveAttribute('aria-pressed', 'true');
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await checkLayout(screen);
    await page.screenshot({path: testInfo.outputPath('1280-after-report-tab.png')});
    await page.goBack();
    await expect(page).toHaveURL(filteredUrl);
    await expect(screen.getByLabel('Từ ngày')).toHaveValue('2026-11-01');
    const itemsResponse = page.waitForResponse(response => new URL(response.url()).pathname === apiRoot + '/reports/items' && response.ok());
    await screen.locator('.pmReportsKpiCard').first().click();
    const itemParams = new URL((await itemsResponse).url()).searchParams;
    expect(itemParams.get('metric')).toBe('repairItemsByStatus');
    expect(itemParams.get('to')).toBe(params.get('to'));
    await expect(screen.getByRole('button', {name: 'Đối chiếu chỉ số'})).toHaveAttribute('aria-pressed', 'true');
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await checkLayout(screen);
    await page.screenshot({path: testInfo.outputPath('1280-after-metric-detail.png')});
    await page.reload();
    await expect(comparisonTab).toHaveAttribute('aria-selected', 'true');
    await expect(screen.getByRole('button', {name: 'Đối chiếu chỉ số'})).toHaveAttribute('aria-pressed', 'true');
    await expect(screen.getByLabel('Đến ngày')).toHaveValue('2026-12-01');

    const timeline = screen.getByRole('button', {name: 'Dòng thời gian'});
    const metric = screen.getByRole('button', {name: 'Đối chiếu chỉ số'});
    await timeline.click();
    await expect(timeline).toHaveAttribute('aria-pressed', 'true');
    await expect(timeline).toBeFocused();
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await checkLayout(screen);
    await metric.click();
    await expect(metric).toHaveAttribute('aria-pressed', 'true');
    await expect(metric).toBeFocused();
    await expect(screen).toHaveAttribute('data-route-ready', 'true');

    const exportsResponse = page.waitForResponse(response => new URL(response.url()).pathname === apiRoot + '/exports' && response.ok());
    await exportTab.click();
    expect(new URL((await exportsResponse).url()).search).toBe('');
    await expect(screen).toHaveAttribute('data-route-ready', 'true');
    await expect(screen.getByRole('form', {name: 'Lọc kỳ báo cáo'})).toHaveCount(0);
    await expect(values).toHaveCount(0);
    await checkLayout(screen);
    await page.screenshot({path: testInfo.outputPath('1280-after-exports-tab.png')});
    await page.goBack();
    await expect(screen.getByRole('button', {name: 'Đối chiếu chỉ số'})).toHaveAttribute('aria-pressed', 'true');
    await expect(screen.getByLabel('Đến ngày')).toHaveValue('2026-12-01');
    expect(errors).toEqual([]);
    expect(failed).toEqual([]);
  });
}

test('GET mô phỏng · Báo cáo đang tải, thử lại, rỗng, thiếu quyền, tên dài và chi tiết tệp xuất', async ({page}, testInfo) => {
  await signIn(page);
  const longName = 'Tuyến đường ven kênh Tân Hòa qua khu dân cư Nguyễn Đình Chiểu, đoạn từ cầu Hòa Bình đến nút giao Trường Sơn';
  const rawError = 'HTTP 503 report_source_unavailable';
  const exportId = 'e08bd72d-6c77-4795-9481-b39997394821';
  let status = 503;
  let grant = true;
  let release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(url => url.pathname === apiRoot + '/work-package', async route => {
    if (!grant) {
      await route.fulfill({status: 403, json: {message: 'HTTP 403 forbidden_scope'}});
      return;
    }
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), name: longName}});
  });
  await page.route(url => url.pathname === apiRoot + '/reports/summary', async route => {
    await pending;
    await route.fulfill({status, json: status === 200 ? {projectId, metrics: [], warnings: []} : {message: rawError}});
  });
  await page.route(url => url.pathname === apiRoot + '/reports/items', route => {
    const params = new URL(route.request().url()).searchParams;
    return route.fulfill({json: {
      metric: params.get('metric'),
      items: [],
      nextCursor: params.has('cursor') ? null : 'report-page-2',
      availability: {availability: 'AVAILABLE', reasonCodes: []},
    }});
  });
  const exportRow = {
    id: exportId, projectId, kind: 'PROJECT', format: 'PDF', status: 'QUEUED',
    createdAt: '2026-12-01T07:30:00.000Z',
  };
  await page.route(url => url.pathname === apiRoot + '/exports', route =>
    route.fulfill({json: {items: [exportRow]}}));
  await page.route(url => url.pathname === apiRoot + '/exports/' + exportId, route =>
    route.fulfill({json: {...exportRow, completeness: 'PARTIAL', missingSections: [], snapshotId: 'fixture-snapshot', snapshotHash: 'fixture-hash'}}));
  await page.goto('/' + reportsHash);
  const screen = page.locator('.pmReports');
  await expect(screen.getByRole('heading', {name: 'Báo cáo · ' + longName})).toBeVisible();
  await expect(screen.getByText('Đang tải báo cáo tổng hợp…')).toBeVisible();
  for (const value of await screen.locator('.pmReportsKpiValue').all()) await expect(value).toHaveText('—');
  release();
  await expect(screen.getByText('Chưa tải được dữ liệu')).toBeVisible();
  await expect(screen.getByText(rawError)).toHaveCount(0);
  status = 200;
  await screen.getByRole('button', {name: 'Thử tải lại'}).click();
  await expect(screen.getByText('Không có chỉ số chi tiết bổ sung trong kỳ đã chọn.')).toBeVisible();
  await expect(screen.locator('.pmReportsKpiCard').first()).toBeFocused();
  await checkLayout(screen);
  await page.screenshot({path: testInfo.outputPath('1280-after-report-retry-empty.png')});

  const wideSidebar = await page.addStyleTag({content: '.pmWorkspace.supWorkspace { grid-template-columns: 710px minmax(0, 1fr); }'});
  await screen.getByRole('button', {name: '30 ngày'}).click();
  await expect(screen).toHaveAttribute('data-route-ready', 'true');
  await checkLayout(screen);
  const rows = await screen.locator('.pmReportsKpiCard').evaluateAll(nodes =>
    nodes.map(node => Math.round(node.getBoundingClientRect().top)));
  expect(rows[0]).toBe(rows[1]);
  expect(rows[2]).toBeGreaterThan(rows[1]);
  const fieldBottom = await screen.locator('.pmReportsDateFields').evaluate(node => node.getBoundingClientRect().bottom);
  const presetTop = await screen.locator('.pmReportsPresets').evaluate(node => node.getBoundingClientRect().top);
  expect(presetTop).toBeGreaterThan(fieldBottom);
  await page.screenshot({path: testInfo.outputPath('1280-after-report-filter-narrow-content.png')});
  await wideSidebar.evaluate(node => node.remove());

  await screen.locator('.pmReportsKpiCard').first().click();
  const nextPage = page.waitForRequest(request =>
    new URL(request.url()).searchParams.get('cursor') === 'report-page-2',
  );
  await screen.getByRole('button', {name: 'Trang sau'}).click();
  await nextPage;
  await expect(screen.getByRole('button', {name: 'Trang trước'})).toBeEnabled();
  await screen.getByRole('button', {name: 'Dòng thời gian'}).click();
  const firstPage = page.waitForRequest(request => new URL(request.url()).pathname === apiRoot + '/reports/items');
  await screen.getByRole('button', {name: 'Đối chiếu chỉ số'}).click();
  expect(new URL((await firstPage).url()).searchParams.has('cursor')).toBe(false);

  await screen.getByRole('tab', {name: 'Tệp đã xuất'}).click();
  const detail = screen.locator('.pmExportDetail');
  await screen.getByRole('button', {name: 'Chi tiết'}).click();
  await expect(detail.getByText('Tệp xuất đang được hệ thống xử lý.', {exact: false})).toBeVisible();
  await checkLayout(screen);
  await page.screenshot({path: testInfo.outputPath('1280-after-export-detail-mock.png')});
  await screen.getByRole('button', {name: 'Thu gọn'}).click();
  await expect(detail).toHaveCount(0);

  grant = false;
  await page.reload();
  await expect(screen.getByRole('heading', {name: 'Không có quyền truy cập báo cáo'})).toBeVisible();
  await expect(screen.getByRole('tab')).toHaveCount(0);
  await expect(screen.getByText('HTTP 403 forbidden_scope')).toHaveCount(0);
  await checkLayout(screen);
});
