import {expect, test, type Page, type TestInfo} from '@playwright/test';
import {checkDom, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const PROJECT_ID = '72f84201-c001-4000-8000-000000000001';
const EXPORT_P1_1 = '11110001-0001-4000-8000-000000000001';
const EXPORT_P2_A = '22220001-0001-4000-8000-000000000001';
const EXPORT_P2_B = '33330001-0001-4000-8000-000000000001';
const SHARED_FILE_ID = 'e1000001-0001-4000-8000-000000000001';
const OTHER_FILE_ID = 'e2000001-0001-4000-8000-000000000002';
const SNAPSHOT_ID = 'a1000001-0001-4000-8000-000000000001';

interface MockMode {
  summaryDelayMs: number;
  manifestDelayMs: number;
  page2Status: number;
  page2OmitExportB: boolean;
  exportBExpired: boolean;
  manifest503: boolean;
  manifestOmitSharedFile: boolean;
}

function makeExportRow(id: string, day: number, expired = false) {
  return {
    id,
    projectId: PROJECT_ID,
    kind: 'DOSSIER',
    format: 'PDF',
    status: 'SUCCEEDED',
    completeness: 'COMPLETE',
    createdAt: `2026-12-${String(day).padStart(2, '0')}T08:00:00Z`,
    expiresAt: expired ? '2020-01-01T00:00:00Z' : '2027-12-01T08:00:00Z',
    snapshotId: SNAPSHOT_ID,
    snapshotHash: `hash-${id.slice(0, 8)}`,
  };
}

async function installExportsFixture(page: Page, mode: MockMode) {
  await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/reports/summary`, async route => {
    if (mode.summaryDelayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, mode.summaryDelayMs));
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        projectId: PROJECT_ID,
        readAt: '2026-12-06T08:00:00Z',
        metrics: [],
        warnings: [],
      }),
    });
  });

  await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/exports`, async route => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    if (cursor === 'cursor-page-2') {
      if (mode.page2Status !== 200) {
        await route.fulfill({
          status: mode.page2Status,
          contentType: 'application/json',
          body: JSON.stringify({code: 'INVALID_CURSOR', message: 'Cursor không hợp lệ'}),
        });
        return;
      }
      const rows = [
        makeExportRow('22200001-0001-4000-8000-000000000011', 11),
        makeExportRow('22200001-0001-4000-8000-000000000012', 12),
        makeExportRow(EXPORT_P2_A, 13),
        makeExportRow('22200001-0001-4000-8000-000000000014', 14),
        makeExportRow('22200001-0001-4000-8000-000000000015', 15),
        ...(mode.page2OmitExportB ? [] : [makeExportRow(EXPORT_P2_B, 16, mode.exportBExpired)]),
      ];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({items: rows, nextCursor: null}),
      });
      return;
    }

    const page1 = [
      makeExportRow(EXPORT_P1_1, 1),
      ...Array.from({length: 9}, (_, i) => makeExportRow(`10a${i}0001-0001-4000-8000-0000000000${String(i + 2).padStart(2, '0')}`, i + 2)),
    ];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({items: page1, nextCursor: 'cursor-page-2'}),
    });
  });

  await page.route(url => new RegExp(`^/api/v1/projects/${PROJECT_ID}/exports/[^/]+$`).test(url.pathname), async route => {
    const id = route.request().url().split('/').pop()!;
    const isB = id === EXPORT_P2_B;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(makeExportRow(id, isB ? 16 : 13, isB && mode.exportBExpired)),
    });
  });

  await page.route(url => new RegExp(`^/api/v1/projects/${PROJECT_ID}/exports/[^/]+/manifest$`).test(url.pathname), async route => {
    const parts = new URL(route.request().url()).pathname.split('/');
    const id = parts[parts.length - 2];
    if (mode.manifestDelayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, mode.manifestDelayMs));
    }
    if (mode.manifest503) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({code: 'SERVICE_UNAVAILABLE', message: 'Dịch vụ tạm thời gián đoạn'}),
      });
      return;
    }
    const files = mode.manifestOmitSharedFile
      ? [{fileId: OTHER_FILE_ID, included: true}]
      : [{fileId: OTHER_FILE_ID, included: true}, {fileId: SHARED_FILE_ID, included: true}];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        exportId: id,
        projectId: PROJECT_ID,
        kind: 'DOSSIER',
        format: 'PDF',
        filters: {},
        snapshotId: SNAPSHOT_ID,
        snapshotHash: `hash-${id.slice(0, 8)}`,
        snapshotAt: '2026-12-16T08:00:00Z',
        sourceRevisions: [],
        files,
        sections: [{name: 'summary', availability: 'AVAILABLE', reasonCodes: []}],
      }),
    });
  });

  await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/retention/files/${SHARED_FILE_ID}`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        fileId: SHARED_FILE_ID,
        basisVersion: 'v1',
        inventoryVersion: 'inv-1',
        inventoryComplete: true,
        applicableObligations: [{id: 'c1000001-0001-4000-8000-000000000001', projectId: PROJECT_ID, warrantyEndDate: '2028-12-31'}],
        inventoryReasonCodes: [],
        activeHoldCount: 0,
        evaluation: {
          fileId: SHARED_FILE_ID,
          eligibility: 'RETAIN_UNTIL',
          reasonCodes: [],
          eligibleAfter: '2028-12-31T00:00:00Z',
          isCurrent: true,
        },
      }),
    });
  });
}

async function navigateToPage2ExportBManifestAndClickRetention(page: Page, from = '2026-11-01', to = '2026-12-31') {
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=exports&from=${from}&to=${to}`);
  await expect(page.getByRole('button', {name: /Xem tệp #1111/i})).toBeVisible({timeout: 15000});
  const histBefore = await page.evaluate(() => history.length);

  // Page 2
  const nextBtn = page.getByRole('button', {name: /Trang sau/i});
  await expect(nextBtn).toBeEnabled({timeout: 10000});
  await nextBtn.click();
  await expect(page.getByRole('button', {name: /Xem tệp #3333/i})).toBeVisible({timeout: 10000});
  expect(await page.evaluate(() => history.length), 'Paging does not push history entry').toBe(histBefore);

  // Expand #3333 (which shares SHARED_FILE_ID with #2222)
  const viewB = page.getByRole('button', {name: /Xem tệp #3333/i});
  await viewB.click();
  const summary = page.locator(`[data-scroll-anchor="export-row:${EXPORT_P2_B}"] details.reportManifest summary`);
  await expect(summary).toBeVisible({timeout: 10000});
  expect(await page.evaluate(() => history.length), 'Expanding export does not push history entry').toBe(histBefore);

  // Open disclosure
  await summary.click();
  const link = page.locator(`[data-scroll-focus-id="export-retention-link:${EXPORT_P2_B}:${SHARED_FILE_ID}"]`);
  await expect(link).toBeVisible({timeout: 10000});
  expect(await page.evaluate(() => history.length), 'Opening disclosure does not push history entry').toBe(histBefore);

  // Scroll so link sits comfortably in view and record exact top offset
  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(80);
  const before = await page.evaluate((sel) => {
    const el = document.querySelector(sel) as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    return {
      top: r ? Math.round(r.top) : null,
      scrollY: Math.round(window.scrollY),
    };
  }, `[data-scroll-focus-id="export-retention-link:${EXPORT_P2_B}:${SHARED_FILE_ID}"]`);

  await link.click();
  await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
  return before;
}

async function assertCleanDom(page: Page, info: TestInfo, name: string, width: number) {
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflowX, `${name}: overflowX`).toBeLessThanOrEqual(1);
  if (width >= 1280) {
    await checkDom(page, info, name);
  } else {
    await page.screenshot({path: info.outputPath(`${name}.png`)});
  }
}

test.describe('Task 2.2c-B [Fixture/Docker] — Back khôi phục trang 2+, bản xuất, disclosure, offset & focus đúng (exportId+fileId)', () => {
  for (const vp of [
    {w: 1280, h: 800, rm: 'no-preference' as const, summaryDelayMs: 60, tag: '1280-normal-fast'},
    {w: 1280, h: 800, rm: 'no-preference' as const, summaryDelayMs: 2400, tag: '1280-normal-slow2400'},
    {w: 1280, h: 800, rm: 'reduce' as const, summaryDelayMs: 2400, tag: '1280-reduce-slow2400'},
    {w: 1440, h: 900, rm: 'no-preference' as const, summaryDelayMs: 60, tag: '1440-normal-fast'},
    {w: 1440, h: 900, rm: 'no-preference' as const, summaryDelayMs: 2400, tag: '1440-normal-slow2400'},
    {w: 1440, h: 900, rm: 'reduce' as const, summaryDelayMs: 2400, tag: '1440-reduce-slow2400'},
    {w: 390, h: 844, rm: 'no-preference' as const, summaryDelayMs: 60, tag: '390-normal-fast'},
    {w: 390, h: 844, rm: 'no-preference' as const, summaryDelayMs: 2400, tag: '390-normal-slow2400'},
  ]) {
    test(`${vp.tag} — B1 happy path (trang 2, trùng fileId, ổn định offset trước/sau summary) + B4 đổi bộ lọc xóa context cũ`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await page.emulateMedia({reducedMotion: vp.rm});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const mode: MockMode = {
        summaryDelayMs: vp.summaryDelayMs,
        manifestDelayMs: 0,
        page2Status: 200,
        page2OmitExportB: false,
        exportBExpired: false,
        manifest503: false,
        manifestOmitSharedFile: false,
      };
      await installExportsFixture(page, mode);

      const before = await navigateToPage2ExportBManifestAndClickRetention(page);
      await assertCleanDom(page, info, `b1-retention-${vp.tag}`, vp.w);

      // Go Back -> must restore page 2, #3333 expanded, disclosure open, exact link focus & offset WITHOUT waiting for summary,
      // AND keep exact offset (<= 2px drift, <= 12px vs before) AFTER summary actually resolves!
      const summaryResponsePromise = page.waitForResponse(
        res => res.url().includes(`/api/v1/projects/${PROJECT_ID}/reports/summary`) && res.status() === 200,
        {timeout: 10000},
      );
      const tBack = Date.now();
      await page.goBack();
      const targetLink = page.locator(`[data-scroll-focus-id="export-retention-link:${EXPORT_P2_B}:${SHARED_FILE_ID}"]`);
      await expect(targetLink).toBeVisible({timeout: 3000});
      await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-scroll-focus-id') ?? ''), {timeout: 3000})
        .toBe(`export-retention-link:${EXPORT_P2_B}:${SHARED_FILE_ID}`);
      const elapsedMs = Date.now() - tBack;
      if (vp.summaryDelayMs >= 2000) {
        expect(elapsedMs, `${vp.tag}: restored BEFORE ${vp.summaryDelayMs}ms summary finishes`).toBeLessThan(vp.summaryDelayMs - 400);
      }

      const measureRestored = () => page.evaluate(({sel, exportA, exportB}) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        const r = el?.getBoundingClientRect();
        const details = el?.closest('details') as HTMLDetailsElement | null;
        return {
          hash: location.hash,
          top: r ? Math.round(r.top * 10) / 10 : null,
          scrollY: Math.round(window.scrollY * 10) / 10,
          detailsOpen: Boolean(details?.open),
          expandedA: document.querySelector(`[data-scroll-anchor="export-row:${exportA}"] button[aria-expanded]`)?.getAttribute('aria-expanded'),
          expandedB: document.querySelector(`[data-scroll-anchor="export-row:${exportB}"] button[aria-expanded]`)?.getAttribute('aria-expanded'),
          focusId: document.activeElement?.getAttribute('data-scroll-focus-id') ?? '',
          routeReady: document.querySelector('.supReports')?.getAttribute('data-route-ready') ?? '',
        };
      }, {sel: `[data-scroll-focus-id="export-retention-link:${EXPORT_P2_B}:${SHARED_FILE_ID}"]`, exportA: EXPORT_P2_A, exportB: EXPORT_P2_B});

      const afterRestore = await measureRestored();
      expect(afterRestore.hash).toContain('tab=exports');
      expect(afterRestore.hash).toContain('from=2026-11-01');
      expect(afterRestore.hash).toContain('to=2026-12-31');
      expect(afterRestore.detailsOpen).toBe(true);
      expect(afterRestore.expandedA).toBe('false');
      expect(afterRestore.expandedB).toBe('true');
      expect(afterRestore.routeReady).toBe('true');
      expect(Math.abs((afterRestore.top ?? 0) - (before.top ?? 0)), `${vp.tag}: restored offset <= 12px`).toBeLessThanOrEqual(12);

      // Now wait until /reports/summary ACTUALLY resolves and settles in DOM
      await summaryResponsePromise;
      await page.waitForTimeout(150);
      const afterSummary = await measureRestored();
      expect(Math.abs((afterSummary.top ?? 0) - (before.top ?? 0)), `${vp.tag}: after-summary offset vs before <= 12px`).toBeLessThanOrEqual(12);
      expect(Math.abs((afterSummary.top ?? 0) - (afterRestore.top ?? 0)), `${vp.tag}: zero shift when summary resolves (<= 2px)`).toBeLessThanOrEqual(2);
      expect(afterSummary.focusId).toBe(`export-retention-link:${EXPORT_P2_B}:${SHARED_FILE_ID}`);
      await assertCleanDom(page, info, `b1-back-after-summary-${vp.tag}`, vp.w);

      // B4: Changing date filter creates a new routeScope -> resets page 2 / #3333 context cleanly
      await page.getByRole('button', {name: '7 ngày'}).click();
      await expect(page.getByRole('button', {name: /Xem tệp #1111/i})).toBeVisible({timeout: 10000});
      await expect(page.locator(`[data-scroll-anchor="export-row:${EXPORT_P2_B}"]`)).toHaveCount(0);

      console.log(`[2.2c-B][B1-${vp.tag}] backMs=${elapsedMs} topBefore=${before.top} topRestore=${afterRestore.top} topAfterSummary=${afterSummary.top} focus=${afterSummary.focusId}`);
      const unexpected = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
      expect(unexpected).toEqual([]);
    });
  }

  for (const vp of [{w: 1280, h: 800, tag: '1280'}, {w: 1440, h: 900, tag: '1440'}]) {
    test(`${vp.tag} — B2 terminal fallbacks (cursor 400, export biến mất, export hết hạn, manifest 503, tệp thiếu)`, async ({page}) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const mode: MockMode = {
        summaryDelayMs: 0,
        manifestDelayMs: 0,
        page2Status: 200,
        page2OmitExportB: false,
        exportBExpired: false,
        manifest503: false,
        manifestOmitSharedFile: false,
      };
      await installExportsFixture(page, mode);

      const resetMode = () => {
        mode.page2Status = 200;
        mode.page2OmitExportB = false;
        mode.exportBExpired = false;
        mode.manifest503 = false;
        mode.manifestOmitSharedFile = false;
      };

      // (a) Invalid cursor 400 on Back -> falls back to page 1 (#1111) & routeReady=true
      await navigateToPage2ExportBManifestAndClickRetention(page, '2026-11-01');
      mode.page2Status = 400;
      await page.goBack();
      await expect(page.getByRole('button', {name: /Xem tệp #1111/i})).toBeVisible({timeout: 10000});
      await expect(page.locator('.supReports')).toHaveAttribute('data-route-ready', 'true', {timeout: 5000});
      expect(await page.evaluate(() => document.activeElement?.tagName ?? '')).not.toBe('BODY');
      resetMode();

      // (b) Export #3333 disappeared from page 2 on Back -> stays on page 2 (#2222 visible), clears stale expand, routeReady=true
      await navigateToPage2ExportBManifestAndClickRetention(page, '2026-11-02');
      mode.page2OmitExportB = true;
      await page.goBack();
      await expect(page.getByRole('button', {name: /Xem tệp #2222/i})).toBeVisible({timeout: 10000});
      await expect(page.locator(`[data-scroll-anchor="export-row:${EXPORT_P2_B}"]`)).toHaveCount(0);
      await expect(page.locator('.supReports')).toHaveAttribute('data-route-ready', 'true', {timeout: 5000});
      expect(await page.evaluate(() => document.activeElement?.tagName ?? '')).not.toBe('BODY');
      resetMode();

      // (c) Export #3333 EXPIRED on Back -> no manifest, shows EXPIRED status, routeReady=true
      await navigateToPage2ExportBManifestAndClickRetention(page, '2026-11-03');
      mode.exportBExpired = true;
      await page.goBack();
      await expect(page.locator(`[data-scroll-anchor="export-row:${EXPORT_P2_B}"]`)).toBeVisible({timeout: 10000});
      await expect(page.locator('.supReports')).toHaveAttribute('data-route-ready', 'true', {timeout: 5000});
      await expect(page.locator(`[data-scroll-anchor="export-row:${EXPORT_P2_B}"] details.reportManifest`)).toHaveCount(0);
      expect(await page.evaluate(() => document.activeElement?.tagName ?? '')).not.toBe('BODY');
      resetMode();

      // (d) Manifest 503 on Back -> shows error, routeReady=true, fallback focus
      await navigateToPage2ExportBManifestAndClickRetention(page, '2026-11-04');
      mode.manifest503 = true;
      await page.goBack();
      await expect(page.locator(`[data-scroll-anchor="export-row:${EXPORT_P2_B}"] [role="alert"]`)).toBeVisible({timeout: 10000});
      await expect(page.locator('.supReports')).toHaveAttribute('data-route-ready', 'true', {timeout: 5000});
      expect(await page.evaluate(() => document.activeElement?.tagName ?? '')).not.toBe('BODY');
      resetMode();

      // (e) File SHARED_FILE_ID missing from #3333 manifest on Back -> manifest opens with OTHER_FILE_ID only, routeReady=true, no wrong focus
      await navigateToPage2ExportBManifestAndClickRetention(page, '2026-11-05');
      mode.manifestOmitSharedFile = true;
      await page.goBack();
      await expect(page.locator(`[data-scroll-anchor="export-file:${EXPORT_P2_B}:${OTHER_FILE_ID}"]`)).toBeVisible({timeout: 10000});
      await expect(page.locator(`[data-scroll-anchor="export-file:${EXPORT_P2_B}:${SHARED_FILE_ID}"]`)).toHaveCount(0);
      await expect(page.locator('.supReports')).toHaveAttribute('data-route-ready', 'true', {timeout: 5000});
      expect(await page.evaluate(() => document.activeElement?.tagName ?? '')).not.toBe('BODY');

      const unexpected = errors.filter(e =>
        !/^400 \/api\/v1\/projects\/[^/]+\/exports$/.test(e)
        && !/^503 \/api\/v1\/projects\/[^/]+\/exports\/[^/]+\/manifest$/.test(e)
        && !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e),
      );
      expect(unexpected).toEqual([]);
    });

    test(`${vp.tag} — B3 wheel & Tab trong lúc Back chờ manifest chậm: mở disclosure nhưng không cuộn/focus muộn`, async ({page}) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const mode: MockMode = {
        summaryDelayMs: 0,
        manifestDelayMs: 0,
        page2Status: 200,
        page2OmitExportB: false,
        exportBExpired: false,
        manifest503: false,
        manifestOmitSharedFile: false,
      };
      await installExportsFixture(page, mode);

      for (const kind of ['wheel', 'tab'] as const) {
        mode.manifestDelayMs = 0;
        await navigateToPage2ExportBManifestAndClickRetention(page, kind === 'wheel' ? '2026-11-10' : '2026-11-11');
        mode.manifestDelayMs = 900;

        await page.goBack();
        await expect(page.locator(`[data-scroll-anchor="export-row:${EXPORT_P2_B}"]`)).toBeVisible({timeout: 5000});
        // Wait briefly while manifest is STILL in flight (900ms delay)
        await page.waitForTimeout(150);

        if (kind === 'wheel') {
          await page.mouse.move(400, 300);
          await page.mouse.wheel(0, 140);
        } else {
          await page.keyboard.press('Tab');
        }
        await page.waitForTimeout(60);

        // Start recording any late window.scrollTo after user wheel/Tab
        await page.evaluate(() => {
          const win = window as unknown as Record<string, unknown>;
          if (!win.__rgBOrigScrollTo) win.__rgBOrigScrollTo = window.scrollTo.bind(window);
          const orig = win.__rgBOrigScrollTo as typeof window.scrollTo;
          win.__rgBLateScrollWrites = 0;
          window.scrollTo = ((...args: Parameters<typeof window.scrollTo>) => {
            win.__rgBLateScrollWrites = ((win.__rgBLateScrollWrites as number) || 0) + 1;
            return orig(...args);
          }) as typeof window.scrollTo;
        });

        // Wait for delayed manifest to finish and open disclosure
        const targetLink = page.locator(`[data-scroll-focus-id="export-retention-link:${EXPORT_P2_B}:${SHARED_FILE_ID}"]`);
        await expect(targetLink).toBeVisible({timeout: 5000});
        await expect(page.locator('.supReports')).toHaveAttribute('data-route-ready', 'true', {timeout: 5000});
        await page.waitForTimeout(150);

        const result = await page.evaluate(() => {
          const win = window as unknown as Record<string, unknown>;
          if (win.__rgBOrigScrollTo) window.scrollTo = win.__rgBOrigScrollTo as typeof window.scrollTo;
          return {
            lateWrites: (win.__rgBLateScrollWrites as number) ?? 0,
            activeFocusId: document.activeElement?.getAttribute('data-scroll-focus-id') ?? '',
            detailsOpen: Boolean(document.querySelector('details.reportManifest')?.hasAttribute('open')),
          };
        });

        expect(result.detailsOpen, `${vp.tag} ${kind}: disclosure still opens`).toBe(true);
        expect(result.lateWrites, `${vp.tag} ${kind}: zero late scrollTo writes`).toBe(0);
        expect(result.activeFocusId, `${vp.tag} ${kind}: zero late focus hijack`).not.toBe(`export-retention-link:${EXPORT_P2_B}:${SHARED_FILE_ID}`);
      }

      const unexpected = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
      expect(unexpected).toEqual([]);
    });
  }
});
