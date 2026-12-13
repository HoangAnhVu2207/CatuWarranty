import fs from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

const SHOTS = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/sup-dropdown-shots';
const ACCS = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'));
const CTX = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json', 'utf8'));
const supAcc = ACCS.find((a: any) => a.key === 'supervisor-a');

fs.mkdirSync(SHOTS, {recursive: true});

test('Verify SUP Retention File Dropdown & Offline Coordination on Live Docker BE', async ({page}) => {
  test.setTimeout(60000);
  const s5xx: string[] = [];
  const errs: string[] = [];
  page.on('response', r => { if (r.status() >= 500) s5xx.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', e => errs.push(String(e)));

  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/#/projects', {waitUntil: 'domcontentloaded'});
  await page.fill('input[type="email"], input[name="email"]', supAcc.email);
  await page.fill('input[type="password"], input[name="password"]', supAcc.password);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(1600);

  // 1. Open SUP SystemAdmin / Retention on DJI162-L0LC
  await page.goto(`/#/${CTX.djiProjectId}/system/retention`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  await page.locator('[role="tab"]').filter({hasText: /Lưu giữ/i}).first().click();
  await page.waitForTimeout(1200);
  const fileSel = page.locator('select[aria-label="Chọn tệp dự án để tra lưu giữ"]').first();
  await expect(fileSel).toBeVisible();
  const opts = await fileSel.locator('option').allTextContents();
  console.log('SUP Retention File Dropdown:', opts);
  expect(opts.length).toBeGreaterThanOrEqual(2);
  const firstVal = await fileSel.locator('option').evaluateAll(o => (o as HTMLOptionElement[]).find(x => x.value.length > 10)?.value || '');
  if (firstVal) {
    await fileSel.selectOption(firstVal);
    await page.waitForTimeout(1000);
  }
  await page.screenshot({path: path.join(SHOTS, '01-sup-retention-file-dropdown.png')});

  // 2. Open SUP Offline Coordination on DJI162-L0LC -> Packages tab
  await page.goto(`/#/${CTX.djiProjectId}/offline`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  const pkgTab = page.locator('[role="tab"]:has-text("Gói dữ liệu")').first();
  if (await pkgTab.isVisible().catch(() => false)) {
    await pkgTab.click();
    await page.waitForTimeout(900);
  }
  await page.screenshot({path: path.join(SHOTS, '02-sup-offline-packages.png')});

  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflowX).toBe(false);
  expect(s5xx).toEqual([]);
  expect(errs).toEqual([]);
});
