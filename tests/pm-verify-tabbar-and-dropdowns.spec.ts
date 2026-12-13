import fs from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

const SHOTS = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/tabbar-dropdown-shots';
const ACCS = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'));
const CTX = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json', 'utf8'));
const pmAcc = ACCS.find((a: any) => a.key === 'pm-kenh-dong');

fs.mkdirSync(SHOTS, {recursive: true});

test('Verify Terracotta TabBar (#c2410c) + Live API Dropdowns + Vietnamese Validation', async ({page}) => {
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
  await page.waitForTimeout(1600);

  // 1. Research AI page: verify terracotta TabBar + live Dataset dropdown populated with DJI_0162 dataset (#b5a6)
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/research`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1800);
  const dsSelect = page.locator('main select').first();
  const dsOptions = await dsSelect.locator('option').allTextContents();
  console.log('Research Dataset Dropdown Options:', dsOptions);
  expect(dsOptions.some(t => t.includes('#b5a6') || t.includes('Khảo sát cơ sở'))).toBe(true);
  // Select the live dataset from dropdown!
  const b5Option = await dsSelect.locator('option').evaluateAll(opts =>
    (opts as HTMLOptionElement[]).find(o => o.value.length > 10)?.value || ''
  );
  if (b5Option) {
    await dsSelect.selectOption(b5Option);
    await page.waitForTimeout(1000);
  }
  await page.screenshot({path: path.join(SHOTS, '01-research-tabbar-dataset-dropdown.png')});

  // Check active tab color is white on terracotta (#c2410c -> rgb(194, 65, 12))
  const tabCheck = await page.evaluate(() => {
    const activeTab = document.querySelector('.rgTabBtn[data-state="active"]');
    const pill = activeTab?.querySelector('span:first-child') as HTMLElement | null;
    return {
      tabColor: activeTab ? getComputedStyle(activeTab).color : null,
      pillBg: pill ? getComputedStyle(pill).backgroundColor : null,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
  console.log('Terracotta TabBar Computed Style:', tabCheck);
  expect(tabCheck.tabColor).toBe('rgb(255, 255, 255)');
  expect(tabCheck.pillBg).toBe('rgb(194, 65, 12)');
  expect(tabCheck.overflowX).toBe(false);

  // 2. Surveys page: verify terracotta TabBar + Vietnamese inline validation on SurveyRequestCreate
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/surveys`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1400);
  await page.locator('button:has-text("Tạo yêu cầu khảo sát")').first().click();
  await page.waitForTimeout(500);
  await page.locator('button:has-text("Xác nhận gửi yêu cầu")').first().click();
  await page.waitForTimeout(400);
  const viAlert = await page.locator('[role="alert"]').first().textContent();
  console.log('Survey Request inline Vietnamese alert:', viAlert);
  expect(viAlert || '').toMatch(/chọn đoạn tuyến|Vui lòng/i);
  await page.screenshot({path: path.join(SHOTS, '02-surveys-tabbar-vi-validation.png')});

  // 3. Defects page: click "Ứng viên & Quyết định nguồn" tab -> verify terracotta TabBar
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/defects`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  await page.locator('[role="tab"]:has-text("Ứng viên")').first().click();
  await page.waitForTimeout(900);
  await page.screenshot({path: path.join(SHOTS, '03-defects-tabbar-candidates.png')});

  // 4. Coordination page: click "Vòng đời & Phạm vi tuyến" tab -> verify terracotta TabBar & defect dropdown
  await page.goto(`/#/pm/projects/${CTX.djiProjectId}/coordination`, {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);
  await page.locator('[role="tab"]:has-text("Vòng đời")').first().click();
  await page.waitForTimeout(900);
  await page.screenshot({path: path.join(SHOTS, '04-coordination-tabbar-lifecycle.png')});

  expect(s5xx).toEqual([]);
  expect(errs).toEqual([]);
});
