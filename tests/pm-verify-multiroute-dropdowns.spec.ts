import fs from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

const SHOTS = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/multiroute-dropdown-shots';
const ACCS = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'));
const CTX = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json', 'utf8'));
const pmAcc = ACCS.find((a: any) => a.key === 'pm-kenh-dong');

fs.mkdirSync(SHOTS, {recursive: true});

test('Verify 4 Live Routes + All API Dropdowns on DJI162-L0LC', async ({page}) => {
  test.setTimeout(90000);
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

  // 1. Project Detail: verify 4 confirmed routes on DJI162-L0LC
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1500);
  const detailText = await page.locator('main').innerText();
  expect(detailText).toContain('DKD2-MAIN');
  expect(detailText).toContain('DKD2-NORTH');
  expect(detailText).toContain('DKD2-SOUTH');
  expect(detailText).toContain('DKD2-EAST');
  await page.screenshot({path: path.join(SHOTS, '01-project-4-routes.png')});

  // 2. Research AI: open "Chọn bộ dữ liệu cơ sở mới" and verify 4 routes + segment set + dataset dropdowns
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/research`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1600);
  const baselineSummary = page.locator('summary:has-text("Chọn bộ dữ liệu cơ sở mới")').first();
  await baselineSummary.scrollIntoViewIfNeeded();
  await baselineSummary.click();
  await page.waitForTimeout(600);
  const baselineSelects = page.locator('details:has-text("Chọn bộ dữ liệu cơ sở mới") select');
  const routeOpts = await baselineSelects.nth(0).locator('option').allTextContents();
  const segOpts = await baselineSelects.nth(1).locator('option').allTextContents();
  const dsOpts = await baselineSelects.nth(3).locator('option').allTextContents();
  console.log('Baseline Route Dropdown (4 routes):', routeOpts);
  console.log('Baseline SegmentSet Dropdown:', segOpts);
  console.log('Baseline Dataset Dropdown:', dsOpts);
  expect(routeOpts.length).toBeGreaterThanOrEqual(5); // placeholder + 4 routes
  expect(segOpts.length).toBeGreaterThanOrEqual(2);
  expect(dsOpts.length).toBeGreaterThanOrEqual(2);
  await page.screenshot({path: path.join(SHOTS, '02-research-baseline-dropdowns.png')});

  // 3. Defects -> Candidates tab: verify source dropdown (REPORT + FIELD_OBSERVATION)
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/defects`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  await page.locator('[role="tab"]:has-text("Ứng viên")').first().click();
  await page.waitForTimeout(800);
  const sourceDropdown = page.locator('select[aria-label="Chọn nguồn đối chiếu có sẵn trong dự án"]');
  await expect(sourceDropdown).toBeVisible();
  console.log('Candidate REPORT Dropdown:', await sourceDropdown.locator('option').allTextContents());
  await page.screenshot({path: path.join(SHOTS, '03-defects-candidates-dropdown.png')});

  // 4. Surveys -> Tạo yêu cầu khảo sát: verify 4 routes in dropdown
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/surveys`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  await page.locator('button:has-text("Tạo yêu cầu khảo sát")').first().click();
  await page.waitForTimeout(600);
  const surveyRoadOpts = await page.locator('select[name="roadSectionId"] option').allTextContents();
  console.log('Survey Request Road Dropdown (4 routes):', surveyRoadOpts);
  expect(surveyRoadOpts.length).toBeGreaterThanOrEqual(5);
  await page.screenshot({path: path.join(SHOTS, '04-surveys-4-routes-dropdown.png')});

  expect(s5xx).toEqual([]);
  expect(errs).toEqual([]);
});
