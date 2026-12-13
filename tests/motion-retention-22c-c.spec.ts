import {expect, test, type Page, type TestInfo} from '@playwright/test';
import {checkDom, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const PROJECT_ID = '72f84201-c001-4000-8000-000000000001';
const EXPORT_ID = 'f0000001-0001-4000-8000-000000000001';
const FILE_ID = 'e1000001-0001-4000-8000-000000000001';
const SNAPSHOT_ID = 'a1000001-0001-4000-8000-000000000001';

async function installTallExportsAndRetentionFixture(page: Page, systemAdminDelayMs = 1250) {
  await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/exports`, async route => {
    const items = Array.from({length: 14}, (_, i) => ({
      id: i === 13 ? EXPORT_ID : `f0000001-0001-4000-8000-0000000000${String(i + 2).padStart(2, '0')}`,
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
        createdAt: '2026-12-14T08:00:00Z',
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
        snapshotAt: '2026-12-14T08:00:00Z',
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

  await page.route('**/assets/SystemAdmin*.js', async route => {
    await new Promise(resolve => setTimeout(resolve, systemAdminDelayMs));
    await route.continue();
  });
}

async function openDeepExportRetentionLink(page: Page) {
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=exports&from=2026-11-01&to=2026-12-31`);
  const viewBtn = page.locator(`[data-scroll-anchor="export-row:${EXPORT_ID}"] button[aria-expanded]`);
  await expect(viewBtn).toBeVisible({timeout: 15000});
  await viewBtn.click();
  const summary = page.locator(`[data-scroll-anchor="export-row:${EXPORT_ID}"] details.reportManifest summary`);
  await expect(summary).toBeVisible({timeout: 10000});
  await summary.click();
  const link = page.locator(`[data-scroll-focus-id="export-retention-link:${EXPORT_ID}:${FILE_ID}"]`);
  await expect(link).toBeVisible({timeout: 10000});
  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(80);
  const startY = await page.evaluate(() => Math.round(window.scrollY));
  return {link, startY};
}

async function measureLoadingBox(page: Page) {
  return page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('.supRouteLoading');
    const bar = document.querySelector<HTMLElement>('.supAccountBar');
    const rect = box?.getBoundingClientRect();
    const headerBottom = bar ? Math.ceil(bar.getBoundingClientRect().bottom) : 0;
    return {
      present: Boolean(box),
      text: box?.textContent?.trim() ?? '',
      top: rect ? Math.round(rect.top) : null,
      bottom: rect ? Math.round(rect.bottom) : null,
      height: rect ? Math.round(rect.height) : 0,
      headerBottom,
      innerHeight: window.innerHeight,
      scrollY: Math.round(window.scrollY),
      activeTag: document.activeElement?.tagName ?? '',
      activeId: document.activeElement?.id ?? '',
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

async function assertDom(page: Page, info: TestInfo, name: string, width: number) {
  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflowX, `${name}: overflowX`).toBeLessThanOrEqual(1);
  if (width >= 1280) {
    await checkDom(page, info, name);
  } else {
    await page.screenshot({path: info.outputPath(`${name}.png`)});
  }
}

test.describe('Task 2.2c-C1 [Fixture/Docker] — Loading shell sticky khi lazy SystemAdmin delay 1250ms từ y sâu', () => {
  for (const cfg of [
    {w: 1280, h: 800, rm: 'no-preference' as const, mode: 'uninterrupted' as const, tag: '1280-normal-uninterrupted'},
    {w: 1280, h: 800, rm: 'no-preference' as const, mode: 'tab' as const, tag: '1280-normal-tab'},
    {w: 1280, h: 800, rm: 'no-preference' as const, mode: 'wheel' as const, tag: '1280-normal-wheel'},
    {w: 1280, h: 800, rm: 'reduce' as const, mode: 'uninterrupted' as const, tag: '1280-reduce-uninterrupted'},
    {w: 1280, h: 800, rm: 'reduce' as const, mode: 'tab' as const, tag: '1280-reduce-tab'},
    {w: 1280, h: 800, rm: 'reduce' as const, mode: 'wheel' as const, tag: '1280-reduce-wheel'},
    {w: 1440, h: 900, rm: 'no-preference' as const, mode: 'tab' as const, tag: '1440-normal-tab'},
    {w: 1440, h: 900, rm: 'no-preference' as const, mode: 'wheel' as const, tag: '1440-normal-wheel'},
    {w: 1440, h: 900, rm: 'reduce' as const, mode: 'uninterrupted' as const, tag: '1440-reduce-uninterrupted'},
    {w: 1440, h: 900, rm: 'reduce' as const, mode: 'tab' as const, tag: '1440-reduce-tab'},
    {w: 1440, h: 900, rm: 'reduce' as const, mode: 'wheel' as const, tag: '1440-reduce-wheel'},
    {w: 390, h: 844, rm: 'no-preference' as const, mode: 'tab' as const, tag: '390-normal-tab'},
    {w: 390, h: 844, rm: 'no-preference' as const, mode: 'wheel' as const, tag: '390-normal-wheel'},
    {w: 390, h: 844, rm: 'reduce' as const, mode: 'tab' as const, tag: '390-reduce-tab'},
    {w: 390, h: 844, rm: 'reduce' as const, mode: 'wheel' as const, tag: '390-reduce-wheel'},
  ]) {
    test(`${cfg.tag} — loading nằm trong viewport lúc delay 1250ms, giữ scroll/focus, tự dọn sau mount`, async ({page}, info) => {
      await page.setViewportSize({width: cfg.w, height: cfg.h});
      await page.emulateMedia({reducedMotion: cfg.rm});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await installTallExportsAndRetentionFixture(page, 1250);

      const {link, startY} = await openDeepExportRetentionLink(page);
      expect(startY, `${cfg.tag}: startY > 400`).toBeGreaterThan(400);

      // Install real input & focusin trace before clicking Tra lưu giữ
      await page.evaluate(() => {
        const win = window as unknown as Record<string, unknown>;
        const t0 = performance.now();
        const inputs: Array<{t: number; type: string; trusted: boolean}> = [];
        const focuses: Array<{t: number; id: string; tag: string}> = [];
        win.__rgC1Inputs = inputs;
        win.__rgC1Focuses = focuses;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Tab') inputs.push({t: Math.round(performance.now() - t0), type: 'Tab', trusted: e.isTrusted}); };
        const onWheel = (e: WheelEvent) => { inputs.push({t: Math.round(performance.now() - t0), type: 'wheel', trusted: e.isTrusted}); };
        const onFocusIn = (e: FocusEvent) => {
          const el = e.target as HTMLElement | null;
          focuses.push({t: Math.round(performance.now() - t0), id: el?.id ?? '', tag: el?.tagName ?? ''});
        };
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('wheel', onWheel, {passive: true});
        document.addEventListener('focusin', onFocusIn, true);
        win.__rgC1Cleanup = () => {
          window.removeEventListener('keydown', onKey, true);
          window.removeEventListener('wheel', onWheel);
          document.removeEventListener('focusin', onFocusIn, true);
        };
      });

      await link.click();
      if (cfg.mode === 'tab') {
        await page.waitForTimeout(80);
        await page.keyboard.press('Tab');
      } else if (cfg.mode === 'wheel') {
        await page.waitForTimeout(80);
        await page.mouse.move(Math.min(300, cfg.w / 2), 300);
        await page.mouse.wheel(0, 120);
      }

      // Measure mid-loading while SystemAdmin (1250ms delay) has NOT mounted yet
      await page.waitForTimeout(300);
      const mid = await measureLoadingBox(page);
      expect(mid.present, `${cfg.tag}: .supRouteLoading visible during delay`).toBe(true);
      expect(mid.text).toContain('Đang mở hồ sơ');
      expect(mid.top!, `${cfg.tag}: loading below topbar`).toBeGreaterThanOrEqual(mid.headerBottom);
      expect(mid.bottom!, `${cfg.tag}: loading inside viewport`).toBeLessThanOrEqual(mid.innerHeight);
      expect(mid.height, `${cfg.tag}: loading height visible`).toBeGreaterThanOrEqual(40);
      expect(mid.overflowX).toBeLessThanOrEqual(1);
      if (cfg.rm === 'no-preference' && (cfg.mode === 'tab' || cfg.mode === 'wheel')) {
        expect(mid.scrollY, `${cfg.tag}: user stays at deep y while loading`).toBeGreaterThan(200);
      }
      await page.screenshot({path: info.outputPath(`c1-loading-${cfg.tag}.png`)});

      // Wait for SystemAdmin mount and verify complete cleanup + zero late focus hijack
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
      await expect(page.locator('.supRouteLoading')).toHaveCount(0);
      await expect.poll(async () => page.evaluate(() => document.getElementById('sup-main')?.style.minHeight ?? ''), {timeout: 5000}).toBe('');
      await page.waitForTimeout(150);

      const after = await page.evaluate(() => {
        const win = window as unknown as Record<string, unknown>;
        (win.__rgC1Cleanup as (() => void) | undefined)?.();
        return {
          scrollY: Math.round(window.scrollY),
          activeId: document.activeElement?.id ?? '',
          minHeight: document.getElementById('sup-main')?.style.minHeight ?? '',
          inputs: (win.__rgC1Inputs as Array<{t: number; type: string; trusted: boolean}>) ?? [],
          focuses: (win.__rgC1Focuses as Array<{t: number; id: string; tag: string}>) ?? [],
        };
      });
      expect(after.minHeight).toBe('');
      const retentionFocusEvents = after.focuses.filter(f => f.id === 'report-retention-title');
      if (cfg.mode === 'uninterrupted') {
        expect(after.activeId, `${cfg.tag}: uninterrupted focuses #report-retention-title`).toBe('report-retention-title');
        expect(retentionFocusEvents.length, `${cfg.tag}: focused exactly once`).toBe(1);
      } else {
        expect(after.inputs.some(i => i.trusted), `${cfg.tag}: recorded trusted user input`).toBe(true);
        expect(after.activeId, `${cfg.tag}: focus not stolen after ${cfg.mode}`).not.toBe('report-retention-title');
        expect(retentionFocusEvents.length, `${cfg.tag}: zero late focusin on #report-retention-title`).toBe(0);
      }
      await assertDom(page, info, `c1-mounted-${cfg.tag}`, cfg.w);

      console.log(`[2.2c-C1][${cfg.tag}] startY=${startY} mid(top=${mid.top},bottom=${mid.bottom},y=${mid.scrollY}) after(y=${after.scrollY},activeId=${after.activeId},retFocusCount=${retentionFocusEvents.length})`);
      const unexpected = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
      expect(unexpected).toEqual([]);
    });
  }

  test('1280 — đổi route khác trong lúc SystemAdmin đang lazy-load: tự dọn loading, spacer và không focus trễ', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await openSupervisor(page);
    const errors = observeUnexpectedErrors(page);
    await installTallExportsAndRetentionFixture(page, 1250);

    const {link, startY} = await openDeepExportRetentionLink(page);
    expect(startY).toBeGreaterThan(400);

    await link.click();
    await page.waitForTimeout(200);
    const mid = await measureLoadingBox(page);
    expect(mid.present).toBe(true);
    expect(mid.top!).toBeGreaterThanOrEqual(mid.headerBottom);
    expect(mid.bottom!).toBeLessThanOrEqual(mid.innerHeight);

    // Switch to another route (ActivityLog) via sidebar while SystemAdmin chunk is still in flight
    const activityNav = page.locator(`a[href="#/${PROJECT_ID}/activity"]`).first();
    await expect(activityNav).toBeVisible({timeout: 5000});
    await activityNav.click();

    await expect(page.locator('h1', {hasText: /Nhật ký/i})).toBeVisible({timeout: 15000});
    // Wait past the 1250ms SystemAdmin delay to ensure no late focus/scroll/loading artifact
    await page.waitForTimeout(1300);

    const afterSwitch = await page.evaluate(() => ({
      hash: location.hash,
      loadingCount: document.querySelectorAll('.supRouteLoading').length,
      retentionCount: document.querySelectorAll('#report-retention-title').length,
      minHeight: document.getElementById('sup-main')?.style.minHeight ?? '',
      activeId: document.activeElement?.id ?? '',
    }));
    expect(afterSwitch.hash).toContain('/activity');
    expect(afterSwitch.loadingCount).toBe(0);
    expect(afterSwitch.retentionCount).toBe(0);
    expect(afterSwitch.minHeight).toBe('');
    expect(afterSwitch.activeId).not.toBe('report-retention-title');
    await assertDom(page, info, 'c1-route-switch-1280', 1280);

    const unexpected = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
    expect(unexpected).toEqual([]);
  });
});

const FILE_A = 'e1000001-0001-4000-8000-000000000001';
const FILE_B = 'e2000001-0001-4000-8000-000000000002';

function makeRetentionView(fileId: string, warrantyEndDate = '2028-12-31') {
  return {
    fileId,
    basisVersion: 'v1',
    inventoryVersion: 'inv-1',
    inventoryComplete: true,
    applicableObligations: [{id: 'c1000001-0001-4000-8000-000000000001', projectId: PROJECT_ID, warrantyEndDate}],
    inventoryReasonCodes: [],
    activeHoldCount: 0,
    evaluation: {
      fileId,
      eligibility: 'RETAIN_UNTIL',
      reasonCodes: [],
      eligibleAfter: `${warrantyEndDate}T00:00:00Z`,
      isCurrent: true,
    },
  };
}

test.describe('Task 2.2c-C2 [Fixture/Docker] — Form IdLookup & trạng thái tra cứu RetentionPanel', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
    {w: 390, h: 844, tag: '390'},
  ]) {
    test(`${vp.tag} — empty, invalid URL/manual (0 req), slow A->B & leave, 403, 404 (+Về tệp đã xuất & Back), 503 (+retry->200)`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      let retentionCalls = 0;
      let fileAMode: 'slow-500' | '403' | '404' | '503-then-200' = 'slow-500';
      let fileA503Count = 0;

      // Exports fixture for 404 Back-context test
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
              createdAt: '2026-12-14T08:00:00Z',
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
            createdAt: '2026-12-14T08:00:00Z',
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
            snapshotAt: '2026-12-14T08:00:00Z',
            sourceRevisions: [],
            files: [{fileId: FILE_A, included: true}],
            sections: [{name: 'summary', availability: 'AVAILABLE', reasonCodes: []}],
          }),
        });
      });

      await page.route(url => url.pathname.startsWith(`/api/v1/projects/${PROJECT_ID}/retention/files/`), async route => {
        retentionCalls += 1;
        const requestedId = route.request().url().split('/').pop()!;
        if (requestedId === FILE_B) {
          await new Promise(resolve => setTimeout(resolve, 40));
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(makeRetentionView(FILE_B, '2029-06-30'))});
          return;
        }
        if (fileAMode === 'slow-500') {
          await new Promise(resolve => setTimeout(resolve, 900));
          await route.fulfill({status: 500, contentType: 'application/json', body: JSON.stringify({message: 'Delayed failure A'})});
          return;
        }
        if (fileAMode === '403') {
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
          return;
        }
        if (fileAMode === '404') {
          await route.fulfill({status: 404, contentType: 'application/json', body: JSON.stringify({message: 'Not found'})});
          return;
        }
        fileA503Count += 1;
        if (fileA503Count === 1) {
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Service unavailable'})});
        } else {
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(makeRetentionView(FILE_A, '2028-12-31'))});
        }
      });

      // 1. Empty state via sidebar /system?tab=governance (0 retention API requests)
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/system?tab=governance`);
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 15000});
      await expect(page.getByText('Chưa chọn tệp để tra lưu giữ.')).toBeVisible();
      expect(retentionCalls, `${vp.tag}: empty sends 0 requests`).toBe(0);

      // 1b. Manual lookup from /system?tab=governance -> 404 -> click "Về tệp đã xuất" -> browser Back restores input + 404 alert!
      const fileInputSys = page.locator('input[data-scroll-focus-id="retention-file-input"]');
      fileAMode = '404';
      await fileInputSys.fill(FILE_A);
      await page.getByRole('button', {name: 'Tra lưu giữ'}).click();
      const alert404Sys = page.locator('[aria-label="Tình trạng lưu giữ tệp"] .resourceErrorAlert');
      await expect(alert404Sys).toBeVisible({timeout: 5000});
      await alert404Sys.getByRole('link', {name: 'Về tệp đã xuất'}).click();
      await expect(page.getByRole('tab', {name: 'Tệp đã xuất'})).toHaveAttribute('aria-selected', 'true', {timeout: 10000});
      await page.goBack();
      await expect(page.locator('#report-retention-title')).toBeVisible({timeout: 10000});
      await expect(page.locator('[aria-label="Tình trạng lưu giữ tệp"] .resourceErrorAlert')).toContainText('Không tìm thấy tệp lưu giữ', {timeout: 5000});
      expect(await page.locator('input[data-scroll-focus-id="retention-file-input"]').inputValue(), `${vp.tag}: Back after manual lookup restores fileId`).toBe(FILE_A);
      await assertDom(page, info, `c2-back-after-manual-${vp.tag}`, vp.w);
      retentionCalls = 0;

      // 2. Invalid URL -> input EMPTY, exact Vietnamese alert without leaking raw string, 0 requests
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports/retention/khong-hop-le-xyz`);
      const fileInput = page.locator('input[data-scroll-focus-id="retention-file-input"]');
      await expect(fileInput).toBeVisible({timeout: 10000});
      expect(await fileInput.inputValue(), `${vp.tag}: invalid URL leaves input empty`).toBe('');
      const invalidUrlAlert = page.locator('[aria-labelledby="report-retention-title"] .resourceErrorAlert');
      await expect(invalidUrlAlert).toBeVisible();
      const invalidUrlText = (await invalidUrlAlert.textContent()) ?? '';
      expect(invalidUrlText).toContain('Liên kết tra lưu giữ không hợp lệ. Hãy nhập mã tệp hoặc mở lại từ Tệp đã xuất.');
      expect(invalidUrlText).not.toContain('khong-hop-le-xyz');
      expect(retentionCalls, `${vp.tag}: invalid URL sends 0 requests`).toBe(0);
      await assertDom(page, info, `c2-invalid-url-${vp.tag}`, vp.w);

      // 2b. Correcting invalid URL with valid FILE_B -> updates URL via replaceState (no focus jump) & F5 keeps result!
      await fileInput.fill(FILE_B);
      await page.getByRole('button', {name: 'Tra lưu giữ'}).click();
      await expect(page.getByRole('button', {name: /#e200/})).toBeVisible({timeout: 5000});
      expect(await page.evaluate(() => location.hash)).toContain(`/reports/retention/${FILE_B}`);
      expect(await page.evaluate(() => location.hash)).not.toContain('khong-hop-le-xyz');
      expect(await page.evaluate(() => document.activeElement?.id ?? '')).not.toBe('report-retention-title');
      await page.reload();
      await expect(page.getByRole('button', {name: /#e200/})).toBeVisible({timeout: 10000});
      await expect(page.getByText('Đến 30/06/2029')).toBeVisible();
      retentionCalls = 0;

      // 3. Manual invalid input -> keeps value, aria-invalid + aria-describedby, 0 requests, clears on edit
      await fileInput.fill('ma-sai-123');
      await page.getByRole('button', {name: 'Tra lưu giữ'}).click();
      expect(await fileInput.inputValue(), `${vp.tag}: manual invalid keeps value`).toBe('ma-sai-123');
      await expect(fileInput).toHaveAttribute('aria-invalid', 'true');
      const describedBy = await fileInput.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      await expect(page.locator(`#${describedBy}`)).toHaveText('Vui lòng nhập đúng định dạng mã tra cứu.');
      expect(retentionCalls, `${vp.tag}: manual invalid sends 0 requests`).toBe(0);

      // Edit clears error immediately
      await fileInput.fill(FILE_A);
      await expect(fileInput).toHaveAttribute('aria-invalid', 'false');
      await expect(page.locator(`#${describedBy}`)).toHaveCount(0);

      // 4. Slow lookup A (900ms slow-500) -> switch to B (40ms 200) -> A must NOT overwrite B or hijack focus
      fileAMode = 'slow-500';
      await page.getByRole('button', {name: 'Tra lưu giữ'}).click();
      await expect(page.getByText('Đang đối chiếu tệp với dự án…')).toBeVisible({timeout: 3000});
      expect(await fileInput.inputValue()).toBe(FILE_A);

      await page.waitForTimeout(150);
      await fileInput.fill(FILE_B);
      await page.getByRole('button', {name: 'Tra lưu giữ'}).click();
      await expect(page.getByRole('button', {name: /#e200/})).toBeVisible({timeout: 5000});
      await expect(page.getByText('Đến 30/06/2029')).toBeVisible();
      // Wait past A's 900ms delayed 500 response
      await page.waitForTimeout(950);
      await expect(page.getByRole('button', {name: /#e200/})).toBeVisible();
      await expect(page.locator('[aria-label="Tình trạng lưu giữ tệp"] .resourceErrorAlert')).toHaveCount(0);
      expect(await fileInput.inputValue()).toBe(FILE_B);
      expect(await page.evaluate(() => document.activeElement?.id ?? '')).not.toBe('report-retention-title');

      // 5. 403 -> file-specific Vietnamese alert, no Retry, 0 write buttons
      fileAMode = '403';
      await fileInput.fill(FILE_A);
      await page.getByRole('button', {name: 'Tra lưu giữ'}).click();
      const alert403 = page.locator('[aria-label="Tình trạng lưu giữ tệp"] .resourceErrorAlert');
      await expect(alert403).toBeVisible({timeout: 5000});
      await expect(alert403).toContainText('Bạn chưa được cấp quyền xem lưu giữ tệp này');
      await expect(alert403.getByRole('button', {name: /Thử tải lại/i})).toHaveCount(0);
      await expect(page.getByRole('button', {name: /Xác nhận căn cứ lưu giữ/i})).toHaveCount(0);
      await assertDom(page, info, `c2-403-${vp.tag}`, vp.w);

      // 6. 503 -> Vietnamese alert + real Retry recovers to 200
      fileAMode = '503-then-200';
      fileA503Count = 0;
      await page.getByRole('button', {name: 'Tra lưu giữ'}).click();
      const alert503 = page.locator('[aria-label="Tình trạng lưu giữ tệp"] .resourceErrorAlert');
      await expect(alert503).toBeVisible({timeout: 5000});
      await expect(alert503).toContainText('Chưa tải được tình trạng lưu giữ tệp');
      await expect(page.getByRole('button', {name: /Xác nhận căn cứ lưu giữ/i})).toHaveCount(0);
      const retryBtn = alert503.getByRole('button', {name: /Thử tải lại/i});
      await expect(retryBtn).toBeVisible();
      await assertDom(page, info, `c2-503-${vp.tag}`, vp.w);
      await retryBtn.click();
      await expect(page.getByRole('button', {name: /#e100/})).toBeVisible({timeout: 5000});
      await expect(alert503).toHaveCount(0);
      expect(await page.evaluate(() => document.activeElement?.id ?? ''), `${vp.tag}: retry 503->200 keeps focus on #report-retention-title (not BODY)`).toBe('report-retention-title');
      await assertDom(page, info, `c2-after-retry-200-${vp.tag}`, vp.w);

      // 7. 404 from Exports -> Tra lưu giữ: file-specific alert, real "Về tệp đã xuất" link, AND Back preserves Exports context
      fileAMode = '404';
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=exports&from=2026-11-01&to=2026-12-31`);
      const viewBtn = page.locator(`[data-scroll-anchor="export-row:${EXPORT_ID}"] button[aria-expanded]`);
      await expect(viewBtn).toBeVisible({timeout: 15000});
      await viewBtn.click();
      const summary = page.locator(`[data-scroll-anchor="export-row:${EXPORT_ID}"] details.reportManifest summary`);
      await expect(summary).toBeVisible({timeout: 10000});
      await summary.click();
      const retLink = page.locator(`[data-scroll-focus-id="export-retention-link:${EXPORT_ID}:${FILE_A}"]`);
      await expect(retLink).toBeVisible({timeout: 10000});
      await retLink.click();

      const alert404 = page.locator('[aria-label="Tình trạng lưu giữ tệp"] .resourceErrorAlert');
      await expect(alert404).toBeVisible({timeout: 10000});
      await expect(alert404).toContainText('Không tìm thấy tệp lưu giữ');
      await expect(page.getByRole('button', {name: /Xác nhận căn cứ lưu giữ/i})).toHaveCount(0);
      const backToExports = alert404.getByRole('link', {name: 'Về tệp đã xuất'});
      await expect(backToExports).toHaveAttribute('href', `#/${PROJECT_ID}/reports?tab=exports`);
      await assertDom(page, info, `c2-404-${vp.tag}`, vp.w);

      // Back preserves Exports disclosure & focus
      await page.goBack();
      await expect(retLink).toBeVisible({timeout: 5000});
      await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-scroll-focus-id') ?? ''), {timeout: 4000})
        .toBe(`export-retention-link:${EXPORT_ID}:${FILE_A}`);

      // Forward back to 404 and click the real "Về tệp đã xuất" link
      await page.goForward();
      await expect(backToExports).toBeVisible({timeout: 10000});
      await backToExports.click();
      await expect(page.getByRole('tab', {name: 'Tệp đã xuất'})).toHaveAttribute('aria-selected', 'true', {timeout: 10000});

      // 8. Leave route while slow A is in flight -> no late error or focus hijack
      fileAMode = 'slow-500';
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports/retention/${FILE_A}`);
      await expect(page.getByText('Đang đối chiếu tệp với dự án…')).toBeVisible({timeout: 5000});
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/activity`);
      await expect(page.locator('h1', {hasText: /Nhật ký/i})).toBeVisible({timeout: 15000});
      await page.waitForTimeout(950);
      expect(await page.evaluate(() => location.hash)).toContain('/activity');
      expect(await page.evaluate(() => document.activeElement?.id ?? '')).not.toBe('report-retention-title');

      const unexpected = errors.filter(e =>
        !/^(403|404|500|503) \/api\/v1\/projects\/[^/]+\/retention\/files\//.test(e)
        && !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e),
      );
      expect(unexpected, `${vp.tag}: unexpected errors`).toEqual([]);
    });
  }
});

const FILE_RO_COMPLETE = 'e3000001-0001-4000-8000-000000000003';
const FILE_RO_INCOMPLETE = 'e4000001-0001-4000-8000-000000000004';

test.describe('Task 2.2c-C3 [Fixture/Docker] — Read-only (inventoryComplete true/false), dữ liệu dài & disclosure', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
    {w: 390, h: 844, tag: '390'},
  ]) {
    test(`${vp.tag} — LockHint cả inventoryComplete true/false, 0 ghi, chuỗi dài tiếng Việt & disclosure`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const writeRequests: string[] = [];

      page.on('request', req => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method()) && req.url().includes('/api/v1/')) {
          writeRequests.push(`${req.method()} ${new URL(req.url()).pathname}`);
        }
      });

      // Override preview-config to read-only (manageAncillary: false) before opening retention route
      await page.route('**/api/preview-config', async route => {
        const res = await route.fetch();
        const json = await res.json();
        json.capabilities = {...json.capabilities, manageAncillary: false};
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(json)});
      });

      await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/retention/files/${FILE_RO_COMPLETE}`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            fileId: FILE_RO_COMPLETE,
            basisVersion: 'v3',
            inventoryVersion: 'inv-3',
            inventoryComplete: true,
            applicableObligations: Array.from({length: 18}, (_, i) => ({
              id: `c${String(i + 101).padStart(3, '0')}0001-0001-4000-8000-0000000000${String(i + 1).padStart(2, '0')}`,
              projectId: PROJECT_ID,
              warrantyEndDate: `${2027 + Math.floor(i / 6)}-${String((i % 12) + 1).padStart(2, '0')}-${String(10 + (i % 18)).padStart(2, '0')}`,
            })),
            inventoryReasonCodes: [],
            activeHoldCount: 12,
            evaluation: {
              fileId: FILE_RO_COMPLETE,
              eligibility: 'BLOCKED_HOLD',
              reasonCodes: [
                'Đang chịu lệnh phong tỏa pháp lý phục vụ thanh tra nghiệm thu tuyến',
                'Còn thời hạn bảo hành kết cấu mặt đường theo hợp đồng thi công số 18/2026',
              ],
              eligibleAfter: '2028-12-31T00:00:00Z',
              isCurrent: true,
            },
          }),
        });
      });

      await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/retention/files/${FILE_RO_INCOMPLETE}`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            fileId: FILE_RO_INCOMPLETE,
            basisVersion: 'v1',
            inventoryVersion: 'inv-4',
            inventoryComplete: false,
            applicableObligations: [
              {id: 'c2000001-0001-4000-8000-000000000001', projectId: PROJECT_ID, warrantyEndDate: '2028-11-30'},
            ],
            inventoryReasonCodes: [
              'Chưa hoàn tất đối chiếu danh mục tệp nguồn trên toàn bộ phân đoạn tuyến và hồ sơ nghiệm thu bàn giao dự án',
              'Thiếu bản ghi xác nhận nguồn dữ liệu hiện trường đợt kiểm tra định kỳ quý IV năm 2026',
            ],
            activeHoldCount: 3,
            evaluation: {
              fileId: FILE_RO_INCOMPLETE,
              eligibility: 'WAITING_RETENTION_BASIS',
              reasonCodes: [
                'Đang chờ bổ sung hồ sơ căn cứ bảo hành và xác nhận phạm vi lưu giữ tối thiểu theo hợp đồng thi công',
              ],
              eligibleAfter: '2029-01-15T03:30:00Z',
              isCurrent: false,
            },
          }),
        });
      });

      await page.route(url => url.pathname === `/api/v1/projects/${PROJECT_ID}/retention/evaluations`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({items: [], nextCursor: null}),
        });
      });

      // 1. Read-only GET 200 with inventoryComplete: true + 18 warranty obligations + long reason codes
      await page.goto('about:blank');
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports/retention/${FILE_RO_COMPLETE}`);
      await expect(page.getByRole('button', {name: /#e300/})).toBeVisible({timeout: 15000});
      await expect(page.getByText('Đã đối chiếu nguồn')).toBeVisible();
      await expect(page.getByText('12 lệnh giữ đang áp dụng')).toBeVisible();
      await expect(page.getByText('Xem xét sau 31/12/2028 07:00')).toBeVisible();
      await expect(page.getByText('Nghĩa vụ bảo hành (18)')).toBeVisible();
      await expect(page.getByText('Xác nhận căn cứ lưu giữ đang khóa')).toBeVisible();
      await expect(page.getByRole('button', {name: /Xác nhận căn cứ lưu giữ/i})).toHaveCount(0);

      const hierarchy = await page.evaluate(() => {
        const lock = [...document.querySelectorAll<HTMLElement>('[aria-label="Tình trạng lưu giữ tệp"] *')]
          .find(el => el.textContent?.trim() === 'Xác nhận căn cứ lưu giữ đang khóa');
        const oblig = document.querySelector<HTMLElement>('.reportObligationsHead');
        const stat = document.querySelector<HTMLElement>('.reportStatValue');
        const lockRect = lock?.getBoundingClientRect();
        const obligRect = oblig?.getBoundingClientRect();
        const statStyle = stat ? getComputedStyle(stat) : null;
        return {
          lockTop: lockRect ? Math.round(lockRect.top) : null,
          lockBottom: lockRect ? Math.round(lockRect.bottom) : null,
          obligTop: obligRect ? Math.round(obligRect.top) : null,
          innerHeight: window.innerHeight,
          statFontSize: statStyle ? parseFloat(statStyle.fontSize) : 0,
          statVariant: statStyle?.fontVariantNumeric ?? '',
        };
      });
      expect(hierarchy.lockBottom!, `${vp.tag}: LockHint must appear ABOVE Nghĩa vụ bảo hành (18)`).toBeLessThanOrEqual(hierarchy.obligTop!);
      if (vp.w >= 1280) {
        expect(hierarchy.lockBottom!, `${vp.tag}: LockHint visible above fold without scrolling past 18 items`).toBeLessThanOrEqual(hierarchy.innerHeight);
      }
      expect(hierarchy.statFontSize, `${vp.tag}: stat font-size ~16px`).toBeGreaterThanOrEqual(15.5);
      expect(hierarchy.statVariant).toContain('tabular-nums');
      await assertDom(page, info, `c3-ro-complete-${vp.tag}`, vp.w);

      // 2. Read-only GET 200 with inventoryComplete: false -> distinguishes incomplete data from read-only LockHint!
      const fileInput = page.locator('input[data-scroll-focus-id="retention-file-input"]');
      await fileInput.fill(FILE_RO_INCOMPLETE);
      await page.getByRole('button', {name: 'Tra lưu giữ'}).click();
      await expect(page.getByRole('button', {name: /#e400/})).toBeVisible({timeout: 10000});
      await expect(page.getByText('Chưa đủ nguồn')).toBeVisible();
      await expect(page.getByText('Nguồn đối chiếu chưa hoàn chỉnh nên chưa thể xác nhận căn cứ lưu giữ.')).toBeVisible();
      await expect(page.getByText('Xác nhận căn cứ lưu giữ đang khóa')).toBeVisible();
      await expect(page.getByText('Xem xét sau 15/01/2029 10:30')).toBeVisible();
      await expect(page.getByRole('button', {name: /Xác nhận căn cứ lưu giữ/i})).toHaveCount(0);
      await assertDom(page, info, `c3-ro-incomplete-${vp.tag}`, vp.w);

      // 3. Click disclosure "Các lượt đánh giá lưu giữ" -> observe scroll/focus + read-only LockHint + 0 write buttons
      const evalSummary = page.locator('details.reportDisclosure summary', {hasText: 'Các lượt đánh giá lưu giữ'});
      await evalSummary.scrollIntoViewIfNeeded();
      const yBeforeDisc = await page.evaluate(() => Math.round(window.scrollY));
      await evalSummary.click();
      await expect(page.getByText('Đánh giá lưu giữ tệp đang khóa')).toBeVisible({timeout: 5000});
      await expect(page.getByRole('button', {name: /Đánh giá tệp đã chọn/i})).toHaveCount(0);
      const afterDisc = await page.evaluate(() => ({
        y: Math.round(window.scrollY),
        activeTag: document.activeElement?.tagName ?? '',
        activeText: document.activeElement?.textContent?.trim() ?? '',
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
      }));
      expect(Math.abs(afterDisc.y - yBeforeDisc), `${vp.tag}: disclosure click does not jump scroll`).toBeLessThanOrEqual(12);
      expect(afterDisc.activeTag).toBe('SUMMARY');
      expect(afterDisc.activeText).toContain('Các lượt đánh giá lưu giữ');
      expect(afterDisc.overflowX).toBeLessThanOrEqual(1);
      await assertDom(page, info, `c3-disclosure-${vp.tag}`, vp.w);

      expect(writeRequests, `${vp.tag}: 0 write requests in read-only mode`).toEqual([]);
      const unexpected = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
      expect(unexpected, `${vp.tag}: unexpected errors`).toEqual([]);
    });
  }
});
