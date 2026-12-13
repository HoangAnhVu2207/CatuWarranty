import {expect, test, type Page, type TestInfo} from '@playwright/test';
import {checkDom, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const PROJECT_ID = '72f84201-c001-4000-8000-000000000001';
const EXPORT_ID = 'f0000001-0001-4000-8000-000000000001';
const FILE_ID = 'e1000001-0001-4000-8000-000000000001';
const SNAPSHOT_ID = 'a1000001-0001-4000-8000-000000000001';

async function installRetentionFixture(page: Page) {
  await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/exports`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [{
          id: EXPORT_ID,
          projectId: PROJECT_ID,
          kind: 'DOSSIER',
          format: 'PDF',
          status: 'SUCCEEDED',
          completeness: 'COMPLETE',
          createdAt: '2026-12-01T08:00:00Z',
          expiresAt: '2027-12-01T08:00:00Z',
          snapshotId: SNAPSHOT_ID,
          snapshotHash: 'abcdef1234567890abcdef1234567890',
        }],
      }),
    });
  });

  await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/exports/${EXPORT_ID}`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: EXPORT_ID,
        projectId: PROJECT_ID,
        kind: 'DOSSIER',
        format: 'PDF',
        status: 'SUCCEEDED',
        completeness: 'COMPLETE',
        createdAt: '2026-12-01T08:00:00Z',
        expiresAt: '2027-12-01T08:00:00Z',
        snapshotId: SNAPSHOT_ID,
        snapshotHash: 'abcdef1234567890abcdef1234567890',
      }),
    });
  });

  await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/exports/${EXPORT_ID}/manifest`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        exportId: EXPORT_ID,
        projectId: PROJECT_ID,
        kind: 'DOSSIER',
        format: 'PDF',
        filters: {},
        snapshotId: SNAPSHOT_ID,
        snapshotHash: 'abcdef1234567890abcdef1234567890',
        snapshotAt: '2026-12-01T08:00:00Z',
        sourceRevisions: [],
        files: [{fileId: FILE_ID, included: true}],
        sections: [{name: 'summary', availability: 'AVAILABLE', reasonCodes: []}],
      }),
    });
  });

  await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/retention/files/${FILE_ID}`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        fileId: FILE_ID,
        basisVersion: 'v1',
        inventoryVersion: 'inv-1',
        inventoryComplete: true,
        applicableObligations: [{id: 'c1000001-0001-4000-8000-000000000001', projectId: PROJECT_ID, warrantyEndDate: '2028-12-31'}],
        inventoryReasonCodes: [],
        activeHoldCount: 0,
        evaluation: {
          fileId: FILE_ID,
          eligibility: 'RETAIN_UNTIL',
          reasonCodes: [],
          eligibleAfter: '2028-12-31T00:00:00Z',
          isCurrent: true,
        },
      }),
    });
  });
}

async function installScrollProbe(page: Page) {
  await page.evaluate(() => {
    const win = window as unknown as Record<string, unknown>;
    if (!win.__rgRetOrigScrollTo) {
      win.__rgRetOrigScrollTo = window.scrollTo.bind(window);
    }
    const orig = win.__rgRetOrigScrollTo as typeof window.scrollTo;
    const t0 = performance.now();
    const writes: Array<{t: number; prevY: number; requestedTop: number; actualY: number; appWriteDelta: number; actualWriteDelta: number; behavior: string}> = [];
    const frames: Array<{t: number; y: number; docMax: number}> = [{
      t: 0,
      y: Math.round(window.scrollY * 10) / 10,
      docMax: Math.round(Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
    }];
    win.__rgRetT0 = t0;
    win.__rgRetWrites = writes;
    win.__rgRetFrames = frames;
    win.__rgRetStop = false;

    window.scrollTo = ((a: number | ScrollToOptions, b?: number) => {
      const prevY = window.scrollY;
      let requestedTop = prevY;
      let behavior = 'auto';
      if (typeof a === 'object' && a !== null) {
        requestedTop = typeof a.top === 'number' ? a.top : prevY;
        behavior = String(a.behavior ?? 'auto');
        orig(a);
      } else {
        requestedTop = typeof b === 'number' ? b : prevY;
        orig(a, b ?? 0);
      }
      const actualY = window.scrollY;
      writes.push({
        t: Math.round(performance.now() - t0),
        prevY: Math.round(prevY * 10) / 10,
        requestedTop: Math.round(requestedTop * 10) / 10,
        actualY: Math.round(actualY * 10) / 10,
        appWriteDelta: Math.round(Math.abs(requestedTop - prevY) * 10) / 10,
        actualWriteDelta: Math.round(Math.abs(actualY - prevY) * 10) / 10,
        behavior,
      });
    }) as typeof window.scrollTo;

    const tick = () => {
      frames.push({
        t: Math.round(performance.now() - t0),
        y: Math.round(window.scrollY * 10) / 10,
        docMax: Math.round(Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
      });
      if (!win.__rgRetStop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function readScrollProbe(page: Page) {
  return page.evaluate(() => {
    const win = window as unknown as Record<string, unknown>;
    const t0 = typeof win.__rgRetT0 === 'number' ? win.__rgRetT0 : performance.now();
    const frames = (win.__rgRetFrames as Array<{t: number; y: number; docMax: number}>) ?? [];
    frames.push({
      t: Math.round(performance.now() - t0),
      y: Math.round(window.scrollY * 10) / 10,
      docMax: Math.round(Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
    });
    win.__rgRetStop = true;
    if (win.__rgRetOrigScrollTo) {
      window.scrollTo = win.__rgRetOrigScrollTo as typeof window.scrollTo;
    }
    const writes = (win.__rgRetWrites as Array<{t: number; prevY: number; requestedTop: number; actualY: number; appWriteDelta: number; actualWriteDelta: number; behavior: string}>) ?? [];
    const appWriteMax = writes.reduce((m, w) => Math.max(m, w.appWriteDelta), 0);
    const actualWriteMax = writes.reduce((m, w) => Math.max(m, w.actualWriteDelta), 0);
    let rafMax = 0;
    let docClampMax = 0;
    for (let i = 1; i < frames.length; i++) {
      const dy = Math.round(Math.abs(frames[i].y - frames[i - 1].y) * 10) / 10;
      const isClamp = frames[i].docMax < frames[i - 1].docMax && frames[i - 1].y > frames[i].docMax + 1 && frames[i].y <= frames[i].docMax + 2;
      if (isClamp && dy > docClampMax) docClampMax = dy;
      if (dy > rafMax) rafMax = dy;
    }
    const uniqueYs = [...new Set(frames.map(f => Math.round(f.y)))];
    return {
      writesCount: writes.length,
      appWriteMax,
      actualWriteMax,
      rafMax,
      docClampMax,
      uniqueYsCount: uniqueYs.length,
      nonInstant: writes.filter(w => w.behavior !== 'instant').map(w => w.behavior),
    };
  });
}

async function openExportsAndRevealRetentionLink(page: Page) {
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=exports&from=2026-11-01&to=2026-12-31`);
  const viewBtn = page.getByRole('button', {name: /Xem tệp #f000/i});
  await expect(viewBtn).toBeVisible({timeout: 15000});
  await viewBtn.click();
  const summary = page.locator('details.reportManifest summary');
  await expect(summary).toBeVisible({timeout: 10000});
  await summary.click();
  const link = page.locator(`a.reportTextLink[href$="/reports/retention/${FILE_ID}"]`);
  await expect(link).toBeVisible({timeout: 10000});
  // Scroll down so we start from a real y > 0 (especially y ~ 220-320 on 390 and desktop)
  await link.scrollIntoViewIfNeeded();
  const maxScroll = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight));
  if (maxScroll > 120) {
    await page.evaluate(y => window.scrollTo(0, y), Math.min(295, maxScroll));
  }
  await page.waitForTimeout(80);
  return link;
}

async function assertDomHealth(page: Page, info: TestInfo, name: string, width: number) {
  const health = await page.evaluate(() => ({
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    mainMinHeight: document.getElementById('sup-main')?.style.minHeight ?? '',
  }));
  expect(health.overflowX, `${name}: horizontal overflow`).toBeLessThanOrEqual(1);
  expect(health.mainMinHeight, `${name}: main minHeight cleaned`).toBe('');
  if (width >= 1280) {
    await checkDom(page, info, name);
  } else {
    await page.screenshot({path: info.outputPath(`${name}.png`)});
  }
}

test.describe('Task 2.2c-A [Fixture/Docker] — Điều hướng Tra lưu giữ, thứ tự thẻ & focus', () => {
  for (const cfg of [
    {w: 1280, h: 800, rm: 'no-preference' as const, cpu: 1, tag: '1280-normal-cpu1'},
    {w: 1280, h: 800, rm: 'no-preference' as const, cpu: 2, tag: '1280-normal-cpu2'},
    {w: 1280, h: 800, rm: 'reduce' as const, cpu: 1, tag: '1280-reduce-cpu1'},
    {w: 1440, h: 900, rm: 'no-preference' as const, cpu: 1, tag: '1440-normal-cpu1'},
    {w: 1440, h: 900, rm: 'no-preference' as const, cpu: 2, tag: '1440-normal-cpu2'},
    {w: 1440, h: 900, rm: 'reduce' as const, cpu: 1, tag: '1440-reduce-cpu1'},
    {w: 390, h: 844, rm: 'no-preference' as const, cpu: 1, tag: '390-normal-cpu1'},
    {w: 390, h: 844, rm: 'no-preference' as const, cpu: 2, tag: '390-normal-cpu2'},
    {w: 390, h: 844, rm: 'reduce' as const, cpu: 2, tag: '390-reduce-cpu2'},
  ]) {
    test(`${cfg.tag} — Click/Enter y>0, Tab->Mã tệp, F5, Forward, Sidebar, ?tab=catalog`, async ({page}, info) => {
      const cdp = await page.context().newCDPSession(page);
      if (cfg.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: cfg.cpu});
      try {
      await page.setViewportSize({width: cfg.w, height: cfg.h});
      await page.emulateMedia({reducedMotion: cfg.rm});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await installRetentionFixture(page);

      // 1. Real click from y > 0 on Reports -> Tệp đã xuất -> Tra lưu giữ
      const link = await openExportsAndRevealRetentionLink(page);
      const startY = await page.evaluate(() => Math.round(window.scrollY));
      await installScrollProbe(page);
      await link.click();
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
      await expect.poll(async () => page.evaluate(() => document.activeElement?.id === 'report-retention-title'), {timeout: 4000}).toBe(true);
      await expect.poll(async () => page.evaluate(() => document.getElementById('sup-main')?.style.minHeight ?? ''), {timeout: 4000}).toBe('');
      await page.waitForTimeout(100);
      const clickProbe = await readScrollProbe(page);

      const layoutAfterClick = await page.evaluate(() => {
        const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
        const retTitle = document.getElementById('report-retention-title');
        const legalTitle = [...document.querySelectorAll('h3')].find(h => /Phong tỏa pháp lý/i.test(h.textContent ?? ''));
        const r = retTitle?.getBoundingClientRect();
        const l = legalTitle?.getBoundingClientRect();
        return {
          headerBottom,
          innerHeight: window.innerHeight,
          y: Math.round(window.scrollY),
          retTop: r ? Math.round(r.top) : null,
          retBottom: r ? Math.round(r.bottom) : null,
          legalTop: l ? Math.round(l.top) : null,
          activeId: document.activeElement?.id ?? '',
        };
      });

      expect(layoutAfterClick.activeId).toBe('report-retention-title');
      expect(layoutAfterClick.retTop!).toBeGreaterThanOrEqual(layoutAfterClick.headerBottom);
      expect(layoutAfterClick.retBottom!).toBeLessThanOrEqual(layoutAfterClick.innerHeight);
      expect(layoutAfterClick.retTop!, 'RetentionPanel must appear ABOVE LegalHoldPanel on retention route').toBeLessThan(layoutAfterClick.legalTop!);
      expect(clickProbe.nonInstant).toEqual([]);
      if (cfg.rm === 'no-preference') {
        expect(clickProbe.appWriteMax, `${cfg.tag}: appWrite <= 108px`).toBeLessThanOrEqual(108);
        expect(clickProbe.actualWriteMax, `${cfg.tag}: actualWrite <= 108px`).toBeLessThanOrEqual(108);
        expect(clickProbe.rafMax, `${cfg.tag}: all rAF frames <= 120px`).toBeLessThanOrEqual(120);
      } else {
        expect(clickProbe.writesCount, `${cfg.tag}: reduce writes <= 1`).toBeLessThanOrEqual(1);
      }

      // Real Tab from #report-retention-title must land on INPUT[Mã tệp]
      await page.keyboard.press('Tab');
      const tabTarget = await page.evaluate(() => {
        const el = document.activeElement as HTMLInputElement | null;
        const r = el?.getBoundingClientRect();
        const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
        return {
          tag: el?.tagName ?? '',
          name: el?.getAttribute('name') ?? '',
          value: el?.value ?? '',
          top: r ? Math.round(r.top) : null,
          bottom: r ? Math.round(r.bottom) : null,
          headerBottom,
          innerHeight: window.innerHeight,
        };
      });
      expect(tabTarget.tag).toBe('INPUT');
      expect(tabTarget.name).toBe('id');
      expect(tabTarget.value).toBe(FILE_ID);
      expect(tabTarget.top!).toBeGreaterThanOrEqual(tabTarget.headerBottom);
      expect(tabTarget.bottom!).toBeLessThanOrEqual(tabTarget.innerHeight);
      await assertDomHealth(page, info, `retention-click-tab-${cfg.tag}`, cfg.w);

      // 2. Real Enter activation from Exports -> Tra lưu giữ
      const link2 = await openExportsAndRevealRetentionLink(page);
      await link2.focus();
      await expect(link2).toBeFocused();
      await installScrollProbe(page);
      await page.keyboard.press('Enter');
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
      await expect.poll(async () => page.evaluate(() => document.activeElement?.id === 'report-retention-title'), {timeout: 4000}).toBe(true);
      await expect.poll(async () => page.evaluate(() => document.getElementById('sup-main')?.style.minHeight ?? ''), {timeout: 4000}).toBe('');
      await page.waitForTimeout(80);
      const enterProbe = await readScrollProbe(page);
      if (cfg.rm === 'no-preference') {
        expect(enterProbe.appWriteMax).toBeLessThanOrEqual(108);
        expect(enterProbe.rafMax).toBeLessThanOrEqual(120);
      } else {
        expect(enterProbe.writesCount).toBeLessThanOrEqual(1);
      }

      // 3. F5 on /reports/retention/:fileId -> keeps RetentionPanel on top & focuses #report-retention-title
      await page.reload();
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
      await expect.poll(async () => page.evaluate(() => document.activeElement?.id === 'report-retention-title'), {timeout: 4000}).toBe(true);
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name ?? '')).toBe('id');

      // 4a. Forward with valid focusId + scrollY: Tab -> Mã tệp -> scroll ~220px -> Back -> Forward
      const scrollTarget4a = await page.evaluate(() => {
        const maxS = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const target = Math.min(220, maxS);
        window.scrollTo({top: target, behavior: 'instant'});
        return Math.round(window.scrollY);
      });
      await page.waitForTimeout(100);
      await page.goBack();
      await expect(page.locator('.supReports')).toBeVisible({timeout: 15000});
      await page.goForward();
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
      await expect.poll(async () => page.evaluate(() => ({
        y: Math.round(window.scrollY),
        name: (document.activeElement as HTMLInputElement | null)?.getAttribute('name') ?? '',
        focusId: document.activeElement?.getAttribute('data-scroll-focus-id') ?? '',
      })), {timeout: 4000}).toEqual({
        y: expect.any(Number),
        name: 'id',
        focusId: 'retention-file-input',
      });
      const afterForward4a = await page.evaluate(() => Math.round(window.scrollY));
      expect(Math.abs(afterForward4a - scrollTarget4a), `${cfg.tag}: Forward restores scrollY=${scrollTarget4a}`).toBeLessThanOrEqual(12);

      // 4b. Forward with position-only snapshot (focus on BODY -> no focusId) -> restores scrollY & falls back ONCE to #report-retention-title
      const scrollTarget4b = await page.evaluate(() => {
        (document.activeElement as HTMLElement | null)?.blur();
        const maxS = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const target = Math.min(200, maxS);
        window.scrollTo({top: target, behavior: 'instant'});
        return Math.round(window.scrollY);
      });
      await page.waitForTimeout(100);
      await page.goBack();
      await expect(page.locator('.supReports')).toBeVisible({timeout: 15000});
      await page.goForward();
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
      await expect.poll(async () => page.evaluate((target) => ({
        activeId: document.activeElement?.id ?? '',
        yDiff: Math.abs(Math.round(window.scrollY) - target),
      }), scrollTarget4b), {timeout: 4000}).toEqual({
        activeId: 'report-retention-title',
        yDiff: expect.any(Number),
      });
      await expect.poll(async () => page.evaluate((target) => Math.abs(Math.round(window.scrollY) - target), scrollTarget4b), {timeout: 4000}).toBeLessThanOrEqual(12);
      expect(await page.evaluate(() => document.activeElement?.id ?? '')).toBe('report-retention-title');

      // 5. wheel & Tab cancel during push from y > 0 (no-preference only, when startY > 40)
      if (cfg.rm === 'no-preference' && startY > 40) {
        for (const kind of ['wheel', 'tab'] as const) {
          const linkC = await openExportsAndRevealRetentionLink(page);
          const yBeforeC = await page.evaluate(() => Math.round(window.scrollY));
          if (yBeforeC > 40) {
            await linkC.click();
            await page.waitForFunction(sy => window.scrollY < sy - 10, yBeforeC, {timeout: 2000}).catch(() => undefined);
            if (kind === 'wheel') {
              await page.mouse.move(Math.min(200, cfg.w / 2), 300);
              await page.mouse.wheel(0, 120);
            } else {
              await page.keyboard.press('Tab');
            }
            await expect.poll(async () => page.evaluate(() => document.getElementById('sup-main')?.style.minHeight ?? ''), {timeout: 4000}).toBe('');
            await page.waitForTimeout(120);
            const afterCancel = await page.evaluate(() => ({
              activeId: document.activeElement?.id ?? '',
              minHeight: document.getElementById('sup-main')?.style.minHeight ?? '',
            }));
            expect(afterCancel.minHeight, `${cfg.tag} ${kind}: minHeight cleaned`).toBe('');
            expect(afterCancel.activeId, `${cfg.tag} ${kind}: focus not stolen to retention title`).not.toBe('report-retention-title');
          }
        }
      }

      // 6. URL retention with explicit ?tab=catalog -> two-way tab click (Catalog -> Governance -> Catalog) + F5!
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports/retention/${FILE_ID}?tab=catalog`);
      const catalogTab = page.getByRole('tab', {name: 'Danh mục khiếm khuyết'});
      const govTab = page.getByRole('tab', {name: 'Phong tỏa và lưu giữ'});
      await expect(catalogTab).toHaveAttribute('aria-selected', 'true', {timeout: 10000});
      await expect(page.locator('#report-retention-title')).toHaveCount(0);
      await govTab.click();
      await expect(govTab).toHaveAttribute('aria-selected', 'true', {timeout: 5000});
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 5000});
      await catalogTab.click();
      await expect(catalogTab).toHaveAttribute('aria-selected', 'true', {timeout: 5000});
      await expect(page.locator('#report-retention-title')).toHaveCount(0);
      expect(await page.evaluate(() => location.hash)).toContain('tab=catalog');
      await page.reload();
      await expect(catalogTab).toHaveAttribute('aria-selected', 'true', {timeout: 10000});
      await expect(page.locator('#report-retention-title')).toHaveCount(0);

      // 7. Sidebar Quản trị -> keeps original order (LegalHoldPanel ABOVE RetentionPanel) & y=0
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/system?tab=governance`);
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
      const sidebarOrder = await page.evaluate(() => {
        const retTitle = document.getElementById('report-retention-title');
        const legalTitle = [...document.querySelectorAll('h3')].find(h => /Phong tỏa pháp lý/i.test(h.textContent ?? ''));
        return {
          y: Math.round(window.scrollY),
          retTop: retTitle ? Math.round(retTitle.getBoundingClientRect().top) : null,
          legalTop: legalTitle ? Math.round(legalTitle.getBoundingClientRect().top) : null,
        };
      });
      expect(sidebarOrder.y).toBe(0);
      expect(sidebarOrder.legalTop!, 'Sidebar Quản trị keeps LegalHoldPanel ABOVE RetentionPanel').toBeLessThan(sidebarOrder.retTop!);
      if (cfg.w >= 1280 && cfg.rm === 'no-preference') {
        await assertDomHealth(page, info, `retention-sidebar-${cfg.tag}`, cfg.w);
      }

      console.log(`[2.2c-A][${cfg.tag}] startY=${startY} click(w=${clickProbe.writesCount},app=${clickProbe.appWriteMax},act=${clickProbe.actualWriteMax},raf=${clickProbe.rafMax}) enter(app=${enterProbe.appWriteMax},raf=${enterProbe.rafMax}) retTop=${layoutAfterClick.retTop}<legalTop=${layoutAfterClick.legalTop}`);

      const unexpected = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
      expect(unexpected, `${cfg.tag}: unexpected errors`).toEqual([]);
      } finally {
        if (cfg.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});
      }
    });
  }
});

test.describe('Task 2.2c-A [Fixture/Docker] — Hủy wheel/Tab khi SystemAdmin đang lazy-load từ y sâu', () => {
  for (const cfg of [
    {w: 390, h: 844, cpu: 1, kind: 'wheel' as const, tag: '390-lazy-wheel-cpu1'},
    {w: 390, h: 844, cpu: 1, kind: 'tab' as const, tag: '390-lazy-tab-cpu1'},
    {w: 390, h: 844, cpu: 2, kind: 'wheel' as const, tag: '390-lazy-wheel-cpu2'},
    {w: 1280, h: 800, cpu: 1, kind: 'wheel' as const, tag: '1280-lazy-wheel-cpu1'},
  ]) {
    test(`${cfg.tag} — không ép về 0 qua Suspense fallback, dừng ở naturalMax thật`, async ({page}, info) => {
      const cdp = await page.context().newCDPSession(page);
      if (cfg.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: cfg.cpu});
      try {
        await page.setViewportSize({width: cfg.w, height: cfg.h});
        await page.emulateMedia({reducedMotion: 'no-preference'});
        await openSupervisor(page);
        const errors = observeUnexpectedErrors(page);

        // Install a tall exports list (12 items) so clicking the last export starts at deep y > 500
        await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/exports`, async route => {
          const items = Array.from({length: 12}, (_, i) => ({
            id: i === 11 ? EXPORT_ID : `f0000001-0001-4000-8000-0000000000${String(i + 2).padStart(2, '0')}`,
            projectId: PROJECT_ID,
            kind: 'DOSSIER',
            format: 'PDF',
            status: 'SUCCEEDED',
            completeness: 'COMPLETE',
            createdAt: `2026-12-${String(i + 1).padStart(2, '0')}T08:00:00Z`,
            expiresAt: '2027-12-01T08:00:00Z',
            snapshotId: SNAPSHOT_ID,
            snapshotHash: 'abcdef1234567890abcdef1234567890',
          }));
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items})});
        });
        await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/exports/${EXPORT_ID}`, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              id: EXPORT_ID,
              projectId: PROJECT_ID,
              kind: 'DOSSIER',
              format: 'PDF',
              status: 'SUCCEEDED',
              completeness: 'COMPLETE',
              createdAt: '2026-12-12T08:00:00Z',
              expiresAt: '2027-12-01T08:00:00Z',
              snapshotId: SNAPSHOT_ID,
              snapshotHash: 'abcdef1234567890abcdef1234567890',
            }),
          });
        });
        await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/exports/${EXPORT_ID}/manifest`, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              exportId: EXPORT_ID,
              projectId: PROJECT_ID,
              kind: 'DOSSIER',
              format: 'PDF',
              filters: {},
              snapshotId: SNAPSHOT_ID,
              snapshotHash: 'abcdef1234567890abcdef1234567890',
              snapshotAt: '2026-12-12T08:00:00Z',
              sourceRevisions: [],
              files: [{fileId: FILE_ID, included: true}],
              sections: [{name: 'summary', availability: 'AVAILABLE', reasonCodes: []}],
            }),
          });
        });
        await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/retention/files/${FILE_ID}`, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              fileId: FILE_ID,
              basisVersion: 'v1',
              inventoryVersion: 'inv-1',
              inventoryComplete: true,
              applicableObligations: [{id: 'c1000001-0001-4000-8000-000000000001', projectId: PROJECT_ID, warrantyEndDate: '2028-12-31'}],
              inventoryReasonCodes: [],
              activeHoldCount: 0,
              evaluation: {
                fileId: FILE_ID,
                eligibility: 'RETAIN_UNTIL',
                reasonCodes: [],
                eligibleAfter: '2028-12-31T00:00:00Z',
                isCurrent: true,
              },
            }),
          });
        });

        // Delay lazy SystemAdmin chunk so wheel/Tab fires while <Suspense> fallback is still showing
        await page.route('**/assets/SystemAdmin*.js', async route => {
          await new Promise(resolve => setTimeout(resolve, 380));
          await route.continue();
        });

        await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=exports&from=2026-11-01&to=2026-12-31`);
        const viewBtn = page.getByRole('button', {name: /Xem tệp #f000/i}).last();
        await expect(viewBtn).toBeVisible({timeout: 15000});
        await viewBtn.click();
        const summary = page.locator('details.reportManifest summary');
        await expect(summary).toBeVisible({timeout: 10000});
        await summary.click();
        const link = page.locator(`a.reportTextLink[href$="/reports/retention/${FILE_ID}"]`);
        await expect(link).toBeVisible({timeout: 10000});
        await link.scrollIntoViewIfNeeded();
        await page.waitForTimeout(80);

        const startY = await page.evaluate(() => Math.round(window.scrollY));
        expect(startY, `${cfg.tag}: must start from deep y > 350`).toBeGreaterThan(350);

        await installScrollProbe(page);
        await link.click();
        // Trigger wheel/Tab at ~120ms while SystemAdmin chunk is still loading (380ms delay)
        await page.waitForTimeout(120);
        if (cfg.kind === 'wheel') {
          await page.mouse.move(Math.min(200, cfg.w / 2), 300);
          await page.mouse.wheel(0, 120);
        } else {
          await page.keyboard.press('Tab');
        }

        await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
        await expect.poll(async () => page.evaluate(() => document.getElementById('sup-main')?.style.minHeight ?? ''), {timeout: 6000}).toBe('');
        await page.waitForTimeout(150);
        const probe = await readScrollProbe(page);

        const after = await page.evaluate(() => ({
          finalY: Math.round(window.scrollY),
          naturalMax: Math.round(Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
          activeId: document.activeElement?.id ?? '',
          minHeight: document.getElementById('sup-main')?.style.minHeight ?? '',
        }));

        console.log(`[2.2c-A][${cfg.tag}] startY=${startY} finalY=${after.finalY} naturalMax=${after.naturalMax} app=${probe.appWriteMax} act=${probe.actualWriteMax} raf=${probe.rafMax} activeId=${after.activeId}`);

        expect(probe.nonInstant).toEqual([]);
        expect(probe.appWriteMax, `${cfg.tag}: appWrite <= 108px`).toBeLessThanOrEqual(108);
        expect(probe.actualWriteMax, `${cfg.tag}: actualWrite <= 108px`).toBeLessThanOrEqual(108);
        expect(probe.rafMax, `${cfg.tag}: rafMax <= 120px`).toBeLessThanOrEqual(120);
        expect(after.minHeight).toBe('');
        expect(after.activeId, `${cfg.tag}: focus not stolen after cancel`).not.toBe('report-retention-title');
        // Must stay near real naturalMax (or scrolled position <= naturalMax), NOT collapsed to 0!
        if (after.naturalMax > 120) {
          expect(after.finalY, `${cfg.tag}: must NOT collapse to 0 (naturalMax=${after.naturalMax})`).toBeGreaterThanOrEqual(Math.min(after.naturalMax - 60, 140));
        }

        await assertDomHealth(page, info, `retention-lazy-cancel-${cfg.tag}`, cfg.w);
        const unexpected = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
        expect(unexpected, `${cfg.tag}: unexpected errors`).toEqual([]);
      } finally {
        if (cfg.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});
      }
    });
  }
});
