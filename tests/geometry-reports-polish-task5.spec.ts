import {expect, test} from '@playwright/test';
import {openSupervisor, supOrigin} from '../tools/test-profile.mjs';

const PROJECT = '72f84201-c001-4000-8000-000000000001';
const SECTION_A = '11111111-1111-4111-8111-111111111111';
const VERSION_A = 'c48d9a93-1111-4111-8111-111111111111';
const SET_A = 'eeeeeeee-1111-4111-8111-111111111111';
const SEG_1 = 'ffffffff-1111-4111-8111-111111111111';
const LINE_A = {type: 'LineString', coordinates: [[106.700, 10.740], [106.704, 10.741]]};

test.describe('Task 5 — Polish & 375x812 Hình học / Báo cáo', () => {
  test('Báo cáo 375x812: nút Lọc báo cáo tương phản >= 4.5, Hướng dẫn/ProjectPicker đủ chữ, Chỉ số 1 dòng, attribution/scale 2 nền, nhãn 180° không cắt', async ({page}) => {
    await page.setViewportSize({width: 375, height: 812});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await openSupervisor(page);
    await page.goto(`${supOrigin}/#/${PROJECT}/reports`);

    const mapCol = page.locator('.reportRouteMapCol');
    await expect(mapCol.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveAttribute('data-ready', 'true', {timeout: 20000});

    // Kiểm tràn ngang, tương phản nút "Lọc báo cáo", span nút Hướng dẫn, ProjectPicker thật, scale/attribution nền vector
    const checks = await page.evaluate(() => {
      const parseRgb = (cssColor: string): [number, number, number] => {
        const c = document.createElement('canvas');
        c.width = c.height = 1;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = cssColor;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return [r, g, b];
      };
      const lum = ([r, g, b]: [number, number, number]) => {
        const f = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const filterBtn = document.querySelector<HTMLElement>('.reportFilterInputs button[type="submit"]');
      let filterContrast = 0;
      if (filterBtn) {
        const st = getComputedStyle(filterBtn);
        const l1 = lum(parseRgb(st.color));
        const l2 = lum(parseRgb(st.backgroundColor));
        filterContrast = Number(((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)).toFixed(2));
      }
      const guideSvg = document.querySelector<SVGSVGElement>('.supGuideTrigger svg');
      const guideSvgRect = guideSvg?.getBoundingClientRect();
      const guideSpan = document.querySelector<HTMLElement>('.supGuideTrigger .supGuideTriggerLabel');
      const guideRect = guideSpan?.getBoundingClientRect();
      const guideCenterDeltaY = guideSvgRect && guideRect
        ? Math.abs((guideSvgRect.top + guideSvgRect.height / 2) - (guideRect.top + guideRect.height / 2))
        : Infinity;
      const guideIconLeftOfLabel = Boolean(guideSvgRect && guideRect && guideSvgRect.right <= guideRect.left + 2);
      const pickerName = document.querySelector<HTMLElement>('.supProjectPickerWrap .supPickerName');
      const scale = document.querySelector<HTMLElement>('.reportRouteMapCol .maplibregl-ctrl-scale');
      const attrib = document.querySelector<HTMLElement>('.reportRouteMapCol .maplibregl-ctrl-attrib');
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
        filterContrast,
        guideSvgW: guideSvgRect?.width ?? 0,
        guideSvgH: guideSvgRect?.height ?? 0,
        guideSpanW: guideRect?.width ?? 0,
        guideSpanH: guideRect?.height ?? 0,
        guideCenterDeltaY,
        guideIconLeftOfLabel,
        pickerOverflowX: pickerName ? Math.max(0, pickerName.scrollWidth - pickerName.clientWidth) : 0,
        vectorScaleAttribOverlap: overlap(scale, attrib),
      };
    });
    expect(checks.overflow).toBe(0);
    expect(checks.filterContrast).toBeGreaterThanOrEqual(4.5);
    expect(checks.guideSvgW).toBeGreaterThan(0);
    expect(checks.guideSvgH).toBeGreaterThan(0);
    expect(checks.guideSpanW).toBeGreaterThan(0);
    expect(checks.guideSpanH).toBeGreaterThan(0);
    expect(checks.guideCenterDeltaY).toBeLessThanOrEqual(4);
    expect(checks.guideIconLeftOfLabel).toBe(true);
    expect(checks.pickerOverflowX).toBeLessThanOrEqual(1);
    expect(checks.vectorScaleAttribOverlap).toBeLessThanOrEqual(1);

    // Kiểm tra trên nền Vệ tinh
    await mapCol.getByRole('button', {name: 'Vệ tinh'}).click();
    const satOverlap = await page.evaluate(() => {
      const scale = document.querySelector<HTMLElement>('.reportRouteMapCol .maplibregl-ctrl-scale');
      const attrib = document.querySelector<HTMLElement>('.reportRouteMapCol .maplibregl-ctrl-attrib');
      if (!scale || !attrib) return 0;
      const ra = scale.getBoundingClientRect();
      const rb = attrib.getBoundingClientRect();
      return Math.min(
        Math.max(0, Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left)),
        Math.max(0, Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top)),
      );
    });
    expect(satOverlap).toBeLessThanOrEqual(1);

    // Mở Góc nhìn 180° và kiểm nhãn bbox không tràn mép phải viewport
    await mapCol.getByRole('button', {name: 'Góc nhìn 180°'}).click();
    const viewport = mapCol.locator('.surface180Viewport');
    await expect(viewport).toBeVisible({timeout: 15000});
    const bboxRightOverflow = await page.evaluate(() => {
      const vp = document.querySelector<HTMLElement>('.surface180Viewport');
      const lbl = document.querySelector<HTMLElement>('.surface180Bbox span');
      if (!vp || !lbl) return 0;
      return Math.max(0, lbl.getBoundingClientRect().right - vp.getBoundingClientRect().right);
    });
    expect(bboxRightOverflow).toBeLessThanOrEqual(1);

    // Chuyển sang tab Đối chiếu và kiểm nhãn .reportMetricSelect > span ("Chỉ số") đúng 1 dòng
    await page.getByRole('tab', {name: 'Đối chiếu'}).click();
    const metricLabel = page.locator('.reportMetricSelect > span');
    await expect(metricLabel).toBeVisible({timeout: 10000});
    const labelMetrics = await metricLabel.evaluate(el => {
      const st = getComputedStyle(el);
      const lineH = parseFloat(st.lineHeight) || 20;
      return {height: el.getBoundingClientRect().height, lineH, whiteSpace: st.whiteSpace};
    });
    expect(labelMetrics.whiteSpace).toBe('nowrap');
    expect(labelMetrics.height).toBeLessThanOrEqual(labelMetrics.lineH * 1.5);
  });

  test('Hình học: kích hoạt "Thử tải lại bộ đoạn" bằng bàn phím giữ focus hợp lý và giữ nguyên canvas', async ({page}) => {
    let attempts = 0;
    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({status: 404, json: {code: 'road_geometry_submission_not_found'}}));
    await page.route(`**/api/v1/projects/${PROJECT}/work-package`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          name: 'Đường Kênh Đông',
          status: 'ACTIVE',
          rowVersion: 'v1',
          roadSections: [{roadSectionId: SECTION_A, code: 'KD-01', name: 'Tuyến Kênh Đông', currentVersionId: VERSION_A, versionNo: 1}],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/geometry`, route =>
      route.fulfill({
        json: {projectId: PROJECT, roadSectionId: SECTION_A, routeVersionId: VERSION_A, isCurrent: true, sampleOnly: false, crsStatus: null, wgs84Centerline: LINE_A, widthProfile: []},
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`, route =>
      route.fulfill({json: {items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]}}));
    await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, async route => {
      attempts += 1;
      if (attempts === 1) return route.fulfill({status: 503, json: {code: 'service_unavailable'}});
      await new Promise(resolve => setTimeout(resolve, 400));
      return route.fulfill({
        json: {
          projectId: PROJECT,
          route: {projectId: PROJECT, roadSectionId: SECTION_A, routeVersionId: VERSION_A, isCurrent: true, sampleOnly: false, crsStatus: null, wgs84Centerline: LINE_A},
          segmentSet: {
            id: SET_A,
            routeVersionId: VERSION_A,
            status: 'PUBLISHED',
            version: 'v1',
            segments: [{id: SEG_1, sequence: 1, startStationMeters: 0, endStationMeters: 250, wgs84Geometry: LINE_A}],
          },
        },
      });
    });
    await page.route(`**/pavement-layouts*`, route => route.fulfill({json: {items: []}}));

    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await openSupervisor(page);
    await page.goto(`${supOrigin}/#/${PROJECT}/geometry`);

    const map = page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
    await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    const retryBtn = page.getByRole('button', {name: 'Thử tải lại bộ đoạn'});
    await expect(retryBtn).toBeVisible();

    await page.evaluate(() => {
      (window as unknown as {__task5Canvas?: Element | null}).__task5Canvas = document.querySelector('.routeDrawing canvas');
    });
    await retryBtn.focus();
    await page.keyboard.press('Enter');

    // Trong lúc đang tải lại: focus không rơi về document.body và giữ nguyên canvas
    const during = await page.evaluate(() => ({
      inBody: document.activeElement === document.body,
      inAside: Boolean(document.querySelector('aside.routeSegments')?.contains(document.activeElement)),
      sameCanvas: document.querySelector('.routeDrawing canvas') === (window as unknown as {__task5Canvas?: Element | null}).__task5Canvas,
    }));
    expect(during.inBody).toBe(false);
    expect(during.inAside).toBe(true);
    expect(during.sameCanvas).toBe(true);

    // Sau khi tải xong: focus ưu tiên đúng nút đoạn đầu tiên trong .segmentList và bản đồ vẫn sẵn sàng
    await expect(page.getByRole('button', {name: /^Đoạn 1 ·/})).toBeFocused({timeout: 10000});
    await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 15000});
  });

  test('Hình học: nếu người dùng chuyển focus rời aside trong lúc retry bộ đoạn thì không cướp focus và giữ nguyên canvas', async ({page}) => {
    let attempts = 0;
    let releaseRetry!: () => void;
    const retryGate = new Promise<void>(resolve => { releaseRetry = resolve; });

    await page.route(`**/api/v1/projects/${PROJECT}/road-geometry-submission`, route =>
      route.fulfill({status: 404, json: {code: 'road_geometry_submission_not_found'}}));
    await page.route(`**/api/v1/projects/${PROJECT}/work-package`, route =>
      route.fulfill({
        json: {
          projectId: PROJECT,
          name: 'Đường Kênh Đông',
          status: 'ACTIVE',
          rowVersion: 'v1',
          roadSections: [{roadSectionId: SECTION_A, code: 'KD-01', name: 'Tuyến Kênh Đông', currentVersionId: VERSION_A, versionNo: 1}],
        },
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/geometry`, route =>
      route.fulfill({
        json: {projectId: PROJECT, roadSectionId: SECTION_A, routeVersionId: VERSION_A, isCurrent: true, sampleOnly: false, crsStatus: null, wgs84Centerline: LINE_A, widthProfile: []},
      }));
    await page.route(`**/api/v1/projects/${PROJECT}/road-sections/${SECTION_A}/versions/${VERSION_A}/segment-sets?*`, route =>
      route.fulfill({json: {items: [{id: SET_A, routeVersionId: VERSION_A, status: 'PUBLISHED', version: 'v1'}]}}));
    await page.route(`**/api/v1/projects/${PROJECT}/geometry-package?*`, async route => {
      attempts += 1;
      if (attempts === 1) return route.fulfill({status: 503, json: {code: 'service_unavailable'}});
      await retryGate;
      return route.fulfill({
        json: {
          projectId: PROJECT,
          route: {projectId: PROJECT, roadSectionId: SECTION_A, routeVersionId: VERSION_A, isCurrent: true, sampleOnly: false, crsStatus: null, wgs84Centerline: LINE_A},
          segmentSet: {
            id: SET_A,
            routeVersionId: VERSION_A,
            status: 'PUBLISHED',
            version: 'v1',
            segments: [{id: SEG_1, sequence: 1, startStationMeters: 0, endStationMeters: 250, wgs84Geometry: LINE_A}],
          },
        },
      });
    });
    await page.route(`**/pavement-layouts*`, route => route.fulfill({json: {items: []}}));

    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await openSupervisor(page);
    await page.goto(`${supOrigin}/#/${PROJECT}/geometry`);

    const map = page.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'});
    await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 20000});
    const retryBtn = page.getByRole('button', {name: 'Thử tải lại bộ đoạn'});
    await expect(retryBtn).toBeVisible();

    await page.evaluate(() => {
      (window as unknown as {__task5LeaveCanvas?: Element | null}).__task5LeaveCanvas = document.querySelector('.routeDrawing canvas');
    });
    const scrollBefore = await page.evaluate(() => window.scrollY);

    await retryBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('aside.routeSegments .routeSegmentLoadingFocus')).toBeFocused();
    const duringCanvasSame = await page.evaluate(
      () => document.querySelector('.routeDrawing canvas') === (window as unknown as {__task5LeaveCanvas?: Element | null}).__task5LeaveCanvas,
    );
    expect(duringCanvasSame).toBe(true);

    // Người dùng chủ động chuyển focus ra ngoài aside trong lúc đang tải
    const outsideBtn = page.getByRole('button', {name: 'Tải lại'});
    await outsideBtn.focus();
    await expect(outsideBtn).toBeFocused();

    releaseRetry();
    await expect(page.getByRole('button', {name: /^Đoạn 1 ·/})).toBeVisible({timeout: 10000});
    // Focus vẫn ở nút ngoài aside, không bị cướp, không cuộn trang, bản đồ vẫn sẵn sàng
    await expect(outsideBtn).toBeFocused();
    await expect(map).toHaveAttribute('data-ready', 'true', {timeout: 15000});
    const scrollAfter = await page.evaluate(() => window.scrollY);
    expect(Math.abs(scrollAfter - scrollBefore)).toBeLessThanOrEqual(1);
  });
});
