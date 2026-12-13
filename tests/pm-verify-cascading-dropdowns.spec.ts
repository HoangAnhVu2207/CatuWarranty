import fs from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

const SHOTS = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/cascading-dropdown-shots';
const ACCS = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'));
const CTX = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json', 'utf8'));
const pmAcc = ACCS.find((a: any) => a.key === 'pm-kenh-dong');

fs.mkdirSync(SHOTS, {recursive: true});

test('Verify Cascading Segment & AI Mock Dropdowns on Live Docker BE', async ({page}) => {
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

  // 1. Research Tab 1 -> Chọn bộ dữ liệu cơ sở mới -> pick segmentSet #fa32 -> verify 14 real segments populate!
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/research`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1500);
  const bsSummary = page.locator('summary:has-text("Chọn bộ dữ liệu cơ sở mới")').first();
  await bsSummary.scrollIntoViewIfNeeded();
  await bsSummary.click();
  await page.waitForTimeout(400);

  const bsDetails = page.locator('details:has-text("Chọn bộ dữ liệu cơ sở mới")');
  const segSetSel = bsDetails.locator('select').nth(1);
  const firstSegSetVal = await segSetSel.locator('option').evaluateAll(opts => (opts as HTMLOptionElement[]).find(o => o.value.length > 10)?.value || '');
  expect(firstSegSetVal).toBeTruthy();
  await segSetSel.selectOption(firstSegSetVal);
  await page.waitForTimeout(900);

  const segSel = bsDetails.locator('select').nth(2);
  const segOpts = await segSel.locator('option').allTextContents();
  console.log('Cascading 14 Segments Dropdown:', segOpts.slice(0, 5), '... total:', segOpts.length);
  expect(segOpts.length).toBeGreaterThanOrEqual(15); // placeholder + 14 segments
  await page.screenshot({path: path.join(SHOTS, '01-baseline-cascading-14-segments.png')});

  // 2. Research Tab 2 -> Tạo lượt chạy mô phỏng AI mới -> pick segmentSet -> verify 4 dropdowns + "Chọn tất cả 14 đoạn"
  await page.locator('[role="tab"]:has-text("Kiểm định & Mô phỏng")').first().click();
  await page.waitForTimeout(900);
  const mockSummary = page.locator('summary:has-text("Tạo lượt chạy mô phỏng AI mới")').first();
  await mockSummary.scrollIntoViewIfNeeded();
  await mockSummary.click();
  await page.waitForTimeout(400);

  const mockDetails = page.locator('details:has-text("Tạo lượt chạy mô phỏng AI mới")');
  const mockSegSetSel = mockDetails.locator('select').nth(2);
  await mockSegSetSel.selectOption(firstSegSetVal);
  await page.waitForTimeout(900);
  const mockSegSel = mockDetails.locator('select').nth(3);
  const mockSegOpts = await mockSegSel.locator('option').allTextContents();
  console.log('AI Mock Run Segment Dropdown:', mockSegOpts.slice(0, 4), '... total:', mockSegOpts.length);
  expect(mockSegOpts.some(o => o.includes('Chọn tất cả 14 đoạn'))).toBe(true);
  await mockSegSel.selectOption('__ALL__');
  await page.screenshot({path: path.join(SHOTS, '02-ai-mock-run-all-dropdowns.png')});

  expect(s5xx).toEqual([]);
  expect(errs).toEqual([]);
});
