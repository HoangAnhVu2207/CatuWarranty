import {expect, test} from '@playwright/test';
import {pmAccount} from '../tools/test-profile.mjs';
import fs from 'node:fs';
import path from 'node:path';

const PID = 'ef51e063-aef3-4b49-8bd3-465e9ceea992'; // AnhDepTrai

test('PM draft editor accepts WGS84 Feature GeoJSON and shows Lưu & Trình Giám sát duyệt button', async ({page}, testInfo) => {
  const OUT = testInfo.outputPath();
  fs.mkdirSync(OUT, {recursive: true});
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto(`http://127.0.0.1:4177/#/pm/projects/${PID}/alignment?author=1`);
  const pm = await pmAccount();
  await page.fill('input[type="email"], input[name="email"]', pm.email);
  await page.fill('input[type="password"]', pm.password);
  await page.click('button[type="submit"]');
  await page.waitForSelector('form', {timeout: 15000});
  await page.waitForSelector('textarea', {timeout: 15000});

  // Select UTM 48N (32648)
  await page.locator('main select').first().selectOption('32648');
  // Paste a WGS84 GeoJSON Feature (exact shape of DJI_0162.centerline-DEMO.geojson)
  const wgs84Feature = JSON.stringify({
    type: 'Feature',
    properties: {name: 'KENH DONG'},
    geometry: {
      type: 'LineString',
      coordinates: [
        [106.5027, 10.9462],
        [106.5027, 10.9463],
        [106.5035, 10.9471],
      ],
    },
  }, null, 2);
  await page.locator('main textarea').fill(wgs84Feature);

  await expect(page.getByText(/đã tự chuyển từ WGS84 sang UTM 32648/)).toBeVisible();
  const submitBtn = page.getByRole('button', {name: /Lưu & Trình Giám sát duyệt/});
  await expect(submitBtn).toBeVisible();
  await submitBtn.scrollIntoViewIfNeeded();
  await page.screenshot({path: path.join(OUT, '02-pm-wgs84-and-submit-btn.png'), fullPage: false});
});
