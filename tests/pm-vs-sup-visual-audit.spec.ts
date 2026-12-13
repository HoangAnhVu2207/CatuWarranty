import {test} from '@playwright/test';
import {pmAccount, supervisorAccount} from '../tools/test-profile.mjs';
import fs from 'node:fs';
import path from 'node:path';

const PID = 'd292ec00-f9b3-408b-8e91-25891efe1387'; // DJI162-L0LC

test.describe('Visual Audit: PM vs SUP', () => {
  test('capture PM & SUP screens at 1280x800', async ({page}, testInfo) => {
    const OUT = testInfo.outputPath();
    fs.mkdirSync(OUT, {recursive: true});
    await page.setViewportSize({width: 1280, height: 800});

    // 1. Login as SUP and capture 4 benchmark screens
    await page.goto(`http://127.0.0.1:4177/#/projects/${PID}/dashboard`);
    const sup = await supervisorAccount();
    await page.fill('input[type="email"], input[name="email"]', sup.email);
    await page.fill('input[type="password"]', sup.password);
    await page.click('button[type="submit"]');
    await page.waitForSelector('.supRail', {timeout: 15000});

    for (const [name, hash] of [
      ['sup-01-dashboard', `#/projects/${PID}/dashboard`],
      ['sup-02-geometry', `#/projects/${PID}/geometry`],
      ['sup-03-approvals', `#/projects/${PID}/approvals`],
      ['sup-04-ai', `#/projects/${PID}/ai`],
    ] as const) {
      await page.goto(`http://127.0.0.1:4177/${hash}`);
      await page.waitForTimeout(1500);
      await page.screenshot({path: path.join(OUT, `${name}.png`), fullPage: false});
    }

    // Sign out
    await page.click('.supSignOut');
    await page.waitForSelector('input[type="password"]', {timeout: 10000});

    // 2. Login as PM and capture all main PM screens
    const pm = await pmAccount();
    await page.fill('input[type="email"], input[name="email"]', pm.email);
    await page.fill('input[type="password"]', pm.password);
    await page.click('button[type="submit"]');
    await page.waitForSelector('.pmWorkspace', {timeout: 15000});

    const pmRoutes: Array<[string, string]> = [
      ['pm-01-dashboard', '#/pm'],
      ['pm-02-project-detail', `#/pm/projects/${PID}`],
      ['pm-03-alignment', `#/pm/projects/${PID}/alignment`],
      ['pm-04-surveys', `#/pm/projects/${PID}/surveys`],
      ['pm-05-field', `#/pm/projects/${PID}/field`],
      ['pm-06-cases', `#/pm/projects/${PID}/cases`],
      ['pm-07-defects', `#/pm/projects/${PID}/defects`],
      ['pm-08-repairs', `#/pm/projects/${PID}/repairs`],
      ['pm-09-coordination', `#/pm/projects/${PID}/coordination`],
      ['pm-10-research', `#/pm/projects/${PID}/research`],
      ['pm-11-reports', `#/pm/projects/${PID}/reports`],
    ];

    const report: Array<Record<string, unknown>> = [];
    for (const [name, hash] of pmRoutes) {
      await page.goto(`http://127.0.0.1:4177/${hash}`);
      await page.waitForTimeout(1500);
      await page.screenshot({path: path.join(OUT, `${name}.png`), fullPage: false});
      const metrics = await page.evaluate(() => {
        const main = document.querySelector('main');
        const h1 = main?.querySelector('h1')?.textContent?.trim() ?? '';
        const kpiCount = main?.querySelectorAll('.kpiCard, .pmStatCard, [class*="kpi" i], [class*="Kpi"]').length ?? 0;
        const detailsCount = main?.querySelectorAll('details').length ?? 0;
        const formCount = main?.querySelectorAll('form').length ?? 0;
        const inputCount = main?.querySelectorAll('input, select, textarea').length ?? 0;
        const tableCount = main?.querySelectorAll('table').length ?? 0;
        const mapCount = main?.querySelectorAll('.maplibregl-canvas, canvas').length ?? 0;
        const overflow = document.documentElement.scrollWidth > window.innerWidth;
        return {h1, kpiCount, detailsCount, formCount, inputCount, tableCount, mapCount, overflow};
      });
      report.push({name, hash, ...metrics});
    }
    fs.writeFileSync(path.join(OUT, 'pm-audit-metrics.json'), JSON.stringify(report, null, 2));
  });
});
