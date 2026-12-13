import {expect, test, type Locator} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';

const projectPath = '/api/v1/projects';
const projectId = '22222222-2222-4222-8222-222222222222';
const projectName = 'Mở rộng tuyến ven kênh Tân Hòa qua khu dân cư Nguyễn Đình Chiểu đến cầu Trường Sơn';

async function checkContentRightEdge(screen: Locator, selectors: string) {
  const layout = await screen.evaluate((element, selector) => {
    const main = element.closest('main')!;
    const content = element.getBoundingClientRect();
    const limit = Math.min(content.right, main.getBoundingClientRect().right, document.documentElement.clientWidth);
    const outside = [...element.querySelectorAll(selector)].filter(node => {
      const rect = node.getBoundingClientRect();
      return rect.width > 0 && (rect.right > limit + 1 || rect.left < content.left - 1);
    });
    return {
      outside: outside.map(node => node.textContent?.trim()),
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      viewport: [window.innerWidth, window.innerHeight, Math.round(window.devicePixelRatio * 100) / 100, window.visualViewport?.scale],
    };
  }, selectors);
  expect(layout.outside).toEqual([]);
  expect(layout.pageOverflow).toBeLessThanOrEqual(1);
  expect(layout.viewport).toEqual([1280, 800, 1, 1]);
}

test('GET mô phỏng · tải lại một nguồn dự án PM từ alias và Tổng quan', async ({page}, testInfo) => {
  const faults: string[] = [];
  let projectRequests = 0;
  const responses: number[] = [];
  page.on('pageerror', error => faults.push(error.message));
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.pathname === projectPath) responses.push(response.status());
    else if (url.pathname.startsWith('/api/v1/') && response.status() >= 400) {
      faults.push(url.pathname + ' ' + response.status());
    }
  });
  await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
  await page.route('**/api/v1/auth/web/session', route => route.fulfill({
    json: {user: {id: '11111111-1111-4111-8111-111111111111', role: 'PM', displayName: 'PM kiểm thử'}},
  }));
  await page.route(url => url.pathname === projectPath && url.searchParams.get('view') === 'mine', route => {
    projectRequests += 1;
    if (projectRequests === 1) return route.fulfill({status: 503, json: {message: 'HTTP 503 service_unavailable'}});
    return route.fulfill({
      json: {items: [{
        projectId,
        name: projectRequests === 2 ? projectName : projectName + ' – giai đoạn bổ sung',
        projectCode: 'KT-001',
        status: 'ACTIVE',
      }], nextCursor: null},
    });
  });
  await page.route(url => url.pathname === projectPath + '/overviews', route => route.fulfill({
    json: [{projectId, locality: 'Tân Hòa', totalLengthMeters: 3010, openDefects: {availability: 'AVAILABLE', value: 3}}],
  }));

  await page.goto('/#/pm/surveys');
  const nav = page.getByRole('navigation', {name: 'Danh mục Quản lý dự án'});
  const pickerNotice = nav.getByRole('alert');
  const alias = page.locator('.pmAliasPickerPrompt');
  await expect(pickerNotice).toContainText('Không tải được danh sách dự án');
  await expect(alias).toContainText('Không tải được danh sách dự án');
  await expect(page.getByText('HTTP 503 service_unavailable')).toHaveCount(0);

  await alias.getByRole('button', {name: 'Thử lại', exact: true}).click();
  await expect(pickerNotice).toHaveCount(0);
  await expect(alias).toContainText('Chưa chọn dự án');
  await checkContentRightEdge(alias, 'button, a');
  await page.screenshot({path: testInfo.outputPath('1280-after-alias-retry.png')});

  await nav.getByRole('link', {name: 'Tổng quan', exact: true}).click();
  const dashboard = page.locator('.pmDashboard');
  await expect(dashboard.getByRole('link', {name: projectName, exact: true})).toBeVisible();
  expect(projectRequests).toBe(2);
  await dashboard.getByRole('button', {name: 'Làm mới'}).click();
  const updatedName = projectName + ' – giai đoạn bổ sung';
  await expect(dashboard.getByRole('link', {name: updatedName, exact: true})).toBeVisible();
  await expect(dashboard.locator('.rgKpiCard')).toHaveCount(4);
  await checkContentRightEdge(dashboard, '.rgKpiCard, .pmDashRowTitleLine, .pmDashRowMetrics, .pmDashSearch, .pmDashToolbarRight');
  await page.screenshot({path: testInfo.outputPath('1280-after-dashboard-refresh.png')});

  await nav.getByRole('button', {name: 'Chọn dự án'}).click();
  await expect(nav.getByRole('listbox').getByRole('option', {name: new RegExp(updatedName)})).toBeVisible();
  const popover = nav.getByRole('region', {name: 'Danh sách dự án'});
  const pickerEdges = await popover.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const rail = element.closest('nav')!;
    const hits = [rect.left + 8, rect.right - 8].map(x =>
      element.contains(document.elementFromPoint(x, rect.top + 16)),
    );
    rail.scrollLeft = 100;
    return {hits, railScrollLeft: rail.scrollLeft, bottom: rect.bottom, viewport: window.innerHeight};
  });
  expect(pickerEdges.hits).toEqual([true, true]);
  expect(pickerEdges.railScrollLeft).toBe(0);
  expect(pickerEdges.bottom).toBeLessThanOrEqual(pickerEdges.viewport);
  await page.screenshot({path: testInfo.outputPath('1280-after-picker-open.png')});
  expect(projectRequests).toBe(3);
  expect(responses).toEqual([503, 200, 200]);
  expect(faults).toEqual([]);
});

test('GET mô phỏng · Khảo sát → bộ chọn → Tổng quan dùng chung overview theo lô 20', async ({page}, testInfo) => {
  const projects = Array.from({length: 21}, (_, i) => ({
    projectId: '22222222-2222-4222-8222-' + (i + 1).toString().padStart(12, '0'),
    name: 'Tuyến đường thử nghiệm ' + (i + 1),
    projectCode: 'TUYEN-' + (i + 1),
    status: 'ACTIVE',
  }));
  const first = projects[0];
  const overviewBatches: string[][] = [];
  const blocked: string[] = [];
  page.on('pageerror', error => blocked.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && new URL(response.url()).pathname.startsWith('/api/v1/')) {
      blocked.push(new URL(response.url()).pathname);
    }
  });
  await page.route('**/api/v1/notifications?*', route => route.fulfill({json: {items: [], nextCursor: null}}));
  await page.route('**/api/v1/auth/web/session', route => route.fulfill({
    json: {user: {id: '11111111-1111-4111-8111-111111111111', role: 'PM', displayName: 'PM kiểm thử'}},
  }));
  await page.route(url => url.pathname === projectPath, route => route.fulfill({json: {items: projects, nextCursor: null}}));
  await page.route(url => url.pathname === projectPath + '/overviews', route => {
    const ids = new URL(route.request().url()).searchParams.getAll('ids');
    overviewBatches.push(ids);
    return route.fulfill({json: ids.map(id => ({
      projectId: id,
      localityName: id === first.projectId ? 'Khu dân cư Tân Hòa' : 'Phường Hoàng Hải',
      routeLengthMeters: 1200,
      openDefectCount: 3,
      warranties: [{status: 'ACTIVE', startDate: '2026-01-01', endDate: '2027-12-31'}],
    }))});
  });
  await page.route('**/work-package', route => route.fulfill({json: first}));
  await page.route(url => /\/survey-(plans|tasks)$/.test(url.pathname), route => route.fulfill({json: {items: []}}));

  await page.goto('/#/pm/projects/' + first.projectId + '/surveys');
  const survey = page.locator('.pmSurvey[data-route-ready="true"]');
  await expect(survey.getByText(first.name, {exact: true})).toBeVisible();
  const nav = page.getByRole('navigation', {name: 'Danh mục Quản lý dự án'});
  const trigger = nav.getByRole('button', {name: /Dự án đang chọn/});
  await expect(trigger).toBeVisible();
  expect(overviewBatches).toEqual([]);

  await trigger.click();
  const picker = nav.getByRole('region', {name: 'Danh sách dự án'});
  const pickerSearch = picker.getByRole('searchbox', {name: 'Tìm dự án'});
  await pickerSearch.fill('Khu dân cư Tân Hòa');
  const options = picker.getByRole('option');
  await expect(options).toHaveCount(1);
  await expect(options.first()).toContainText('3 lỗi mở');
  await expect(options.first()).toContainText('BH:');
  await expect.poll(() => overviewBatches.map(ids => ids.length)).toEqual([20, 1]);
  expect(overviewBatches.flat()).toEqual(projects.map(project => project.projectId));
  await page.screenshot({path: testInfo.outputPath('1280-after-picker-locality-filter.png')});

  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await nav.getByRole('link', {name: 'Tổng quan', exact: true}).click();
  const dashboard = page.locator('.pmDashboard[data-route-ready="true"]');
  await expect(dashboard).toBeVisible();
  await expect(dashboard.getByText('Khu dân cư Tân Hòa', {exact: true})).toBeVisible();
  expect(overviewBatches).toHaveLength(2);
  await checkContentRightEdge(dashboard, '.rgKpiCard, .pmDashRowTitleLine, .pmDashRowMetrics');
  await page.screenshot({path: testInfo.outputPath('1280-after-dashboard-reuse.png')});

  await dashboard.getByRole('button', {name: 'Làm mới'}).click();
  await expect.poll(() => overviewBatches.map(ids => ids.length)).toEqual([20, 1, 20, 1]);
  await expect(dashboard).toBeVisible();
  await trigger.click();
  await expect(picker).toBeVisible();
  await expect(options).toHaveCount(1);
  expect(overviewBatches).toHaveLength(4);
  expect(blocked).toEqual([]);
});

test('Docker thật · PM đi từ alias qua dự án, Hình học, Khảo sát và Báo cáo ở 1280×800', async ({page}, testInfo) => {
  const pm = (await demoAccounts()).find(account => account.key === 'pm-kenh-dong');
  if (!pm) throw Error('Thiếu tài khoản PM kiểm thử.');
  const surveyProject = 'c48d9a93-2839-4d6c-9fe4-4b699608e465';
  const reportProject = '72f84201-c001-4000-8000-000000000001';
  const errors: string[] = [];
  const failedRequests: string[] = [];
  const validReads = new Set<string>();
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/#/pm/surveys?tab=plans&q=a927');
  await page.getByLabel('Email').fill(pm.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(pm.password);
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  const shell = page.locator('.pmWorkspace');
  await expect(shell).toBeVisible();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', response => {
    const {pathname} = new URL(response.url());
    if (!pathname.startsWith('/api/v1/')) return;
    if (response.status() >= 400) failedRequests.push(response.status() + ' ' + pathname);
    if (response.ok() && response.request().method() === 'GET') validReads.add(pathname);
  });

  const nav = page.getByRole('navigation', {name: 'Danh mục Quản lý dự án'});
  const main = shell.getByRole('main');
  const alias = main.locator('.pmAliasPickerPrompt');
  const picker = nav.getByRole('region', {name: 'Danh sách dự án'});
  await expect(main.getByText('Chưa chọn dự án cho mục Khảo sát.')).toBeVisible();
  await expect(nav.locator('.supProjectPickerWrap')).toHaveCount(1);
  await alias.getByRole('button', {name: 'Chọn dự án'}).click();
  await picker.getByRole('searchbox').fill('WEB-MAP-MX9OGXSU');
  await picker.getByRole('option', {name: /WEB-MAP-MX9OGXSU/}).click();
  const surveyHash = '#/pm/projects/' + surveyProject + '/surveys';
  const survey = main.locator('.pmSurvey[data-route-ready="true"]');
  await expect(page).toHaveURL(new RegExp(surveyHash + '\\?tab=plans&q=a927$'));
  await expect(survey.getByLabel('Tìm kiếm khảo sát')).toHaveValue('a927');
  await checkContentRightEdge(survey, '.rgKpiCard, [role="tab"], .pmSurveyTableScroll, .pmSurveyResetBtn');
  await page.screenshot({path: testInfo.outputPath('1280-after-alias-project.png')});

  await nav.getByRole('link', {name: 'Tổng quan', exact: true}).click();
  const dashboard = main.locator('.pmDashboard[data-route-ready="true"]');
  await expect(dashboard.getByRole('heading', {name: 'Tổng quan Quản lý dự án'})).toBeVisible();
  await expect(nav.getByRole('link', {name: 'Tổng quan', exact: true})).toHaveAttribute('aria-current', 'page');
  await checkContentRightEdge(dashboard, '.rgKpiCard, .pmDashToolbarRight');
  await page.screenshot({path: testInfo.outputPath('1280-after-dashboard-nav.png')});
  const projectRows = dashboard.locator('.pmDashRow');
  await expect(projectRows.first()).toBeVisible();
  const metricOverflow = await projectRows.evaluateAll(rows => rows.flatMap(row => {
    const rowBounds = row.getBoundingClientRect();
    return [...row.querySelectorAll('.pmDashMetricCell')].flatMap(cell => {
      const cellBounds = cell.getBoundingClientRect();
      return [...cell.children].filter(child => {
        const content = document.createRange();
        content.selectNodeContents(child);
        const childRight = Math.max(child.getBoundingClientRect().right, content.getBoundingClientRect().right);
        return childRight > Math.min(cellBounds.right, rowBounds.right) + 1;
      }).map(child => child.textContent?.trim());
    });
  }));
  expect(metricOverflow).toEqual([]);

  await nav.getByRole('link', {name: 'Danh sách dự án', exact: true}).click();
  const projectSearch = dashboard.getByLabel('Tìm dự án');
  await projectSearch.fill('WEB-MAP-MX9OGXSU');
  await dashboard.getByRole('button', {name: 'Xem dạng lưới thẻ'}).click();
  const card = dashboard.locator('.pmDashCard').filter({hasText: 'WEB-MAP-MX9OGXSU'});
  await expect(card).toHaveCount(1);
  await checkContentRightEdge(dashboard, '.pmDashSearch, .pmDashCard');
  await page.screenshot({path: testInfo.outputPath('1280-after-project-filter.png')});

  await card.getByRole('heading').getByRole('link').click();
  const detail = main.locator('.pmProjectDetail[data-route-ready="true"]');
  await expect(detail.getByRole('heading', {level: 1})).toContainText('WEB-MAP-MX9OGXSU');
  await checkContentRightEdge(detail, 'header, [role="tab"], .panel');
  const factOverflow = await detail.locator('.pmDetailSide .pmDetailCard').evaluateAll(cards => cards.flatMap(panel => {
    const insetRight = panel.getBoundingClientRect().right - parseFloat(getComputedStyle(panel).paddingRight);
    return Array.from(panel.querySelectorAll('dt, dd, dd button')).filter(fact =>
      fact.getBoundingClientRect().right > insetRight + 1,
    ).map(fact => fact.textContent?.trim());
  }));
  expect(factOverflow).toEqual([]);
  await page.screenshot({path: testInfo.outputPath('1280-after-project-detail.png')});

  const alignmentNav = nav.getByRole('link', {name: 'Hình học tuyến', exact: true});
  await alignmentNav.click();
  await expect(alignmentNav).toHaveAttribute('aria-current', 'page');
  await expect(page).toHaveURL(new RegExp('/' + surveyProject + '/alignment$'));
  const alignment = main.locator('[data-route-ready="true"]');
  await expect(alignment.first()).toBeVisible();
  await checkContentRightEdge(alignment.first(), 'header, [role="tab"], .panel');
  await page.screenshot({path: testInfo.outputPath('1280-after-alignment-nav.png')});

  await nav.getByRole('link', {name: 'Khảo sát', exact: true}).click();
  await survey.getByRole('tab', {name: /Kế hoạch khảo sát/}).click();
  await survey.getByLabel('Tìm kiếm khảo sát').fill('a927');
  const planLink = survey.getByRole('link', {name: 'Chi tiết'});
  await planLink.click();
  const planDetail = main.locator('.pmSurveyDetail');
  await expect(planDetail.getByRole('heading', {name: 'Thông tin kế hoạch'})).toBeVisible();
  await page.reload();
  await expect(planDetail.getByRole('heading', {name: 'Thông tin kế hoạch'})).toBeVisible();
  await page.goBack();
  await expect(survey.getByLabel('Tìm kiếm khảo sát')).toHaveValue('a927');
  await expect(planLink).toBeFocused();
  await page.screenshot({path: testInfo.outputPath('1280-after-back-to-plan-list.png')});
  await page.goForward();
  await expect(planDetail.getByRole('heading', {name: 'Thông tin kế hoạch'})).toBeVisible();

  await nav.getByRole('button', {name: /Dự án đang chọn/}).click();
  await picker.getByRole('searchbox').fill('DKD');
  await picker.getByRole('option', {name: /DKD/}).click();
  await expect(page).toHaveURL(new RegExp('/' + reportProject + '/surveys$'));
  await expect(survey.getByLabel('Tìm kiếm khảo sát')).toHaveValue('');
  const reportsNav = nav.getByRole('link', {name: 'Báo cáo', exact: true});
  await reportsNav.click();
  const reports = main.locator('.pmReports[data-route-ready="true"]');
  const comparison = main.getByRole('tab', {name: 'Đối chiếu'});
  await comparison.click();
  await expect(reports.getByRole('button', {name: 'Dòng thời gian'})).toHaveAttribute('aria-pressed', 'true');
  await checkContentRightEdge(reports, '.pmReportsFilterBar, .pmReportsTableWrap, [role="tab"]');
  await page.screenshot({path: testInfo.outputPath('1280-after-report-comparison.png')});

  expect(validReads.has(projectPath + '/' + surveyProject + '/work-package')).toBe(true);
  expect(validReads.has(projectPath + '/' + surveyProject + '/survey-plans')).toBe(true);
  expect(validReads.has(projectPath + '/' + reportProject + '/reports/timeline')).toBe(true);
  expect(errors).toEqual([]);
  expect(failedRequests).toEqual([]);
});
