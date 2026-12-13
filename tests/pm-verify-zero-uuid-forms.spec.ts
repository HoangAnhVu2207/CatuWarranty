import {expect, test} from '@playwright/test';
import {pmAccount, supervisorAccount} from '../tools/test-profile.mjs';
import fs from 'node:fs';
import path from 'node:path';

const PID = 'd292ec00-f9b3-408b-8e91-25891efe1387'; // DJI162-L0LC

test('PM & SUP forms use API dropdowns with zero manual ID clutter', async ({page}, testInfo) => {
  const OUT = testInfo.outputPath();
  fs.mkdirSync(OUT, {recursive: true});
  await page.setViewportSize({width: 1280, height: 800});

  // 1. PM Login
  await page.goto(`http://127.0.0.1:4177/#/pm/projects/${PID}/field`);
  const pm = await pmAccount();
  await page.fill('input[type="email"], input[name="email"]', pm.email);
  await page.fill('input[type="password"]', pm.password);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.pmWorkspace', {timeout: 15000});
  await page.waitForTimeout(800);

  // Open "+ Tạo nhiệm vụ mới" on Hiện trường
  await page.getByRole('button', {name: /Tạo nhiệm vụ mới/}).click();
  await page.waitForTimeout(800);
  await expect(page.getByPlaceholder(/Nhập mã định danh/)).toHaveCount(0);
  await expect(page.getByText('Tuyến đường áp dụng')).toBeVisible();
  await expect(page.getByText('Bộ đoạn tuyến (tùy chọn)')).toBeVisible();
  await page.screenshot({path: path.join(OUT, '01-pm-field-create-dropdowns.png'), fullPage: false});

  // Check Khiếm khuyết -> Tab Ứng viên & Quyết định nguồn
  await page.goto(`http://127.0.0.1:4177/#/pm/projects/${PID}/defects`);
  await page.waitForTimeout(800);
  await page.getByRole('tab', {name: /Ứng viên/}).click();
  await page.waitForTimeout(800);
  await expect(page.getByText('Hoặc nhập mã nguồn thủ công')).toHaveCount(0);
  await page.screenshot({path: path.join(OUT, '02-pm-defects-candidates-dropdowns.png'), fullPage: false});

  // Check Lưu giữ
  await page.goto(`http://127.0.0.1:4177/#/pm/projects/${PID}/retention`);
  await page.waitForTimeout(800);
  await expect(page.getByText('Chọn tệp trong dự án')).toBeVisible();
  await page.screenshot({path: path.join(OUT, '03-pm-retention-dropdown.png'), fullPage: false});

  // 2. Sign out and verify SUP Offline Coordination
  await page.click('.supSignOut');
  await page.waitForSelector('input[type="password"]', {timeout: 10000});
  await page.goto(`http://127.0.0.1:4177/#/projects/${PID}/offline`);
  const sup = await supervisorAccount();
  await page.fill('input[type="email"], input[name="email"]', sup.email);
  await page.fill('input[type="password"]', sup.password);
  await page.click('button[type="submit"]');
  await page.waitForSelector('.supRail', {timeout: 15000});
  await page.waitForTimeout(1000);
  await expect(page.getByText('Hoặc nhập danh sách mã nhiệm vụ')).toHaveCount(0);
  await expect(page.getByText('Hoặc nhập mã tệp minh chứng')).toHaveCount(0);
  await page.screenshot({path: path.join(OUT, '04-sup-offline-dropdowns.png'), fullPage: false});
});
