import {expect, test} from '@playwright/test';
import {pmAccount} from '../tools/test-profile.mjs';
import fs from 'node:fs';
import path from 'node:path';

const PID = 'd292ec00-f9b3-408b-8e91-25891efe1387'; // DJI162-L0LC

test.describe('PM Overhaul Interactive Gate (1280x800 & 1440x900)', () => {
  test('verify upgraded PM shell, Dashboard, Detail, Surveys, Repairs, AI Inbox, Coordination', async ({page}, testInfo) => {
    const OUT = testInfo.outputPath();
    fs.mkdirSync(OUT, {recursive: true});
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('response', res => {
      if (res.status() >= 500) serverErrors.push(`${res.status()} ${res.url()}`);
    });

    await page.setViewportSize({width: 1280, height: 800});
    await page.goto('http://127.0.0.1:4177/#/pm');
    const pm = await pmAccount();
    await page.fill('input[type="email"], input[name="email"]', pm.email);
    await page.fill('input[type="password"]', pm.password);
    await page.click('button[type="submit"]');
    await page.waitForSelector('.pmWorkspace', {timeout: 15000});

    const checks: Array<{name: string; hash: string; assertFn?: () => Promise<void>}> = [
      {
        name: '01-pm-dashboard-1280',
        hash: '#/pm',
        assertFn: async () => {
          // Verify total length shows 2,86 km instead of "Chưa có dữ liệu"
          await expect(page.locator('.rgKpiCard').nth(1)).toContainText('2,86 km');
          // Verify ProjectPicker is in the top bar
          await expect(page.locator('.supAccountBar .pmTopPickerHost')).toBeVisible();
          // Verify Quick Action FAB & Collapse button in rail
          await expect(page.locator('#pm-rail button[aria-label="Thao tác nhanh"]')).toBeVisible();
          await expect(page.locator('#pm-rail .supCollapse')).toBeVisible();
        },
      },
      {
        name: '02-pm-project-detail-1280',
        hash: `#/pm/projects/${PID}`,
        assertFn: async () => {
          await expect(page.locator('.pmWorkflowHub .pmWorkflowCard')).toHaveCount(4);
          await expect(page.locator('.pmProjectDetail .rgKpiCard')).toHaveCount(4);
        },
      },
      {
        name: '03-pm-surveys-1280',
        hash: `#/pm/projects/${PID}/surveys`,
        assertFn: async () => {
          const table = page.locator('.pmSurveyTable');
          await expect(table).toBeVisible();
          // Verify rightmost action button is visible inside viewport
          const actionBtn = table.locator('tbody tr').first().locator('a, button').last();
          await expect(actionBtn).toBeVisible();
          const box = await actionBtn.boundingBox();
          expect(box).not.toBeNull();
          expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(1280);
        },
      },
      {
        name: '04-pm-research-ai-1280',
        hash: `#/pm/projects/${PID}/research`,
        assertFn: async () => {
          // Auto-loaded 43 AI detections without clicking search!
          await expect(page.getByText(/Hộp thư duyệt phát hiện AI \(43\)/)).toBeVisible({timeout: 15000});
          // Verify raw manual dataset UUID box is gone
          await expect(page.getByText('Hoặc nhập mã bộ dữ liệu thủ công')).toHaveCount(0);
        },
      },
      {
        name: '05-pm-repairs-1280',
        hash: `#/pm/projects/${PID}/repairs`,
        assertFn: async () => {
          await expect(page.locator('.pmReview .rgKpiCard')).toHaveCount(4);
          await expect(page.locator('.pmRepairPipeline li')).toHaveCount(5);
        },
      },
      {
        name: '06-pm-coordination-1280',
        hash: `#/pm/projects/${PID}/coordination`,
        assertFn: async () => {
          await expect(page.getByText('Hoặc nhập mã nhân sự')).toHaveCount(0);
        },
      },
    ];

    const domAudit: Array<Record<string, unknown>> = [];
    for (const item of checks) {
      await page.goto(`http://127.0.0.1:4177/${item.hash}`);
      await page.waitForTimeout(1400);
      if (item.assertFn) await item.assertFn();
      await page.screenshot({path: path.join(OUT, `${item.name}.png`), fullPage: false});
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      domAudit.push({name: item.name, width: 1280, overflow});
      expect(overflow, `Horizontal overflow on ${item.name}`).toBe(false);
    }

    // Test Quick Action FAB click + Rail Collapse click
    await page.click('#pm-rail button[aria-label="Thao tác nhanh"]');
    await expect(page.getByRole('menuitem', {name: /Soạn bản nháp tim tuyến/})).toBeVisible();
    await page.keyboard.press('Escape');

    await page.click('#pm-rail .supCollapse');
    await expect(page.locator('.pmWorkspace.railCompact')).toBeVisible();
    await page.screenshot({path: path.join(OUT, '07-pm-compact-rail-1280.png'), fullPage: false});
    await page.click('#pm-rail .supCollapse');

    // Verify 1440x900 viewport on Research AI & Project Detail
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto(`http://127.0.0.1:4177/#/pm/projects/${PID}/research`);
    await page.waitForTimeout(1200);
    const overflow1440 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow1440).toBe(false);
    await page.screenshot({path: path.join(OUT, '08-pm-research-ai-1440.png'), fullPage: false});

    expect(pageErrors, `Page errors: ${pageErrors.join('; ')}`).toEqual([]);
    expect(serverErrors, `Server 5xx errors: ${serverErrors.join('; ')}`).toEqual([]);
    fs.writeFileSync(path.join(OUT, 'dom-audit.json'), JSON.stringify(domAudit, null, 2));
  });
});
