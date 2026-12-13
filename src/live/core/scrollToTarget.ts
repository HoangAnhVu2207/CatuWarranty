const DEFAULT_MARGIN_PX = 16;
export const MAX_SCROLL_STEP_PX = 108;
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const FOCUSABLE_SELECTOR = 'a[href], button, input, select, textarea, [tabindex]';

let activeCancel: (() => void) | null = null;

export function cancelActiveJump() {
  if (activeCancel) {
    const cancel = activeCancel;
    activeCancel = null;
    cancel();
  }
}

export function measureHeaderBottom(): number {
  const bar = document.querySelector<HTMLElement>('.supAccountBar');
  if (!bar || !bar.getClientRects().length) return 0;
  const style = getComputedStyle(bar);
  if (style.position !== 'fixed' && style.position !== 'sticky') return 0;
  const rect = bar.getBoundingClientRect();
  if (rect.height <= 0 || rect.top > 1 || rect.bottom <= 0) return 0;
  return Math.ceil(rect.bottom);
}

function isTargetVisible(el: HTMLElement): boolean {
  if (!el.isConnected || !el.getClientRects().length) return false;
  if (el.closest('[hidden], [inert]')) return false;
  const style = getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function isTrulyVisibleAndEnabled(el: HTMLElement): boolean {
  if (!isTargetVisible(el)) return false;
  if ('disabled' in el && (el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  return el.tabIndex >= 0;
}

export function findFirstVisibleAction(heading: HTMLElement, container?: HTMLElement | null): HTMLElement | null {
  const scope = container
    ?? heading.closest<HTMLElement>('section, article, aside, [data-slot="card"], .panel')
    ?? heading.parentElement;
  if (!scope) return null;
  const candidates = scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
  for (const el of candidates) {
    if (el === heading) continue;
    if ((heading.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) === 0) continue;
    if (isTrulyVisibleAndEnabled(el)) return el;
  }
  return null;
}

function isInSafeViewport(el: HTMLElement, safeTop: number, bottomMargin = DEFAULT_MARGIN_PX): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  return rect.top >= safeTop - 1 && rect.bottom <= window.innerHeight - bottomMargin + 1;
}

function focusHeadingPreventScroll(target: HTMLElement) {
  if (!isTargetVisible(target)) return;
  if (!target.matches('a[href], button, input, select, textarea, [tabindex]')) {
    target.tabIndex = -1;
  }
  target.focus({preventScroll: true});
}

function scrollToInstant(top: number) {
  window.scrollTo({top, left: window.scrollX, behavior: 'instant' as ScrollBehavior});
}

function readDocumentMaxScroll(): number {
  return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
}

function computeEffectiveTarget(initialTargetY: number, liveMaxScroll: number, targetMaxScroll?: number): number {
  const targetCeiling = typeof targetMaxScroll === 'number'
    ? Math.min(liveMaxScroll, Math.max(0, targetMaxScroll))
    : liveMaxScroll;
  return Math.max(0, Math.min(initialTargetY, targetCeiling));
}

interface AnimateScrollConfig {
  maxScroll?: number;
  ignoreFocusEl?: Element | null;
  isTargetAlive?: () => boolean;
  onComplete?: () => void;
  onCancel?: () => void;
}

function animateScrollTo(rawTargetY: number, config: AnimateScrollConfig): () => void {
  let settled = false;
  let rafId = 0;

  const detach = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    window.removeEventListener('wheel', onUserCancel);
    window.removeEventListener('touchstart', onUserCancel);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('pointerdown', onScrollbarPointerDown);
    window.removeEventListener('popstate', onRouteCancel);
    window.removeEventListener('hashchange', onRouteCancel);
    document.removeEventListener('focusin', onFocusIn, true);
    if (activeCancel === cancelOnce) activeCancel = null;
  };

  const completeOnce = () => {
    if (settled) return;
    settled = true;
    detach();
    config.onComplete?.();
  };

  const cancelOnce = () => {
    if (settled) return;
    settled = true;
    detach();
    config.onCancel?.();
  };

  const startHash = location.hash;

  const onUserCancel = () => {
    cancelOnce();
  };

  const onRouteCancel = () => {
    if (location.hash === startHash) return;
    cancelOnce();
  };

  const onFocusIn = (event: FocusEvent) => {
    if (event.target && event.target !== config.ignoreFocusEl) {
      cancelOnce();
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Tab' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k')) {
      cancelOnce();
      return;
    }
    if (!SCROLL_KEYS.has(event.key)) return;
    const node = event.target as HTMLElement | null;
    if (node && node.matches('input, textarea, select, [contenteditable="true"]')) return;
    cancelOnce();
  };

  const onScrollbarPointerDown = (event: PointerEvent) => {
    if (event.clientX >= document.documentElement.clientWidth && event.clientX <= window.innerWidth) {
      cancelOnce();
    }
  };

  if (config.isTargetAlive && !config.isTargetAlive()) {
    cancelOnce();
    return () => undefined;
  }

  const startY = window.scrollY;
  const initialLiveMax = readDocumentMaxScroll();
  const initialTargetY = computeEffectiveTarget(Math.max(0, Math.round(rawTargetY)), initialLiveMax, config.maxScroll);
  const hasExplicitCeiling = typeof config.maxScroll === 'number';
  const isAtTarget = (y: number, target: number): boolean => {
    if (Math.abs(y - target) > 1) return false;
    if (hasExplicitCeiling && y >= target + 0.5) return false;
    return true;
  };

  if (isAtTarget(startY, initialTargetY)) {
    completeOnce();
    return () => undefined;
  }

  // Reduced motion: write at most once (explicit instant), then verify real scrollY before completing.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    scrollToInstant(initialTargetY);
    const postMax = readDocumentMaxScroll();
    const postTarget = computeEffectiveTarget(initialTargetY, postMax, config.maxScroll);
    if (Math.abs(window.scrollY - postTarget) <= 1 && (!config.isTargetAlive || config.isTargetAlive())) {
      completeOnce();
    } else {
      cancelOnce();
    }
    return () => undefined;
  }

  const initialDelta = initialTargetY - startY;
  const duration = Math.min(400, Math.max(240, Math.round(Math.abs(initialDelta) * 0.55)));
  const startWallTime = performance.now();
  const maxWallMs = Math.max(
    duration + 1200,
    Math.ceil(Math.abs(initialDelta) / MAX_SCROLL_STEP_PX) * 120 + 800,
  );
  let lastTime = startWallTime;
  let elapsed = 0;
  let stalledSteps = 0;

  window.addEventListener('wheel', onUserCancel, {passive: true});
  window.addEventListener('touchstart', onUserCancel, {passive: true});
  window.addEventListener('keydown', onKeyDown, {capture: true, passive: true});
  window.addEventListener('pointerdown', onScrollbarPointerDown, {passive: true});
  window.addEventListener('popstate', onRouteCancel);
  window.addEventListener('hashchange', onRouteCancel);
  document.addEventListener('focusin', onFocusIn, true);
  activeCancel = cancelOnce;

  const step = (now: number) => {
    if (settled) return;
    if (config.isTargetAlive && !config.isTargetAlive()) {
      cancelOnce();
      return;
    }
    if (now - startWallTime > maxWallMs) {
      cancelOnce();
      return;
    }

    const liveMax = readDocumentMaxScroll();
    const effectiveTarget = computeEffectiveTarget(initialTargetY, liveMax, config.maxScroll);
    const prevY = window.scrollY;

    if (isAtTarget(prevY, effectiveTarget)) {
      completeOnce();
      return;
    }

    elapsed += Math.min(Math.max(0, now - lastTime), 24);
    lastTime = now;
    const progress = Math.min(1, elapsed / duration);
    const eased = progress < 0.5
      ? 4 * progress * progress * progress
      : 1 - Math.pow(-2 * progress + 2, 3) / 2;

    // Round desiredY BEFORE clamping against real prevY so fractional zoom/DPR scrollY
    // never produces a requested delta > MAX_SCROLL_STEP_PX (108 CSS px).
    const roundedDesired = Math.round(progress >= 1 ? effectiveTarget : startY + (effectiveTarget - startY) * eased);
    const rawStep = roundedDesired - prevY;
    let candidateY: number;
    if (hasExplicitCeiling && prevY >= effectiveTarget + 0.5 && prevY - effectiveTarget <= 1) {
      candidateY = effectiveTarget;
    } else if (rawStep > MAX_SCROLL_STEP_PX) {
      candidateY = Math.floor(prevY + MAX_SCROLL_STEP_PX);
    } else if (rawStep < -MAX_SCROLL_STEP_PX) {
      candidateY = Math.ceil(prevY - MAX_SCROLL_STEP_PX);
    } else {
      candidateY = roundedDesired;
    }
    // Clamp intermediate write ONLY against real live document bounds [0, liveMax], NOT options.maxScroll.
    const nextY = Math.max(0, Math.min(candidateY, liveMax));

    if (Math.abs(nextY - prevY) >= 1 || (hasExplicitCeiling && prevY >= effectiveTarget + 0.5 && nextY <= effectiveTarget)) {
      scrollToInstant(nextY);
      const actualY = window.scrollY;
      const afterMax = readDocumentMaxScroll();
      const afterTarget = computeEffectiveTarget(initialTargetY, afterMax, config.maxScroll);

      if (isAtTarget(actualY, afterTarget)) {
        if (!config.isTargetAlive || config.isTargetAlive()) {
          completeOnce();
        } else {
          cancelOnce();
        }
        return;
      }

      if (Math.abs(actualY - prevY) < 0.5) {
        stalledSteps += 1;
        if (stalledSteps >= 2) {
          cancelOnce();
          return;
        }
      } else {
        stalledSteps = 0;
      }
    }

    rafId = requestAnimationFrame(step);
  };

  rafId = requestAnimationFrame(step);
  return cancelOnce;
}

export interface ScrollToPositionOptions {
  maxScroll?: number;
  ignoreFocusEl?: Element | null;
  onComplete?: () => void;
  onCancel?: () => void;
}

export function scrollToPosition(
  rawTargetY: number,
  options: ScrollToPositionOptions = {},
): () => void {
  cancelActiveJump();
  return animateScrollTo(rawTargetY, {
    maxScroll: options.maxScroll,
    ignoreFocusEl: options.ignoreFocusEl,
    onComplete: options.onComplete,
    onCancel: options.onCancel,
  });
}

export interface ScrollToTargetOptions {
  margin?: number;
  container?: HTMLElement | null;
  maxScroll?: number;
  onComplete?: () => void;
  onCancel?: () => void;
}

export function scrollToTarget(
  target: HTMLElement | null | undefined,
  options: ScrollToTargetOptions = {},
): () => void {
  cancelActiveJump();
  if (!target || !isTargetVisible(target)) {
    options.onCancel?.();
    return () => undefined;
  }

  const margin = options.margin ?? DEFAULT_MARGIN_PX;
  const headerBottom = measureHeaderBottom();
  const safeTop = headerBottom + margin;
  const firstAction = findFirstVisibleAction(target, options.container);
  const needsClampScroll = typeof options.maxScroll === 'number' && window.scrollY > options.maxScroll + 1;

  // If both the heading (below header + margin) and its first visible enabled action
  // (unobstructed below header) are already clearly visible, focus without scrolling
  // and without any highlight/fade.
  const actionMinTop = headerBottom > 0 ? headerBottom + 4 : margin;
  if (!needsClampScroll && isInSafeViewport(target, safeTop, margin) && (!firstAction || isInSafeViewport(firstAction, actionMinTop, margin))) {
    options.onComplete?.();
    focusHeadingPreventScroll(target);
    return () => undefined;
  }

  const rawTargetY = window.scrollY + (target.getBoundingClientRect().top - safeTop);
  return animateScrollTo(rawTargetY, {
    maxScroll: options.maxScroll,
    ignoreFocusEl: target,
    isTargetAlive: () => isTargetVisible(target),
    onComplete: () => {
      options.onComplete?.();
      focusHeadingPreventScroll(target);
    },
    onCancel: options.onCancel,
  });
}
