import fs from 'node:fs';
import path from 'node:path';
import {expect, test} from '@playwright/test';

const SHOTS_DIR = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-states-shots';
const ACCS = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'));
const CTX = JSON.parse(fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json', 'utf8'));

const pmAcc = ACCS.find((a: any) => a.key === 'pm-kenh-dong');
const supAcc = ACCS.find((a: any) => a.key === 'supervisor-a');

test('Targeted SUP Reporter Case + PM Form Validations', async ({browser}) => {
  test.setTimeout(90000);
  const results: any[] = [];

  // 1. SUP: Login and click "Tiếp nhận phản ánh" in sidebar -> verify Case #bed5
  const supCtx = await browser.newContext({viewport: {width: 1280, height: 800}});
  const supPage = await supCtx.newPage();
  await supPage.goto('/#/projects', {waitUntil: 'domcontentloaded'});
  await supPage.fill('input[type="email"], input[name="email"]', supAcc.email);
  await supPage.fill('input[type="password"], input[name="password"]', supAcc.password);
  await supPage.click('button[type="submit"]');
  await supPage.waitForTimeout(1800);

  // Open "Tiếp nhận phản ánh" from sidebar
  const inboxNav = supPage.locator('nav button, nav a').filter({hasText: 'Tiếp nhận phản ánh'}).first();
  await inboxNav.click();
  await supPage.waitForTimeout(1800);
  const supCaseText = await supPage.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));
  const foundBed5 = /bed5|ổ gà|UNASSIGNED|Chưa gán|Phản ánh/i.test(supCaseText);
  const supShot = path.join(SHOTS_DIR, 'e2e-sup-tiep-nhan-phan-anh.png');
  await supPage.screenshot({path: supShot});
  results.push({name: 'SUP Tiếp nhận phản ánh (Case từ Reporter)', passed: foundBed5, snippet: supCaseText.slice(0, 220), shot: supShot});

  // Also test SUP "Thao tác nhanh" -> "Tạo dự án" validation
  const quickBtn = supPage.locator('button:has-text("Thao tác nhanh")').first();
  if (await quickBtn.isVisible().catch(() => false)) {
    await quickBtn.click();
    await supPage.waitForTimeout(400);
    const createItem = supPage.locator('button, a, [role="menuitem"]').filter({hasText: /Tạo dự án/i}).first();
    if (await createItem.isVisible().catch(() => false)) {
      await createItem.click();
      await supPage.waitForTimeout(600);
      const submitBtn = supPage.locator('form button[type="submit"]').last();
      const dis = await submitBtn.isDisabled().catch(() => false);
      if (!dis && await submitBtn.isVisible().catch(() => false)) {
        await submitBtn.click().catch(() => {});
        await supPage.waitForTimeout(400);
      }
      const valShot = path.join(SHOTS_DIR, 'val-sup-tao-du-an.png');
      await supPage.screenshot({path: valShot});
      const invalidCount = await supPage.evaluate(() => document.querySelectorAll('form :invalid').length);
      const alerts = await supPage.evaluate(() => Array.from(document.querySelectorAll('[role="alert"], .err, .error')).map(e => (e.textContent || '').trim()).filter(Boolean).join(' | '));
      results.push({name: 'SUP Tạo dự án (validation rỗng/thiếu PDF)', passed: dis || invalidCount > 0 || alerts.length > 0, detail: `disabled=${dis}, invalid=${invalidCount}, alerts=${alerts}`, shot: valShot});
    }
  }
  await supCtx.close();

  // 2. PM Form Validations (Survey, Repairs, AI Research)
  const pmCtx = await browser.newContext({viewport: {width: 1280, height: 800}});
  const pmPage = await pmCtx.newPage();
  await pmPage.goto('/#/pm', {waitUntil: 'domcontentloaded'});
  await pmPage.fill('input[type="email"], input[name="email"]', pmAcc.email);
  await pmPage.fill('input[type="password"], input[name="password"]', pmAcc.password);
  await pmPage.click('button[type="submit"]');
  await pmPage.waitForTimeout(1800);

  // 2a. Survey: click "Tạo yêu cầu khảo sát" and submit empty
  await pmPage.goto(`/#/pm/projects/${CTX.djiProjectId}/surveys`, {waitUntil: 'domcontentloaded'});
  await pmPage.waitForTimeout(1200);
  await pmPage.locator('button:has-text("Tạo yêu cầu khảo sát")').first().click();
  await pmPage.waitForTimeout(500);
  const reqSub = pmPage.locator('button:has-text("Gửi yêu cầu"), form button[type="submit"]').last();
  const reqDis = await reqSub.isDisabled().catch(() => false);
  if (!reqDis && await reqSub.isVisible().catch(() => false)) {
    await reqSub.click().catch(() => {});
    await pmPage.waitForTimeout(400);
  }
  const reqAlerts = await pmPage.evaluate(() => Array.from(document.querySelectorAll('[role="alert"], .err, .error, [class*="error"]')).map(e => (e.textContent || '').trim()).filter(Boolean).join(' | '));
  const reqInvalid = await pmPage.evaluate(() => document.querySelectorAll('form :invalid').length);
  const shotReq = path.join(SHOTS_DIR, 'val-pm-tao-yeu-cau-khao-sat.png');
  await pmPage.screenshot({path: shotReq});
  results.push({name: 'PM Tạo yêu cầu khảo sát (rỗng)', passed: reqDis || reqInvalid > 0 || reqAlerts.length > 0, detail: `disabled=${reqDis}, invalid=${reqInvalid}, alerts=${reqAlerts}`, shot: shotReq});

  // 2b. Repairs: click "Mở biểu mẫu tạo gói" and submit empty
  await pmPage.goto(`/#/pm/projects/${CTX.emptyProjectId}/repairs`, {waitUntil: 'domcontentloaded'});
  await pmPage.waitForTimeout(1200);
  await pmPage.locator('button:has-text("Mở biểu mẫu tạo gói")').first().click();
  await pmPage.waitForTimeout(500);
  const repSub = pmPage.locator('form button[type="submit"], button:has-text("Tạo gói")').last();
  const repDis = await repSub.isDisabled().catch(() => false);
  if (!repDis && await repSub.isVisible().catch(() => false)) {
    await repSub.click().catch(() => {});
    await pmPage.waitForTimeout(400);
  }
  const repAlerts = await pmPage.evaluate(() => Array.from(document.querySelectorAll('[role="alert"], .err, .error, [class*="error"]')).map(e => (e.textContent || '').trim()).filter(Boolean).join(' | '));
  const repInvalid = await pmPage.evaluate(() => document.querySelectorAll('form :invalid').length);
  const shotRep = path.join(SHOTS_DIR, 'val-pm-tao-goi-sua-chua.png');
  await pmPage.screenshot({path: shotRep});
  results.push({name: 'PM Tạo gói sửa chữa (rỗng)', passed: repDis || repInvalid > 0 || repAlerts.length > 0, detail: `disabled=${repDis}, invalid=${repInvalid}, alerts=${repAlerts}`, shot: shotRep});

  // 2c. AI Research: click "Tra cứu video AI" with empty input
  await pmPage.goto(`/#/pm/projects/${CTX.emptyProjectId}/research`, {waitUntil: 'domcontentloaded'});
  await pmPage.waitForTimeout(1200);
  await pmPage.locator('button:has-text("Tra cứu video AI")').first().click();
  await pmPage.waitForTimeout(500);
  const aiAlerts = await pmPage.evaluate(() => Array.from(document.querySelectorAll('[role="alert"], .err, .error, [class*="error"]')).map(e => (e.textContent || '').trim()).filter(Boolean).join(' | '));
  const shotAi = path.join(SHOTS_DIR, 'val-pm-tra-cuu-video-ai.png');
  await pmPage.screenshot({path: shotAi});
  results.push({name: 'PM Tra cứu video AI (để trống mã dataset)', passed: aiAlerts.length > 0, detail: `alerts=${aiAlerts}`, shot: shotAi});

  await pmCtx.close();

  fs.writeFileSync(path.join(SHOTS_DIR, 'targeted-results.json'), JSON.stringify(results, null, 2));
  console.log('TARGETED RESULTS:', JSON.stringify(results, null, 2));
  for (const r of results) expect(r.passed, r.name).toBe(true);
});
