import {expect, type Locator, type Page, type TestInfo} from '@playwright/test';

export async function checkDom(page: Page, info: TestInfo, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const checks = await page.evaluate(() => {
    const visible = (node: Element): node is HTMLElement => node instanceof HTMLElement && node.getClientRects().length > 0;
    const overlap: string[] = [];
    function inspectNeighbors(elements: Element[]) {
      const rendered = elements.filter(node => node.getClientRects().length > 0);
      for (const [index, first] of rendered.entries()) {
        const a = first.getBoundingClientRect();
        for (const second of rendered.slice(index + 1)) {
          const b = second.getBoundingClientRect();
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) {
            overlap.push(`${first.textContent?.trim() || first.tagName} / ${second.textContent?.trim() || second.tagName}`);
          }
        }
      }
    }
    for (const header of document.querySelectorAll('.supDashCardHead')) {
      inspectNeighbors([...header.querySelectorAll('.supDashCodeBadge, .supId, .supStatus, button, [data-record-status]')]
        .filter((node, _, all) => !all.some(other => other !== node && other.contains(node))));
      inspectNeighbors([...header.children]);
    }
    for (const row of document.querySelectorAll('.railCompact .supNavGroupButton, .urgentActions, .agendaEventMeta')) {
      inspectNeighbors([...row.children]);
    }
    const clipping = [...document.querySelectorAll('main :is(h1,h2,h3,h4,button,time), [role=dialog] :is(h4,a,time)')]
      .filter(visible).filter(node => {
        const style = getComputedStyle(node);
        return (style.overflowY === 'hidden' || style.overflowY === 'clip') && node.scrollHeight > node.clientHeight + 2 ||
          node.classList.contains('agendaEventHour') && node.scrollWidth > node.clientWidth + 1;
      }).map(node => node.textContent?.trim());
    const body = document.body.innerText;
    const errorBanners = Array.from(document.querySelectorAll('[role=alert], .urgentSubBox, .rgResourceError')).filter(visible);
    const rawError = /HTTP\s+[45]\d\d|access_forbidden|repair_binding_not_current|csrf_failed|preview_operation_denied/i.test(body) ||
      errorBanners.some(node => /\b(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[a-z][a-z0-9]*(?:_[a-z0-9]+){1,})\b/i.test(node.innerText));
    const channel = (n: number) => n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4;
    const luminance = (color: string) => {
      const rgb = color.match(/\d+(?:\.\d+)?/g)?.slice(0, 3).map(Number) ?? [0, 0, 0];
      return rgb.reduce((sum, value, index) => sum + channel(value / 255) * [.2126, .7152, .0722][index], 0);
    };
    const contrast = [...document.querySelectorAll('main .supDashCreateBtn, main .primary, .agendaEventDetail, .urgentAssignmentAction')]
      .filter(visible).filter(node => !node.matches(':disabled')).map(node => {
        const style = getComputedStyle(node);
        // Resolve CSS Color 4 values to sRGB as they are painted.
        const sample = document.createElement('canvas').getContext('2d')!;
        const sampled = (color: string) => {
          sample.clearRect(0, 0, 1, 1);
          sample.fillStyle = color;
          sample.fillRect(0, 0, 1, 1);
          return luminance([...sample.getImageData(0, 0, 1, 1).data].slice(0, 3).join(','));
        };
        const light = sampled(style.color);
        const dark = sampled(style.backgroundColor);
        return {text: node.innerText.trim(), ratio: (Math.max(light, dark) + .05) / (Math.min(light, dark) + .05)};
      }).filter(({ratio}) => ratio < 4.5);
    return {overflow: document.documentElement.scrollWidth > window.innerWidth, overlap, clipping, rawError, contrast};
  });
  await page.screenshot({path: info.outputPath(`${name}-${info.project.use.viewport?.width ?? await page.evaluate(() => innerWidth)}.png`)});
  expect(checks, `Kiểm tra 5 điều kiện DOM sau ${name}`).toEqual({overflow: false, overlap: [], clipping: [], rawError: false, contrast: []});
}

export async function interact(action: Locator, page: Page, info: TestInfo, name: string, verify: () => Promise<void>) {
  await action.click();
  await verify();
  await expect(page.locator('main .resourceLoading:visible')).toHaveCount(0);
  await checkDom(page, info, name);
}

export function observeUnexpectedErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource:')) errors.push(message.text());
  });
  page.on('response', response => {
    if (response.status() < 400) return;
    const path = new URL(response.url()).pathname;
    // A project may have no published geometry yet. That is an expected resource state.
    if (response.status() === 404 && /^\/api\/v1\/projects\/[^/]+\/road-geometry-submission$/.test(path)) return;
    errors.push(`${response.status()} ${path}`);
  });
  page.on('requestfailed', request => {
    const failure = request.failure()?.errorText;
    if (failure !== 'net::ERR_ABORTED') errors.push(`${failure} ${new URL(request.url()).pathname}`);
  });
  return errors;
}
