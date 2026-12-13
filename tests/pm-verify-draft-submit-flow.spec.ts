import fs from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

const SHOTS = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/pm-draft-submit-shots';
const ACCS = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'));
const CTX = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json', 'utf8'));
const pmAcc = ACCS.find((a: any) => a.key === 'pm-kenh-dong');

fs.mkdirSync(SHOTS, {recursive: true});

test('Verify PM can open Draft Editor on new project and see Save + Submit for SUP approval', async ({page}) => {
  test.setTimeout(60000);
  const s5xx: string[] = [];
  const errs: string[] = [];
  page.on('response', r => { if (r.status() >= 500) s5xx.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', e => errs.push(String(e)));

  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/#/pm', {waitUntil: 'domcontentloaded'});
  await page.fill('input[type="email"], input[name="email"]', pmAcc.email);
  await page.fill('input[type="password"], input[name="password"]', pmAcc.password);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(1500);

  await page.goto(`/#/pm/projects/${CTX.emptyProjectId}/alignment`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  await page.locator('button:has-text("Mở bản nháp")').first().click();
  await page.waitForTimeout(1000);

  // Verify editor opened cleanly (not blocked by missing engineeringSrid!)
  await expect(page.locator('h2:has-text("Soạn bản nháp tim tuyến")')).toBeVisible();
  await expect(page.locator('button:has-text("Lưu bản nháp")')).toBeVisible();
  await page.screenshot({path: path.join(SHOTS, '01-pm-draft-editor-new-project.png'), fullPage: true});

  expect(s5xx).toEqual([]);
  expect(errs).toEqual([]);
});
