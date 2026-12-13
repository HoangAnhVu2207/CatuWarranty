import {expect, test, type Page} from '@playwright/test';
import {observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const BASE = 'http://127.0.0.1:4177';

async function getDockerProjects(page: Page): Promise<{reportsId: string; geometryId: string}> {
  await openSupervisor(page);
  const res = await page.evaluate(async () => {
    const r = await fetch('/api/v1/projects', {credentials: 'same-origin'});
    const data = await r.json();
    const list: Array<{projectId?: string; id?: string; name?: string; code?: string}> = Array.isArray(data) ? data : (data.items ?? []);
    const getId = (p?: {projectId?: string; id?: string}) => p?.projectId ?? p?.id ?? '';
    const kenhDong = list.find(p => /Duong Kenh Dong|DKD/i.test(`${p.name ?? ''} ${p.code ?? ''}`) && !/WGS84/i.test(`${p.name ?? ''} ${p.code ?? ''}`));
    const wgs84 = list.find(p => /WEB-MAP-MX9OGXSU|WGS84/i.test(`${p.name ?? ''} ${p.code ?? ''}`));
    return {
      reportsId: getId(kenhDong) || getId(list[0]),
      geometryId: getId(wgs84) || getId(list[0]),
    };
  });
  expect(res.reportsId, 'Must resolve Kenh Dong project ID for Reports').toBeTruthy();
  expect(res.geometryId, 'Must resolve WEB-MAP-MX9OGXSU project ID for Geometry').toBeTruthy();
  return res;
}

async function measureButtonContrast(page: Page, selector: string): Promise<number> {
  return page.evaluate(sel => {
    const el = document.querySelector<HTMLElement>(sel);
    if (!el) return 0;
    const parseRgb = (cssColor: string): [number, number, number] => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = cssColor;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b];
    };
    const lum = ([r, g, b]: [number, number, number]) => {
      const f = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const style = getComputedStyle(el);
    const l1 = lum(parseRgb(style.color));
    const l2 = lum(parseRgb(style.backgroundColor));
    return Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
  }, selector);
}

async function scrollBelowStickyHeader(page: Page, locator: ReturnType<Page['locator']>) {
  await locator.evaluate(el => {
    const bar = document.querySelector<HTMLElement>('.supAccountBar');
    const safeTop = bar ? Math.ceil(bar.getBoundingClientRect().bottom) + 16 : 80;
    const rect = el.getBoundingClientRect();
    if (rect.top < safeTop || rect.bottom > window.innerHeight - 16) {
      window.scrollTo({top: Math.max(0, window.scrollY + rect.top - safeTop), behavior: 'instant' as ScrollBehavior});
    }
  });
  await page.waitForTimeout(80);
}

async function measureMapGeometry(page: Page, minBtnHeight: number) {
  return page.evaluate(minH => {
    const mapRoot = document.querySelector<HTMLElement>('.routeMap')!;
    const toolbar = mapRoot.querySelector<HTMLElement>('.routeMapToolbar');
    const canvasWrap = mapRoot.querySelector<HTMLElement>('.routeMapCanvasWrap')!;
    const drawing = mapRoot.querySelector<HTMLElement>('.routeDrawing')!;
    const toolbarButtons = Array.from(mapRoot.querySelectorAll<HTMLElement>('.routeMapToolbar button'));
    const zoomIn = mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-zoom-in');
    const zoomOut = mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-zoom-out');
    const attrib = mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-attrib-button');
    const allControls = [...toolbarButtons, zoomIn, zoomOut, attrib].filter((el): el is HTMLElement => Boolean(el && el.offsetWidth > 0 && el.offsetHeight > 0));

    let maxOverlapArea = 0;
    const overlaps: Array<{a: string; b: string; w: number; h: number}> = [];
    for (let i = 0; i < allControls.length; i++) {
      const ra = allControls[i].getBoundingClientRect();
      for (let j = i + 1; j < allControls.length; j++) {
        const rb = allControls[j].getBoundingClientRect();
        const ow = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const oh = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (ow > 0.5 && oh > 0.5) {
          maxOverlapArea = Math.max(maxOverlapArea, ow * oh);
          overlaps.push({
            a: allControls[i].getAttribute('aria-label') || allControls[i].textContent?.trim() || 'ctrl',
            b: allControls[j].getAttribute('aria-label') || allControls[j].textContent?.trim() || 'ctrl',
            w: Number(ow.toFixed(2)),
            h: Number(oh.toFixed(2)),
          });
        }
      }
    }

    const toolbarBtnHeights = toolbarButtons.map(b => ({
      label: b.textContent?.trim() ?? '',
      h: Number(b.getBoundingClientRect().height.toFixed(2)),
      w: Number(b.getBoundingClientRect().width.toFixed(2)),
      clipped: b.scrollHeight > b.clientHeight + 2 && getComputedStyle(b).overflowY === 'hidden',
    }));

    const zoomInRect = zoomIn?.getBoundingClientRect();
    const zoomOutRect = zoomOut?.getBoundingClientRect();

    return {
      pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      mapOverflow: Math.max(0, mapRoot.scrollWidth - mapRoot.clientWidth),
      toolbarHeight: toolbar ? Number(toolbar.getBoundingClientRect().height.toFixed(2)) : 0,
      canvasHeight: Number(drawing.getBoundingClientRect().height.toFixed(2)),
      toolbarAboveCanvas: toolbar ? toolbar.getBoundingClientRect().bottom <= canvasWrap.getBoundingClientRect().top + 1 : false,
      maxOverlapArea,
      overlaps,
      toolbarBtnHeights,
      minToolbarBtnH: toolbarBtnHeights.length ? Math.min(...toolbarBtnHeights.map(b => b.h)) : 0,
      minExpectedH: minH,
      zoomInSize: zoomInRect ? [Math.round(zoomInRect.width), Math.round(zoomInRect.height)] : [0, 0],
      zoomOutSize: zoomOutRect ? [Math.round(zoomOutRect.width), Math.round(zoomOutRect.height)] : [0, 0],
      anyClipped: toolbarBtnHeights.some(b => b.clipped),
    };
  }, minBtnHeight);
}

async function verifyMultiPointZoomClick(page: Page, section: string) {
  const drawing = page.locator('.routeDrawing').first();
  const zoomOut = page.locator('.routeMap .maplibregl-ctrl-zoom-out').first();
  const zoomIn = page.locator('.routeMap .maplibregl-ctrl-zoom-in').first();
  const btn180 = page.locator('.routeMapToolbar').getByRole('button', {name: 'Góc nhìn 180°'});

  await scrollBelowStickyHeader(page, zoomOut);

  // Verify 5 points on zoom-out (center, left+6, right-6, top+6, bottom-6) all hit zoom-out (never 180°!)
  const hitCheck = await zoomOut.evaluate(el => {
    const r = el.getBoundingClientRect();
    const pts = [
      {name: 'center', x: r.left + r.width / 2, y: r.top + r.height / 2},
      {name: 'left+6', x: r.left + 6, y: r.top + r.height / 2},
      {name: 'right-6', x: r.right - 6, y: r.top + r.height / 2},
      {name: 'top+6', x: r.left + r.width / 2, y: r.top + 6},
      {name: 'bottom-6', x: r.left + r.width / 2, y: r.bottom - 6},
    ];
    return pts.map(p => {
      const hit = document.elementFromPoint(p.x, p.y);
      return {
        name: p.name,
        hitsTarget: Boolean(hit && (hit === el || el.contains(hit))),
        hitClass: hit?.className ?? '',
      };
    });
  });
  for (const pt of hitCheck) {
    expect(pt.hitsTarget, `${section}: zoom-out ${pt.name} must hit zoom-out, not ${pt.hitClass}`).toBe(true);
  }

  // Real click at left+6px of Thu nhỏ bản đồ (exact failure point from baseline!)
  const urlBefore = page.url();
  const segBefore = await drawing.getAttribute('data-segment');
  const zoomBefore = Number(await drawing.getAttribute('data-zoom'));
  const scrollBefore = await page.evaluate(() => window.scrollY);
  const outBox = (await zoomOut.boundingBox())!;
  await page.mouse.click(outBox.x + 6, outBox.y + outBox.height / 2);
  await expect.poll(async () => Number(await drawing.getAttribute('data-zoom')), {timeout: 5000}).toBeLessThan(zoomBefore);

  const zoomAfterOut = Number(await drawing.getAttribute('data-zoom'));
  expect(zoomAfterOut, `${section}: Thu nhỏ bản đồ must decrease zoom`).toBeLessThan(zoomBefore);
  await expect(btn180).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.routeMap180Hud')).toHaveCount(0);
  expect(page.url()).toBe(urlBefore);
  expect(await drawing.getAttribute('data-segment')).toBe(segBefore);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');

  // Real click at center of Phóng to bản đồ -> zoom increases back
  const inBox = (await zoomIn.boundingBox())!;
  await page.mouse.click(inBox.x + inBox.width / 2, inBox.y + inBox.height / 2);
  await expect.poll(async () => Number(await drawing.getAttribute('data-zoom')), {timeout: 5000}).toBeGreaterThan(zoomAfterOut);
  await expect(btn180).toHaveAttribute('aria-pressed', 'false');
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');

  return {zoomBefore, zoomAfterOut, zoomAfterIn: Number(await drawing.getAttribute('data-zoom'))};
}

test.describe('Task 3.2-A — RouteMap toolbar phía trên canvas, nhãn Q2, hit target & chống chồng 390/1280/1440', () => {
  test('3.2-A1 [Docker thật] — 390×844 Reports (Kênh Đông) & Tuyến (WEB-MAP-MX9OGXSU): 0px chồng, nút >=44px, tương phản >=4.5:1 & click biên trái 6px zoom-out', async ({page}, info) => {
    await page.setViewportSize({width: 390, height: 844});
    const {reportsId, geometryId} = await getDockerProjects(page);
    const errors = observeUnexpectedErrors(page);

    for (const target of [
      {name: 'reports', hash: `#/${reportsId}/reports`},
      {name: 'geometry', hash: `#/${geometryId}/geometry`},
    ]) {
      await page.goto(`${BASE}/${target.hash}`, {waitUntil: 'domcontentloaded'});
      const toolbar = page.locator('.routeMapToolbar').first();
      await expect(toolbar).toBeVisible({timeout: 15000});

      // Measure height BEFORE ready (toolbar already rendered in reserved slot)
      const beforeReady = await page.evaluate(() => {
        const t = document.querySelector<HTMLElement>('.routeMapToolbar');
        const d = document.querySelector<HTMLElement>('.routeDrawing');
        return {
          ready: d?.getAttribute('data-ready'),
          toolbarH: t ? Math.round(t.getBoundingClientRect().height) : 0,
          canvasH: d ? Math.round(d.getBoundingClientRect().height) : 0,
          scrollY: window.scrollY,
        };
      });

      await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      const afterReady = await page.evaluate(() => {
        const t = document.querySelector<HTMLElement>('.routeMapToolbar');
        const d = document.querySelector<HTMLElement>('.routeDrawing');
        return {
          toolbarH: t ? Math.round(t.getBoundingClientRect().height) : 0,
          canvasH: d ? Math.round(d.getBoundingClientRect().height) : 0,
          scrollY: window.scrollY,
        };
      });
      expect(Math.abs(afterReady.toolbarH - beforeReady.toolbarH), `${target.name} 390: toolbar height stable across ready`).toBeLessThanOrEqual(2);
      expect(Math.abs(afterReady.canvasH - beforeReady.canvasH), `${target.name} 390: canvas height stable across ready`).toBeLessThanOrEqual(2);
      expect(Math.abs(afterReady.scrollY - beforeReady.scrollY), `${target.name} 390: scrollY stable across ready`).toBeLessThanOrEqual(1);

      // Q2 labels & aria-describedby check
      await expect(toolbar.getByRole('button', {name: 'Bản đồ nền'})).toHaveAttribute('aria-pressed', 'true');
      await expect(toolbar.getByRole('button', {name: 'Vệ tinh'})).toHaveAttribute('aria-pressed', 'false');
      const btn180 = toolbar.getByRole('button', {name: 'Góc nhìn 180°'});
      await expect(btn180).toBeVisible();
      const descText = await btn180.evaluate(el => {
        const id = el.getAttribute('aria-describedby');
        return id ? document.getElementById(id)?.textContent?.trim() ?? '' : '';
      });
      expect(descText).toContain('90°');

      // Geometry & hit-target check (>= 44px on 390, 0 overlap)
      const geom = await measureMapGeometry(page, 44);
      console.log(`[3.2-A1][390][${target.name}]`, JSON.stringify({beforeReady, afterReady, geom}));
      expect(geom.pageOverflow, `${target.name} 390: 0 page overflow`).toBeLessThanOrEqual(1);
      expect(geom.mapOverflow, `${target.name} 390: 0 map overflow`).toBeLessThanOrEqual(1);
      expect(geom.toolbarAboveCanvas, `${target.name} 390: toolbar must sit above canvas`).toBe(true);
      expect(geom.maxOverlapArea, `${target.name} 390: 0 overlap`).toBe(0);
      expect(geom.minToolbarBtnH, `${target.name} 390: toolbar buttons >= 44px`).toBeGreaterThanOrEqual(44);
      expect(geom.zoomInSize).toEqual([44, 44]);
      expect(geom.zoomOutSize).toEqual([44, 44]);
      expect(geom.anyClipped).toBe(false);

      // Real multi-point click on zoom-out (left+6px) & zoom-in
      const zoomRes = await verifyMultiPointZoomClick(page, `${target.name}-390`);
      console.log(`[3.2-A1][390][${target.name}][zoom]`, JSON.stringify(zoomRes));

      await page.screenshot({path: info.outputPath(`routemap-32a-390-${target.name}-after-zoom.png`)});

      // Basemap switch keeps focus, 0px scroll jump & contrast >= 4.5:1 (Light + Dark)
      const lightVecContrast = await measureButtonContrast(page, '.routeMapLayerSwitch button[aria-pressed="true"]');
      expect(lightVecContrast, `${target.name} 390 light Bản đồ nền contrast >= 4.5`).toBeGreaterThanOrEqual(4.5);

      const satBtn = toolbar.getByRole('button', {name: 'Vệ tinh'});
      await scrollBelowStickyHeader(page, satBtn);
      const yBeforeSat = await page.evaluate(() => window.scrollY);
      await satBtn.click();
      await expect(satBtn).toHaveAttribute('aria-pressed', 'true');
      const lightSatContrast = await measureButtonContrast(page, '.routeMapLayerSwitch button[aria-pressed="true"]');
      expect(lightSatContrast, `${target.name} 390 light Vệ tinh contrast >= 4.5`).toBeGreaterThanOrEqual(4.5);
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - yBeforeSat)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Vệ tinh');

      // Check Dark theme contrast >= 4.5:1
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      const darkSatContrast = await measureButtonContrast(page, '.routeMapLayerSwitch button[aria-pressed="true"]');
      expect(darkSatContrast, `${target.name} 390 dark Vệ tinh contrast >= 4.5`).toBeGreaterThanOrEqual(4.5);
      await toolbar.getByRole('button', {name: 'Bản đồ nền'}).click();
      await expect(toolbar.getByRole('button', {name: 'Bản đồ nền'})).toHaveAttribute('aria-pressed', 'true');
      const darkVecContrast = await measureButtonContrast(page, '.routeMapLayerSwitch button[aria-pressed="true"]');
      expect(darkVecContrast, `${target.name} 390 dark Bản đồ nền contrast >= 4.5`).toBeGreaterThanOrEqual(4.5);
      await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
      console.log(`[3.2-A1][390][${target.name}][contrast]`, JSON.stringify({lightVecContrast, lightSatContrast, darkSatContrast, darkVecContrast}));
    }

    expect(errors).toEqual([]);
  });

  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    test(`3.2-A2 [Docker thật] — ${vp.tag} Reports (Kênh Đông) & Tuyến (WEB-MAP-MX9OGXSU, sidebar mở/thu gọn): 0px chồng, nút >=40px, thứ tự Tab trước zoom & đúng chiều zoom`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      const {reportsId, geometryId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);

      for (const target of [
        {name: 'reports', hash: `#/${reportsId}/reports`},
        {name: 'geometry', hash: `#/${geometryId}/geometry`},
      ]) {
        await page.goto(`${BASE}/${target.hash}`, {waitUntil: 'domcontentloaded'});
        await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});

        // Verify DOM/Tab order: toolbar buttons precede canvas & zoom-in
        const tabOrderOk = await page.evaluate(() => {
          const toolbarBtn = document.querySelector<HTMLElement>('.routeMapToolbar button');
          const zoomIn = document.querySelector<HTMLElement>('.routeMap .maplibregl-ctrl-zoom-in');
          if (!toolbarBtn || !zoomIn) return false;
          return Boolean(toolbarBtn.compareDocumentPosition(zoomIn) & Node.DOCUMENT_POSITION_FOLLOWING);
        });
        expect(tabOrderOk, `${vp.tag} ${target.name}: toolbar must precede zoom in DOM/Tab order`).toBe(true);

        const geom = await measureMapGeometry(page, 40);
        expect(geom.pageOverflow).toBeLessThanOrEqual(1);
        expect(geom.mapOverflow).toBeLessThanOrEqual(1);
        expect(geom.toolbarAboveCanvas).toBe(true);
        expect(geom.maxOverlapArea).toBe(0);
        expect(geom.minToolbarBtnH).toBeGreaterThanOrEqual(40);
        expect(geom.zoomInSize).toEqual([44, 44]);
        expect(geom.zoomOutSize).toEqual([44, 44]);
        expect(geom.anyClipped).toBe(false);

        await verifyMultiPointZoomClick(page, `${target.name}-${vp.tag}`);
        await page.screenshot({path: info.outputPath(`routemap-32a-${vp.tag}-${target.name}-expanded.png`)});

        // At 1280, also test collapsed sidebar & verify 0 overlap
        if (vp.w === 1280) {
          const collapseBtn = page.getByRole('button', {name: /Thu gọn thanh điều hướng/i});
          if (await collapseBtn.isVisible()) {
            await collapseBtn.click();
            await page.waitForTimeout(180);
            const geomCollapsed = await measureMapGeometry(page, 40);
            expect(geomCollapsed.pageOverflow).toBeLessThanOrEqual(1);
            expect(geomCollapsed.maxOverlapArea).toBe(0);
            expect(geomCollapsed.minToolbarBtnH).toBeGreaterThanOrEqual(40);
            await page.screenshot({path: info.outputPath(`routemap-32a-1280-${target.name}-collapsed.png`)});
            await page.getByRole('button', {name: /Mở thanh điều hướng/i}).click();
            await page.waitForTimeout(150);
          }
        }
      }

      expect(errors).toEqual([]);
    });
  }

  test('3.2-A3 [Fixture Lazy Engine + Style hold] — Đo 0px dịch chuyển lazy→pending→ready ở 7 độ rộng (390/580/581/1120/1121/1280/1440) + Back/F5', async ({page}) => {
    await page.setViewportSize({width: 1280, height: 800});
    const {reportsId, geometryId} = await getDockerProjects(page);
    const errors = observeUnexpectedErrors(page);

    const widths = [
      {w: 390, h: 844},
      {w: 580, h: 844},
      {w: 581, h: 844},
      {w: 1120, h: 844},
      {w: 1121, h: 844},
      {w: 1280, h: 800},
      {w: 1440, h: 900},
    ];

    const summary: Array<Record<string, unknown>> = [];
    for (const vp of widths) {
      await page.setViewportSize({width: vp.w, height: vp.h});

      let releaseEngine: (() => void) | null = null;
      let releaseStyle: (() => void) | null = null;
      let heldEngine = false;
      let heldStyle = false;

      const engineHandler = async (route: Parameters<Parameters<Page['route']>[1]>[0]) => {
        if (!heldEngine) {
          heldEngine = true;
          await new Promise<void>(resolve => { releaseEngine = resolve; });
        }
        await route.continue();
      };
      const styleHandler = async (route: Parameters<Parameters<Page['route']>[1]>[0]) => {
        if (!heldStyle) {
          heldStyle = true;
          await new Promise<void>(resolve => { releaseStyle = resolve; });
        }
        await route.continue();
      };

      await page.route(/\/assets\/RouteMapEngine-[^/]+\.js$/, engineHandler);
      await page.route(/tiles\.openfreemap\.org\/styles\/liberty/, styleHandler);

      await page.goto(`${BASE}/#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.routeMapToolbar').first()).toBeVisible({timeout: 15000});

      const snap = () => page.evaluate(() => ({
        colH: Number(document.querySelector<HTMLElement>('.reportRouteMapCol')?.getBoundingClientRect().height.toFixed(2) ?? 0),
        barH: Number(document.querySelector<HTMLElement>('.routeMapToolbar')?.getBoundingClientRect().height.toFixed(2) ?? 0),
        drawTop: Number(document.querySelector<HTMLElement>('.routeDrawing')?.getBoundingClientRect().top.toFixed(2) ?? 0),
        drawH: Number(document.querySelector<HTMLElement>('.routeDrawing')?.getBoundingClientRect().height.toFixed(2) ?? 0),
        docH: document.documentElement.scrollHeight,
      }));

      // 1) Lazy: RouteMap shell mounted while RouteMapEngine chunk is still held
      const lazy = await snap();

      // 2) Pending: release engine chunk while MapLibre style is held
      releaseEngine?.();
      await page.waitForTimeout(80);
      const pending = await snap();

      // 3) Settled: release style -> data-ready="true"
      releaseStyle?.();
      await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      const settled = await snap();

      await page.unroute(/\/assets\/RouteMapEngine-[^/]+\.js$/, engineHandler);
      await page.unroute(/tiles\.openfreemap\.org\/styles\/liberty/, styleHandler);

      const dLazyPending = Number((pending.colH - lazy.colH).toFixed(2));
      const dPendingSettled = Number((settled.colH - pending.colH).toFixed(2));
      const dDrawTop = Number((settled.drawTop - lazy.drawTop).toFixed(2));
      summary.push({w: vp.w, lazy: lazy.colH, pending: pending.colH, settled: settled.colH, dLazyPending, dPendingSettled, dDrawTop});

      expect(Math.abs(dLazyPending), `${vp.w}px: lazy→pending colH delta must be <= 1px`).toBeLessThanOrEqual(1);
      expect(Math.abs(dPendingSettled), `${vp.w}px: pending→settled colH delta must be <= 1px`).toBeLessThanOrEqual(1);
      expect(Math.abs(dDrawTop), `${vp.w}px: canvas top must stay 0px across lazy→pending→settled`).toBeLessThanOrEqual(1);
    }
    console.log('[3.2-A3][7-widths]', JSON.stringify(summary));

    // Back & F5 restore cleanly
    await page.reload({waitUntil: 'domcontentloaded'});
    await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
    await page.goto(`${BASE}/#/${geometryId}/geometry`, {waitUntil: 'domcontentloaded'});
    await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`#/${reportsId}/reports`), {timeout: 10000});
    await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});

    expect(errors).toEqual([]);
  });

  test('3.2-A4 [Fixture WebGL lỗi lúc khởi tạo & webglcontextlost] — Giữ nguyên vị trí canvas, footprint panel và focus ở 1280/1440', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    const {reportsId} = await getDockerProjects(page);
    const errors = observeUnexpectedErrors(page);

    // Part 1: WebGL context lost after ready -> 0px canvasTop & 0px colH shift, focus moves to failed bar
    await page.goto(`${BASE}/#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
    await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
    const btn180 = page.locator('.routeMapToolbar').getByRole('button', {name: 'Góc nhìn 180°'});
    await scrollBelowStickyHeader(page, btn180);
    await btn180.focus();

    const beforeLost = await page.evaluate(() => ({
      colH: Number(document.querySelector<HTMLElement>('.reportRouteMapCol')?.getBoundingClientRect().height.toFixed(2) ?? 0),
      drawTop: Number(document.querySelector<HTMLElement>('.routeDrawing')?.getBoundingClientRect().top.toFixed(2) ?? 0),
      drawH: Number(document.querySelector<HTMLElement>('.routeDrawing')?.getBoundingClientRect().height.toFixed(2) ?? 0),
      scrollY: window.scrollY,
    }));

    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('.routeDrawing canvas');
      canvas?.dispatchEvent(new Event('webglcontextlost', {bubbles: false, cancelable: true}));
    });

    const failedBar = page.locator('[data-testid="route-map-failed"]');
    await expect(failedBar).toBeVisible({timeout: 5000});
    const afterLost = await page.evaluate(() => ({
      colH: Number(document.querySelector<HTMLElement>('.reportRouteMapCol')?.getBoundingClientRect().height.toFixed(2) ?? 0),
      drawTop: Number(document.querySelector<HTMLElement>('.routeDrawing')?.getBoundingClientRect().top.toFixed(2) ?? 0),
      drawH: Number(document.querySelector<HTMLElement>('.routeDrawing')?.getBoundingClientRect().height.toFixed(2) ?? 0),
      scrollY: window.scrollY,
      focusedFailed: document.activeElement?.getAttribute('data-testid') === 'route-map-failed',
    }));
    console.log('[3.2-A4][webgl-lost]', JSON.stringify({beforeLost, afterLost}));
    expect(afterLost.focusedFailed).toBe(true);
    expect(Math.abs(afterLost.drawTop - beforeLost.drawTop), 'canvasTop must not shift on WebGL lost').toBeLessThanOrEqual(1);
    expect(Math.abs(afterLost.colH - beforeLost.colH), 'panel footprint must stay stable on WebGL lost').toBeLessThanOrEqual(2);
    expect(Math.abs(afterLost.scrollY - beforeLost.scrollY)).toBeLessThanOrEqual(1);
    await page.screenshot({path: info.outputPath('routemap-32a-1280-webgl-failed.png')});

    // Part 2: WebGL unavailable from initialization (getContext('webgl*') returns null)
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type: string, ...args: unknown[]) {
        if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') return null;
        return orig.apply(this, [type, ...args] as Parameters<typeof orig>);
      } as typeof orig;
    });
    await page.reload({waitUntil: 'domcontentloaded'});
    await expect(page.locator('[data-testid="route-map-failed"]')).toBeVisible({timeout: 15000});
    const afterInitFail = await page.evaluate(() => ({
      colH: Number(document.querySelector<HTMLElement>('.reportRouteMapCol')?.getBoundingClientRect().height.toFixed(2) ?? 0),
      drawH: Number(document.querySelector<HTMLElement>('.routeDrawing')?.getBoundingClientRect().height.toFixed(2) ?? 0),
      barH: Number(document.querySelector<HTMLElement>('[data-testid="route-map-failed"]')?.getBoundingClientRect().height.toFixed(2) ?? 0),
      toolbarCount: document.querySelectorAll('.routeMapToolbar').length,
      focusedFailed: document.activeElement?.getAttribute('data-testid') === 'route-map-failed',
    }));
    console.log('[3.2-A4][webgl-init-fail]', JSON.stringify(afterInitFail));
    expect(afterInitFail.toolbarCount).toBe(0);
    expect(afterInitFail.focusedFailed, 'Q3: init WebGL fail with focus on BODY must not steal focus').toBe(false);
    expect(Math.abs(afterInitFail.colH - beforeLost.colH), 'init WebGL fail must keep same panel footprint').toBeLessThanOrEqual(2);
    expect(Math.abs(afterInitFail.drawH - beforeLost.drawH), 'init WebGL fail must keep same canvas height').toBeLessThanOrEqual(2);

    expect(errors).toEqual([]);
  });
});

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test.describe('Task 3.2-B — HUD 180°, RoadSurface180Viewer trong .caseMapViewport & kiểm V1–V4 vùng hẹp', () => {
  for (const vp of [
    {w: 390, h: 844, tag: '390'},
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
    {w: 1920, h: 1080, tag: '1920'},
  ]) {
    test(`3.2-B1 [Fixture Cases PositionMap 2 ảnh + tải chậm + ảnh rỗng] — ${vp.tag} RoadSurface180Viewer hiển thị trọn vẹn, bấm/ArrowLeft thật, 0px nhảy cuộn & Quét lại ảnh AI`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);

      const CASE_ID = 'c0000001-0001-4000-8000-000000000032';
      const REPORT_ID = 'r0000001-0001-4000-8000-000000000032';
      const EVID_ID = 'e0000001-0001-4000-8000-000000000032';
      const TASK_ID = 't0000001-0001-4000-8000-000000000032';
      const DS_ID = 'd0000001-0001-4000-8000-000000000032';
      const WORK_ID = 'w0000001-0001-4000-8000-000000000032';
      const JOB_ID = 'j0000001-0001-4000-8000-000000000032';
      const ATTEMPT_ID = 'a0000001-0001-4000-8000-000000000032';
      const VIDEO_ID = 'v0000001-0001-4000-8000-000000000032';
      const FILE_1 = 'f0000001-0001-4000-8000-000000000001';
      const FILE_2 = 'f0000001-0001-4000-8000-000000000002';

      let emptyFramesMode = false;
      let slowFramesDelayMs = 600;
      let surveyTasksGets = 0;

      await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}`, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: CASE_ID,
          projectId: reportsId,
          status: 'ASSIGNED',
          version: 'v1',
          createdAt: '2026-12-01T08:00:00Z',
          reportIds: [REPORT_ID],
          defectIds: [],
        }),
      }));
      await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/reports`, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [{
            caseId: CASE_ID,
            reportId: REPORT_ID,
            receivedAt: '2026-12-01T08:00:00Z',
            reporterDisplayName: 'Người dân A',
            description: 'Phản ánh mặt đường nứt tại Km 0+450',
            originalEvidence: [{
              evidenceId: EVID_ID,
              capturedAt: '2026-12-01T07:55:00Z',
              contentPath: `/api/v1/cases/${CASE_ID}/reports/${REPORT_ID}/evidence/${EVID_ID}/content`,
              location: {latitude: 10.9035, longitude: 106.5905, accuracyMeters: 4.5},
              locationSource: 'EXIF',
            }],
            supplements: [],
          }],
        }),
      }));
      await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/routing-decisions`, route => route.fulfill({
        status: 200, contentType: 'application/json', body: JSON.stringify({items: []}),
      }));
      await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/routing-candidates`, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          source: {caseId: CASE_ID, caseVersion: 'v1', reportId: REPORT_ID, evidenceId: EVID_ID},
          evaluationVersion: 'v1',
          missingReasons: [],
          candidates: [],
        }),
      }));
      await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/reports/${REPORT_ID}/evidence/${EVID_ID}/content`, route => route.fulfill({
        status: 200, contentType: 'image/png', body: TINY_PNG,
      }));
      await page.route(url => url.pathname === `/api/v1/files/${FILE_1}/content`, route => route.fulfill({status: 200, contentType: 'image/png', body: TINY_PNG}));
      await page.route(url => url.pathname === `/api/v1/files/${FILE_2}/content`, route => route.fulfill({status: 200, contentType: 'image/png', body: TINY_PNG}));

      await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/survey-tasks`, async route => {
        surveyTasksGets++;
        if (slowFramesDelayMs > 0) await new Promise(r => setTimeout(r, slowFramesDelayMs));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({items: emptyFramesMode ? [] : [{id: TASK_ID, status: 'COMPLETED'}]}),
        });
      });
      await page.route(url => url.pathname === `/api/v1/survey-tasks/${TASK_ID}/datasets`, route => route.fulfill({
        status: 200, contentType: 'application/json', body: JSON.stringify({items: [{id: DS_ID}]}),
      }));
      await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/ai-videos`, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({items: [{workId: WORK_ID, sourceVideoFileId: VIDEO_ID, jobId: JOB_ID, currentAttemptId: ATTEMPT_ID, state: 'ArtifactsReady'}]}),
      }));
      await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/ai-videos/${WORK_ID}/telemetry`, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          workId: WORK_ID,
          attemptId: ATTEMPT_ID,
          sourceVideoFileId: VIDEO_ID,
          positionMeaning: 'DRONE_REFERENCE_NOT_GROUND_LOCATION',
          measuredTelemetryStatus: 'PAIRED_SRT',
          intervals: [
            {startMs: 0, endMs: 5000, latitude: 10.9035, longitude: 106.5905},
            {startMs: 5000, endMs: 12000, latitude: 10.9042, longitude: 106.5912},
          ],
        }),
      }));
      await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/ai-jobs/${JOB_ID}/detections`, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {detectionId: 'det-1', frameFileId: FILE_1, typeCode: 'POTHOLE', confidence: 0.91, timestampMs: 2000},
            {detectionId: 'det-2', frameFileId: FILE_2, typeCode: 'CRACK_LONGITUDINAL', confidence: 0.87, timestampMs: 7000},
          ],
        }),
      }));
      await page.route(`**/api/v1/projects/${reportsId}/ai-candidates/det-1`, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          detectionId: 'det-1', frameFileId: FILE_1, projectId: reportsId, jobId: JOB_ID,
          runId: WORK_ID, attemptId: ATTEMPT_ID, sourceVideoFileId: VIDEO_ID,
          typeCode: 'POTHOLE', confidence: 0.91, timestampMs: 2000,
          boundingBox: {x: 0.2, y: 0.25, width: 0.3, height: 0.25},
        }),
      }));
      await page.route(`**/api/v1/projects/${reportsId}/ai-candidates/det-2`, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          detectionId: 'det-2', frameFileId: FILE_2, projectId: reportsId, jobId: JOB_ID,
          runId: WORK_ID, attemptId: ATTEMPT_ID, sourceVideoFileId: VIDEO_ID,
          typeCode: 'CRACK_LONGITUDINAL', confidence: 0.87, timestampMs: 7000,
          boundingBox: {x: 0.35, y: 0.3, width: 0.28, height: 0.22},
        }),
      }));

      await page.goto(`${BASE}/#/${reportsId}/cases/${CASE_ID}`, {waitUntil: 'domcontentloaded'});
      const compareBtn = page.getByRole('button', {name: 'Đối chiếu theo ảnh'}).first();
      await expect(compareBtn).toBeVisible({timeout: 15000});
      await compareBtn.click();

      await expect(page.locator('.caseMapViewport .routeDrawing[data-ready="true"]')).toBeVisible({timeout: 20000});

      // PositionMap: NO Toàn tuyến, NO route 180 HUD!
      const toolbar = page.locator('.caseMapViewport .routeMapToolbar');
      await expect(toolbar.getByRole('button', {name: 'Toàn tuyến'})).toHaveCount(0);
      const btn180 = toolbar.getByRole('button', {name: 'Góc nhìn 180°'});
      await scrollBelowStickyHeader(page, btn180);

      // Slow frame load (600ms): click 180° -> keeps scrollY & keeps focus on 180° while loading & after frames arrive!
      const scrollBefore180 = await page.evaluate(() => window.scrollY);
      await btn180.click();
      await expect(page.locator('.surface180Panel.isLoading')).toBeVisible({timeout: 5000});
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore180)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Góc nhìn 180°');

      await expect(page.locator('.surface180Counter')).toHaveText('Ảnh 1 / 2', {timeout: 15000});
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore180), `${vp.tag}: slow frames arrival must not jump scrollY`).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.activeElement?.textContent?.trim()), `${vp.tag}: focus must not be stolen on slow arrival`).toBe('Góc nhìn 180°');
      await expect(page.locator('.routeMap180Hud'), `${vp.tag}: PositionMap must NOT render route 180 HUD`).toHaveCount(0);

      // Scroll viewer into view & verify ZERO clipping from .caseMapViewport and real hit-test on next button!
      const nextImgBtn = page.getByRole('button', {name: 'Ảnh bề mặt tiếp theo'});
      await scrollBelowStickyHeader(page, nextImgBtn);
      const viewerVis = await page.evaluate(() => {
        const panel = document.querySelector<HTMLElement>('.surface180Panel')!;
        const pRect = panel.getBoundingClientRect();
        const nextBtn = document.querySelector<HTMLElement>('button[aria-label="Ảnh bề mặt tiếp theo"]')!;
        const bRect = nextBtn.getBoundingClientRect();
        const hit = document.elementFromPoint(bRect.left + bRect.width / 2, bRect.top + bRect.height / 2);
        const clipAncestors: Array<{cls: string; visibleH: number}> = [];
        let cur = panel.parentElement;
        while (cur && cur !== document.body) {
          const ov = getComputedStyle(cur).overflowY;
          if (ov === 'hidden' || ov === 'clip') {
            const cRect = cur.getBoundingClientRect();
            const visH = Math.max(0, Math.min(pRect.bottom, cRect.bottom) - Math.max(pRect.top, cRect.top));
            if (visH < pRect.height - 2) clipAncestors.push({cls: cur.className, visibleH: Math.round(visH)});
          }
          cur = cur.parentElement;
        }
        return {
          panelH: Math.round(pRect.height),
          nextBtnW: Math.round(bRect.width),
          nextBtnH: Math.round(bRect.height),
          buttonHits: Boolean(hit && (hit === nextBtn || nextBtn.contains(hit))),
          clipAncestors,
          pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        };
      });
      console.log(`[3.2-B1][${vp.tag}][viewer]`, JSON.stringify(viewerVis));
      expect(viewerVis.panelH).toBeGreaterThan(200);
      expect(viewerVis.clipAncestors, `${vp.tag}: .caseMapViewport must NOT clip RoadSurface180Viewer`).toEqual([]);
      expect(viewerVis.buttonHits, `${vp.tag}: next image button must be truly clickable`).toBe(true);
      expect(viewerVis.nextBtnW).toBeGreaterThanOrEqual(44);
      expect(viewerVis.nextBtnH).toBeGreaterThanOrEqual(44);
      expect(viewerVis.pageOverflow).toBeLessThanOrEqual(1);

      // Real click next image -> Ảnh 2 / 2, then ArrowLeft -> Ảnh 1 / 2
      const scrollBeforeNext = await page.evaluate(() => window.scrollY);
      await nextImgBtn.click();
      await expect(page.locator('.surface180Counter')).toHaveText('Ảnh 2 / 2');
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeNext)).toBeLessThanOrEqual(1);
      await page.locator('.surface180Panel').focus();
      await page.keyboard.press('ArrowLeft');
      await expect(page.locator('.surface180Counter')).toHaveText('Ảnh 1 / 2');

      await page.screenshot({path: info.outputPath(`routemap-32b-cases-viewer-${vp.tag}.png`)});

      // Empty state + Quét lại ảnh AI fires real GET (check at 1280 with reduced-motion)
      if (vp.w === 1280) {
        await page.emulateMedia({reducedMotion: 'reduce'});
        emptyFramesMode = true;
        slowFramesDelayMs = 0;
        // Toggle 180° off & reload clean to bypass cache or trigger refresh
        await page.reload({waitUntil: 'domcontentloaded'});
        await page.getByRole('button', {name: 'Đối chiếu theo ảnh'}).first().click();
        await expect(page.locator('.caseMapViewport .routeDrawing[data-ready="true"]')).toBeVisible({timeout: 20000});
        await page.locator('.caseMapViewport .routeMapToolbar').getByRole('button', {name: 'Góc nhìn 180°'}).click();
        await expect(page.getByText('Tuyến này chưa có ảnh bề mặt đường do AI cắt')).toBeVisible({timeout: 15000});
        const getsBeforeRescan = surveyTasksGets;
        await page.getByRole('button', {name: 'Quét lại ảnh AI'}).click();
        await expect.poll(() => surveyTasksGets, {timeout: 10000}).toBeGreaterThan(getsBeforeRescan);
        await page.screenshot({path: info.outputPath('routemap-32b-cases-empty-1280.png')});
        await page.emulateMedia({reducedMotion: 'no-preference'});
      }

      expect(errors).toEqual([]);
    });
  }

  for (const vp of [
    {w: 390, h: 844, tag: '390', minH: 44},
    {w: 1280, h: 800, tag: '1280', minH: 40},
    {w: 1440, h: 900, tag: '1440', minH: 40},
  ]) {
    test(`3.2-B2 [Docker thật] — ${vp.tag} HUD 180° trên Tuyến (WEB-MAP-MX9OGXSU) & Báo cáo (Kênh Đông): 0 chồng zoom/attribution/scale, nút HUD >=${vp.minH}px, xoay/đảo chiều/Toàn tuyến`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      const {reportsId, geometryId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);

      for (const target of [
        {name: 'geometry', hash: `#/${geometryId}/geometry`},
        {name: 'reports', hash: `#/${reportsId}/reports`},
      ]) {
        await page.goto(`${BASE}/${target.hash}`, {waitUntil: 'domcontentloaded'});
        await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});

        const toolbar = page.locator('.routeMapToolbar').first();
        const btn180 = toolbar.getByRole('button', {name: 'Góc nhìn 180°'});
        await scrollBelowStickyHeader(page, btn180);
        const yBefore = await page.evaluate(() => window.scrollY);
        await btn180.click();
        await expect(btn180).toHaveAttribute('aria-pressed', 'true');
        const hud = page.locator('.routeMap180Hud').first();
        await expect(hud).toBeVisible({timeout: 5000});
        expect(Math.abs((await page.evaluate(() => window.scrollY)) - yBefore)).toBeLessThanOrEqual(1);

        // Verify HUD does not overlap zoom/scale/attribution on BOTH Vector and Satellite,
        // including when attribution is toggled open/closed on compact viewports, and keeps canvas stable.
        const measureHudAndCanvas = () => page.evaluate(() => {
          const mapRoot = document.querySelector<HTMLElement>('.routeMap')!;
          const canvasEl = mapRoot.querySelector<HTMLElement>('.routeMapCanvasWrap')!;
          const hudEl = mapRoot.querySelector<HTMLElement>('.routeMap180Hud')!;
          const cRect = canvasEl.getBoundingClientRect();
          const hRect = hudEl.getBoundingClientRect();
          const quickBtns = Array.from(hudEl.querySelectorAll<HTMLElement>('.routeMap180Quick button'));
          const minHudBtnH = Math.min(...quickBtns.map(b => Math.round(b.getBoundingClientRect().height)));
          const others = [
            mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-zoom-in'),
            mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-zoom-out'),
            mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-scale'),
            mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-attrib'),
            canvasEl,
          ].filter((el): el is HTMLElement => Boolean(el && el.offsetWidth > 0 && el.offsetHeight > 0));
          const overlaps = others.map(el => {
            const r = el.getBoundingClientRect();
            const ow = Math.min(hRect.right, r.right) - Math.max(hRect.left, r.left);
            const oh = Math.min(hRect.bottom, r.bottom) - Math.max(hRect.top, r.top);
            return ow > 1 && oh > 1 ? {cls: el.className, ow: Math.round(ow), oh: Math.round(oh)} : null;
          }).filter(Boolean);
          return {
            minHudBtnH,
            overlaps,
            canvasH: Math.round(cRect.height),
            hudBelowCanvas: hRect.top >= cRect.bottom - 1,
            pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          };
        });

        const hudGeom = await measureHudAndCanvas();
        console.log(`[3.2-B2][${vp.tag}][${target.name}][hud-vector]`, JSON.stringify(hudGeom));
        expect(hudGeom.minHudBtnH, `${vp.tag} ${target.name}: HUD buttons >= ${vp.minH}px`).toBeGreaterThanOrEqual(vp.minH);
        expect(hudGeom.overlaps, `${vp.tag} ${target.name}: HUD must not overlap canvas/zoom/scale/attribution`).toEqual([]);
        expect(hudGeom.hudBelowCanvas, `${vp.tag} ${target.name}: HUD must sit cleanly below canvas`).toBe(true);
        expect(hudGeom.pageOverflow).toBeLessThanOrEqual(1);

        // Toggle compact attribution if present, then switch to Satellite and re-verify 0 overlap
        const attribBtn = page.locator('.routeMap .maplibregl-ctrl-attrib-button').first();
        if (await attribBtn.isVisible().catch(() => false)) {
          await attribBtn.click();
          const hudAttribToggled = await measureHudAndCanvas();
          expect(hudAttribToggled.overlaps, `${vp.tag} ${target.name}: 0 overlap with attribution toggled`).toEqual([]);
          await attribBtn.click();
        }
        await scrollBelowStickyHeader(page, toolbar);
        await toolbar.getByRole('button', {name: 'Vệ tinh'}).click();
        await page.waitForTimeout(250);
        const hudSat = await measureHudAndCanvas();
        console.log(`[3.2-B2][${vp.tag}][${target.name}][hud-satellite]`, JSON.stringify(hudSat));
        expect(hudSat.overlaps, `${vp.tag} ${target.name}: 0 overlap on Satellite`).toEqual([]);
        expect(hudSat.canvasH).toBe(hudGeom.canvasH);
        await toolbar.getByRole('button', {name: 'Bản đồ nền'}).click();

        // Click +90°, -90°, 0° Dọc tuyến, Đảo chiều, Nghiêng 3D -> verify bearing & focus
        const drawing = page.locator('.routeDrawing').first();
        await hud.getByRole('button', {name: '+90°'}).click();
        await expect(drawing).toHaveAttribute('data-bearing-offset', '90');
        await hud.getByRole('button', {name: '-90°'}).click();
        await expect(drawing).toHaveAttribute('data-bearing-offset', '-90');
        await hud.getByRole('button', {name: '0° Dọc tuyến'}).click();
        await expect(drawing).toHaveAttribute('data-bearing-offset', '0');
        await hud.getByRole('button', {name: 'Đảo chiều'}).click();
        await hud.getByRole('button', {name: 'Nghiêng 3D'}).click();
        await expect(hud.getByRole('button', {name: 'Trên xuống 90°'})).toBeVisible();

        await page.screenshot({path: info.outputPath(`routemap-32b-hud-${target.name}-${vp.tag}.png`)});

        // Toàn tuyến exits 180° cleanly
        await scrollBelowStickyHeader(page, toolbar);
        await toolbar.getByRole('button', {name: 'Toàn tuyến'}).click();
        await expect(btn180).toHaveAttribute('aria-pressed', 'false');
        await expect(hud).toHaveCount(0);
        await expect(drawing).toHaveAttribute('data-view-mode', '2d');
      }

      expect(errors).toEqual([]);
    });
  }

  test('3.2-B3 [Fixture Approvals V3 + Fixture Analysis PositionMap V4] — Kiểm biến thể Phê duyệt (HUD 180° & reduced motion) và Phân tích (PositionMap không HUD tuyến)', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    const {reportsId, geometryId} = await getDockerProjects(page);
    const errors = observeUnexpectedErrors(page);

    // Part A [Fixture]: Approvals V3 — tab "Nghiệm thu tim tuyến" with submitted WGS84 centerline
    const DRAFT_ID = 'dr000003-0003-4000-8000-000000000032';
    await page.route(url => url.pathname === `/api/v1/projects/${geometryId}/road-geometry-submission`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({projectId: geometryId, draftId: DRAFT_ID, status: 'SUBMITTED', version: 'v1'}),
    }));
    await page.route(url => url.pathname === `/api/v1/projects/${geometryId}/road-geometry-drafts/${DRAFT_ID}`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: DRAFT_ID,
        projectId: geometryId,
        roadName: 'Tuyến thử nghiệm Phê duyệt WGS84',
        roadCode: 'APR-WGS84',
        version: 'v1',
        status: 'SUBMITTED',
        sourceCrs: 4326,
        editedCoordinates: [
          {x: 106.5900, y: 10.9030},
          {x: 106.5920, y: 10.9045},
          {x: 106.5940, y: 10.9060},
        ],
        readiness: {ready: true, missingFields: [], errors: [], warnings: [], crsStatus: 'VALID', sampleOnly: false},
      }),
    }));

    await page.emulateMedia({reducedMotion: 'reduce'});
    for (const vp of [{w: 1280, h: 800, tag: '1280'}, {w: 1440, h: 900, tag: '1440'}]) {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await page.goto(`${BASE}/#/${geometryId}/approvals`, {waitUntil: 'domcontentloaded'});
      const geomTab = page.getByRole('tab', {name: /tim tuyến/i});
      await expect(geomTab).toBeVisible({timeout: 15000});
      await geomTab.click();
      await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});

      const appGeom = await measureMapGeometry(page, 40);
      expect(appGeom.maxOverlapArea, `Approvals V3 ${vp.tag}: 0 overlap`).toBe(0);
      expect(appGeom.minToolbarBtnH, `Approvals V3 ${vp.tag}: toolbar >= 40px`).toBeGreaterThanOrEqual(40);
      expect(appGeom.pageOverflow, `Approvals V3 ${vp.tag}: 0 overflow`).toBeLessThanOrEqual(1);

      const appToolbar = page.locator('.routeMapToolbar').first();
      await scrollBelowStickyHeader(page, appToolbar);
      const yBefore = await page.evaluate(() => window.scrollY);
      const appBtn180 = appToolbar.getByRole('button', {name: 'Góc nhìn 180°'});
      await appBtn180.click();
      await expect(appBtn180).toHaveAttribute('aria-pressed', 'true');
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - yBefore)).toBeLessThanOrEqual(1);
      const appHud = page.locator('.routeMap180Hud').first();
      await expect(appHud).toBeVisible({timeout: 5000});
      await appHud.getByRole('button', {name: '+90°'}).click();
      await expect(page.locator('.routeDrawing').first()).toHaveAttribute('data-bearing-offset', '90');
      await appHud.getByRole('button', {name: 'Đảo chiều'}).click();
      await appHud.getByRole('button', {name: '0° Dọc tuyến'}).click();
      await expect(page.locator('.routeDrawing').first()).toHaveAttribute('data-bearing-offset', '0');
      await page.screenshot({path: info.outputPath(`routemap-32b-approvals-v3-${vp.tag}.png`)});
      await appToolbar.getByRole('button', {name: 'Toàn tuyến'}).click();
      await expect(appHud).toHaveCount(0);
    }
    await page.emulateMedia({reducedMotion: 'no-preference'});

    // Part B [Fixture]: Analysis PositionMap V4 (1280×800 & 1440×900)
    const DS_ID = 'd0000002-0002-4000-8000-000000000032';
    const TASK_ID = 't0000002-0002-4000-8000-000000000032';
    const WORK_ID = 'w0000002-0002-4000-8000-000000000032';
    const JOB_ID = 'j0000002-0002-4000-8000-000000000032';
    const ATTEMPT_ID = 'a0000002-0002-4000-8000-000000000032';
    const VIDEO_ID = 'v0000002-0002-4000-8000-000000000032';
    const DET_ID = 'e0000002-0002-4000-8000-000000000032';
    const FRAME_ID = 'f0000002-0002-4000-8000-000000000032';

    await page.route(url => url.pathname === `/api/v1/datasets/${DS_ID}`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({id: DS_ID, projectId: reportsId, surveyTaskId: TASK_ID}),
    }));
    await page.route(url => url.pathname === `/api/v1/datasets/${DS_ID}/coverage`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({methodVersion: 'fixture', items: []}),
    }));
    await page.route(url => url.pathname === `/api/v1/processing-jobs/${JOB_ID}`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({id: JOB_ID, jobType: 'AI_ANALYSIS', status: 'SUCCEEDED', attemptNumber: 1, version: 'v1'}),
    }));
    await page.route(url => url.pathname === `/api/v1/files/${VIDEO_ID}/preview`, route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({sourceVideoFileId: VIDEO_ID, status: 'NATIVE_NOT_SUPPORTED'}),
    }));
    await page.route(url => url.pathname === `/api/v1/files/${FRAME_ID}/content`, route => route.fulfill({
      status: 200, contentType: 'image/png', body: TINY_PNG,
    }));
    await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/ai-videos`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({items: [{workId: WORK_ID, sourceVideoFileId: VIDEO_ID, jobId: JOB_ID, currentAttemptId: ATTEMPT_ID, state: 'Ingested'}], hasMore: false}),
    }));
    await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/ai-videos/${WORK_ID}/telemetry`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        workId: WORK_ID, attemptId: ATTEMPT_ID, sourceVideoFileId: VIDEO_ID,
        positionMeaning: 'DRONE_REFERENCE_NOT_GROUND_LOCATION',
        measuredTelemetryStatus: 'PAIRED_SRT',
        intervals: [{startMs: 0, endMs: 10000, latitude: 10.9035, longitude: 106.5905}],
      }),
    }));
    await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/ai-jobs/${JOB_ID}/detections`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [{detectionId: DET_ID, frameFileId: FRAME_ID, typeCode: 'POTHOLE'}],
        jobId: JOB_ID,
        attemptId: ATTEMPT_ID,
        hasMore: false,
      }),
    }));
    await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/ai-candidates/${DET_ID}`, route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        detectionId: DET_ID,
        frameFileId: FRAME_ID,
        projectId: reportsId,
        jobId: JOB_ID,
        runId: WORK_ID,
        attemptId: ATTEMPT_ID,
        sourceVideoFileId: VIDEO_ID,
        typeCode: 'POTHOLE',
        timestampMs: 1350,
        confidence: 0.91,
      }),
    }));
    await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/survey-tasks`, route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({items: []}),
    }));

    for (const vp of [{w: 1280, h: 800, tag: '1280'}, {w: 1440, h: 900, tag: '1440'}]) {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await page.emulateMedia({reducedMotion: vp.tag === '1440' ? 'reduce' : 'no-preference'});
      await page.goto(`${BASE}/?analysisB3=${vp.tag}#/${reportsId}/dataset/${DS_ID}/${WORK_ID}`, {waitUntil: 'domcontentloaded'});
      const gisBtn = page.getByRole('button', {name: 'Bản đồ GIS', exact: true});
      await expect(gisBtn).toBeVisible({timeout: 15000});
      await gisBtn.click();
      const gisPane = page.locator('.analysisGisPane');
      await expect(gisPane.locator('.routeDrawing[data-ready="true"]')).toBeVisible({timeout: 20000});

      const geomAnalysis = await measureMapGeometry(page, 40);
      expect(geomAnalysis.maxOverlapArea, `Analysis ${vp.tag}: 0 overlap`).toBe(0);
      expect(geomAnalysis.minToolbarBtnH, `Analysis ${vp.tag}: toolbar >= 40px`).toBeGreaterThanOrEqual(40);
      expect(geomAnalysis.pageOverflow, `Analysis ${vp.tag}: 0 overflow`).toBeLessThanOrEqual(1);
      await expect(gisPane.locator('.routeMapToolbar').getByRole('button', {name: 'Toàn tuyến'})).toHaveCount(0);

      const anBtn180 = gisPane.locator('.routeMapToolbar').getByRole('button', {name: 'Góc nhìn 180°'});
      await scrollBelowStickyHeader(page, anBtn180);
      const yBefore = await page.evaluate(() => window.scrollY);
      await anBtn180.click();
      await expect(anBtn180).toHaveAttribute('aria-pressed', 'true');
      await expect(anBtn180).toBeFocused();
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - yBefore)).toBeLessThanOrEqual(1);
      await expect(gisPane.locator('.routeMap180Hud'), 'Analysis PositionMap must NOT render route HUD').toHaveCount(0);
      await expect(gisPane.locator('.surface180Panel')).toBeVisible({timeout: 15000});
      await page.screenshot({path: info.outputPath(`routemap-32b-analysis-positionmap-${vp.tag}.png`)});
    }
    await page.emulateMedia({reducedMotion: 'no-preference'});

    expect(errors).toEqual([]);
  });
});

test.describe('Task 3.2-C1a — Thông báo style-503 trong khung canvas & ổn định bố cục 390/1280/1440/1920', () => {
  for (const vp of [
    {w: 390, h: 844, tag: '390', scrollTarget: 0},
    {w: 1280, h: 800, tag: '1280', scrollTarget: 230},
    {w: 1440, h: 900, tag: '1440', scrollTarget: 186},
    {w: 1920, h: 1080, tag: '1920', scrollTarget: 0},
  ]) {
    test(`3.2-C1a [Docker thật Báo cáo + Simulated style-503] — ${vp.tag} thông báo trong canvas, tương phản >=4.5:1, 0px nở cột/canvas/khối sau/cuộn`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);
      const simulatedStyle503: string[] = [];

      let releaseStyle!: () => void;
      const styleHeld = new Promise<void>(resolve => { releaseStyle = resolve; });
      let styleRequested!: () => void;
      const styleSeen = new Promise<void>(resolve => { styleRequested = resolve; });

      await page.route(url => url.hostname.includes('openfreemap.org') && url.pathname.includes('/styles/'), async route => {
        simulatedStyle503.push(route.request().url());
        styleRequested();
        await styleHeld;
        await route.fulfill({status: 503, contentType: 'text/plain', body: 'Simulated style 503'});
      });

      const reportUrl = `${BASE}/#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`;
      await page.goto(reportUrl, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing').first()).toBeVisible({timeout: 15000});
      await styleSeen;

      if (vp.scrollTarget > 0) {
        await page.evaluate(y => window.scrollTo(0, y), vp.scrollTarget);
      }

      const measure = () => page.evaluate(() => {
        const col = document.querySelector<HTMLElement>('.reportRouteMapCol')!;
        const mapRoot = col.querySelector<HTMLElement>('.routeMap')!;
        const canvasWrap = mapRoot.querySelector<HTMLElement>('.routeMapCanvasWrap')!;
        const drawing = mapRoot.querySelector<HTMLElement>('.routeDrawing')!;
        const status = mapRoot.querySelector<HTMLElement>('.routeMapTileStatus');
        const nextBlock = (col.nextElementSibling as HTMLElement | null)
          ?? (col.parentElement?.nextElementSibling as HTMLElement | null);

        const cRect = col.getBoundingClientRect();
        const wRect = canvasWrap.getBoundingClientRect();
        const nRect = nextBlock?.getBoundingClientRect() ?? null;

        let statusInfo: null | {
          text: string;
          insideCanvas: boolean;
          clipped: boolean;
          contrast: number;
          overlaps: {cls: string; ow: number; oh: number}[];
        } = null;

        if (status) {
          const sRect = status.getBoundingClientRect();
          const st = getComputedStyle(status);
          const wrapBg = getComputedStyle(canvasWrap).backgroundColor;
          const resolveRgba = (cssColor: string): [number, number, number, number] => {
            const c = document.createElement('canvas');
            c.width = 1;
            c.height = 1;
            const ctx = c.getContext('2d')!;
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = cssColor;
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
            return [r, g, b, a / 255];
          };
          const blend = (fg: [number, number, number, number], bg: [number, number, number, number]): [number, number, number] => {
            const a = fg[3];
            return [
              fg[0] * a + bg[0] * (1 - a),
              fg[1] * a + bg[1] * (1 - a),
              fg[2] * a + bg[2] * (1 - a),
            ];
          };
          const lum = ([r, g, b]: [number, number, number]) => {
            const c = [r, g, b].map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
          };
          const baseCanvas = blend(resolveRgba(wrapBg), [245, 241, 232, 1]);
          const compBg = blend(resolveRgba(st.backgroundColor), [...baseCanvas, 1]);
          const compFg = blend(resolveRgba(st.color), [...compBg, 1]);
          const l1 = lum(compFg);
          const l2 = lum(compBg);
          const contrast = Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));

          const others = [
            mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-zoom-in'),
            mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-zoom-out'),
            mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-scale'),
            mapRoot.querySelector<HTMLElement>('.maplibregl-ctrl-attrib'),
          ].filter((el): el is HTMLElement => Boolean(el && el.offsetWidth > 0 && el.offsetHeight > 0));
          const overlaps = others.map(el => {
            const r = el.getBoundingClientRect();
            const ow = Math.min(sRect.right, r.right) - Math.max(sRect.left, r.left);
            const oh = Math.min(sRect.bottom, r.bottom) - Math.max(sRect.top, r.top);
            return ow > 1 && oh > 1 ? {cls: el.className, ow: Math.round(ow), oh: Math.round(oh)} : null;
          }).filter((x): x is {cls: string; ow: number; oh: number} => Boolean(x));

          statusInfo = {
            text: (status.textContent ?? '').trim(),
            insideCanvas: sRect.left >= wRect.left - 1 && sRect.right <= wRect.right + 1 && sRect.top >= wRect.top - 1 && sRect.bottom <= wRect.bottom + 1,
            clipped: status.scrollHeight > status.clientHeight + 2 || status.scrollWidth > status.clientWidth + 2,
            contrast,
            overlaps,
          };
        }

        return {
          colHeight: Number(cRect.height.toFixed(2)),
          canvasTop: Number((wRect.top + window.scrollY).toFixed(2)),
          canvasHeight: Number(wRect.height.toFixed(2)),
          nextBlockTop: nRect ? Number((nRect.top + window.scrollY).toFixed(2)) : null,
          scrollY: Math.round(window.scrollY),
          ready: drawing.getAttribute('data-ready'),
          centerlineCount: Number(drawing.getAttribute('data-centerline-count') ?? '0'),
          pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          statusInfo,
        };
      });

      const before = await measure();
      releaseStyle();

      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 15000});
      await expect(page.locator('.reportRouteMapCol .routeMapTileStatus').first()).toBeVisible({timeout: 10000});
      const after = await measure();

      const deltas = {
        dColH: Number(Math.abs(after.colHeight - before.colHeight).toFixed(2)),
        dCanvasTop: Number(Math.abs(after.canvasTop - before.canvasTop).toFixed(2)),
        dCanvasH: Number(Math.abs(after.canvasHeight - before.canvasHeight).toFixed(2)),
        dNextBlockTop: before.nextBlockTop !== null && after.nextBlockTop !== null
          ? Number(Math.abs(after.nextBlockTop - before.nextBlockTop).toFixed(2))
          : 0,
        dScrollY: Math.abs(after.scrollY - before.scrollY),
      };

      console.log(`[3.2-C1a][${vp.tag}]`, JSON.stringify({
        simulatedStyle503Count: simulatedStyle503.length,
        before,
        after,
        deltas,
      }));

      expect(simulatedStyle503.length).toBeGreaterThanOrEqual(1);
      expect(deltas.dColH, `${vp.tag}: |ΔcolHeight| <= 1px`).toBeLessThanOrEqual(1);
      expect(deltas.dCanvasTop, `${vp.tag}: |ΔcanvasTop| <= 1px`).toBeLessThanOrEqual(1);
      expect(deltas.dCanvasH, `${vp.tag}: |ΔcanvasHeight| <= 1px`).toBeLessThanOrEqual(1);
      expect(deltas.dNextBlockTop, `${vp.tag}: |ΔnextBlockTop| <= 1px`).toBeLessThanOrEqual(1);
      expect(deltas.dScrollY, `${vp.tag}: |ΔscrollY| <= 1px`).toBeLessThanOrEqual(1);
      expect(after.centerlineCount, `${vp.tag}: geometry centerline still rendered`).toBeGreaterThanOrEqual(1);
      expect(after.pageOverflow).toBeLessThanOrEqual(1);
      expect(after.statusInfo?.text).toBe('Chưa tải được nền bản đồ.');
      expect(after.statusInfo?.insideCanvas, `${vp.tag}: status inside canvas`).toBe(true);
      expect(after.statusInfo?.clipped, `${vp.tag}: no text clipping`).toBe(false);
      expect(after.statusInfo?.contrast ?? 0, `${vp.tag}: light contrast >= 4.5:1`).toBeGreaterThanOrEqual(4.5);
      expect(after.statusInfo?.overlaps, `${vp.tag}: 0 overlap with zoom/scale/attribution`).toEqual([]);

      // Also verify Dark theme contrast >= 4.5:1
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      const afterDark = await measure();
      await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
      expect(afterDark.statusInfo?.contrast ?? 0, `${vp.tag}: dark contrast >= 4.5:1`).toBeGreaterThanOrEqual(4.5);

      // Verify zoom-in works on fallback style & capture post-zoom screenshot
      const drawingEl = page.locator('.reportRouteMapCol .routeDrawing').first();
      const zoomBefore = Number(await drawingEl.getAttribute('data-zoom') ?? '0');
      const zoomInBtn = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-in').first();
      await scrollBelowStickyHeader(page, zoomInBtn);
      await zoomInBtn.click();
      await expect.poll(async () => Number(await drawingEl.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
        .toBeGreaterThan(zoomBefore + 0.2);
      const zoomAfter = Number(await drawingEl.getAttribute('data-zoom') ?? '0');
      console.log(`[3.2-C1a][${vp.tag}][dark+zoom]`, JSON.stringify({
        lightContrast: after.statusInfo?.contrast,
        darkContrast: afterDark.statusInfo?.contrast,
        zoomBefore,
        zoomAfter,
      }));

      const expectedSimulated = errors.filter(e => e === '503 /styles/liberty');
      const unexpectedErrors = errors.filter(e => e !== '503 /styles/liberty');
      expect(expectedSimulated.length, `${vp.tag}: expected simulated 503 /styles/liberty`).toBeGreaterThanOrEqual(1);
      expect(unexpectedErrors, `${vp.tag}: 0 unexpected pageerror/API 4xx-5xx`).toEqual([]);
      await page.screenshot({path: info.outputPath(`routemap-32c1a-style503-${vp.tag}.png`)});
    });
  }
});

test.describe('Task 3.2-C1b — Cô lập lỗi import chunk (503 & abort), giữ focus ô ngày/URL/cuộn, F5 phục hồi & WebGL contextlost focus', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280', scrollTarget: 230},
    {w: 1440, h: 900, tag: '1440', scrollTarget: 186},
  ]) {
    test(`3.2-C1b [Docker thật Báo cáo + Simulated chunk 503/abort + F5 + WebGL contextlost] — ${vp.tag}`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);
      const simulatedChunkErrors: string[] = [];

      const reportHash = `#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`;
      const reportUrl = `${BASE}/${reportHash}`;

      const measurePage = () => page.evaluate(() => {
        const col = document.querySelector<HTMLElement>('.reportRouteMapCol');
        const wrap = col?.querySelector<HTMLElement>('.routeMapCanvasWrap');
        const heading = document.querySelector<HTMLElement>('main h1')?.textContent?.trim() ?? null;
        const kpiText = Array.from(document.querySelectorAll<HTMLElement>('.kpiCard')).map(el => el.textContent?.trim()).join(' | ');
        const dateInput = document.querySelector<HTMLInputElement>('main input[type="date"]');
        const active = document.activeElement as HTMLElement | null;
        const failedEl = col?.querySelector<HTMLElement>('[data-testid="route-map-failed"]');
        return {
          hash: window.location.hash,
          heading,
          kpiCount: document.querySelectorAll('.kpiCard').length,
          kpiText,
          dateValue: dateInput?.value ?? null,
          dateFocused: Boolean(dateInput && active === dateInput),
          activeTag: active?.tagName ?? null,
          activeTestId: active?.getAttribute('data-testid') ?? null,
          colHeight: col ? Number(col.getBoundingClientRect().height.toFixed(2)) : null,
          canvasTop: wrap ? Number((wrap.getBoundingClientRect().top + window.scrollY).toFixed(2)) : null,
          canvasHeight: wrap ? Number(wrap.getBoundingClientRect().height.toFixed(2)) : null,
          scrollY: Math.round(window.scrollY),
          pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          failedText: failedEl?.textContent?.trim() ?? null,
          failedKind: failedEl?.getAttribute('data-error-kind') ?? null,
        };
      });

      // --- Part 1: chunk-503 (once) + external date focus + draft value + F5 recovery ---
      let mode: '503' | 'abort' | 'pass' = '503';
      let releaseChunk!: () => void;
      let chunkHeld = new Promise<void>(resolve => { releaseChunk = resolve; });
      let markChunkSeen!: () => void;
      let chunkSeen = new Promise<void>(resolve => { markChunkSeen = resolve; });

      await page.route(url => url.pathname.includes('/assets/RouteMapEngine-') && url.pathname.endsWith('.js'), async route => {
        if (mode === 'pass') {
          await route.continue();
          return;
        }
        simulatedChunkErrors.push(`${mode} ${new URL(route.request().url()).pathname}`);
        markChunkSeen();
        await chunkHeld;
        const currentMode = mode;
        mode = 'pass'; // fail once, then allow user F5 recovery
        if (currentMode === '503') {
          await route.fulfill({status: 503, contentType: 'text/plain', body: 'Simulated chunk 503'});
        } else {
          await route.abort('failed');
        }
      });

      await page.goto(reportUrl, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeMapCanvasWrap').first()).toBeVisible({timeout: 15000});
      await chunkSeen;

      const dateInput = page.locator('main input[type="date"]').first();
      await expect(dateInput).toBeVisible();
      await page.evaluate(y => window.scrollTo(0, y), vp.scrollTarget);
      await dateInput.focus();
      await dateInput.fill('2026-10-15');
      await page.evaluate(y => window.scrollTo(0, y), vp.scrollTarget);

      const before503 = await measurePage();
      releaseChunk();

      const failedBar = page.locator('[data-testid="route-map-failed"]');
      await expect(failedBar).toBeVisible({timeout: 10000});
      const after503 = await measurePage();
      console.log(`[3.2-C1b][${vp.tag}][chunk-503]`, JSON.stringify({before503, after503}));

      expect(after503.heading).toBe('Báo cáo dự án');
      expect(after503.kpiCount).toBe(before503.kpiCount);
      expect(after503.kpiText).toBe(before503.kpiText);
      expect(after503.hash).toBe(reportHash);
      expect(after503.dateFocused, `${vp.tag} chunk-503: external date focus must be preserved`).toBe(true);
      expect(after503.dateValue, `${vp.tag} chunk-503: unapplied draft date must be preserved`).toBe('2026-10-15');
      expect(after503.failedKind).toBe('chunk');
      expect(after503.failedText).toBe('Không tải được bản đồ. Bạn vẫn có thể xem phần còn lại của trang.');
      expect(Math.abs((after503.colHeight ?? 0) - (before503.colHeight ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs((after503.canvasTop ?? 0) - (before503.canvasTop ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs((after503.canvasHeight ?? 0) - (before503.canvasHeight ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs(after503.scrollY - before503.scrollY)).toBeLessThanOrEqual(1);
      expect(after503.pageOverflow).toBeLessThanOrEqual(1);
      await page.screenshot({path: info.outputPath(`routemap-32c1b-chunk503-${vp.tag}.png`)});

      // User-initiated F5 recovery -> keeps applied period & map becomes ready + zoomable
      await page.reload({waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      expect(await page.evaluate(() => window.location.hash)).toBe(reportHash);
      const zoomEl = page.locator('.reportRouteMapCol .routeDrawing').first();
      const zBefore = Number(await zoomEl.getAttribute('data-zoom') ?? '0');
      const zIn = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-in').first();
      await scrollBelowStickyHeader(page, zIn);
      await zIn.click();
      await expect.poll(async () => Number(await zoomEl.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
        .toBeGreaterThan(zBefore + 0.2);
      await page.screenshot({path: info.outputPath(`routemap-32c1b-f5-recovered-${vp.tag}.png`)});

      // --- Part 2: engine-abort (once) on fresh document load ---
      mode = 'abort';
      chunkHeld = new Promise<void>(resolve => { releaseChunk = resolve; });
      chunkSeen = new Promise<void>(resolve => { markChunkSeen = resolve; });

      await page.goto(`${BASE}/?c1bAbort=${vp.tag}${reportHash}`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeMapCanvasWrap').first()).toBeVisible({timeout: 15000});
      await chunkSeen;

      await page.evaluate(y => window.scrollTo(0, y), vp.scrollTarget);
      await dateInput.focus();
      await dateInput.fill('2026-10-20');
      await page.evaluate(y => window.scrollTo(0, y), vp.scrollTarget);

      const beforeAbort = await measurePage();
      releaseChunk();

      await expect(failedBar).toBeVisible({timeout: 10000});
      const afterAbort = await measurePage();
      console.log(`[3.2-C1b][${vp.tag}][engine-abort]`, JSON.stringify({beforeAbort, afterAbort}));

      expect(afterAbort.heading).toBe('Báo cáo dự án');
      expect(afterAbort.hash).toBe(reportHash);
      expect(afterAbort.dateFocused, `${vp.tag} engine-abort: external date focus preserved`).toBe(true);
      expect(afterAbort.dateValue, `${vp.tag} engine-abort: draft date preserved`).toBe('2026-10-20');
      expect(afterAbort.failedKind).toBe('chunk');
      expect(afterAbort.failedText).toBe('Không tải được bản đồ. Bạn vẫn có thể xem phần còn lại của trang.');
      expect(Math.abs((afterAbort.colHeight ?? 0) - (beforeAbort.colHeight ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs((afterAbort.canvasTop ?? 0) - (beforeAbort.canvasTop ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs(afterAbort.scrollY - beforeAbort.scrollY)).toBeLessThanOrEqual(1);
      await page.screenshot({path: info.outputPath(`routemap-32c1b-abort-${vp.tag}.png`)});

      // --- Part 3: Real WEBGL_lose_context.loseContext() focus matrix (external date, BODY after blur, toolbar Vệ tinh, HUD +90°) ---
      const loseRealWebgl = () => page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('.routeDrawing canvas');
        if (!canvas) return {triggered: false, isContextLost: false};
        const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | WebGL2RenderingContext | null;
        const ext = gl?.getExtension('WEBGL_lose_context');
        if (ext) {
          ext.loseContext();
          return {triggered: true, isContextLost: Boolean(gl?.isContextLost())};
        }
        canvas.dispatchEvent(new Event('webglcontextlost', {bubbles: false, cancelable: true}));
        return {triggered: true, isContextLost: false};
      });

      mode = 'pass';
      // 3a: External date input with draft -> stays on date input
      await page.goto(`${BASE}/?c1bWebglOut=${vp.tag}${reportHash}`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      await dateInput.focus();
      await dateInput.fill('2026-10-25');
      const glOut = await loseRealWebgl();
      await expect(failedBar).toBeVisible({timeout: 5000});
      const afterWebglExternal = await measurePage();
      expect(glOut.triggered).toBe(true);
      expect(afterWebglExternal.failedKind).toBe('webgl');
      expect(afterWebglExternal.dateFocused, `${vp.tag} WEBGL_lose_context external: focus must stay on date input`).toBe(true);
      expect(afterWebglExternal.dateValue).toBe('2026-10-25');

      // 3b: Toolbar Vệ tinh blurred onto BODY -> stays on BODY
      await page.goto(`${BASE}/?c1bWebglBody=${vp.tag}${reportHash}`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      const satBtnBody = page.locator('.routeMapToolbar').getByRole('button', {name: 'Vệ tinh'});
      await satBtnBody.focus();
      await satBtnBody.evaluate(el => (el as HTMLElement).blur());
      await loseRealWebgl();
      await expect(failedBar).toBeVisible({timeout: 5000});
      const afterWebglBody = await measurePage();
      expect(afterWebglBody.activeTag, `${vp.tag} WEBGL_lose_context after blur: focus stays on BODY`).toBe('BODY');

      // 3c: Toolbar Vệ tinh focused -> moves to route-map-failed, zoom controls hidden & inert
      await page.goto(`${BASE}/?c1bWebglToolbar=${vp.tag}${reportHash}`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      const satBtn = page.locator('.routeMapToolbar').getByRole('button', {name: 'Vệ tinh'});
      await scrollBelowStickyHeader(page, satBtn);
      await expect(page.locator('.reportRouteMapCol .maplibregl-ctrl-attrib').first()).toBeVisible({timeout: 5000});
      await satBtn.focus();
      const beforeGlToolbar = await measurePage();
      const glToolbar = await loseRealWebgl();
      await expect(failedBar).toBeVisible({timeout: 5000});
      const afterWebglToolbar = await measurePage();
      const zoomVisibleAfterFail = await page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-in').first().isVisible().catch(() => false);
      const scaleVisibleAfterFail = await page.locator('.reportRouteMapCol .maplibregl-ctrl-scale').first().isVisible().catch(() => false);
      const attribVisibleAfterFail = await page.locator('.reportRouteMapCol .maplibregl-ctrl-attrib').first().isVisible().catch(() => false);
      const drawingInertAfterFail = await page.locator('.reportRouteMapCol .routeDrawing').first().evaluate(el => (el as HTMLElement).inert === true || el.hasAttribute('inert'));
      expect(glToolbar.isContextLost, `${vp.tag}: real WEBGL_lose_context must report isContextLost=true`).toBe(true);
      expect(afterWebglToolbar.activeTestId, `${vp.tag} WEBGL_lose_context toolbar Vệ tinh: focus moves to failed bar`).toBe('route-map-failed');
      expect(afterWebglToolbar.failedText, `${vp.tag}: Reports WebGL failed bar must show general page continuation copy`).toBe('Không tải được bản đồ. Bạn vẫn có thể xem phần còn lại của trang.');
      expect(zoomVisibleAfterFail, `${vp.tag}: dead zoom controls must be hidden on WebGL fail`).toBe(false);
      expect(scaleVisibleAfterFail, `${vp.tag}: dead scale bar must be hidden on WebGL fail`).toBe(false);
      expect(attribVisibleAfterFail, `${vp.tag}: dead attribution control must be hidden on WebGL fail`).toBe(false);
      expect(drawingInertAfterFail, `${vp.tag}: dead map drawing must be inert`).toBe(true);
      expect(Math.abs(afterWebglToolbar.scrollY - beforeGlToolbar.scrollY)).toBeLessThanOrEqual(1);
      expect(Math.abs((afterWebglToolbar.colHeight ?? 0) - (beforeGlToolbar.colHeight ?? 0))).toBeLessThanOrEqual(1);
      await page.screenshot({path: info.outputPath(`routemap-32c1b-webgl-toolbar-${vp.tag}.png`)});

      // 3c-zoom: Zoom-in button focused -> moves to route-map-failed with preventScroll
      await page.goto(`${BASE}/?c1bWebglZoom=${vp.tag}${reportHash}`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      const zoomInFocusBtn = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-in').first();
      await scrollBelowStickyHeader(page, zoomInFocusBtn);
      await zoomInFocusBtn.focus();
      const yBeforeZoomGl = await page.evaluate(() => Math.round(window.scrollY));
      await loseRealWebgl();
      await expect(failedBar).toBeVisible({timeout: 5000});
      const afterWebglZoom = await measurePage();
      expect(afterWebglZoom.activeTestId, `${vp.tag} WEBGL_lose_context zoom-in: focus moves to failed bar`).toBe('route-map-failed');
      expect(Math.abs(afterWebglZoom.scrollY - yBeforeZoomGl)).toBeLessThanOrEqual(1);

      // 3d: HUD 180° +90° clicked near bottom (empty viewer via empty survey-tasks route) -> focus moves IN-PLACE to route-map-hud-failed inside viewport (below sticky header), 1 role=status, no "MapLibre"/missing-button text, canvas hidden keeping footprint, Tab reaches viewer action, Quét lại works
      await page.emulateMedia({reducedMotion: vp.tag === '1440' ? 'reduce' : 'no-preference'});
      let emptyRescanGets = 0;
      const emptyTasksHandler = async (route: import('@playwright/test').Route) => {
        emptyRescanGets++;
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
      };
      await page.route(url => url.pathname === `/api/v1/projects/${reportsId}/survey-tasks`, emptyTasksHandler);
      await page.goto(`${BASE}/?c1bWebglHud=${vp.tag}${reportHash}`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      const btn180Hud = page.locator('.routeMapToolbar').getByRole('button', {name: 'Góc nhìn 180°'});
      await scrollBelowStickyHeader(page, btn180Hud);
      await btn180Hud.click();
      const hudPlus90 = page.locator('.routeMap180Hud').getByRole('button', {name: '+90°'});
      await expect(hudPlus90).toBeVisible({timeout: 5000});
      await expect(page.locator('.surface180Panel.isEmpty')).toBeVisible({timeout: 15000});
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await hudPlus90.click();
      await expect(hudPlus90).toBeFocused();
      const beforeGlHud = await measurePage();
      const glHud = await loseRealWebgl();
      const hudFailed = page.locator('[data-testid="route-map-hud-failed"]');
      await expect(hudFailed).toBeVisible({timeout: 5000});
      await expect(hudFailed).toBeFocused({timeout: 3000});
      const afterWebglHud = await measurePage();
      const hudVisCheck = await page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('[data-testid="route-map-hud-failed"]')!;
        const header = document.querySelector<HTMLElement>('header, .workspaceTopbar, [role="banner"]');
        const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
        const r = el.getBoundingClientRect();
        const statusCount = document.querySelectorAll('.reportRouteMapCol .routeMap [role="status"]').length;
        const emptyText = document.querySelector<HTMLElement>('.surface180Panel')?.textContent ?? '';
        const topFailedText = document.querySelector<HTMLElement>('[data-testid="route-map-failed"]')?.textContent ?? '';
        const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
        const canvasHidden = canvas ? getComputedStyle(canvas).visibility === 'hidden' : true;
        return {
          top: Math.round(r.top),
          bottom: Math.round(r.bottom),
          headerBottom: Math.round(headerBottom),
          viewportH: window.innerHeight,
          inViewportBelowHeader: r.top >= headerBottom - 1 && r.bottom <= window.innerHeight + 1,
          statusCount,
          mentionsMapLibre: /MapLibre/i.test(emptyText),
          mentionsMissingVideoBtn: /video khảo sát gốc/i.test(emptyText),
          mentionsMissingSegmentPicker: /chọn đoạn theo lý trình/i.test(topFailedText),
          topFailedText: topFailedText.trim(),
          canvasHidden,
          hudCountAfter: document.querySelectorAll('.routeMap180Hud').length,
        };
      });

      // Press Tab from hudFailed -> must land on real interactive control inside surface180Panel (not dead HUD/zoom)
      await page.keyboard.press('Tab');
      const tabTargetInViewer = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        return {
          inViewer: Boolean(active && document.querySelector('.surface180Panel')?.contains(active)),
          text: active?.textContent?.trim() ?? '',
        };
      });
      const getsBeforeRescan = emptyRescanGets;
      const rescanBtn = page.locator('.surface180Panel').getByRole('button', {name: /Quét lại ảnh AI/i});
      await expect(rescanBtn).toBeVisible();
      await rescanBtn.click();
      await expect.poll(() => emptyRescanGets, {timeout: 5000}).toBe(getsBeforeRescan + 1);
      await expect(page.locator('.surface180Panel.isEmpty')).toBeVisible({timeout: 10000});
      await page.unroute(url => url.pathname === `/api/v1/projects/${reportsId}/survey-tasks`, emptyTasksHandler);
      await page.emulateMedia({reducedMotion: 'no-preference'});

      console.log(`[3.2-C1b][${vp.tag}][webgl-real-focus]`, JSON.stringify({
        externalDateFocused: afterWebglExternal.dateFocused,
        bodyAfterBlurTag: afterWebglBody.activeTag,
        toolbarMovedToFailed: afterWebglToolbar.activeTestId === 'route-map-failed',
        zoomMovedToFailed: afterWebglZoom.activeTestId === 'route-map-failed',
        zoomVisibleAfterFail,
        drawingInertAfterFail,
        hudMovedInPlace: afterWebglHud.activeTestId === 'route-map-hud-failed',
        hudVisCheck,
        tabTargetInViewer,
        hudColDelta: Number(Math.abs((afterWebglHud.colHeight ?? 0) - (beforeGlHud.colHeight ?? 0)).toFixed(2)),
        hudScrollDelta: Math.abs(afterWebglHud.scrollY - beforeGlHud.scrollY),
      }));

      expect(glHud.isContextLost).toBe(true);
      expect(afterWebglHud.activeTestId, `${vp.tag} WEBGL_lose_context HUD +90°: focus moves in-place to route-map-hud-failed`).toBe('route-map-hud-failed');
      expect(hudVisCheck.inViewportBelowHeader, `${vp.tag}: HUD failed status must be visible inside viewport below sticky header`).toBe(true);
      expect(hudVisCheck.statusCount, `${vp.tag}: exactly 1 role=status announced`).toBe(1);
      expect(hudVisCheck.mentionsMapLibre, `${vp.tag}: empty viewer must not mention MapLibre`).toBe(false);
      expect(hudVisCheck.mentionsMissingVideoBtn, `${vp.tag}: empty viewer must not mention absent video khảo sát gốc`).toBe(false);
      expect(hudVisCheck.mentionsMissingSegmentPicker, `${vp.tag}: Reports failed bar must not mention absent segment picker`).toBe(false);
      expect(hudVisCheck.canvasHidden, `${vp.tag}: broken WebGL canvas must be visibility:hidden`).toBe(true);
      expect(hudVisCheck.hudCountAfter, `${vp.tag}: dead HUD controls must be removed`).toBe(0);
      expect(tabTargetInViewer.inViewer, `${vp.tag}: Tab from HUD failed status must land inside surface viewer`).toBe(true);
      expect(Math.abs((afterWebglHud.colHeight ?? 0) - (beforeGlHud.colHeight ?? 0)), `${vp.tag} HUD 180° WebGL lost: <=1px colHeight shift`).toBeLessThanOrEqual(1);
      expect(Math.abs(afterWebglHud.scrollY - beforeGlHud.scrollY), `${vp.tag} HUD 180° WebGL lost: <=1px scroll shift`).toBeLessThanOrEqual(1);
      await page.screenshot({path: info.outputPath(`routemap-32c1b-webgl-hud180-${vp.tag}.png`)});

      const expectedSimulated = errors.filter(e => e.includes('/assets/RouteMapEngine-'));
      const unexpectedErrors = errors.filter(e => !e.includes('/assets/RouteMapEngine-'));
      console.log(`[3.2-C1b][${vp.tag}][errors]`, JSON.stringify({simulatedChunkErrors, expectedSimulated, unexpectedErrors}));
      expect(simulatedChunkErrors.length).toBe(2);
      expect(unexpectedErrors, `${vp.tag}: 0 unexpected pageerror/API 4xx-5xx`).toEqual([]);
    });
  }
});

test.describe('Task 3.2-C2.1 — Bàn phím RoadSurface180Viewer (pan/course/viewer) trên Docker thật 48 phát hiện', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    for (const motion of ['no-preference', 'reduce'] as const) {
      test(`3.2-C2.1 [Docker thật 48 phát hiện] — ${vp.tag} (${motion}) pan/course/viewer keyboard trước & sau mất WebGL thật`, async ({page}, info) => {
        test.setTimeout(90000);
        await page.setViewportSize({width: vp.w, height: vp.h});
        await page.emulateMedia({reducedMotion: motion});
        const {reportsId} = await getDockerProjects(page);
        const errors = observeUnexpectedErrors(page);
        const writeRequests: string[] = [];
        page.on('request', req => {
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
            writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
          }
        });

        const reportUrl = `${BASE}/?c21=${vp.tag}-${motion}#/${reportsId}/reports`;
        await page.goto(reportUrl, {waitUntil: 'domcontentloaded'});
        await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});

        const btn180 = page.locator('.routeMapToolbar').getByRole('button', {name: 'Góc nhìn 180°'});
        await scrollBelowStickyHeader(page, btn180);
        await btn180.click();

        const panel = page.locator('.surface180Panel');
        await expect(panel).toBeVisible({timeout: 15000});
        await expect(page.locator('.surface180Counter')).toHaveText(/^Ảnh 1 \/ \d+$/, {timeout: 30000});

        const readViewer = () => page.evaluate(() => {
          const p = document.querySelector<HTMLElement>('.surface180Panel')!;
          const counter = p.querySelector<HTMLElement>('.surface180Counter')?.textContent?.trim() ?? '';
          const totalMatch = counter.match(/Ảnh (\d+) \/ (\d+)/);
          const idx = totalMatch ? Number(totalMatch[1]) - 1 : -1;
          const total = totalMatch ? Number(totalMatch[2]) : 0;
          const thumbs = Array.from(p.querySelectorAll<HTMLElement>('.surface180Thumb'));
          const activeThumbIndex = thumbs.findIndex(t => t.getAttribute('aria-current') === 'true');
          const courseSlider = p.querySelector<HTMLInputElement>('input[aria-label="Lướt dọc các ảnh bề mặt đường AI cắt"]')!;
          const panSlider = p.querySelector<HTMLInputElement>('input[aria-label="Lia góc quan sát bề mặt 180 độ"]')!;
          const canvas = p.querySelector<HTMLElement>('.surface180Canvas');
          const img = p.querySelector<HTMLImageElement>('.surface180Canvas img');
          const zoomLabel = p.querySelector<HTMLElement>('.surface180ZoomLabel')?.textContent?.trim() ?? '';
          const videoLink = p.querySelector<HTMLAnchorElement>('.surface180Tools a.surface180Link')?.getAttribute('href') ?? '';
          const active = document.activeElement as HTMLElement | null;
          return {
            counter,
            idx,
            total,
            activeThumbIndex,
            courseValue: Number(courseSlider.value),
            panValue: Number(panSlider.value),
            transform: canvas?.style.transform ?? '',
            frameSrc: img?.getAttribute('src') ?? '',
            zoomLabel,
            videoLink,
            activeAriaLabel: active?.getAttribute('aria-label') ?? null,
            activeIsPanel: active === p,
            scrollY: Math.round(window.scrollY),
            hash: window.location.hash,
          };
        });

        // Step 1: Click Next -> Ảnh 2 / N
        const nextBtn = panel.getByRole('button', {name: 'Ảnh bề mặt tiếp theo'});
        await scrollBelowStickyHeader(page, nextBtn);
        await nextBtn.click();
        const at2 = await readViewer();
        expect(at2.total).toBeGreaterThanOrEqual(2);
        expect(at2.idx).toBe(1);
        expect(at2.activeThumbIndex).toBe(1);
        expect(at2.courseValue).toBe(1);

        // Step 2: Click Pan slider at ~65%, then ArrowRight (+1°), ArrowLeft (-1°), Home (-90°), End (+90°)
        const panSlider = panel.locator('input[aria-label="Lia góc quan sát bề mặt 180 độ"]');
        await scrollBelowStickyHeader(page, panSlider);
        const panBox = (await panSlider.boundingBox())!;
        await page.mouse.click(panBox.x + panBox.width * 0.65, panBox.y + panBox.height / 2);
        const panAfterClick = await readViewer();
        expect(panAfterClick.panValue).toBeGreaterThan(0);

        await page.keyboard.press('ArrowRight');
        const panAfterRight = await readViewer();
        expect(panAfterRight.panValue, `${vp.tag} ${motion}: pan ArrowRight +1°`).toBe(panAfterClick.panValue + 1);
        expect(panAfterRight.transform).not.toBe(panAfterClick.transform);
        expect(panAfterRight.idx, `${vp.tag} ${motion}: pan ArrowRight must NOT change image`).toBe(1);
        expect(panAfterRight.activeThumbIndex).toBe(1);
        expect(panAfterRight.courseValue).toBe(1);
        expect(panAfterRight.activeAriaLabel).toBe('Lia góc quan sát bề mặt 180 độ');
        expect(Math.abs(panAfterRight.scrollY - panAfterClick.scrollY)).toBeLessThanOrEqual(1);
        expect(panAfterRight.hash).toBe(panAfterClick.hash);

        await page.keyboard.press('ArrowLeft');
        const panAfterLeft = await readViewer();
        expect(panAfterLeft.panValue).toBe(panAfterClick.panValue);
        expect(panAfterLeft.idx).toBe(1);

        await page.keyboard.press('Home');
        expect((await readViewer()).panValue).toBe(-90);
        await page.keyboard.press('End');
        const panAtEnd = await readViewer();
        expect(panAtEnd.panValue).toBe(90);
        expect(panAtEnd.idx).toBe(1);

        // Step 3: Immediate transition from pan End (+90°) -> course ArrowRight (no artificial wait!)
        const courseSlider = panel.locator('input[aria-label="Lướt dọc các ảnh bề mặt đường AI cắt"]');
        await courseSlider.focus();
        await page.keyboard.press('ArrowRight');
        const courseAfterRightImmediate = await readViewer();
        await page.waitForTimeout(340);
        const courseAfterRight = await readViewer();
        expect(courseAfterRightImmediate.idx).toBe(2);
        expect(courseAfterRight.idx).toBe(2);
        expect(courseAfterRight.activeThumbIndex).toBe(2);
        expect(courseAfterRight.courseValue).toBe(2);
        expect(courseAfterRightImmediate.panValue, `${vp.tag} ${motion}: immediate course ArrowRight keeps pan=+90°`).toBe(90);
        expect(courseAfterRight.panValue, `${vp.tag} ${motion}: settled course ArrowRight keeps pan=+90°`).toBe(90);
        expect(await page.locator('.routeDrawing').first().getAttribute('data-bearing-offset')).toBe('90');

        // Verify the REAL map camera actually reached +90° (not frozen mid-ease by focusFrame):
        // a 6px right-drag (> MapLibre 3px clickTolerance, ~5° delta) must stay near +85° (if focusFrame froze bearing mid-flight, it snaps far away!)
        const mapCanvas = page.locator('.routeDrawing canvas').first();
        await scrollBelowStickyHeader(page, mapCanvas);
        const canvasBox = (await mapCanvas.boundingBox())!;
        await page.mouse.move(canvasBox.x + canvasBox.width / 2, canvasBox.y + canvasBox.height / 2);
        await page.mouse.down({button: 'right'});
        await page.mouse.move(canvasBox.x + canvasBox.width / 2 + 6, canvasBox.y + canvasBox.height / 2, {steps: 3});
        await page.mouse.up({button: 'right'});
        await page.waitForTimeout(80);
        const panAfterEndCourseNudge = await readViewer();
        expect(panAfterEndCourseNudge.panValue, `${vp.tag} ${motion}: map camera bearing must have reached +90° after End->course ArrowRight (got ${panAfterEndCourseNudge.panValue}°)`).toBeGreaterThanOrEqual(80);

        // Step 3a: Real human cadence where previous sweep timer overlaps next sweep + frame change:
        // Home (-90°) -> 80ms -> End (+90°) -> 95ms -> course ArrowRight (focusFrame mid-ease) must NEVER drop +90°!
        await scrollBelowStickyHeader(page, panSlider);
        await panSlider.focus();
        await page.keyboard.press('Home');
        await page.waitForTimeout(80);
        await page.keyboard.press('End');
        await page.waitForTimeout(95);
        await courseSlider.focus();
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(340);
        const afterCadenceSweep = await readViewer();
        expect(afterCadenceSweep.idx, 'Cadence Home->80ms->End->95ms->course ArrowRight advances frame').toBe(3);
        expect(afterCadenceSweep.panValue, 'Cadence Home->80ms->End->95ms->course ArrowRight must NOT drop +90°').toBe(90);
        await page.screenshot({path: info.outputPath(`routemap-32c21-pan-key-${vp.tag}-${motion}.png`)});

        // Step 3b: Rapid consecutive pan sweeps + flipDirection overlapping prior sweep -> immediate course frame change
        const hud = page.locator('.routeMap180Hud');
        await hud.getByRole('button', {name: '-90°', exact: true}).click();
        await hud.getByRole('button', {name: '+90°', exact: true}).click();
        await courseSlider.focus();
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(340);
        const afterRapidSweepCourse = await readViewer();
        expect(afterRapidSweepCourse.idx, 'Rapid -90°/+90° -> course ArrowRight advances frame').toBe(4);
        expect(afterRapidSweepCourse.panValue, 'Rapid -90°/+90° -> course ArrowRight preserves +90°').toBe(90);
        expect(await page.locator('.routeDrawing').first().getAttribute('data-bearing-offset')).toBe('90');

        // Prior sweep (-90°) -> 80ms -> flipDirection (350ms) -> 95ms -> course ArrowRight must preserve 0° & finish 180° flip
        await hud.getByRole('button', {name: '-90°', exact: true}).click();
        await page.waitForTimeout(80);
        await hud.getByRole('button', {name: 'Đảo chiều'}).click();
        await page.waitForTimeout(95);
        await courseSlider.focus();
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(420);
        const afterFlipCourse = await readViewer();
        expect(afterFlipCourse.idx, 'flipDirection -> course ArrowRight advances frame').toBe(5);
        expect(afterFlipCourse.panValue, 'flipDirection -> course ArrowRight preserves 0° offset').toBe(0);
        expect(await page.locator('.routeDrawing').first().getAttribute('data-bearing-offset')).toBe('0');

        // Verify real map camera completed the 180° flip via 6px right-drag (> 3px clickTolerance, ~5° delta -> stays within ±10° of 0°)
        await scrollBelowStickyHeader(page, mapCanvas);
        const flipCanvasBox = (await mapCanvas.boundingBox())!;
        await page.mouse.move(flipCanvasBox.x + flipCanvasBox.width / 2, flipCanvasBox.y + flipCanvasBox.height / 2);
        await page.mouse.down({button: 'right'});
        await page.mouse.move(flipCanvasBox.x + flipCanvasBox.width / 2 + 6, flipCanvasBox.y + flipCanvasBox.height / 2, {steps: 3});
        await page.mouse.up({button: 'right'});
        await page.waitForTimeout(80);
        const afterFlipNudge = await readViewer();
        expect(Math.abs(afterFlipNudge.panValue), `${vp.tag} ${motion}: map camera must finish 180° flip after flipDirection->course ArrowRight (got ${afterFlipNudge.panValue}°)`).toBeLessThanOrEqual(10);

        // Real manual map drag-rotate (55px right-click drag on canvas) must STILL rotate bearing & sync angleOffset
        await page.mouse.move(flipCanvasBox.x + flipCanvasBox.width / 2, flipCanvasBox.y + flipCanvasBox.height / 2);
        await page.mouse.down({button: 'right'});
        await page.mouse.move(flipCanvasBox.x + flipCanvasBox.width / 2 + 55, flipCanvasBox.y + flipCanvasBox.height / 2, {steps: 6});
        await page.mouse.up({button: 'right'});
        await page.waitForTimeout(120);
        const afterManualDrag = await readViewer();
        expect(Math.abs(afterManualDrag.panValue - afterFlipNudge.panValue), 'Real manual right-drag rotation on canvas must still update angleOffset').toBeGreaterThanOrEqual(15);
        expect(Math.abs(afterManualDrag.panValue), 'Manual drag rotation stays clamped within [-90, 90]').toBeLessThanOrEqual(90);

        // Restore pan=+90° via End before continuing to Step 4 (End on course) & Step 5 (WebGL loss)
        await scrollBelowStickyHeader(page, panSlider);
        await panSlider.focus();
        await page.keyboard.press('End');
        await courseSlider.focus();
        await page.keyboard.press('End');
        await page.waitForTimeout(340);
        const courseAtLast = await readViewer();
        expect(courseAtLast.idx).toBe(courseAtLast.total - 1);
        expect(courseAtLast.activeThumbIndex).toBe(courseAtLast.total - 1);
        expect(courseAtLast.panValue).toBe(90);

        // Step 4: Viewer section focus -> both boundaries, 1-step navigation, modifier keys defaultPrevented=false, Home native scroll
        await panel.focus();
        const atLastBoundaryBefore = await readViewer();
        await page.keyboard.press('ArrowRight'); // upper boundary
        const atLastBoundaryAfter = await readViewer();
        expect(atLastBoundaryAfter.idx).toBe(atLastBoundaryBefore.idx);
        expect(atLastBoundaryAfter.activeIsPanel).toBe(true);
        expect(Math.abs(atLastBoundaryAfter.scrollY - atLastBoundaryBefore.scrollY)).toBeLessThanOrEqual(1);

        await page.keyboard.press('ArrowLeft'); // step back 1 from last
        const steppedBack = await readViewer();
        expect(steppedBack.idx).toBe(atLastBoundaryBefore.idx - 1);
        expect(steppedBack.activeIsPanel).toBe(true);

        // Jump to first frame via course slider Home, then test lower boundary ArrowLeft on panel
        await courseSlider.focus();
        await page.keyboard.press('Home');
        expect((await readViewer()).idx).toBe(0);
        await panel.focus();
        const atFirstBefore = await readViewer();
        await page.keyboard.press('ArrowLeft'); // lower boundary
        const atFirstAfter = await readViewer();
        expect(atFirstAfter.idx).toBe(0);
        expect(atFirstAfter.activeIsPanel).toBe(true);
        expect(Math.abs(atFirstAfter.scrollY - atFirstBefore.scrollY)).toBeLessThanOrEqual(1);

        // Modifier keys on panel must NOT be defaultPrevented by viewer handler
        const modLog = await page.evaluate(() => {
          const rec: {key: string; shift: boolean; ctrl: boolean; defaultPrevented: boolean}[] = [];
          (window as unknown as {__c21Mods?: typeof rec}).__c21Mods = rec;
          const handler = (ev: KeyboardEvent) => {
            if (ev.key === 'ArrowRight' && (ev.shiftKey || ev.ctrlKey)) {
              rec.push({key: ev.key, shift: ev.shiftKey, ctrl: ev.ctrlKey, defaultPrevented: ev.defaultPrevented});
            }
          };
          window.addEventListener('keydown', handler, false);
          (window as unknown as {__c21Cleanup?: () => void}).__c21Cleanup = () => window.removeEventListener('keydown', handler, false);
          return true;
        });
        expect(modLog).toBe(true);
        await page.keyboard.press('Shift+ArrowRight');
        await page.keyboard.press('Control+ArrowRight');
        const modResults = await page.evaluate(() => {
          (window as unknown as {__c21Cleanup?: () => void}).__c21Cleanup?.();
          return (window as unknown as {__c21Mods?: {key: string; shift: boolean; ctrl: boolean; defaultPrevented: boolean}[]}).__c21Mods ?? [];
        });
        expect(modResults.length).toBe(2);
        expect(modResults.every(m => m.defaultPrevented === false)).toBe(true);
        expect((await readViewer()).idx, 'Modifier ArrowRight must NOT change frame').toBe(0);

        // Home on panel -> native page scroll to top (does not change frame)
        const scrollBeforeHome = (await readViewer()).scrollY;
        expect(scrollBeforeHome).toBeGreaterThan(50);
        await page.keyboard.press('Home');
        await expect.poll(async () => await page.evaluate(() => Math.round(window.scrollY)), {timeout: 3000})
          .toBeLessThan(scrollBeforeHome);
        expect((await readViewer()).idx).toBe(0);

        // Step 5: Real WEBGL_lose_context.loseContext() -> real click Next + Zoom + pan/course keyboard still work
        await scrollBelowStickyHeader(page, panel);
        const glLost = await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('.routeDrawing canvas');
          const gl = (canvas?.getContext('webgl2') ?? canvas?.getContext('webgl')) as WebGLRenderingContext | WebGL2RenderingContext | null;
          const ext = gl?.getExtension('WEBGL_lose_context');
          if (!ext) return false;
          ext.loseContext();
          return Boolean(gl?.isContextLost());
        });
        expect(glLost).toBe(true);
        await expect(page.locator('.routeMap[data-map-failed="true"]')).toBeVisible({timeout: 5000});

        await nextBtn.click();
        await panel.getByRole('button', {name: 'Phóng to ảnh bề mặt đường'}).click();
        const afterLostClick = await readViewer();
        expect(afterLostClick.idx).toBe(1);
        expect(afterLostClick.zoomLabel).toBe('150%');
        expect(afterLostClick.videoLink).toContain(`#/${reportsId}/dataset/`);

        await panSlider.focus();
        await page.keyboard.press('ArrowLeft');
        const afterLostPan = await readViewer();
        expect(afterLostPan.panValue).toBe(89);
        expect(afterLostPan.idx).toBe(1);
        expect(afterLostPan.transform).not.toBe(afterLostClick.transform);

        await courseSlider.focus();
        await page.keyboard.press('ArrowRight');
        const afterLostCourse = await readViewer();
        expect(afterLostCourse.idx).toBe(2);
        expect(afterLostCourse.activeThumbIndex).toBe(2);
        expect(afterLostCourse.panValue).toBe(89);

        await page.screenshot({path: info.outputPath(`routemap-32c21-webgl-lost-pan-${vp.tag}-${motion}.png`)});

        console.log(`[3.2-C2.1][${vp.tag}][${motion}]`, JSON.stringify({
          panClickToRight: [panAfterClick.panValue, panAfterRight.panValue],
          endToCourse: {
            before: {idx: panAtEnd.idx, pan: panAtEnd.panValue},
            immediate: {idx: courseAfterRightImmediate.idx, pan: courseAfterRightImmediate.panValue},
            settled: {idx: courseAfterRight.idx, pan: courseAfterRight.panValue},
            afterNudgePan: panAfterEndCourseNudge.panValue,
          },
          cadenceSweepToCourse: {idx: afterCadenceSweep.idx, pan: afterCadenceSweep.panValue},
          rapidSweepToCourse: {idx: afterRapidSweepCourse.idx, pan: afterRapidSweepCourse.panValue},
          flipToCourse: {idx: afterFlipCourse.idx, pan: afterFlipCourse.panValue, afterNudgePan: afterFlipNudge.panValue},
          manualDragPan: afterManualDrag.panValue,
          modResults,
          afterLost: {idx: afterLostCourse.idx, total: afterLostCourse.total, pan: afterLostCourse.panValue, zoom: afterLostClick.zoomLabel, frameSrc: afterLostCourse.frameSrc},
          writeRequests,
        }));

        expect(writeRequests, `${vp.tag} ${motion}: 0 write requests`).toEqual([]);
        expect(errors, `${vp.tag} ${motion}: 0 unexpected errors`).toEqual([]);
      });

      test(`3.2-C2.1b [Docker thật ảnh + Mock GET telemetry PAIRED_SRT] — ${vp.tag} (${motion}) focusFrame giữ góc camera thật sau End/Home/Đảo chiều`, async ({page}, info) => {
        test.setTimeout(90000);
        await page.setViewportSize({width: vp.w, height: vp.h});
        await page.emulateMedia({reducedMotion: motion});
        const {reportsId} = await getDockerProjects(page);
        const errors = observeUnexpectedErrors(page);
        const writeRequests: string[] = [];
        const loadedBundles: string[] = [];
        page.on('request', req => {
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
            writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
          }
        });
        page.on('response', res => {
          const name = new URL(res.url()).pathname.split('/').at(-1) ?? '';
          if (/^(Operations|RouteMap(?:Engine)?|maplibre-gl)-[^/]+\.js$/.test(name)) loadedBundles.push(name);
        });

        const workById = new Map<string, {currentAttemptId?: string; sourceVideoFileId?: string}>();
        await page.route(url => /^\/api\/v1\/projects\/[^/]+\/ai-videos(?:\/[^/]+\/telemetry)?$/.test(url.pathname), async route => {
          if (route.request().method() !== 'GET') return route.fallback();
          const path = new URL(route.request().url()).pathname;
          if (path.endsWith('/ai-videos')) {
            const upstream = await route.fetch();
            if (upstream.ok()) {
              const payload = await upstream.json() as {items?: Array<{workId: string; currentAttemptId?: string; sourceVideoFileId?: string}>};
              for (const work of payload.items ?? []) workById.set(work.workId, work);
            }
            return route.fulfill({response: upstream});
          }
          const workId = path.split('/').at(-2) ?? '';
          const work = workById.get(workId);
          if (!work?.currentAttemptId || !work.sourceVideoFileId) return route.fallback();
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              workId,
              attemptId: work.currentAttemptId,
              sourceVideoFileId: work.sourceVideoFileId,
              positionMeaning: 'DRONE_REFERENCE_NOT_GROUND_LOCATION',
              measuredTelemetryStatus: 'PAIRED_SRT',
              intervals: [{startMs: 0, endMs: 3600000, latitude: 10.76, longitude: 106.69}],
            }),
          });
        });

        await page.goto(`${BASE}/?c21b=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});

        const mapModule = loadedBundles.find(name => name.startsWith('maplibre-gl-'));
        expect(mapModule, 'Must resolve maplibre-gl chunk').toBeTruthy();
        await page.evaluate(async moduleName => {
          const mod = await import('/assets/' + moduleName);
          const MapClass = Object.values(mod).find((value: unknown) => Boolean((value as {prototype?: {getBearing?: unknown; getCanvas?: unknown}})?.prototype?.getBearing && (value as {prototype?: {getCanvas?: unknown}})?.prototype?.getCanvas)) as {prototype: {easeTo: (...a: unknown[]) => unknown}};
          if (!MapClass) throw Error('No MapLibre Map export');
          const orig = MapClass.prototype.easeTo;
          MapClass.prototype.easeTo = function(options: {center?: unknown; bearing?: number}, ...rest: unknown[]) {
            if ((this as {getCanvas: () => HTMLElement}).getCanvas().closest('.reportRouteMapCol')) {
              const w = window as unknown as {__c21bMap?: unknown; __c21bMoves?: Array<{frameCenter: boolean; bearing: number | null}>};
              w.__c21bMap = this;
              w.__c21bMoves ??= [];
              w.__c21bMoves.push({frameCenter: Boolean(options?.center), bearing: options?.bearing ?? null});
            }
            return orig.call(this, options, ...rest);
          };
        }, mapModule!);

        const btn180 = page.locator('.routeMapToolbar').getByRole('button', {name: 'Góc nhìn 180°'});
        await scrollBelowStickyHeader(page, btn180);
        await btn180.click();
        const pan = page.getByRole('slider', {name: 'Lia góc quan sát bề mặt 180 độ'});
        const course = page.getByRole('slider', {name: 'Lướt dọc các ảnh bề mặt đường AI cắt'});
        await expect(pan).toBeVisible({timeout: 25000});
        await page.waitForFunction(() => {
          const m = (window as unknown as {__c21bMap?: {isMoving: () => boolean}}).__c21bMap;
          return Boolean(m && !m.isMoving());
        });

        const readCam = () => page.evaluate(() => {
          const w = window as unknown as {__c21bMap: {getBearing: () => number; isMoving: () => boolean}; __c21bMoves: Array<{frameCenter: boolean; bearing: number | null}>};
          return {
            bearing: w.__c21bMap.getBearing(),
            ui: Number((document.querySelector('.routeDrawing') as HTMLElement).dataset.bearingOffset),
            frame: Number((document.querySelector('input[aria-label="Lướt dọc các ảnh bề mặt đường AI cắt"]') as HTMLInputElement).value),
            lastMove: w.__c21bMoves.at(-1) ?? null,
          };
        });
        const waitStop = () => page.waitForFunction(() => !(window as unknown as {__c21bMap: {isMoving: () => boolean}}).__c21bMap.isMoving());
        const angDist = (a: number, b: number) => Math.abs((((a - b + 180) % 360) + 360) % 360 - 180);
        const norm = (a: number) => ((((a + 180) % 360) + 360) % 360 - 180);

        const base = (await readCam()).bearing;
        const trials: Array<{turn: string | number; expected: number; actual: number; ui: number; frame: number; frameCenter: boolean; error: number}> = [];
        for (const turn of [0, 1, 2, 3]) {
          const offset = turn % 2 ? -90 : 90;
          await pan.focus();
          await page.keyboard.press(offset === 90 ? 'Home' : 'End');
          await waitStop();
          await page.keyboard.press(offset === 90 ? 'End' : 'Home');
          await course.focus();
          await page.keyboard.press('ArrowRight');
          await waitStop();
          const st = await readCam();
          const expected = norm(base + offset);
          const err = Number(angDist(st.bearing, expected).toFixed(3));
          trials.push({turn, expected: Number(expected.toFixed(2)), actual: Number(st.bearing.toFixed(2)), ui: st.ui, frame: st.frame, frameCenter: Boolean(st.lastMove?.frameCenter), error: err});
          expect(st.lastMove?.frameCenter, `Turn ${turn}: focusFrame must have fired with center`).toBe(true);
          expect(st.ui, `Turn ${turn}: UI offset stays ${offset}`).toBe(offset);
          expect(st.frame, `Turn ${turn}: frame advances`).toBe(turn + 1);
          expect(err, `Turn ${turn}: actual camera bearing must match expected within 0.1°`).toBeLessThanOrEqual(0.1);
        }

        await page.locator('.routeMap180Hud').getByRole('button', {name: 'Đảo chiều'}).click();
        await course.focus();
        await page.keyboard.press('ArrowRight');
        await waitStop();
        const afterFlip = await readCam();
        const expectedFlip = norm(base + 180);
        const flipErr = Number(angDist(afterFlip.bearing, expectedFlip).toFixed(3));
        trials.push({turn: 'flip', expected: Number(expectedFlip.toFixed(2)), actual: Number(afterFlip.bearing.toFixed(2)), ui: afterFlip.ui, frame: afterFlip.frame, frameCenter: Boolean(afterFlip.lastMove?.frameCenter), error: flipErr});
        expect(afterFlip.lastMove?.frameCenter, 'Flip: focusFrame must have fired with center').toBe(true);
        expect(afterFlip.ui).toBe(0);
        expect(afterFlip.frame).toBe(5);
        expect(flipErr, 'Flip + course ArrowRight must finish full 180° bearing').toBeLessThanOrEqual(0.1);
        await page.screenshot({path: info.outputPath(`routemap-32c21b-paired-bearing-${vp.tag}-${motion}.png`)});

        console.log(`[3.2-C2.1b][${vp.tag}][${motion}]`, JSON.stringify({trials, writeRequests}));
        expect(writeRequests).toEqual([]);
        expect(errors).toEqual([]);
      });
    }
  }
});

test.describe('Task 3.2-C2.2 — Ma trận trạng thái Báo cáo (Docker thật vs Mock GET), đo nút Đối chiếu & Smoke 390/1920', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    test(`3.2-C2.2a [Docker thật] — ${vp.tag} có dữ liệu, đo nút Đối chiếu (Sáng/Tối) & bấm thật, tên tiếng Việt dài (thường & reduce)`, async ({page}, info) => {
      test.setTimeout(90000);
      await page.setViewportSize({width: vp.w, height: vp.h});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);
      const writeRequests: string[] = [];
      page.on('request', req => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
          writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });

      // Find real Docker project with long Vietnamese name (RG-TN-MXARDNAR or longest name)
      const longProject = await page.evaluate(async () => {
        const res = await fetch('/api/v1/projects?limit=50', {credentials: 'include'});
        const data = await res.json();
        const items: {projectId?: string; id?: string; name?: string; code?: string}[] = data.items ?? [];
        const target = items.find(p => (p.code ?? '').includes('RG-TN-MXARDNAR'))
          ?? items.slice().sort((a, b) => (b.name?.length ?? 0) - (a.name?.length ?? 0))[0];
        return target ? {id: target.projectId ?? target.id ?? '', name: target.name ?? ''} : null;
      });

      // Part 1: Real Docker Reports (Duong Kenh Dong) — measure "Đối chiếu" button Light & Dark + click real
      await page.emulateMedia({reducedMotion: vp.tag === '1440' ? 'reduce' : 'no-preference'});
      await page.goto(`${BASE}/?c22a=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});

      const measureCompareBtn = () => page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll<HTMLElement>('[role="tabpanel"] button:not([role="tab"])'))
          .filter(b => b.textContent?.trim() === 'Đối chiếu');
        const btn = btns[0];
        if (!btn) return null;
        const r = btn.getBoundingClientRect();
        const st = getComputedStyle(btn);
        const card = btn.closest<HTMLElement>('li, article, .panel, div') ?? btn.parentElement!;
        const cardBg = getComputedStyle(card).backgroundColor;
        const resolveRgba = (cssColor: string): [number, number, number, number] => {
          const c = document.createElement('canvas');
          c.width = 1; c.height = 1;
          const ctx = c.getContext('2d')!;
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = cssColor;
          ctx.fillRect(0, 0, 1, 1);
          const [rr, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
          return [rr, g, b, a / 255];
        };
        const blend = (fg: [number, number, number, number], bg: [number, number, number, number]): [number, number, number] => {
          const a = fg[3];
          return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
        };
        const lum = ([rr, g, b]: [number, number, number]) => {
          const c = [rr, g, b].map(v => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        };
        const pageBg = resolveRgba(getComputedStyle(document.body).backgroundColor);
        const cardComp = blend(resolveRgba(cardBg), pageBg[3] > 0 ? pageBg : [255, 255, 255, 1]);
        const btnBg = blend(resolveRgba(st.backgroundColor), [...cardComp, 1]);
        const btnFg = blend(resolveRgba(st.color), [...btnBg, 1]);
        const l1 = lum(btnFg), l2 = lum(btnBg);
        const contrast = Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
        return {
          fontSize: st.fontSize,
          height: Number(r.height.toFixed(2)),
          width: Number(r.width.toFixed(2)),
          color: st.color,
          cardBg,
          contrast,
          pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        };
      });

      const compareLight = await measureCompareBtn();
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      const compareDark = await measureCompareBtn();
      await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));

      // Real click "Đối chiếu" on "Tỷ lệ nghiệm thu sửa chữa" -> navigates to comparison tab with metric
      const compareBtnFirst = page.locator('[role="tabpanel"] button:not([role="tab"])', {hasText: /^Đối chiếu$/}).first();
      await scrollBelowStickyHeader(page, compareBtnFirst);
      await compareBtnFirst.click();
      await expect.poll(() => page.evaluate(() => window.location.hash), {timeout: 5000}).toContain('tab=comparison');
      const afterCompareHash = await page.evaluate(() => window.location.hash);

      // Part 2: Real Docker long Vietnamese project name
      let longViResult: {projectName: string; pageOverflow: number; headingClipped: boolean} | null = null;
      if (longProject?.id) {
        await page.goto(`${BASE}/?c22Long=${vp.tag}#/${longProject.id}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(page.locator('main h1')).toBeVisible({timeout: 15000});
        await page.waitForTimeout(400);
        longViResult = await page.evaluate(name => {
          const h1 = document.querySelector<HTMLElement>('main h1');
          return {
            projectName: name,
            pageOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            headingClipped: h1 ? h1.scrollWidth > h1.clientWidth + 2 : false,
          };
        }, longProject.name);
        expect(longViResult.pageOverflow).toBeLessThanOrEqual(1);
        expect(longViResult.headingClipped).toBe(false);
        await page.screenshot({path: info.outputPath(`routemap-32c22-long-vi-${vp.tag}.png`)});
      }
      await page.emulateMedia({reducedMotion: 'no-preference'});

      console.log(`[3.2-C2.2a][${vp.tag}][docker]`, JSON.stringify({
        compareLight,
        compareDark,
        afterCompareHash,
        longViResult,
        writeRequests,
      }));
      expect(compareLight?.pageOverflow ?? 0).toBeLessThanOrEqual(1);
      expect(writeRequests).toEqual([]);
      expect(errors).toEqual([]);
    });

    test(`3.2-C2.2c [Fixture / Mock GET] — ${vp.tag} tải chậm, rỗng, 503→Thử lại→200, 403 bản đồ riêng, 403 tổng hợp riêng & chỉ đọc`, async ({page}, info) => {
      test.setTimeout(90000);
      await page.setViewportSize({width: vp.w, height: vp.h});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);
      const writeRequests: string[] = [];
      const simulatedErrors: string[] = [];
      page.on('request', req => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
          writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });

      const summaryPath = `/api/v1/projects/${reportsId}/reports/summary`;
      const geomSubPath = `/api/v1/projects/${reportsId}/road-geometry-submission`;

      // 1) Slow load (reports/summary 350ms)
      let summaryMode: 'slow' | 'empty' | '503-once' | '403' | 'pass' = 'slow';
      let geomMode: '404' | '403' | 'pass' = 'pass';
      let summaryCalls = 0;

      await page.route(url => url.pathname === summaryPath, async route => {
        summaryCalls++;
        if (summaryMode === 'pass') { await route.continue(); return; }
        if (summaryMode === 'slow') {
          await new Promise(r => setTimeout(r, 350));
          await route.continue();
          return;
        }
        if (summaryMode === 'empty') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({projectId: reportsId, generatedAtUtc: '2026-12-01T00:00:00Z', metrics: []}),
          });
          return;
        }
        if (summaryMode === '503-once') {
          simulatedErrors.push(`503 ${summaryPath}`);
          summaryMode = 'pass';
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Service Unavailable'})});
          return;
        }
        if (summaryMode === '403') {
          simulatedErrors.push(`403 ${summaryPath}`);
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
        }
      });

      await page.route(url => url.pathname === geomSubPath, async route => {
        if (geomMode === 'pass') { await route.continue(); return; }
        if (geomMode === '404') {
          simulatedErrors.push(`404 ${geomSubPath}`);
          await route.fulfill({status: 404, contentType: 'application/json', body: JSON.stringify({message: 'Not Found'})});
          return;
        }
        if (geomMode === '403') {
          simulatedErrors.push(`403 ${geomSubPath}`);
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
        }
      });

      // 1) Slow load -> settles cleanly + read-only map interaction (0 writes)
      await page.goto(`${BASE}/?c22Slow=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      await page.locator('.routeMapToolbar').getByRole('button', {name: 'Vệ tinh'}).click();
      await page.locator('.routeMapToolbar').getByRole('button', {name: 'Bản đồ nền'}).click();

      // 2) Empty state (empty metrics + 404 geometry)
      summaryMode = 'empty';
      geomMode = '404';
      await page.goto(`${BASE}/?c22Empty=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('main h1')).toBeVisible({timeout: 15000});
      await page.waitForTimeout(400);
      expect(await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth))).toBeLessThanOrEqual(1);
      await page.screenshot({path: info.outputPath(`routemap-32c22-empty-${vp.tag}.png`)});

      // 3) 503 -> Retry -> 200 on reports/summary
      summaryMode = '503-once';
      geomMode = 'pass';
      await page.goto(`${BASE}/?c22Retry=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      const alert503 = page.locator('main [role="alert"]').first();
      await expect(alert503).toBeVisible({timeout: 15000});
      const text503 = (await alert503.textContent()) ?? '';
      expect(text503, '503 alert must not leak raw HTTP code or UUID').not.toMatch(/\b503\b|[0-9a-f]{8}-[0-9a-f]{4}/i);
      const retryBtn = page.locator('main').getByRole('button', {name: /Thử tải lại|Thử lại/i}).first();
      await expect(retryBtn).toBeVisible();
      await retryBtn.click();
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      await expect(page.locator('main [role="alert"]')).toHaveCount(0);
      await page.screenshot({path: info.outputPath(`routemap-32c22-503-retry-${vp.tag}.png`)});

      // 4a) 403 on map geometry ONLY (reports/summary still 200 -> KPIs remain visible)
      summaryMode = 'pass';
      geomMode = '403';
      await page.goto(`${BASE}/?c22Map403=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('main h1')).toBeVisible({timeout: 15000});
      await expect(page.locator('main', {hasText: 'Hạng mục sửa chữa'})).toBeVisible({timeout: 15000});
      await page.waitForTimeout(400);
      const map403Text = (await page.locator('.reportRouteMapCol').textContent()) ?? '';
      expect(map403Text, 'Map 403 must not leak raw 403 or UUID').not.toMatch(/\b403\b|[0-9a-f]{8}-[0-9a-f]{4}/i);
      await page.screenshot({path: info.outputPath(`routemap-32c22-403-map-${vp.tag}.png`)});

      // 4b) 403 on reports/summary ONLY (map geometry still 200)
      summaryMode = '403';
      geomMode = 'pass';
      const callsBefore403 = summaryCalls;
      await page.goto(`${BASE}/?c22Sum403=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      const alert403 = page.locator('main [role="alert"]').first();
      await expect(alert403).toBeVisible({timeout: 15000});
      const text403 = (await alert403.textContent()) ?? '';
      expect(text403, 'Summary 403 alert must not leak raw 403 or UUID').not.toMatch(/\b403\b|[0-9a-f]{8}-[0-9a-f]{4}/i);
      await page.waitForTimeout(400);
      expect(summaryCalls - callsBefore403, '403 must not trigger retry loop').toBeLessThanOrEqual(2);
      await page.screenshot({path: info.outputPath(`routemap-32c22-403-summary-${vp.tag}.png`)});

      const unexpectedErrors = errors.filter(e => !e.includes(summaryPath) && !e.includes(geomSubPath));
      console.log(`[3.2-C2.2c][${vp.tag}][mock-get]`, JSON.stringify({
        simulatedErrors,
        unexpectedErrors,
        writeRequests,
      }));
      expect(writeRequests).toEqual([]);
      expect(unexpectedErrors).toEqual([]);
    });
  }

  test('3.2-C2.2b [Docker thật Smoke 390×844 & 1920×1080] — Báo cáo & Tuyến, 180°, Vệ tinh, Toàn tuyến, 5 mục DOM', async ({page}, info) => {
    test.setTimeout(90000);
    const {reportsId, geometryId} = await getDockerProjects(page);
    const errors = observeUnexpectedErrors(page);
    const writeRequests: string[] = [];
    page.on('request', req => {
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
        writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
      }
    });

    for (const vp of [{w: 390, h: 844, tag: '390', minH: 44}, {w: 1920, h: 1080, tag: '1920', minH: 40}]) {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await page.goto(`${BASE}/?c22Smoke=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      const geomRep = await measureMapGeometry(page, vp.minH);
      expect(geomRep.maxOverlapArea).toBe(0);
      expect(geomRep.pageOverflow).toBeLessThanOrEqual(1);
      await page.locator('.routeMapToolbar').getByRole('button', {name: 'Góc nhìn 180°'}).click();
      await expect(page.locator('.routeMap180Hud')).toBeVisible({timeout: 5000});
      await page.locator('.routeMapToolbar').getByRole('button', {name: 'Vệ tinh'}).click();
      await page.screenshot({path: info.outputPath(`routemap-32c22-smoke-${vp.tag}.png`)});
      await page.locator('.routeMapToolbar').getByRole('button', {name: 'Toàn tuyến'}).click();
      await expect(page.locator('.routeMap180Hud')).toHaveCount(0);

      await page.goto(`${BASE}/?c22SmokeGeo=${vp.tag}#/${geometryId}/geometry`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.routeDrawing[data-ready="true"]').first()).toBeVisible({timeout: 20000});
      const geomRoute = await measureMapGeometry(page, vp.minH);
      expect(geomRoute.maxOverlapArea).toBe(0);
      expect(geomRoute.pageOverflow).toBeLessThanOrEqual(1);
    }

    expect(writeRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
});

test.describe('Task R1-A — Trạng thái độc lập Báo cáo tổng hợp & Bản đồ tuyến, cột bổ sung, 403 & Focus Retry bàn phím', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    for (const motion of ['no-preference', 'reduce'] as const) {
      test(`R1-A [Docker thật + Mock GET] — ${vp.tag} (${motion}) loading/rỗng/503→503→200 focus retry, 403 độc lập & đồng thời, đổi kỳ giữ lớp/zoom`, async ({page, browser}, info) => {
        test.setTimeout(180000);
        await page.setViewportSize({width: vp.w, height: vp.h});
        await page.emulateMedia({reducedMotion: motion});
        const {reportsId} = await getDockerProjects(page);
        const errors = observeUnexpectedErrors(page);
        const writeRequests: string[] = [];
        const simulatedErrors: string[] = [];
        page.on('request', req => {
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
            writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
          }
        });

        const summaryPath = `/api/v1/projects/${reportsId}/reports/summary`;
        const geomSubPath = `/api/v1/projects/${reportsId}/road-geometry-submission`;
        const emptyDraftId = '00000000-0000-4000-8000-000000000099';
        const emptyDraftPath = `/api/v1/projects/${reportsId}/road-geometry-drafts/${emptyDraftId}`;
        const segDraftId = '00000000-0000-4000-8000-000000000101';
        const segSectionId = '00000000-0000-4000-8000-000000000102';
        const segVersionId = '00000000-0000-4000-8000-000000000103';
        const segSetId = '00000000-0000-4000-8000-000000000104';
        const segPolygonId = '00000000-0000-4000-8000-000000000105';
        const segDraftPath = `/api/v1/projects/${reportsId}/road-geometry-drafts/${segDraftId}`;
        const segRouteBase = `/api/v1/projects/${reportsId}/road-sections/${segSectionId}/versions/${segVersionId}`;
        const segPackagePath = `/api/v1/projects/${reportsId}/geometry-package`;
        const segLine = {
          type: 'LineString',
          coordinates: [
            [106.7000, 10.7700],
            [106.7040, 10.7700],
          ],
        };
        const segPolygon = {
          type: 'Polygon',
          coordinates: [[
            [106.7002, 10.7688],
            [106.7038, 10.7688],
            [106.7038, 10.7712],
            [106.7002, 10.7712],
            [106.7002, 10.7688],
          ]],
        };

        let summaryMode: 'hold-200' | 'hold-503' | '503' | 'empty' | '403' | 'pass' = 'hold-200';
        let geomMode: '403' | 'empty-draft' | 'published-segment' | 'pass' = 'pass';
        let geomSubRequests = 0;
        let releaseSummary!: () => void;
        let summaryHeld = new Promise<void>(resolve => { releaseSummary = resolve; });
        let markSummarySeen!: () => void;
        let summarySeen = new Promise<void>(resolve => { markSummarySeen = resolve; });

        const resetHold = (nextMode: 'hold-200' | 'hold-503') => {
          summaryMode = nextMode;
          summaryHeld = new Promise<void>(resolve => { releaseSummary = resolve; });
          summarySeen = new Promise<void>(resolve => { markSummarySeen = resolve; });
        };

        await page.route(url => url.pathname === summaryPath, async route => {
          if (summaryMode === 'pass') { await route.continue(); return; }
          if (summaryMode === 'hold-200') {
            markSummarySeen();
            await summaryHeld;
            await route.continue();
            return;
          }
          if (summaryMode === 'hold-503') {
            simulatedErrors.push(`503 ${summaryPath}`);
            markSummarySeen();
            await summaryHeld;
            await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Service Unavailable'})});
            return;
          }
          if (summaryMode === '503') {
            simulatedErrors.push(`503 ${summaryPath}`);
            await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Service Unavailable'})});
            return;
          }
          if (summaryMode === 'empty') {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({projectId: reportsId, generatedAtUtc: '2026-12-01T00:00:00Z', metrics: []}),
            });
            return;
          }
          if (summaryMode === '403') {
            simulatedErrors.push(`403 ${summaryPath}`);
            await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
          }
        });

        await page.route(url => url.pathname === geomSubPath, async route => {
          geomSubRequests += 1;
          if (geomMode === 'pass') { await route.continue(); return; }
          if (geomMode === 'empty-draft') {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({projectId: reportsId, draftId: emptyDraftId, status: 'DRAFT', version: '1'}),
            });
            return;
          }
          if (geomMode === 'published-segment') {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                projectId: reportsId,
                draftId: segDraftId,
                roadSectionId: segSectionId,
                confirmedRouteVersionId: segVersionId,
                status: 'CONFIRMED',
                version: '1',
              }),
            });
            return;
          }
          simulatedErrors.push(`403 ${geomSubPath}`);
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
        });

        await page.route(url => url.pathname === segDraftPath, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              id: segDraftId,
              projectId: reportsId,
              roadName: 'Tuyến đoạn mẫu WGS84',
              roadCode: 'SEG-WGS84',
              version: '1',
              status: 'CONFIRMED',
              sourceCrs: 4326,
              editedCoordinates: [{x: 106.7, y: 10.77}, {x: 106.704, y: 10.77}],
            }),
          });
        });

        await page.route(url => url.pathname === `${segRouteBase}/geometry`, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              projectId: reportsId,
              roadSectionId: segSectionId,
              routeVersionId: segVersionId,
              wgs84Centerline: segLine,
              widthProfile: [],
              sampleOnly: false,
            }),
          });
        });

        await page.route(url => url.pathname === `${segRouteBase}/segment-sets`, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              items: [{id: segSetId, routeVersionId: segVersionId, status: 'PUBLISHED', version: '1'}],
            }),
          });
        });

        await page.route(url => url.pathname === segPackagePath, async route => {
          if (geomMode !== 'published-segment') { await route.continue(); return; }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              projectId: reportsId,
              route: {
                projectId: reportsId,
                roadSectionId: segSectionId,
                routeVersionId: segVersionId,
                wgs84Centerline: segLine,
                widthProfile: [],
                sampleOnly: false,
              },
              segmentSet: {
                id: segSetId,
                routeVersionId: segVersionId,
                status: 'PUBLISHED',
                version: '1',
                segments: [{
                  id: segPolygonId,
                  sequence: 1,
                  startStationMeters: 0,
                  endStationMeters: 440,
                  wgs84Geometry: segPolygon,
                }],
              },
            }),
          });
        });

        await page.route(url => url.pathname === emptyDraftPath, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              id: emptyDraftId,
              projectId: reportsId,
              roadName: 'Tuyến nháp chưa có tọa độ',
              roadCode: 'EMPTY-01',
              version: '1',
              status: 'DRAFT',
              sourceCrs: 4326,
              editedCoordinates: [],
            }),
          });
        });

        // 1) Loading state: single role=status inside summary status wrap, 0 in secondary column
        resetHold('hold-200');
        await page.goto(`${BASE}/?r1aLoad=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await summarySeen;
        const secCol = page.locator('.reportSecondaryCol');
        await expect(secCol.locator('.reportSecondaryState[data-state="loading"]')).toHaveText('Đang tải chỉ số chi tiết bổ sung…');
        const statusRolesInWrap = await page.locator('[data-testid="report-summary-status-wrap"] [role="status"]').count();
        expect(statusRolesInWrap, 'LoadingState must expose exactly 1 role=status (no nested role=status)').toBe(1);
        expect(await secCol.locator('[role="status"]').count(), 'Secondary loading must not duplicate role=status').toBe(0);
        expect(await secCol.textContent()).not.toContain('Không có chỉ số bổ sung.');
        releaseSummary();
        await expect(page.locator('.reportKpiCard').first()).toBeVisible({timeout: 15000});

        // 2) 200 empty -> truthfully shows empty copy
        summaryMode = 'empty';
        await page.goto(`${BASE}/?r1aEmpty=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(page.getByText('Chưa có chỉ số cho kỳ này.')).toBeVisible({timeout: 15000});
        await expect(secCol.getByText('Không có chỉ số bổ sung.')).toBeVisible();

        // 3) 503 -> keyboard Enter on "Thử tải lại" -> slow pending (no BODY focus, visible ring, Tab exits) -> 503 keeps retry focus -> Enter -> slow pending -> 200 moves to KPI
        summaryMode = '503';
        await page.goto(`${BASE}/?r1a503=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        const retryBtn = page.locator('[data-testid="report-summary-status-wrap"] .resourceRetry');
        await expect(retryBtn).toBeVisible({timeout: 15000});
        expect(await page.locator('main .resourceRetry').count(), 'Only 1 summary retry button').toBe(1);
        await expect(secCol.locator('.reportSecondaryState[data-state="error"]')).toHaveText('Chưa tải được chỉ số bổ sung.');
        expect(await secCol.textContent()).not.toContain('Không có chỉ số bổ sung.');

        // 3a: 503 -> slow pending -> 503 (check focus + visible box-shadow ring during pending)
        resetHold('hold-503');
        await retryBtn.focus();
        await page.keyboard.press('Enter');
        await summarySeen;
        const duringPending503 = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          return {
            tag: el?.tagName ?? null,
            testId: el?.getAttribute('data-testid') ?? null,
            focusVisible: el ? el.matches(':focus-visible') : false,
            boxShadow: el ? getComputedStyle(el).boxShadow : 'none',
          };
        });
        expect(duringPending503.tag, 'Focus must NOT drop to BODY while retry is pending').not.toBe('BODY');
        expect(duringPending503.testId).toBe('report-summary-status-wrap');
        expect(duringPending503.focusVisible, 'Pending status wrap must match :focus-visible on keyboard retry').toBe(true);
        expect(duringPending503.boxShadow, 'Pending status wrap must render visible box-shadow focus ring').not.toBe('none');
        await page.screenshot({path: info.outputPath(`routemap-r1a-v2-pending-focus-${vp.tag}-${motion}.png`)});
        releaseSummary();
        await expect(retryBtn).toBeVisible({timeout: 10000});
        await expect(retryBtn, '503->503 must keep focus on retry button').toBeFocused({timeout: 3000});

        // 3b: Verify Tab escapes status wrap during slow pending & does NOT steal focus when user moves to map
        resetHold('hold-200');
        await retryBtn.focus();
        await page.keyboard.press('Enter');
        await summarySeen;
        const pendingBeforeTab = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
        expect(pendingBeforeTab).toBe('report-summary-status-wrap');
        await page.keyboard.press('Tab');
        const escapedWrap = await page.evaluate(() => !document.querySelector('[data-testid="report-summary-status-wrap"]')?.contains(document.activeElement));
        expect(escapedWrap, 'Tab must exit status wrap without trap').toBe(true);
        const zoomOutBtn = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-out').first();
        await expect(zoomOutBtn).toBeVisible({timeout: 15000});
        await scrollBelowStickyHeader(page, zoomOutBtn);
        await zoomOutBtn.click();
        await expect(zoomOutBtn).toBeFocused();
        releaseSummary();
        await expect(page.locator('.reportKpiCard').first()).toBeVisible({timeout: 15000});
        await expect(zoomOutBtn, 'Focus moved to map during retry must NOT be stolen on 200').toBeFocused();

        // 3c: 503 -> Enter -> slow pending (stay in wrap) -> 200 moves focus to first KPI card
        summaryMode = '503';
        await page.goto(`${BASE}/?r1a503To200=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(retryBtn).toBeVisible({timeout: 15000});
        resetHold('hold-200');
        await retryBtn.focus();
        await page.keyboard.press('Enter');
        await summarySeen;
        const pendingFor200 = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
        expect(pendingFor200).toBe('report-summary-status-wrap');
        releaseSummary();
        const firstKpi = page.locator('.reportKpiCard').first();
        await expect(firstKpi).toBeVisible({timeout: 15000});
        await expect(firstKpi, '503->200 keyboard retry moves focus to first KPI card').toBeFocused({timeout: 3000});
        await page.screenshot({path: info.outputPath(`routemap-r1a-503-retry-${vp.tag}-${motion}.png`)});

        // 3d: Tab Đối chiếu direct load -> 0 geometry GET requests, AND 503 -> Enter -> slow pending -> 200 focuses <h2>Đối chiếu chi tiết</h2> (not BODY)
        geomSubRequests = 0;
        summaryMode = '503';
        await page.goto(`${BASE}/?r1aComp503=${vp.tag}-${motion}#/${reportsId}/reports?tab=comparison`, {waitUntil: 'domcontentloaded'});
        await expect(retryBtn).toBeVisible({timeout: 15000});
        expect(geomSubRequests, 'Opening tab=comparison directly must make 0 geometry GET requests').toBe(0);
        const scrollBeforeCompRetry = await page.evaluate(() => window.scrollY);
        resetHold('hold-200');
        await retryBtn.focus();
        await page.keyboard.press('Enter');
        await summarySeen;
        const compDuringPending = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          return {
            tag: el?.tagName ?? null,
            testId: el?.getAttribute('data-testid') ?? null,
            focusVisible: el ? el.matches(':focus-visible') : false,
            boxShadow: el ? getComputedStyle(el).boxShadow : 'none',
          };
        });
        expect(compDuringPending.tag, 'Comparison retry pending must NOT drop focus to BODY').not.toBe('BODY');
        expect(compDuringPending.testId).toBe('report-summary-status-wrap');
        expect(compDuringPending.focusVisible).toBe(true);
        expect(compDuringPending.boxShadow).not.toBe('none');
        releaseSummary();
        const compHeading = page.locator('#report-comparison h2').first();
        await expect(compHeading, 'Comparison 503->200 retry must move focus to heading (not BODY)').toBeFocused({timeout: 10000});
        const compAfterSettled = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          return {
            tag: el?.tagName ?? null,
            text: el?.textContent?.trim() ?? null,
            focusVisible: el ? el.matches(':focus-visible') : false,
            boxShadow: el ? getComputedStyle(el).boxShadow : 'none',
            scrollY: window.scrollY,
          };
        });
        expect(compAfterSettled.tag).toBe('H2');
        expect(compAfterSettled.text).toBe('Đối chiếu chi tiết');
        expect(Math.abs(compAfterSettled.scrollY - scrollBeforeCompRetry)).toBeLessThanOrEqual(1);
        expect(geomSubRequests, 'Settling tab=comparison must still make 0 geometry GET requests').toBe(0);
        await page.screenshot({path: info.outputPath(`routemap-r1a-v2-comparison-retry-${vp.tag}-${motion}.png`)});

        // 4) 403 matrix: summary-only, geom-only, BOTH, geom403+summaryEmpty, summary403+geomEmptyDraft, comparison+summary403
        // 4a: [Docker thật geom + Mock GET summary 403] -> ready shows promise, Thu nhỏ bản đồ works, WEBGL_lose_context IMMEDIATELY drops promise!
        summaryMode = '403';
        geomMode = 'pass';
        await page.goto(`${BASE}/?r1a403Sum=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        const sum403Drawing = page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first();
        await expect(sum403Drawing).toBeVisible({timeout: 20000});
        await expect(page.locator('[data-testid="report-summary-status-wrap"]')).toContainText('Bạn vẫn có thể xem bản đồ tuyến bên dưới.');
        const sum403Text = (await page.locator('[data-testid="report-summary-status-wrap"]').textContent()) ?? '';
        expect(sum403Text).toContain('Bạn chưa được cấp quyền xem báo cáo tổng hợp');
        await expect(secCol.locator('.reportSecondaryState[data-state="forbidden"]')).toHaveText('Chưa có quyền xem chỉ số bổ sung.');
        const sum403ZoomOut = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-out').first();
        const zoomBefore403Out = Number(await sum403Drawing.getAttribute('data-zoom') ?? '0');
        await scrollBelowStickyHeader(page, sum403ZoomOut);
        await sum403ZoomOut.click();
        await expect.poll(async () => Number(await sum403Drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
          .toBeLessThan(zoomBefore403Out - 0.1);
        await page.screenshot({path: info.outputPath(`routemap-r1a-v3-before-webgl-loss-${vp.tag}-${motion}.png`)});

        // Trigger real WEBGL_lose_context -> map fails -> summary 403 alert MUST immediately revert to neutral copy
        const webglLoss = await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
          if (!canvas) return {triggered: false};
          const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | WebGL2RenderingContext | null;
          const ext = gl?.getExtension('WEBGL_lose_context');
          if (!ext) return {triggered: false};
          ext.loseContext();
          return {triggered: true, isContextLost: gl?.isContextLost() ?? false};
        });
        expect(webglLoss.triggered, 'Must trigger real WEBGL_lose_context on Reports RouteMap').toBe(true);
        await expect(page.locator('.reportRouteMapCol [data-testid="route-map-failed"]')).toBeVisible({timeout: 5000});
        await expect(page.locator('[data-testid="report-summary-status-wrap"]')).not.toContainText('bản đồ tuyến bên dưới');
        const sum403AfterLoss = (await page.locator('[data-testid="report-summary-status-wrap"]').textContent()) ?? '';
        expect(sum403AfterLoss).toContain('Bạn chưa được cấp quyền xem báo cáo tổng hợp');
        expect(sum403AfterLoss, 'After WebGL loss, summary 403 must NOT promise map below').not.toContain('bản đồ tuyến bên dưới');
        await page.screenshot({path: info.outputPath(`routemap-r1a-v3-after-webgl-loss-${vp.tag}-${motion}.png`)});

        // 4g: [Fresh context: Mock GET chunk 503 + summary 403 + Docker thật geom] -> neutral summary 403 copy (never promises broken map)
        const chunkCtx = await browser.newContext({
          viewport: {width: vp.w, height: vp.h},
          reducedMotion: motion,
          storageState: await page.context().storageState(),
        });
        const chunkPage = await chunkCtx.newPage();
        await chunkPage.route(/RouteMapEngine-[^/]+\.js/, route => route.fulfill({status: 503, body: 'unavailable'}));
        await chunkPage.route(url => url.pathname === summaryPath, route => route.fulfill({
          status: 403,
          contentType: 'application/json',
          body: JSON.stringify({message: 'Forbidden'}),
        }));
        await chunkPage.goto(`${BASE}/?r1aChunk503=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(chunkPage.locator('.reportRouteMapCol [data-testid="route-map-failed"]')).toBeVisible({timeout: 15000});
        await expect(chunkPage.getByText('Bạn chưa được cấp quyền xem báo cáo tổng hợp')).toBeVisible({timeout: 15000});
        const sum403OnChunkFail = (await chunkPage.locator('[data-testid="report-summary-status-wrap"]').textContent()) ?? '';
        expect(sum403OnChunkFail, 'On map chunk 503, summary 403 must stay neutral').not.toContain('bản đồ tuyến bên dưới');
        await chunkCtx.close();

        // 4b: geom 403, summary 200 with metrics -> KPIs work, map copy mentions metrics
        summaryMode = 'pass';
        geomMode = '403';
        await page.goto(`${BASE}/?r1a403Map=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(page.locator('.reportKpiCard').first()).toBeVisible({timeout: 15000});
        const map403Text = (await page.locator('.reportRouteMapCol').textContent()) ?? '';
        expect(map403Text).toContain('Bạn chưa được cấp quyền xem bản đồ tuyến');
        expect(map403Text).toContain('chỉ số báo cáo bên cạnh');

        // 4c: BOTH 403 -> distinct titles, NO contradictory promise about the other panel + no raw HTTP/UUID leak
        summaryMode = '403';
        geomMode = '403';
        await page.goto(`${BASE}/?r1a403Both=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(page.getByText('Bạn chưa được cấp quyền xem báo cáo tổng hợp')).toBeVisible({timeout: 15000});
        await expect(page.getByText('Bạn chưa được cấp quyền xem bản đồ tuyến')).toBeVisible({timeout: 15000});
        const bothSumText = (await page.locator('[data-testid="report-summary-status-wrap"]').textContent()) ?? '';
        const bothMapText = (await page.locator('.reportRouteMapCol').textContent()) ?? '';
        expect(bothSumText, 'Both 403: summary must NOT promise usable map').not.toContain('bản đồ tuyến bên dưới');
        expect(bothMapText, 'Both 403: map must NOT promise usable metrics').not.toContain('chỉ số báo cáo bên cạnh');
        const rawLeakRegex = /HTTP\s+\d{3}|\b403\b|\b503\b|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
        expect(rawLeakRegex.test(bothSumText), 'Summary 403 alert must not leak raw HTTP/UUID').toBe(false);
        expect(rawLeakRegex.test(bothMapText), 'Map 403 alert must not leak raw HTTP/UUID').toBe(false);
        await page.screenshot({path: info.outputPath(`routemap-r1a-403-both-${vp.tag}-${motion}.png`)});

        // 4d: geom 403 + summary 200 metrics=[] -> map 403 must stay neutral (NO "chỉ số báo cáo bên cạnh")
        summaryMode = 'empty';
        geomMode = '403';
        await page.goto(`${BASE}/?r1a403MapSumEmpty=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(page.getByText('Chưa có chỉ số cho kỳ này.')).toBeVisible({timeout: 15000});
        await expect(page.getByText('Bạn chưa được cấp quyền xem bản đồ tuyến')).toBeVisible({timeout: 15000});
        const map403WhenSumEmpty = (await page.locator('.reportRouteMapCol').textContent()) ?? '';
        expect(map403WhenSumEmpty, 'Map 403 + summary empty must NOT promise metrics').not.toContain('chỉ số báo cáo bên cạnh');

        // 4e: summary 403 + geom 200 draft with empty coordinates -> summary 403 must stay neutral (NO "bản đồ tuyến bên dưới")
        summaryMode = '403';
        geomMode = 'empty-draft';
        await page.goto(`${BASE}/?r1a403SumGeomEmpty=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(page.getByText('Bạn chưa được cấp quyền xem báo cáo tổng hợp')).toBeVisible({timeout: 15000});
        await expect(page.getByText('Dự án chưa có dữ liệu tọa độ WGS84 để hiển thị bản đồ.')).toBeVisible({timeout: 15000});
        const sum403WhenGeomEmpty = (await page.locator('[data-testid="report-summary-status-wrap"]').textContent()) ?? '';
        expect(sum403WhenGeomEmpty, 'Summary 403 + non-drawable draft must NOT promise map').not.toContain('bản đồ tuyến bên dưới');

        // 4f: tab=comparison + summary 403 -> neutral summary copy & 0 geometry requests
        geomSubRequests = 0;
        summaryMode = '403';
        geomMode = 'pass';
        await page.goto(`${BASE}/?r1a403Comp=${vp.tag}-${motion}#/${reportsId}/reports?tab=comparison`, {waitUntil: 'domcontentloaded'});
        await expect(page.getByText('Bạn chưa được cấp quyền xem báo cáo tổng hợp')).toBeVisible({timeout: 15000});
        const sum403OnComp = (await page.locator('[data-testid="report-summary-status-wrap"]').textContent()) ?? '';
        expect(sum403OnComp, 'Summary 403 on comparison tab must NOT promise map below').not.toContain('bản đồ tuyến bên dưới');
        expect(geomSubRequests, 'Comparison tab 403 must make 0 geometry GET requests').toBe(0);

        // 5) [Docker thật] Valid period change on same project -> preserves exact map canvas instance, basemap (Vệ tinh) & zoom level, 0 extra geometry GETs
        summaryMode = 'pass';
        geomMode = 'pass';
        await page.goto(`${BASE}/?r1aPeriod=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        const drawing = page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first();
        await expect(drawing).toBeVisible({timeout: 20000});
        await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
          if (canvas) (canvas as HTMLCanvasElement & {__r1aSameMap?: string}).__r1aSameMap = 'dkd';
        });
        const satBtn = page.locator('.routeMapToolbar').getByRole('button', {name: 'Vệ tinh'});
        await scrollBelowStickyHeader(page, satBtn);
        await satBtn.click();
        await expect(satBtn).toHaveAttribute('aria-pressed', 'true');
        const zoomInBtn = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-in').first();
        const zoomBefore = Number(await drawing.getAttribute('data-zoom') ?? '0');
        await zoomInBtn.click();
        await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
          .toBeGreaterThan(zoomBefore + 0.2);
        await page.waitForTimeout(350);
        const zoomAfterClick = Number(await drawing.getAttribute('data-zoom') ?? '0');
        const geomReqBeforePeriod = geomSubRequests;

        // Apply valid period filter on same project
        await page.locator('main input[name="from"]').fill('2026-11-01');
        await page.locator('main input[name="to"]').fill('2026-12-31');
        const periodSummaryResp = page.waitForResponse(r => r.url().includes('/reports/summary') && r.url().includes('from='));
        await page.getByRole('button', {name: 'Lọc báo cáo'}).click();
        await periodSummaryResp;
        await expect.poll(() => page.evaluate(() => window.location.hash), {timeout: 5000})
          .toContain('from=2026-11-01&to=2026-12-31');
        await expect(page.locator('.reportKpiCard').first()).toBeVisible({timeout: 15000});
        await page.waitForTimeout(350);
        const sameMapDkd = await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
          return (canvas as (HTMLCanvasElement & {__r1aSameMap?: string}) | null)?.__r1aSameMap === 'dkd';
        });
        expect(sameMapDkd, 'Valid period change must keep exact same RouteMap canvas instance (no remount)').toBe(true);
        expect(geomSubRequests, 'Valid period change must NOT refetch geometry').toBe(geomReqBeforePeriod);
        await expect(satBtn, 'Valid period change must preserve Satellite layer').toHaveAttribute('aria-pressed', 'true');
        const zoomAfterPeriod = Number(await drawing.getAttribute('data-zoom') ?? '0');
        expect(Math.abs(zoomAfterPeriod - zoomAfterClick), 'Valid period change must preserve zoom level').toBeLessThanOrEqual(0.05);
        await page.screenshot({path: info.outputPath(`routemap-r1a-period-keep-map-${vp.tag}-${motion}.png`)});

        // 6) [Fixture / Mock GET đúng contract: confirmed route + published set + geometry-package polygon WGS84; summary Docker thật]
        // Real canvas click selects segment -> wait for 180° animation & zoom stabilize -> change period preserves canvas, segment, 180°, basemap & zoom
        summaryMode = 'pass';
        geomMode = 'published-segment';
        await page.goto(`${BASE}/?r1aSegPeriod=${vp.tag}-${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        const segDrawing = page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"][data-outline-count="1"]').first();
        await expect(segDrawing).toBeVisible({timeout: 20000});
        await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
          if (canvas) (canvas as HTMLCanvasElement & {__r1aSameMap?: string}).__r1aSameMap = 'seg-fixture';
        });
        const segCanvas = page.locator('.reportRouteMapCol .routeDrawing canvas').first();
        await scrollBelowStickyHeader(page, segCanvas);
        const segBox = (await segCanvas.boundingBox())!;
        await page.mouse.click(segBox.x + segBox.width / 2, segBox.y + segBox.height / 2);
        await expect(segDrawing, 'Real canvas click must select published WGS84 polygon segment').toHaveAttribute('data-segment', segPolygonId, {timeout: 5000});
        await expect(segDrawing, 'Clicking segment enters 180° view').toHaveAttribute('data-view-mode', '180', {timeout: 5000});
        // Wait for 180° easeTo animation (420ms -> zoom >= 17.5) and zoomend to settle
        await expect.poll(async () => Number(await segDrawing.getAttribute('data-zoom') ?? '0'), {timeout: 6000})
          .toBeGreaterThanOrEqual(17.45);
        await page.waitForTimeout(250);
        const stableSegZoom = await segDrawing.getAttribute('data-zoom') ?? '';
        const segSatBtn = page.locator('.routeMapToolbar').getByRole('button', {name: 'Vệ tinh'});
        await segSatBtn.click();
        await expect(segSatBtn).toHaveAttribute('aria-pressed', 'true');
        const geomReqBeforeSegPeriod = geomSubRequests;

        await page.locator('main input[name="from"]').fill('2026-11-01');
        await page.locator('main input[name="to"]').fill('2026-12-31');
        const segPeriodResp = page.waitForResponse(r => r.url().includes('/reports/summary') && r.url().includes('from='));
        await page.getByRole('button', {name: 'Lọc báo cáo'}).click();
        await segPeriodResp;
        await expect(page.locator('.reportKpiCard').first()).toBeVisible({timeout: 15000});
        await page.waitForTimeout(350);
        const sameMapSeg = await page.evaluate(() => {
          const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
          return (canvas as (HTMLCanvasElement & {__r1aSameMap?: string}) | null)?.__r1aSameMap === 'seg-fixture';
        });
        expect(sameMapSeg, 'Period change with selected segment must keep exact same canvas instance').toBe(true);
        expect(geomSubRequests, 'Period change with selected segment must NOT refetch geometry').toBe(geomReqBeforeSegPeriod);
        await expect(segDrawing, 'Period change must preserve selected segment').toHaveAttribute('data-segment', segPolygonId);
        await expect(segDrawing, 'Period change must preserve 180° mode').toHaveAttribute('data-view-mode', '180');
        await expect(segSatBtn, 'Period change must preserve Satellite layer').toHaveAttribute('aria-pressed', 'true');
        const segZoomAfterPeriod = Number(await segDrawing.getAttribute('data-zoom') ?? '0');
        expect(Math.abs(segZoomAfterPeriod - Number(stableSegZoom)), 'Period change must preserve stabilized zoom').toBeLessThanOrEqual(0.05);
        await page.screenshot({path: info.outputPath(`routemap-r1a-v3-period-segment-${vp.tag}-${motion}.png`)});

        const domGate = await page.evaluate(() => {
          const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
          const routeGeom = (() => {
            const buttons = Array.from(document.querySelectorAll<HTMLElement>('.supReports button, .supReports a.secondary'))
              .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0);
            let maxOverlap = 0;
            for (let i = 0; i < buttons.length; i++) {
              const a = buttons[i].getBoundingClientRect();
              for (let j = i + 1; j < buttons.length; j++) {
                const b = buttons[j].getBoundingClientRect();
                const ow = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const oh = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (ow > 1 && oh > 1) maxOverlap = Math.max(maxOverlap, Math.min(ow, oh));
              }
            }
            const clipped = buttons.filter(el => {
              const cs = getComputedStyle(el);
              return (cs.overflowY === 'hidden' || cs.overflow === 'hidden') && el.scrollHeight > el.clientHeight + 2;
            }).length;
            return {maxOverlap: Number(maxOverlap.toFixed(2)), clipped};
          })();
          return {overflowX, ...routeGeom};
        });
        const primaryContrast = await measureButtonContrast(page, '.reportFilterInputs button[type="submit"]');
        expect(domGate.overflowX, 'No horizontal overflow').toBeLessThanOrEqual(1);
        expect(domGate.maxOverlap, 'No adjacent button overlap > 1px').toBeLessThanOrEqual(1);
        expect(domGate.clipped, 'No hidden-overflow text clipping').toBe(0);
        expect(primaryContrast, 'Primary filter button contrast >= 4.5:1').toBeGreaterThanOrEqual(4.5);

        const unexpectedErrors = errors.filter(e => !e.includes(summaryPath) && !e.includes(geomSubPath));
        console.log(`[R1-A][${vp.tag}][${motion}]`, JSON.stringify({
          statusRolesInWrap,
          duringPending503,
          pendingBeforeTab,
          escapedWrap,
          pendingFor200,
          compDuringPending,
          compAfterSettled,
          webglLoss,
          sameMapDkd,
          zoomAfterClick,
          zoomAfterPeriod,
          sameMapSeg,
          stableSegZoom,
          segZoomAfterPeriod,
          domGate,
          primaryContrast,
          simulatedCount: simulatedErrors.length,
          unexpectedErrors,
          writeRequests,
        }));
        expect(writeRequests).toEqual([]);
        expect(unexpectedErrors).toEqual([]);
      });
    }
  }
});

test.describe('Task R1-B1 — Bố cục 4 KPI thống nhất, skeleton chung lưới, Empty gọn & đo bằng chứng CSS-only (40 tổ hợp)', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280', scrollTarget: 400},
    {w: 1440, h: 900, tag: '1440', scrollTarget: 400},
    {w: 1920, h: 1080, tag: '1920', scrollTarget: 400},
    {w: 390, h: 844, tag: '390', scrollTarget: 818},
  ]) {
    test(`R1-B1 [Docker thật + Mock GET] — ${vp.tag} CSS-only rAF matrix (no-preference & reduce × data/empty/403/503/long)`, async ({page}, info) => {
      test.setTimeout(180000);
      await page.setViewportSize({width: vp.w, height: vp.h});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);
      const writeRequests: string[] = [];
      page.on('request', req => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
          writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });

      const summaryPath = `/api/v1/projects/${reportsId}/reports/summary`;
      type CaseKind = 'data' | 'empty' | 'forbidden' | 'failure' | 'long';
      let mode: CaseKind | 'pass' = 'pass';
      let releaseSummary!: () => void;
      let summaryHeld = new Promise<void>(r => { releaseSummary = r; });
      let markSummarySeen!: () => void;
      let summarySeen = new Promise<void>(r => { markSummarySeen = r; });

      const armHold = (next: CaseKind) => {
        mode = next;
        summaryHeld = new Promise<void>(r => { releaseSummary = r; });
        summarySeen = new Promise<void>(r => { markSummarySeen = r; });
      };

      await page.route(url => url.pathname === summaryPath, async route => {
        if (mode === 'pass') { await route.continue(); return; }
        markSummarySeen();
        await summaryHeld;
        if (mode === 'data') {
          await route.continue();
          return;
        }
        if (mode === 'empty') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({projectId: reportsId, readAt: '2026-12-06T12:00:00Z', metrics: [], warnings: []}),
          });
          return;
        }
        if (mode === 'forbidden') {
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
          return;
        }
        if (mode === 'failure') {
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Service Unavailable'})});
          return;
        }
        if (mode === 'long') {
          const upstream = await route.fetch();
          const real = await upstream.json() as {projectId: string; readAt: string; metrics: Array<Record<string, unknown>>; warnings?: string[]};
          real.warnings = [
            'CASE_CANDIDATE_HISTORY_NOT_INCLUDED',
            'REAL_AI_NONTERMINAL_HISTORY_NOT_RECORDED',
            'DEFECT_SHARED_IDENTITY_OR_SCOPE_UNKNOWN',
            'DEFECT_SEGMENT_RELATION_UNKNOWN',
          ];
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(real)});
        }
      });

      const results: Array<Record<string, unknown>> = [];
      for (const motion of ['no-preference', 'reduce'] as const) {
        await page.emulateMedia({reducedMotion: motion});
        for (const kind of ['data', 'empty', 'forbidden', 'failure', 'long'] as const) {
          armHold(kind);
          await page.goto(`${BASE}/?r1b1=${vp.tag}-${motion}-${kind}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
          await summarySeen;
          const drawing = page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first();
          await expect(drawing).toBeVisible({timeout: 20000});

          // Verify loading state contract: strictly 1 role=status, 4 shared-grid skeletons, 0 fake "0" digits, 0 real KPI cards
          const loadingCheck = await page.evaluate(() => {
            const wrap = document.querySelector<HTMLElement>('[data-testid="report-summary-status-wrap"]');
            const skels = Array.from(document.querySelectorAll<HTMLElement>('.reportKpiSkeleton'));
            const skelText = skels.map(s => s.textContent?.trim() ?? '').join('');
            return {
              statusRoles: wrap ? wrap.querySelectorAll('[role="status"]').length : -1,
              skeletonCount: skels.length,
              realCardCount: document.querySelectorAll('.reportKpiCard').length,
              hasFakeDigit: /\d/.test(skelText),
              bandHeight: wrap ? Number(wrap.getBoundingClientRect().height.toFixed(2)) : 0,
            };
          });
          expect(loadingCheck.statusRoles, 'Exactly 1 role=status in summary band while loading').toBe(1);
          expect(loadingCheck.skeletonCount, '4 shared-grid skeleton cards while loading').toBe(4);
          expect(loadingCheck.realCardCount, '0 real KPI cards while loading').toBe(0);
          expect(loadingCheck.hasFakeDigit, 'Skeleton must NEVER show fake digits (0)').toBe(false);

          // Tag canvas instance, scroll to map, click Thu nhỏ bản đồ and wait for zoom response
          await page.evaluate(targetY => {
            const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
            if (canvas) (canvas as HTMLCanvasElement & {__r1b1Canvas?: boolean}).__r1b1Canvas = true;
            window.scrollTo({top: targetY, behavior: 'instant' as ScrollBehavior});
          }, vp.scrollTarget);
          await page.waitForTimeout(80);
          const zoomOutBtn = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-out').first();
          await expect(zoomOutBtn).toBeVisible({timeout: 5000});
          const zoomBeforeClick = Number(await drawing.getAttribute('data-zoom') ?? '0');
          await zoomOutBtn.click();
          await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
            .toBeLessThan(zoomBeforeClick - 0.1);
          await page.waitForTimeout(120);

          if ((vp.tag === '1280' || vp.tag === '1440') && motion === 'no-preference' && kind === 'data') {
            await page.screenshot({path: info.outputPath(`routemap-r1b1-map-before-${vp.tag}.png`)});
          }

          // Start rAF sampler BEFORE releasing GET /reports/summary
          await page.evaluate(() => {
            const btn = document.querySelector<HTMLElement>('.reportRouteMapCol .maplibregl-ctrl-zoom-out')!;
            const split = document.querySelector<HTMLElement>('.reportRouteSplit')!;
            const read = () => {
              const br = btn.getBoundingClientRect();
              const sr = split.getBoundingClientRect();
              return {
                y: window.scrollY,
                maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
                btnTop: br.top,
                btnDocTop: window.scrollY + br.top,
                splitDocTop: window.scrollY + sr.top,
                focused: document.activeElement === btn,
              };
            };
            const w = window as unknown as {__r1b1Frames?: ReturnType<typeof read>[]; __r1b1Stop?: boolean};
            w.__r1b1Frames = [read()];
            w.__r1b1Stop = false;
            const tick = () => {
              w.__r1b1Frames!.push(read());
              if (!w.__r1b1Stop) requestAnimationFrame(tick);
            };
            requestAnimationFrame(tick);
          });

          const zoomBeforeRelease = Number(await drawing.getAttribute('data-zoom') ?? '0');
          releaseSummary();

          // Wait for settled status
          await expect.poll(
            () => page.locator('[data-testid="report-summary-status-wrap"]').getAttribute('data-summary-status'),
            {timeout: 15000},
          ).not.toBe('loading');
          await page.waitForTimeout(380); // >= 20 post-settle rAF frames

          const sample = await page.evaluate(() => {
            const w = window as unknown as {
              __r1b1Frames: Array<{y: number; maxScroll: number; btnTop: number; btnDocTop: number; splitDocTop: number; focused: boolean}>;
              __r1b1Stop: boolean;
            };
            w.__r1b1Stop = true;
            const frames = w.__r1b1Frames;
            const first = frames[0];
            const last = frames[frames.length - 1];
            let maxBtnDelta = 0;
            for (const f of frames) {
              maxBtnDelta = Math.max(maxBtnDelta, Math.abs(f.btnTop - first.btnTop));
            }
            const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
            const sameCanvas = Boolean((canvas as (HTMLCanvasElement & {__r1b1Canvas?: boolean}) | null)?.__r1b1Canvas);
            const wrap = document.querySelector<HTMLElement>('[data-testid="report-summary-status-wrap"]');
            const emptyBox = document.querySelector<HTMLElement>('.reportSummaryEmpty');
            return {
              frameCount: frames.length,
              y0: Number(first.y.toFixed(2)),
              y1: Number(last.y.toFixed(2)),
              dY: Number((last.y - first.y).toFixed(2)),
              btn0: Number(first.btnTop.toFixed(2)),
              btn1: Number(last.btnTop.toFixed(2)),
              shift: Number((last.btnTop - first.btnTop).toFixed(2)),
              maxBtnDelta: Number(maxBtnDelta.toFixed(2)),
              splitDelta: Number((last.splitDocTop - first.splitDocTop).toFixed(2)),
              maxScrollAfter: Math.round(last.maxScroll),
              focusedAfter: last.focused,
              sameCanvas,
              bandHeightAfter: wrap ? Number(wrap.getBoundingClientRect().height.toFixed(2)) : 0,
              emptyHeight: emptyBox ? Number(emptyBox.getBoundingClientRect().height.toFixed(2)) : 0,
              overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            };
          });
          const zoomAfterRelease = Number(await drawing.getAttribute('data-zoom') ?? '0');

          expect(sample.sameCanvas, `${vp.tag} ${motion} ${kind}: must keep same map canvas`).toBe(true);
          expect(sample.focusedAfter, `${vp.tag} ${motion} ${kind}: must preserve focus on Thu nhỏ bản đồ`).toBe(true);
          expect(Math.abs(zoomAfterRelease - zoomBeforeRelease)).toBeLessThanOrEqual(0.05);
          expect(sample.overflowX, `${vp.tag} ${motion} ${kind}: 0 horizontal overflow`).toBeLessThanOrEqual(1);
          if (kind === 'data' || kind === 'long') {
            await expect(page.locator('.reportKpiCard')).toHaveCount(4);
          }

          if ((vp.tag === '1280' || vp.tag === '1440') && motion === 'no-preference') {
            if (kind === 'data') await page.screenshot({path: info.outputPath(`routemap-r1b1-map-after-${vp.tag}.png`)});
            if (kind === 'empty') await page.screenshot({path: info.outputPath(`routemap-r1b1-empty-${vp.tag}.png`)});
          }

          results.push({
            vp: vp.tag,
            motion,
            kind,
            source: kind === 'data' ? 'Docker thật' : 'Mock GET',
            loadingBandH: loadingCheck.bandHeight,
            ...sample,
          });
        }
      }

      // Real screenshots at 1280 & 1440 for (a) bấm Lọc báo cáo and (b) retry 503
      if (vp.tag === '1280' || vp.tag === '1440') {
        await page.emulateMedia({reducedMotion: 'no-preference'});
        mode = 'pass';
        await page.goto(`${BASE}/?r1b1Filter=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await expect(page.locator('.reportKpiCard')).toHaveCount(4, {timeout: 15000});
        await page.locator('main input[name="from"]').fill('2026-11-01');
        await page.locator('main input[name="to"]').fill('2026-12-31');
        const filterResp = page.waitForResponse(r => r.url().includes('/reports/summary') && r.url().includes('from='));
        await page.getByRole('button', {name: 'Lọc báo cáo'}).click();
        await filterResp;
        await expect(page.locator('.reportKpiCard')).toHaveCount(4, {timeout: 15000});
        await page.screenshot({path: info.outputPath(`routemap-r1b1-filter-${vp.tag}.png`)});

        // 503 -> retry -> 200
        armHold('failure');
        await page.goto(`${BASE}/?r1b1Retry=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
        await summarySeen;
        releaseSummary();
        const retryBtn = page.locator('[data-testid="report-summary-status-wrap"] .resourceRetry');
        await expect(retryBtn).toBeVisible({timeout: 15000});
        await page.screenshot({path: info.outputPath(`routemap-r1b1-retry-503-${vp.tag}.png`)});
        mode = 'pass';
        await retryBtn.focus();
        await page.keyboard.press('Enter');
        const firstKpi = page.locator('.reportKpiCard').first();
        await expect(firstKpi).toBeVisible({timeout: 15000});
        await expect(firstKpi, 'R1-A focus retry 503->200 still lands on first KPI card').toBeFocused({timeout: 3000});
        await page.screenshot({path: info.outputPath(`routemap-r1b1-retry-200-${vp.tag}.png`)});

        // 5 DOM gate checks at 1280/1440
        const primaryContrast = await measureButtonContrast(page, '.reportFilterInputs button[type="submit"]');
        expect(primaryContrast).toBeGreaterThanOrEqual(4.5);
      }

      const unexpectedErrors = errors.filter(e => !e.includes(summaryPath));
      console.log(`[R1-B1][${vp.tag}]`, JSON.stringify({results, unexpectedErrors, writeRequests}));
      expect(writeRequests).toEqual([]);
      expect(unexpectedErrors).toEqual([]);
    });
  }
});

test.describe('Task R1-B2 — Bảo toàn điểm nhìn sau tương tác bản đồ thật & ý định người dùng (1920×1080, 1440×900, 375×812)', () => {
  const sampleFrames = async (
    page: Page,
    release: () => void,
    expectedStatusNot: string = 'loading',
  ) => {
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('.reportRouteMapCol .maplibregl-ctrl-zoom-out')!;
      const split = document.querySelector<HTMLElement>('.reportRouteSplit')!;
      const read = () => {
        const br = btn.getBoundingClientRect();
        const sr = split.getBoundingClientRect();
        return {
          y: window.scrollY,
          maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
          btnTop: br.top,
          btnDocTop: window.scrollY + br.top,
          splitDocTop: window.scrollY + sr.top,
          focused: document.activeElement === btn,
        };
      };
      const w = window as unknown as {__r1b2Frames?: ReturnType<typeof read>[]; __r1b2Stop?: boolean};
      w.__r1b2Frames = [read()];
      w.__r1b2Stop = false;
      const tick = () => {
        w.__r1b2Frames!.push(read());
        if (!w.__r1b2Stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    release();
    await expect.poll(
      () => page.locator('[data-testid="report-summary-status-wrap"]').getAttribute('data-summary-status'),
      {timeout: 15000},
    ).not.toBe(expectedStatusNot);
    await page.waitForTimeout(420); // >= 25 rAF frames to catch any double-compensation or loop
    return page.evaluate(() => {
      const w = window as unknown as {
        __r1b2Frames: Array<{y: number; maxScroll: number; btnTop: number; btnDocTop: number; splitDocTop: number; focused: boolean}>;
        __r1b2Stop: boolean;
      };
      w.__r1b2Stop = true;
      const frames = w.__r1b2Frames;
      const first = frames[0];
      const last = frames[frames.length - 1];
      let maxBtnDelta = 0;
      let maxClampErr = 0;
      for (const f of frames) {
        const rawDelta = Math.abs(f.btnTop - first.btnTop);
        if (rawDelta > maxBtnDelta) maxBtnDelta = rawDelta;
        const targetY = first.y + (f.btnDocTop - first.btnDocTop);
        const clampedY = Math.max(0, Math.min(f.maxScroll, targetY));
        const clampErr = Math.abs(f.y - clampedY);
        if (clampErr > maxClampErr) maxClampErr = clampErr;
      }
      const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
      const sameCanvas = Boolean((canvas as (HTMLCanvasElement & {__r1b2Canvas?: boolean}) | null)?.__r1b2Canvas);
      return {
        frameCount: frames.length,
        y0: Number(first.y.toFixed(2)),
        y1: Number(last.y.toFixed(2)),
        dY: Number((last.y - first.y).toFixed(2)),
        btn0: Number(first.btnTop.toFixed(2)),
        btn1: Number(last.btnTop.toFixed(2)),
        rawShift: Number((last.btnTop - first.btnTop).toFixed(2)),
        maxBtnDelta: Number(maxBtnDelta.toFixed(2)),
        maxClampErr: Number(maxClampErr.toFixed(2)),
        splitDelta: Number((last.splitDocTop - first.splitDocTop).toFixed(2)),
        maxScrollAfter: Math.round(last.maxScroll),
        focusedAfter: last.focused,
        sameCanvas,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        hash: window.location.hash,
      };
    });
  };

  for (const motion of ['no-preference', 'reduce'] as const) {
    test(`R1-B2a [1920×1080] (${motion}) — scrollY=0 chỉ đọc/passive focus đứng yên, click thật & bàn phím + warnings bù <=2px, biên 403 clamp, mất focus & đổi kỳ nhanh`, async ({page}, info) => {
      test.setTimeout(180000);
      await page.setViewportSize({width: 1920, height: 1080});
      await page.emulateMedia({reducedMotion: motion});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);
      const writeRequests: string[] = [];
      page.on('request', req => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
          writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });

      const summaryPath = `/api/v1/projects/${reportsId}/reports/summary`;
      const geomSubPath = `/api/v1/projects/${reportsId}/road-geometry-submission`;
      let geomReqs = 0;
      let mode: 'warnings' | '403' | 'data' | 'pass' = 'warnings';
      let releaseSummary!: () => void;
      let summaryHeld = new Promise<void>(r => { releaseSummary = r; });
      let markSummarySeen!: () => void;
      let summarySeen = new Promise<void>(r => { markSummarySeen = r; });
      const armHold = (next: 'warnings' | '403' | 'data') => {
        mode = next;
        summaryHeld = new Promise<void>(r => { releaseSummary = r; });
        summarySeen = new Promise<void>(r => { markSummarySeen = r; });
      };

      await page.route(url => url.pathname === geomSubPath, async route => {
        geomReqs += 1;
        await route.continue();
      });
      await page.route(url => url.pathname === summaryPath, async route => {
        if (mode === 'pass') { await route.continue(); return; }
        const snapMode = mode;
        markSummarySeen();
        await summaryHeld;
        if (snapMode === '403') {
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
          return;
        }
        if (snapMode === 'data') {
          await route.continue();
          return;
        }
        const upstream = await route.fetch();
        const real = await upstream.json() as {projectId: string; readAt: string; metrics: unknown[]; warnings?: string[]};
        real.warnings = [
          'CASE_CANDIDATE_HISTORY_NOT_INCLUDED',
          'REAL_AI_NONTERMINAL_HISTORY_NOT_RECORDED',
          'DEFECT_SHARED_IDENTITY_OR_SCOPE_UNKNOWN',
          'DEFECT_SEGMENT_RELATION_UNKNOWN',
        ];
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(real)});
      });

      const drawing = page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first();
      const zoomOut = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-out').first();
      const tagCanvas = () => page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
        if (c) (c as HTMLCanvasElement & {__r1b2Canvas?: boolean}).__r1b2Canvas = true;
      });

      // 1) Read-only at scrollY=0 (including passive focus without click/Enter) -> MUST stay at scrollY=0
      armHold('warnings');
      await page.goto(`${BASE}/?r1b2Read0=${motion}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      await expect(drawing).toBeVisible({timeout: 20000});
      await tagCanvas();
      await zoomOut.focus(); // passive focus ONLY (not real click/Enter)
      const readOnly = await sampleFrames(page, releaseSummary);
      expect(readOnly.y0, 'Start at scrollY=0').toBe(0);
      expect(readOnly.y1, 'Read-only/passive focus at scrollY=0 must NOT auto-scroll').toBe(0);
      expect(readOnly.sameCanvas).toBe(true);
      expect(readOnly.overflowX).toBeLessThanOrEqual(1);

      // 2) Real click Thu nhỏ bản đồ at scrollY=0 + warnings (+70px) -> MUST keep |ΔbuttonTop| <= 2px on EVERY frame!
      armHold('warnings');
      await page.goto(`${BASE}/?r1b2Click0=${motion}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      await expect(drawing).toBeVisible({timeout: 20000});
      await tagCanvas();
      const zoomBeforeClick = Number(await drawing.getAttribute('data-zoom') ?? '0');
      await zoomOut.click();
      await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
        .toBeLessThan(zoomBeforeClick - 0.1);
      const zoomSettledClick = Number(await drawing.getAttribute('data-zoom') ?? '0');
      const hashBefore = await page.evaluate(() => window.location.hash);
      const clickTopWarnings = await sampleFrames(page, releaseSummary);
      expect(clickTopWarnings.y0).toBe(0);
      expect(clickTopWarnings.maxBtnDelta, `1920 ${motion} top click + warnings: every rAF frame <=2px`).toBeLessThanOrEqual(2);
      expect(clickTopWarnings.maxClampErr).toBeLessThanOrEqual(2);
      expect(clickTopWarnings.focusedAfter).toBe(true);
      expect(clickTopWarnings.sameCanvas).toBe(true);
      expect(clickTopWarnings.hash).toBe(hashBefore);
      expect(Math.abs(Number(await drawing.getAttribute('data-zoom') ?? '0') - zoomSettledClick)).toBeLessThanOrEqual(0.05);
      await page.screenshot({path: info.outputPath(`routemap-r1b2-1920-top-click-${motion}.png`)});

      // 3) Keyboard Enter on Thu nhỏ bản đồ at scrollY=0 + warnings -> every rAF frame <=2px
      armHold('warnings');
      await page.goto(`${BASE}/?r1b2Key0=${motion}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      await expect(drawing).toBeVisible({timeout: 20000});
      await tagCanvas();
      const zoomBeforeKey = Number(await drawing.getAttribute('data-zoom') ?? '0');
      await zoomOut.focus();
      await page.keyboard.press('Enter');
      await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
        .toBeLessThan(zoomBeforeKey - 0.1);
      const keyTopWarnings = await sampleFrames(page, releaseSummary);
      expect(keyTopWarnings.maxBtnDelta, `1920 ${motion} keyboard Enter + warnings: every rAF frame <=2px`).toBeLessThanOrEqual(2);
      expect(keyTopWarnings.focusedAfter).toBe(true);
      expect(keyTopWarnings.sameCanvas).toBe(true);

      // 4) Boundary clamp at scrollY=0: click Thu nhỏ bản đồ + 403 (-64px) -> targetY < 0 -> clamped cleanly at 0
      armHold('403');
      await page.goto(`${BASE}/?r1b2Clamp0=${motion}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      await expect(drawing).toBeVisible({timeout: 20000});
      await tagCanvas();
      await zoomOut.click();
      await page.waitForTimeout(120);
      const clampTop403 = await sampleFrames(page, releaseSummary);
      expect(clampTop403.y1).toBe(0);
      expect(clampTop403.maxClampErr, `1920 ${motion} top boundary 403: |actualY - clamp(targetY,0,maxScroll)| <= 2px`).toBeLessThanOrEqual(2);
      expect(clampTop403.sameCanvas).toBe(true);

      // 5) Leave focus outside map after click -> disarms compensation (scrollY stays 0 when warnings arrive)
      armHold('warnings');
      await page.goto(`${BASE}/?r1b2Blur=${motion}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      await expect(drawing).toBeVisible({timeout: 20000});
      await zoomOut.click();
      await page.getByRole('button', {name: 'Lọc báo cáo'}).focus(); // leaves .reportRouteMapCol -> disarms
      const afterBlur = await sampleFrames(page, releaseSummary);
      expect(afterBlur.y1, 'Leaving map focus must disarm scroll compensation').toBe(0);

      // 6) Fast period change (stale period A -> period B) -> cancels A, preserves canvas & 0 extra geometry GET
      armHold('warnings');
      await page.goto(`${BASE}/?r1b2Stale=${motion}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      await expect(drawing).toBeVisible({timeout: 20000});
      await tagCanvas();
      await zoomOut.click();
      const geomBeforePeriod = geomReqs;
      const releaseStaleA = releaseSummary;
      mode = 'pass';
      await page.getByRole('button', {name: '7 ngày'}).click();
      releaseStaleA();
      await expect(page.locator('.reportKpiCard')).toHaveCount(4, {timeout: 15000});
      await page.waitForTimeout(300);
      const staleCheck = await page.evaluate(() => ({
        y: window.scrollY,
        sameCanvas: Boolean((document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas') as (HTMLCanvasElement & {__r1b2Canvas?: boolean}) | null)?.__r1b2Canvas),
      }));
      expect(staleCheck.y, 'Period switch from scrollY=0 must cancel stale anchor and stay at y=0').toBe(0);
      expect(staleCheck.sameCanvas).toBe(true);
      expect(geomReqs).toBe(geomBeforePeriod);

      const unexpectedErrors = errors.filter(e => !e.includes(summaryPath));
      console.log(`[R1-B2][1920][${motion}]`, JSON.stringify({
        readOnly, clickTopWarnings, keyTopWarnings, clampTop403, afterBlur, staleCheck, unexpectedErrors, writeRequests,
      }));
      expect(writeRequests).toEqual([]);
      expect(unexpectedErrors).toEqual([]);
    });

    test(`R1-B2b [1440×900] (${motion}) — click/bàn phím giữ <=2px, wheel chủ đích trên vùng bản đồ ưu tiên cuộn người dùng, đổi tab/biên`, async ({page}, info) => {
      test.setTimeout(180000);
      await page.setViewportSize({width: 1440, height: 900});
      await page.emulateMedia({reducedMotion: motion});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);
      const writeRequests: string[] = [];
      page.on('request', req => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
          writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });

      const summaryPath = `/api/v1/projects/${reportsId}/reports/summary`;
      let mode: 'warnings' | 'data' | 'empty' | '403' | 'pass' = 'warnings';
      let releaseSummary!: () => void;
      let summaryHeld = new Promise<void>(r => { releaseSummary = r; });
      let markSummarySeen!: () => void;
      let summarySeen = new Promise<void>(r => { markSummarySeen = r; });
      const armHold = (next: 'warnings' | 'data' | 'empty' | '403') => {
        mode = next;
        summaryHeld = new Promise<void>(r => { releaseSummary = r; });
        summarySeen = new Promise<void>(r => { markSummarySeen = r; });
      };

      await page.route(url => url.pathname === summaryPath, async route => {
        if (mode === 'pass') { await route.continue(); return; }
        const snap = mode;
        markSummarySeen();
        await summaryHeld;
        if (snap === 'data') { await route.continue(); return; }
        if (snap === 'empty') {
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({projectId: reportsId, readAt: '2026-12-06T12:00:00Z', metrics: [], warnings: []})});
          return;
        }
        if (snap === '403') {
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
          return;
        }
        const upstream = await route.fetch();
        const real = await upstream.json() as {projectId: string; readAt: string; metrics: unknown[]; warnings?: string[]};
        real.warnings = [
          'CASE_CANDIDATE_HISTORY_NOT_INCLUDED',
          'REAL_AI_NONTERMINAL_HISTORY_NOT_RECORDED',
          'DEFECT_SHARED_IDENTITY_OR_SCOPE_UNKNOWN',
          'DEFECT_SEGMENT_RELATION_UNKNOWN',
        ];
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(real)});
      });

      const drawing = page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first();
      const zoomOut = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-out').first();
      const tagCanvas = () => page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
        if (c) (c as HTMLCanvasElement & {__r1b2Canvas?: boolean}).__r1b2Canvas = true;
      });

      // 1) Keyboard Space on Thu nhỏ bản đồ at scrollY=0 (where native anchor is off!) + warnings -> <=2px
      armHold('warnings');
      await page.goto(`${BASE}/?r1b2Key1440=${motion}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      await expect(drawing).toBeVisible({timeout: 20000});
      await tagCanvas();
      const zoomBefore = Number(await drawing.getAttribute('data-zoom') ?? '0');
      await zoomOut.focus();
      await page.keyboard.press('Space');
      await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
        .toBeLessThan(zoomBefore - 0.1);
      const key1440 = await sampleFrames(page, releaseSummary);
      expect(key1440.maxBtnDelta, `1440 ${motion} keyboard Space + warnings <= 2px`).toBeLessThanOrEqual(2);
      expect(key1440.focusedAfter).toBe(true);
      expect(key1440.sameCanvas).toBe(true);
      await page.screenshot({path: info.outputPath(`routemap-r1b2-1440-keyboard-${motion}.png`)});

      // 2) Intentional wheel scroll over map area AFTER clicking Thu nhỏ bản đồ -> MUST prioritize user wheel!
      armHold('data');
      await page.goto(`${BASE}/?r1b2Wheel1440=${motion}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      await expect(drawing).toBeVisible({timeout: 20000});
      await tagCanvas();
      await page.evaluate(() => window.scrollTo({top: 220, behavior: 'instant' as ScrollBehavior}));
      await zoomOut.click();
      await page.waitForTimeout(80);
      const box = (await drawing.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 180);
      await page.waitForTimeout(160);
      const yAfterWheel = await page.evaluate(() => window.scrollY);
      expect(yAfterWheel, 'Wheel over map canvas scrolls document because scrollZoom is disabled').toBeGreaterThan(260);
      const wheelResult = await sampleFrames(page, releaseSummary);
      expect(Math.abs(wheelResult.y1 - yAfterWheel), 'Arrival after user wheel must NOT fight or revert user scroll').toBeLessThanOrEqual(2);
      expect(wheelResult.sameCanvas).toBe(true);
      await page.screenshot({path: info.outputPath(`routemap-r1b2-1440-wheel-${motion}.png`)});

      const unexpectedErrors = errors.filter(e => !e.includes(summaryPath));
      console.log(`[R1-B2][1440][${motion}]`, JSON.stringify({key1440, yAfterWheel, wheelResult, unexpectedErrors, writeRequests}));
      expect(writeRequests).toEqual([]);
      expect(unexpectedErrors).toEqual([]);
    });

    test(`R1-B2c [375×812 Mobile] (${motion}) — click thật trên map qua data/empty/403/503/warnings, >=25 rAF frame, 0 bù kép & 0 tràn ngang`, async ({page}, info) => {
      test.setTimeout(180000);
      await page.setViewportSize({width: 375, height: 812});
      await page.emulateMedia({reducedMotion: motion});
      const {reportsId} = await getDockerProjects(page);
      const errors = observeUnexpectedErrors(page);
      const writeRequests: string[] = [];
      page.on('request', req => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
          writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });

      const summaryPath = `/api/v1/projects/${reportsId}/reports/summary`;
      type MobileKind = 'data' | 'empty' | '403' | '503' | 'warnings';
      let mode: MobileKind = 'data';
      let releaseSummary!: () => void;
      let summaryHeld = new Promise<void>(r => { releaseSummary = r; });
      let markSummarySeen!: () => void;
      let summarySeen = new Promise<void>(r => { markSummarySeen = r; });
      const armHold = (next: MobileKind) => {
        mode = next;
        summaryHeld = new Promise<void>(r => { releaseSummary = r; });
        summarySeen = new Promise<void>(r => { markSummarySeen = r; });
      };

      await page.route(url => url.pathname === summaryPath, async route => {
        const snap = mode;
        markSummarySeen();
        await summaryHeld;
        if (snap === 'data') { await route.continue(); return; }
        if (snap === 'empty') {
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({projectId: reportsId, readAt: '2026-12-06T12:00:00Z', metrics: [], warnings: []})});
          return;
        }
        if (snap === '403') {
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
          return;
        }
        if (snap === '503') {
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Service Unavailable'})});
          return;
        }
        const upstream = await route.fetch();
        const real = await upstream.json() as {projectId: string; readAt: string; metrics: unknown[]; warnings?: string[]};
        real.warnings = [
          'CASE_CANDIDATE_HISTORY_NOT_INCLUDED',
          'REAL_AI_NONTERMINAL_HISTORY_NOT_RECORDED',
          'DEFECT_SHARED_IDENTITY_OR_SCOPE_UNKNOWN',
          'DEFECT_SEGMENT_RELATION_UNKNOWN',
        ];
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(real)});
      });

      const mobileResults: Array<Record<string, unknown>> = [];
      for (const kind of ['data', 'empty', '403', '503', 'warnings'] as const) {
        armHold(kind);
        await page.goto(`${BASE}/?r1b2Mob=${motion}-${kind}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
        await summarySeen;
        const drawing = page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first();
        await expect(drawing).toBeVisible({timeout: 20000});
        const zoomOut = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-out').first();
        await page.evaluate(() => {
          const c = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
          if (c) (c as HTMLCanvasElement & {__r1b2Canvas?: boolean}).__r1b2Canvas = true;
        });
        await scrollBelowStickyHeader(page, zoomOut);
        const zoomBefore = Number(await drawing.getAttribute('data-zoom') ?? '0');
        await zoomOut.click();
        await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
          .toBeLessThan(zoomBefore - 0.1);
        await page.waitForTimeout(100);
        const res = await sampleFrames(page, releaseSummary);
        expect(res.maxBtnDelta, `375×812 ${motion} ${kind}: every rAF frame <=2px (0 double compensation)`).toBeLessThanOrEqual(2);
        expect(res.maxClampErr).toBeLessThanOrEqual(2);
        expect(res.focusedAfter).toBe(true);
        expect(res.sameCanvas).toBe(true);
        expect(res.overflowX).toBeLessThanOrEqual(1);
        if (kind === 'data' || kind === 'warnings') {
          await page.screenshot({path: info.outputPath(`routemap-r1b2-375-${kind}-${motion}.png`)});
        }
        mobileResults.push({kind, source: kind === 'data' ? 'Docker thật' : 'Mock GET', ...res});
      }

      const unexpectedErrors = errors.filter(e => !e.includes(summaryPath));
      console.log(`[R1-B2][375][${motion}]`, JSON.stringify({mobileResults, unexpectedErrors, writeRequests}));
      expect(writeRequests).toEqual([]);
      expect(unexpectedErrors).toEqual([]);
    });
  }
});

test.describe('Task R1-B3 — Ma trận 30 tổ hợp (1920×1080, 1440×900, 375×812), race đổi kỳ/403/503/retry, Back/F5 & rà UI Reports/Geometry', () => {
  const sampleR1B3Frames = async (page: Page, release: () => void) => {
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('.reportRouteMapCol .maplibregl-ctrl-zoom-out')!;
      const split = document.querySelector<HTMLElement>('.reportRouteSplit')!;
      const read = () => {
        const br = btn.getBoundingClientRect();
        const sr = split.getBoundingClientRect();
        return {
          y: window.scrollY,
          maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
          btnTop: br.top,
          btnDocTop: window.scrollY + br.top,
          splitDocTop: window.scrollY + sr.top,
          focused: document.activeElement === btn,
        };
      };
      const w = window as unknown as {__r1b3Frames?: ReturnType<typeof read>[]; __r1b3Stop?: boolean};
      w.__r1b3Frames = [read()];
      w.__r1b3Stop = false;
      const tick = () => {
        w.__r1b3Frames!.push(read());
        if (!w.__r1b3Stop) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    release();
    await expect.poll(
      () => page.locator('[data-testid="report-summary-status-wrap"]').getAttribute('data-summary-status'),
      {timeout: 15000},
    ).not.toBe('loading');
    await page.waitForTimeout(420); // >= 25 rAF frames
    return page.evaluate(() => {
      const w = window as unknown as {
        __r1b3Frames: Array<{y: number; maxScroll: number; btnTop: number; btnDocTop: number; splitDocTop: number; focused: boolean}>;
        __r1b3Stop: boolean;
      };
      w.__r1b3Stop = true;
      const frames = w.__r1b3Frames;
      const first = frames[0];
      const last = frames[frames.length - 1];
      let maxBtnDelta = 0;
      let maxClampErr = 0;
      for (const f of frames) {
        const rawDelta = Math.abs(f.btnTop - first.btnTop);
        if (rawDelta > maxBtnDelta) maxBtnDelta = rawDelta;
        const targetY = first.y + (f.btnDocTop - first.btnDocTop);
        const clampedY = Math.max(0, Math.min(f.maxScroll, targetY));
        const clampErr = Math.abs(f.y - clampedY);
        if (clampErr > maxClampErr) maxClampErr = clampErr;
      }
      const canvas = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
      const sameCanvas = Boolean((canvas as (HTMLCanvasElement & {__r1b3Canvas?: boolean}) | null)?.__r1b3Canvas);
      return {
        frameCount: frames.length,
        y0: Number(first.y.toFixed(2)),
        y1: Number(last.y.toFixed(2)),
        dY: Number((last.y - first.y).toFixed(2)),
        btn0: Number(first.btnTop.toFixed(2)),
        btn1: Number(last.btnTop.toFixed(2)),
        rawShift: Number((last.btnTop - first.btnTop).toFixed(2)),
        maxBtnDelta: Number(maxBtnDelta.toFixed(2)),
        maxClampErr: Number(maxClampErr.toFixed(2)),
        splitDelta: Number((last.splitDocTop - first.splitDocTop).toFixed(2)),
        maxScrollAfter: Math.round(last.maxScroll),
        focusedAfter: last.focused,
        sameCanvas,
        overflowX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        hash: window.location.hash,
      };
    });
  };

  for (const vp of [
    {w: 1920, h: 1080, tag: '1920', scrollTarget: 0, minBtnH: 40},
    {w: 1440, h: 900, tag: '1440', scrollTarget: 400, minBtnH: 40},
    {w: 375, h: 812, tag: '375', scrollTarget: 1200, minBtnH: 44},
  ]) {
    test(`R1-B3 [Reports + Geometry] — ${vp.tag} (${vp.w}×${vp.h}): 10 tổ hợp rAF (2 motion × 5 trạng thái), race đổi kỳ/403/503/retry, Back/F5 & UI Geometry`, async ({page}, info) => {
      test.setTimeout(240000);
      await page.setViewportSize({width: vp.w, height: vp.h});
      const reportsId = '72f84201-c001-4000-8000-000000000001';
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const writeRequests: string[] = [];
      const otherProjectRequests: string[] = [];
      page.on('request', req => {
        if (!req.url().includes('/api/v1/')) return;
        const pathname = new URL(req.url()).pathname;
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method())) {
          writeRequests.push(`${req.method()} ${pathname}`);
        }
        const m = pathname.match(/^\/api\/v1\/projects\/([0-9a-f-]{36})\b/i);
        if (m && m[1].toLowerCase() !== reportsId) {
          otherProjectRequests.push(`${req.method()} ${pathname}`);
        }
      });

      const summaryPath = `/api/v1/projects/${reportsId}/reports/summary`;
      const geomSubPath = `/api/v1/projects/${reportsId}/road-geometry-submission`;
      const projectsListPath = '/api/v1/projects';
      const projectsOverviewPath = '/api/v1/projects/overviews';
      const longProjectName = 'Tuyến đường ven kênh Đông qua khu dân cư Nguyễn Đình Chiểu, đoạn từ cầu Hòa Bình đến nút giao Trường Sơn (kiểm thử nhãn tiếng Việt dài)';

      type MatrixKind = 'data' | 'empty' | '403' | '503' | 'long';
      let mode: MatrixKind | 'pass' = 'pass';
      let mockLongProjectTitle = false;
      let geomReqs = 0;
      let releaseSummary!: () => void;
      let summaryHeld = new Promise<void>(r => { releaseSummary = r; });
      let markSummarySeen!: () => void;
      let summarySeen = new Promise<void>(r => { markSummarySeen = r; });

      const armHold = (next: MatrixKind) => {
        mode = next;
        summaryHeld = new Promise<void>(r => { releaseSummary = r; });
        summarySeen = new Promise<void>(r => { markSummarySeen = r; });
      };

      // Mock long Vietnamese project title ONLY on the designated project (no UI project switch!)
      await page.route(url => url.pathname === projectsListPath || url.pathname === projectsOverviewPath, async route => {
        if (!mockLongProjectTitle || route.request().method() !== 'GET') { await route.continue(); return; }
        const upstream = await route.fetch();
        const json = await upstream.json() as unknown;
        const patch = (item: Record<string, unknown>) => {
          const id = String(item.projectId ?? item.id ?? '');
          return id === reportsId ? {...item, name: longProjectName} : item;
        };
        const patched = Array.isArray(json)
          ? json.map(item => patch(item as Record<string, unknown>))
          : (json && typeof json === 'object' && Array.isArray((json as {items?: unknown[]}).items))
            ? {...(json as Record<string, unknown>), items: (json as {items: Record<string, unknown>[]}).items.map(patch)}
            : json;
        await route.fulfill({status: upstream.status(), contentType: 'application/json', body: JSON.stringify(patched)});
      });

      await page.route(url => url.pathname === geomSubPath, async route => {
        geomReqs += 1;
        await route.continue();
      });

      // Track individual held summary responses cleanly so stale-period tests can hold A while passing B
      let holdNextOnly: 'warnings' | null = null;
      let releaseStaleHold: (() => void) | null = null;
      let markStaleSeen: (() => void) | null = null;

      await page.route(url => url.pathname === summaryPath, async route => {
        if (holdNextOnly === 'warnings') {
          holdNextOnly = null;
          const stalePromise = new Promise<void>(r => { releaseStaleHold = r; });
          markStaleSeen?.();
          await stalePromise;
          try {
            const upstream = await route.fetch();
            const real = await upstream.json() as {projectId: string; readAt: string; metrics: unknown[]; warnings?: string[]};
            real.warnings = [
              'CASE_CANDIDATE_HISTORY_NOT_INCLUDED',
              'REAL_AI_NONTERMINAL_HISTORY_NOT_RECORDED',
              'DEFECT_SHARED_IDENTITY_OR_SCOPE_UNKNOWN',
              'DEFECT_SEGMENT_RELATION_UNKNOWN',
            ];
            await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(real)});
          } catch {
            // Request was cleanly aborted by React AbortController on fast period switch
          }
          return;
        }
        if (mode === 'pass') { await route.continue(); return; }
        const snap = mode;
        markSummarySeen();
        await summaryHeld;
        if (snap === 'data') { await route.continue(); return; }
        if (snap === 'empty') {
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({projectId: reportsId, readAt: '2026-12-06T12:00:00Z', metrics: [], warnings: []})});
          return;
        }
        if (snap === '403') {
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
          return;
        }
        if (snap === '503') {
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Service Unavailable'})});
          return;
        }
        const upstream = await route.fetch();
        const real = await upstream.json() as {projectId: string; readAt: string; metrics: Array<{code: string; dimensions: Record<string, string>; value: number | null; unit: string}>; warnings?: string[]};
        real.warnings = [
          'CASE_CANDIDATE_HISTORY_NOT_INCLUDED',
          'REAL_AI_NONTERMINAL_HISTORY_NOT_RECORDED',
          'DEFECT_SHARED_IDENTITY_OR_SCOPE_UNKNOWN',
          'DEFECT_SEGMENT_RELATION_UNKNOWN',
        ];
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(real)});
      });

      const drawing = page.locator('.reportRouteMapCol .routeDrawing[data-ready="true"]').first();
      const zoomOut = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-out').first();
      const tagCanvas = () => page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
        if (c) (c as HTMLCanvasElement & {__r1b3Canvas?: boolean}).__r1b3Canvas = true;
      });

      // Part A: 10 combinations per viewport (2 motions × 5 states = 30 total across 1920/1440/375)
      const matrixRows: Array<Record<string, unknown>> = [];
      for (const motion of ['no-preference', 'reduce'] as const) {
        await page.emulateMedia({reducedMotion: motion});
        for (const kind of ['data', 'empty', '403', '503', 'long'] as const) {
          mockLongProjectTitle = kind === 'long';
          armHold(kind);
          await page.goto(`${BASE}/?r1b3=${vp.tag}-${motion}-${kind}#/${reportsId}/reports?from=2026-11-01&to=2026-12-31`, {waitUntil: 'domcontentloaded'});
          await summarySeen;
          await expect(drawing).toBeVisible({timeout: 20000});
          await tagCanvas();

          if (vp.tag === '375') {
            await scrollBelowStickyHeader(page, zoomOut);
          } else if (vp.scrollTarget > 0) {
            await page.evaluate(y => window.scrollTo({top: y, behavior: 'instant' as ScrollBehavior}), vp.scrollTarget);
            await page.waitForTimeout(80);
          }

          const zoomBefore = Number(await drawing.getAttribute('data-zoom') ?? '0');
          await zoomOut.click();
          await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
            .toBeLessThan(zoomBefore - 0.1);
          const zoomSettled = Number(await drawing.getAttribute('data-zoom') ?? '0');
          const hashBefore = await page.evaluate(() => window.location.hash);

          const res = await sampleR1B3Frames(page, releaseSummary);
          const zoomAfter = Number(await drawing.getAttribute('data-zoom') ?? '0');

          // Gate: <= 2px per-frame when within scroll bounds, or <= 2px against clamp(targetY, 0, maxScroll) at boundary
          expect(res.maxClampErr, `${vp.tag} ${motion} ${kind}: per-frame clamp err <= 2px`).toBeLessThanOrEqual(2);
          if (!(vp.tag === '1920' && res.y0 === 0 && res.splitDelta < 0)) {
            expect(res.maxBtnDelta, `${vp.tag} ${motion} ${kind}: per-frame |ΔbuttonTop| <= 2px`).toBeLessThanOrEqual(2);
          }
          expect(res.sameCanvas, `${vp.tag} ${motion} ${kind}: keep same canvas`).toBe(true);
          expect(res.focusedAfter, `${vp.tag} ${motion} ${kind}: keep focus`).toBe(true);
          expect(Math.abs(zoomAfter - zoomSettled)).toBeLessThanOrEqual(0.05);
          expect(res.hash).toBe(hashBefore);
          expect(res.overflowX).toBeLessThanOrEqual(1);

          if (kind === 'long' && motion === 'no-preference') {
            await page.screenshot({path: info.outputPath(`routemap-r1b3-long-${vp.tag}.png`)});
          }

          matrixRows.push({
            vp: vp.tag,
            motion,
            kind,
            source: kind === 'data' ? 'Docker thật' : 'Mock GET',
            ...res,
          });
        }
      }
      mockLongProjectTitle = false;

      // Part B: Races (503 retry -> map click; stale period A -> B preserving Satellite + zoom; 403 + WebGL loss; Back / F5)
      await page.emulateMedia({reducedMotion: 'no-preference'});

      // B1: 503 -> Enter Thử tải lại -> click Thu nhỏ bản đồ while retry pending -> 200+warnings keeps focus on map & <=2px
      armHold('503');
      await page.goto(`${BASE}/?r1b3RetryRace=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      releaseSummary();
      const retryBtn = page.locator('[data-testid="report-summary-status-wrap"] .resourceRetry');
      await expect(retryBtn).toBeVisible({timeout: 15000});
      await expect(drawing).toBeVisible({timeout: 20000});
      await tagCanvas();
      armHold('long');
      await retryBtn.focus();
      await page.keyboard.press('Enter');
      await summarySeen;
      if (vp.tag === '375') await scrollBelowStickyHeader(page, zoomOut);
      const zoomBeforeRetryMap = Number(await drawing.getAttribute('data-zoom') ?? '0');
      await zoomOut.click();
      await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
        .toBeLessThan(zoomBeforeRetryMap - 0.1);
      const retryToMap = await sampleR1B3Frames(page, releaseSummary);
      expect(retryToMap.maxBtnDelta, `${vp.tag}: retry->map click keeps <=2px`).toBeLessThanOrEqual(2);
      expect(retryToMap.focusedAfter, `${vp.tag}: retry 200 must NOT steal focus moved to map`).toBe(true);
      expect(retryToMap.sameCanvas).toBe(true);
      await page.screenshot({path: info.outputPath(`routemap-r1b3-retry-map-${vp.tag}.png`)});

      // B2: Stale period A vs period B preserving Satellite basemap, zoom, canvas & 0 extra geometry GETs
      mode = 'pass';
      await page.goto(`${BASE}/?r1b3PeriodRace=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await expect(drawing).toBeVisible({timeout: 20000});
      await expect(page.locator('.reportKpiCard')).toHaveCount(4, {timeout: 15000});
      await tagCanvas();
      const satBtn = page.locator('.routeMapToolbar').getByRole('button', {name: 'Vệ tinh'});
      await scrollBelowStickyHeader(page, satBtn);
      await satBtn.click();
      await expect(satBtn).toHaveAttribute('aria-pressed', 'true');
      const zoomIn = page.locator('.reportRouteMapCol .maplibregl-ctrl-zoom-in').first();
      const zBeforeSat = Number(await drawing.getAttribute('data-zoom') ?? '0');
      await zoomIn.click();
      await expect.poll(async () => Number(await drawing.getAttribute('data-zoom') ?? '0'), {timeout: 5000})
        .toBeGreaterThan(zBeforeSat + 0.2);
      await page.waitForTimeout(250);
      const zPinned = Number(await drawing.getAttribute('data-zoom') ?? '0');
      const geomBeforePeriod = geomReqs;

      // Trigger period A (7 ngày, held with warnings), click map, then immediately switch to period B (30 ngày, fast real Docker)
      const staleSeenPromise = new Promise<void>(r => { markStaleSeen = r; });
      holdNextOnly = 'warnings';
      await page.getByRole('button', {name: '7 ngày'}).click();
      await staleSeenPromise;
      await page.getByRole('button', {name: '30 ngày'}).click();
      await expect(page.locator('.reportKpiCard')).toHaveCount(4, {timeout: 15000});
      releaseStaleHold?.();
      await page.waitForTimeout(350);
      const afterPeriodRace = await page.evaluate(() => ({
        sameCanvas: Boolean((document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas') as (HTMLCanvasElement & {__r1b3Canvas?: boolean}) | null)?.__r1b3Canvas),
        satPressed: document.querySelector<HTMLButtonElement>('.routeMapToolbar button[aria-pressed="true"]')?.textContent?.trim() ?? '',
        warningsCount: document.querySelectorAll('.reportWarnings').length,
      }));
      const zAfterPeriod = Number(await drawing.getAttribute('data-zoom') ?? '0');
      expect(afterPeriodRace.sameCanvas, `${vp.tag}: fast period race must keep same canvas`).toBe(true);
      expect(afterPeriodRace.satPressed, `${vp.tag}: fast period race must keep Satellite layer`).toBe('Vệ tinh');
      expect(afterPeriodRace.warningsCount, `${vp.tag}: stale period A warnings must NOT overwrite period B`).toBe(0);
      expect(Math.abs(zAfterPeriod - zPinned)).toBeLessThanOrEqual(0.05);
      expect(geomReqs, `${vp.tag}: fast period race must make 0 extra geometry GETs`).toBe(geomBeforePeriod);
      await page.screenshot({path: info.outputPath(`routemap-r1b3-period-race-${vp.tag}.png`)});

      // B3: 403 + WEBGL_lose_context -> summary 403 immediately drops map promise
      armHold('403');
      await page.goto(`${BASE}/?r1b3403Loss=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await summarySeen;
      releaseSummary();
      await expect(drawing).toBeVisible({timeout: 20000});
      await expect(page.locator('[data-testid="report-summary-status-wrap"]')).toContainText('Bạn vẫn có thể xem bản đồ tuyến bên dưới.');
      const lostOk = await page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('.reportRouteMapCol .routeDrawing canvas');
        const gl = (c?.getContext('webgl2') ?? c?.getContext('webgl')) as WebGLRenderingContext | WebGL2RenderingContext | null;
        const ext = gl?.getExtension('WEBGL_lose_context');
        if (!ext) return false;
        ext.loseContext();
        return Boolean(gl?.isContextLost());
      });
      expect(lostOk).toBe(true);
      await expect(page.locator('.reportRouteMapCol [data-testid="route-map-failed"]')).toBeVisible({timeout: 5000});
      await expect(page.locator('[data-testid="report-summary-status-wrap"]')).not.toContainText('bản đồ tuyến bên dưới');

      // B4: Real Back / F5 keeping period, tab, scrollY=0 & 0 geometry GET on comparison F5/Back
      mode = 'pass';
      await page.goto(`${BASE}/?r1b3Nav=${vp.tag}#/${reportsId}/reports`, {waitUntil: 'domcontentloaded'});
      await expect(page.locator('.reportKpiCard')).toHaveCount(4, {timeout: 15000});
      await page.locator('main input[name="from"]').fill('2026-11-01');
      await page.locator('main input[name="to"]').fill('2026-12-31');
      const filterResp = page.waitForResponse(r => r.url().includes('/reports/summary') && r.url().includes('from='));
      await page.getByRole('button', {name: 'Lọc báo cáo'}).click();
      await filterResp;
      await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('from=2026-11-01&to=2026-12-31');

      // Navigate away via real link (Danh mục & Lưu giữ) -> Back restores Tổng hợp + period + map, y=0
      await page.locator('.reportSystemLink').click();
      await expect.poll(() => page.evaluate(() => window.location.hash), {timeout: 10000}).toContain('/system');
      await page.goBack({waitUntil: 'domcontentloaded'});
      await expect(page.getByRole('tab', {name: 'Tổng hợp'})).toHaveAttribute('aria-selected', 'true', {timeout: 15000});
      await expect(page.locator('.reportKpiCard')).toHaveCount(4, {timeout: 15000});
      await expect(drawing).toBeVisible({timeout: 20000});
      const backState = await page.evaluate(() => ({hash: window.location.hash, y: window.scrollY}));
      expect(backState.hash).not.toContain('tab=comparison');
      expect(backState.hash).toContain('from=2026-11-01&to=2026-12-31');
      expect(backState.y, 'Back to summary must stay at y=0 (no forced scroll)').toBe(0);
      await page.screenshot({path: info.outputPath(`routemap-r1b3-back-f5-${vp.tag}.png`)});

      // Switch to Đối chiếu -> F5 keeps tab=comparison + period + y=0 + 0 geometry GETs -> link to Activity -> Back restores Đối chiếu + period
      await page.getByRole('tab', {name: 'Đối chiếu'}).click();
      await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('tab=comparison');
      await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 15000});
      const geomBeforeF5 = geomReqs;
      await page.reload({waitUntil: 'domcontentloaded'});
      await expect(page.getByRole('tab', {name: 'Đối chiếu'})).toHaveAttribute('aria-selected', 'true', {timeout: 15000});
      await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 15000});
      const f5State = await page.evaluate(() => ({hash: window.location.hash, y: window.scrollY}));
      expect(f5State.hash).toContain('tab=comparison');
      expect(f5State.hash).toContain('from=2026-11-01&to=2026-12-31');
      expect(f5State.y, 'F5 on comparison must stay at top (no auto-scroll)').toBe(0);
      expect(geomReqs, 'F5 on tab=comparison must make 0 geometry GETs').toBe(geomBeforeF5);
      await page.getByRole('link', {name: /Mở Nhật ký/}).click();
      await expect.poll(() => page.evaluate(() => window.location.hash), {timeout: 10000}).toContain('/activity');
      await page.goBack({waitUntil: 'domcontentloaded'});
      await expect(page.getByRole('tab', {name: 'Đối chiếu'})).toHaveAttribute('aria-selected', 'true', {timeout: 15000});
      await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('tab=comparison');
      await expect.poll(() => page.evaluate(() => window.location.hash)).toContain('from=2026-11-01&to=2026-12-31');
      expect(geomReqs, 'Back to tab=comparison must make 0 geometry GETs').toBe(geomBeforeF5);

      // Return to Tổng hợp for 5 DOM gate checks
      await page.getByRole('tab', {name: 'Tổng hợp'}).click();
      await expect(page.locator('.reportKpiCard')).toHaveCount(4, {timeout: 15000});

      // 5 Mandatory DOM gates on Reports
      const domGate = await page.evaluate(() => {
        const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        const buttons = Array.from(document.querySelectorAll<HTMLElement>('.supReports button, .supReports a.secondary'))
          .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0);
        let maxOverlap = 0;
        for (let i = 0; i < buttons.length; i++) {
          const a = buttons[i].getBoundingClientRect();
          for (let j = i + 1; j < buttons.length; j++) {
            const b = buttons[j].getBoundingClientRect();
            const ow = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const oh = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ow > 1 && oh > 1) maxOverlap = Math.max(maxOverlap, Math.min(ow, oh));
          }
        }
        const clipped = buttons.filter(el => {
          const cs = getComputedStyle(el);
          return (cs.overflowY === 'hidden' || cs.overflow === 'hidden') && el.scrollHeight > el.clientHeight + 2;
        }).length;
        return {overflowX, maxOverlap: Number(maxOverlap.toFixed(2)), clipped};
      });
      const primaryContrast = await measureButtonContrast(page, '.reportFilterInputs button[type="submit"]');
      expect(domGate.overflowX).toBeLessThanOrEqual(1);
      expect(domGate.maxOverlap).toBeLessThanOrEqual(1);
      expect(domGate.clipped).toBe(0);
      expect(primaryContrast).toBeGreaterThanOrEqual(4.5);

      // Part C: Geometry UI audit on the SAME designated project 72f84201-c001-4000-8000-000000000001
      // Real Docker state on this project: CONFIRMED + sampleOnly=true + CRS CANDIDATE -> renders truthful illustration notice
      await page.goto(`${BASE}/?r1b3Geo=${vp.tag}#/${reportsId}/geometry`, {waitUntil: 'domcontentloaded'});
      await expect(page.getByRole('heading', {name: 'Tuyến & Phạm vi bảo hành'})).toBeVisible({timeout: 15000});
      await expect(page.locator('.routeIdentity')).toContainText('Đã xác nhận', {timeout: 15000});
      await expect(page.locator('.routePanel')).toHaveAttribute('data-canonical-status', 'sample', {timeout: 15000});
      await expect(page.locator('.routePanel')).toContainText('Hình học minh họa · Hệ tọa độ chưa xác thực', {timeout: 15000});
      const readinessToggle = page.locator('.routeReadiness summary');
      if (await readinessToggle.count()) {
        await readinessToggle.first().click();
        await expect(page.locator('.routeReadiness')).toContainText('Kiểm tra hệ tọa độ');
      }
      const reloadGeomResp = page.waitForResponse(r => r.url().includes(`/projects/${reportsId}/road-geometry-submission`) && r.status() === 200);
      await page.getByRole('button', {name: 'Tải lại', exact: true}).click();
      await reloadGeomResp;
      await expect(page.locator('.routePanel')).toHaveAttribute('data-canonical-status', 'sample', {timeout: 15000});
      await expect(page.locator('.routePanel')).toContainText('Hình học minh họa · Hệ tọa độ chưa xác thực', {timeout: 15000});
      const geoDom = await page.evaluate(() => {
        const overflowX = Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
        const controls = Array.from(document.querySelectorAll<HTMLElement>('.routeReview button, .routeReview summary'))
          .filter(el => el.offsetWidth > 0 && el.offsetHeight > 0);
        let maxOverlap = 0;
        for (let i = 0; i < controls.length; i++) {
          const a = controls[i].getBoundingClientRect();
          for (let j = i + 1; j < controls.length; j++) {
            const b = controls[j].getBoundingClientRect();
            const ow = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const oh = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ow > 1 && oh > 1) maxOverlap = Math.max(maxOverlap, Math.min(ow, oh));
          }
        }
        const clipped = controls.filter(el => {
          const cs = getComputedStyle(el);
          return (cs.overflowY === 'hidden' || cs.overflow === 'hidden') && el.scrollHeight > el.clientHeight + 2;
        }).length;
        const hash = window.location.hash;
        const statusText = document.querySelector('.routeIdentity')?.textContent?.trim() ?? '';
        const panelText = document.querySelector('.routePanel')?.textContent?.trim() ?? '';
        return {overflowX, maxOverlap: Number(maxOverlap.toFixed(2)), clipped, hash, statusText, panelText};
      });
      expect(geoDom.hash).toContain(`#/${reportsId}/geometry`);
      expect(geoDom.overflowX).toBeLessThanOrEqual(1);
      expect(geoDom.maxOverlap).toBeLessThanOrEqual(1);
      expect(geoDom.clipped).toBe(0);
      await page.screenshot({path: info.outputPath(`routemap-r1b3-geometry-${vp.tag}.png`)});

      const unexpectedErrors = errors.filter(e => !e.includes(summaryPath));
      console.log(`[R1-B3][${vp.tag}]`, JSON.stringify({
        projectId: reportsId,
        matrixCount: matrixRows.length,
        matrixSummary: matrixRows.map(r => ({m: r.motion, k: r.kind, src: r.source, dY: r.dY, raw: r.rawShift, maxBtn: r.maxBtnDelta, clampErr: r.maxClampErr})),
        retryToMap: {maxBtn: retryToMap.maxBtnDelta, focused: retryToMap.focusedAfter, sameCanvas: retryToMap.sameCanvas},
        afterPeriodRace,
        f5State,
        backState,
        domGate,
        primaryContrast,
        geoDom: {overflowX: geoDom.overflowX, maxOverlap: geoDom.maxOverlap, clipped: geoDom.clipped, hash: geoDom.hash},
        otherProjectRequests,
        unexpectedErrors,
        writeRequests,
      }));
      expect(otherProjectRequests, 'Must ONLY touch designated project 72f84201-c001-4000-8000-000000000001').toEqual([]);
      expect(writeRequests).toEqual([]);
      expect(unexpectedErrors).toEqual([]);
    });
  }
});
