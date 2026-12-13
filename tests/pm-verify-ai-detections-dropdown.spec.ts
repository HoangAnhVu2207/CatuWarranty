import fs from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

const SHOTS = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/ai-detections-dropdown-shots';
const ACCS = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'));
const CTX = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json', 'utf8'));
const pmAcc = ACCS.find((a: any) => a.key === 'pm-kenh-dong');

fs.mkdirSync(SHOTS, {recursive: true});

test('Verify 43 Real AI Detections Dropdown in Defects & Training Labels on DJI162-L0LC', async ({page}) => {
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

  // 1. Defects -> Candidates -> AI_DETECTION -> verify 43 real detections dropdown + click Tra cứu ứng viên!
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/defects`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  await page.locator('[role="tab"]:has-text("Ứng viên")').first().click();
  await page.waitForTimeout(1500);

  await page.locator('select[aria-label="Loại nguồn ứng viên"]').selectOption('AI_DETECTION');
  await page.waitForTimeout(1200);
  const detSel = page.locator('select[aria-label="Chọn nguồn đối chiếu có sẵn trong dự án"]');
  const detOpts = await detSel.locator('option').allTextContents();
  console.log('AI Detections Dropdown (top 5):', detOpts.slice(0, 5), '... total options:', detOpts.length);
  expect(detOpts.length).toBeGreaterThanOrEqual(40);

  const topDetId = await detSel.locator('option').evaluateAll(opts => (opts as HTMLOptionElement[]).find(o => o.value.length > 10)?.value || '');
  await detSel.selectOption(topDetId);
  await page.locator('button:has-text("Tra cứu ứng viên")').first().click();
  await page.waitForTimeout(1400);
  await page.screenshot({path: path.join(SHOTS, '01-defects-43-ai-detections-lookup.png')});

  // 2. Research AI -> Nhãn huấn luyện -> Tạo nhãn huấn luyện mới -> pick AI detection -> auto-fills sourceId + frameFileId!
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/research`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  await page.locator('[role="tab"]:has-text("Nhãn huấn luyện")').first().click();
  await page.waitForTimeout(1400);
  await page.locator('summary:has-text("Tạo nhãn huấn luyện mới")').first().click();
  await page.waitForTimeout(600);
  const labelDetails = page.locator('details:has-text("Tạo nhãn huấn luyện mới")');
  const aiPickSel = labelDetails.locator('select').nth(1);
  const labelAiOpts = await aiPickSel.locator('option').allTextContents();
  console.log('Training Label AI Dropdown:', labelAiOpts.slice(0, 4), '... total:', labelAiOpts.length);
  expect(labelAiOpts.length).toBeGreaterThanOrEqual(40);
  await aiPickSel.selectOption(topDetId);
  await page.waitForTimeout(400);
  const filledFileId = await labelDetails.locator('input').nth(1).inputValue();
  console.log('Auto-filled frameFileId:', filledFileId);
  expect(filledFileId.length).toBeGreaterThan(20);
  await page.screenshot({path: path.join(SHOTS, '02-research-training-label-ai-autofill.png')});

  expect(s5xx).toEqual([]);
  expect(errs).toEqual([]);
});
