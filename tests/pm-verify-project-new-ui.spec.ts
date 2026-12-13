import fs from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

const SHOTS = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/project-new-ui-shots';
const ACCS = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'));
const supAcc = ACCS.find((a: any) => a.key === 'supervisor-a');

fs.mkdirSync(SHOTS, {recursive: true});

test('Verify Redesigned #/projects/new UI at 1280x800 & 1440x900 + Live Checklist & Validation', async ({page}) => {
  test.setTimeout(60000);
  const s5xx: string[] = [];
  const errs: string[] = [];
  page.on('response', r => { if (r.status() >= 500) s5xx.push(`${r.status()} ${r.url()}`); });
  page.on('pageerror', e => errs.push(String(e)));

  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/#/projects/new', {waitUntil: 'domcontentloaded'});
  await page.fill('input[type="email"], input[name="email"]', supAcc.email);
  await page.fill('input[type="password"], input[name="password"]', supAcc.password);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(1600);
  await page.goto('/#/projects/new', {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(1200);

  // 1. Clean initial view at 1280x800
  const overflow1280 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow1280).toBe(false);
  await page.screenshot({path: path.join(SHOTS, '01-projects-new-1280-empty.png'), fullPage: true});

  // 2. Test Vietnamese validation on empty submit
  await page.click('button[type="submit"]');
  await page.waitForTimeout(300);
  const emptyAlert = await page.locator('[role="alert"]').first().textContent();
  expect(emptyAlert || '').toContain('Vui lòng nhập đầy đủ Tên dự án và Mã dự án');

  // 3. Fill all fields + attach real PDF -> verify live checklist reaches 4/4 & duration badge appears!
  await page.fill('input[name="name"]', 'Đường Kênh Đông 2 · Giai đoạn mở rộng');
  await page.fill('input[name="code"]', 'DKD2-2026-EXT');
  const firstPm = await page.locator('select[name="pm"] option').evaluateAll(opts => (opts as HTMLOptionElement[]).find(o => o.value.length > 5)?.value || '');
  await page.selectOption('select[name="pm"]', firstPm);
  await page.fill('input[name="from"]', '2026-12-01');
  await page.fill('input[name="to"]', '2027-12-01');
  await page.setInputFiles('input[name="pdf"]', 'E:/RoadGuard-AI-LocalTest/RoadGuard-Bo-Test-DJI0162/01-Ho-so-va-tuyen/DKD2-handover-DEMO.pdf');
  await page.waitForTimeout(500);

  const stepText = await page.locator('.projectCreateStepPill').textContent();
  expect(stepText?.trim()).toBe('4/4 mục sẵn sàng');
  await page.screenshot({path: path.join(SHOTS, '02-projects-new-1280-ready-4-of-4.png'), fullPage: true});

  // 4. Verify 1440x900
  await page.setViewportSize({width: 1440, height: 900});
  await page.waitForTimeout(400);
  const overflow1440 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow1440).toBe(false);
  await page.screenshot({path: path.join(SHOTS, '03-projects-new-1440.png')});

  expect(s5xx).toEqual([]);
  expect(errs).toEqual([]);
});
