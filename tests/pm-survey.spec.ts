import {expect, test, type Locator, type Page} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';

const projectId = 'c48d9a93-2839-4d6c-9fe4-4b699608e465';
const surveyHash = `#/pm/projects/${projectId}/surveys`;
const planEndpoint = `/api/v1/projects/${projectId}/survey-plans`;

async function signIn(page: Page) {
  const account = (await demoAccounts()).find(candidate => candidate.key === 'pm-kenh-dong');
  if (!account) throw Error('Thiếu tài khoản PM kiểm thử.');
  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.locator('.pmWorkspace')).toBeVisible();
}

async function checkRightEdge(screen: Locator) {
  const clipped = await screen.evaluate(element => {
    const content = element.getBoundingClientRect();
    const main = element.closest('main')!;
    const limit = Math.min(content.right, main.getBoundingClientRect().right, document.documentElement.clientWidth);
    const nodes = element.querySelectorAll([
      '.rgKpiCard', '.rgKpiMeta', '.rgArcSearchWrap', '.pmSurveySelect', '.pmSurveyResetBtn',
      '[role="tab"]', '.pmSurveyTableScroll', '.pmSurveyDetailCard', '.pmSurveyDetailCard a',
    ].join(', '));
    const clipped = [...nodes].filter(node => {
      const rect = node.getBoundingClientRect();
      const card = node.closest('.rgKpiCard')?.getBoundingClientRect();
      return rect.right > Math.min(limit, card?.right ?? limit) + 1 || rect.left < content.left - 1;
    }).map(node => node.textContent);
    return {clipped, pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth};
  });
  expect(clipped.clipped).toEqual([]);
  expect(clipped.pageOverflow).toBeLessThanOrEqual(1);
}

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`Docker thật · chuyển tab, lọc và mở kế hoạch khảo sát ở 1280×800 (${motion})`, async ({page}, testInfo) => {
    const pageErrors: string[] = [];
    const failedRequests: string[] = [];
    await page.emulateMedia({reducedMotion: motion});
    page.on('pageerror', error => pageErrors.push(error.name));
    await signIn(page);
    page.on('response', response => {
      const {pathname} = new URL(response.url());
      if (response.status() >= 400 && pathname.startsWith('/api/v1/')) {
        failedRequests.push(`${response.status()} ${pathname}`);
      }
    });

    const nav = page.getByRole('navigation', {name: 'Danh mục Quản lý dự án'});
    await nav.getByRole('button', {name: 'Chọn dự án'}).click();
    await nav.getByRole('searchbox', {name: 'Tìm dự án'}).fill('WEB-MAP-MX9OGXSU');
    await nav.getByRole('listbox').getByRole('option', {name: /WEB-MAP-MX9OGXSU/}).click();
    await nav.getByRole('link', {name: 'Khảo sát', exact: true}).click();
    const screen = page.locator('.pmSurvey');
    const taskTab = screen.getByRole('tab', {name: /Nhiệm vụ khảo sát/});
    const planTab = screen.getByRole('tab', {name: /Kế hoạch khảo sát/});
    await expect(taskTab).toHaveAttribute('aria-selected', 'true');
    const from = page.url();
    await taskTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(planTab).toBeFocused();
    await expect(page).toHaveURL(from);

    await page.keyboard.press('Enter');
    await expect(planTab).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(new RegExp(`${surveyHash}\\?tab=plans$`));
    const table = screen.getByRole('table', {name: 'Danh sách kế hoạch khảo sát'});
    await expect(table.getByRole('row').nth(1)).toBeVisible();
    const values = screen.locator('.rgKpiCard .rgKpiMeta strong');
    await expect(values).toHaveCount(4);
    const typography = await values.evaluateAll(elements => elements.map(strong => {
      const style = getComputedStyle(strong.querySelector('span') ?? strong);
      return [parseFloat(style.fontSize), style.fontVariantNumeric] as const;
    }));
    expect(typography.every(([size, numbers]) => size >= 24 && numbers === 'tabular-nums')).toBe(true);
    expect(await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      dpr: Math.round(devicePixelRatio * 100) / 100,
      scale: visualViewport?.scale,
    }))).toEqual({width: 1280, height: 800, dpr: 1, scale: 1});
    await checkRightEdge(screen);
    const tabRightEdge = await screen.evaluate(el => el.getBoundingClientRect().right);
    await page.screenshot({path: testInfo.outputPath('1280-after-plan-tab.png')});

    const search = screen.getByRole('textbox', {name: 'Tìm kiếm khảo sát'}).or(
      screen.getByRole('searchbox', {name: 'Tìm kiếm khảo sát'}),
    );
    const status = screen.getByRole('combobox', {name: 'Lọc theo trạng thái'});
    const planned = await status.getByRole('option', {name: /^Dự kiến/}).getAttribute('value');
    expect(planned).toBeTruthy();
    await status.selectOption({label: 'Dự kiến (3)'});
    await search.pressSequentially('a927');
    await expect(table.getByRole('row')).toHaveCount(2);
    const filteredUrl = page.url();
    const filters = new URLSearchParams(new URL(filteredUrl).hash.split('?')[1]);
    expect([...filters]).toEqual([['tab', 'plans'], ['status', planned], ['q', 'a927']]);
    await checkRightEdge(screen);
    expect(Math.abs(await screen.evaluate(el => el.getBoundingClientRect().right) - tabRightEdge)).toBeLessThanOrEqual(1);
    const controls = await screen.locator('.rgArcSearchWrap, .pmSurveySelect select, .pmSurveyResetBtn').evaluateAll(nodes => nodes.map(node => {
      const {y, height} = node.getBoundingClientRect();
      return {height, center: y + height / 2};
    }));
    expect(controls.every(control => Math.abs(control.center - controls[0].center) <= 1)).toBe(true);
    expect(await table.evaluate(el => {
      const scroll = el.parentElement!;
      return scroll.scrollWidth - scroll.clientWidth;
    })).toBeLessThanOrEqual(1);
    await page.screenshot({path: testInfo.outputPath('1280-after-filter.png')});

    await taskTab.click();
    await expect(taskTab).toHaveAttribute('aria-selected', 'true');
    await expect(search).toHaveValue('');
    await page.goBack();
    await expect(planTab).toHaveAttribute('aria-selected', 'true');
    await expect(search).toHaveValue('a927');
    await expect(status).toHaveValue(planned!);

    const detailResponse = page.waitForResponse(response =>
      new URL(response.url()).pathname.startsWith('/api/v1/survey-plans/a927') && response.ok(),
    );
    await table.getByRole('link', {name: 'Chi tiết'}).click();
    const {occurrences} = await (await detailResponse).json();
    const detail = page.locator('.pmSurveyDetail');
    await expect(detail.getByRole('heading', {name: 'Thông tin kế hoạch'})).toBeVisible();
    await expect(detail.getByText(`${occurrences.length} lượt`, {exact: true})).toBeVisible();
    await checkRightEdge(detail);
    await page.screenshot({path: testInfo.outputPath('1280-after-plan-detail.png')});
    await detail.getByRole('link', {name: 'Xem lượt'}).first().click();
    await expect(detail.getByRole('heading', {name: 'Thông tin lượt bay'})).toBeVisible();
    await page.reload();
    await expect(detail.getByRole('heading', {name: 'Thông tin lượt bay'})).toBeVisible();
    await page.goBack();
    await expect(detail.getByRole('heading', {name: 'Thông tin kế hoạch'})).toBeVisible();
    await page.goBack();
    await expect(planTab).toHaveAttribute('aria-selected', 'true');
    await expect(page).toHaveURL(filteredUrl);
    await expect(search).toHaveValue('a927');
    await expect(table.getByRole('link', {name: 'Chi tiết'})).toBeFocused();
    await page.reload();
    await expect(search).toHaveValue('a927');
    await expect(status).toHaveValue(planned!);
    expect(pageErrors).toEqual([]);
    expect(failedRequests).toEqual([]);
  });
}

test('GET mô phỏng · tải, lỗi có thể thử lại, rỗng và thiếu quyền ở 1280×800', async ({page}, testInfo) => {
  await signIn(page);
  let status = 503;
  let releaseFirstResponse = () => {};
  const gate = new Promise<void>(resolve => { releaseFirstResponse = resolve; });
  await page.route(url => url.pathname === planEndpoint, async route => {
    await gate;
    await route.fulfill({
      status,
      json: status === 200
        ? {items: [], nextAfterId: null}
        : {message: 'HTTP 503 survey_plan_error'},
    });
  });
  await page.goto('/' + surveyHash);
  const screen = page.locator('.pmSurvey');
  await screen.getByRole('tab', {name: /Kế hoạch khảo sát/}).click();
  await expect(screen.getByText('Đang tải danh sách kế hoạch khảo sát…', {exact: true})).toBeVisible();
  await expect(screen.locator('.rgKpiCard').last().locator('strong')).toHaveText('—');
  releaseFirstResponse();
  await expect(screen.getByText('Chưa tải được dữ liệu', {exact: true})).toBeVisible();
  await expect(screen.getByText('HTTP 503 survey_plan_error')).toHaveCount(0);
  status = 200;
  await screen.getByRole('button', {name: 'Thử tải lại'}).click();
  await expect(screen.getByText('Chưa có kế hoạch khảo sát trong dự án này.')).toBeVisible();
  await checkRightEdge(screen);
  await page.screenshot({path: testInfo.outputPath('1280-after-retry-empty.png')});
  status = 403;
  await page.reload();
  await expect(screen.getByText('Bạn chưa được cấp quyền xem hồ sơ này')).toBeVisible();
  await expect(screen.getByRole('button', {name: 'Thử tải lại'})).toHaveCount(0);
  await checkRightEdge(screen);
});

test('Docker và GET mô phỏng · tên dài, cột hẹp và cuộn riêng trong bảng', async ({page}, testInfo) => {
  await signIn(page);
  const longName = 'Tuyến đường ven kênh Tân Hòa qua khu dân cư Nguyễn Đình Chiểu, đoạn từ cầu Hòa Bình đến nút giao Trường Sơn';
  await page.route(url => url.pathname === `/api/v1/projects/${projectId}/work-package`, async route => {
    const response = await route.fetch();
    const project = await response.json();
    await route.fulfill({response, json: {...project, name: longName}});
  });
  await page.goto('/' + surveyHash);
  const screen = page.locator('.pmSurvey');
  await screen.getByRole('tab', {name: /Kế hoạch khảo sát/}).click();
  await expect(screen.locator('.pmSurveyProjectName')).toHaveText(longName);
  const scroll = screen.getByRole('region', {name: 'Bảng kế hoạch khảo sát'});
  await expect(scroll).toBeVisible();

  // Keep the acceptance viewport at 1280×800 and exercise reflow against a narrower content container.
  await page.addStyleTag({content: '.pmWorkspace.supWorkspace { grid-template-columns: 670px minmax(0, 1fr); }'});
  const search = screen.getByLabel('Tìm kiếm khảo sát');
  await search.fill('a927');
  await expect(scroll.getByRole('row')).toHaveCount(2);
  await checkRightEdge(screen);
  const rows = await screen.locator('.rgKpiCard').evaluateAll(cards =>
    new Set(cards.map(card => Math.round(card.getBoundingClientRect().top))).size,
  );
  expect(rows).toBeGreaterThan(1);
  const title = await screen.locator('.pmSurveyProjectName').evaluate(el => {
    const style = getComputedStyle(el);
    return {wrapped: el.clientHeight > parseFloat(style.lineHeight), width: el.scrollWidth - el.clientWidth};
  });
  expect(title.wrapped).toBe(true);
  expect(title.width).toBeLessThanOrEqual(1);
  await expect.poll(() => scroll.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  await scroll.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => scroll.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollX)).toBe(0);
  await page.screenshot({path: testInfo.outputPath('1280-after-overflow-scroll.png')});
});
