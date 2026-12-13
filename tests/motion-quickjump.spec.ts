import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {chromium, expect, test, type Page, type TestInfo} from '@playwright/test';
import {checkDom, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const PROJECT_ID = '72f84201-c001-4000-8000-000000000001';
const REAL_ZOOM_125_LEVEL = Math.log(1.25) / Math.log(1.2);

async function runQuickJumpMatrix(
  page: Page,
  info: TestInfo,
  tag: string,
) {
  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);

  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}`);
  await expect(page.locator('.supPickerTrigger')).toBeVisible();

  const trigger = page.getByRole('button', {name: 'Tìm nhanh (Ctrl+K)'});
  const searchInput = page.getByRole('searchbox', {name: 'Từ khóa tìm nhanh màn hình'});

  // 1. Reproduced race: open QuickJump immediately during lazy route transition -> type & click "Nhân sự"
  for (const lazyRoute of ['reports', 'activity', 'repairs']) {
    await page.evaluate(h => { location.hash = h; }, `#/${PROJECT_ID}/${lazyRoute}`);
    await trigger.click();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Nhân sự');
    const item = page.locator('[role=dialog] button', {hasText: 'Nhân sự'}).first();
    await expect(item).toBeVisible();
    await item.click();
    await expect(page).toHaveURL(/#\/[^/]+\/personnel/);
  }
  await checkDom(page, info, `qj-personnel-mouse-${tag}`);

  // 2. Ctrl+K during lazy route transition -> type "Nhân sự" -> select via Enter key
  await page.evaluate(h => { location.hash = h; }, `#/${PROJECT_ID}/approvals`);
  await page.keyboard.press('Control+k');
  await expect(searchInput).toBeVisible();
  await searchInput.fill('Nhân sự');
  await checkDom(page, info, `qj-open-ctrlk-${tag}`);
  await searchInput.press('Enter');
  await expect(page).toHaveURL(/#\/[^/]+\/personnel/);

  // 3. Mid-page Escape focus return + zero scroll jump + rapid open/close toggles
  await page.goto('http://127.0.0.1:4177/#/dashboard');
  await expect(page.locator('.supDashRow').first()).toBeVisible();
  await expect(page.locator('.supDashKpiSkeleton')).toHaveCount(0);
  const maxScroll = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight));
  const targetY = Math.min(700, Math.max(0, Math.floor(maxScroll * 0.6)));
  await page.evaluate(y => window.scrollTo(0, y), targetY);
  const yBefore = await page.evaluate(() => window.scrollY);

  for (let round = 0; round < 4; round++) {
    await trigger.click();
    await expect(searchInput).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(searchInput).toBeHidden();
    await page.keyboard.press('Control+k');
    await expect(searchInput).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(searchInput).toBeHidden();
  }

  const afterEscape = await page.evaluate(() => ({
    y: window.scrollY,
    activeLabel: document.activeElement?.getAttribute?.('aria-label') ?? '',
    activeTag: document.activeElement?.tagName ?? '',
  }));
  expect(Math.abs(afterEscape.y - yBefore)).toBeLessThanOrEqual(2);
  expect(afterEscape.activeLabel).toBe('Tìm nhanh (Ctrl+K)');
  await checkDom(page, info, `qj-escape-midpage-${tag}`);

  // 4. Outside click into "Tìm dự án" input after shrinking panel -> type immediately with 0 lost characters
  await page.evaluate(() => window.scrollTo(0, 0));
  await trigger.click();
  await expect(searchInput).toBeVisible();
  await searchInput.fill('khong-khop-xyz');
  await expect(page.getByText('Không tìm thấy màn hình phù hợp.')).toBeVisible();

  const dashSearch = page.locator('.supDashSearch input[type="search"]');
  await expect(dashSearch).toBeVisible();
  await dashSearch.click();
  await page.keyboard.type('Duong Kenh', {delay: 10});
  await expect(searchInput).toBeHidden();
  await expect(dashSearch).toBeFocused();
  await expect(dashSearch).toHaveValue('Duong Kenh');
  await checkDom(page, info, `qj-outside-input-type-${tag}`);
  await dashSearch.fill('');

  // 5. Outside click onto another button ("Có lỗi mở") keeps action & focus on destination
  await trigger.click();
  await expect(searchInput).toBeVisible();
  await searchInput.fill('khong-khop-xyz');
  const defectFilter = page.getByRole('button', {name: 'Có lỗi mở'});
  await defectFilter.click();
  await expect(searchInput).toBeHidden();
  await expect(defectFilter).toHaveAttribute('aria-pressed', 'true');
  await expect(defectFilter).toBeFocused();
  await checkDom(page, info, `qj-outside-button-${tag}`);

  // 6. Tab inside QuickJump moves cleanly to first result button (not stolen back), and selecting SAME route focuses H1 (not BODY)
  await trigger.click();
  await expect(searchInput).toBeVisible();
  await searchInput.fill('Tổng quan đa dự án');
  await page.keyboard.press('Tab');
  const tabbedText = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
  expect(tabbedText).toContain('Tổng quan đa dự án');
  await page.keyboard.press('Enter');
  await expect(searchInput).toBeHidden();
  const sameRouteFocus = await page.evaluate(() => ({
    tag: document.activeElement?.tagName ?? '',
    text: document.activeElement?.textContent?.trim() ?? '',
  }));
  expect(sameRouteFocus.tag).toBe('H1');
  expect(sameRouteFocus.text).toContain('Tổng quan đa dự án');
  await checkDom(page, info, `qj-same-route-h1-${tag}`);

  expect(errors).toEqual([]);
}

for (const viewport of [
  {width: 1280, height: 800},
  {width: 1440, height: 900},
]) {
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test.describe(`Task 2.0 QuickJump · ${viewport.width}×${viewport.height} · ${reducedMotion}`, () => {
      test.use({viewport, reducedMotion});

      test('Click, Ctrl+K, chọn Nhân sự chuột/phím, Escape giữ cuộn & focus, không detach', async ({page}, info) => {
        await runQuickJumpMatrix(page, info, `${viewport.width}-${reducedMotion}`);
      });
    });
  }
}

test('Task 2.0 QuickJump · 1280×800 · [chrome-page-zoom-125] · no-preference', async ({}, info) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-qj-zoom125-'));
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
    viewport: {width: 1280, height: 800},
    reducedMotion: 'no-preference',
  });
  try {
    const page = context.pages()[0] ?? await context.newPage();
    await runQuickJumpMatrix(page, info, '1280-zoom125-no-preference');
  } finally {
    await context.close();
    fs.rmSync(userDataDir, {recursive: true, force: true});
  }
});
