import {expect, type Page} from '@playwright/test';

export type DomAuditResult = {
  overflowOk: boolean;
  scrollWidth: number;
  clientWidth: number;
  rightEdgeClipped: string[];
  rawLeaks: string[];
  lowContrastButtons: Array<{text: string; ratio: number}>;
};

const RAW_LEAK_PATTERNS = [
  /\bHTTP\s+[45]\d{2}\b/,
  /\b(?:PENDING_PM|SUPPLEMENT_REQUIRED|SYSTEM_RETRY|SYSTEM_ERROR|ACCEPTED_RESULT_ONLY|FAST_TRACK_READY|AwaitingApproval|ReadyToAssign|CorrectionRequired|concurrency_conflict|validation_error|access_forbidden)\b/,
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
];

export async function assertPmDomQuality(page: Page, options?: {allowRightOverflowInTables?: boolean}): Promise<DomAuditResult> {
  const result = await page.evaluate((opts) => {
    const docEl = document.documentElement;
    const scrollWidth = docEl.scrollWidth;
    const clientWidth = docEl.clientWidth;
    const overflowOk = scrollWidth <= clientWidth;

    const main = document.querySelector('main');
    const rightEdgeClipped: string[] = [];
    if (main) {
      const mainRect = main.getBoundingClientRect();
      const candidates = main.querySelectorAll<HTMLElement>('button, a, h1, h2, .rgStatusPill, .rgKpiCard');
      for (const el of candidates) {
        if (!el.offsetParent) continue;
        if (opts?.allowRightOverflowInTables && el.closest('.rgTableScroll, .pmSurveyTableScroll')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.right > mainRect.right + 2) {
          rightEdgeClipped.push(`${el.tagName}:${(el.textContent ?? '').trim().slice(0, 32)} (${Math.round(rect.right)}>${Math.round(mainRect.right)})`);
        }
      }
    }

    const visibleText = (main?.innerText ?? document.body.innerText ?? '');

    function parseRgb(color: string): [number, number, number] | null {
      const m = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3])];
    }

    function luminance([r, g, b]: [number, number, number]): number {
      const lin = [r, g, b].map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    }

    function contrast(a: [number, number, number], b: [number, number, number]): number {
      const l1 = luminance(a);
      const l2 = luminance(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    const lowContrastButtons: Array<{text: string; ratio: number}> = [];
    const primaryBtns = document.querySelectorAll<HTMLElement>('main button.primary, main a.primary');
    for (const btn of primaryBtns) {
      if (!btn.offsetParent) continue;
      if ((btn as HTMLButtonElement).disabled) continue;
      const style = getComputedStyle(btn);
      const fg = parseRgb(style.color);
      const bg = parseRgb(style.backgroundColor);
      if (!fg || !bg) continue;
      const ratio = contrast(fg, bg);
      if (ratio < 4.5) {
        lowContrastButtons.push({text: (btn.textContent ?? '').trim().slice(0, 30), ratio: Number(ratio.toFixed(2))});
      }
    }

    return {overflowOk, scrollWidth, clientWidth, rightEdgeClipped, visibleText, lowContrastButtons};
  }, options ?? {allowRightOverflowInTables: true});

  const rawLeaks: string[] = [];
  for (const pattern of RAW_LEAK_PATTERNS) {
    const match = result.visibleText.match(pattern);
    if (match) rawLeaks.push(match[0]);
  }

  expect(result.overflowOk, `Horizontal overflow: scrollWidth=${result.scrollWidth} > clientWidth=${result.clientWidth}`).toBe(true);
  expect(result.rightEdgeClipped, `Right-edge clipped elements: ${result.rightEdgeClipped.join(', ')}`).toEqual([]);
  expect(rawLeaks, `Raw technical strings leaked in UI: ${rawLeaks.join(', ')}`).toEqual([]);
  expect(result.lowContrastButtons, `Low contrast primary buttons: ${JSON.stringify(result.lowContrastButtons)}`).toEqual([]);

  return {
    overflowOk: result.overflowOk,
    scrollWidth: result.scrollWidth,
    clientWidth: result.clientWidth,
    rightEdgeClipped: result.rightEdgeClipped,
    rawLeaks,
    lowContrastButtons: result.lowContrastButtons,
  };
}
