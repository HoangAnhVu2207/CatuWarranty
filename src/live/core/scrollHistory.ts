const STATE_KEY = '__rgEntryId';
const CTX_KEY = '__rgEntryCtx';
const SNAPSHOT_LIMIT = 80;
const CLICK_FRESH_MS = 250;
const RESTORE_SAFETY_CEILING_MS = 20000;
const SETTLE_EPSILON_PX = 2;

export type HistoryNavKind = 'push' | 'restore';

export interface ScrollSnapshot {
  scrollY: number;
  routeHash: string;
  anchorKey?: string;
  anchorTop?: number;
  focusHref?: string;
  focusId?: string;
  capturedAt: number;
}

export interface HistoryTransition {
  kind: HistoryNavKind;
  entryId: string;
  snapshot?: ScrollSnapshot;
}

const snapshots = new Map<string, ScrollSnapshot>();
const entryContexts = new Map<string, Record<string, unknown>>();
const knownEntryIds = new Set<string>();

let initialized = false;
let seq = 0;
let currentEntryId = '';
let lastHandledHash = '';
let restoringHistory = false;
let activeCancel: (() => void) | null = null;
let scrollRaf = 0;
let lastProgrammaticScrollAt = 0;
let focusingByRestore = false;

function programmaticScrollTo(y: number) {
  lastProgrammaticScrollAt = performance.now();
  window.scrollTo(0, y);
}

function readEntryId(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const value = (state as Record<string, unknown>)[STATE_KEY];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function mintEntryId(): string {
  seq += 1;
  return `rg_${Date.now().toString(36)}_${seq}`;
}

function writeEntryIdToState(entryId: string, nextHash?: string) {
  const prev = history.state && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : {};
  if (nextHash !== undefined) {
    history.replaceState({...prev, [STATE_KEY]: entryId}, '', nextHash);
  } else {
    history.replaceState({...prev, [STATE_KEY]: entryId}, '');
  }
}

function setSnapshot(entryId: string, snapshot: ScrollSnapshot) {
  if (!entryId) return;
  if (snapshots.has(entryId)) snapshots.delete(entryId);
  snapshots.set(entryId, snapshot);
  if (snapshots.size > SNAPSHOT_LIMIT) {
    const oldest = snapshots.keys().next().value;
    if (oldest) snapshots.delete(oldest);
  }
}

export function ensureScrollHistoryInit(): string {
  if (initialized) return currentEntryId;
  initialized = true;
  if ('scrollRestoration' in history) {
    history.scrollRestoration = 'manual';
  }
  const existing = readEntryId(history.state);
  if (existing) {
    currentEntryId = existing;
    knownEntryIds.add(existing);
  } else {
    currentEntryId = mintEntryId();
    knownEntryIds.add(currentEntryId);
    writeEntryIdToState(currentEntryId);
  }
  lastHandledHash = location.hash;

  window.addEventListener('scroll', onWindowScroll, {passive: true});
  document.addEventListener('click', onDocumentClickCapture, true);
  return currentEntryId;
}

function captureActiveFocusId(): string | undefined {
  const main = document.getElementById('sup-main');
  const active = document.activeElement as HTMLElement | null;
  if (!main || !active || !main.contains(active)) return undefined;
  return active.getAttribute('data-scroll-focus-id') ?? undefined;
}

function onWindowScroll() {
  if (restoringHistory || activeCancel) return;
  if (performance.now() - lastProgrammaticScrollAt < 180) return;
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = 0;
    if (restoringHistory || activeCancel || !currentEntryId) return;
    if (performance.now() - lastProgrammaticScrollAt < 180) return;
    const prev = snapshots.get(currentEntryId);
    const recentClick = prev && (performance.now() - prev.capturedAt) < CLICK_FRESH_MS && prev.anchorKey;
    if (recentClick) return;
    setSnapshot(currentEntryId, {
      scrollY: window.scrollY,
      routeHash: location.hash,
      focusId: captureActiveFocusId(),
      capturedAt: 0,
    });
  });
}

function onDocumentClickCapture(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  const target = event.target as HTMLElement | null;
  if (!target) return;
  const link = target.closest<HTMLAnchorElement>('a[href^="#/"]');
  if (!link) return;
  const main = document.getElementById('sup-main');
  if (!main || !main.contains(link)) return;
  const anchorEl = link.closest<HTMLElement>('[data-scroll-anchor]');
  const measureEl = anchorEl ?? link;
  const rect = measureEl.getBoundingClientRect();
  recordOutgoingSnapshot({
    anchorKey: anchorEl?.getAttribute('data-scroll-anchor') ?? undefined,
    anchorTop: rect.top,
    focusHref: link.getAttribute('href') ?? undefined,
  });
}

export function recordOutgoingSnapshot(extra?: {anchorKey?: string; anchorTop?: number; focusHref?: string}) {
  ensureScrollHistoryInit();
  if (!currentEntryId) return;
  setSnapshot(currentEntryId, {
    scrollY: window.scrollY,
    routeHash: location.hash,
    anchorKey: extra?.anchorKey,
    anchorTop: extra?.anchorTop,
    focusHref: extra?.focusHref,
    capturedAt: performance.now(),
  });
}

export function readEntryContext<T>(key: string): T | undefined {
  const entryId = ensureScrollHistoryInit();
  const inMem = entryContexts.get(entryId);
  if (inMem && key in inMem) return inMem[key] as T | undefined;
  const state = history.state && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : null;
  const fromState = state?.[CTX_KEY];
  if (fromState && typeof fromState === 'object' && key in (fromState as Record<string, unknown>)) {
    return (fromState as Record<string, unknown>)[key] as T | undefined;
  }
  return undefined;
}

export function writeEntryContext<T>(key: string, value: T | undefined) {
  const entryId = ensureScrollHistoryInit();
  if (!entryId) return;
  const current = {...(entryContexts.get(entryId) ?? {})};
  if (value === undefined) {
    delete current[key];
  } else {
    current[key] = value;
  }
  if (entryContexts.has(entryId)) entryContexts.delete(entryId);
  entryContexts.set(entryId, current);
  if (entryContexts.size > SNAPSHOT_LIMIT) {
    const oldest = entryContexts.keys().next().value;
    if (oldest) entryContexts.delete(oldest);
  }
  try {
    const prev = history.state && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : {};
    history.replaceState({...prev, [STATE_KEY]: entryId, [CTX_KEY]: current}, '');
  } catch {
    // Ignore non-cloneable or restricted replaceState environments; in-memory map remains authoritative.
  }
}

export function replaceStatePreservingEntry(nextHash: string) {
  ensureScrollHistoryInit();
  // User explicitly changed query/filter/view/tab -> user intent wins over any pending restore.
  cancelPendingRestore();
  writeEntryIdToState(currentEntryId, nextHash);
  lastHandledHash = location.hash;
  const prev = snapshots.get(currentEntryId);
  if (prev) {
    setSnapshot(currentEntryId, {
      scrollY: window.scrollY,
      routeHash: location.hash,
      capturedAt: 0,
    });
  }
}

export function handleHistoryNavigation(): HistoryTransition | null {
  ensureScrollHistoryInit();
  const incomingId = readEntryId(history.state);
  const nextHash = location.hash;

  // Dedupe hashchange firing right after popstate for the exact same entry and hash.
  if (incomingId && incomingId === currentEntryId && nextHash === lastHandledHash) {
    return null;
  }

  // Cancel any in-flight restore before switching entries.
  cancelPendingRestore();

  // Save outgoing entry's scrollY if we didn't just capture a fresh click snapshot for it.
  if (currentEntryId && incomingId !== currentEntryId) {
    const prev = snapshots.get(currentEntryId);
    const hasFreshClick = prev && (performance.now() - prev.capturedAt) < CLICK_FRESH_MS;
    if (!hasFreshClick) {
      setSnapshot(currentEntryId, {
        scrollY: window.scrollY,
        routeHash: lastHandledHash,
        anchorKey: prev?.anchorKey,
        anchorTop: prev?.anchorTop,
        focusHref: prev?.focusHref,
        focusId: captureActiveFocusId(),
        capturedAt: prev?.capturedAt ?? 0,
      });
    }
  }

  // Back / Forward traversal to a previously seen history entry.
  if (incomingId && (knownEntryIds.has(incomingId) || snapshots.has(incomingId))) {
    currentEntryId = incomingId;
    knownEntryIds.add(incomingId);
    lastHandledHash = nextHash;
    restoringHistory = true;
    return {
      kind: 'restore',
      entryId: incomingId,
      snapshot: snapshots.get(incomingId),
    };
  }

  // Forward / new route navigation.
  const newId = incomingId ?? mintEntryId();
  if (!incomingId) {
    writeEntryIdToState(newId);
  }
  currentEntryId = newId;
  knownEntryIds.add(newId);
  lastHandledHash = nextHash;
  restoringHistory = false;
  return {
    kind: 'push',
    entryId: newId,
  };
}

export function isRestoringHistory(): boolean {
  return restoringHistory;
}

export function hasValidRestoreFocus(snapshot: ScrollSnapshot | undefined, routeHash: string): boolean {
  if (!snapshot || snapshot.routeHash !== routeHash) return false;
  return Boolean(snapshot.anchorKey || snapshot.focusHref || snapshot.focusId);
}

export function clearRestoringHistory() {
  restoringHistory = false;
}

export function cancelPendingRestore() {
  if (activeCancel) {
    const cancel = activeCancel;
    activeCancel = null;
    cancel();
  }
}

function escapeAttrValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, '\\$&');
}

function getHeaderBottom(): number {
  const bar = document.querySelector<HTMLElement>('.supAccountBar');
  if (!bar) return 64;
  const rect = bar.getBoundingClientRect();
  return rect.height > 0 ? Math.ceil(rect.bottom) : 64;
}

function isVisibleInViewport(el: HTMLElement, headerBottom: number): boolean {
  if (!el.getClientRects().length) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  return rect.bottom > headerBottom + 4 && rect.top < window.innerHeight - 4;
}

function findAnchorElement(main: HTMLElement, snapshot: ScrollSnapshot): HTMLElement | null {
  if (snapshot.anchorKey) {
    const byKey = main.querySelector<HTMLElement>(`[data-scroll-anchor="${escapeAttrValue(snapshot.anchorKey)}"]`);
    return byKey && byKey.getClientRects().length ? byKey : null;
  }
  if (snapshot.focusHref) {
    const byHref = main.querySelector<HTMLElement>(`a[href="${escapeAttrValue(snapshot.focusHref)}"]`);
    if (byHref && byHref.getClientRects().length) return byHref;
  }
  return null;
}

function findFocusTarget(main: HTMLElement, anchorEl: HTMLElement | null, snapshot: ScrollSnapshot): HTMLElement | null {
  if (anchorEl) {
    if (snapshot.focusHref) {
      const exact = anchorEl.matches(`a[href="${escapeAttrValue(snapshot.focusHref)}"]`)
        ? anchorEl
        : anchorEl.querySelector<HTMLElement>(`a[href="${escapeAttrValue(snapshot.focusHref)}"]`);
      if (exact && exact.getClientRects().length) return exact;
    }
    const primary =
      anchorEl.querySelector<HTMLElement>('[data-scroll-focus="true"]') ??
      anchorEl.querySelector<HTMLElement>('a[href]') ??
      anchorEl.querySelector<HTMLElement>('button');
    if (primary && primary.getClientRects().length) return primary;
    return anchorEl;
  }
  if (snapshot.focusHref) {
    const byHref = main.querySelector<HTMLElement>(`a[href="${escapeAttrValue(snapshot.focusHref)}"]`);
    if (byHref && byHref.getClientRects().length) return byHref;
  }
  return null;
}

function focusElementPreventScroll(el: HTMLElement) {
  if (document.querySelector('[role="dialog"]')) return;
  if (!el.matches('a[href], button, input, select, textarea, [tabindex]')) {
    el.tabIndex = -1;
  }
  focusingByRestore = true;
  try {
    el.focus({preventScroll: true});
  } finally {
    focusingByRestore = false;
  }
}

function focusVisibleFallback(main: HTMLElement, snapshot: ScrollSnapshot) {
  if (document.querySelector('[role="dialog"]')) return;
  const headerBottom = getHeaderBottom();
  const preferredTop = typeof snapshot.anchorTop === 'number'
    ? Math.max(headerBottom + 12, Math.min(snapshot.anchorTop, window.innerHeight - 48))
    : headerBottom + 24;

  // 1. If other list/card anchors remain visible in the viewport, focus the closest visible one.
  const anchors = [...main.querySelectorAll<HTMLElement>('[data-scroll-anchor]')]
    .filter(el => isVisibleInViewport(el, headerBottom))
    .sort((a, b) => Math.abs(a.getBoundingClientRect().top - preferredTop) - Math.abs(b.getBoundingClientRect().top - preferredTop));

  for (const anchor of anchors) {
    const primary =
      anchor.querySelector<HTMLElement>('[data-scroll-focus="true"]') ??
      anchor.querySelector<HTMLElement>('a[href]') ??
      anchor.querySelector<HTMLElement>('button');
    if (primary && isVisibleInViewport(primary, headerBottom)) {
      focusElementPreventScroll(primary);
      return;
    }
    focusElementPreventScroll(anchor);
    return;
  }

  // 2. On routes without data-scroll-anchor, check visible interactive controls in the current viewport.
  if (!snapshot.anchorKey && window.scrollY > 0) {
    const visibleControls = [...main.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)')]
      .filter(el => isVisibleInViewport(el, headerBottom))
      .sort((a, b) => Math.abs(a.getBoundingClientRect().top - preferredTop) - Math.abs(b.getBoundingClientRect().top - preferredTop));
    if (visibleControls.length) {
      focusElementPreventScroll(visibleControls[0]);
      return;
    }
  }

  // 3. Empty or error state (or top of page): ensure heading/status is visible below header and focus it.
  const heading = [...main.querySelectorAll<HTMLElement>('h1')].find(node => node.getClientRects().length);
  const statusEl = [...main.querySelectorAll<HTMLElement>('[role="alert"], .rgResourceError, .rgEmptyState')].find(node => node.getClientRects().length);
  const target = heading ?? statusEl;
  if (!target) return;
  if (!isVisibleInViewport(target, headerBottom)) {
    programmaticScrollTo(0);
  }
  focusElementPreventScroll(target);
}

function isRouteReady(main: HTMLElement): boolean {
  const marked = main.querySelector<HTMLElement>('[data-route-ready]');
  if (marked) return marked.getAttribute('data-route-ready') === 'true';
  return !main.querySelector('.resourceLoading');
}

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const USER_CONTROL_SELECTOR = 'input, textarea, select, button, a[href], [role="tab"], [role="combobox"], [role="searchbox"], [role="menuitem"], [contenteditable="true"]';

export function scheduleHistoryRestore(
  main: HTMLElement,
  snapshot: ScrollSnapshot | undefined,
  onDone?: () => void,
): () => void {
  cancelPendingRestore();
  if (!snapshot) {
    restoringHistory = false;
    onDone?.();
    return () => undefined;
  }

  let cancelled = false;
  let rafId = 0;
  let safetyTimerId = 0;
  let observer: MutationObserver | null = null;
  let settledFrames = 0;
  const prevOverflowAnchor = main.style.overflowAnchor;
  main.style.overflowAnchor = 'none';

  const cleanup = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (safetyTimerId) window.clearTimeout(safetyTimerId);
    observer?.disconnect();
    observer = null;
    main.style.overflowAnchor = prevOverflowAnchor;
    window.removeEventListener('wheel', onUserIntent);
    window.removeEventListener('touchstart', onUserIntent);
    window.removeEventListener('keydown', onUserKeyDown, true);
    window.removeEventListener('pointerdown', onScrollbarPointerDown);
    document.removeEventListener('focusin', onUserFocusIn, true);
    document.removeEventListener('input', onUserIntent, true);
    document.removeEventListener('change', onUserIntent, true);
    if (activeCancel === cleanup) activeCancel = null;
    restoringHistory = false;
    onDone?.();
  };

  const onUserIntent = () => {
    cleanup();
  };

  const onUserFocusIn = (event: FocusEvent) => {
    if (focusingByRestore) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest('[role="dialog"]') || target.matches(USER_CONTROL_SELECTOR)) {
      cleanup();
    }
  };

  const onUserKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Tab' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
      cleanup();
      return;
    }
    if (!SCROLL_KEYS.has(event.key)) return;
    const target = event.target as HTMLElement | null;
    if (target && target.matches('input, textarea, select, [contenteditable="true"]')) return;
    cleanup();
  };

  const onScrollbarPointerDown = (event: PointerEvent) => {
    if (event.clientX >= document.documentElement.clientWidth && event.clientX <= window.innerWidth) {
      cleanup();
    }
  };

  window.addEventListener('wheel', onUserIntent, {passive: true});
  window.addEventListener('touchstart', onUserIntent, {passive: true});
  window.addEventListener('keydown', onUserKeyDown, {capture: true, passive: true});
  window.addEventListener('pointerdown', onScrollbarPointerDown, {passive: true});
  document.addEventListener('focusin', onUserFocusIn, true);
  document.addEventListener('input', onUserIntent, true);
  document.addEventListener('change', onUserIntent, true);

  activeCancel = cleanup;

  const applyScrollAndCheck = (): boolean => {
    if (cancelled) return true;
    // Never scroll on skeleton/loading height: wait passively via MutationObserver for real readiness.
    if (!isRouteReady(main)) return false;

    const anchorEl = findAnchorElement(main, snapshot);
    if (anchorEl && typeof snapshot.anchorTop === 'number') {
      const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      const rect = anchorEl.getBoundingClientRect();
      const delta = rect.top - snapshot.anchorTop;
      const desiredY = Math.round(window.scrollY + delta);
      const clampedY = Math.max(0, Math.min(desiredY, maxScroll));
      if (Math.abs(window.scrollY - clampedY) > 1) {
        programmaticScrollTo(clampedY);
      }
      const afterDelta = Math.abs(anchorEl.getBoundingClientRect().top - snapshot.anchorTop);
      const reachedClampedEdge = desiredY !== clampedY && Math.abs(window.scrollY - clampedY) <= SETTLE_EPSILON_PX;
      if (afterDelta <= SETTLE_EPSILON_PX || reachedClampedEdge) {
        settledFrames += 1;
        if (settledFrames >= 2) {
          const focusTarget = findFocusTarget(main, anchorEl, snapshot);
          if (focusTarget) {
            focusElementPreventScroll(focusTarget);
          }
          cleanup();
          return true;
        }
      } else {
        settledFrames = 0;
      }
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        applyScrollAndCheck();
      });
      return false;
    }

    // Route is ready and target anchor is absent (missing/empty/error) or snapshot was pure scrollY / focusId.
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const targetY = Math.min(snapshot.scrollY, maxScroll);
    if (Math.abs(window.scrollY - targetY) > 1) {
      programmaticScrollTo(targetY);
    }
    if (snapshot.focusId) {
      const byFocusId = main.querySelector<HTMLElement>(`[data-scroll-focus-id="${escapeAttrValue(snapshot.focusId)}"]`);
      if (byFocusId && byFocusId.getClientRects().length) {
        focusElementPreventScroll(byFocusId);
      }
    } else if (snapshot.anchorKey || snapshot.focusHref) {
      focusVisibleFallback(main, snapshot);
    }
    cleanup();
    return true;
  };

  // Run immediately (synchronously in useLayoutEffect before first paint when route is already ready).
  if (applyScrollAndCheck()) return cleanup;

  observer = new MutationObserver(() => {
    if (cancelled) return;
    if (!isRouteReady(main)) return;
    // Apply synchronously in the post-commit microtask BEFORE the browser paints the newly ready list.
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    applyScrollAndCheck();
  });
  observer.observe(main, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-route-ready', 'style', 'hidden']});

  // Safety leak-guard only: never scrolls on skeleton; simply disconnects if route never settles.
  safetyTimerId = window.setTimeout(() => {
    cleanup();
  }, RESTORE_SAFETY_CEILING_MS);

  return cleanup;
}
