import {expect, test, type Page, type TestInfo} from '@playwright/test';
import {checkDom, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

async function waitForDashboardReady(page: Page) {
  await expect(page.locator('.supDashboard[data-route-ready="true"]')).toBeVisible({timeout: 15000});
  await expect(page.locator('.supDashCard, .supDashRow').first()).toBeVisible({timeout: 10000});
}

async function applyDashboardFilterAndCards(page: Page, query: string) {
  const search = page.getByRole('searchbox', {name: 'Tìm dự án'});
  await expect(search).toBeVisible();
  await search.fill(query);
  const cardsBtn = page.getByRole('button', {name: 'Xem dạng lưới thẻ'});
  await cardsBtn.click();
  await expect(cardsBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.supDashCard').first()).toBeVisible();
  await expect(page.locator('.supDashboard[data-route-ready="true"]')).toBeVisible({timeout: 15000});
}

async function alignLastCardTop(page: Page, desiredTop: number) {
  return page.evaluate(targetTop => {
    const cards = [...document.querySelectorAll<HTMLElement>('.supDashCard')];
    const last = cards[cards.length - 1];
    if (!last) return null;
    const rect = last.getBoundingClientRect();
    const nextY = Math.max(0, Math.round(window.scrollY + (rect.top - targetTop)));
    window.scrollTo(0, nextY);
    return new Promise<{
      scrollY: number;
      cardTop: number;
      anchorKey: string;
      href: string;
      entryId: string | null;
      hash: string;
    } | null>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const settled = last.getBoundingClientRect();
        const link = last.querySelector<HTMLAnchorElement>('a[data-scroll-focus="true"]');
        resolve({
          scrollY: window.scrollY,
          cardTop: Math.round(settled.top),
          anchorKey: last.getAttribute('data-scroll-anchor') ?? '',
          href: link?.getAttribute('href') ?? '',
          entryId: (history.state && typeof history.state === 'object' ? history.state.__rgEntryId : null) ?? null,
          hash: location.hash,
        });
      }));
    });
  }, desiredTop);
}

async function measureAnchorAndFocus(page: Page, anchorKey: string) {
  return page.evaluate(key => {
    const el = document.querySelector<HTMLElement>(`[data-scroll-anchor="${CSS.escape(key)}"]`);
    const rect = el?.getBoundingClientRect();
    const active = document.activeElement as HTMLElement | null;
    return {
      scrollY: window.scrollY,
      cardTop: rect ? Math.round(rect.top) : null,
      inViewport: rect ? rect.top >= 0 && rect.bottom <= window.innerHeight + 2 : false,
      activeTag: active?.tagName ?? '',
      activeHref: active?.getAttribute?.('href') ?? '',
      activeText: active?.textContent?.trim() ?? '',
      entryId: (history.state && typeof history.state === 'object' ? history.state.__rgEntryId : null) ?? null,
      hash: location.hash,
    };
  }, anchorKey);
}

async function runDockerHistoryMatrix(
  page: Page,
  info: TestInfo,
  tag: string,
  targetTopA: number,
  targetTopB: number,
) {
  await openSupervisor(page);
  const errors = observeUnexpectedErrors(page);

  await page.goto('http://127.0.0.1:4177/#/dashboard');
  await waitForDashboardReady(page);

  // 1. Entry A: filter "Kiểm thử" + cards view, verify replaceState preserves __rgEntryId
  const entryIdBeforeFilter = await page.evaluate(() => history.state?.__rgEntryId ?? null);
  expect(entryIdBeforeFilter).toBeTruthy();

  await applyDashboardFilterAndCards(page, 'Kiểm thử');
  const entryIdAfterFilter = await page.evaluate(() => history.state?.__rgEntryId ?? null);
  expect(entryIdAfterFilter).toBe(entryIdBeforeFilter);

  const beforeA = await alignLastCardTop(page, targetTopA);
  expect(beforeA).not.toBeNull();
  expect(beforeA!.anchorKey).toBeTruthy();
  expect(beforeA!.href).toBeTruthy();

  // Click last card link -> Project detail P1 (forward nav should go to y=0 & focus H1)
  await page.locator(`[data-scroll-anchor="${beforeA!.anchorKey}"] a[data-scroll-focus="true"]`).click();
  await expect(page).toHaveURL(/#\/[^/]+\/project/);
  await expect(page.locator('main h1').first()).toBeVisible();
  await page.waitForTimeout(120);
  const atP1 = await page.evaluate(() => ({
    scrollY: window.scrollY,
    activeTag: document.activeElement?.tagName ?? '',
  }));
  expect(atP1.scrollY).toBe(0);
  expect(atP1.activeTag).toBe('H1');

  // 2. Navigate forward to Dashboard via sidebar wordmark -> re-apply EXACT SAME filter & cards view -> Entry B (same URL as A!)
  await page.locator('.supRail a.supWordmark').click();
  await waitForDashboardReady(page);
  await applyDashboardFilterAndCards(page, 'Kiểm thử');

  const beforeB = await alignLastCardTop(page, targetTopB);
  expect(beforeB).not.toBeNull();
  expect(beforeB!.hash).toBe(beforeA!.hash);
  expect(beforeB!.entryId).not.toBe(beforeA!.entryId);
  expect(Math.abs(beforeB!.cardTop - beforeA!.cardTop)).toBeGreaterThan(80);

  // Click last card link -> Project detail P2
  await page.locator(`[data-scroll-anchor="${beforeB!.anchorKey}"] a[data-scroll-focus="true"]`).click();
  await expect(page).toHaveURL(/#\/[^/]+\/project/);
  await expect(page.locator('main h1').first()).toBeVisible();

  // 3. Back (P2 -> B): should restore Entry B's cardTop (within 8px) and focus the clicked link
  await page.goBack();
  await waitForDashboardReady(page);
  await expect.poll(async () => {
    const m = await measureAnchorAndFocus(page, beforeB!.anchorKey);
    return m.activeTag === 'A' && m.activeHref === beforeB!.href && m.cardTop !== null && Math.abs(m.cardTop - beforeB!.cardTop) <= 8;
  }, {timeout: 5000}).toBe(true);

  const afterBackB = await measureAnchorAndFocus(page, beforeB!.anchorKey);
  expect(afterBackB.entryId).toBe(beforeB!.entryId);
  expect(Math.abs(afterBackB.cardTop! - beforeB!.cardTop)).toBeLessThanOrEqual(8);
  expect(afterBackB.activeTag).toBe('A');
  expect(afterBackB.activeHref).toBe(beforeB!.href);
  await checkDom(page, info, `history-back-entryB-${tag}`);

  // 4. Back twice (B -> P1 -> A): should restore Entry A's cardTop (distinct from B!) and focus the clicked link
  await page.goBack();
  await expect(page).toHaveURL(/#\/[^/]+\/project/);
  await page.goBack();
  await waitForDashboardReady(page);
  await expect.poll(async () => {
    const m = await measureAnchorAndFocus(page, beforeA!.anchorKey);
    return m.activeTag === 'A' && m.activeHref === beforeA!.href && m.cardTop !== null && Math.abs(m.cardTop - beforeA!.cardTop) <= 8;
  }, {timeout: 5000}).toBe(true);

  const afterBackA = await measureAnchorAndFocus(page, beforeA!.anchorKey);
  expect(afterBackA.entryId).toBe(beforeA!.entryId);
  expect(Math.abs(afterBackA.cardTop! - beforeA!.cardTop)).toBeLessThanOrEqual(8);
  expect(afterBackA.activeTag).toBe('A');
  expect(afterBackA.activeHref).toBe(beforeA!.href);
  await checkDom(page, info, `history-back-entryA-${tag}`);

  // 5. Forward twice (A -> P1 -> B): record every rAF frame and assert ZERO wrong-position card frames!
  await page.goForward();
  await expect(page).toHaveURL(/#\/[^/]+\/project/);
  await page.evaluate(anchorKey => {
    const samples: Array<{ready: string; top: number | null; y: number}> = [];
    (window as unknown as Record<string, unknown>).__rgFwdFrames = samples;
    (window as unknown as Record<string, unknown>).__rgFwdStop = false;
    const tick = () => {
      const dash = document.querySelector('.supDashboard');
      const card = document.querySelector<HTMLElement>(`[data-scroll-anchor="${CSS.escape(anchorKey)}"]`);
      const rect = card && card.getClientRects().length ? card.getBoundingClientRect() : null;
      samples.push({
        ready: dash?.getAttribute('data-route-ready') ?? 'detail',
        top: rect ? Math.round(rect.top) : null,
        y: Math.round(window.scrollY),
      });
      if (!(window as unknown as Record<string, unknown>).__rgFwdStop) {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  }, beforeB!.anchorKey);

  await page.goForward();
  await waitForDashboardReady(page);
  await expect.poll(async () => {
    const m = await measureAnchorAndFocus(page, beforeB!.anchorKey);
    return m.activeTag === 'A' && m.activeHref === beforeB!.href && m.cardTop !== null && Math.abs(m.cardTop - beforeB!.cardTop) <= 8;
  }, {timeout: 5000}).toBe(true);

  const fwdFrames = await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__rgFwdStop = true;
    return ((window as unknown as Record<string, unknown>).__rgFwdFrames as Array<{ready: string; top: number | null; y: number}>) ?? [];
  });
  const badCardFrames = fwdFrames.filter(f => f.top !== null && (f.ready !== 'true' || Math.abs(f.top - beforeB!.cardTop) > 8));
  expect(badCardFrames, `unexpected wrong-position card frames on Forward (${tag}): ${JSON.stringify(badCardFrames)}`).toEqual([]);

  const afterFwdB = await measureAnchorAndFocus(page, beforeB!.anchorKey);
  expect(afterFwdB.entryId).toBe(beforeB!.entryId);
  expect(Math.abs(afterFwdB.cardTop! - beforeB!.cardTop)).toBeLessThanOrEqual(8);
  await checkDom(page, info, `history-fwd-entryB-${tag}`);

  // 6. F5 reload preserves URL query (q & view)
  await page.reload();
  await waitForDashboardReady(page);
  await expect(page.getByRole('searchbox', {name: 'Tìm dự án'})).toHaveValue('Kiểm thử');
  await expect(page.getByRole('button', {name: 'Xem dạng lưới thẻ'})).toHaveAttribute('aria-pressed', 'true');

  // 7. Rapid consecutive route switches: no stuck opacity/transform, lands at y=0
  const rapidHashes = [
    `#/${beforeB!.anchorKey.replace('project:', '')}/project`,
    `#/${beforeB!.anchorKey.replace('project:', '')}/approvals`,
    `#/${beforeB!.anchorKey.replace('project:', '')}/personnel`,
    '#/dashboard',
  ];
  for (const h of rapidHashes) {
    await page.evaluate(next => { location.hash = next; }, h);
    await page.waitForTimeout(40);
  }
  await waitForDashboardReady(page);
  await page.waitForTimeout(420);
  const settledStyle = await page.evaluate(() => {
    const main = document.getElementById('sup-main');
    const first = main?.firstElementChild as HTMLElement | null;
    const cards = [...document.querySelectorAll<HTMLElement>('.rgKpiCard')];
    return {
      scrollY: window.scrollY,
      firstOpacity: first ? getComputedStyle(first).opacity : '1',
      minCardOpacity: cards.length ? Math.min(...cards.map(c => Number(getComputedStyle(c).opacity))) : 1,
    };
  });
  expect(settledStyle.scrollY).toBe(0);
  expect(Number(settledStyle.firstOpacity)).toBeGreaterThanOrEqual(0.99);
  expect(settledStyle.minCardOpacity).toBeGreaterThanOrEqual(0.99);

  expect(errors, 'unexpected console/page/network errors').toEqual([]);
}

test.describe('Task 2.1 [Docker] — History restore & forward nav matrix', () => {
  test('1280x800 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runDockerHistoryMatrix(page, info, '1280-normal', 390, 560);
  });

  test('1280x800 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runDockerHistoryMatrix(page, info, '1280-reduce', 390, 560);
  });

  test('1440x900 no-preference', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'no-preference'});
    await runDockerHistoryMatrix(page, info, '1440-normal', 440, 630);
  });

  test('1440x900 reduced-motion', async ({page}, info) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await runDockerHistoryMatrix(page, info, '1440-reduce', 440, 630);
  });
});

test.describe('Task 2.1 [Mock] — Slow load, user-scroll cancel, search-wins, missing-target, empty & error fallback', () => {
  test('slow-back (3900ms) restores once cleanly without skeleton jump + wheel cancel (1280 reduce & 1440 normal)', async ({page}, info) => {
    for (const cfg of [
      {width: 1280, height: 800, reducedMotion: 'reduce' as const, targetTop: 464, tag: '1280-reduce'},
      {width: 1440, height: 900, reducedMotion: 'no-preference' as const, targetTop: 522, tag: '1440-normal'},
    ]) {
      await page.setViewportSize({width: cfg.width, height: cfg.height});
      await page.emulateMedia({reducedMotion: cfg.reducedMotion});
      await openSupervisor(page);
      await page.goto('http://127.0.0.1:4177/#/dashboard');
      await waitForDashboardReady(page);

      // Filter "Có lỗi mở" + cards view so Dashboard renders <LoadingState> while overviews are pending
      await page.locator('.supDashToolbarRight').getByText('Có lỗi mở', {exact: true}).click();
      await page.getByRole('button', {name: 'Xem dạng lưới thẻ'}).click();
      await expect(page.locator('.supDashboard[data-route-ready="true"]')).toBeVisible({timeout: 15000});

      const cardCount = await page.locator('.supDashCard').count();
      test.skip(cardCount === 0, 'No open-defect projects in Docker seed');

      const before = await alignLastCardTop(page, cfg.targetTop);
      expect(before).not.toBeNull();

      await page.locator(`[data-scroll-anchor="${before!.anchorKey}"] a[data-scroll-focus="true"]`).click();
      await expect(page).toHaveURL(/#\/[^/]+\/project/);
      await expect(page.locator('.supDashboard')).toHaveCount(0);

      const isOverviewsUrl = (url: URL) => url.pathname.includes('/projects/overviews');
      let intercepted = 0;
      let responded = 0;
      await page.route(isOverviewsUrl, async route => {
        intercepted += 1;
        await new Promise(r => setTimeout(r, 3900));
        await route.continue();
        responded += 1;
      });

      // (a) Slow-back 3900ms (> old 3000ms timer): must wait for real readiness, no skeleton jump, restore <= 8px & focus link
      await page.goBack();
      await expect(page.locator('.supDashEmptyWrap .resourceLoading')).toBeVisible({timeout: 3000});
      // Confirm no premature skeleton scroll at 3200ms while still loading
      await page.waitForTimeout(3200);
      const midLoadingY = await page.evaluate(() => window.scrollY);
      expect(midLoadingY).toBe(0);

      await expect.poll(async () => {
        const m = await measureAnchorAndFocus(page, before!.anchorKey);
        return m.activeTag === 'A' && m.activeHref === before!.href && m.cardTop !== null && Math.abs(m.cardTop - before!.cardTop) <= 8;
      }, {timeout: 8000}).toBe(true);
      expect(intercepted).toBeGreaterThanOrEqual(1);
      expect(responded).toBeGreaterThanOrEqual(1);
      await checkDom(page, info, `history-mock-slow-back-${cfg.tag}`);

      // (b) Wheel during delayed load cancels restore
      await page.unroute(isOverviewsUrl);
      await page.route(isOverviewsUrl, async route => {
        await new Promise(r => setTimeout(r, 900));
        await route.continue();
      });
      await page.goForward();
      await expect(page).toHaveURL(/#\/[^/]+\/project/);
      await expect(page.locator('.supDashboard')).toHaveCount(0);
      await page.goBack();
      await expect(page.locator('.supDashEmptyWrap .resourceLoading')).toBeVisible({timeout: 3000});
      await page.mouse.move(cfg.width / 2, cfg.height / 2);
      await page.mouse.wheel(0, 120);
      await expect(page.locator('.supDashboard[data-route-ready="true"]')).toBeVisible({timeout: 10000});
      await page.waitForTimeout(200);
      const afterWheel = await measureAnchorAndFocus(page, before!.anchorKey);
      expect(afterWheel.activeHref).not.toBe(before!.href);
      await page.unroute(isOverviewsUrl);
    }
  });

  test('search-wins: clicking search & typing during delayed Back cancels restore (1280 & 1440)', async ({page}, info) => {
    for (const cfg of [
      {width: 1280, height: 800, tag: '1280'},
      {width: 1440, height: 900, tag: '1440'},
    ]) {
      await page.setViewportSize({width: cfg.width, height: cfg.height});
      await openSupervisor(page);
      await page.goto('http://127.0.0.1:4177/#/dashboard');
      await waitForDashboardReady(page);

      await page.locator('.supDashToolbarRight').getByText('Có lỗi mở', {exact: true}).click();
      await applyDashboardFilterAndCards(page, 'Kiểm thử');
      const cardCount = await page.locator('.supDashCard').count();
      test.skip(cardCount === 0, 'No open-defect Kiểm thử projects in Docker seed');

      const before = await alignLastCardTop(page, 464);
      expect(before).not.toBeNull();
      await page.locator(`[data-scroll-anchor="${before!.anchorKey}"] a[data-scroll-focus="true"]`).click();
      await expect(page).toHaveURL(/#\/[^/]+\/project/);
      await expect(page.locator('.supDashboard')).toHaveCount(0);

      const isOverviewsUrl = (url: URL) => url.pathname.includes('/projects/overviews');
      let intercepted = 0;
      await page.route(isOverviewsUrl, async route => {
        intercepted += 1;
        await new Promise(r => setTimeout(r, 1450));
        await route.continue();
      });

      await page.goBack();
      await expect(page.locator('.supDashEmptyWrap .resourceLoading')).toBeVisible({timeout: 3000});

      const search = page.getByRole('searchbox', {name: 'Tìm dự án'});
      await search.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Space');

      // Wait for delayed data to finish loading
      await expect(page.locator('.supDashboard[data-route-ready="true"]')).toBeVisible({timeout: 10000});
      await page.waitForTimeout(200);
      await page.keyboard.type('x');

      const state = await page.evaluate(() => {
        const input = document.querySelector<HTMLInputElement>('input[aria-label="Tìm dự án"]');
        return {
          value: input?.value ?? '',
          focused: document.activeElement === input,
          scrollY: window.scrollY,
        };
      });
      expect(intercepted).toBeGreaterThanOrEqual(1);
      expect(state.focused).toBe(true);
      expect(state.value.endsWith(' x')).toBe(true);
      expect(state.scrollY).toBeLessThan(300);
      await checkDom(page, info, `history-mock-search-wins-${cfg.tag}`);
      await page.unroute(isOverviewsUrl);
    }
  });

  test('missing-target: keeps scroll context and focuses a visible adjacent card link (1280 & 1440)', async ({page}, info) => {
    for (const cfg of [
      {width: 1280, height: 800, tag: '1280'},
      {width: 1440, height: 900, tag: '1440'},
    ]) {
      await page.setViewportSize({width: cfg.width, height: cfg.height});
      await openSupervisor(page);
      const isOverviewsUrl = (url: URL) => url.pathname.includes('/projects/overviews');
      const cachedOverviews = new Map<string, unknown>();
      const captureOverview = async (resp: {url: () => string; ok: () => boolean; json: () => Promise<unknown>}) => {
        if (resp.url().includes('/projects/overviews') && resp.ok()) {
          try { cachedOverviews.set(resp.url(), await resp.json()); } catch {}
        }
      };
      page.on('response', captureOverview);
      await page.goto('http://127.0.0.1:4177/#/dashboard');
      await waitForDashboardReady(page);
      page.off('response', captureOverview);

      await page.locator('.supDashToolbarRight').getByText('Có lỗi mở', {exact: true}).click();
      await applyDashboardFilterAndCards(page, 'Kiểm thử');
      const cardCount = await page.locator('.supDashCard').count();
      test.skip(cardCount < 2, 'Need >= 2 open-defect Kiểm thử projects in Docker seed');

      const before = await alignLastCardTop(page, 464);
      expect(before).not.toBeNull();
      const removedProjectId = before!.anchorKey.replace('project:', '');

      await page.locator(`[data-scroll-anchor="${before!.anchorKey}"] a[data-scroll-focus="true"]`).click();
      await expect(page).toHaveURL(/#\/[^/]+\/project/);
      await expect(page.locator('.supDashboard')).toHaveCount(0);

      // Remove ONLY the clicked card from "Có lỗi mở" by setting its openDefectCount to 0
      let intercepted = 0;
      await page.route(isOverviewsUrl, async route => {
        intercepted += 1;
        const cached = cachedOverviews.get(route.request().url());
        const json = cached ? structuredClone(cached) : await (await route.fetch()).json();
        const list = Array.isArray(json) ? json : ((json as {items?: unknown[]; overviews?: unknown[]}).items ?? (json as {overviews?: unknown[]}).overviews ?? []);
        for (const item of list as Array<{projectId?: string; openDefectCount?: number; openDefects?: {value?: number}}>) {
          if (item?.projectId === removedProjectId) {
            item.openDefectCount = 0;
            if (item.openDefects && typeof item.openDefects === 'object') item.openDefects.value = 0;
          }
        }
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(json)});
      });

      await page.goBack();
      await expect(page.locator('.supDashboard[data-route-ready="true"]')).toBeVisible({timeout: 10000});
      await page.waitForTimeout(200);

      const after = await page.evaluate(removedKey => {
        const active = document.activeElement as HTMLElement | null;
        const headerBottom = document.querySelector('.supAccountBar')?.getBoundingClientRect().bottom ?? 64;
        const rect = active?.getBoundingClientRect();
        return {
          removedPresent: Boolean(document.querySelector(`[data-scroll-anchor="${CSS.escape(removedKey)}"]`)),
          remainingCards: document.querySelectorAll('.supDashCard').length,
          scrollY: window.scrollY,
          activeTag: active?.tagName ?? '',
          activeVisible: Boolean(rect && rect.width > 0 && rect.height > 0 && rect.bottom > headerBottom && rect.top < window.innerHeight),
          hash: location.hash,
        };
      }, before!.anchorKey);

      expect(intercepted).toBeGreaterThanOrEqual(1);
      expect(after.removedPresent).toBe(false);
      expect(after.remainingCards).toBeGreaterThanOrEqual(1);
      expect(after.activeTag).toBe('A');
      expect(after.activeVisible).toBe(true);
      expect(after.hash).toBe(before!.hash);
      await checkDom(page, info, `history-mock-missing-target-${cfg.tag}`);
      await page.unroute(isOverviewsUrl);
    }
  });

  test('filter=all slow overviews (600ms): no premature wrong-position cards while loading, single exact restore on ready', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await openSupervisor(page);
    await page.goto('http://127.0.0.1:4177/#/dashboard');
    await waitForDashboardReady(page);
    await applyDashboardFilterAndCards(page, 'Kiểm thử');

    const before = await alignLastCardTop(page, 560);
    expect(before).not.toBeNull();
    await page.locator(`[data-scroll-anchor="${before!.anchorKey}"] a[data-scroll-focus="true"]`).click();
    await expect(page).toHaveURL(/#\/[^/]+\/project/);
    await expect(page.locator('.supDashboard')).toHaveCount(0);

    const isOverviewsUrl = (url: URL) => url.pathname.includes('/projects/overviews');
    let intercepted = 0;
    await page.route(isOverviewsUrl, async route => {
      intercepted += 1;
      await new Promise(r => setTimeout(r, 600));
      await route.continue();
    });

    await page.evaluate(anchorKey => {
      const samples: Array<{ready: string; top: number | null; y: number; cards: number}> = [];
      (window as unknown as Record<string, unknown>).__rgAllFrames = samples;
      (window as unknown as Record<string, unknown>).__rgAllStop = false;
      const tick = () => {
        const dash = document.querySelector('.supDashboard');
        const card = document.querySelector<HTMLElement>(`[data-scroll-anchor="${CSS.escape(anchorKey)}"]`);
        const rect = card && card.getClientRects().length ? card.getBoundingClientRect() : null;
        samples.push({
          ready: dash?.getAttribute('data-route-ready') ?? 'detail',
          top: rect ? Math.round(rect.top) : null,
          y: Math.round(window.scrollY),
          cards: document.querySelectorAll('.supDashCard').length,
        });
        if (!(window as unknown as Record<string, unknown>).__rgAllStop) {
          requestAnimationFrame(tick);
        }
      };
      requestAnimationFrame(tick);
    }, before!.anchorKey);

    await page.goBack();
    await expect(page.locator('.supDashEmptyWrap .resourceLoading')).toBeVisible({timeout: 3000});
    await expect(page.getByRole('searchbox', {name: 'Tìm dự án'})).toBeVisible();

    await expect.poll(async () => {
      const m = await measureAnchorAndFocus(page, before!.anchorKey);
      return m.activeTag === 'A' && m.activeHref === before!.href && m.cardTop !== null && Math.abs(m.cardTop - before!.cardTop) <= 8;
    }, {timeout: 8000}).toBe(true);

    const frames = await page.evaluate(() => {
      (window as unknown as Record<string, unknown>).__rgAllStop = true;
      return ((window as unknown as Record<string, unknown>).__rgAllFrames as Array<{ready: string; top: number | null; y: number; cards: number}>) ?? [];
    });
    expect(intercepted).toBeGreaterThanOrEqual(1);
    const badFrames = frames.filter(f => f.cards > 0 && (f.ready !== 'true' || f.top === null || Math.abs(f.top - before!.cardTop) > 8));
    expect(badFrames, `premature or wrong-position card frames: ${JSON.stringify(badFrames)}`).toEqual([]);
    await checkDom(page, info, 'history-mock-all-slow-restore-1280');
    await page.unroute(isOverviewsUrl);
  });

  test('empty list and 503 error fallback focus visible H1 cleanly', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await openSupervisor(page);
    await page.goto('http://127.0.0.1:4177/#/dashboard');
    await waitForDashboardReady(page);
    await applyDashboardFilterAndCards(page, 'Kiểm thử');

    const before = await alignLastCardTop(page, 400);
    expect(before).not.toBeNull();
    await page.locator(`[data-scroll-anchor="${before!.anchorKey}"] a[data-scroll-focus="true"]`).click();
    await expect(page).toHaveURL(/#\/[^/]+\/project/);

    // Mock /api/v1/projects to return empty array when returning
    await page.route('**/api/v1/projects?*', async route => {
      await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
    });
    await page.route('**/api/v1/projects', async route => {
      if (route.request().method() === 'GET') {
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
      } else {
        await route.continue();
      }
    });

    // Trigger focus refresh so projects reloads empty, then navigate back
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(200);
    await page.goBack();
    await expect(page.locator('.supDashboard[data-route-ready="true"]')).toBeVisible({timeout: 10000});
    await expect.poll(async () => page.evaluate(() => document.activeElement?.tagName ?? ''), {timeout: 5000}).toBe('H1');
    await checkDom(page, info, 'history-mock-empty-fallback-1280');

    // Now test 503 error fallback
    await page.unroute('**/api/v1/projects?*');
    await page.unroute('**/api/v1/projects');
    await page.goForward();
    await page.route('**/api/v1/projects*', async route => {
      if (route.request().url().includes('/overview') || route.request().url().includes('/activity')) {
        await route.continue();
        return;
      }
      await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({error: 'Service Unavailable'})});
    });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(200);
    await page.goBack();
    await expect(page.locator('.supDashboard[data-route-ready="true"]')).toBeVisible({timeout: 10000});
    await expect.poll(async () => page.evaluate(() => document.activeElement?.tagName ?? ''), {timeout: 5000}).toBe('H1');
    await checkDom(page, info, 'history-mock-503-fallback-1280');
  });
});
