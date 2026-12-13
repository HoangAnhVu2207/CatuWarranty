const ENTRY_KEY = '__rgPmEntryId';
const SNAPSHOT_LIMIT = 60;
const SETTLE_EPSILON_PX = 2;
const RESTORE_TIMEOUT_MS = 12_000;

export interface PmScrollSnapshot {
  scrollY: number;
  routeHash: string;
  anchorKey?: string;
  anchorTop?: number;
  focusHref?: string;
}

type StoredMap = Record<string, PmScrollSnapshot>;

function storageKey(userId: string) {
  return `rg-pm-scroll:${userId}`;
}

function readStore(userId: string): StoredMap {
  try {
    const raw = sessionStorage.getItem(storageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as StoredMap) : {};
  } catch {
    return {};
  }
}

function writeStore(userId: string, store: StoredMap) {
  try {
    const keys = Object.keys(store);
    if (keys.length > SNAPSHOT_LIMIT) {
      for (const oldKey of keys.slice(0, keys.length - SNAPSHOT_LIMIT)) {
        delete store[oldKey];
      }
    }
    sessionStorage.setItem(storageKey(userId), JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearPmScrollStore(userId: string) {
  try {
    sessionStorage.removeItem(storageKey(userId));
  } catch {
    // Ignore
  }
}

function readEntryId(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const val = (state as Record<string, unknown>)[ENTRY_KEY];
  return typeof val === 'string' && val.length > 0 ? val : null;
}

function mintEntryId(): string {
  return `pm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function writeEntryId(entryId: string, nextHash?: string) {
  const prev = history.state && typeof history.state === 'object' ? (history.state as Record<string, unknown>) : {};
  if (nextHash !== undefined) {
    history.replaceState({...prev, [ENTRY_KEY]: entryId}, '', nextHash);
  } else {
    history.replaceState({...prev, [ENTRY_KEY]: entryId}, '');
  }
}

export function ensurePmEntryId(): string {
  const existing = readEntryId(history.state);
  if (existing) return existing;
  const id = mintEntryId();
  writeEntryId(id);
  return id;
}

export function replacePmHashPreservingEntry(userId: string, nextHash: string) {
  const entryId = ensurePmEntryId();
  writeEntryId(entryId, nextHash);
  const store = readStore(userId);
  if (store[entryId]) {
    store[entryId] = {
      ...store[entryId],
      scrollY: window.scrollY,
      routeHash: nextHash,
    };
    writeStore(userId, store);
  }
}

export function savePmSnapshot(userId: string, entryId: string, snapshot: PmScrollSnapshot) {
  if (!entryId) return;
  const store = readStore(userId);
  store[entryId] = snapshot;
  writeStore(userId, store);
}

export function loadPmSnapshot(userId: string, entryId: string | null): PmScrollSnapshot | undefined {
  if (!entryId) return undefined;
  const store = readStore(userId);
  return store[entryId];
}

export function getPmEntryIdFromHistory(): string | null {
  return readEntryId(history.state);
}

function escapeAttr(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, '\\$&');
}

export function restorePmScrollAndFocus(
  main: HTMLElement,
  snapshot: PmScrollSnapshot,
): () => void {
  let cancelled = false;
  let rafId = 0;
  let settledFrames = 0;

  const isReady = () => {
    const marked = main.querySelector<HTMLElement>('[data-route-ready]');
    return marked ? marked.getAttribute('data-route-ready') === 'true' : !main.querySelector('.resourceLoading');
  };

  const findAnchor = () => {
    if (snapshot.anchorKey) {
      const el = main.querySelector<HTMLElement>(`[data-scroll-anchor="${escapeAttr(snapshot.anchorKey)}"]`);
      if (el && el.getClientRects().length) return el;
    }
    if (snapshot.focusHref) {
      const el = main.querySelector<HTMLElement>(`a[href="${escapeAttr(snapshot.focusHref)}"]`);
      if (el && el.getClientRects().length) return el;
    }
    return null;
  };

  const focusTarget = (anchor: HTMLElement | null) => {
    if (document.querySelector('dialog[open], [role="dialog"]')) return;
    let target: HTMLElement | null = null;
    if (anchor) {
      if (snapshot.focusHref) {
        target = anchor.matches(`a[href="${escapeAttr(snapshot.focusHref)}"]`)
          ? anchor
          : anchor.querySelector<HTMLElement>(`a[href="${escapeAttr(snapshot.focusHref)}"]`);
      }
      if (!target) {
        target = anchor.querySelector<HTMLElement>('[data-scroll-focus="true"], a[href]');
      }
    } else if (snapshot.focusHref) {
      target = main.querySelector<HTMLElement>(`a[href="${escapeAttr(snapshot.focusHref)}"]`);
    }
    if (target && target.getClientRects().length) {
      target.focus({preventScroll: true});
    }
  };

  const apply = (): boolean => {
    if (cancelled || !isReady()) return false;
    const anchor = findAnchor();
    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

    if (anchor && typeof snapshot.anchorTop === 'number') {
      const rect = anchor.getBoundingClientRect();
      const desiredY = Math.round(window.scrollY + (rect.top - snapshot.anchorTop));
      const clampedY = Math.max(0, Math.min(desiredY, maxScroll));
      if (Math.abs(window.scrollY - clampedY) > 1) {
        window.scrollTo({top: clampedY, left: window.scrollX, behavior: 'instant' as ScrollBehavior});
      }
      const afterDelta = Math.abs(anchor.getBoundingClientRect().top - snapshot.anchorTop);
      const atEdge = desiredY !== clampedY && Math.abs(window.scrollY - clampedY) <= SETTLE_EPSILON_PX;
      if (afterDelta <= SETTLE_EPSILON_PX || atEdge) {
        settledFrames += 1;
        if (settledFrames >= 2) {
          focusTarget(anchor);
          cleanup();
          return true;
        }
      } else {
        settledFrames = 0;
      }
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        apply();
      });
      return false;
    }

    const targetY = Math.max(0, Math.min(snapshot.scrollY, maxScroll));
    if (Math.abs(window.scrollY - targetY) > 1) {
      window.scrollTo({top: targetY, left: window.scrollX, behavior: 'instant' as ScrollBehavior});
    }
    focusTarget(anchor);
    cleanup();
    return true;
  };

  const observer = new MutationObserver(() => {
    if (cancelled || !isReady()) return;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    apply();
  });

  const timer = window.setTimeout(() => cleanup(), RESTORE_TIMEOUT_MS);

  const cleanup = () => {
    if (cancelled) return;
    cancelled = true;
    if (rafId) cancelAnimationFrame(rafId);
    window.clearTimeout(timer);
    observer.disconnect();
  };

  if (apply()) return cleanup;
  observer.observe(main, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-route-ready']});
  return cleanup;
}
