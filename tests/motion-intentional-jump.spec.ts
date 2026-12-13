import {expect, test, type Page, type TestInfo} from '@playwright/test';
import {checkDom, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const PROJECT_ID = '72f84201-c001-4000-8000-000000000001';

async function openAgendaReady(page: Page) {
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}`);
  await expect(page.locator('.agendaPriorityCard', {hasText: 'Cần duyệt'})).toBeVisible({timeout: 15000});
  await expect(page.locator('main .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});
}

async function readAgendaMetrics(page: Page) {
  return page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('.supAccountBar');
    const headerBottom = header ? Math.ceil(header.getBoundingClientRect().bottom) : 0;
    const heading = [...document.querySelectorAll<HTMLElement>('aside [tabindex="-1"]')]
      .find(el => el.textContent?.includes('Cần duyệt')) ?? null;
    const hRect = heading?.getBoundingClientRect();
    const active = document.activeElement as HTMLElement | null;
    const aRect = active?.getBoundingClientRect();
    return {
      y: Math.round(window.scrollY),
      maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      headerBottom,
      innerHeight: window.innerHeight,
      headingTop: hRect ? Math.round(hRect.top) : null,
      headingBottom: hRect ? Math.round(hRect.bottom) : null,
      headingFocused: Boolean(heading && document.activeElement === heading),
      activeTag: active?.tagName ?? '',
      activeText: active?.textContent?.trim() ?? '',
      activeHref: active?.getAttribute?.('href') ?? '',
      activeTop: aRect ? Math.round(aRect.top) : null,
      activeBottom: aRect ? Math.round(aRect.bottom) : null,
      hash: location.hash,
    };
  });
}

async function startFrameSampler(page: Page) {
  await page.evaluate(() => {
    const samples: Array<{t: number; y: number; focused: boolean}> = [];
    const t0 = performance.now();
    (window as unknown as Record<string, unknown>).__rgJumpFrames = samples;
    (window as unknown as Record<string, unknown>).__rgJumpStop = false;
    const tick = () => {
      const heading = [...document.querySelectorAll<HTMLElement>('aside [tabindex="-1"]')]
        .find(el => el.textContent?.includes('Cần duyệt')) ?? null;
      samples.push({
        t: Math.round(performance.now() - t0),
        y: Math.round(window.scrollY),
        focused: Boolean(heading && document.activeElement === heading),
      });
      if (!(window as unknown as Record<string, unknown>).__rgJumpStop) {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });
}

async function stopFrameSampler(page: Page) {
  return page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__rgJumpStop = true;
    return ((window as unknown as Record<string, unknown>).__rgJumpFrames as Array<{t: number; y: number; focused: boolean}>) ?? [];
  });
}

async function runAgendaJumpMatrix(
  page: Page,
  info: TestInfo,
  tag: string,
  reducedMotion: 'no-preference' | 'reduce',
) {
  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);
  await openAgendaReady(page);

  const trigger = page.locator('.agendaPriorityCard', {hasText: 'Cần duyệt'});

  // 1. Target & first action ALREADY clearly visible at y=0 -> focus preventScroll, ZERO scroll
  await page.evaluate(() => window.scrollTo(0, 0));
  const beforeVisible = await readAgendaMetrics(page);
  await startFrameSampler(page);
  await trigger.click();
  await page.waitForTimeout(160);
  const visibleFrames = await stopFrameSampler(page);
  const afterVisible = await readAgendaMetrics(page);

  expect(afterVisible.headingFocused).toBe(true);
  expect(afterVisible.y).toBe(beforeVisible.y);
  expect(afterVisible.hash).toBe(beforeVisible.hash);
  expect(visibleFrames.every(f => f.y === beforeVisible.y)).toBe(true);

  // Real Tab key -> moves to first visible enabled action in "Cần duyệt", fully below header
  await page.keyboard.press('Tab');
  const afterVisibleTab = await readAgendaMetrics(page);
  expect(afterVisibleTab.activeTag).toBe('A');
  expect(afterVisibleTab.activeTop!).toBeGreaterThanOrEqual(afterVisibleTab.headerBottom);
  expect(afterVisibleTab.activeBottom!).toBeLessThanOrEqual(afterVisibleTab.innerHeight);
  await checkDom(page, info, `agenda-jump-visible-${tag}`);

  // 2. Target OBSCURED above header (scrolled down past heading) -> intentional scroll to headerBottom + 16px
  const scrolledY = Math.min(beforeVisible.maxScroll, Math.max(420, (beforeVisible.headingTop ?? 400) + 120));
  await page.evaluate(y => window.scrollTo(0, y), scrolledY);
  await page.waitForTimeout(60);
  const beforeObscured = await readAgendaMetrics(page);
  expect(beforeObscured.headingTop!).toBeLessThan(beforeObscured.headerBottom + 16);

  await startFrameSampler(page);
  await trigger.evaluate(el => (el as HTMLButtonElement).click());
  await expect.poll(async () => (await readAgendaMetrics(page)).headingFocused, {timeout: 3000}).toBe(true);
  await page.waitForTimeout(80);
  const obscuredFrames = await stopFrameSampler(page);
  const afterObscured = await readAgendaMetrics(page);

  expect(afterObscured.hash).toBe(beforeObscured.hash);
  expect(afterObscured.headingFocused).toBe(true);
  // Placed cleanly below headerBottom + 16px (or clamped near bottom while still visible below header)
  const expectedSafeTop = afterObscured.headerBottom + 16;
  if (afterObscured.y < afterObscured.maxScroll && afterObscured.y > 0) {
    expect(Math.abs(afterObscured.headingTop! - expectedSafeTop)).toBeLessThanOrEqual(3);
  } else {
    expect(afterObscured.headingTop!).toBeGreaterThanOrEqual(afterObscured.headerBottom + 14);
  }

  // Verify motion mode: distinct intermediate scroll values in no-preference vs instant in reduce
  const uniqueYs = [...new Set(obscuredFrames.map(f => f.y))];
  if (reducedMotion === 'reduce') {
    expect(uniqueYs.length).toBeLessThanOrEqual(2);
  } else if (Math.abs(beforeObscured.y - afterObscured.y) > 40) {
    expect(uniqueYs.length).toBeGreaterThanOrEqual(3);
  }

  // Real Tab key after intentional scroll -> first action is visible below headerBottom
  await page.keyboard.press('Tab');
  const afterObscuredTab = await readAgendaMetrics(page);
  expect(afterObscuredTab.activeTag).toBe('A');
  expect(afterObscuredTab.activeTop!).toBeGreaterThanOrEqual(afterObscuredTab.headerBottom);
  expect(afterObscuredTab.activeBottom!).toBeLessThanOrEqual(afterObscuredTab.innerHeight);
  await checkDom(page, info, `agenda-jump-scrolled-${tag}`);

  // 3. Re-click rapidly + user cancellations (wheel, scroll key, touchstart, route leave) in no-preference
  if (reducedMotion === 'no-preference' && beforeVisible.maxScroll >= 300) {
    // Re-click: double trigger quickly -> settles cleanly on heading without error
    await page.evaluate(y => window.scrollTo(0, y), beforeVisible.maxScroll);
    await trigger.evaluate(el => (el as HTMLButtonElement).click());
    await page.waitForTimeout(35);
    await trigger.evaluate(el => (el as HTMLButtonElement).click());
    await expect.poll(async () => (await readAgendaMetrics(page)).headingFocused, {timeout: 3000}).toBe(true);

    // Early Tab before settle (~30ms into scroll): cancels jump and keeps Tab's focus without heading stealing it back
    await page.evaluate(y => window.scrollTo(0, y), beforeVisible.maxScroll);
    await trigger.evaluate(el => {
      (el as HTMLButtonElement).focus({preventScroll: true});
      (el as HTMLButtonElement).click();
    });
    await page.waitForTimeout(30);
    await page.keyboard.press('Tab');
    const rightAfterEarlyTab = await readAgendaMetrics(page);
    expect(rightAfterEarlyTab.headingFocused).toBe(false);
    await page.waitForTimeout(380);
    const afterEarlyTabSettle = await readAgendaMetrics(page);
    expect(afterEarlyTabSettle.headingFocused).toBe(false);
    expect(afterEarlyTabSettle.activeTag).toBe(rightAfterEarlyTab.activeTag);
    expect(afterEarlyTabSettle.activeText).toBe(rightAfterEarlyTab.activeText);

    // Wheel cancel: no late focus after wheel interrupts jump
    await page.evaluate(y => {
      window.scrollTo(0, y);
      (document.activeElement as HTMLElement | null)?.blur?.();
    }, beforeVisible.maxScroll);
    await trigger.evaluate(el => (el as HTMLButtonElement).click());
    await page.waitForTimeout(30);
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, 80);
    await page.waitForTimeout(360);
    expect((await readAgendaMetrics(page)).headingFocused).toBe(false);

    // Scroll key cancel (ArrowDown)
    await page.evaluate(y => {
      window.scrollTo(0, y);
      (document.activeElement as HTMLElement | null)?.blur?.();
    }, beforeVisible.maxScroll);
    await trigger.evaluate(el => (el as HTMLButtonElement).click());
    await page.waitForTimeout(30);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(360);
    expect((await readAgendaMetrics(page)).headingFocused).toBe(false);

    // Touch cancel (touchstart)
    await page.evaluate(y => {
      window.scrollTo(0, y);
      (document.activeElement as HTMLElement | null)?.blur?.();
    }, beforeVisible.maxScroll);
    await trigger.evaluate(el => (el as HTMLButtonElement).click());
    await page.waitForTimeout(30);
    await page.evaluate(() => window.dispatchEvent(new Event('touchstart')));
    await page.waitForTimeout(360);
    expect((await readAgendaMetrics(page)).headingFocused).toBe(false);

    // Route change / unmount cancel
    await page.evaluate(y => window.scrollTo(0, y), beforeVisible.maxScroll);
    await trigger.evaluate(el => (el as HTMLButtonElement).click());
    await page.waitForTimeout(30);
    await page.locator('.supRail a.supWordmark').click();
    await expect(page).toHaveURL(/#\/dashboard/);
    await page.waitForTimeout(360);
    const dashState = await page.evaluate(() => ({
      y: window.scrollY,
      activeTag: document.activeElement?.tagName ?? '',
    }));
    expect(dashState.y).toBe(0);
    expect(dashState.activeTag).toBe('H1');
  }

  const unexpectedErrors = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
  expect(unexpectedErrors, 'unexpected console/page/network errors').toEqual([]);
}

test.describe('Task 2.2a [Docker] — Agenda Cần duyệt intentional jump', () => {
  test('1280x800 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runAgendaJumpMatrix(page, info, '1280-normal', 'no-preference');
  });

  test('1280x800 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runAgendaJumpMatrix(page, info, '1280-reduce', 'reduce');
  });

  test('1440x900 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runAgendaJumpMatrix(page, info, '1440-normal', 'no-preference');
  });

  test('1440x900 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runAgendaJumpMatrix(page, info, '1440-reduce', 'reduce');
  });
});

async function runReportsComparisonMatrix(
  page: Page,
  info: TestInfo,
  tag: string,
  reducedMotion: 'no-preference' | 'reduce',
) {
  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);

  // Navigate to Reports with period 01/11/2026 - 31/12/2026 (matches Codex baseline)
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?from=2026-11-01&to=2026-12-31`);
  const kpiBtn = page.getByRole('button', {name: /Đối chiếu Hạng mục sửa chữa/i});
  await expect(kpiBtn).toBeVisible({timeout: 15000});
  await expect(page.locator('main .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});

  const entryIdBefore = await page.evaluate(() => history.state?.__rgEntryId ?? null);
  expect(entryIdBefore).toBeTruthy();

  // Helper to sample frames from BEFORE pointerdown/click
  const startReportSampler = () => page.evaluate(() => {
    const samples: Array<{t: number; y: number; top: number | null; focused: boolean}> = [];
    const t0 = performance.now();
    (window as unknown as Record<string, unknown>).__rgRepFrames = samples;
    (window as unknown as Record<string, unknown>).__rgRepStop = false;
    const tick = () => {
      const h2 = document.querySelector<HTMLElement>('#report-comparison h2');
      const rect = h2?.getBoundingClientRect();
      samples.push({
        t: Math.round(performance.now() - t0),
        y: Math.round(window.scrollY),
        top: rect ? Math.round(rect.top) : null,
        focused: Boolean(h2 && document.activeElement === h2),
      });
      if (!(window as unknown as Record<string, unknown>).__rgRepStop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const stopReportSampler = () => page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__rgRepStop = true;
    return ((window as unknown as Record<string, unknown>).__rgRepFrames as Array<{t: number; y: number; top: number | null; focused: boolean}>) ?? [];
  });

  // 1. First viewport (y=0): click KPI -> stays y=0, largestFrameDelta=0, H2 focused, real Tab visible
  await page.evaluate(() => window.scrollTo(0, 0));
  await startReportSampler();
  await kpiBtn.click();
  await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
  await expect.poll(async () => page.evaluate(() => document.activeElement === document.querySelector('#report-comparison h2')), {timeout: 3000}).toBe(true);
  await page.waitForTimeout(80);
  const firstFrames = await stopReportSampler();
  const firstMaxDelta = firstFrames.reduce((m, f, i) => i === 0 ? 0 : Math.max(m, Math.abs(f.y - firstFrames[i - 1].y)), 0);
  expect(firstMaxDelta).toBe(0);

  await page.keyboard.press('Tab');
  const afterFirstTab = await page.evaluate(() => {
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    const active = document.activeElement as HTMLElement | null;
    const r = active?.getBoundingClientRect();
    return {
      headerBottom,
      innerHeight: window.innerHeight,
      activeTop: r ? Math.round(r.top) : null,
      activeBottom: r ? Math.round(r.bottom) : null,
      entryId: history.state?.__rgEntryId ?? null,
      hash: location.hash,
      minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
    };
  });
  expect(afterFirstTab.activeTop!).toBeGreaterThanOrEqual(afterFirstTab.headerBottom);
  expect(afterFirstTab.activeBottom!).toBeLessThanOrEqual(afterFirstTab.innerHeight);
  expect(afterFirstTab.entryId).toBe(entryIdBefore);
  expect(afterFirstTab.hash).toContain('tab=comparison');
  expect(afterFirstTab.hash).toContain('metric=repairItemsByStatus');
  expect(afterFirstTab.hash).toContain('from=2026-11-01');
  expect(afterFirstTab.hash).toContain('to=2026-12-31');
  expect(afterFirstTab.minHeight).toBe('');
  await checkDom(page, info, `reports-comparison-y0-${tag}`);

  function analyzeSteps(frames: Array<{t: number; y: number; top: number | null; focused: boolean}>) {
    let maxDelta = 0;
    let maxNormalDelta = 0;
    let commitDelta = 0;
    const hitches: Array<{dt: number; dy: number; yFrom: number; yTo: number}> = [];
    for (let i = 1; i < frames.length; i++) {
      const dt = frames[i].t - frames[i - 1].t;
      const dy = Math.abs(frames[i].y - frames[i - 1].y);
      if (dy > maxDelta) maxDelta = dy;
      // Measure ALL automatic frames including dt > 45ms (do not drop slow frames!)
      if (dy > maxNormalDelta) maxNormalDelta = dy;
      if (dt > 45 && dy > 0) {
        hitches.push({dt, dy, yFrom: frames[i - 1].y, yTo: frames[i].y});
      }
      if (frames[i - 1].top === null && frames[i].top !== null) {
        commitDelta = Math.max(commitDelta, dy);
      }
    }
    return {maxDelta, maxNormalDelta, commitDelta, hitches};
  }

  // 2. Mid-page (y=330 on Summary): KPI Hạng mục sửa chữa (1-row short panel) ->
  // normal holds briefly while loading then smoothly settles to naturalMaxScroll (<= 120px/frame) with minHeight='';
  // reduce performs at most 1 placement with minHeight=''.
  await page.getByRole('tab', {name: 'Tổng hợp'}).click();
  await expect(kpiBtn).toBeVisible();
  const maxSummaryScroll = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight));
  const midY = Math.min(330, maxSummaryScroll);
  await page.evaluate(y => window.scrollTo(0, y), midY);
  await page.waitForTimeout(60);

  await startReportSampler();
  await kpiBtn.click();
  await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
  await expect.poll(async () => page.evaluate(() => document.activeElement === document.querySelector('#report-comparison h2')), {timeout: 3000}).toBe(true);
  await expect(page.locator('#report-comparison .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});
  await expect.poll(async () => page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? ''), {timeout: 3000}).toBe('');
  await page.waitForTimeout(80);
  const midFrames = await stopReportSampler();

  const midStats = analyzeSteps(midFrames);
  const midUniqueYs = [...new Set(midFrames.map(f => f.y))];
  if (reducedMotion === 'no-preference') {
    expect(midStats.maxNormalDelta, `mid-page normal frame step > 120px: ${JSON.stringify(midFrames.map(f => f.y))}`).toBeLessThanOrEqual(120);
    expect(midStats.commitDelta, `mid-page commit collapse > 120px`).toBeLessThanOrEqual(120);
  } else {
    expect(midUniqueYs.length).toBeLessThanOrEqual(2);
  }

  const settledMid = await page.evaluate(() => {
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    const h2 = document.querySelector<HTMLElement>('#report-comparison h2');
    const r = h2?.getBoundingClientRect();
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    return {
      headerBottom,
      innerHeight: window.innerHeight,
      y: Math.round(window.scrollY),
      maxScroll: Math.round(maxScroll),
      top: r ? Math.round(r.top) : null,
      bottom: r ? Math.round(r.bottom) : null,
      focused: Boolean(h2 && document.activeElement === h2),
      minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
      entryId: history.state?.__rgEntryId ?? null,
      hash: location.hash,
    };
  });
  expect(settledMid.focused).toBe(true);
  expect(settledMid.minHeight).toBe('');
  expect(settledMid.y).toBeLessThanOrEqual(settledMid.maxScroll + 1);
  expect(settledMid.top!).toBeGreaterThanOrEqual(settledMid.headerBottom);
  expect(settledMid.bottom!).toBeLessThanOrEqual(settledMid.innerHeight);
  expect(settledMid.entryId).toBe(entryIdBefore);

  // Real Tab key -> first visible enabled control (Chỉ số select) below headerBottom
  await page.keyboard.press('Tab');
  const afterMidTab = await page.evaluate(() => {
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    const active = document.activeElement as HTMLElement | null;
    const r = active?.getBoundingClientRect();
    return {
      headerBottom,
      innerHeight: window.innerHeight,
      activeTop: r ? Math.round(r.top) : null,
      activeBottom: r ? Math.round(r.bottom) : null,
    };
  });
  expect(afterMidTab.activeTop!).toBeGreaterThanOrEqual(afterMidTab.headerBottom);
  expect(afterMidTab.activeBottom!).toBeLessThanOrEqual(afterMidTab.innerHeight);
  await checkDom(page, info, `reports-comparison-mid-${tag}`);

  // 3. Consecutive tab chain with .reportTabs cleanly visible below sticky header (real hit-test click):
  // Must NEVER drop y->0 on any step, and Tệp đã xuất must NOT expose extra blank scroll space below viewport!
  await page.getByRole('tab', {name: 'Tổng hợp'}).click();
  await expect(kpiBtn).toBeVisible();
  const tabY = await page.evaluate(() => {
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 64);
    const tabs = document.querySelector<HTMLElement>('.reportTabs');
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const tabsDocTop = tabs ? Math.floor(window.scrollY + tabs.getBoundingClientRect().top) : 238;
    const maxVisibleTabY = Math.max(0, tabsDocTop - headerBottom - 8);
    return Math.min(238, maxVisibleTabY, maxScroll);
  });
  await page.evaluate(y => window.scrollTo(0, y), tabY);
  await page.waitForTimeout(60);

  const clickTabHitTest = async (label: string) => {
    const hit = await page.evaluate((tabLabel) => {
      const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 64);
      const btn = [...document.querySelectorAll<HTMLElement>('.reportTabs [role="tab"]')]
        .find(el => (el.textContent ?? '').includes(tabLabel));
      const r = btn?.getBoundingClientRect();
      if (!btn || !r) return null;
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const topEl = document.elementFromPoint(cx, cy);
      return {
        cx,
        cy,
        top: Math.round(r.top),
        headerBottom,
        hitOk: Boolean(topEl && (topEl === btn || btn.contains(topEl))),
      };
    }, label);
    expect(hit, `Tab ${label} must exist and be visible below sticky header`).not.toBeNull();
    expect(hit!.top, `Tab ${label} top >= headerBottom`).toBeGreaterThanOrEqual(hit!.headerBottom);
    expect(hit!.hitOk, `Tab ${label} hit-testable at (${hit!.cx}, ${hit!.cy})`).toBe(true);
    await page.evaluate(() => {
      const win = window as unknown as Record<string, unknown>;
      win.__rgTabPointerDownY = null;
      window.addEventListener('pointerdown', () => {
        win.__rgTabPointerDownY = Math.round(window.scrollY);
      }, {capture: true, once: true});
    });
    await page.mouse.click(hit!.cx, hit!.cy);
    return page.evaluate(() => (window as unknown as Record<string, unknown>).__rgTabPointerDownY as number | null);
  };

  // 3a. Tổng hợp -> Tệp đã xuất via real hit-test click
  await startReportSampler();
  const expPointerDownY = await clickTabHitTest('Tệp đã xuất');
  await page.waitForTimeout(220);
  const expFrames = await stopReportSampler();
  const expMaxDelta = expFrames.reduce((m, f, i) => i === 0 ? 0 : Math.max(m, Math.abs(f.y - expFrames[i - 1].y)), 0);
  const expState = await page.evaluate(() => ({
    y: Math.round(window.scrollY),
    maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
    activeText: document.activeElement?.textContent?.trim() ?? '',
  }));
  expect(expPointerDownY).not.toBeNull();
  expect(Math.abs((expPointerDownY ?? 0) - tabY)).toBeLessThanOrEqual(4);
  expect(expMaxDelta).toBeLessThanOrEqual(4);
  expect(Math.abs(expState.y - tabY)).toBeLessThanOrEqual(4);
  expect(expState.activeText).toContain('Tệp đã xuất');
  // Zero extra 44px blank scroll below viewport!
  expect(expState.maxScroll - expState.y).toBeLessThanOrEqual(2);
  await checkDom(page, info, `reports-direct-exports-${tag}`);

  // 3b. Tệp đã xuất -> Tổng hợp (2nd consecutive tab swap while height is held): must NOT drop y->0!
  await startReportSampler();
  const backSumPointerDownY = await clickTabHitTest('Tổng hợp');
  await expect(kpiBtn).toBeVisible();
  await page.waitForTimeout(220);
  const backSumFrames = await stopReportSampler();
  const backSumMaxDelta = backSumFrames.reduce((m, f, i) => i === 0 ? 0 : Math.max(m, Math.abs(f.y - backSumFrames[i - 1].y)), 0);
  const backSumState = await page.evaluate(() => ({
    y: Math.round(window.scrollY),
    activeText: document.activeElement?.textContent?.trim() ?? '',
    minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
  }));
  expect(backSumPointerDownY).not.toBeNull();
  expect(Math.abs((backSumPointerDownY ?? 0) - tabY)).toBeLessThanOrEqual(4);
  expect(backSumMaxDelta, `exports->summary ys: ${JSON.stringify(backSumFrames.map(f => f.y))}`).toBeLessThanOrEqual(4);
  expect(Math.abs(backSumState.y - tabY)).toBeLessThanOrEqual(4);
  expect(backSumState.activeText).toContain('Tổng hợp');
  expect(backSumState.minHeight).toBe('');

  // 3c. Tổng hợp -> Tệp đã xuất -> Đối chiếu via real hit-test click
  await clickTabHitTest('Tệp đã xuất');
  await page.waitForTimeout(160);
  await startReportSampler();
  const expToCompPointerDownY = await clickTabHitTest('Đối chiếu');
  await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
  await page.waitForTimeout(300);
  const expToCompFrames = await stopReportSampler();
  const expToCompMaxDelta = expToCompFrames.reduce((m, f, i) => i === 0 ? 0 : Math.max(m, Math.abs(f.y - expToCompFrames[i - 1].y)), 0);
  const expToCompState = await page.evaluate(() => ({
    y: Math.round(window.scrollY),
    activeText: document.activeElement?.textContent?.trim() ?? '',
  }));
  expect(expToCompPointerDownY).not.toBeNull();
  expect(Math.abs((expToCompPointerDownY ?? 0) - tabY)).toBeLessThanOrEqual(4);
  expect(expToCompMaxDelta, `exports->comparison ys: ${JSON.stringify(expToCompFrames.map(f => f.y))}`).toBeLessThanOrEqual(4);
  expect(Math.abs(expToCompState.y - tabY)).toBeLessThanOrEqual(4);
  expect(expToCompState.activeText).toContain('Đối chiếu');
  await checkDom(page, info, `reports-direct-comp-${tag}`);

  // Helper to click a specific secondary metric's "Đối chiếu" button via real trusted mouse click
  async function runDeepMetricClick(
    cardHeading: RegExp,
    slug: string,
    opts: {expectZeroMaxScroll?: boolean; delayMs?: number; forceError?: boolean; capture?: boolean} = {},
  ) {
    await page.getByRole('tab', {name: 'Tổng hợp'}).click();
    await expect(kpiBtn).toBeVisible();
    const card = page.locator('.reportSecCard').filter({has: page.locator('h3', {hasText: cardHeading})}).first();
    const btn = card.locator('button.reportTextBtn', {hasText: 'Đối chiếu'});
    await btn.scrollIntoViewIfNeeded();
    await expect(btn).toBeVisible({timeout: 10000});
    await page.waitForTimeout(80);

    let routeHandler: ((route: import('@playwright/test').Route) => Promise<void>) | null = null;
    if (opts.delayMs || opts.forceError) {
      routeHandler = async route => {
        if (opts.delayMs) await new Promise(r => setTimeout(r, opts.delayMs));
        if (opts.forceError) {
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Tạm thời gián đoạn'})});
          return;
        }
        await route.continue();
      };
      await page.route('**/reports/items**', routeHandler);
    }

    try {
      await startReportSampler();
      await btn.click();
      await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
      await expect.poll(async () => page.evaluate(() => document.activeElement === document.querySelector('#report-comparison h2')), {timeout: 3000}).toBe(true);
      await expect(page.locator('#report-comparison .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});
      // Wait for any post-load short-panel smooth settle + minHeight release
      await expect.poll(async () => page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? ''), {timeout: 3000}).toBe('');
      await page.waitForTimeout(80);
      const frames = await stopReportSampler();

      const uniqueYs = [...new Set(frames.map(f => f.y))];
      const stats = analyzeSteps(frames);
      const offscreenH2 = frames.filter(f => f.top !== null && f.top < 0);
      const after = await page.evaluate(() => {
        const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
        const h2 = document.querySelector<HTMLElement>('#report-comparison h2');
        const r = h2?.getBoundingClientRect();
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        return {
          headerBottom,
          innerHeight: window.innerHeight,
          y: Math.round(window.scrollY),
          maxScroll: Math.round(maxScroll),
          top: r ? Math.round(r.top) : null,
          bottom: r ? Math.round(r.bottom) : null,
          focused: Boolean(h2 && document.activeElement === h2),
          minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
        };
      });

      expect(offscreenH2, `${slug}: H2 offscreen above viewport: ${JSON.stringify(offscreenH2)}`).toEqual([]);
      expect(after.focused, `${slug}: H2 focused`).toBe(true);
      expect(after.minHeight, `${slug}: minHeight must be cleared after settle`).toBe('');
      expect(after.y, `${slug}: scrollY must be within natural maxScroll (${after.maxScroll})`).toBeLessThanOrEqual(after.maxScroll + 1);
      if (opts.expectZeroMaxScroll) {
        expect(after.maxScroll, `${slug}: short panel natural maxScroll`).toBe(0);
        expect(after.y, `${slug}: short panel settled y`).toBe(0);
      }
      expect(after.top!, `${slug}: H2 below header`).toBeGreaterThanOrEqual(after.headerBottom + 14);
      expect(after.bottom!, `${slug}: H2 inside viewport`).toBeLessThanOrEqual(after.innerHeight);

      if (reducedMotion === 'no-preference') {
        expect(uniqueYs.length, `${slug}: normal should animate`).toBeGreaterThanOrEqual(4);
        expect(stats.maxNormalDelta, `${slug}: normal frame step > 120px (hitches=${JSON.stringify(stats.hitches)}, ys=${JSON.stringify(frames.map(f => f.y))})`).toBeLessThanOrEqual(120);
        expect(stats.commitDelta, `${slug}: commit-time collapse > 120px`).toBeLessThanOrEqual(120);
      } else {
        expect(uniqueYs.length, `${slug}: reduce single placement`).toBeLessThanOrEqual(2);
      }

      await page.keyboard.press('Tab');
      const tabPos = await page.evaluate(() => {
        const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
        const r = (document.activeElement as HTMLElement | null)?.getBoundingClientRect();
        return {headerBottom, innerHeight: window.innerHeight, top: r ? Math.round(r.top) : null, bottom: r ? Math.round(r.bottom) : null};
      });
      expect(tabPos.top!, `${slug}: Tab target below header`).toBeGreaterThanOrEqual(tabPos.headerBottom);
      expect(tabPos.bottom!, `${slug}: Tab target inside viewport`).toBeLessThanOrEqual(tabPos.innerHeight);

      if (opts.capture) {
        await checkDom(page, info, `reports-deep-${slug}-${tag}`);
      }
    } finally {
      if (routeHandler) {
        await page.unroute('**/reports/items**', routeHandler);
      }
    }
  }

  // 4a. Deep trusted clicks across long, medium-short, short (naturalMaxScroll=0), slow-network, and error metrics
  await runDeepMetricClick(/Khiếm khuyết theo đoạn/i, 'long', {capture: true});
  await runDeepMetricClick(/Dung lượng nguồn đã xác minh/i, 'medium', {capture: true});
  await runDeepMetricClick(/Kết quả kiểm tra dữ liệu/i, 'short-validation', {expectZeroMaxScroll: true, capture: true});
  await runDeepMetricClick(/Hồ sơ phản ánh/i, 'short-slow', {expectZeroMaxScroll: true, delayMs: 380});
  await runDeepMetricClick(/Hồ sơ phản ánh/i, 'short-error', {expectZeroMaxScroll: true, delayMs: 120, forceError: true});

  // 4b. Real trusted deep click + immediate wheel & early Tab (no-preference): stays on Summary, URL unchanged, no 917px jump
  const deepBtn = page.locator('button.reportTextBtn', {hasText: 'Đối chiếu'}).last();
  if (reducedMotion === 'no-preference') {
    // Wheel cancel during Phase 1
    await page.getByRole('tab', {name: 'Tổng hợp'}).click();
    await expect(kpiBtn).toBeVisible();
    await deepBtn.scrollIntoViewIfNeeded();
    await page.waitForTimeout(80);
    const hashBeforeWheel = await page.evaluate(() => location.hash);
    await deepBtn.click();
    await page.waitForTimeout(30);
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(420);
    const wheelState = await page.evaluate(() => ({
      summarySelected: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim() ?? '',
      comparisonVisible: Boolean(document.getElementById('report-comparison')),
      hash: location.hash,
    }));
    expect(wheelState.summarySelected).toContain('Tổng hợp');
    expect(wheelState.comparisonVisible).toBe(false);
    expect(wheelState.hash).toBe(hashBeforeWheel);
    await checkDom(page, info, `reports-deep-wheel-${tag}`);

    // Early Tab cancel during Phase 1
    await deepBtn.scrollIntoViewIfNeeded();
    await page.waitForTimeout(80);
    const hashBeforeTab = await page.evaluate(() => location.hash);
    await startReportSampler();
    await deepBtn.click();
    await page.waitForTimeout(30);
    await page.keyboard.press('Tab');
    const rightAfterTab = await page.evaluate(() => document.activeElement?.tagName ?? '');
    await page.waitForTimeout(420);
    const tabFrames = await stopReportSampler();
    const tabStats = analyzeSteps(tabFrames);
    const tabState = await page.evaluate(() => ({
      summarySelected: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim() ?? '',
      comparisonVisible: Boolean(document.getElementById('report-comparison')),
      activeTag: document.activeElement?.tagName ?? '',
      hash: location.hash,
    }));
    expect(tabState.summarySelected).toContain('Tổng hợp');
    expect(tabState.comparisonVisible).toBe(false);
    expect(tabState.hash).toBe(hashBeforeTab);
    expect(tabState.activeTag).toBe(rightAfterTab);
    expect(tabStats.maxNormalDelta, `early Tab normal step > 120px (hitches=${JSON.stringify(tabStats.hitches)})`).toBeLessThanOrEqual(120);
    await checkDom(page, info, `reports-deep-tab-${tag}`);

    // 4c-1. Slight-scroll (y=8px) click on "Phạm vi khảo sát cơ sở" must NOT leave minHeight stuck
    await page.getByRole('tab', {name: 'Tổng hợp'}).click();
    await expect(kpiBtn).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 8));
    await page.waitForTimeout(60);
    const baselineBtn = page.locator('.reportSecCard')
      .filter({has: page.locator('h3', {hasText: /Phạm vi khảo sát cơ sở/i})})
      .first()
      .locator('button.reportTextBtn', {hasText: 'Đối chiếu'});
    await expect(baselineBtn).toBeVisible();
    await baselineBtn.click();
    await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
    await expect(page.locator('#report-comparison .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});
    await expect.poll(async () => page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? ''), {timeout: 3000}).toBe('');
    const baselineAfter = await page.evaluate(() => ({
      y: Math.round(window.scrollY),
      maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
    }));
    expect(baselineAfter.minHeight).toBe('');
    expect(baselineAfter.y).toBeLessThanOrEqual(baselineAfter.maxScroll + 1);

    // 4c-2. Slow GET items on "Hồ sơ phản ánh" -> Tab AND wheel during settle shrink must NOT leave blank space or steal focus
    for (const interruptKind of ['tab', 'wheel'] as const) {
      await page.getByRole('tab', {name: 'Tổng hợp'}).click();
      await expect(kpiBtn).toBeVisible();
      const casesBtn = page.locator('.reportSecCard')
        .filter({has: page.locator('h3', {hasText: /Hồ sơ phản ánh/i})})
        .first()
        .locator('button.reportTextBtn', {hasText: 'Đối chiếu'});
      await casesBtn.scrollIntoViewIfNeeded();
      await page.waitForTimeout(80);
      const slowRoute = async (route: import('@playwright/test').Route) => {
        await new Promise(r => setTimeout(r, 320));
        await route.continue();
      };
      await page.route('**/reports/items**', slowRoute);
      try {
        await startReportSampler();
        await casesBtn.click();
        await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
        await expect(page.locator('#report-comparison .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});
        // Interrupt mid-shrink!
        await page.waitForTimeout(40);
        let focusBeforeWait = '';
        if (interruptKind === 'tab') {
          await page.keyboard.press('Tab');
          focusBeforeWait = await page.evaluate(() => document.activeElement?.tagName ?? '');
        } else {
          await page.mouse.move(640, 400);
          await page.mouse.wheel(0, 120);
        }
        await expect.poll(async () => page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? ''), {timeout: 3000}).toBe('');
        await page.waitForTimeout(80);
        const intFrames = await stopReportSampler();
        const intStats = analyzeSteps(intFrames);
        const intAfter = await page.evaluate(() => ({
          y: Math.round(window.scrollY),
          maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
          minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
          activeTag: document.activeElement?.tagName ?? '',
        }));
        expect(intAfter.minHeight, `settle-${interruptKind}: minHeight cleared`).toBe('');
        expect(intAfter.maxScroll, `settle-${interruptKind}: zero blank tail`).toBe(0);
        expect(intAfter.y, `settle-${interruptKind}: settled y=0`).toBe(0);
        expect(intStats.maxNormalDelta, `settle-${interruptKind}: normal step <= 120px`).toBeLessThanOrEqual(120);
        if (interruptKind === 'tab') {
          expect(intAfter.activeTag).toBe(focusBeforeWait);
          await checkDom(page, info, `reports-deep-settle-tab-${tag}`);
        }
      } finally {
        await page.unroute('**/reports/items**', slowRoute);
      }
    }

    // 4c-3. Slow GET items on "Hồ sơ phản ánh" -> switch Chỉ số via keyboard to "Khiếm khuyết trong dự án" mid-load ->
    // URL & focus follow new metric, and minHeight cleans up to '' & y=0 once new metric loads!
    await page.getByRole('tab', {name: 'Tổng hợp'}).click();
    await expect(kpiBtn).toBeVisible();
    const casesBtn2 = page.locator('.reportSecCard')
      .filter({has: page.locator('h3', {hasText: /Hồ sơ phản ánh/i})})
      .first()
      .locator('button.reportTextBtn', {hasText: 'Đối chiếu'});
    await casesBtn2.scrollIntoViewIfNeeded();
    await page.waitForTimeout(80);
    const slowCasesRoute = async (route: import('@playwright/test').Route) => {
      if (route.request().url().includes('metric=casesByStatus')) {
        await new Promise(r => setTimeout(r, 600));
      }
      await route.continue();
    };
    await page.route('**/reports/items**', slowCasesRoute);
    try {
      await startReportSampler();
      await casesBtn2.click();
      await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
      await expect.poll(async () => page.evaluate(() => document.activeElement === document.querySelector('#report-comparison h2')), {timeout: 3000}).toBe(true);
      // While casesByStatus is still loading, Tab to select and switch to projectDistinctDefects
      await page.keyboard.press('Tab');
      const metricSelect = page.getByLabel('Chỉ số');
      await expect(metricSelect).toBeFocused();
      await metricSelect.selectOption('projectDistinctDefects');
      await expect(page.locator('#report-comparison .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});
      await expect.poll(async () => page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? ''), {timeout: 3000}).toBe('');
      await page.waitForTimeout(80);
      const swapFrames = await stopReportSampler();
      const swapStats = analyzeSteps(swapFrames);
      const swapAfter = await page.evaluate(() => ({
        y: Math.round(window.scrollY),
        maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
        minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
        hash: location.hash,
        activeTag: document.activeElement?.tagName ?? '',
      }));
      expect(swapAfter.hash).toContain('metric=projectDistinctDefects');
      expect(swapAfter.activeTag).toBe('SELECT');
      expect(swapAfter.minHeight).toBe('');
      expect(swapAfter.maxScroll).toBe(0);
      expect(swapAfter.y).toBe(0);
      expect(swapStats.maxNormalDelta, `mid-load metric swap normal step <= 120px`).toBeLessThanOrEqual(120);
      await checkDom(page, info, `reports-deep-swap-metric-${tag}`);
    } finally {
      await page.unroute('**/reports/items**', slowCasesRoute);
    }
  }

  // Scrolling back to top releases temporary minHeight cleanly
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(60);
  expect(await page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '')).toBe('');

  // F5 preserves period, metric, and comparison tab
  await page.getByRole('tab', {name: 'Đối chiếu'}).click();
  await page.reload();
  await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 15000});
  expect(page.url()).toContain('tab=comparison');
  expect(page.url()).toMatch(/metric=(repairItemsByStatus|segmentRelatedDefects|verifiedSources|validationMetrics|casesByStatus|projectDistinctDefects)/);
  expect(page.url()).toContain('from=2026-11-01');
  expect(page.url()).toContain('to=2026-12-31');

  const unexpectedErrors = errors.filter(e =>
    !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e)
    && !/^503 \/api\/v1\/projects\/[^/]+\/reports\/items/.test(e),
  );
  expect(unexpectedErrors, 'unexpected console/page/network errors').toEqual([]);
}

test.describe('Task 2.2b [Docker] — Operations Báo cáo đối chiếu (01/11–31/12/2026)', () => {
  test('1280x800 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runReportsComparisonMatrix(page, info, '1280-normal', 'no-preference');
  });

  test('1280x800 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runReportsComparisonMatrix(page, info, '1280-reduce', 'reduce');
  });

  test('1440x900 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runReportsComparisonMatrix(page, info, '1440-normal', 'no-preference');
  });

  test('1440x900 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runReportsComparisonMatrix(page, info, '1440-reduce', 'reduce');
  });
});

async function runReportsBackRestoreMatrix(
  page: Page,
  info: TestInfo,
  tag: string,
) {
  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);

  // 1. [Docker real data] 13-row long panel (segmentRelatedDefects): wheel y=221 -> click Mở Nhật ký -> wait .activityPage -> Back
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=comparison&metric=segmentRelatedDefects&from=2026-11-01&to=2026-12-31`);
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  const activityLink = page.locator('#report-comparison a[data-scroll-focus="true"]');
  await expect(activityLink).toBeVisible({timeout: 10000});

  const longMaxScroll = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight));
  expect(longMaxScroll).toBeGreaterThan(100);
  const targetScrollY = Math.min(221, longMaxScroll);
  await page.evaluate(y => window.scrollTo(0, y), targetScrollY);
  await page.waitForTimeout(100);

  const beforeLong = await page.evaluate(() => {
    const anchor = document.querySelector<HTMLElement>('[data-scroll-anchor="report-comparison"]');
    return {
      y: Math.round(window.scrollY),
      anchorTop: anchor ? Math.round(anchor.getBoundingClientRect().top) : null,
      hash: location.hash,
    };
  });

  await activityLink.click();
  await expect(page.locator('.activityPage')).toBeVisible({timeout: 15000});
  await page.goBack();
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-scroll-focus') ?? ''), {timeout: 3000}).toBe('true');

  const afterLong = await page.evaluate(() => {
    const anchor = document.querySelector<HTMLElement>('[data-scroll-anchor="report-comparison"]');
    const active = document.activeElement as HTMLElement | null;
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    const activeRect = active?.getBoundingClientRect();
    return {
      y: Math.round(window.scrollY),
      anchorTop: anchor ? Math.round(anchor.getBoundingClientRect().top) : null,
      hash: location.hash,
      minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
      activeTag: active?.tagName ?? '',
      activeText: active?.textContent?.trim() ?? '',
      activeTop: activeRect ? Math.round(activeRect.top) : null,
      headerBottom,
    };
  });
  expect(Math.abs((afterLong.anchorTop ?? 0) - (beforeLong.anchorTop ?? 0)), `long Back |Δtop| <= 8px: before=${JSON.stringify(beforeLong)} after=${JSON.stringify(afterLong)}`).toBeLessThanOrEqual(8);
  expect(afterLong.minHeight).toBe('');
  expect(afterLong.hash).toBe(beforeLong.hash);
  expect(afterLong.activeTag).toBe('A');
  expect(afterLong.activeText).toContain('Mở Nhật ký');
  expect(afterLong.activeTop!).toBeGreaterThanOrEqual(afterLong.headerBottom);
  await checkDom(page, info, `reports-back-long-${tag}`);

  // 2. [Docker real data] 1-row short panel (repairItemsByStatus, naturalMaxScroll=0): click Mở Nhật ký -> wait .activityPage -> Back
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=comparison&metric=repairItemsByStatus&from=2026-11-01&to=2026-12-31`);
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await expect(activityLink).toBeVisible({timeout: 10000});
  const beforeShortHash = await page.evaluate(() => location.hash);
  await activityLink.click();
  await expect(page.locator('.activityPage')).toBeVisible({timeout: 15000});
  await page.goBack();
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-scroll-focus') ?? ''), {timeout: 3000}).toBe('true');
  const afterShort = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    const activeRect = active?.getBoundingClientRect();
    return {
      y: Math.round(window.scrollY),
      maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
      hash: location.hash,
      activeTag: active?.tagName ?? '',
      activeTop: activeRect ? Math.round(activeRect.top) : null,
      headerBottom,
    };
  });
  expect(afterShort.maxScroll).toBe(0);
  expect(afterShort.y).toBe(0);
  expect(afterShort.minHeight).toBe('');
  expect(afterShort.hash).toBe(beforeShortHash);
  expect(afterShort.activeTag).toBe('A');
  expect(afterShort.activeTop!).toBeGreaterThanOrEqual(afterShort.headerBottom);

  // 3. [Fixture: back-data-shrinks] 13-row panel at y=221 -> click Mở Nhật ký -> wait .activityPage ->
  // Back with GET items delayed 800ms returning EMPTY (maxScroll=0): must clamp to y=0 & focus link promptly (NOT BODY, NO spacer!)
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=comparison&metric=segmentRelatedDefects&from=2026-11-01&to=2026-12-31`);
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await page.evaluate(y => window.scrollTo(0, y), targetScrollY);
  await page.waitForTimeout(100);
  await activityLink.click();
  await expect(page.locator('.activityPage')).toBeVisible({timeout: 15000});

  const shrinkRoute = async (route: import('@playwright/test').Route) => {
    await new Promise(r => setTimeout(r, 800));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        metric: 'segmentRelatedDefects',
        items: [],
        availability: {status: 'AVAILABLE', reasonCodes: []},
      }),
    });
  };
  await page.route('**/reports/items**', shrinkRoute);
  try {
    await page.goBack();
    await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
    // Must focus link promptly (well within 1s, NOT looping rAF for 20s and leaving focus on BODY!)
    await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-scroll-focus') ?? ''), {timeout: 1500}).toBe('true');
    const afterShrink = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
      const activeRect = active?.getBoundingClientRect();
      return {
        y: Math.round(window.scrollY),
        maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
        minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
        activeTag: active?.tagName ?? '',
        activeText: active?.textContent?.trim() ?? '',
        activeTop: activeRect ? Math.round(activeRect.top) : null,
        headerBottom,
      };
    });
    expect(afterShrink.maxScroll).toBe(0);
    expect(afterShrink.y).toBe(0);
    expect(afterShrink.minHeight).toBe('');
    expect(afterShrink.activeTag).toBe('A');
    expect(afterShrink.activeText).toContain('Mở Nhật ký');
    expect(afterShrink.activeTop!).toBeGreaterThanOrEqual(afterShrink.headerBottom);
    await checkDom(page, info, `reports-back-shrink-${tag}`);
  } finally {
    await page.unroute('**/reports/items**', shrinkRoute);
  }

  // 4. [Fixture: user takes control during 800ms Back wait] Tab/focus on Chỉ số select while waiting -> restore yields control!
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=comparison&metric=segmentRelatedDefects&from=2026-11-01&to=2026-12-31`);
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await page.evaluate(y => window.scrollTo(0, y), targetScrollY);
  await page.waitForTimeout(100);
  await activityLink.click();
  await expect(page.locator('.activityPage')).toBeVisible({timeout: 15000});

  const slowBackRoute = async (route: import('@playwright/test').Route) => {
    await new Promise(r => setTimeout(r, 800));
    await route.continue();
  };
  await page.route('**/reports/items**', slowBackRoute);
  try {
    await page.goBack();
    const metricSelect = page.getByLabel('Chỉ số');
    await expect(metricSelect).toBeVisible({timeout: 10000});
    // User takes control by focusing/interacting with Chỉ số select while GET items is still pending
    await metricSelect.focus();
    await expect(metricSelect).toBeFocused();
    await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
    await page.waitForTimeout(160);
    const afterUserControl = await page.evaluate(() => ({
      activeTag: document.activeElement?.tagName ?? '',
      activeLabel: document.activeElement?.getAttribute('aria-label') ?? '',
    }));
    expect(afterUserControl.activeTag).toBe('SELECT');
    expect(afterUserControl.activeLabel).toBe('Chỉ số');
  } finally {
    await page.unroute('**/reports/items**', slowBackRoute);
  }

  const unexpectedErrors = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
  expect(unexpectedErrors, 'unexpected console/page/network errors').toEqual([]);
}

test.describe('Task 2.2b-2 [Docker+Fixture] — Báo cáo Đối chiếu ↔ Nhật ký Back restore', () => {
  test('1280x800 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runReportsBackRestoreMatrix(page, info, '1280-normal');
  });

  test('1280x800 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runReportsBackRestoreMatrix(page, info, '1280-reduce');
  });

  test('1440x900 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runReportsBackRestoreMatrix(page, info, '1440-normal');
  });

  test('1440x900 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runReportsBackRestoreMatrix(page, info, '1440-reduce');
  });
});

async function runReportsKeyboardAndCancelMatrix(
  page: Page,
  info: TestInfo,
  tag: string,
  reducedMotion: 'no-preference' | 'reduce',
) {
  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);

  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?from=2026-11-01&to=2026-12-31`);
  const kpiBtn = page.getByRole('button', {name: /Đối chiếu Hạng mục sửa chữa/i});
  await expect(kpiBtn).toBeVisible({timeout: 15000});
  await expect(page.locator('main .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});

  const startSampler = () => page.evaluate(() => {
    const samples: Array<{t: number; y: number; top: number | null; mark?: string}> = [];
    const t0 = performance.now();
    (window as unknown as Record<string, unknown>).__rgKbFrames = samples;
    (window as unknown as Record<string, unknown>).__rgKbStop = false;
    const tick = () => {
      const h2 = document.querySelector<HTMLElement>('#report-comparison h2');
      const rect = h2?.getBoundingClientRect();
      samples.push({
        t: Math.round(performance.now() - t0),
        y: Math.round(window.scrollY),
        top: rect ? Math.round(rect.top) : null,
      });
      if (!(window as unknown as Record<string, unknown>).__rgKbStop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const markSampler = (label: string) => page.evaluate(m => {
    const samples = (window as unknown as Record<string, unknown>).__rgKbFrames as Array<{t: number; y: number; top: number | null; mark?: string}> | undefined;
    if (samples?.length) samples[samples.length - 1].mark = m;
  }, label);
  const stopSampler = () => page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__rgKbStop = true;
    return ((window as unknown as Record<string, unknown>).__rgKbFrames as Array<{t: number; y: number; top: number | null; mark?: string}>) ?? [];
  });

  function analyzeFrames(frames: Array<{t: number; y: number; top: number | null; mark?: string}>) {
    let maxNormalDelta = 0;
    let commitDelta = 0;
    const hitches: Array<{dt: number; dy: number}> = [];
    for (let i = 1; i < frames.length; i++) {
      const dt = frames[i].t - frames[i - 1].t;
      const dy = Math.abs(frames[i].y - frames[i - 1].y);
      // Measure ALL automatic frames including dt > 45ms (do not drop slow frames!)
      if (dy > maxNormalDelta) maxNormalDelta = dy;
      if (dt > 45 && dy > 0) {
        hitches.push({dt, dy});
      }
      if (frames[i - 1].top === null && frames[i].top !== null) {
        commitDelta = Math.max(commitDelta, dy);
      }
    }
    return {maxNormalDelta, commitDelta, hitches};
  }

  const readActiveControl = () => page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    return {
      tag: el?.tagName ?? '',
      role: el?.getAttribute('role') ?? '',
      ariaLabel: el?.getAttribute('aria-label') ?? '',
      text: (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
      top: r ? Math.round(r.top) : null,
      bottom: r ? Math.round(r.bottom) : null,
      headerBottom,
      innerHeight: window.innerHeight,
    };
  });

  // 1. Real Enter on deep long metric (Khiếm khuyết theo đoạn) & real Space on deep short metric (Kết quả kiểm tra dữ liệu)
  async function runKeyboardActivation(
    headingRe: RegExp,
    expectedMetric: string,
    key: 'Enter' | 'Space',
    slug: string,
    expectZeroMaxScroll: boolean,
  ) {
    await page.getByRole('tab', {name: 'Tổng hợp'}).click();
    await expect(kpiBtn).toBeVisible();
    const btn = page.locator('.reportSecCard')
      .filter({has: page.locator('h3', {hasText: headingRe})})
      .first()
      .locator('button.reportTextBtn', {hasText: 'Đối chiếu'});
    await btn.scrollIntoViewIfNeeded();
    await expect(btn).toBeVisible({timeout: 10000});
    await btn.focus();
    await expect(btn).toBeFocused();
    await page.waitForTimeout(60);

    await startSampler();
    await page.keyboard.press(key);
    await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
    await expect.poll(async () => page.evaluate(() => document.activeElement === document.querySelector('#report-comparison h2')), {timeout: 3000}).toBe(true);
    await expect(page.locator('#report-comparison .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});
    await expect.poll(async () => page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? ''), {timeout: 3000}).toBe('');
    await page.waitForTimeout(80);
    const frames = await stopSampler();

    const uniqueYs = [...new Set(frames.map(f => f.y))];
    const stats = analyzeFrames(frames);
    const offscreenH2 = frames.filter(f => f.top !== null && f.top < 0);
    const settled = await page.evaluate(() => {
      const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
      const h2 = document.querySelector<HTMLElement>('#report-comparison h2');
      const r = h2?.getBoundingClientRect();
      return {
        headerBottom,
        innerHeight: window.innerHeight,
        y: Math.round(window.scrollY),
        maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
        top: r ? Math.round(r.top) : null,
        bottom: r ? Math.round(r.bottom) : null,
        minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
        hash: location.hash,
      };
    });

    expect(offscreenH2, `${slug}: H2 offscreen`).toEqual([]);
    expect(settled.minHeight, `${slug}: minHeight cleared`).toBe('');
    expect(settled.y, `${slug}: y within natural maxScroll`).toBeLessThanOrEqual(settled.maxScroll + 1);
    if (expectZeroMaxScroll) {
      expect(settled.maxScroll, `${slug}: short maxScroll=0`).toBe(0);
      expect(settled.y, `${slug}: short y=0`).toBe(0);
    }
    expect(settled.top!, `${slug}: H2 below header`).toBeGreaterThanOrEqual(settled.headerBottom + 14);
    expect(settled.bottom!, `${slug}: H2 inside viewport`).toBeLessThanOrEqual(settled.innerHeight);
    expect(settled.hash).toContain('tab=comparison');
    expect(settled.hash).toContain(`metric=${expectedMetric}`);
    expect(settled.hash).toContain('from=2026-11-01');
    expect(settled.hash).toContain('to=2026-12-31');

    if (reducedMotion === 'no-preference') {
      expect(uniqueYs.length, `${slug}: normal animates`).toBeGreaterThanOrEqual(4);
      expect(stats.maxNormalDelta, `${slug}: maxNormalDelta <= 120`).toBeLessThanOrEqual(120);
      expect(stats.commitDelta, `${slug}: commitDelta <= 120`).toBeLessThanOrEqual(120);
    } else {
      expect(uniqueYs.length, `${slug}: reduce no tween`).toBeLessThanOrEqual(2);
    }

    // Real Tab must land on the exact named control: <select aria-label="Chỉ số">
    await page.keyboard.press('Tab');
    const tabCtrl = await readActiveControl();
    expect(tabCtrl.tag, `${slug}: Tab lands on SELECT`).toBe('SELECT');
    expect(tabCtrl.ariaLabel, `${slug}: Tab lands on Chỉ số`).toBe('Chỉ số');
    expect(tabCtrl.top!).toBeGreaterThanOrEqual(tabCtrl.headerBottom);
    expect(tabCtrl.bottom!).toBeLessThanOrEqual(tabCtrl.innerHeight);

    console.log(`[2.2b-3A][${tag}][${slug}] key=${key} y=${settled.y}/${settled.maxScroll} uniqueYs=${uniqueYs.length} maxNormal=${stats.maxNormalDelta} commit=${stats.commitDelta} tabFocus=${tabCtrl.tag}[${tabCtrl.ariaLabel}] hash=${settled.hash}`);
    await checkDom(page, info, `reports-kb-${slug}-${tag}`);
  }

  await runKeyboardActivation(/Khiếm khuyết theo đoạn/i, 'segmentRelatedDefects', 'Enter', 'enter-long', false);
  await runKeyboardActivation(/Kết quả kiểm tra dữ liệu/i, 'validationMetrics', 'Space', 'space-short', true);

  // 2. Real-scroll-signal synchronized Tab (early >= 10px) & Shift+Tab (mid-flight >= 120px) cancel in no-preference ONLY
  // (In reduced-motion there is no tween to cancel; do NOT manufacture artificial motion.)
  if (reducedMotion === 'no-preference') {
    async function runPhase1KeyCancel(
      cancelKey: 'Tab' | 'Shift+Tab',
      minScrollDeltaPx: number,
      slug: string,
    ) {
      await page.getByRole('tab', {name: 'Tổng hợp'}).click();
      await expect(kpiBtn).toBeVisible();
      const deepBtn = page.locator('.reportSecCard')
        .filter({has: page.locator('h3', {hasText: /Khiếm khuyết theo đoạn/i})})
        .first()
        .locator('button.reportTextBtn', {hasText: 'Đối chiếu'});
      await deepBtn.scrollIntoViewIfNeeded();
      await expect(deepBtn).toBeVisible({timeout: 10000});
      await deepBtn.focus();
      await expect(deepBtn).toBeFocused();
      await page.waitForTimeout(60);

      const before = await page.evaluate(() => ({
        y: Math.round(window.scrollY),
        hash: location.hash,
      }));

      await startSampler();
      await page.keyboard.press('Enter');
      // Synchronize on real scroll movement instead of hardcoded sleep!
      await page.waitForFunction(
        ({startY, threshold}) => Math.abs(window.scrollY - startY) >= threshold,
        {startY: before.y, threshold: minScrollDeltaPx},
        {timeout: 2000},
      );
      await markSampler('before-cancel-key');
      await page.keyboard.press(cancelKey);
      await markSampler('after-cancel-key');

      const landedCtrl = await readActiveControl();
      await page.waitForTimeout(420);
      const frames = await stopSampler();

      const afterCtrl = await readActiveControl();
      const afterState = await page.evaluate(() => ({
        y: Math.round(window.scrollY),
        summarySelected: document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim() ?? '',
        comparisonVisible: Boolean(document.getElementById('report-comparison')),
        hash: location.hash,
        minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
      }));

      const cancelIdx = frames.findIndex(f => f.mark === 'after-cancel-key');
      expect(cancelIdx, `${slug}: cancel marker present`).toBeGreaterThanOrEqual(0);
      // Separate 1 native browser focus-scroll (up to 2 frames after Tab/Shift+Tab) from any continuing tween
      const nativeScrollDelta = cancelIdx > 0 && cancelIdx + 2 < frames.length
        ? Math.abs(frames[cancelIdx + 2].y - frames[cancelIdx].y)
        : 0;
      const postCancelFrames = frames.slice(cancelIdx + 3);
      const postCancelMaxDelta = postCancelFrames.reduce((m, f, i) => i === 0 ? 0 : Math.max(m, Math.abs(f.y - postCancelFrames[i - 1].y)), 0);
      const postCancelTotalDrift = postCancelFrames.length >= 2
        ? Math.abs(postCancelFrames[postCancelFrames.length - 1].y - postCancelFrames[0].y)
        : 0;

      expect(afterState.summarySelected, `${slug}: stays on Tổng hợp`).toContain('Tổng hợp');
      expect(afterState.comparisonVisible, `${slug}: comparison not opened`).toBe(false);
      expect(afterState.hash, `${slug}: URL unchanged`).toBe(before.hash);
      expect(afterState.minHeight, `${slug}: no minHeight`).toBe('');
      expect(afterCtrl.tag, `${slug}: focus tag preserved`).toBe(landedCtrl.tag);
      expect(afterCtrl.ariaLabel || afterCtrl.text, `${slug}: focus control name preserved`).toBe(landedCtrl.ariaLabel || landedCtrl.text);
      expect(postCancelMaxDelta, `${slug}: no tween continuing after cancel (ys=${JSON.stringify(postCancelFrames.map(f => f.y))})`).toBeLessThanOrEqual(2);
      expect(postCancelTotalDrift, `${slug}: zero drift after cancel`).toBeLessThanOrEqual(2);

      console.log(`[2.2b-3A][${tag}][${slug}] key=${cancelKey} startY=${before.y} endY=${afterState.y} nativeScroll=${nativeScrollDelta} postCancelDrift=${postCancelTotalDrift} focus=${afterCtrl.tag}[${afterCtrl.ariaLabel || afterCtrl.text}] hash=${afterState.hash}`);
      await checkDom(page, info, `reports-kb-${slug}-${tag}`);
    }

    await runPhase1KeyCancel('Tab', 10, 'cancel-early-tab');
    await runPhase1KeyCancel('Shift+Tab', 120, 'cancel-mid-shifttab');
  }

  const unexpectedErrors = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
  expect(unexpectedErrors, 'unexpected console/page/network errors').toEqual([]);
}

test.describe('Task 2.2b-3A [Docker] — Bàn phím Enter/Space & hủy Tab/Shift+Tab Đối chiếu', () => {
  test('1280x800 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runReportsKeyboardAndCancelMatrix(page, info, '1280-normal', 'no-preference');
  });

  test('1280x800 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runReportsKeyboardAndCancelMatrix(page, info, '1280-reduce', 'reduce');
  });

  test('1440x900 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runReportsKeyboardAndCancelMatrix(page, info, '1440-normal', 'no-preference');
  });

  test('1440x900 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runReportsKeyboardAndCancelMatrix(page, info, '1440-reduce', 'reduce');
  });
});

async function runReportsBackErrorAndForwardMatrix(
  page: Page,
  info: TestInfo,
  tag: string,
) {
  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);

  const readActiveControl = () => page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    return {
      tag: el?.tagName ?? '',
      ariaLabel: el?.getAttribute('aria-label') ?? '',
      text: (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
      scrollFocus: el?.getAttribute('data-scroll-focus') ?? '',
      top: r ? Math.round(r.top) : null,
      bottom: r ? Math.round(r.bottom) : null,
      headerBottom,
    };
  });

  const assertActivityFilter = async (label: string) => {
    await expect(page.locator('.activityPage')).toBeVisible({timeout: 15000});
    const banner = page.getByTestId('activity-report-context');
    await expect(banner).toBeVisible({timeout: 10000});
    const bannerText = (await banner.textContent()) ?? '';
    const hash = await page.evaluate(() => location.hash);
    expect(hash, `${label}: activity URL metric`).toContain('metric=segmentRelatedDefects');
    expect(hash, `${label}: activity URL from`).toContain('from=2026-11-01');
    expect(hash, `${label}: activity URL to`).toContain('to=2026-12-31');
    expect(bannerText, `${label}: activity banner date from`).toContain('01/11/2026');
    expect(bannerText, `${label}: activity banner date to`).toContain('31/12/2026');
    return {hash, bannerText: bannerText.replace(/\s+/g, ' ').trim()};
  };

  // 1. [Docker real data] Đối chiếu (13 rows, y=221) -> Mở Nhật ký (check URL & UI filters) -> Back -> Forward (re-check filters)
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=comparison&metric=segmentRelatedDefects&from=2026-11-01&to=2026-12-31`);
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  const activityLink = page.locator('#report-comparison a[data-scroll-focus="true"]');
  await expect(activityLink).toBeVisible({timeout: 10000});
  const longMaxScroll = await page.evaluate(() => Math.max(0, document.documentElement.scrollHeight - window.innerHeight));
  const targetScrollY = Math.min(221, longMaxScroll);
  await page.evaluate(y => window.scrollTo(0, y), targetScrollY);
  await page.waitForTimeout(80);
  const beforeDocker = await page.evaluate(() => ({
    anchorTop: Math.round(document.querySelector<HTMLElement>('[data-scroll-anchor="report-comparison"]')?.getBoundingClientRect().top ?? 0),
    hash: location.hash,
  }));

  await activityLink.click();
  const actFirst = await assertActivityFilter('docker-open-activity');

  await page.goBack();
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-scroll-focus') ?? ''), {timeout: 3000}).toBe('true');
  const afterDockerBack = await page.evaluate(() => ({
    y: Math.round(window.scrollY),
    anchorTop: Math.round(document.querySelector<HTMLElement>('[data-scroll-anchor="report-comparison"]')?.getBoundingClientRect().top ?? 0),
    minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
    hash: location.hash,
  }));
  const backCtrl = await readActiveControl();
  expect(Math.abs(afterDockerBack.anchorTop - beforeDocker.anchorTop)).toBeLessThanOrEqual(8);
  expect(afterDockerBack.minHeight).toBe('');
  expect(afterDockerBack.hash).toBe(beforeDocker.hash);
  expect(backCtrl.tag).toBe('A');
  expect(backCtrl.text).toContain('Mở Nhật ký');

  await page.goForward();
  const actForward = await assertActivityFilter('docker-forward-activity');
  await checkDom(page, info, `reports-back-forward-${tag}`);
  console.log(`[2.2b-3B][${tag}][docker-back-forward] dTop=${Math.abs(afterDockerBack.anchorTop - beforeDocker.anchorTop)} backFocus=${backCtrl.tag}[${backCtrl.text}] forwardHash=${actForward.hash} banner="${actFirst.bannerText.slice(0, 60)}"`);

  // 2. [Fixture 1] Back with GET /reports/items delayed 800ms + REAL Tab press while waiting -> user keeps focus!
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=comparison&metric=segmentRelatedDefects&from=2026-11-01&to=2026-12-31`);
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await page.evaluate(y => window.scrollTo(0, y), targetScrollY);
  await page.waitForTimeout(80);
  const beforeSlowHash = await page.evaluate(() => location.hash);
  await activityLink.click();
  await assertActivityFilter('fixture-slow-open-activity');

  const slowRoute = async (route: import('@playwright/test').Route) => {
    await new Promise(r => setTimeout(r, 800));
    await route.continue();
  };
  await page.route('**/reports/items**', slowRoute);
  try {
    await page.goBack();
    await expect(page.locator('#report-comparison')).toBeVisible({timeout: 10000});
    // Press real Tab while GET items is still held (data-route-ready="false")
    await page.keyboard.press('Tab');
    const landedOnTab = await readActiveControl();
    expect(landedOnTab.tag, 'real Tab during 800ms hold must land on a focusable control').not.toBe('BODY');
    await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
    await page.waitForTimeout(160);
    const afterSlowTab = await readActiveControl();
    const afterSlowState = await page.evaluate(() => ({
      y: Math.round(window.scrollY),
      minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
      hash: location.hash,
    }));
    expect(afterSlowTab.tag).toBe(landedOnTab.tag);
    expect(afterSlowTab.ariaLabel || afterSlowTab.text).toBe(landedOnTab.ariaLabel || landedOnTab.text);
    expect(afterSlowState.minHeight).toBe('');
    expect(afterSlowState.hash).toBe(beforeSlowHash);
    await checkDom(page, info, `reports-back-slow-tab-${tag}`);
    console.log(`[2.2b-3B][${tag}][fixture-slow-tab] y=${afterSlowState.y} focus=${afterSlowTab.tag}[${afterSlowTab.ariaLabel || afterSlowTab.text}] hash=${afterSlowState.hash}`);
  } finally {
    await page.unroute('**/reports/items**', slowRoute);
  }

  // 3. [Fixture 2] Back with GET /reports/items HTTP 503 -> clamp y=0, minHeight='', Vietnamese error, focus link, Forward keeps filters
  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?tab=comparison&metric=segmentRelatedDefects&from=2026-11-01&to=2026-12-31`);
  await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await page.evaluate(y => window.scrollTo(0, y), targetScrollY);
  await page.waitForTimeout(80);
  const before503Hash = await page.evaluate(() => location.hash);
  await activityLink.click();
  await assertActivityFilter('fixture-503-open-activity');

  const error503Route = async (route: import('@playwright/test').Route) => {
    await new Promise(r => setTimeout(r, 250));
    await route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({message: 'Hệ thống đang bận, vui lòng thử lại sau.'}),
    });
  };
  await page.route('**/reports/items**', error503Route);
  try {
    await page.goBack();
    await expect(page.locator('.supReports[data-route-ready="true"]')).toBeVisible({timeout: 15000});
    await expect.poll(async () => page.evaluate(() => document.activeElement?.getAttribute('data-scroll-focus') ?? ''), {timeout: 2000}).toBe('true');

    const alertEl = page.locator('#report-comparison [role="alert"]').first();
    await expect(alertEl).toBeVisible({timeout: 5000});
    const alertText = ((await alertEl.textContent()) ?? '').replace(/\s+/g, ' ').trim();
    expect(alertText.length).toBeGreaterThan(5);
    expect(alertText).not.toMatch(/\b(503|HTTP|Internal Server Error)\b/i);
    expect(alertText).not.toMatch(/[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}/i);

    const after503 = await page.evaluate(() => ({
      y: Math.round(window.scrollY),
      maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      minHeight: document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? '',
      hash: location.hash,
    }));
    const errCtrl = await readActiveControl();
    expect(after503.maxScroll).toBe(0);
    expect(after503.y).toBe(0);
    expect(after503.minHeight).toBe('');
    expect(after503.hash).toBe(before503Hash);
    expect(errCtrl.tag).toBe('A');
    expect(errCtrl.text).toContain('Mở Nhật ký');
    expect(errCtrl.top!).toBeGreaterThanOrEqual(errCtrl.headerBottom);
    await checkDom(page, info, `reports-back-503-${tag}`);
    console.log(`[2.2b-3B][${tag}][fixture-503] y=${after503.y}/${after503.maxScroll} focus=${errCtrl.tag}[${errCtrl.text}] alert="${alertText}" hash=${after503.hash}`);

    // Forward from 503 Back returns to ActivityLog with report filters intact
    await page.goForward();
    await assertActivityFilter('fixture-503-forward-activity');
  } finally {
    await page.unroute('**/reports/items**', error503Route);
  }

  const unexpectedErrors = errors.filter(e =>
    !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e)
    && !/^503 \/api\/v1\/projects\/[^/]+\/reports\/items/.test(e),
  );
  expect(unexpectedErrors, 'unexpected console/page/network errors').toEqual([]);
}

test.describe('Task 2.2b-3B [Docker+Fixture] — Back trì hoãn Tab, Back 503 & Forward Nhật ký', () => {
  test('1280x800 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runReportsBackErrorAndForwardMatrix(page, info, '1280-normal');
  });

  test('1280x800 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runReportsBackErrorAndForwardMatrix(page, info, '1280-reduce');
  });

  test('1440x900 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runReportsBackErrorAndForwardMatrix(page, info, '1440-normal');
  });

  test('1440x900 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runReportsBackErrorAndForwardMatrix(page, info, '1440-reduce');
  });
});

async function runCasesCompareFixtureMatrix(
  page: Page,
  info: TestInfo,
  tag: string,
  reducedMotion: 'no-preference' | 'reduce',
  candidateDelayMs: number,
) {
  // Valid RFC 4122 hex UUID v4 fixtures matching BE API contract
  const CASE_ID = 'c0000001-0001-4000-8000-000000000001';
  const REPORT_ID = 'a0000001-0001-4000-8000-000000000001';
  const EVIDENCE_ID_1 = 'e0000001-0001-4000-8000-000000000001';
  const EVIDENCE_ID_2 = 'e0000002-0002-4000-8000-000000000002';
  const EVIDENCE_ID_3 = 'e0000003-0003-4000-8000-000000000003';
  const EVIDENCE_ID_4 = 'e0000004-0004-4000-8000-000000000004';
  const ROUTE_VERSION_ID = 'b0000001-0001-4000-8000-000000000001';
  const ROAD_SECTION_ID = 'd0000001-0001-4000-8000-000000000001';

  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);

  await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: CASE_ID,
        projectId: PROJECT_ID,
        status: 'OPEN',
        version: 'v1',
        createdAt: '2026-12-01T08:00:00Z',
        reportIds: [REPORT_ID],
        defectIds: [],
      }),
    });
  });
  await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/reports`, async route => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [{
          caseId: CASE_ID,
          reportId: REPORT_ID,
          description: 'Mặt đường nứt rạn tại đoạn Km1+200 cần đối chiếu nguồn bằng chứng thực địa.',
          receivedAt: '2026-12-01T08:15:00Z',
          reporterDisplayName: 'Người dân hiện trường',
          originalEvidence: [
            {
              evidenceId: EVIDENCE_ID_1,
              contentPath: `/api/v1/cases/${CASE_ID}/reports/${REPORT_ID}/evidence/${EVIDENCE_ID_1}/content`,
              capturedAt: '2026-12-01T08:10:00Z',
              locationSource: 'EXIF',
              location: {latitude: 10.7626, longitude: 106.6601, accuracyMeters: 4},
            },
            {
              evidenceId: EVIDENCE_ID_2,
              contentPath: `/api/v1/cases/${CASE_ID}/reports/${REPORT_ID}/evidence/${EVIDENCE_ID_2}/content`,
              capturedAt: '2026-12-01T08:12:00Z',
              locationSource: 'EXIF',
              location: {latitude: 10.7631, longitude: 106.6608, accuracyMeters: 5},
            },
            {
              evidenceId: EVIDENCE_ID_3,
              contentPath: `/api/v1/cases/${CASE_ID}/reports/${REPORT_ID}/evidence/${EVIDENCE_ID_3}/content`,
              capturedAt: '2026-12-01T08:13:00Z',
              locationSource: 'EXIF',
              location: {latitude: 10.7634, longitude: 106.6611, accuracyMeters: 5},
            },
            {
              evidenceId: EVIDENCE_ID_4,
              contentPath: `/api/v1/cases/${CASE_ID}/reports/${REPORT_ID}/evidence/${EVIDENCE_ID_4}/content`,
              capturedAt: '2026-12-01T08:14:00Z',
              locationSource: 'EXIF',
              location: {latitude: 10.7638, longitude: 106.6615, accuracyMeters: 4},
            },
          ],
          supplements: [],
        }],
      }),
    });
  });
  await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/routing-decisions`, async route => {
    await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
  });
  await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/routing-candidates`, async route => {
    const reqUrl = new URL(route.request().url());
    const evId = reqUrl.searchParams.get('evidenceId') ?? EVIDENCE_ID_1;
    if (candidateDelayMs > 0) await new Promise(r => setTimeout(r, candidateDelayMs));
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        source: {caseId: CASE_ID, caseVersion: 'v1', reportId: REPORT_ID, evidenceId: evId},
        evaluationVersion: 'eval-1',
        missingReasons: [],
        candidates: [{
          route: {
            routeVersionId: ROUTE_VERSION_ID,
            versionNo: 2,
            projectName: 'Duong Kenh Dong',
            roadSectionId: ROAD_SECTION_ID,
            roadSectionName: 'Đoạn Km1+000 – Km1+500',
          },
          distanceMeters: evId === EVIDENCE_ID_4 ? 9.2 : 6.4,
          responsibility: 'MATCHED',
          missingReasons: [],
        }],
      }),
    });
  });
  await page.route(url => url.pathname.includes('/evidence/') && url.pathname.endsWith('/content'), async route => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0sQAAAAASUVORK5CYII=', 'base64');
    await route.fulfill({status: 200, contentType: 'image/png', body: png});
  });

  await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/cases/${CASE_ID}`);
  const compareBtns = page.getByRole('button', {name: /Đối chiếu theo ảnh/i});
  await expect(compareBtns.first()).toBeVisible({timeout: 15000});
  await expect(compareBtns.nth(1)).toBeVisible({timeout: 15000});
  await expect(page.locator('#case-candidates-title')).toBeVisible({timeout: 15000});

  const startCaseSampler = () => page.evaluate(() => {
    const samples: Array<{t: number; y: number; top: number | null; mark?: string}> = [];
    const t0 = performance.now();
    (window as unknown as Record<string, unknown>).__rgCaseFrames = samples;
    (window as unknown as Record<string, unknown>).__rgCaseStop = false;
    const tick = () => {
      const h = document.getElementById('case-candidates-title');
      const r = h?.getBoundingClientRect();
      samples.push({
        t: Math.round(performance.now() - t0),
        y: Math.round(window.scrollY),
        top: r ? Math.round(r.top) : null,
      });
      if (!(window as unknown as Record<string, unknown>).__rgCaseStop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const markCaseSampler = (label: string) => page.evaluate(m => {
    const samples = (window as unknown as Record<string, unknown>).__rgCaseFrames as Array<{t: number; y: number; top: number | null; mark?: string}> | undefined;
    if (samples?.length) samples[samples.length - 1].mark = m;
  }, label);
  const stopCaseSampler = () => page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__rgCaseStop = true;
    return ((window as unknown as Record<string, unknown>).__rgCaseFrames as Array<{t: number; y: number; top: number | null; mark?: string}>) ?? [];
  });

  function analyzeCaseSteps(frames: Array<{t: number; y: number; top: number | null; mark?: string}>) {
    let maxNormalDelta = 0;
    let commitDelta = 0;
    for (let i = 1; i < frames.length; i++) {
      const dy = Math.abs(frames[i].y - frames[i - 1].y);
      // Measure ALL automatic frames including dt > 45ms (do not drop slow frames!)
      if (dy > maxNormalDelta) maxNormalDelta = dy;
      if (i <= 2 && dy > commitDelta) commitDelta = dy;
    }
    return {maxNormalDelta, commitDelta};
  }

  const readActiveControl = () => page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    return {
      tag: el?.tagName ?? '',
      id: el?.id ?? '',
      ariaLabel: el?.getAttribute('aria-label') ?? '',
      text: (el?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
      top: r ? Math.round(r.top) : null,
      bottom: r ? Math.round(r.bottom) : null,
      headerBottom,
      innerHeight: window.innerHeight,
    };
  });

  // 1. Offscreen target at y=0: click Photo 1 "Đối chiếu theo ảnh"
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(60);
  const beforeOffscreen = await page.evaluate(() => {
    const h = document.getElementById('case-candidates-title');
    return {
      y: Math.round(window.scrollY),
      top: h ? Math.round(h.getBoundingClientRect().top) : null,
      innerHeight: window.innerHeight,
      hash: location.hash,
    };
  });

  await startCaseSampler();
  await compareBtns.first().click();
  await expect.poll(async () => page.evaluate(() => document.activeElement?.id === 'case-candidates-title'), {timeout: 4000}).toBe(true);
  await page.waitForTimeout(100);
  const offFrames = await stopCaseSampler();

  const settledTopBeforeData = await page.evaluate(() => ({
    y: Math.round(window.scrollY),
    top: Math.round(document.getElementById('case-candidates-title')?.getBoundingClientRect().top ?? 0),
    mapHeight: Math.round(document.querySelector<HTMLElement>('.caseMapViewport')?.getBoundingClientRect().height ?? 0),
  }));

  // Wait for candidates API (0ms or 500ms) & lazy RouteMap to finish settling -> check zero CLS push!
  await expect(page.locator('.caseCandidate')).toBeVisible({timeout: 10000});
  await expect(page.locator('.caseMapViewport .routeMap')).toBeVisible({timeout: 10000});
  await page.waitForTimeout(120);

  const afterOffscreen = await page.evaluate(() => {
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    const h = document.getElementById('case-candidates-title');
    const r = h?.getBoundingClientRect();
    return {
      headerBottom,
      innerHeight: window.innerHeight,
      y: Math.round(window.scrollY),
      top: r ? Math.round(r.top) : null,
      bottom: r ? Math.round(r.bottom) : null,
      focused: Boolean(h && document.activeElement === h),
      hash: location.hash,
      mapHeight: Math.round(document.querySelector<HTMLElement>('.caseMapViewport')?.getBoundingClientRect().height ?? 0),
    };
  });

  const clsPush = Math.abs((afterOffscreen.top ?? 0) - settledTopBeforeData.top);
  expect(clsPush, `${tag}: lazy map/photo must not push layout after click (before=${settledTopBeforeData.top}, after=${afterOffscreen.top})`).toBeLessThanOrEqual(2);
  expect(afterOffscreen.hash).toBe(beforeOffscreen.hash);
  expect(afterOffscreen.focused).toBe(true);
  expect(afterOffscreen.top!).toBeGreaterThanOrEqual(afterOffscreen.headerBottom + 14);
  expect(afterOffscreen.bottom!).toBeLessThanOrEqual(afterOffscreen.innerHeight);

  const offUniqueYs = [...new Set(offFrames.map(f => f.y))];
  const offStats = analyzeCaseSteps(offFrames);
  const totalOffDelta = Math.abs(afterOffscreen.y - beforeOffscreen.y);
  if (totalOffDelta > 20) {
    if (reducedMotion === 'no-preference') {
      expect(offUniqueYs.length, `${tag}: normal should animate`).toBeGreaterThanOrEqual(3);
      expect(offStats.maxNormalDelta, `${tag}: normal step <= 120px`).toBeLessThanOrEqual(120);
      expect(offStats.commitDelta, `${tag}: commit step <= 120px`).toBeLessThanOrEqual(120);
    } else {
      expect(offUniqueYs.length, `${tag}: reduce no tween`).toBeLessThanOrEqual(2);
    }
  }

  // Real Tab from #case-candidates-title must land on exact named control: BUTTON[Sao chép mã phản ánh đã chọn #a000]
  await page.keyboard.press('Tab');
  const offTab = await readActiveControl();
  expect(offTab.tag, `${tag}: Tab lands on BUTTON`).toBe('BUTTON');
  expect(offTab.ariaLabel, `${tag}: Tab lands on Sao chép mã phản ánh đã chọn`).toContain('Sao chép mã phản ánh đã chọn');
  expect(offTab.top!).toBeGreaterThanOrEqual(offTab.headerBottom);
  expect(offTab.bottom!).toBeLessThanOrEqual(offTab.innerHeight);
  await checkDom(page, info, `cases-offscreen-${tag}`);

  // 2. Visible target: at y=0, BOTH Photo 2's "Đối chiếu theo ảnh" AND #case-candidates-title + first action are visible ->
  // clicking Photo 2 must NOT scroll (Δy = 0)!
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(60);
  const photo2Btn = compareBtns.nth(1);
  const visCheck = await page.evaluate(() => {
    const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
    const h = document.getElementById('case-candidates-title');
    const hr = h?.getBoundingClientRect();
    const btns = [...document.querySelectorAll<HTMLButtonElement>('button')].filter(b => /Đối chiếu theo ảnh/i.test(b.textContent ?? ''));
    const br = btns[1]?.getBoundingClientRect();
    return {
      headerBottom,
      innerHeight: window.innerHeight,
      y: Math.round(window.scrollY),
      hTop: hr ? Math.round(hr.top) : null,
      hBottom: hr ? Math.round(hr.bottom) : null,
      bTop: br ? Math.round(br.top) : null,
      bBottom: br ? Math.round(br.bottom) : null,
    };
  });
  expect(visCheck.hTop!, `${tag}: heading visible below header`).toBeGreaterThanOrEqual(visCheck.headerBottom + 16);
  expect(visCheck.hBottom!, `${tag}: heading inside viewport`).toBeLessThanOrEqual(visCheck.innerHeight - 40);
  expect(visCheck.bTop!, `${tag}: photo2 btn visible below header`).toBeGreaterThanOrEqual(visCheck.headerBottom);
  expect(visCheck.bBottom!, `${tag}: photo2 btn inside viewport`).toBeLessThanOrEqual(visCheck.innerHeight);

  const visibleYBefore = visCheck.y;
  await startCaseSampler();
  await photo2Btn.click();
  await expect.poll(async () => page.evaluate(() => document.activeElement?.id === 'case-candidates-title'), {timeout: 3000}).toBe(true);
  await expect(page.locator('.caseCandidate')).toContainText('6,4 m', {timeout: 10000});
  await page.waitForTimeout(80);
  const visFrames = await stopCaseSampler();
  const visMaxDelta = visFrames.reduce((m, f, i) => i === 0 ? 0 : Math.max(m, Math.abs(f.y - visFrames[i - 1].y)), 0);
  const visibleYAfter = await page.evaluate(() => Math.round(window.scrollY));
  expect(visMaxDelta, `${tag}: visible target must not scroll`).toBeLessThanOrEqual(2);
  expect(Math.abs(visibleYAfter - visibleYBefore), `${tag}: visible target Δy=0`).toBeLessThanOrEqual(2);

  // 3. Cancel in-flight with wheel & real Tab (no-preference only, synchronized on real scroll movement Δy >= 10px)
  let wheelDrift = 0;
  let tabDrift = 0;
  let cancelTabFocus = '';
  if (reducedMotion === 'no-preference' && totalOffDelta > 40) {
    // 3a. Wheel cancel
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(60);
    await startCaseSampler();
    await compareBtns.first().click();
    await page.waitForFunction(() => window.scrollY >= 10, undefined, {timeout: 2000});
    await page.mouse.move(640, 400);
    await page.mouse.wheel(0, -120);
    await markCaseSampler('wheel-cancel');
    await page.waitForTimeout(380);
    const wheelFrames = await stopCaseSampler();
    const wIdx = wheelFrames.findIndex(f => f.mark === 'wheel-cancel');
    const postWheel = wheelFrames.slice(wIdx + 2);
    // Tween was moving DOWNWARD (+y); user wheeled UPWARD (-120px). Assert ZERO downward tween continuation!
    wheelDrift = postWheel.reduce((m, f, i) => i === 0 ? 0 : Math.max(m, f.y - postWheel[i - 1].y), 0);
    const wheelFinalY = postWheel.at(-1)?.y ?? 0;
    const wheelFocusId = await page.evaluate(() => document.activeElement?.id ?? '');
    expect(wheelFocusId, `${tag}: wheel cancel must not steal focus to heading`).not.toBe('case-candidates-title');
    expect(wheelDrift, `${tag}: wheel cancel stops downward tween (ys=${JSON.stringify(postWheel.map(f => f.y))})`).toBeLessThanOrEqual(2);
    expect(wheelFinalY, `${tag}: wheel cancel did not reach offscreen destination`).toBeLessThan(afterOffscreen.y - 40);

    // 3b. Real Tab cancel
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(60);
    await compareBtns.first().focus();
    await startCaseSampler();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.scrollY >= 10, undefined, {timeout: 2000});
    await markCaseSampler('tab-cancel');
    await page.keyboard.press('Tab');
    const landedTab = await readActiveControl();
    await page.waitForTimeout(380);
    const tabFrames = await stopCaseSampler();
    const tIdx = tabFrames.findIndex(f => f.mark === 'tab-cancel');
    const postTab = tabFrames.slice(tIdx + 3);
    tabDrift = postTab.length >= 2 ? Math.abs(postTab[postTab.length - 1].y - postTab[0].y) : 0;
    const afterTabCancel = await readActiveControl();
    cancelTabFocus = `${afterTabCancel.tag}[${afterTabCancel.ariaLabel || afterTabCancel.text}]`;
    expect(afterTabCancel.id, `${tag}: Tab cancel must not hijack focus to heading`).not.toBe('case-candidates-title');
    expect(afterTabCancel.tag).toBe(landedTab.tag);
    expect(afterTabCancel.ariaLabel || afterTabCancel.text).toBe(landedTab.ariaLabel || landedTab.text);
    expect(tabDrift, `${tag}: Tab cancel stops tween`).toBeLessThanOrEqual(2);
  }

  console.log(`[2.2b-3C][${tag}] offY=${beforeOffscreen.y}->${afterOffscreen.y} uniqueYs=${offUniqueYs.length} maxNormal=${offStats.maxNormalDelta} clsPush=${clsPush} visDelta=${visMaxDelta} tabFocus=${offTab.tag}[${offTab.ariaLabel}] wheelDrift=${wheelDrift} tabDrift=${tabDrift} cancelTab=${cancelTabFocus || 'n/a'}`);

  const unexpectedErrors = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
  expect(unexpectedErrors, 'unexpected console/page/network errors').toEqual([]);
}

test.describe('Task 2.2b-3C [Fixture/Mock] — Cases Nguồn bằng chứng (8 cấu hình)', () => {
  for (const vp of [{w: 1280, h: 800, label: '1280x800'}, {w: 1440, h: 900, label: '1440x900'}]) {
    for (const rm of ['no-preference', 'reduce'] as const) {
      for (const delay of [{ms: 0, label: 'fast-0ms'}, {ms: 500, label: 'slow-500ms'}]) {
        const tag = `${vp.w}-${rm === 'no-preference' ? 'normal' : 'reduce'}-${delay.ms === 0 ? 'fast' : 'slow'}`;
        test(`${vp.label} ${rm} (${delay.label})`, async ({page}, info) => {
          await page.setViewportSize({width: vp.w, height: vp.h});
          await page.emulateMedia({reducedMotion: rm});
          await runCasesCompareFixtureMatrix(page, info, tag, rm, delay.ms);
        });
      }
    }
  }
});

// Helper: install object-form window.scrollTo + full-cadence rAF instrumentation (ALL frames including dt > 45ms)
async function installScrollCapProbe(page: Page) {
  await page.evaluate(() => {
    const win = window as unknown as Record<string, unknown>;
    if (!win.__rgOrigScrollTo) {
      win.__rgOrigScrollTo = window.scrollTo.bind(window);
    }
    const orig = win.__rgOrigScrollTo as typeof window.scrollTo;
    const writes: Array<{
      t: number; prevY: number; requestedTop: number; actualY: number;
      behavior: string; appWriteDelta: number; actualWriteDelta: number; docMaxBefore: number; docMaxAfter: number;
    }> = [];
    const t0 = performance.now();
    // Synchronous baseline sample BEFORE click so initial y & docMax are always captured.
    const frames: Array<{t: number; y: number; docMax: number}> = [{
      t: 0,
      y: Math.round(window.scrollY * 10) / 10,
      docMax: Math.round(Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
    }];
    win.__rgCapT0 = t0;
    win.__rgCapWrites = writes;
    win.__rgCapFrames = frames;
    win.__rgCapStop = false;
    let pointerDownT: number | null = null;
    const markTrigger = () => {
      if (pointerDownT !== null) return;
      pointerDownT = Math.round(performance.now() - t0);
      frames.push({
        t: pointerDownT,
        y: Math.round(window.scrollY * 10) / 10,
        docMax: Math.round(Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
      });
    };
    window.addEventListener('pointerdown', markTrigger, {capture: true, once: true});
    window.addEventListener('keydown', markTrigger, {capture: true, once: true});
    win.__rgCapPtrDown = () => pointerDownT;
    win.__rgCapCleanup = () => {
      window.removeEventListener('pointerdown', markTrigger, true);
      window.removeEventListener('keydown', markTrigger, true);
    };

    window.scrollTo = ((arg1: number | ScrollToOptions, arg2?: number) => {
      const prevY = window.scrollY;
      const docMaxBefore = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      let requestedTop = prevY;
      let behavior = 'auto';
      if (typeof arg1 === 'object' && arg1 !== null) {
        requestedTop = typeof arg1.top === 'number' ? arg1.top : prevY;
        behavior = String(arg1.behavior ?? 'auto');
        orig(arg1);
      } else {
        requestedTop = typeof arg2 === 'number' ? arg2 : prevY;
        orig(arg1, arg2 ?? 0);
      }
      const actualY = window.scrollY;
      const docMaxAfter = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      writes.push({
        t: Math.round(performance.now() - t0),
        prevY: Math.round(prevY * 10) / 10,
        requestedTop: Math.round(requestedTop * 10) / 10,
        actualY: Math.round(actualY * 10) / 10,
        behavior,
        appWriteDelta: Math.round(Math.abs(requestedTop - prevY) * 10) / 10,
        actualWriteDelta: Math.round(Math.abs(actualY - prevY) * 10) / 10,
        docMaxBefore: Math.round(docMaxBefore),
        docMaxAfter: Math.round(docMaxAfter),
      });
    }) as typeof window.scrollTo;

    const tick = () => {
      frames.push({
        t: Math.round(performance.now() - t0),
        y: Math.round(window.scrollY * 10) / 10,
        docMax: Math.round(Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
      });
      if (!win.__rgCapStop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

async function readScrollCapProbe(page: Page) {
  return page.evaluate(() => {
    const win = window as unknown as Record<string, unknown>;
    const t0 = typeof win.__rgCapT0 === 'number' ? win.__rgCapT0 : performance.now();
    const frames = (win.__rgCapFrames as Array<{t: number; y: number; docMax: number}>) ?? [];
    // Final synchronous sample BEFORE stopping so last settled y & docMax are never missed.
    frames.push({
      t: Math.round(performance.now() - t0),
      y: Math.round(window.scrollY * 10) / 10,
      docMax: Math.round(Math.max(0, document.documentElement.scrollHeight - window.innerHeight)),
    });
    win.__rgCapStop = true;
    if (typeof win.__rgCapCleanup === 'function') (win.__rgCapCleanup as () => void)();
    if (win.__rgOrigScrollTo) {
      window.scrollTo = win.__rgOrigScrollTo as typeof window.scrollTo;
    }
    const writes = (win.__rgCapWrites as Array<{
      t: number; prevY: number; requestedTop: number; actualY: number;
      behavior: string; appWriteDelta: number; actualWriteDelta: number; docMaxBefore: number; docMaxAfter: number;
    }>) ?? [];
    let appWriteMaxDelta = 0;
    let actualWriteMaxDelta = 0;
    for (const w of writes) {
      if (w.appWriteDelta > appWriteMaxDelta) appWriteMaxDelta = w.appWriteDelta;
      if (w.actualWriteDelta > actualWriteMaxDelta) actualWriteMaxDelta = w.actualWriteDelta;
    }
    let rafAutoMaxDelta = 0;
    let docClampMaxDelta = 0;
    let slowFrameCount = 0;
    const ptrDownT = typeof win.__rgCapPtrDown === 'function' ? (win.__rgCapPtrDown as () => number | null)() : null;
    const measuredFrames = ptrDownT !== null ? frames.filter(f => f.t >= ptrDownT) : frames;
    const bigSteps: Array<{i: number; t0: number; t1: number; y0: number; y1: number; dy: number; max0: number; max1: number}> = [];
    for (let i = 1; i < measuredFrames.length; i++) {
      const dt = measuredFrames[i].t - measuredFrames[i - 1].t;
      const dy = Math.round(Math.abs(measuredFrames[i].y - measuredFrames[i - 1].y) * 10) / 10;
      if (dt > 45 && dy > 0) slowFrameCount += 1;
      const isDocClamp = measuredFrames[i].docMax < measuredFrames[i - 1].docMax && measuredFrames[i - 1].y > measuredFrames[i].docMax + 1 && measuredFrames[i].y <= measuredFrames[i].docMax + 2;
      if (isDocClamp) {
        if (dy > docClampMaxDelta) docClampMaxDelta = dy;
      }
      if (dy > rafAutoMaxDelta) rafAutoMaxDelta = dy;
      if (dy > 120) {
        bigSteps.push({
          i, t0: measuredFrames[i - 1].t, t1: measuredFrames[i].t,
          y0: measuredFrames[i - 1].y, y1: measuredFrames[i].y, dy,
          max0: measuredFrames[i - 1].docMax, max1: measuredFrames[i].docMax,
        });
      }
    }
    const uniqueYs = [...new Set(measuredFrames.map(f => Math.round(f.y)))];
    return {
      writesCount: writes.length,
      appWriteMaxDelta,
      actualWriteMaxDelta,
      rafAutoMaxDelta,
      docClampMaxDelta,
      slowFrameCount,
      uniqueYsCount: uniqueYs.length,
      nonInstantBehaviors: writes.filter(w => w.behavior !== 'instant').map(w => w.behavior),
      ptrDownT,
      bigSteps,
    };
  });
}

test.describe('Task 2.2b-3D [Chrome Unit + Docker/Fixture CPU 1x/2x] — Step cap 108px & lifecycle', () => {
  test('Lifecycle edge cases on real src/live/core/scrollToTarget.ts in Chrome', async ({page}) => {
    const {rolldown} = await import('rolldown');
    const build = await rolldown({input: 'src/live/core/scrollToTarget.ts'});
    const out = await build.generate({format: 'iife', name: '__rgScrollLib'});
    const bundleCode = out.output[0].code;

    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await page.setContent(`
      <!doctype html>
      <html>
        <body style="margin:0;height:3600px;">
          <div style="height:1800px;"></div>
          <section><h2 id="dest" tabindex="-1">Đích kiểm thử</h2><button id="act">Hành động</button></section>
        </body>
      </html>
    `);
    await page.addScriptTag({content: bundleCode});

    const results = await page.evaluate(async () => {
      const lib = (window as unknown as {
        __rgScrollLib: {
          scrollToPosition: (y: number, opts?: Record<string, unknown>) => () => void;
          scrollToTarget: (el: HTMLElement | null, opts?: Record<string, unknown>) => () => void;
        };
      }).__rgScrollLib;
      const origScrollTo = window.scrollTo.bind(window);
      const wrapScroll = () => {
        const log: Array<{prevY: number; requestedTop: number; actualY: number; behavior: string; delta: number}> = [];
        window.scrollTo = ((a: number | ScrollToOptions, b?: number) => {
          const prevY = window.scrollY;
          const requestedTop = typeof a === 'object' && a !== null ? (a.top ?? prevY) : (b ?? prevY);
          const behavior = typeof a === 'object' && a !== null ? String(a.behavior ?? 'auto') : 'auto';
          if (typeof a === 'object' && a !== null) origScrollTo(a);
          else origScrollTo(a, b ?? 0);
          log.push({
            prevY: Math.round(prevY * 10) / 10,
            requestedTop: Math.round(requestedTop * 10) / 10,
            actualY: Math.round(window.scrollY * 10) / 10,
            behavior,
            delta: Math.round(Math.abs(requestedTop - prevY) * 10) / 10,
          });
        }) as typeof window.scrollTo;
        return {
          log,
          restore: () => { window.scrollTo = origScrollTo; },
        };
      };

      const dest = document.getElementById('dest') as HTMLElement;

      // 1. startY=1400 > options.maxScroll=360 (+1040px > 108px): every write <= 108px, reaches 360, complete=1
      origScrollTo(0, 1400);
      const w1 = wrapScroll();
      const c1 = {complete: 0, cancel: 0};
      await new Promise<void>(resolve => {
        lib.scrollToPosition(360, {
          maxScroll: 360,
          onComplete: () => { c1.complete += 1; resolve(); },
          onCancel: () => { c1.cancel += 1; resolve(); },
        });
      });
      w1.restore();
      const case1 = {
        ...c1,
        endY: Math.round(window.scrollY),
        maxWrite: Math.max(0, ...w1.log.map(x => x.delta)),
        allInstant: w1.log.every(x => x.behavior === 'instant'),
      };

      // 2. visibility:hidden (keeps client rect!) BEFORE start -> 0 writes, cancel=1, complete=0
      origScrollTo(0, 0);
      dest.style.visibility = 'hidden';
      const rectCountHidden = dest.getClientRects().length;
      const w2 = wrapScroll();
      const c2 = {complete: 0, cancel: 0};
      lib.scrollToTarget(dest, {
        onComplete: () => { c2.complete += 1; },
        onCancel: () => { c2.cancel += 1; },
      });
      w2.restore();
      dest.style.visibility = '';
      const case2 = {...c2, rectCountHidden, writes: w2.log.length, endY: Math.round(window.scrollY)};

      // 3. visibility:hidden (keeps client rect!) at frame 4 mid-flight -> cancel=1, complete=0, not focused
      origScrollTo(0, 0);
      (document.activeElement as HTMLElement | null)?.blur?.();
      const w3 = wrapScroll();
      const c3 = {complete: 0, cancel: 0};
      await new Promise<void>(resolve => {
        lib.scrollToTarget(dest, {
          onComplete: () => { c3.complete += 1; resolve(); },
          onCancel: () => { c3.cancel += 1; resolve(); },
        });
        let f = 0;
        const hideAt4 = () => {
          f += 1;
          if (f === 4) dest.style.visibility = 'hidden';
          else requestAnimationFrame(hideAt4);
        };
        requestAnimationFrame(hideAt4);
      });
      w3.restore();
      const case3 = {
        ...c3,
        endY: Math.round(window.scrollY),
        focusedDest: document.activeElement === dest,
        maxWrite: Math.max(0, ...w3.log.map(x => x.delta)),
      };
      dest.style.visibility = '';

      // 4. Simulated 240Hz rAF (4ms frames -> early rounded-zero steps) -> no false stall, complete=1
      origScrollTo(0, 0);
      const origRaf = window.requestAnimationFrame.bind(window);
      let simNow = performance.now();
      window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
        return window.setTimeout(() => {
          simNow += 4;
          cb(simNow);
        }, 1);
      }) as typeof window.requestAnimationFrame;
      const w4 = wrapScroll();
      const c4 = {complete: 0, cancel: 0};
      await new Promise<void>(resolve => {
        lib.scrollToPosition(900, {
          onComplete: () => { c4.complete += 1; resolve(); },
          onCancel: () => { c4.cancel += 1; resolve(); },
        });
      });
      window.requestAnimationFrame = origRaf;
      w4.restore();
      const case4 = {
        ...c4,
        endY: Math.round(window.scrollY),
        maxWrite: Math.max(0, ...w4.log.map(x => x.delta)),
      };

      // 5. Stuck scroll (scrollTo no-op) -> cancels cleanly after 2 stalled writes (cancel=1, complete=0)
      origScrollTo(0, 0);
      let stuckWrites = 0;
      window.scrollTo = (() => { stuckWrites += 1; }) as typeof window.scrollTo;
      const c5 = {complete: 0, cancel: 0};
      await new Promise<void>(resolve => {
        lib.scrollToPosition(800, {
          onComplete: () => { c5.complete += 1; resolve(); },
          onCancel: () => { c5.cancel += 1; resolve(); },
        });
      });
      window.scrollTo = origScrollTo;
      const case5 = {...c5, stuckWrites};

      // 6. CSS scroll-behavior: smooth on <html> -> every write uses behavior:'instant', maxWrite <= 108
      document.documentElement.style.scrollBehavior = 'smooth';
      origScrollTo(0, 0);
      const w6 = wrapScroll();
      const c6 = {complete: 0, cancel: 0};
      await new Promise<void>(resolve => {
        lib.scrollToTarget(dest, {
          onComplete: () => { c6.complete += 1; resolve(); },
          onCancel: () => { c6.cancel += 1; resolve(); },
        });
      });
      w6.restore();
      document.documentElement.style.scrollBehavior = '';
      const case6 = {
        ...c6,
        maxWrite: Math.max(0, ...w6.log.map(x => x.delta)),
        allInstant: w6.log.every(x => x.behavior === 'instant'),
        focusedDest: document.activeElement === dest,
      };

      return {case1, case2, case3, case4, case5, case6};
    });

    console.log('[2.2b-3D][unit-chrome]', JSON.stringify(results));

    expect(results.case1.complete).toBe(1);
    expect(results.case1.cancel).toBe(0);
    expect(results.case1.endY).toBe(360);
    expect(results.case1.maxWrite).toBeLessThanOrEqual(108);
    expect(results.case1.allInstant).toBe(true);

    expect(results.case2.rectCountHidden).toBeGreaterThan(0);
    expect(results.case2.writes).toBe(0);
    expect(results.case2.cancel).toBe(1);
    expect(results.case2.complete).toBe(0);

    expect(results.case3.cancel).toBe(1);
    expect(results.case3.complete).toBe(0);
    expect(results.case3.focusedDest).toBe(false);
    expect(results.case3.endY).toBeLessThan(1200);
    expect(results.case3.maxWrite).toBeLessThanOrEqual(108);

    expect(results.case4.complete).toBe(1);
    expect(results.case4.cancel).toBe(0);
    expect(Math.abs(results.case4.endY - 900)).toBeLessThanOrEqual(1);
    expect(results.case4.maxWrite).toBeLessThanOrEqual(108);

    expect(results.case5.cancel).toBe(1);
    expect(results.case5.complete).toBe(0);
    expect(results.case5.stuckWrites).toBeLessThanOrEqual(3);

    expect(results.case6.complete).toBe(1);
    expect(results.case6.cancel).toBe(0);
    expect(results.case6.allInstant).toBe(true);
    expect(results.case6.maxWrite).toBeLessThanOrEqual(108);
    expect(results.case6.focusedDest).toBe(true);
  });

  // Shared 12-configuration matrix: {1280x800, 1440x900, 390x844} x {no-preference, reduce} x {CPU 1x, CPU 2x}
  const SHARED_CAP_MATRIX = [
    {w: 1280, h: 800},
    {w: 1440, h: 900},
    {w: 390, h: 844},
  ].flatMap(vp => (['no-preference', 'reduce'] as const).flatMap(rm => ([1, 2] as const).map(cpu => ({
    w: vp.w,
    h: vp.h,
    rm,
    cpu,
    tag: `${vp.w}-${rm === 'no-preference' ? 'normal' : 'reduce'}-cpu${cpu}`,
  }))));

  // 12/12 Cases slow-500ms matrix (Fixture, valid RFC 4122 UUIDs)
  for (const cfg of SHARED_CAP_MATRIX) {
    test(`Cases [Fixture 500ms] ${cfg.tag}`, async ({page}, info) => {
      const cdp = await page.context().newCDPSession(page);
      if (cfg.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: cfg.cpu});
      try {
        await page.setViewportSize({width: cfg.w, height: cfg.h});
        await page.emulateMedia({reducedMotion: cfg.rm});
        await openSupervisor(page);
        const errors = observeUnexpectedErrors(page);
        const CASE_ID = 'c0000001-0001-4000-8000-000000000001';
        const REPORT_ID = 'a0000001-0001-4000-8000-000000000001';
        const EVIDENCE_ID_1 = 'e0000001-0001-4000-8000-000000000001';
        const ROUTE_VERSION_ID = 'b0000001-0001-4000-8000-000000000001';
        const ROAD_SECTION_ID = 'd0000001-0001-4000-8000-000000000001';

        await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}`, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              id: CASE_ID, projectId: PROJECT_ID, status: 'OPEN', version: 'v1',
              createdAt: '2026-12-01T08:00:00Z', reportIds: [REPORT_ID], defectIds: [],
            }),
          });
        });
        await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/reports`, async route => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              items: [{
                caseId: CASE_ID, reportId: REPORT_ID,
                description: 'Mặt đường nứt rạn tại đoạn Km1+200 cần đối chiếu nguồn bằng chứng thực địa.',
                receivedAt: '2026-12-01T08:15:00Z', reporterDisplayName: 'Người dân hiện trường',
                originalEvidence: [{
                  evidenceId: EVIDENCE_ID_1,
                  contentPath: `/api/v1/cases/${CASE_ID}/reports/${REPORT_ID}/evidence/${EVIDENCE_ID_1}/content`,
                  capturedAt: '2026-12-01T08:10:00Z', locationSource: 'EXIF',
                  location: {latitude: 10.7626, longitude: 106.6601, accuracyMeters: 4},
                }],
                supplements: [],
              }],
            }),
          });
        });
        await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/routing-decisions`, async route => {
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
        });
        await page.route(url => url.pathname === `/api/v1/cases/${CASE_ID}/routing-candidates`, async route => {
          const reqUrl = new URL(route.request().url());
          const evId = reqUrl.searchParams.get('evidenceId');
          await new Promise(r => setTimeout(r, 500));
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              source: {caseId: CASE_ID, caseVersion: 'v1', reportId: REPORT_ID, ...(evId ? {evidenceId: evId} : {})},
              evaluationVersion: 'eval-1', missingReasons: [],
              candidates: [{
                route: {
                  routeVersionId: ROUTE_VERSION_ID, versionNo: 2, projectName: 'Duong Kenh Dong',
                  roadSectionId: ROAD_SECTION_ID, roadSectionName: 'Đoạn Km1+000 – Km1+500',
                },
                distanceMeters: 6.4, responsibility: 'MATCHED', missingReasons: [],
              }],
            }),
          });
        });
        await page.route(url => url.pathname.includes('/evidence/') && url.pathname.endsWith('/content'), async route => {
          const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0sQAAAAASUVORK5CYII=', 'base64');
          await route.fulfill({status: 200, contentType: 'image/png', body: png});
        });

        await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/cases/${CASE_ID}`);
        const compareBtn = page.getByRole('button', {name: /Đối chiếu theo ảnh/i}).first();
        const reportCompareBtn = page.getByRole('button', {name: /Xem ứng viên theo phản ánh/i}).first();
        await expect(compareBtn).toBeVisible({timeout: 15000});
        await expect(page.locator('#case-candidates-title')).toBeVisible({timeout: 15000});
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(80);

        // Helper: hit-test real coordinates before clicking (no el.click(), no Playwright pre-scroll)
        const hitPointFor = async (locator: import('@playwright/test').Locator) => {
          const box = await locator.boundingBox();
          expect(box, `${cfg.tag}: target button must have boundingBox`).not.toBeNull();
          const cx = box!.x + box!.width / 2;
          const cy = box!.y + box!.height / 2;
          const hits = await locator.evaluate((el, pt) => {
            const topEl = document.elementFromPoint(pt.cx, pt.cy);
            return Boolean(topEl && (topEl === el || el.contains(topEl)));
          }, {cx, cy});
          expect(hits, `${cfg.tag}: elementFromPoint must hit target button`).toBe(true);
          return {cx, cy};
        };

        const headingVisibleAtTop = await page.evaluate(() => {
          const h = document.getElementById('case-candidates-title');
          const r = h?.getBoundingClientRect();
          return Boolean(r && r.top >= 64 && r.bottom <= window.innerHeight - 16);
        });

        // On desktop (>960px), first verify real coordinate click on VISIBLE target at y=0 (Δy = 0, 0 writes)
        if (headingVisibleAtTop) {
          const visPt = await hitPointFor(compareBtn);
          await installScrollCapProbe(page);
          await page.mouse.click(visPt.cx, visPt.cy);
          await expect.poll(async () => page.evaluate(() => document.activeElement?.id === 'case-candidates-title'), {timeout: 6000}).toBe(true);
          await expect(page.locator('.caseCandidate')).toBeVisible({timeout: 10000});
          const visProbe = await readScrollCapProbe(page);
          expect(visProbe.writesCount, `${cfg.tag}: visible target at y=0 must not write scroll`).toBe(0);

          // Now scroll down so #case-candidates-title is genuinely obscured above sticky header
          // while reportCompareBtn ("Xem ứng viên theo phản ánh") stays cleanly visible & hit-testable.
          await expect(page.locator('.caseMapViewport')).toBeVisible({timeout: 10000});
          await page.evaluate(() => {
            const btn = [...document.querySelectorAll<HTMLButtonElement>('button')]
              .find(b => /Xem ứng viên theo phản ánh/i.test(b.textContent ?? ''));
            if (btn) {
              const targetY = Math.max(0, Math.round(window.scrollY + btn.getBoundingClientRect().top - 120));
              window.scrollTo(0, targetY);
            }
          });
          await page.waitForTimeout(80);
        }

        const offTarget = headingVisibleAtTop ? reportCompareBtn : compareBtn;
        const offPt = await hitPointFor(offTarget);
        const startY = await page.evaluate(() => Math.round(window.scrollY));
        const headingObscuredBefore = await page.evaluate(() => {
          const headerBottom = Math.ceil(document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 0);
          const h = document.getElementById('case-candidates-title');
          const r = h?.getBoundingClientRect();
          return Boolean(r && (r.top < headerBottom + 15 || r.bottom > window.innerHeight - 15));
        });

        await installScrollCapProbe(page);
        await page.mouse.click(offPt.cx, offPt.cy);
        await expect.poll(async () => page.evaluate(() => document.activeElement?.id === 'case-candidates-title'), {timeout: 6000}).toBe(true);
        await expect(page.locator('.caseCandidate')).toBeVisible({timeout: 10000});
        await page.waitForTimeout(120);
        const probe = await readScrollCapProbe(page);
        const endY = await page.evaluate(() => Math.round(window.scrollY));
        const movedPx = Math.abs(endY - startY);

        console.log(`[2.2b-3D][cases][${cfg.tag}] obscured=${headingObscuredBefore} startY=${startY} endY=${endY} moved=${movedPx} writes=${probe.writesCount} appWriteMax=${probe.appWriteMaxDelta} actualWriteMax=${probe.actualWriteMaxDelta} rafAutoMax=${probe.rafAutoMaxDelta} docClampMax=${probe.docClampMaxDelta} slowFrames=${probe.slowFrameCount}`);

        if (headingObscuredBefore) {
          expect(movedPx, `${cfg.tag}: genuinely offscreen target must scroll`).toBeGreaterThan(0);
        }
        expect(probe.nonInstantBehaviors).toEqual([]);
        if (cfg.rm === 'no-preference') {
          expect(probe.appWriteMaxDelta, `${cfg.tag}: requestedTop write <= 108px`).toBeLessThanOrEqual(108);
          expect(probe.actualWriteMaxDelta, `${cfg.tag}: actualY write <= 108px`).toBeLessThanOrEqual(108);
          expect(probe.rafAutoMaxDelta, `${cfg.tag}: all rAF frames <= 120px`).toBeLessThanOrEqual(120);
        } else if (headingObscuredBefore) {
          expect(probe.writesCount, `${cfg.tag}: reduce offscreen exact 1 write`).toBe(1);
          expect(probe.uniqueYsCount, `${cfg.tag}: reduce uniqueYs <= 2`).toBeLessThanOrEqual(2);
        }
        if (cfg.w >= 1280 && cfg.cpu === 2 && cfg.rm === 'no-preference') {
          await checkDom(page, info, `cap-cases-${cfg.tag}`);
        } else if (cfg.w === 390 && cfg.cpu === 2 && cfg.rm === 'no-preference') {
          await page.screenshot({path: info.outputPath(`cap-cases-${cfg.tag}.png`)});
        }
        const unexpected = errors.filter(e => !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e));
        expect(unexpected, `${cfg.tag}: unexpected console/page/API errors`).toEqual([]);
      } finally {
        if (cfg.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});
      }
    });
  }

  // 12/12 Reports deep click (Docker real data) + slow/503 minHeight release (Fixture) matrix
  for (const cfg of SHARED_CAP_MATRIX) {
    test(`Reports [Docker+Fixture] ${cfg.tag}`, async ({page}, info) => {
      const cdp = await page.context().newCDPSession(page);
      if (cfg.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: cfg.cpu});
      try {
        await page.setViewportSize({width: cfg.w, height: cfg.h});
        await page.emulateMedia({reducedMotion: cfg.rm});
        await openSupervisor(page);
        const errors = observeUnexpectedErrors(page);
        await page.goto(`http://127.0.0.1:4177/#/${PROJECT_ID}/reports?from=2026-11-01&to=2026-12-31`);
        const kpiBtn = page.getByRole('button', {name: /Đối chiếu Hạng mục sửa chữa/i});
        await expect(kpiBtn).toBeVisible({timeout: 15000});

        // 1. Docker real data: deep long metric (Khiếm khuyết theo đoạn)
        const longBtn = page.locator('.reportSecCard')
          .filter({has: page.locator('h3', {hasText: /Khiếm khuyết theo đoạn/i})})
          .first()
          .locator('button.reportTextBtn', {hasText: 'Đối chiếu'});
        await longBtn.scrollIntoViewIfNeeded();
        await expect(longBtn).toBeVisible({timeout: 10000});
        await page.waitForTimeout(80);

        await installScrollCapProbe(page);
        await longBtn.click();
        await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
        await expect(page.locator('#report-comparison .resourceLoading:visible')).toHaveCount(0, {timeout: 15000});
        await expect.poll(async () => page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? ''), {timeout: 4000}).toBe('');
        await page.waitForTimeout(100);
        const longProbe = await readScrollCapProbe(page);

        expect(longProbe.nonInstantBehaviors).toEqual([]);
        if (cfg.rm === 'no-preference') {
          expect(longProbe.appWriteMaxDelta, `${cfg.tag} long: requestedTop <= 108px`).toBeLessThanOrEqual(108);
          expect(longProbe.actualWriteMaxDelta, `${cfg.tag} long: actualY <= 108px`).toBeLessThanOrEqual(108);
          expect(longProbe.rafAutoMaxDelta, `${cfg.tag} long: all rAF frames <= 120px`).toBeLessThanOrEqual(120);
        } else {
          expect(longProbe.writesCount, `${cfg.tag} long: reduce writes <= 1`).toBeLessThanOrEqual(1);
        }
        if (cfg.w >= 1280 && cfg.cpu === 2 && cfg.rm === 'no-preference') {
          await checkDom(page, info, `cap-reports-docker-${cfg.tag}`);
        }

        // 2. Fixture slow 503 on Hồ sơ phản ánh: verifies Phase 1 scroll + Phase 2 minHeight release both <= 120px
        await page.getByRole('tab', {name: 'Tổng hợp'}).click();
        await expect(kpiBtn).toBeVisible();
        await expect(page.locator('main .resourceLoading:visible')).toHaveCount(0, {timeout: 10000});
        const casesBtn = page.locator('.reportSecCard')
          .filter({has: page.locator('h3', {hasText: /Hồ sơ phản ánh/i})})
          .first()
          .locator('button.reportTextBtn', {hasText: 'Đối chiếu'});
        // Position button cleanly below sticky header BEFORE installing probe so Playwright never auto-scrolls pre-pointerdown.
        await casesBtn.evaluate(el => {
          const rect = el.getBoundingClientRect();
          const targetY = Math.max(0, Math.round(window.scrollY + rect.top - Math.round(window.innerHeight * 0.45)));
          window.scrollTo(0, targetY);
        });
        await page.waitForTimeout(80);
        const casesBox = await casesBtn.boundingBox();
        expect(casesBox, `${cfg.tag} err503: casesBtn boundingBox`).not.toBeNull();
        const casesCx = casesBox!.x + casesBox!.width / 2;
        const casesCy = casesBox!.y + casesBox!.height / 2;
        const casesHit = await casesBtn.evaluate((el, pt) => {
          const topEl = document.elementFromPoint(pt.cx, pt.cy);
          return Boolean(topEl && (topEl === el || el.contains(topEl)));
        }, {cx: casesCx, cy: casesCy});
        expect(casesHit, `${cfg.tag} err503: elementFromPoint hits casesBtn`).toBe(true);
        const slow503 = async (route: import('@playwright/test').Route) => {
          await new Promise(r => setTimeout(r, 250));
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Tạm gián đoạn'})});
        };
        await page.route('**/reports/items**', slow503);
        try {
          await installScrollCapProbe(page);
          await page.mouse.click(casesCx, casesCy);
          await expect(page.locator('#report-comparison h2')).toBeVisible({timeout: 10000});
          await expect(page.locator('#report-comparison [role="alert"]')).toBeVisible({timeout: 10000});
          await expect.poll(async () => page.evaluate(() => document.querySelector<HTMLElement>('.supReports')?.style.minHeight ?? ''), {timeout: 4000}).toBe('');
          await page.waitForTimeout(100);
          const errProbe = await readScrollCapProbe(page);

          console.log(`[2.2b-3D][reports][${cfg.tag}] long(app=${longProbe.appWriteMaxDelta},act=${longProbe.actualWriteMaxDelta},raf=${longProbe.rafAutoMaxDelta},clamp=${longProbe.docClampMaxDelta}) err503(app=${errProbe.appWriteMaxDelta},act=${errProbe.actualWriteMaxDelta},raf=${errProbe.rafAutoMaxDelta},clamp=${errProbe.docClampMaxDelta},bigSteps=${errProbe.bigSteps.length})`);

          expect(errProbe.nonInstantBehaviors).toEqual([]);
          if (cfg.rm === 'no-preference') {
            expect(errProbe.appWriteMaxDelta, `${cfg.tag} err503: requestedTop <= 108px`).toBeLessThanOrEqual(108);
            expect(errProbe.actualWriteMaxDelta, `${cfg.tag} err503: actualY <= 108px`).toBeLessThanOrEqual(108);
            expect(errProbe.rafAutoMaxDelta, `${cfg.tag} err503: all rAF frames <= 120px`).toBeLessThanOrEqual(120);
          } else {
            expect(errProbe.writesCount, `${cfg.tag} err503: reduce writes <= 1`).toBeLessThanOrEqual(1);
          }
          if (cfg.w >= 1280 && cfg.cpu === 2 && cfg.rm === 'no-preference') {
            await checkDom(page, info, `cap-reports-503-${cfg.tag}`);
          } else if (cfg.w === 390 && cfg.cpu === 2 && cfg.rm === 'no-preference') {
            await page.screenshot({path: info.outputPath(`cap-reports-503-${cfg.tag}.png`)});
          }
        } finally {
          await page.unroute('**/reports/items**', slow503);
        }

        const unexpected = errors.filter(e =>
          !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e)
          && !/^503 \/api\/v1\/projects\/[^/]+\/reports\/items/.test(e),
        );
        expect(unexpected, `${cfg.tag}: unexpected console/page/API errors`).toEqual([]);
      } finally {
        if (cfg.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: 1});
      }
    });
  }
});

test.describe('Task 2.2c-D [Fixture/Docker] — Cases tách bản đồ sau Ứng viên, gọn khi rỗng/503, 0px drift khi kìm GET /company/road-map', () => {
  const D_PROJECT = '72f84201-c001-4000-8000-000000000001';
  const D_CASE = 'ca5e0001-0001-4000-8000-000000000099';
  const D_REPORT = 'ae000001-0001-4000-8000-000000000099';
  const D_PHOTO_GPS = 'f1000001-0001-4000-8000-000000000091';
  const D_PHOTO_NOGPS = 'f1000001-0001-4000-8000-000000000092';

  type Scenario = 'routes' | 'empty' | 'nogps-empty' | 'nogps-503' | 'nogps-routes';
  const casesMatrix: Array<{w: number; h: number; rm: 'reduce' | 'no-preference'; scenario: Scenario; tag: string}> = [
    {w: 1440, h: 900, rm: 'reduce', scenario: 'routes', tag: '1440-reduce-routes'},
    {w: 1440, h: 900, rm: 'no-preference', scenario: 'empty', tag: '1440-normal-empty'},
    {w: 1280, h: 800, rm: 'reduce', scenario: 'nogps-empty', tag: '1280-reduce-nogps-empty'},
    {w: 1280, h: 800, rm: 'no-preference', scenario: 'nogps-503', tag: '1280-normal-nogps-503'},
    {w: 1280, h: 800, rm: 'no-preference', scenario: 'nogps-routes', tag: '1280-normal-nogps-routes'},
    {w: 390, h: 844, rm: 'reduce', scenario: 'routes', tag: '390-reduce-routes'},
    {w: 390, h: 844, rm: 'no-preference', scenario: 'nogps-empty', tag: '390-normal-nogps-empty'},
  ];

  for (const cfg of casesMatrix) {
    test(`${cfg.tag} — kìm road-map đến sau focus Ứng viên, thả không đẩy H2/scrollY và không khung rỗng lớn`, async ({page}, info) => {
      await page.setViewportSize({width: cfg.w, height: cfg.h});
      await page.emulateMedia({reducedMotion: cfg.rm});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      const hasGps = !cfg.scenario.startsWith('nogps');
      let releaseRoadMap!: () => void;
      const roadMapGate = new Promise<void>(resolve => { releaseRoadMap = resolve; });
      let roadMapCalls = 0;

      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: D_CASE,
            projectId: D_PROJECT,
            status: 'ASSIGNED',
            version: 'v1',
            createdAt: '2026-12-01T08:00:00Z',
            reportIds: [D_REPORT],
            defectIds: [],
            verificationMethod: 'FIELD',
          }),
        });
      });

      if (!hasGps) {
        await page.route(url => url.pathname === `/api/v1/projects/${D_PROJECT}/road-geometry-submission`, async route => {
          await route.fulfill({status: 404, contentType: 'application/json', body: JSON.stringify({message: 'Not found'})});
        });
      }

      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/reports`, async route => {
        const evId = hasGps ? D_PHOTO_GPS : D_PHOTO_NOGPS;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [{
              caseId: D_CASE,
              reportId: D_REPORT,
              reporterDisplayName: 'Cán bộ tuần đường',
              description: 'Phản ánh kiểm tra ổn định bố cục đầu bản đồ khi dữ liệu mạng tuyến trả về muộn.',
              receivedAt: '2026-12-01T08:30:00Z',
              originalEvidence: [{
                evidenceId: evId,
                contentPath: `/api/v1/cases/${D_CASE}/reports/${D_REPORT}/evidence/${evId}/content`,
                capturedAt: '2026-12-01T08:15:00Z',
                ...(hasGps
                  ? {locationSource: 'EXIF', location: {latitude: 10.776889, longitude: 106.700806, accuracyMeters: 4}}
                  : {}),
              }],
              supplements: [],
            }],
          }),
        });
      });

      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/routing-decisions`, async route => {
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
      });

      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/routing-candidates`, async route => {
        const reqUrl = new URL(route.request().url());
        const evId = reqUrl.searchParams.get('evidenceId') ?? (hasGps ? D_PHOTO_GPS : D_PHOTO_NOGPS);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            source: {caseId: D_CASE, caseVersion: 'v1', reportId: D_REPORT, evidenceId: evId},
            evaluationVersion: 'eval-1',
            missingReasons: hasGps ? [] : ['GPS_MISSING'],
            candidates: hasGps
              ? [{
                route: {
                  routeVersionId: '5e000001-0001-4000-8000-000000000001',
                  versionNo: 2,
                  projectName: 'Duong Kenh Dong',
                  roadSectionId: '5e000001-0001-4000-8000-000000000002',
                  roadSectionName: 'Đoạn Kênh Đông',
                },
                distanceMeters: 14.5,
                responsibility: 'MATCHED',
                missingReasons: [],
              }]
              : [],
          }),
        });
      });

      await page.route(url => url.pathname.includes('/evidence/') && url.pathname.endsWith('/content'), async route => {
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0sQAAAAASUVORK5CYII=', 'base64');
        await route.fulfill({status: 200, contentType: 'image/png', body: png});
      });

      await page.route(url => url.pathname === '/api/v1/company/road-map', async route => {
        roadMapCalls += 1;
        if (roadMapCalls === 1) await roadMapGate;
        if (cfg.scenario === 'nogps-503' && roadMapCalls === 1) {
          await route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({message: 'Service temporarily unavailable'}),
          });
          return;
        }
        const routes = (cfg.scenario === 'empty' || cfg.scenario === 'nogps-empty')
          ? []
          : Array.from({length: 12}, (_, i) => ({
            routeVersionId: `5e000001-0001-4000-8000-0000000000${String(i + 10).padStart(2, '0')}`,
            code: `KD-${String(i + 1).padStart(2, '0')}`,
            name: `Đoạn tuyến ${i + 1}`,
            wgs84Geometry: {type: 'LineString', coordinates: [[106.7 + i * 0.001, 10.77], [106.702 + i * 0.001, 10.772]]},
          }));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({routes}),
        });
      });

      await page.goto(`http://127.0.0.1:4177/#/${D_PROJECT}/cases/${D_CASE}`);
      const compareBtn = page.getByRole('button', {name: /Đối chiếu theo ảnh|Xem ứng viên theo phản ánh/i}).first();
      await expect(compareBtn).toBeVisible({timeout: 15000});
      await expect(page.locator('.caseMapToggle')).toBeVisible({timeout: 10000});

      // Click compare while GET /company/road-map is STILL HELD
      await compareBtn.click();
      await expect.poll(async () => page.evaluate(() => document.activeElement?.id === 'case-candidates-title'), {timeout: 5000}).toBe(true);
      await page.waitForTimeout(150);

      const measure = () => page.evaluate(() => {
        const h2 = document.getElementById('case-candidates-title');
        const mapCard = document.querySelector<HTMLElement>('.caseMapCard');
        const mapViewport = document.querySelector<HTMLElement>('.caseMapViewport');
        const toggle = document.querySelector<HTMLElement>('.caseMapToggle');
        const gpsText = document.querySelector<HTMLElement>('.caseMapGps')?.textContent?.trim() ?? '';
        const h2Rect = h2?.getBoundingClientRect();
        const cardRect = mapCard?.getBoundingClientRect();
        const toggleRect = toggle?.getBoundingClientRect();
        return {
          h2Top: h2Rect ? Math.round(h2Rect.top * 10) / 10 : null,
          scrollY: Math.round(window.scrollY * 10) / 10,
          cardHeight: cardRect ? Math.round(cardRect.height * 10) / 10 : 0,
          hasViewport: Boolean(mapViewport),
          toggleHeight: toggleRect ? Math.round(toggleRect.height) : 0,
          toggleText: toggle?.textContent?.trim() ?? '',
          gpsText,
          mapBelowCandidates: Boolean(h2Rect && cardRect && cardRect.top > h2Rect.bottom),
          focused: document.activeElement?.id === 'case-candidates-title',
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });

      const beforeRelease = await measure();
      expect(beforeRelease.mapBelowCandidates, `${cfg.tag}: map card must be below #case-candidates-title`).toBe(true);
      expect(beforeRelease.toggleHeight, `${cfg.tag}: toggle height >= 44px while loading`).toBeGreaterThanOrEqual(44);
      expect(beforeRelease.toggleText).toContain('Đang tải tuyến');
      if (!hasGps) {
        expect(beforeRelease.gpsText).toBe('Ảnh đang chọn chưa có tọa độ GPS để ghim lên bản đồ.');
        expect(beforeRelease.hasViewport, `${cfg.tag}: no empty giant map box while loading without GPS`).toBe(false);
      }

      // Release GET /company/road-map AFTER focus has settled on Ứng viên định tuyến
      releaseRoadMap();
      await expect.poll(async () => page.evaluate(() => document.querySelector('.caseMapToggle')?.textContent?.trim() ?? ''), {timeout: 5000})
        .not.toContain('Đang tải tuyến');
      await page.waitForTimeout(150);

      const afterRelease = await measure();
      console.log(`[2.2c-D][cases-hold][${cfg.tag}] h2Top(${beforeRelease.h2Top}->${afterRelease.h2Top}) scrollY(${beforeRelease.scrollY}->${afterRelease.scrollY}) cardH(${beforeRelease.cardHeight}->${afterRelease.cardHeight}) vp=${afterRelease.hasViewport} toggle="${afterRelease.toggleText}"`);

      expect(Math.abs((afterRelease.h2Top ?? 0) - (beforeRelease.h2Top ?? 0)), `${cfg.tag}: H2 shift <= 2px`).toBeLessThanOrEqual(2);
      expect(Math.abs(afterRelease.scrollY - beforeRelease.scrollY), `${cfg.tag}: scrollY shift <= 2px`).toBeLessThanOrEqual(2);
      expect(afterRelease.toggleHeight, `${cfg.tag}: toggle height >= 44px after load`).toBeGreaterThanOrEqual(44);
      expect(afterRelease.focused, `${cfg.tag}: focus remains on #case-candidates-title`).toBe(true);
      expect(afterRelease.overflowX, `${cfg.tag}: overflowX <= 1`).toBeLessThanOrEqual(1);

      if (cfg.scenario === 'empty' || cfg.scenario === 'nogps-empty') {
        expect(afterRelease.toggleText).toBe('Chưa có dữ liệu mạng tuyến');
      } else if (cfg.scenario === 'nogps-503') {
        expect(afterRelease.toggleText).toBe('Thử tải lại');
        await expect(page.locator('.caseMapCard')).toContainText('Không tải được lớp mạng tuyến công ty.');
      } else {
        expect(afterRelease.toggleText).toContain('Mạng tuyến (12)');
      }

      if (cfg.scenario === 'nogps-empty' || cfg.scenario === 'nogps-503') {
        expect(afterRelease.hasViewport, `${cfg.tag}: no giant blank map box when empty/503 without GPS`).toBe(false);
        expect(afterRelease.cardHeight, `${cfg.tag}: compact map card (< 320px)`).toBeLessThan(320);
      } else {
        expect(afterRelease.hasViewport, `${cfg.tag}: map viewport mounts when GPS or routes exist`).toBe(true);
      }

      // Real Tab from #case-candidates-title lands on copy button inside candidates
      await page.keyboard.press('Tab');
      const tabActive = await page.evaluate(() => ({
        tag: document.activeElement?.tagName ?? '',
        label: document.activeElement?.getAttribute('aria-label') ?? '',
      }));
      expect(tabActive.tag).toBe('BUTTON');
      expect(tabActive.label).toContain('Sao chép mã phản ánh đã chọn');

      if (cfg.w >= 1280) {
        await checkDom(page, info, `d-cases-hold-${cfg.tag}`);
      } else {
        await page.screenshot({path: info.outputPath(`d-cases-hold-${cfg.tag}.png`)});
      }

      // On 503 case, verify clicking "Thử tải lại" recovers 200 routes and keeps focus on enabled toggle without shifting H2
      if (cfg.scenario === 'nogps-503') {
        const beforeRetry = await measure();
        const retryBtn = page.locator('.caseMapToggle', {hasText: 'Thử tải lại'});
        await retryBtn.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.caseMapToggle')).toContainText('Mạng tuyến (12)', {timeout: 5000});
        await expect(page.locator('.caseMapViewport')).toBeVisible({timeout: 5000});
        const afterRetry = await measure();
        const activeAfterRetry = await page.evaluate(() => ({
          tag: document.activeElement?.tagName ?? '',
          text: document.activeElement?.textContent?.trim() ?? '',
        }));
        expect(activeAfterRetry.tag, `${cfg.tag}: retry 503->200 routes must not drop focus to BODY`).toBe('BUTTON');
        expect(activeAfterRetry.text).toContain('Mạng tuyến (12)');
        expect(Math.abs((afterRetry.h2Top ?? 0) - (beforeRetry.h2Top ?? 0)), `${cfg.tag}: retry H2 shift <= 2px`).toBeLessThanOrEqual(2);
        await checkDom(page, info, `d-cases-hold-${cfg.tag}-recovered`);
      }

      const unexpected = errors.filter(e =>
        !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e)
        && !(cfg.scenario === 'nogps-503' && /^503 \/api\/v1\/company\/road-map/.test(e))
        && !(!hasGps && /^404 \/api\/v1\/projects\/[^/]+\/road-geometry-submission/.test(e)),
      );
      expect(unexpected, `${cfg.tag}: unexpected errors`).toEqual([]);
    });
  }

  for (const cfg of [
    {w: 1280, h: 800, rm: 'no-preference' as const, tag: '1280-normal'},
    {w: 1440, h: 900, rm: 'reduce' as const, tag: '1440-reduce'},
    {w: 390, h: 844, rm: 'no-preference' as const, tag: '390-normal'},
    {w: 390, h: 844, rm: 'reduce' as const, tag: '390-reduce'},
  ]) {
    test(`${cfg.tag} — 503 lặp, 503->200 rỗng/có tuyến giữ focus (không về BODY khi đang tải), Tab thật sang sau bản đồ, 0px drift 390, và 403 chỉ đọc`, async ({page}, info) => {
      await page.setViewportSize({width: cfg.w, height: cfg.h});
      await page.emulateMedia({reducedMotion: cfg.rm});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      let mode: '503' | 'empty' | 'slow-routes' | 'routes' | '403' = '503';
      let releaseSlow!: () => void;
      let slowGate = new Promise<void>(resolve => { releaseSlow = resolve; });
      const resetSlowGate = () => {
        slowGate = new Promise<void>(resolve => { releaseSlow = resolve; });
      };
      let roadMapRequests = 0;

      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: D_CASE,
            projectId: D_PROJECT,
            status: 'ASSIGNED',
            version: 'v1',
            createdAt: '2026-12-01T08:00:00Z',
            reportIds: [D_REPORT],
            defectIds: [],
            verificationMethod: 'FIELD',
          }),
        });
      });
      await page.route(url => url.pathname === `/api/v1/projects/${D_PROJECT}/road-geometry-submission`, async route => {
        await route.fulfill({status: 404, contentType: 'application/json', body: JSON.stringify({message: 'Not found'})});
      });
      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/reports`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [{
              caseId: D_CASE,
              reportId: D_REPORT,
              reporterDisplayName: 'Cán bộ tuần đường',
              description: 'Kiểm tra focus retry 503, Tab thật sau bản đồ và 403 chỉ đọc.',
              receivedAt: '2026-12-01T08:30:00Z',
              originalEvidence: [{
                evidenceId: D_PHOTO_NOGPS,
                contentPath: `/api/v1/cases/${D_CASE}/reports/${D_REPORT}/evidence/${D_PHOTO_NOGPS}/content`,
                capturedAt: '2026-12-01T08:15:00Z',
              }],
              supplements: [],
            }],
          }),
        });
      });
      // Include one history decision so there is a real focusable control AFTER .caseMapCard for Tab testing.
      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/routing-decisions`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [{
              decisionId: 'de000001-0001-4000-8000-000000000001',
              reportId: D_REPORT,
              outcome: 'ASSIGN_PROJECT',
              reason: 'Đối chiếu thực địa tại đoạn Kênh Đông.',
              decidedAt: '2026-12-01T09:00:00Z',
              state: 'ACTIVE',
            }],
          }),
        });
      });
      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/routing-candidates`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            source: {caseId: D_CASE, caseVersion: 'v1', reportId: D_REPORT, evidenceId: D_PHOTO_NOGPS},
            evaluationVersion: 'eval-1',
            missingReasons: ['GPS_MISSING'],
            candidates: [],
          }),
        });
      });
      await page.route(url => url.pathname.includes('/evidence/') && url.pathname.endsWith('/content'), async route => {
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0sQAAAAASUVORK5CYII=', 'base64');
        await route.fulfill({status: 200, contentType: 'image/png', body: png});
      });
      const sampleRoutes = [{
        routeVersionId: '5e000001-0001-4000-8000-000000000010',
        code: 'KD-01',
        name: 'Đoạn tuyến 1',
        wgs84Geometry: {type: 'LineString', coordinates: [[106.7, 10.77], [106.705, 10.775]]},
      }];
      await page.route(url => url.pathname === '/api/v1/company/road-map', async route => {
        roadMapRequests += 1;
        if (mode === 'slow-routes') {
          await slowGate;
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({routes: sampleRoutes})});
          return;
        }
        if (mode === 'routes') {
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({routes: sampleRoutes})});
          return;
        }
        if (mode === '503') {
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Unavailable'})});
          return;
        }
        if (mode === '403') {
          await route.fulfill({status: 403, contentType: 'application/json', body: JSON.stringify({message: 'Forbidden'})});
          return;
        }
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({routes: []})});
      });

      // 1) Initial 503 -> Retry repeated 503 keeps focus on same Retry button
      await page.goto(`http://127.0.0.1:4177/#/${D_PROJECT}/cases/${D_CASE}`);
      const retryBtn = page.locator('.caseMapToggle', {hasText: 'Thử tải lại'});
      await expect(retryBtn).toBeVisible({timeout: 15000});
      await retryBtn.focus();
      const yBeforeRepeat = await page.evaluate(() => Math.round(window.scrollY));
      await page.keyboard.press('Enter');
      await expect(retryBtn).toBeVisible({timeout: 5000});
      await page.waitForTimeout(80);
      const afterRepeat = await page.evaluate(() => ({
        tag: document.activeElement?.tagName ?? '',
        text: document.activeElement?.textContent?.trim() ?? '',
        y: Math.round(window.scrollY),
      }));
      expect(afterRepeat.tag, `${cfg.tag}: repeated 503 keeps focus on retry button`).toBe('BUTTON');
      expect(afterRepeat.text).toBe('Thử tải lại');
      expect(Math.abs(afterRepeat.y - yBeforeRepeat), `${cfg.tag}: repeated 503 no scroll jump`).toBeLessThanOrEqual(2);

      // 2) Retry 503 -> 200 empty: button becomes disabled, focus moves to #case-map-title (NOT BODY) with preventScroll
      mode = 'empty';
      await retryBtn.focus();
      const yBeforeEmpty = await page.evaluate(() => Math.round(window.scrollY));
      await page.keyboard.press('Enter');
      await expect(page.locator('.caseMapToggle')).toContainText('Chưa có dữ liệu mạng tuyến', {timeout: 5000});
      await page.waitForTimeout(80);
      const afterEmpty = await page.evaluate(() => ({
        id: document.activeElement?.id ?? '',
        tag: document.activeElement?.tagName ?? '',
        y: Math.round(window.scrollY),
        maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
        hasViewport: Boolean(document.querySelector('.caseMapViewport')),
      }));
      expect(afterEmpty.tag, `${cfg.tag}: 503->200 empty must not drop focus to BODY`).not.toBe('BODY');
      expect(afterEmpty.id, `${cfg.tag}: 503->200 empty focuses #case-map-title`).toBe('case-map-title');
      expect(Math.abs(afterEmpty.y - Math.min(yBeforeEmpty, afterEmpty.maxScroll)), `${cfg.tag}: preventScroll keeps scrollY`).toBeLessThanOrEqual(2);
      expect(afterEmpty.hasViewport).toBe(false);

      // 3) Held slow retry -> focus STAYS on button while pending (NOT BODY), double Enter guarded,
      //    real Tab moves to control AFTER map, and releasing 200 routes does NOT steal focus or shift scrollY/H2 on 390!
      mode = '503';
      await page.reload();
      await expect(retryBtn).toBeVisible({timeout: 15000});
      resetSlowGate();
      mode = 'slow-routes';
      await retryBtn.scrollIntoViewIfNeeded();
      await retryBtn.focus();
      const reqsBeforeRetry = roadMapRequests;
      await page.keyboard.press('Enter');
      await expect(page.locator('.caseMapToggle')).toContainText('Đang tải tuyến', {timeout: 5000});

      const whilePending = await page.evaluate(() => ({
        tag: document.activeElement?.tagName ?? '',
        text: document.activeElement?.textContent?.trim() ?? '',
        ariaDisabled: document.activeElement?.getAttribute('aria-disabled') ?? '',
        y: Math.round(window.scrollY),
        mapTitleTop: Math.round((document.getElementById('case-map-title')?.getBoundingClientRect().top ?? 0) * 10) / 10,
      }));
      expect(whilePending.tag, `${cfg.tag}: pending retry must keep focus on BUTTON (not BODY)`).toBe('BUTTON');
      expect(whilePending.text).toContain('Đang tải tuyến');
      expect(whilePending.ariaDisabled).toBe('true');

      // Double Enter while pending must be guarded (no second request)
      await page.keyboard.press('Enter');
      await page.waitForTimeout(60);
      expect(roadMapRequests, `${cfg.tag}: aria-disabled guard blocks duplicate request`).toBe(reqsBeforeRetry + 1);

      // Real Tab from pending button moves to real control AFTER .caseMapCard (inside .caseHistory)
      await page.keyboard.press('Tab');
      const afterPendingTab = await page.evaluate(() => {
        const el = document.activeElement;
        return {
          tag: el?.tagName ?? '',
          inHistory: Boolean(el && document.querySelector('.caseHistory')?.contains(el)),
          label: el?.getAttribute('aria-label') ?? el?.textContent?.trim() ?? '',
        };
      });
      expect(afterPendingTab.tag, `${cfg.tag}: Tab during pending lands on real BUTTON`).toBe('BUTTON');
      expect(afterPendingTab.inHistory, `${cfg.tag}: Tab target is in .caseHistory after map`).toBe(true);

      // Release 200 routes -> focus must NOT be stolen back to map button/heading
      releaseSlow();
      await expect(page.locator('.caseMapToggle')).toContainText('Mạng tuyến (1)', {timeout: 5000});
      await expect(page.locator('.caseMapViewport')).toBeVisible({timeout: 5000});
      await page.waitForTimeout(100);
      const afterSlowRelease = await page.evaluate(() => {
        const el = document.activeElement;
        return {
          inHistory: Boolean(el && document.querySelector('.caseHistory')?.contains(el)),
          y: Math.round(window.scrollY),
          mapTitleTop: Math.round((document.getElementById('case-map-title')?.getBoundingClientRect().top ?? 0) * 10) / 10,
        };
      });
      expect(afterSlowRelease.inHistory, `${cfg.tag}: settling 200 routes must not steal focus from user`).toBe(true);

      // 4) Unselected photo + 503 -> Retry -> 200 routes: verify 0px scrollY & mapTitleTop drift (especially on 390x844)
      mode = '503';
      await page.reload();
      await expect(retryBtn).toBeVisible({timeout: 15000});
      mode = 'routes';
      await retryBtn.scrollIntoViewIfNeeded();
      await page.waitForTimeout(60);
      await retryBtn.focus();
      const beforeRoutes = await page.evaluate(() => ({
        y: Math.round(window.scrollY),
        mapTitleTop: Math.round((document.getElementById('case-map-title')?.getBoundingClientRect().top ?? 0) * 10) / 10,
      }));
      await page.keyboard.press('Enter');
      await expect(page.locator('.caseMapToggle')).toContainText('Mạng tuyến (1)', {timeout: 5000});
      await expect(page.locator('.caseMapViewport')).toBeVisible({timeout: 5000});
      await page.waitForTimeout(150);
      const afterRoutes = await page.evaluate(() => ({
        tag: document.activeElement?.tagName ?? '',
        text: document.activeElement?.textContent?.trim() ?? '',
        y: Math.round(window.scrollY),
        mapTitleTop: Math.round((document.getElementById('case-map-title')?.getBoundingClientRect().top ?? 0) * 10) / 10,
      }));
      expect(afterRoutes.tag).toBe('BUTTON');
      expect(afterRoutes.text).toContain('Mạng tuyến (1)');
      expect(Math.abs(afterRoutes.y - beforeRoutes.y), `${cfg.tag}: 503->200 routes scrollY drift <= 2px (before=${beforeRoutes.y}, after=${afterRoutes.y})`).toBeLessThanOrEqual(2);
      expect(Math.abs(afterRoutes.mapTitleTop - beforeRoutes.mapTitleTop), `${cfg.tag}: 503->200 routes mapTitleTop drift <= 2px (before=${beforeRoutes.mapTitleTop}, after=${afterRoutes.mapTitleTop})`).toBeLessThanOrEqual(2);

      // 5) 403 read-only permission denial: single clear Vietnamese message (no duplicate), no retry button, no raw 403, compact card, candidates above map
      mode = '403';
      await page.reload();
      await expect(page.locator('.caseMapCard')).toContainText('Không có quyền xem lớp mạng tuyến công ty.', {timeout: 15000});
      await expect(page.locator('.caseMapToggle')).toHaveCount(0);
      const forbiddenMetrics = await page.evaluate(() => {
        const card = document.querySelector<HTMLElement>('.caseMapCard');
        const h2 = document.getElementById('case-candidates-title');
        const cardRect = card?.getBoundingClientRect();
        const h2Rect = h2?.getBoundingClientRect();
        const text = card?.textContent ?? '';
        const permMatches = text.match(/không có quyền/gi) ?? [];
        return {
          text,
          permCount: permMatches.length,
          cardHeight: cardRect ? Math.round(cardRect.height) : 0,
          hasViewport: Boolean(document.querySelector('.caseMapViewport')),
          mapBelowCandidates: Boolean(h2Rect && cardRect && cardRect.top > h2Rect.bottom),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(forbiddenMetrics.text).not.toContain('403');
      expect(forbiddenMetrics.permCount, `${cfg.tag}: permission reason shown once (no duplicate)`).toBe(1);
      expect(forbiddenMetrics.hasViewport).toBe(false);
      expect(forbiddenMetrics.cardHeight).toBeLessThan(320);
      expect(forbiddenMetrics.mapBelowCandidates).toBe(true);
      expect(forbiddenMetrics.overflowX).toBeLessThanOrEqual(1);

      if (cfg.w >= 1280) {
        await checkDom(page, info, `d-cases-403-${cfg.tag}`);
      } else {
        await page.screenshot({path: info.outputPath(`d-cases-403-${cfg.tag}.png`)});
      }

      const unexpected = errors.filter(e =>
        !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e)
        && !/^503 \/api\/v1\/company\/road-map/.test(e)
        && !/^403 \/api\/v1\/company\/road-map/.test(e)
        && !/^404 \/api\/v1\/projects\/[^/]+\/road-geometry-submission/.test(e),
      );
      expect(unexpected, `${cfg.tag}: unexpected errors`).toEqual([]);
    });
  }

  for (const cfg of [
    {w: 1280, h: 800, tag: '1280-gps'},
    {w: 390, h: 844, tag: '390-gps'},
  ]) {
    test(`${cfg.tag} — ảnh có GPS + mạng tuyến 503/403 vẫn vẽ ghim bản đồ và báo rõ lớp lỗi đúng một lần`, async ({page}, info) => {
      await page.setViewportSize({width: cfg.w, height: cfg.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      let mapMode: '503' | '403' = '503';
      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: D_CASE, projectId: D_PROJECT, status: 'ASSIGNED', version: 'v1',
            createdAt: '2026-12-01T08:00:00Z', reportIds: [D_REPORT], defectIds: [], verificationMethod: 'FIELD',
          }),
        });
      });
      await page.route(url => url.pathname === `/api/v1/projects/${D_PROJECT}/road-geometry-submission`, async route => {
        await route.fulfill({status: 404, contentType: 'application/json', body: JSON.stringify({message: 'Not found'})});
      });
      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/reports`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [{
              caseId: D_CASE, reportId: D_REPORT, reporterDisplayName: 'Cán bộ tuần đường',
              description: 'Ảnh có GPS kiểm tra 503 và 403 lớp mạng tuyến.',
              receivedAt: '2026-12-01T08:30:00Z',
              originalEvidence: [{
                evidenceId: D_PHOTO_GPS,
                contentPath: `/api/v1/cases/${D_CASE}/reports/${D_REPORT}/evidence/${D_PHOTO_GPS}/content`,
                capturedAt: '2026-12-01T08:15:00Z',
                locationSource: 'EXIF',
                location: {latitude: 10.776889, longitude: 106.700806, accuracyMeters: 4},
              }],
              supplements: [],
            }],
          }),
        });
      });
      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/routing-decisions`, async route => {
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
      });
      await page.route(url => url.pathname === `/api/v1/cases/${D_CASE}/routing-candidates`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            source: {caseId: D_CASE, caseVersion: 'v1', reportId: D_REPORT, evidenceId: D_PHOTO_GPS},
            evaluationVersion: 'eval-1', missingReasons: [],
            candidates: [{
              route: {routeVersionId: '5e000001-0001-4000-8000-000000000001', versionNo: 2, projectName: 'Duong Kenh Dong', roadSectionId: '5e000001-0001-4000-8000-000000000002', roadSectionName: 'Đoạn Kênh Đông'},
              distanceMeters: 14.5, responsibility: 'MATCHED', missingReasons: [],
            }],
          }),
        });
      });
      await page.route(url => url.pathname.includes('/evidence/') && url.pathname.endsWith('/content'), async route => {
        const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7Z0sQAAAAASUVORK5CYII=', 'base64');
        await route.fulfill({status: 200, contentType: 'image/png', body: png});
      });
      await page.route(url => url.pathname === '/api/v1/company/road-map', async route => {
        await route.fulfill({
          status: mapMode === '503' ? 503 : 403,
          contentType: 'application/json',
          body: JSON.stringify({message: mapMode === '503' ? 'Unavailable' : 'Forbidden'}),
        });
      });

      // 1) GPS photo + 503: map viewport renders GPS pin AND clearly states company road-map layer failed next to Retry
      await page.goto(`http://127.0.0.1:4177/#/${D_PROJECT}/cases/${D_CASE}`);
      const compareBtn = page.getByRole('button', {name: /Đối chiếu theo ảnh/i}).first();
      await expect(compareBtn).toBeVisible({timeout: 15000});
      await compareBtn.click();
      await expect(page.locator('.caseMapViewport')).toBeVisible({timeout: 10000});
      await expect(page.locator('.caseMapToggle')).toContainText('Thử tải lại');
      await expect(page.locator('.caseMapCard')).toContainText('Không tải được lớp mạng tuyến công ty.');
      await expect(page.locator('.caseMapGps')).toContainText('10.776889, 106.700806');
      if (cfg.w >= 1280) await checkDom(page, info, `d-cases-gps-503-${cfg.tag}`);

      // 2) GPS photo + 403: map viewport STILL renders GPS pin, no Retry button, single Vietnamese permission notice
      mapMode = '403';
      await page.reload();
      await expect(compareBtn).toBeVisible({timeout: 15000});
      await compareBtn.click();
      await expect(page.locator('.caseMapViewport')).toBeVisible({timeout: 10000});
      await expect(page.locator('.caseMapToggle')).toHaveCount(0);
      const gps403 = await page.evaluate(() => {
        const text = document.querySelector('.caseMapCard')?.textContent ?? '';
        return {
          text,
          permCount: (text.match(/không có quyền/gi) ?? []).length,
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      expect(gps403.text).toContain('Không có quyền xem lớp mạng tuyến công ty.');
      expect(gps403.permCount).toBe(1);
      expect(gps403.text).not.toContain('403');
      expect(gps403.overflowX).toBeLessThanOrEqual(1);
      if (cfg.w >= 1280) {
        await checkDom(page, info, `d-cases-gps-403-${cfg.tag}`);
      } else {
        await page.screenshot({path: info.outputPath(`d-cases-gps-403-${cfg.tag}.png`)});
      }

      const unexpected = errors.filter(e =>
        !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e)
        && !/^503 \/api\/v1\/company\/road-map/.test(e)
        && !/^403 \/api\/v1\/company\/road-map/.test(e)
        && !/^404 \/api\/v1\/projects\/[^/]+\/road-geometry-submission/.test(e),
      );
      expect(unexpected, `${cfg.tag}: unexpected errors`).toEqual([]);
    });
  }

  for (const geomScenario of ['success', 'empty', 'error-503'] as const) {
    test(`Reports Tổng hợp 390x844 — wheel vào đầu Chỉ số chi tiết bổ sung trước khi hình học tuyến (${geomScenario}) trả về giữ 0px drift`, async ({page}, info) => {
      await page.setViewportSize({width: 390, height: 844});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      let releaseGeom!: () => void;
      const geomGate = new Promise<void>(resolve => { releaseGeom = resolve; });

      await page.route(url => url.pathname === `/api/v1/projects/${D_PROJECT}/road-geometry-submission`, async route => {
        await geomGate;
        if (geomScenario === 'empty') {
          await route.fulfill({status: 404, contentType: 'application/json', body: JSON.stringify({message: 'Not found'})});
          return;
        }
        if (geomScenario === 'error-503') {
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Unavailable'})});
          return;
        }
        await route.continue();
      });

      await page.goto(`http://127.0.0.1:4177/#/${D_PROJECT}/reports?from=2026-11-01&to=2026-12-31`);
      const secHeading = page.locator('.reportSecondaryCol h2');
      await expect(secHeading).toBeVisible({timeout: 15000});
      await expect(page.locator('.reportRouteMapCol')).toContainText('Đang tải hình học tuyến');

      // User scrolls with REAL wheel to the TOP of "Chỉ số chi tiết bổ sung" while map geometry is still loading
      await page.mouse.move(195, 420);
      for (let i = 0; i < 8; i++) {
        const top = await secHeading.evaluate(el => el.getBoundingClientRect().top);
        if (top >= 80 && top <= 360) break;
        await page.mouse.wheel(0, top > 360 ? 320 : -240);
        await page.waitForTimeout(40);
      }

      const measure = () => page.evaluate(() => {
        const h2 = document.querySelector<HTMLElement>('.reportSecondaryCol h2');
        const firstCard = document.querySelector<HTMLElement>('.reportSecondaryCol .reportSecCard');
        const mapCol = document.querySelector<HTMLElement>('.reportRouteMapCol');
        const h2Rect = h2?.getBoundingClientRect();
        const cardRect = firstCard?.getBoundingClientRect();
        const mapRect = mapCol?.getBoundingClientRect();
        return {
          y: Math.round(window.scrollY * 10) / 10,
          h2Top: h2Rect ? Math.round(h2Rect.top * 10) / 10 : null,
          firstCardTop: cardRect ? Math.round(cardRect.top * 10) / 10 : null,
          mapColH: mapRect ? Math.round(mapRect.height * 10) / 10 : 0,
          mapBelowMetrics: Boolean(h2Rect && mapRect && mapRect.top > h2Rect.bottom),
          overflowX: document.documentElement.scrollWidth - window.innerWidth,
        };
      });

      const beforeRelease = await measure();
      expect(beforeRelease.mapBelowMetrics, `${geomScenario}: secondary metrics must precede late-loading map in 1-col layout`).toBe(true);
      expect(beforeRelease.h2Top!).toBeGreaterThanOrEqual(64);
      expect(beforeRelease.h2Top!).toBeLessThanOrEqual(420);

      releaseGeom();
      if (geomScenario === 'success') {
        await expect(page.locator('.reportRouteMapCol .routeMap')).toBeVisible({timeout: 15000});
      } else if (geomScenario === 'empty') {
        await expect(page.locator('.reportRouteMapCol')).toContainText('chưa có dữ liệu tọa độ WGS84', {timeout: 10000});
      } else {
        await expect(page.locator('.reportRouteMapCol [role="alert"]')).toBeVisible({timeout: 10000});
      }
      await page.waitForTimeout(150);

      const afterRelease = await measure();
      console.log(`[2.2c-D][reports-summary-wheel][${geomScenario}] h2Top(${beforeRelease.h2Top}->${afterRelease.h2Top}) firstCard(${beforeRelease.firstCardTop}->${afterRelease.firstCardTop}) scrollY(${beforeRelease.y}->${afterRelease.y}) mapColH(${beforeRelease.mapColH}->${afterRelease.mapColH})`);

      expect(Math.abs((afterRelease.h2Top ?? 0) - (beforeRelease.h2Top ?? 0)), `${geomScenario}: heading must stay 0px drift`).toBeLessThanOrEqual(2);
      expect(Math.abs((afterRelease.firstCardTop ?? 0) - (beforeRelease.firstCardTop ?? 0)), `${geomScenario}: first card must stay 0px drift`).toBeLessThanOrEqual(2);
      expect(Math.abs(afterRelease.y - beforeRelease.y), `${geomScenario}: scrollY must stay 0px drift`).toBeLessThanOrEqual(2);
      expect(afterRelease.overflowX).toBeLessThanOrEqual(1);
      await page.screenshot({path: info.outputPath(`d-reports-wheel-390-${geomScenario}.png`)});

      const unexpected = errors.filter(e =>
        !/^403 \/api\/v1\/projects\/[^/]+\/exports$/.test(e)
        && !(geomScenario === 'empty' && /^404 \/api\/v1\/projects\/[^/]+\/road-geometry-submission/.test(e))
        && !(geomScenario === 'error-503' && /^503 \/api\/v1\/projects\/[^/]+\/road-geometry-submission/.test(e)),
      );
      expect(unexpected, `${geomScenario}: unexpected errors`).toEqual([]);
    });
  }
});
