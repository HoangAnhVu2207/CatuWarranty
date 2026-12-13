import {expect, test, type Page} from '@playwright/test';
import {openSupervisor, supOrigin} from '../tools/test-profile.mjs';

const PROJECT = '72f84201-c001-4000-8000-000000000001';
const EXACT_BADGE = 'Hình học minh họa · Hệ tọa độ chưa xác thực';

const VIEWPORTS = [
  {name: '1920x1080', width: 1920, height: 1080},
  {name: '1440x900', width: 1440, height: 900},
  {name: '375x812', width: 375, height: 812},
] as const;

async function openReportsSummary(page: Page, viewport: {width: number; height: number} = VIEWPORTS[1]) {
  await page.setViewportSize(viewport);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await openSupervisor(page);
  await page.goto(`${supOrigin}/#/${PROJECT}/reports`);
  await expect(page.locator('.reportRouteMapCol')).toBeVisible({timeout: 15000});
}

test.describe('Task 3 — Báo cáo Tổng hợp: nhãn hình học minh họa (Docker thật)', () => {
  for (const vp of VIEWPORTS) {
    test(`Docker thật hiển thị chính xác nhãn minh họa, không che điều khiển bản đồ (${vp.name})`, async ({page}) => {
      await openReportsSummary(page, vp);
      const mapCol = page.locator('.reportRouteMapCol');
      const map = mapCol.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
      await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});

      const badge = mapCol.locator('[data-report-illustrative-badge="true"]');
      await expect(badge).toBeVisible();
      await expect(badge).toHaveText(EXACT_BADGE);
      await expect(mapCol).toHaveAttribute('data-report-geometry-mode', 'illustrative');

      // Kiểm tra không tràn ngang và nhãn không đè toolbar/canvas
      const layout = await page.evaluate(() => {
        const badgeEl = document.querySelector<HTMLElement>('[data-report-illustrative-badge="true"]');
        const toolbarEl = document.querySelector<HTMLElement>('.reportRouteMapCol .routeMapToolbar');
        const canvasEl = document.querySelector<HTMLElement>('.reportRouteMapCol .routeMapCanvasWrap');
        const overlap = (a: HTMLElement | null, b: HTMLElement | null) => {
          if (!a || !b) return 0;
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          const ow = Math.max(0, Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left));
          const oh = Math.max(0, Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top));
          return Math.min(ow, oh);
        };
        return {
          overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          toolbarOverlap: overlap(badgeEl, toolbarEl),
          canvasOverlap: overlap(badgeEl, canvasEl),
          badgeClipped: badgeEl ? (badgeEl.scrollHeight > badgeEl.clientHeight + 2 && getComputedStyle(badgeEl).overflowY === 'hidden') : false,
        };
      });
      expect(layout.overflow).toBe(0);
      expect(layout.toolbarOverlap).toBeLessThanOrEqual(1);
      expect(layout.canvasOverlap).toBeLessThanOrEqual(1);
      expect(layout.badgeClipped).toBe(false);

      // Chuyển Vệ tinh và Góc nhìn 180° vẫn giữ nhãn rõ và không che
      await mapCol.getByRole('button', {name: 'Vệ tinh'}).click();
      await expect(badge).toBeVisible();
      await mapCol.getByRole('button', {name: /Góc nhìn 180°/}).click();
      await expect(badge).toBeVisible();
    });
  }
});

test.describe('Task 3 — GET mô phỏng cùng project (legacy / approved / conflict / delayed summary)', () => {
  for (const scenario of [
    {name: 'Legacy WGS84 (crsStatus=null, sampleOnly=false) không hiện nhãn minh họa', crsStatus: null, sampleOnly: false},
    {name: 'Verified WGS84 (crsStatus=APPROVED, sampleOnly=false) không hiện nhãn minh họa', crsStatus: 'APPROVED', sampleOnly: false},
  ]) {
    test(scenario.name, async ({page}) => {
      await page.route(`**/api/v1/projects/${PROJECT}/road-sections/**/versions/**/geometry`, async route => {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({response: res, json: {...body, sampleOnly: scenario.sampleOnly, crsStatus: scenario.crsStatus}});
      });
      await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, async route => {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({
          response: res,
          json: {
            ...body,
            route: body.route ? {...body.route, sampleOnly: scenario.sampleOnly, crsStatus: scenario.crsStatus} : body.route,
          },
        });
      });

      await openReportsSummary(page, VIEWPORTS[1]);
      const mapCol = page.locator('.reportRouteMapCol');
      await expect(mapCol.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveAttribute('data-ready', 'true', {timeout: 20000});
      await expect(mapCol.locator('[data-report-illustrative-badge="true"]')).toHaveCount(0);
      await expect(mapCol).toHaveAttribute('data-report-geometry-mode', 'standard');
    });
  }

  test('Gói hợp lệ về danh tính nhưng xung đột sample/CRS với canonical bật nhãn minh họa', async ({page}) => {
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/**/versions/**/geometry`, async route => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({response: res, json: {...body, sampleOnly: false, crsStatus: 'APPROVED'}});
    });
    await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, async route => {
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({
        response: res,
        json: {
          ...body,
          route: body.route ? {...body.route, sampleOnly: true, crsStatus: 'CANDIDATE'} : body.route,
        },
      });
    });

    await openReportsSummary(page, VIEWPORTS[1]);
    const mapCol = page.locator('.reportRouteMapCol');
    await expect(mapCol.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    const badge = mapCol.locator('[data-report-illustrative-badge="true"]');
    await expect(badge).toBeVisible();
    await expect(badge).toHaveText(EXACT_BADGE);
  });

  test('Summary trễ không remount map, không phát thêm request hình học và không đẩy điều khiển > 2px', async ({page}) => {
    let summaryResolved = false;
    let extraGeomRequestsAfterSummary = 0;

    page.on('request', req => {
      if (!summaryResolved) return;
      const pathname = new URL(req.url()).pathname;
      if (/\/(road-geometry-submission|road-geometry-drafts|geometry|geometry-package|segment-sets)/.test(pathname)) {
        extraGeomRequestsAfterSummary += 1;
      }
    });

    await page.route(`**/api/v1/projects/${PROJECT}/reports/summary*`, async route => {
      const res = await route.fetch();
      await new Promise(resolve => setTimeout(resolve, 1200));
      summaryResolved = true;
      await route.fulfill({response: res});
    });

    await openReportsSummary(page, VIEWPORTS[1]);
    const mapCol = page.locator('.reportRouteMapCol');
    const map = mapCol.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
    await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    await expect(mapCol.locator('[data-report-illustrative-badge="true"]')).toHaveText(EXACT_BADGE);

    // Chụp tọa độ điều khiển và node canvas trước khi summary về
    const before = await page.evaluate(() => {
      const canvas = document.querySelector('.reportRouteMapCol .routeDrawing canvas');
      (window as unknown as {__task3Canvas?: Element | null}).__task3Canvas = canvas;
      const buttons = Array.from(document.querySelectorAll<HTMLElement>('.reportRouteMapCol .routeMapToolbar button'));
      return buttons.map(b => {
        const r = b.getBoundingClientRect();
        return {label: b.textContent?.trim() ?? '', top: r.top, left: r.left};
      });
    });

    await expect(page.locator('.reportSecondaryCol')).toHaveAttribute('data-summary-status', 'ready', {timeout: 15000});
    await page.waitForTimeout(200);

    const after = await page.evaluate(() => {
      const canvas = document.querySelector('.reportRouteMapCol .routeDrawing canvas');
      const buttons = Array.from(document.querySelectorAll<HTMLElement>('.reportRouteMapCol .routeMapToolbar button'));
      return {
        sameCanvas: canvas === (window as unknown as {__task3Canvas?: Element | null}).__task3Canvas,
        buttons: buttons.map(b => {
          const r = b.getBoundingClientRect();
          return {label: b.textContent?.trim() ?? '', top: r.top, left: r.left};
        }),
      };
    });

    expect(after.sameCanvas).toBe(true);
    expect(extraGeomRequestsAfterSummary).toBe(0);
    expect(after.buttons).toHaveLength(before.length);
    for (let i = 0; i < before.length; i++) {
      expect(Math.abs(after.buttons[i].top - before[i].top)).toBeLessThanOrEqual(2);
      expect(Math.abs(after.buttons[i].left - before[i].left)).toBeLessThanOrEqual(2);
    }
  });

  for (const vp of VIEWPORTS) {
    test(`Delayed geometry-package (xung đột) + delayed summary độc lập: không mount canvas sớm, giữ focus zoom và drift <= 2px (${vp.name})`, async ({page}) => {
      let releasePacket!: () => void;
      const packetGate = new Promise<void>(resolve => { releasePacket = resolve; });
      let releaseSummary!: () => void;
      const summaryGate = new Promise<void>(resolve => { releaseSummary = resolve; });
      let packetRequested = false;
      let summaryResolved = false;
      let extraGeomRequestsAfterSummary = 0;

      page.on('request', req => {
        if (!summaryResolved) return;
        const pathname = new URL(req.url()).pathname;
        if (/\/(road-geometry-submission|road-geometry-drafts|geometry|geometry-package|segment-sets)/.test(pathname)) {
          extraGeomRequestsAfterSummary += 1;
        }
      });

      await page.route(`**/api/v1/projects/${PROJECT}/road-sections/**/versions/**/geometry`, async route => {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({response: res, json: {...body, sampleOnly: false, crsStatus: 'APPROVED'}});
      });
      await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, async route => {
        packetRequested = true;
        const res = await route.fetch();
        const body = await res.json();
        await packetGate;
        await route.fulfill({
          response: res,
          json: {
            ...body,
            route: body.route ? {...body.route, sampleOnly: true, crsStatus: 'CANDIDATE'} : body.route,
          },
        });
      });
      await page.route(`**/api/v1/projects/${PROJECT}/reports/summary*`, async route => {
        const res = await route.fetch();
        await summaryGate;
        summaryResolved = true;
        await route.fulfill({response: res});
      });

      await openReportsSummary(page, vp);
      const mapCol = page.locator('.reportRouteMapCol');
      // Trong khi geometry-package còn chờ: không mount canvas dễ tách, hiện 1 trạng thái tải ngắn
      await expect.poll(() => packetRequested).toBe(true);
      await expect(mapCol).toHaveAttribute('data-report-geometry-mode', 'loading');
      await expect(mapCol.getByText('Đang tải dữ liệu tuyến và đoạn…')).toBeVisible();
      await expect(mapCol.locator('canvas')).toHaveCount(0);

      // Mở gói đoạn -> bản đồ mount một lần duy nhất kèm nhãn minh họa ngay trong cùng lượt render
      releasePacket();
      const map = mapCol.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
      await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
      await expect(mapCol).toHaveAttribute('data-report-geometry-mode', 'illustrative');
      await expect(mapCol.locator('[data-report-illustrative-badge="true"]')).toHaveText(EXACT_BADGE);

      // Zoom thật sau khi bản đồ sẵn sàng và giữ focus
      const zoomIn = mapCol.locator('.maplibregl-ctrl-zoom-in');
      await zoomIn.click();
      await expect(zoomIn).toBeFocused();

      const before = await page.evaluate(() => {
        const canvas = document.querySelector('.reportRouteMapCol .routeDrawing canvas');
        (window as unknown as {__task3DelayedCanvas?: Element | null}).__task3DelayedCanvas = canvas;
        const controls = Array.from(document.querySelectorAll<HTMLElement>('.reportRouteMapCol .routeMapToolbar button, .reportRouteMapCol .maplibregl-ctrl-zoom-in'));
        return controls.map(el => {
          const r = el.getBoundingClientRect();
          return {top: r.top, left: r.left};
        });
      });

      // Mở summary -> kiểm tra cùng canvas, giữ focus, 0 request thừa và drift <= 2px
      releaseSummary();
      await expect(page.locator('.reportSecondaryCol')).toHaveAttribute('data-summary-status', 'ready', {timeout: 15000});
      await page.waitForTimeout(200);
      await expect(zoomIn).toBeFocused();

      const after = await page.evaluate(() => {
        const canvas = document.querySelector('.reportRouteMapCol .routeDrawing canvas');
        const controls = Array.from(document.querySelectorAll<HTMLElement>('.reportRouteMapCol .routeMapToolbar button, .reportRouteMapCol .maplibregl-ctrl-zoom-in'));
        return {
          sameCanvas: canvas === (window as unknown as {__task3DelayedCanvas?: Element | null}).__task3DelayedCanvas,
          controls: controls.map(el => {
            const r = el.getBoundingClientRect();
            return {top: r.top, left: r.left};
          }),
        };
      });

      expect(after.sameCanvas).toBe(true);
      expect(extraGeomRequestsAfterSummary).toBe(0);
      expect(after.controls).toHaveLength(before.length);
      for (let i = 0; i < before.length; i++) {
        expect(Math.abs(after.controls[i].top - before[i].top)).toBeLessThanOrEqual(2);
        expect(Math.abs(after.controls[i].left - before[i].left)).toBeLessThanOrEqual(2);
      }
    });
  }

  for (const status of [403, 503] as const) {
    test(`Optional geometry-package ${status} giữ nguyên bản đồ canonical và không báo sai quyền`, async ({page}) => {
      await page.route(`**/api/v1/projects/${PROJECT}/road-sections/**/versions/**/geometry`, async route => {
        const res = await route.fetch();
        const body = await res.json();
        await route.fulfill({response: res, json: {...body, sampleOnly: false, crsStatus: null}});
      });
      await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, route =>
        route.fulfill({status, json: {code: status === 403 ? 'access_forbidden' : 'service_unavailable'}}));

      await openReportsSummary(page, VIEWPORTS[1]);
      const mapCol = page.locator('.reportRouteMapCol');
      const map = mapCol.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
      await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
      await expect(map).toHaveAttribute('data-centerline-count', '1');
      await expect(mapCol).toHaveAttribute('data-report-geometry-mode', 'standard');
      await expect(mapCol.locator('[data-report-illustrative-badge="true"]')).toHaveCount(0);
      await expect(mapCol.getByText(/chưa được cấp quyền|không có quyền/i)).toHaveCount(0);
    });
  }
});
