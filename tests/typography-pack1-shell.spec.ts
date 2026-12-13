import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium, expect, test, type Page, type TestInfo} from '@playwright/test';
import {checkDom, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const PROJECT_ID = '72f84201-c001-4000-8000-000000000001';
const REAL_ZOOM_125_LEVEL = Math.log(1.25) / Math.log(1.2);

async function assertNoForbiddenFonts(page: Page) {
  const offenders = await page.evaluate(() => {
    const hits: Array<{tag: string; cls: string; text: string; font: string}> = [];
    for (const el of document.querySelectorAll('body *')) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const directText = [...el.childNodes]
        .filter(n => n.nodeType === Node.TEXT_NODE)
        .map(n => n.textContent?.trim() ?? '')
        .join('')
        .trim();
      if (!directText) continue;
      if (/\b(Inter|Geist)\b/i.test(style.fontFamily)) {
        hits.push({
          tag: el.tagName,
          cls: String(el.className).slice(0, 60),
          text: directText.slice(0, 40),
          font: style.fontFamily,
        });
      }
    }
    return hits;
  });
  expect(offenders, `Forbidden font leaked: ${JSON.stringify(offenders.slice(0, 5))}`).toEqual([]);
}

async function readStyle(locator: ReturnType<Page['locator']>) {
  return locator.evaluate(el => {
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const fs = parseFloat(cs.fontSize);
    const lh = cs.lineHeight === 'normal' ? fs * 1.25 : parseFloat(cs.lineHeight);
    return {
      fontFamily: cs.fontFamily,
      fontSize: Number(fs.toFixed(2)),
      lineHeight: Number(lh.toFixed(2)),
      ratio: Number((lh / fs).toFixed(2)),
      fontWeight: cs.fontWeight,
      height: Number(rect.height.toFixed(1)),
      clipped: el.scrollHeight > el.clientHeight + 2 && (cs.overflowY === 'hidden' || cs.overflowY === 'clip'),
    };
  });
}

async function measureContrast(locator: ReturnType<Page['locator']>) {
  return locator.evaluate(el => {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    const toRgba = (color: string): [number, number, number, number] => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b, a / 255];
    };
    const composite = (fg: [number, number, number, number], bg: [number, number, number, number]): [number, number, number, number] => {
      const a = fg[3] + bg[3] * (1 - fg[3]);
      if (a === 0) return [255, 255, 255, 1];
      return [
        (fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
        (fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
        (fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
        a,
      ];
    };
    const layers: Array<[number, number, number, number]> = [];
    let cur: Element | null = el;
    while (cur) {
      const bg = toRgba(getComputedStyle(cur).backgroundColor);
      if (bg[3] > 0) layers.push(bg);
      cur = cur.parentElement;
    }
    let effectiveBg: [number, number, number, number] = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) {
      effectiveBg = composite(layers[i], effectiveBg);
    }
    const fgRaw = toRgba(getComputedStyle(el).color);
    const effectiveFg = composite(fgRaw, effectiveBg);
    const ch = (v: number) => {
      const n = v / 255;
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    };
    const lum = ([r, g, b]: [number, number, number, number]) =>
      0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
    const l1 = lum(effectiveFg);
    const l2 = lum(effectiveBg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    return Number(ratio.toFixed(2));
  });
}

async function applyChromeZoom(page: Page, zoom: 1 | 1.25) {
  await page.evaluate(z => {
    document.documentElement.style.zoom = z === 1 ? '' : String(z);
  }, zoom);
  await page.waitForTimeout(120);
}

async function runPack1Matrix(
  page: Page,
  info: TestInfo,
  viewport: {width: number; height: number},
  tag: string,
  cssZoom: 1 | 1.25,
) {
  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);

  await page.goto('http://127.0.0.1:4177/#/dashboard');
  await expect(page.getByRole('heading', {name: 'Tổng quan đa dự án'})).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  if (cssZoom !== 1) await applyChromeZoom(page, cssZoom);

  await assertNoForbiddenFonts(page);

  const metrics = await page.evaluate(() => ({
    dpr: Number(window.devicePixelRatio.toFixed(3)),
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    rootZoom: getComputedStyle(document.documentElement).zoom,
  }));

  const kpiVal = await readStyle(page.locator('.rgKpiMeta strong').first());
  const kpiLabel = await readStyle(page.locator('.rgKpiMeta span').first());
  expect(kpiVal.fontFamily).toContain('Be Vietnam Pro');
  expect(kpiVal.fontSize).toBeGreaterThanOrEqual(26);
  expect(kpiVal.clipped).toBe(false);
  expect(kpiLabel.fontSize).toBeGreaterThanOrEqual(14);
  expect(kpiLabel.ratio).toBeGreaterThanOrEqual(1.25);

  const statusBadge = page.locator('.supStatus').first();
  await expect(statusBadge).toBeVisible();
  const badgeStyle = await readStyle(statusBadge);
  expect(badgeStyle.fontFamily).toContain('Be Vietnam Pro');
  expect(badgeStyle.fontSize).toBeGreaterThanOrEqual(14);
  expect(badgeStyle.ratio).toBeGreaterThanOrEqual(1.25);
  expect(badgeStyle.clipped).toBe(false);

  const primaryCta = page.locator('.supWorkspace .primary').first();
  if (await primaryCta.count()) {
    const ctaStyle = await readStyle(primaryCta);
    expect(ctaStyle.fontSize).toBeGreaterThanOrEqual(15);
    expect(ctaStyle.height).toBeGreaterThanOrEqual(40);
  }

  await checkDom(page, info, `dashboard-${viewport.width}-${tag}`);

  // 1. ProjectPicker interaction on project route
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}`);
  await expect(page.locator('.supPickerTrigger')).toBeVisible();
  if (cssZoom !== 1) await applyChromeZoom(page, cssZoom);

  const pickerTrigger = page.locator('.supPickerTrigger');
  await pickerTrigger.click();
  await expect(page.locator('.supPickerPopover')).toBeVisible();
  const pickerSearch = page.locator('.supPickerSearchBox input');
  await pickerSearch.fill('Kenh');
  const pickerCardTitle = await readStyle(page.locator('.supPickerCardTitle').first());
  expect(pickerCardTitle.fontFamily).toContain('Be Vietnam Pro');
  expect(pickerCardTitle.fontSize).toBeGreaterThanOrEqual(15);
  expect(pickerCardTitle.ratio).toBeGreaterThanOrEqual(1.25);
  await checkDom(page, info, `pack1-picker-${viewport.width}-${tag}`);
  await page.keyboard.press('Escape');
  await expect(page.locator('.supPickerPopover')).toBeHidden();

  // 2. NotificationBell interaction
  const bellBtn = page.locator('.supBellBtn');
  await bellBtn.click();
  await expect(page.locator('.supBellPopover')).toBeVisible();
  const bellHead = await readStyle(page.locator('.supBellHead h2'));
  expect(bellHead.fontSize).toBeGreaterThanOrEqual(15);
  expect(bellHead.ratio).toBeGreaterThanOrEqual(1.25);
  const unreadTab = page.locator('.supBellTabs button').nth(1);
  await unreadTab.click();
  await expect(unreadTab).toHaveAttribute('aria-pressed', 'true');
  await checkDom(page, info, `pack1-bell-${viewport.width}-${tag}`);
  await page.keyboard.press('Escape');
  await expect(page.locator('.supBellPopover')).toBeHidden();

  // 3. Sidebar collapse / flyout / expand
  const nav = page.locator('#sup-rail');
  await nav.getByRole('button', {name: 'Thu gọn thanh điều hướng'}).click();
  await expect(page.locator('.railCompact')).toBeVisible();
  const firstGroup = nav.locator('.supNavGroupButton').first();
  await firstGroup.click();
  await expect(firstGroup).toHaveAttribute('aria-expanded', 'true');
  await checkDom(page, info, `pack1-nav-compact-${viewport.width}-${tag}`);
  await page.keyboard.press('Escape');
  await nav.getByRole('button', {name: 'Mở thanh điều hướng'}).click();
  await expect(page.locator('.railCompact')).toHaveCount(0);
  await checkDom(page, info, `pack1-nav-expanded-${viewport.width}-${tag}`);

  // 4. QuickJump interaction
  const quickBtn = page.getByRole('button', {name: 'Tìm nhanh (Ctrl+K)'});
  await quickBtn.click();
  const quickInput = page.getByRole('searchbox', {name: 'Từ khóa tìm nhanh màn hình'});
  await expect(quickInput).toBeVisible();
  await quickInput.fill('Báo cáo');
  const qInputStyle = await readStyle(quickInput);
  expect(qInputStyle.fontSize).toBeGreaterThanOrEqual(15);
  const qKbdStyle = await readStyle(page.locator('kbd', {hasText: 'Ctrl K'}));
  expect(qKbdStyle.fontFamily).toContain('IBM Plex Mono');
  await checkDom(page, info, `pack1-quickjump-${viewport.width}-${tag}`);
  await page.keyboard.press('Escape');
  await expect(quickInput).toBeHidden();

  await assertNoForbiddenFonts(page);
  expect(errors).toEqual([]);

  console.log(JSON.stringify({
    viewport: `${viewport.width}x${viewport.height}`,
    mode: tag,
    metrics,
    kpiVal,
    kpiLabel,
    badgeStyle,
    pickerCardTitle,
    bellHead,
    qInputStyle,
    qKbdStyle,
  }));
  return metrics;
}

for (const viewport of [
  {width: 1280, height: 800},
  {width: 1440, height: 900},
]) {
  for (const zoom of [1, 1.25] as const) {
    const zoomTag = zoom === 1 ? 'chrome-100' : 'css-zoom-125';

    test.describe(`Gói 1 · ${viewport.width}×${viewport.height} · [${zoomTag}]`, () => {
      test.use({viewport, reducedMotion: 'reduce'});

      test('Shell, Primitives, ProjectPicker, Chuông, Sidebar, QuickJump', async ({page}, info) => {
        await runPack1Matrix(page, info, viewport, zoomTag, zoom);
      });
    });
  }

  test.describe(`Gói 1 · ${viewport.width}×${viewport.height} · [chrome-page-zoom-125]`, () => {
    test('Chrome page zoom 125% thật (Preferences default_zoom_level)', async ({}, info) => {
      const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-zoom125-'));
      const defaultDir = path.join(userDataDir, 'Default');
      fs.mkdirSync(defaultDir, {recursive: true});
      fs.writeFileSync(
        path.join(defaultDir, 'Preferences'),
        JSON.stringify({
          partition: {
            default_zoom_level: {
              x: REAL_ZOOM_125_LEVEL,
            },
          },
        }),
        'utf8',
      );
      const context = await chromium.launchPersistentContext(userDataDir, {
        channel: 'chrome',
        headless: true,
        viewport,
        reducedMotion: 'reduce',
      });
      try {
        const page = context.pages()[0] ?? await context.newPage();
        const metrics = await runPack1Matrix(page, info, viewport, 'chrome-page-zoom-125', 1);
        expect(metrics.dpr).toBeGreaterThanOrEqual(1.24);
        expect(metrics.dpr).toBeLessThanOrEqual(1.26);
        expect(Math.abs(metrics.innerWidth - Math.round(viewport.width / 1.25))).toBeLessThanOrEqual(2);
        expect(Math.abs(metrics.innerHeight - Math.round(viewport.height / 1.25))).toBeLessThanOrEqual(2);
        expect(metrics.rootZoom).toBe('1');
      } finally {
        await context.close();
        fs.rmSync(userDataDir, {recursive: true, force: true});
      }
    });
  });
}

test.describe('Gói 1 · Trạng thái Đang tải & Lỗi (ResourceState)', () => {
  test.use({viewport: {width: 1280, height: 800}, reducedMotion: 'reduce'});

  test('Kiểm ảnh Đang tải (skeleton) và Lỗi API (không lộ kỹ thuật)', async ({page}, info) => {
    await openSupervisor(page);

    // 1. Capture Loading state cleanly via delayed overviews response
    let releaseOverviews: (() => void) | null = null;
    await page.route('**/api/v1/projects/overviews**', async route => {
      await new Promise<void>(resolve => {
        releaseOverviews = resolve;
      });
      await route.fulfill({status: 200, contentType: 'application/json', body: '[]'}).catch(() => undefined);
    });

    await page.goto('/#/dashboard');
    const loadingLabel = page.locator('.resourceLoadingLabel').first();
    await expect(loadingLabel).toBeVisible({timeout: 8000});
    const loadStyle = await readStyle(loadingLabel);
    expect(loadStyle.fontFamily).toContain('Be Vietnam Pro');
    expect(loadStyle.fontSize).toBeGreaterThanOrEqual(14);
    expect(loadStyle.ratio).toBeGreaterThanOrEqual(1.25);
    await page.screenshot({path: info.outputPath('pack1-loading-1280.png')});
    releaseOverviews?.();
    await page.waitForTimeout(80);
    await page.unrouteAll({behavior: 'ignoreErrors'});

    // 2. Capture Error state cleanly via 503 on drones (ResourceState)
    await page.route('**/api/v1/drones*', route =>
      route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({error: {code: 'upstream_timeout', message: 'HTTP 503 raw_error'}}),
      }),
    );
    await page.goto(`/#/${PROJECT_ID}/drones`);
    const alert = page.locator('.resourceErrorAlert').first();
    await expect(alert).toBeVisible({timeout: 8000});
    const helpStyle = await readStyle(page.locator('.resourceHelp').first());
    expect(helpStyle.fontFamily).toContain('Be Vietnam Pro');
    expect(helpStyle.fontSize).toBeGreaterThanOrEqual(15);
    expect(helpStyle.ratio).toBeGreaterThanOrEqual(1.25);
    const alertText = await alert.innerText();
    expect(alertText).not.toMatch(/HTTP|503|upstream_timeout|raw_error|Chi tiết kỹ thuật/i);
    await page.screenshot({path: info.outputPath('pack1-error-1280.png')});
    await assertNoForbiddenFonts(page);
  });
});

async function verifyTask1cContrastAndHeader(
  page: Page,
  info: TestInfo,
  viewport: {width: number; height: number},
  zoomLabel: 'chrome-100' | 'chrome-page-zoom-125',
  theme: 'light' | 'dark',
) {
  await openSupervisor(page);
  await page.evaluate(t => {
    localStorage.setItem('rg-sup-theme', t);
  }, theme);
  await page.goto('http://127.0.0.1:4177/#/dashboard');
  await page.reload();
  await expect(page.getByRole('heading', {name: 'Tổng quan đa dự án'})).toBeVisible();
  if (theme === 'dark') {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  }
  await page.waitForTimeout(220);

  // 1. Active nav group button contrast (resting & hover)
  const activeNav = page.locator('.supNavGroupButton[data-active="true"]').first();
  await expect(activeNav).toBeVisible();
  const navRatio = await measureContrast(activeNav);
  expect(navRatio, `Nav active contrast (${theme} ${viewport.width} ${zoomLabel})`).toBeGreaterThanOrEqual(4.5);

  // 2. Dashboard CTA "Tạo dự án mới" >= 15px, >= 40px, contrast >= 4.5 (resting & hover)
  const createBtn = page.locator('.supDashCreateBtn');
  await expect(createBtn).toBeVisible();
  const createStyle = await readStyle(createBtn);
  const createRatio = await measureContrast(createBtn);
  expect(createStyle.fontSize).toBeGreaterThanOrEqual(15);
  expect(createStyle.height).toBeGreaterThanOrEqual(40);
  expect(createRatio).toBeGreaterThanOrEqual(4.5);
  await createBtn.hover();
  await page.waitForTimeout(180);
  const createHoverRatio = await measureContrast(createBtn);
  expect(createHoverRatio).toBeGreaterThanOrEqual(4.5);
  await page.mouse.move(0, 0);

  // 3. Dashboard unselected filter button ("Có lỗi mở") contrast >= 4.5
  const unselectedFilter = page.getByRole('button', {name: 'Có lỗi mở'});
  await expect(unselectedFilter).toBeVisible();
  const filterRatio = await measureContrast(unselectedFilter);
  expect(filterRatio, `Dashboard unselected filter (${theme} ${viewport.width} ${zoomLabel})`).toBeGreaterThanOrEqual(4.5);

  await page.screenshot({path: info.outputPath(`t1c-dash-${viewport.width}-${zoomLabel}-${theme}.png`)});

  // 4. Project route: Header project name readability + ProjectPicker card code contrast
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}`);
  await expect(page.locator('.supPickerTrigger')).toBeVisible();
  await page.waitForTimeout(160);
  const headerName = await page.locator('.supPickerName').evaluate(el => ({
    text: el.textContent?.trim() ?? '',
    clientWidth: Math.round(el.clientWidth),
    scrollWidth: Math.round(el.scrollWidth),
  }));
  expect(headerName.clientWidth, `Header project name width (${viewport.width} ${zoomLabel})`).toBeGreaterThanOrEqual(115);

  await page.locator('.supPickerTrigger').click();
  await expect(page.locator('.supPickerPopover')).toBeVisible();
  await page.waitForTimeout(180);
  const cardCode = page.locator('.supPickerCardCode').first();
  const cardCodeRatio = await measureContrast(cardCode);
  expect(cardCodeRatio, `Picker card code (${theme} ${viewport.width} ${zoomLabel})`).toBeGreaterThanOrEqual(4.5);
  const fullCardName = await page.locator('.supPickerCardTitle').first().innerText();
  expect(fullCardName.length).toBeGreaterThanOrEqual(headerName.text.length);
  await page.screenshot({path: info.outputPath(`t1c-picker-${viewport.width}-${zoomLabel}-${theme}.png`)});
  await page.keyboard.press('Escape');
  await expect(page.locator('.supPickerPopover')).toBeHidden();

  // 5. NotificationBell selected tab & "Xem tất cả thông báo" contrast after transition & mouse away
  await page.locator('.supBellBtn').click();
  await expect(page.locator('.supBellPopover')).toBeVisible();
  const unreadTab = page.locator('.supBellTabs button').nth(1);
  await unreadTab.click();
  await expect(unreadTab).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(0, 0);
  await page.waitForTimeout(220);
  const bellTabRatio = await measureContrast(unreadTab);
  expect(bellTabRatio, `Bell selected tab (${theme} ${viewport.width} ${zoomLabel})`).toBeGreaterThanOrEqual(4.5);
  const bellFootLink = page.locator('.supBellFoot a');
  const bellFootRatio = await measureContrast(bellFootLink);
  expect(bellFootRatio, `Bell footer link (${theme} ${viewport.width} ${zoomLabel})`).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({path: info.outputPath(`t1c-bell-${viewport.width}-${zoomLabel}-${theme}.png`)});
  await page.keyboard.press('Escape');

  console.log(JSON.stringify({
    task: '1C',
    viewport: `${viewport.width}x${viewport.height}`,
    zoomLabel,
    theme,
    navRatio,
    createSize: createStyle.fontSize,
    createHeight: createStyle.height,
    createRatio,
    createHoverRatio,
    filterRatio,
    headerName,
    cardCodeRatio,
    bellTabRatio,
    bellFootRatio,
  }));
}

for (const viewport of [
  {width: 1280, height: 800},
  {width: 1440, height: 900},
]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`Task 1C · ${viewport.width}×${viewport.height} · [chrome-100] · ${theme}`, async ({browser}, info) => {
      const context = await browser.newContext({viewport, reducedMotion: 'reduce'});
      try {
        const page = await context.newPage();
        await verifyTask1cContrastAndHeader(page, info, viewport, 'chrome-100', theme);
      } finally {
        await context.close();
      }
    });

    test(`Task 1C · ${viewport.width}×${viewport.height} · [chrome-page-zoom-125] · ${theme}`, async ({}, info) => {
      const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-t1c-zoom125-'));
      const defaultDir = path.join(userDataDir, 'Default');
      fs.mkdirSync(defaultDir, {recursive: true});
      fs.writeFileSync(
        path.join(defaultDir, 'Preferences'),
        JSON.stringify({partition: {default_zoom_level: {x: REAL_ZOOM_125_LEVEL}}}),
        'utf8',
      );
      const context = await chromium.launchPersistentContext(userDataDir, {
        channel: 'chrome',
        headless: true,
        viewport,
        reducedMotion: 'reduce',
      });
      try {
        const page = context.pages()[0] ?? await context.newPage();
        await verifyTask1cContrastAndHeader(page, info, viewport, 'chrome-page-zoom-125', theme);
      } finally {
        await context.close();
        fs.rmSync(userDataDir, {recursive: true, force: true});
      }
    });
  }
}
