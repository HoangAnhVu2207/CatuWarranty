import {expect, test} from '@playwright/test';
import {openSupervisor, supOrigin} from '../tools/test-profile.mjs';

const PROJECT = '72f84201-c001-4000-8000-000000000001';

const VIEWPORTS = [
  {name: '1920x1080', width: 1920, height: 1080},
  {name: '1440x900', width: 1440, height: 900},
  {name: '375x812', width: 375, height: 812},
] as const;

test.describe('Task 4 — Báo cáo Tổng hợp: nhãn lia mặt đường 180° rút gọn & tương tác', () => {
  for (const vp of VIEWPORTS) {
    test(`Rút gọn nhãn hiển thị "Lia mặt đường (...)", giữ ARIA/dấu/0°/chuột/phím/scroll (${vp.name})`, async ({page}) => {
      await page.setViewportSize(vp);
      await page.emulateMedia({reducedMotion: 'reduce'});
      await openSupervisor(page);
      await page.goto(`${supOrigin}/#/${PROJECT}/reports`);

      const mapCol = page.locator('.reportRouteMapCol');
      await expect(mapCol.getByRole('region', {name: 'Bản đồ tim tuyến và đoạn đường'})).toHaveAttribute('data-ready', 'true', {timeout: 20000});

      const btn180 = mapCol.getByRole('button', {name: 'Góc nhìn 180°'});
      await expect(btn180).toBeVisible();
      await btn180.click();
      await expect(btn180).toHaveAttribute('aria-pressed', 'true');

      const panSlider = mapCol.getByRole('slider', {name: 'Lia góc quan sát bề mặt 180 độ'});
      await expect(panSlider).toBeVisible({timeout: 15000});
      await expect(panSlider).toHaveAttribute('min', '-90');
      await expect(panSlider).toHaveAttribute('max', '90');

      const panLabel = mapCol.locator('label.surface180Range', {
        has: page.getByRole('slider', {name: 'Lia góc quan sát bề mặt 180 độ'}),
      }).locator('span').first();
      await expect(panLabel).toHaveText('Lia mặt đường (0°)');
      await expect(mapCol.getByText(/phạm vi 180°/)).toBeVisible();

      // Cuộn slider vào khung nhìn trước khi đo scroll delta
      await panSlider.scrollIntoViewIfNeeded();
      const urlBefore = page.url();
      const box = (await panSlider.boundingBox())!;

      // 1) Chuột thật kéo/bấm về góc âm (~ -34°)
      const scrollBeforeNeg = await page.evaluate(() => window.scrollY);
      await page.mouse.click(box.x + box.width * 0.31, box.y + box.height / 2);
      const negVal = Number(await panSlider.inputValue());
      expect(negVal).toBeLessThan(0);
      await expect(panLabel).toHaveText(`Lia mặt đường (${negVal}°)`);
      await expect(panSlider).toBeFocused();
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeNeg)).toBeLessThanOrEqual(1);
      expect(page.url()).toBe(urlBefore);

      // 2) Bàn phím ArrowRight tăng +1°
      const scrollBeforeKey = await page.evaluate(() => window.scrollY);
      await page.keyboard.press('ArrowRight');
      const keyVal = Number(await panSlider.inputValue());
      expect(keyVal).toBe(negVal + 1);
      await expect(panLabel).toHaveText(`Lia mặt đường (${keyVal > 0 ? `+${keyVal}°` : `${keyVal}°`})`);
      await expect(panSlider).toBeFocused();
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforeKey)).toBeLessThanOrEqual(1);
      expect(page.url()).toBe(urlBefore);

      // 3) Chuột thật bấm về góc dương (~ +34°)
      const scrollBeforePos = await page.evaluate(() => window.scrollY);
      await page.mouse.click(box.x + box.width * 0.69, box.y + box.height / 2);
      const posVal = Number(await panSlider.inputValue());
      expect(posVal).toBeGreaterThan(0);
      await expect(panLabel).toHaveText(`Lia mặt đường (+${posVal}°)`);
      await expect(panSlider).toBeFocused();
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBeforePos)).toBeLessThanOrEqual(1);
      expect(page.url()).toBe(urlBefore);
    });
  }
});
