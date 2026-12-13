import {expect, test, type Page, type TestInfo} from '@playwright/test';
import {checkDom, observeUnexpectedErrors} from './stage-one-checks';
import {openSupervisor} from '../tools/test-profile.mjs';

const PROJECT_A = '72f84201-c001-4000-8000-000000000001';
const PROJECT_B = '72f84201-c001-4000-8000-000000000002';

type TimelineCall = {
  project: string;
  from: string | null;
  to: string | null;
  cursor: string | null;
  pageSize: string | null;
  aggregateType: string | null;
  aggregateId: string | null;
};

function makeEvent(idSuffix: string, sourceType: string, summary: string, occurredAt = '2026-12-01T08:00:00Z') {
  return {
    eventId: `e0000001-0001-4000-8000-${idSuffix.padStart(12, '0')}`,
    action: 'survey_task_created',
    occurredAt,
    actorDisplay: 'Kỹ thuật viên A',
    source: {
      type: sourceType,
      id: `a0000001-0001-4000-8000-${idSuffix.padStart(12, '0')}`,
      version: 'v1',
    },
    summary,
  };
}

function parseTimelineCall(url: URL): TimelineCall {
  const match = url.pathname.match(/\/api\/v1\/projects\/([^/]+)\/reports\/timeline$/);
  return {
    project: match ? decodeURIComponent(match[1]) : '',
    from: url.searchParams.get('from'),
    to: url.searchParams.get('to'),
    cursor: url.searchParams.get('cursor'),
    pageSize: url.searchParams.get('pageSize'),
    aggregateType: url.searchParams.get('aggregateType'),
    aggregateId: url.searchParams.get('aggregateId'),
  };
}

async function openActivity(page: Page, project: string, query = '') {
  await page.goto(`http://127.0.0.1:4177/#/${project}/activity${query ? '?' + query : ''}`);
  await expect(page.locator('.activityPage h1')).toContainText('Nhật ký hoạt động', {timeout: 15000});
}

test.describe('Task 3.1-A — ActivityLog URL, kỳ ngày +07:00, khóa 2 mốc UTC cursor & chống request cũ', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    test(`${vp.tag} — 3.1-A1: 24h/7d/30d khóa đúng 2 mốc UTC qua Trang sau/trước/Retry, Làm mới reset trang 1, type/q 0 GET`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      const calls: TimelineCall[] = [];
      let failNext = false;

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        const call = parseTimelineCall(new URL(route.request().url()));
        calls.push(call);
        if (failNext) {
          failNext = false;
          await route.fulfill({status: 503, contentType: 'application/json', body: JSON.stringify({message: 'Unavailable'})});
          return;
        }
        if (call.cursor === 'cursor-p2') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              items: [makeEvent('201', 'RepairItem', 'Bản ghi trang 2')],
              nextCursor: null,
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              makeEvent('101', 'SurveyTask', 'Bản ghi trang 1 khảo sát'),
              makeEvent('102', 'Case', 'Bản ghi trang 1 phản ánh'),
            ],
            nextCursor: 'cursor-p2',
          }),
        });
      });

      await openActivity(page, PROJECT_A);
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});

      // Verify all 3 relative presets: 24h, 7d, 30d
      for (const presetLabel of ['24 giờ qua', '7 ngày', '30 ngày']) {
        calls.length = 0;
        await page.getByRole('button', {name: presetLabel}).click();
        await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
        expect(calls.length).toBe(1);
        const p1 = calls[0];
        expect(p1.from, `${presetLabel} p1 has from`).toBeTruthy();
        expect(p1.to, `${presetLabel} p1 has to`).toBeTruthy();
        expect(p1.cursor, `${presetLabel} p1 cursor null`).toBeNull();

        // Wait briefly so Date.now() advances before clicking Trang sau
        await page.waitForTimeout(35);
        await page.getByRole('button', {name: 'Trang sau'}).click();
        await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});
        const p2 = calls[calls.length - 1];
        expect(p2.cursor).toBe('cursor-p2');
        expect(p2.from, `${presetLabel}: Trang sau must freeze exact from UTC`).toBe(p1.from);
        expect(p2.to, `${presetLabel}: Trang sau must freeze exact to UTC`).toBe(p1.to);

        // Trang trước keeps exact same frozen UTC bounds
        await page.waitForTimeout(35);
        await page.getByRole('button', {name: 'Trang trước'}).click();
        await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
        const backP1 = calls[calls.length - 1];
        expect(backP1.cursor).toBeNull();
        expect(backP1.from, `${presetLabel}: Trang trước keeps exact from UTC`).toBe(p1.from);
        expect(backP1.to, `${presetLabel}: Trang trước keeps exact to UTC`).toBe(p1.to);

        console.log(`[3.1-A1][${vp.tag}][${presetLabel}] p1=(${p1.from}..${p1.to}) p2=(${p2.from}..${p2.to},cursor=${p2.cursor}) backP1=(${backP1.from}..${backP1.to})`);
      }

      // On 30 ngày Page 2: trigger 503 -> Retry must preserve exact from/to & cursor!
      const p1BeforeRetry = calls[calls.length - 1];
      failNext = true;
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await expect(page.getByRole('button', {name: 'Thử tải lại'})).toBeVisible({timeout: 10000});
      const failedCall = calls[calls.length - 1];
      expect(failedCall.cursor).toBe('cursor-p2');
      expect(failedCall.from).toBe(p1BeforeRetry.from);
      expect(failedCall.to).toBe(p1BeforeRetry.to);

      await page.waitForTimeout(35);
      await page.getByRole('button', {name: 'Thử tải lại'}).click();
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});
      const retryCall = calls[calls.length - 1];
      expect(retryCall.cursor).toBe('cursor-p2');
      expect(retryCall.from, 'Retry must keep exact from UTC').toBe(p1BeforeRetry.from);
      expect(retryCall.to, 'Retry must keep exact to UTC').toBe(p1BeforeRetry.to);

      // Làm mới from Page 2 must reset to Page 1 (cursor=null) with a fresh window
      await page.waitForTimeout(35);
      await page.getByRole('button', {name: 'Làm mới'}).click();
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
      const refreshCall = calls[calls.length - 1];
      expect(refreshCall.cursor, 'Làm mới must reset to page 1 (no cursor)').toBeNull();
      expect(Date.parse(refreshCall.to!), 'Làm mới generates new to timestamp').toBeGreaterThan(Date.parse(p1BeforeRetry.to!));

      // Changing type & typing q must fire 0 extra timeline GET requests
      const countBeforeLocal = calls.length;
      await page.getByLabel('Lọc theo loại đối tượng').selectOption({index: 1});
      await page.getByLabel('Tìm trong nhật ký hoạt động').fill('khảo sát');
      await page.waitForTimeout(150);
      expect(calls.length, 'type/q changes must trigger 0 extra timeline GET requests').toBe(countBeforeLocal);

      await checkDom(page, info, `activity-31a-range-cursor-${vp.tag}`);
      const unexpected = errors.filter(e => !/^503 \/api\/v1\/projects\/[^/]+\/reports\/timeline/.test(e));
      expect(unexpected).toEqual([]);
    });

    test(`${vp.tag} — 3.1-A2: Ngày nhuận +07:00 chuẩn UTC, ngày sai/một đầu/ngược không crash + nút đặt lại giữ lựa chọn khác`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const calls: TimelineCall[] = [];

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        calls.push(parseTimelineCall(new URL(route.request().url())));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({items: [makeEvent('301', 'Case', 'Kiểm tra kỳ ngày')], nextCursor: null}),
        });
      });

      // 1) Valid leap day 2024-02-29 (+07:00 start/end of day)
      await openActivity(page, PROJECT_A, 'from=2024-02-29&to=2024-02-29');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});
      const leapCall = calls[calls.length - 1];
      expect(leapCall.from).toBe('2024-02-28T17:00:00.000Z');
      expect(leapCall.to).toBe('2024-02-29T16:59:59.999Z');

      // 2) Invalid custom dates: non-leap 2026-02-29, 2026-02-31, single bound, reversed, malformed
      for (const bad of [
        {qs: 'from=2026-02-29&to=2026-03-01&q=Ki%E1%BB%83m', name: 'non-leap-2026-02-29'},
        {qs: 'from=2026-02-31&to=2026-03-05&q=Ki%E1%BB%83m', name: 'impossible-2026-02-31'},
        {qs: 'from=2026-11-01&q=Ki%E1%BB%83m', name: 'single-from-only'},
        {qs: 'to=2026-11-01&q=Ki%E1%BB%83m', name: 'single-to-only'},
        {qs: 'from=2026-12-10&to=2026-11-01&q=Ki%E1%BB%83m', name: 'reversed-from-gt-to'},
        {qs: 'from=not-a-date&to=2026-11-01&q=Ki%E1%BB%83m', name: 'malformed'},
      ]) {
        calls.length = 0;
        await openActivity(page, PROJECT_A, bad.qs);
        await expect(page.locator('[data-testid="activity-period-warning"]')).toBeVisible({timeout: 10000});
        await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});
        for (const c of calls) {
          expect(c.from, `${bad.name}: must not send invalid from to BE`).toBeNull();
          expect(c.to, `${bad.name}: must not send invalid to to BE`).toBeNull();
        }
        const warnText = (await page.locator('[data-testid="activity-period-warning"]').textContent()) ?? '';
        expect(warnText).not.toContain('not-a-date');
        expect(warnText).not.toContain('RangeError');
      }

      // 3) Invalid date + range=7d + metric + q: MUST fall back to Toàn kỳ (NOT 7d!),
      //    keep invalid dates in URL when only changing type, reset to Toàn kỳ keeping q/type/metric,
      //    and handle Back from a new period back to the invalid-date URL on the same mount.
      calls.length = 0;
      const badWithRangeQs = 'from=2026-02-31&to=2026-03-03&range=7d&metric=repairAcceptanceRate&q=Ki%E1%BB%83m';
      await openActivity(page, PROJECT_A, badWithRangeQs);
      await expect(page.locator('[data-testid="activity-period-warning"]')).toHaveCount(1, {timeout: 10000});
      await expect(page.getByRole('button', {name: 'Toàn kỳ', exact: true})).toHaveAttribute('aria-pressed', 'true');
      for (const c of calls) {
        expect(c.from, 'invalid date + range=7d must NOT send 7d from').toBeNull();
        expect(c.to, 'invalid date + range=7d must NOT send 7d to').toBeNull();
      }

      // Changing type while invalid date is present keeps invalid from/to in URL and triggers 0 extra GET
      const callsBeforeType = calls.length;
      await page.getByLabel('Lọc theo loại đối tượng').selectOption('case');
      await page.waitForTimeout(80);
      expect(calls.length, 'changing type keeps 0 extra GET').toBe(callsBeforeType);
      const hashAfterType = await page.evaluate(() => decodeURIComponent(location.hash));
      expect(hashAfterType).toContain('from=2026-02-31');
      expect(hashAfterType).toContain('to=2026-03-03');
      expect(hashAfterType).toContain('type=case');
      await expect(page.locator('[data-testid="activity-period-warning"]')).toHaveCount(1);

      // Clicking "Đặt lại về Toàn kỳ" keeps Toàn kỳ, strips from/to and stale range=7d, preserves q/type/metric
      calls.length = 0;
      await page.locator('[data-testid="activity-period-warning"] button').click();
      await expect(page.locator('[data-testid="activity-period-warning"]')).toHaveCount(0);
      await expect(page.getByRole('button', {name: 'Toàn kỳ', exact: true})).toHaveAttribute('aria-pressed', 'true');
      const afterResetHash = await page.evaluate(() => decodeURIComponent(location.hash));
      expect(afterResetHash).not.toContain('from=');
      expect(afterResetHash).not.toContain('to=');
      expect(afterResetHash).not.toContain('range=7d');
      expect(afterResetHash).toContain('range=all');
      expect(afterResetHash).toContain('metric=repairAcceptanceRate');
      expect(afterResetHash).toContain('type=case');
      expect(afterResetHash).toContain('q=Kiểm');
      for (const c of calls) {
        expect(c.from, 'reset to Toàn kỳ must NOT send 7d from').toBeNull();
        expect(c.to, 'reset to Toàn kỳ must NOT send 7d to').toBeNull();
      }

      // 4) Back from a new period (valid 7d URL) back to invalid-date URL on the SAME mount:
      //    must NOT emit a stale 7d request or keep 7d state.
      await openActivity(page, PROJECT_A, badWithRangeQs);
      await expect(page.locator('[data-testid="activity-period-warning"]')).toHaveCount(1);
      await page.evaluate(p => { location.hash = `#/${p}/activity?range=7d`; }, PROJECT_A);
      await expect(page.getByRole('button', {name: '7 ngày'})).toHaveAttribute('aria-pressed', 'true', {timeout: 10000});
      calls.length = 0;
      await page.goBack();
      await expect(page.locator('[data-testid="activity-period-warning"]')).toHaveCount(1, {timeout: 10000});
      await expect(page.getByRole('button', {name: 'Toàn kỳ', exact: true})).toHaveAttribute('aria-pressed', 'true');
      await page.waitForTimeout(100);
      expect(calls.length, 'Back from 7d to invalid-date must fetch Toàn kỳ').toBeGreaterThanOrEqual(1);
      for (const c of calls) {
        expect(c.from, 'Back to invalid-date+range=7d must NOT send 7d from').toBeNull();
        expect(c.to, 'Back to invalid-date+range=7d must NOT send 7d to').toBeNull();
      }

      await checkDom(page, info, `activity-31a-period-${vp.tag}`);
      expect(errors).toEqual([]);
    });

    test(`${vp.tag} — 3.1-A3: type=all override metric, range=all tường minh trên URL khi giữ metric và sống qua F5`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              makeEvent('401', 'SurveyTask', 'Khảo sát tuyến'),
              makeEvent('402', 'Case', 'Phản ánh mặt đường'),
            ],
            nextCursor: null,
          }),
        });
      });

      // 1) Explicit type=all overrides metric=surveyTasksByStatus -> shows all 2 items
      await openActivity(page, PROJECT_A, 'metric=surveyTasksByStatus&type=all');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
      await expect(page.getByLabel('Lọc theo loại đối tượng')).toHaveValue('ALL');

      // 2) From Reports period + metric -> click Toàn kỳ -> URL writes explicit range=all & keeps metric, survives F5
      await openActivity(page, PROJECT_A, 'metric=surveyTasksByStatus&from=2026-11-01&to=2026-11-07');
      await expect(page.locator('[data-testid="activity-report-context"]')).toBeVisible({timeout: 10000});
      await page.getByRole('button', {name: 'Toàn kỳ'}).click();
      const hashAfterAll = await page.evaluate(() => location.hash);
      expect(hashAfterAll).toContain('range=all');
      expect(hashAfterAll).toContain('metric=surveyTasksByStatus');
      expect(hashAfterAll).not.toContain('from=');
      expect(hashAfterAll).not.toContain('to=');

      await page.reload();
      await expect(page.locator('.activityPage h1')).toContainText('Nhật ký hoạt động', {timeout: 15000});
      const hashAfterReload = await page.evaluate(() => location.hash);
      expect(hashAfterReload).toContain('range=all');
      expect(hashAfterReload).toContain('metric=surveyTasksByStatus');
      await expect(page.locator('[data-testid="activity-report-context"]')).toContainText(/đã đổi kỳ|Toàn kỳ/i);

      await checkDom(page, info, `activity-31a-url-override-${vp.tag}`);
      expect(errors).toEqual([]);
    });

    test(`${vp.tag} — 3.1-A4: Mock 400 cursor lệch về trang đầu sạch + rapid switch dự án/kỳ không gửi cursor cũ hay đè response trễ`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      const calls: TimelineCall[] = [];
      let cursor400Once = true;
      let releaseSlowA!: () => void;
      const slowGateA = new Promise<void>(resolve => { releaseSlowA = resolve; });
      let holdSlowA = false;

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        const call = parseTimelineCall(new URL(route.request().url()));
        calls.push(call);
        if (call.project === PROJECT_A && holdSlowA) {
          holdSlowA = false;
          await slowGateA;
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({items: [makeEvent('999', 'Case', 'DỮ LIỆU CŨ PROJECT A KHÔNG ĐƯỢC ĐÈ')], nextCursor: null}),
          });
          return;
        }
        if (call.cursor === 'cursor-stale' && cursor400Once) {
          cursor400Once = false;
          await route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({code: 'invalid_cursor', message: 'Cursor does not match filter hash'}),
          });
          return;
        }
        if (call.project === PROJECT_B) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({items: [makeEvent('502', 'RepairItem', 'Dữ liệu mới của Project B')], nextCursor: null}),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [makeEvent('501', 'SurveyTask', 'Trang 1 Project A')],
            nextCursor: 'cursor-stale',
          }),
        });
      });

      // 1) Mock 400 cursor mismatch -> clear Vietnamese alert + "Về trang đầu" recovers Page 1 cleanly
      await openActivity(page, PROJECT_A);
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await expect(page.getByRole('button', {name: 'Về trang đầu'})).toBeVisible({timeout: 10000});
      const alertText = (await page.locator('.activityPage [role="alert"]').first().textContent()) ?? '';
      expect(alertText).not.toContain('400');
      expect(alertText).not.toContain('invalid_cursor');

      await page.getByRole('button', {name: 'Về trang đầu'}).click();
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});
      expect(calls[calls.length - 1].cursor).toBeNull();

      // 2) Rapid switch: go to Page 2 on Project A (held slow) -> immediately switch to Project B
      holdSlowA = true;
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await page.waitForTimeout(30);
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_B}/activity`);
      await expect(page.locator('.activityTable tbody tr')).toContainText('Dữ liệu mới của Project B', {timeout: 10000});

      // Release delayed Project A response -> must NOT overwrite Project B!
      releaseSlowA();
      await page.waitForTimeout(150);
      await expect(page.locator('.activityTable tbody tr')).toContainText('Dữ liệu mới của Project B');
      await expect(page.locator('.activityTable')).not.toContainText('DỮ LIỆU CŨ PROJECT A');

      // Every call to Project B must have cursor === null (never leaked cursor-stale from Project A!)
      const callsToB = calls.filter(c => c.project === PROJECT_B);
      expect(callsToB.length).toBeGreaterThanOrEqual(1);
      expect(callsToB.every(c => c.cursor === null), `Project B received stale cursor: ${JSON.stringify(callsToB)}`).toBe(true);

      await checkDom(page, info, `activity-31a-400-rapid-${vp.tag}`);
      const unexpected = errors.filter(e => !/^400 \/api\/v1\/projects\/[^/]+\/reports\/timeline/.test(e));
      expect(unexpected).toEqual([]);
    });
  }
});

test.describe('Task 3.1-B — Canonical type/alias, tìm tiếng Việt d→đ + IME, 0 GET khi lọc, Back/F5 & 2 entry cùng route', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    test(`${vp.tag} — 3.1-B1: Gộp alias SurveyTask/SurveyRequest & Case/IncidentCase, OTHER fallback, legacy URL & giữ option khi sang trang trống loại`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        const cursor = new URL(route.request().url()).searchParams.get('cursor');
        if (cursor === 'b1-p2') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              items: [makeEvent('611', 'RepairItem', 'Hạng mục sửa chữa trang 2')],
              nextCursor: 'b1-p3',
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              makeEvent('601', 'SurveyTask', 'Nhiệm vụ khảo sát loại Task'),
              makeEvent('602', 'SurveyRequest', 'Nhiệm vụ khảo sát loại Request'),
              makeEvent('603', 'Case', 'Phản ánh loại Case'),
              makeEvent('604', 'IncidentCase', 'Phản ánh loại IncidentCase'),
              makeEvent('605', 'RoadGeometryDraft', 'Bản nháp tim tuyến'),
              makeEvent('606', 'NewSourceEntity', 'Sự kiện nguồn hệ thống mới'),
            ],
            nextCursor: 'b1-p2',
          }),
        });
      });

      await openActivity(page, PROJECT_A);
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(6, {timeout: 10000});

      const select = page.getByLabel('Lọc theo loại đối tượng');
      const optionTexts = await select.locator('option').allTextContents();
      // Deduplicated aliases: exact 1 "Nhiệm vụ khảo sát" and 1 "Hồ sơ phản ánh", no raw NewSourceEntity
      expect(optionTexts.filter(t => t === 'Nhiệm vụ khảo sát')).toHaveLength(1);
      expect(optionTexts.filter(t => t === 'Hồ sơ phản ánh')).toHaveLength(1);
      expect(optionTexts).toContain('Bản nháp tuyến');
      expect(optionTexts).toContain('Đối tượng khác');
      expect(optionTexts.join(' ')).not.toContain('NewSourceEntity');

      // Select canonical survey -> matches BOTH SurveyTask and SurveyRequest
      await select.selectOption('survey');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2);

      // Select canonical case -> matches BOTH Case and IncidentCase
      await select.selectOption('case');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2);

      // Legacy URL ?type=SurveyRequest maps to canonical 'survey' and matches BOTH aliases
      await openActivity(page, PROJECT_A, 'type=SurveyRequest');
      await expect(select).toHaveValue('survey');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2);

      // Move to Page 2 (only RepairItem, 0 survey rows): select MUST keep 'survey' (not snap to ALL), Trang sau stays enabled
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
      await expect(select).toHaveValue('survey');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(0);
      await expect(page.getByRole('button', {name: 'Trang sau'})).toBeEnabled();

      await checkDom(page, info, `activity-31b-canonical-${vp.tag}`);
      expect(errors).toEqual([]);
    });

    test(`${vp.tag} — 3.1-B2: Tìm tiếng Việt d→đ không dấu/có dấu, gõ thật + F5 ngay, IME composition & 0 GET thừa`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      let getCount = 0;
      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        getCount += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              makeEvent('701', 'Case', 'Đoạn đường Kênh Đông cần kiểm định mặt nhựa'),
              makeEvent('702', 'RepairItem', 'Bàn giao nghiệm thu cống thoát nước'),
            ],
            nextCursor: null,
          }),
        });
      });

      await openActivity(page, PROJECT_A);
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
      const countAfterLoad = getCount;

      const search = page.getByLabel('Tìm trong nhật ký hoạt động');
      // 1) Real unaccented typing with d->đ ("doan duong ken") matches "Đoạn đường Kênh Đông"
      await search.click();
      await page.keyboard.type('doan duong');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1);
      await expect(page.locator('.activityTable tbody tr').first()).toContainText('Đoạn đường Kênh Đông');
      expect(await search.inputValue()).toBe('doan duong');
      expect(getCount, 'typing q must fire 0 extra GET').toBe(countAfterLoad);

      // 2) Real accented Vietnamese typing + immediate F5 reload (no 250ms debounce loss!)
      await search.fill('');
      await page.keyboard.type('Đoạn đường');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1);
      await page.reload();
      await expect(page.locator('.activityPage h1')).toContainText('Nhật ký hoạt động', {timeout: 15000});
      await expect(page.getByLabel('Tìm trong nhật ký hoạt động')).toHaveValue('Đoạn đường');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1);

      // 3) Separate IME composition test: compositionstart holds URL sync until compositionend commits
      const searchAfterReload = page.getByLabel('Tìm trong nhật ký hoạt động');
      await searchAfterReload.fill('');
      const countBeforeIme = getCount;
      await searchAfterReload.focus();
      await searchAfterReload.evaluate(el => {
        el.dispatchEvent(new CompositionEvent('compositionstart', {bubbles: true, data: ''}));
      });
      await searchAfterReload.fill('du');
      const hashMidComp = await page.evaluate(() => decodeURIComponent(location.hash));
      expect(hashMidComp, 'URL must not commit half-composed IME text').not.toContain('q=du');

      await searchAfterReload.evaluate(el => {
        const input = el as HTMLInputElement;
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(input, 'đường');
        input.dispatchEvent(new Event('input', {bubbles: true}));
        input.dispatchEvent(new CompositionEvent('compositionend', {bubbles: true, data: 'đường'}));
      });
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1);
      const hashAfterComp = await page.evaluate(() => decodeURIComponent(location.hash));
      expect(hashAfterComp).toContain('q=đường');
      expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('Tìm trong nhật ký hoạt động');
      expect(getCount, 'IME composition must fire 0 extra GET').toBe(countBeforeIme);

      await checkDom(page, info, `activity-31b-search-ime-${vp.tag}`);
      expect(errors).toEqual([]);
    });

    test(`${vp.tag} — 3.1-B3: Click thật từ trang 2 sang hồ sơ rồi Back giữ trang/bộ lọc/scroll + 2 entry cùng route không đè cache`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      const CASE_TARGET = 'a0000001-0001-4000-8000-000000000810';
      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        const cursor = new URL(route.request().url()).searchParams.get('cursor');
        if (cursor === 'b3-p2') {
          const rows = Array.from({length: 12}, (_, i) =>
            makeEvent(String(801 + i), 'Case', `Phản ánh đoạn đường trang 2 mục ${i + 1}`),
          );
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: rows, nextCursor: null})});
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              makeEvent('800', 'Case', 'Phản ánh đoạn đường trang 1'),
              makeEvent('899', 'RepairItem', 'Hạng mục khác trang 1'),
            ],
            nextCursor: 'b3-p2',
          }),
        });
      });

      // Stub Case detail so clicking "Mở hồ sơ phản ánh" renders cleanly
      await page.route(url => url.pathname === `/api/v1/cases/${CASE_TARGET}`, async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({id: CASE_TARGET, projectId: PROJECT_A, status: 'ASSIGNED', version: 'v1', createdAt: '2026-12-01T08:00:00Z', reportIds: [], defectIds: []}),
        });
      });
      await page.route(url => url.pathname === `/api/v1/cases/${CASE_TARGET}/reports`, async route => {
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
      });
      await page.route(url => url.pathname === `/api/v1/cases/${CASE_TARGET}/routing-decisions`, async route => {
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: []})});
      });

      // 1) Page 1 -> Trang sau (Page 2) -> filter case + q="duong" -> scroll down -> real click link -> browser Back
      await openActivity(page, PROJECT_A);
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
      await page.getByRole('button', {name: '7 ngày'}).click();
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(12);

      await page.getByLabel('Lọc theo loại đối tượng').selectOption('case');
      await page.getByLabel('Tìm trong nhật ký hoạt động').click();
      await page.keyboard.type('duong');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(12);

      const targetLink = page.locator(`a.activityJump[href*="${CASE_TARGET}"]`);
      await targetLink.scrollIntoViewIfNeeded();
      await page.waitForTimeout(80);
      const beforeClick = await page.evaluate(id => {
        const a = document.querySelector<HTMLAnchorElement>(`a.activityJump[href*="${id}"]`);
        return {
          y: Math.round(window.scrollY),
          top: a ? Math.round(a.getBoundingClientRect().top) : null,
        };
      }, CASE_TARGET);

      await targetLink.click();
      await expect(page).toHaveURL(new RegExp(`cases/${CASE_TARGET}`), {timeout: 10000});
      await expect(page.locator('h1')).toContainText('Hồ sơ phản ánh', {timeout: 10000});

      // Real browser Back -> restores Page 2, type=case, q=duong, range=7d, and scroll position!
      await page.goBack();
      await expect(page.locator('.activityPage[data-route-ready="true"]')).toBeVisible({timeout: 10000});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
      await expect(page.getByLabel('Lọc theo loại đối tượng')).toHaveValue('case');
      await expect(page.getByLabel('Tìm trong nhật ký hoạt động')).toHaveValue('duong');
      await expect(page.getByRole('button', {name: '7 ngày'})).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(async () => page.evaluate(id => {
        const a = document.querySelector<HTMLAnchorElement>(`a.activityJump[href*="${id}"]`);
        return a ? Math.round(a.getBoundingClientRect().top) : null;
      }, CASE_TARGET), {timeout: 5000}).toBeTruthy();
      const afterBack = await page.evaluate(id => {
        const a = document.querySelector<HTMLAnchorElement>(`a.activityJump[href*="${id}"]`);
        return {
          y: Math.round(window.scrollY),
          top: a ? Math.round(a.getBoundingClientRect().top) : null,
        };
      }, CASE_TARGET);
      expect(Math.abs((afterBack.top ?? 0) - (beforeClick.top ?? 0)), 'Back restores row vertical position').toBeLessThanOrEqual(16);

      await checkDom(page, info, `activity-31b-back-p2-${vp.tag}`);

      // 2) Two distinct ActivityLog entries on SAME route/project/period while mounted (no cache collision!)
      await openActivity(page, PROJECT_A);
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
      await page.getByLabel('Tìm trong nhật ký hoạt động').fill('duong');

      // Push a second ActivityLog entry on the SAME route/project/period with different q while ActivityLog stays mounted
      await page.evaluate(p => { location.hash = `#/${p}/activity?q=khac`; }, PROJECT_A);
      await expect(page.getByLabel('Tìm trong nhật ký hoạt động')).toHaveValue('khac', {timeout: 10000});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 1', {timeout: 10000});

      // Back to Entry 1 -> still Page 2 + q=duong!
      await page.goBack();
      await expect(page.getByLabel('Tìm trong nhật ký hoạt động')).toHaveValue('duong', {timeout: 10000});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});

      // Forward to Entry 2 -> still Page 1 + q=khac!
      await page.goForward();
      await expect(page.getByLabel('Tìm trong nhật ký hoạt động')).toHaveValue('khac', {timeout: 10000});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 1', {timeout: 10000});

      expect(errors).toEqual([]);
    });
  }
});

test.describe('Task 3.1-C — Việt hóa action/type/actor/summary/context, Reports→Mở Nhật ký, link & ShortId an toàn', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    test(`${vp.tag} — 3.1-C1: Luồng thật Reports → 7 ngày → Đối chiếu → Mở Nhật ký (metric tham chiếu & metric có mapping), 0 chuỗi kỹ thuật`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              makeEvent('901', 'SurveyTask', 'Khảo sát đoạn đầu tuyến'),
              makeEvent('902', 'RepairItem', 'Nghiệm thu hạng mục sửa chữa'),
            ],
            nextCursor: null,
          }),
        });
      });

      // 1) Real flow: Reports -> 7 ngày -> Đối chiếu -> select Tỷ lệ nghiệm thu sửa chữa (reference-only) -> Mở Nhật ký
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_A}/reports`);
      await expect(page.locator('h1')).toContainText('Báo cáo dự án', {timeout: 15000});
      await page.getByRole('button', {name: '7 ngày'}).click();
      await page.getByRole('tab', {name: 'Đối chiếu'}).click();
      const metricSelect = page.getByLabel('Chỉ số');
      await expect(metricSelect).toBeVisible({timeout: 10000});
      await metricSelect.selectOption('repairAcceptanceRate');

      const openLogLink = page.locator('#report-comparison').getByRole('link', {name: /Nhật ký/i}).first();
      await expect(openLogLink).toBeVisible({timeout: 10000});
      await openLogLink.click();

      await expect(page.locator('.activityPage h1')).toContainText('Nhật ký hoạt động', {timeout: 15000});
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});
      const banner = page.locator('[data-testid="activity-report-context"]');
      await expect(banner).toContainText('Tỷ lệ nghiệm thu sửa chữa');
      await expect(banner).toContainText('ngữ cảnh tham chiếu');
      await expect(page.getByLabel('Lọc theo loại đối tượng')).toHaveValue('ALL');
      await expect(page.locator('[data-testid="activity-count-summary"]')).toHaveText('Hiển thị 2 trên 2 bản ghi của trang này · Trang 1');

      const pageText = (await page.locator('.activityPage').textContent()) ?? '';
      expect(pageText).not.toContain('repairAcceptanceRate');
      expect(pageText).not.toContain('từ BE');
      expect(pageText).not.toContain('GET /projects');
      expect(pageText).not.toContain('WebSession');

      // 2) reportsReceived stays reference-only (does not force type=Report)
      await openActivity(page, PROJECT_A, 'metric=reportsReceived');
      await expect(banner).toContainText('Phản ánh tiếp nhận');
      await expect(banner).toContainText('ngữ cảnh tham chiếu');
      await expect(page.getByLabel('Lọc theo loại đối tượng')).toHaveValue('ALL');

      // 3) Mapped metric surveyTasksByStatus pre-selects canonical 'survey' and shows Vietnamese label
      await openActivity(page, PROJECT_A, 'metric=surveyTasksByStatus');
      await expect(banner).toContainText('Nhiệm vụ khảo sát');
      await expect(banner).not.toContainText('ngữ cảnh tham chiếu');
      await expect(page.getByLabel('Lọc theo loại đối tượng')).toHaveValue('survey');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1);

      await checkDom(page, info, `activity-31c-reports-flow-${vp.tag}`);
      expect(errors).toEqual([]);
    });

    test(`${vp.tag} — 3.1-C2: Việt hóa producer/mã lạ, giữ nguyên ghi chú con người, link đúng màn & fallback nguồn thiếu/sai`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      const DRAFT_ID = 'd0000001-0001-4000-8000-000000000911';
      const CASE_ID = 'c0000001-0001-4000-8000-000000000912';
      const OTHER_ID = 'f0000001-0001-4000-8000-000000000913';
      const ACTOR_UUID = '11111111-2222-4333-8444-555555555555';

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                eventId: 'e1000001-0001-4000-8000-000000000911',
                action: 'geometry_draft_submitted',
                occurredAt: '2026-12-01T08:00:00Z',
                actorDisplay: 'worker-01',
                source: {type: 'RoadGeometryDraft', id: DRAFT_ID, version: 'v1'},
                summary: 'Geometry draft submitted.',
              },
              {
                eventId: 'e1000001-0001-4000-8000-000000000912',
                action: 'case_created',
                occurredAt: '2026-12-01T08:10:00Z',
                actorDisplay: 'NGUYEN VAN A',
                source: {type: 'Case', id: CASE_ID, version: 'v1'},
                summary: 'DA KIEM TRA HIEN TRUONG KM2+300',
              },
              {
                eventId: 'e1000001-0001-4000-8000-000000000913',
                action: 'UNKNOWN_INTERNAL_ACTION',
                occurredAt: '2026-12-01T08:20:00Z',
                actorDisplay: ACTOR_UUID,
                source: {type: 'NewSourceEntity', id: OTHER_ID, version: 'v1'},
                summary: 'ERR_WORKER_TIMEOUT',
              },
              {
                eventId: 'e1000001-0001-4000-8000-000000000914',
                action: 'AI_ATTEMPT.Ingested',
                occurredAt: '2026-12-01T08:30:00Z',
                actorDisplay: 'system',
                source: {type: 'RepairItem', id: 'bad-id-123', version: 'v1'},
                summary: 'Persisted worker terminal outcome; no human executor is recorded.',
              },
              {
                eventId: 'e1000001-0001-4000-8000-000000000915',
                action: 'survey_task_created',
                occurredAt: '2026-12-01T08:40:00Z',
                actorDisplay: '',
                source: null,
                summary: 'Mat duong nut nhe can theo doi',
              },
            ],
            nextCursor: null,
          }),
        });
      });

      await openActivity(page, PROJECT_A);
      const rows = page.locator('.activityTable tbody tr');
      await expect(rows).toHaveCount(5, {timeout: 10000});

      // Row 1: RoadGeometryDraft -> Bản nháp tuyến, worker-01 -> Hệ thống, link Mở màn Tuyến
      await expect(rows.nth(0)).toContainText('Trình duyệt bản nháp tuyến');
      await expect(rows.nth(0)).toContainText('Bản nháp tuyến');
      await expect(rows.nth(0)).toContainText('Hệ thống');
      await expect(rows.nth(0)).toContainText('Đã trình duyệt bản nháp tim tuyến.');
      await expect(rows.nth(0).locator('a.activityJump')).toHaveAttribute('href', `#/${PROJECT_A}/geometry`);

      // Row 2: Human uppercase unaccented actor & note MUST stay verbatim!
      await expect(rows.nth(1)).toContainText('NGUYEN VAN A');
      await expect(rows.nth(1)).toContainText('DA KIEM TRA HIEN TRUONG KM2+300');
      await expect(rows.nth(1).locator('a.activityJump')).toHaveAttribute('href', `#/${PROJECT_A}/cases/${CASE_ID}`);

      // Row 3: Unknown entity, unknown action, UUID actor, technical error summary -> all safely localized, 0 dead link
      await expect(rows.nth(2)).toContainText('Cập nhật nghiệp vụ hệ thống');
      await expect(rows.nth(2)).toContainText('Đối tượng khác');
      await expect(rows.nth(2)).toContainText('Hệ thống');
      await expect(rows.nth(2)).toContainText('Hệ thống đã ghi nhận cập nhật kỹ thuật.');
      await expect(rows.nth(2).locator('a.activityJump')).toHaveCount(0);
      await expect(rows.nth(2).locator('button[aria-label*="mã hồ sơ nguồn"]')).toHaveCount(1);

      // Row 4: Malformed source.id -> no ShortId, no broken link, shows Không có mã nguồn
      await expect(rows.nth(3)).toContainText('Không có mã nguồn');
      await expect(rows.nth(3).locator('a.activityJump')).toHaveCount(0);
      await expect(rows.nth(3)).toContainText('Hệ thống AI đã tự động lưu kết quả phân tích hoàn tất.');

      // Row 5: Missing source -> no crash, human unaccented note preserved verbatim
      await expect(rows.nth(4)).toContainText('Không có mã nguồn');
      await expect(rows.nth(4)).toContainText('Mat duong nut nhe can theo doi');

      // Global leak check: zero technical tokens/UUIDs exposed in UI text
      const tableText = (await page.locator('.activityPage').textContent()) ?? '';
      expect(tableText).not.toContain('NewSourceEntity');
      expect(tableText).not.toContain('UNKNOWN_INTERNAL_ACTION');
      expect(tableText).not.toContain('ERR_WORKER_TIMEOUT');
      expect(tableText).not.toContain(ACTOR_UUID);
      expect(tableText).not.toContain('bad-id-123');
      expect(tableText).not.toContain('worker-01');
      expect(tableText).not.toContain('GET /projects');
      expect(tableText).not.toContain('WebSession');

      // <option value="ALL"> is concise "Tất cả đối tượng" (no fake count)
      await expect(page.getByLabel('Lọc theo loại đối tượng').locator('option[value="ALL"]')).toHaveText('Tất cả đối tượng');

      await checkDom(page, info, `activity-31c-labels-sources-${vp.tag}`);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('Task 3.1-D: Kỳ báo cáo, 5 trạng thái, Focus Retry, Clipboard & Layout đa kích thước', () => {
  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    test(`${vp.tag} — 3.1-D1: Kỳ báo cáo đang áp dụng, Toàn kỳ chỉ bật khi GET không giới hạn (click/F5/Back) + Clipboard ShortId`, async ({page, context}, info) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      const FULL_SOURCE_UUID = 'a0000000-0000-4000-8000-000000000001';
      const timelineRequests: string[] = [];
      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        timelineRequests.push(route.request().url());
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                eventId: 'evt-d1-1',
                occurredAt: '2026-03-01T08:00:00Z',
                action: 'survey_task_updated',
                actorDisplay: 'Nguyễn Văn An',
                source: {type: 'SurveyTask', id: FULL_SOURCE_UUID},
                summary: 'Cập nhật phạm vi khảo sát đoạn đầu tuyến đường Kênh Đông.',
              },
            ],
            nextCursor: null,
          }),
        });
      });

      // Open with explicit custom report period
      await openActivity(page, PROJECT_A, 'metric=surveyTasksByStatus&from=2026-02-28&to=2026-03-01');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});

      const allBtn = page.getByRole('button', {name: 'Toàn kỳ', exact: true});
      const btn24h = page.getByRole('button', {name: '24 giờ qua', exact: true});
      const btn7d = page.getByRole('button', {name: '7 ngày', exact: true});
      const btn30d = page.getByRole('button', {name: '30 ngày', exact: true});
      const activePeriodBadge = page.locator('[data-testid="activity-active-period"]');

      // GET truly had from & to => NONE of the 4 presets is pressed, active period badge visible
      const firstReqUrl = new URL(timelineRequests.at(-1)!);
      expect(firstReqUrl.searchParams.get('from')).toBe('2026-02-27T17:00:00.000Z');
      expect(firstReqUrl.searchParams.get('to')).toBe('2026-03-01T16:59:59.999Z');
      await expect(allBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(btn24h).toHaveAttribute('aria-pressed', 'false');
      await expect(btn7d).toHaveAttribute('aria-pressed', 'false');
      await expect(btn30d).toHaveAttribute('aria-pressed', 'false');
      await expect(activePeriodBadge).toContainText('28/02/2026 – 01/03/2026');

      // F5 reload preserves custom period & keeps Toàn kỳ unpressed
      await page.reload({waitUntil: 'domcontentloaded'});
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});
      await expect(allBtn).toHaveAttribute('aria-pressed', 'false');
      await expect(activePeriodBadge).toContainText('28/02/2026 – 01/03/2026');

      // Real ShortId clipboard copy: UI displays short "#a000", clipboard receives full valid UUID
      const copyBtn = page.locator('.activityTable tbody tr').first().locator('button[aria-label*="mã hồ sơ nguồn"]');
      await expect(copyBtn).toContainText('#a000');
      await copyBtn.click();
      const copied = await page.evaluate(() => navigator.clipboard.readText());
      expect(copied).toBe(FULL_SOURCE_UUID);

      await checkDom(page, info, `activity-31d-custom-period-${vp.tag}`);

      // Click Toàn kỳ -> GET has NO from/to, Toàn kỳ becomes aria-pressed="true", active period pill hidden
      const beforeAllCount = timelineRequests.length;
      await allBtn.click();
      await expect.poll(() => timelineRequests.length).toBeGreaterThan(beforeAllCount);
      const allReqUrl = new URL(timelineRequests.at(-1)!);
      expect(allReqUrl.searchParams.get('from')).toBeNull();
      expect(allReqUrl.searchParams.get('to')).toBeNull();
      await expect(allBtn).toHaveAttribute('aria-pressed', 'true');
      await expect(activePeriodBadge).toHaveCount(0);

      // Click 7 ngày -> 7 ngày pressed
      const before7dCount = timelineRequests.length;
      await btn7d.click();
      await expect.poll(() => timelineRequests.length).toBeGreaterThan(before7dCount);
      await expect(btn7d).toHaveAttribute('aria-pressed', 'true');
      await expect(allBtn).toHaveAttribute('aria-pressed', 'false');

      // Open custom period -> navigate to another page -> Browser Back restores custom period with Toàn kỳ unpressed
      await openActivity(page, PROJECT_A, 'metric=surveyTasksByStatus&from=2026-02-28&to=2026-03-01');
      await expect(allBtn).toHaveAttribute('aria-pressed', 'false', {timeout: 10000});
      await expect(activePeriodBadge).toContainText('28/02/2026 – 01/03/2026');
      await page.locator('.activityTable tbody tr').first().locator('a.activityJump').click();
      await expect(page).toHaveURL(new RegExp(`surveys/${FULL_SOURCE_UUID}`), {timeout: 10000});
      await page.goBack();
      await expect(page.locator('.activityPage h1')).toContainText('Nhật ký hoạt động', {timeout: 10000});
      await expect(allBtn).toHaveAttribute('aria-pressed', 'false', {timeout: 10000});
      await expect(activePeriodBadge).toContainText('28/02/2026 – 01/03/2026');

      expect(errors).toEqual([]);
    });

    test(`${vp.tag} — 3.1-D2: 5 trạng thái (loading, empty API, empty local, 503 Retry giữ focus & chặn lặp, 403 1 alert)`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      type PendingHandler = {resolve: (action: {status: number; body: unknown}) => void; url: string};
      const pending: PendingHandler[] = [];
      let mode: 'hold' | 'auto-ok' | 'auto-empty' = 'hold';
      let getCount = 0;

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        getCount++;
        const reqUrl = route.request().url();
        if (mode === 'auto-ok') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              items: [
                makeEvent('901', 'SurveyTask', 'Khảo sát đoạn đầu tuyến trang 1'),
                makeEvent('902', 'Case', 'Hồ sơ phản ánh trang 1'),
              ],
              nextCursor: 'd2-cur-p2',
            }),
          });
          return;
        }
        if (mode === 'auto-empty') {
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: [], nextCursor: null})});
          return;
        }
        const decision = await new Promise<{status: number; body: unknown}>(resolve => {
          pending.push({resolve, url: reqUrl});
        });
        await route.fulfill({status: decision.status, contentType: 'application/json', body: JSON.stringify(decision.body)});
      });

      // 1) Loading state (held)
      await page.goto(`http://127.0.0.1:4177/#/${PROJECT_A}/activity?range=7d`, {waitUntil: 'domcontentloaded'});
      await expect(page.getByText('Đang tải nhật ký hoạt động…')).toBeVisible({timeout: 10000});
      const loadingText = (await page.locator('.activityPage').textContent()) ?? '';
      expect(loadingText).not.toContain('từ BE');
      expect(loadingText).not.toContain('WebSession');

      // 2) Empty API state with Xem toàn kỳ CTA
      await expect.poll(() => pending.length).toBeGreaterThanOrEqual(1);
      pending.shift()!.resolve({status: 200, body: {items: [], nextCursor: null}});
      await expect(page.getByText('Chưa có bản ghi nhật ký trong khoảng thời gian đã chọn.')).toBeVisible({timeout: 10000});
      await expect(page.getByRole('button', {name: 'Xem toàn kỳ'})).toBeVisible();

      // Switch to Toàn kỳ -> load Page 1 (2 items, nextCursor=d2-cur-p2)
      mode = 'auto-ok';
      await page.getByRole('button', {name: 'Xem toàn kỳ'}).click();
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2, {timeout: 10000});

      // 3) Empty local filter + Xóa bộ lọc trang này (0 extra GET)
      const beforeLocalFilter = getCount;
      await page.getByLabel('Tìm trong nhật ký hoạt động').fill('khong-khop-gi-het');
      await expect(page.getByText('Không có dòng nhật ký nào trên trang này khớp bộ lọc.')).toBeVisible();
      await page.getByRole('button', {name: 'Xóa bộ lọc trang này'}).click();
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2);
      expect(getCount, 'Clearing local filter must not fire extra GET').toBe(beforeLocalFilter);

      // Prepare Page 2 with q + type, then trigger 503 on Page 2
      await page.getByLabel('Lọc theo loại đối tượng').selectOption('survey');
      await page.getByLabel('Tìm trong nhật ký hoạt động').fill('tuyến');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1);

      mode = 'hold';
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await expect.poll(() => pending.length).toBe(1);
      const p2Req = pending.shift()!;
      expect(new URL(p2Req.url).searchParams.get('cursor')).toBe('d2-cur-p2');
      p2Req.resolve({status: 503, body: {code: 'UPSTREAM_503', message: 'HTTP 503 Service Unavailable 11111111-2222-4333-8444-555555555555'}});

      // 4) 503 Error state: 1 alert, no HTTP/503/UUID leaked, Retry button focus + duplicate click guard
      const errAlert = page.locator('[data-testid="activity-error-alert"]');
      await expect(errAlert).toBeVisible({timeout: 10000});
      const errText = (await errAlert.textContent()) ?? '';
      expect(errText).not.toMatch(/503|HTTP|UPSTREAM|11111111/);
      await checkDom(page, info, `activity-31d-503-${vp.tag}`);

      const retryBtn = errAlert.locator('button.resourceRetry');
      await retryBtn.focus();
      const beforeRetryGets = getCount;
      await page.evaluate(() => {
        (window as unknown as {__retryNode?: Element | null}).__retryNode = document.activeElement;
      });

      // Press Enter to start held retry
      await page.keyboard.press('Enter');
      await expect.poll(() => pending.length).toBe(1);
      await expect(retryBtn).toHaveAttribute('aria-disabled', 'true');
      await expect(retryBtn).toContainText('Đang thử tải lại');

      // Same DOM node keeps focus during pending & duplicate pointer click / Enter does NOT fire another GET
      const sameNodeFocused = await page.evaluate(() => document.activeElement === (window as unknown as {__retryNode?: Element | null}).__retryNode);
      expect(sameNodeFocused, 'Focus must stay on exact same Retry button node while pending').toBe(true);
      const retryBox = (await retryBtn.boundingBox())!;
      await page.mouse.click(retryBox.x + retryBox.width / 2, retryBox.y + retryBox.height / 2);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
      expect(getCount, 'Duplicate click/Enter during pending retry must be blocked').toBe(beforeRetryGets + 1);

      // Preserves cursor, q, type
      const retryReq1 = pending.shift()!;
      expect(new URL(retryReq1.url).searchParams.get('cursor')).toBe('d2-cur-p2');
      await expect(page.getByLabel('Lọc theo loại đối tượng')).toHaveValue('survey');
      await expect(page.getByLabel('Tìm trong nhật ký hoạt động')).toHaveValue('tuyến');

      // 503 -> 503: focus remains on Retry button
      retryReq1.resolve({status: 503, body: {message: 'Still down'}});
      await expect(retryBtn).not.toHaveAttribute('aria-disabled', 'true');
      const stillFocusedAfter503 = await page.evaluate(() => document.activeElement === (window as unknown as {__retryNode?: Element | null}).__retryNode);
      expect(stillFocusedAfter503, 'Focus must remain on Retry button after second 503').toBe(true);

      // 503 -> Retry -> User Tabs away during pending -> 200 arrives -> must NOT steal focus!
      await page.keyboard.press('Enter');
      await expect.poll(() => pending.length).toBe(1);
      const retryReqTab = pending.shift()!;
      await page.keyboard.press('Tab');
      const tabbedTag = await page.evaluate(() => {
        (window as unknown as {__tabbedNode?: Element | null}).__tabbedNode = document.activeElement;
        return document.activeElement?.tagName ?? '';
      });
      expect(tabbedTag).not.toBe('BODY');
      retryReqTab.resolve({
        status: 200,
        body: {items: [makeEvent('910', 'SurveyTask', 'Khảo sát đoạn đầu tuyến trang 2')], nextCursor: null},
      });
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(1, {timeout: 10000});
      const stillOnTabbedNode = await page.evaluate(() => document.activeElement === (window as unknown as {__tabbedNode?: Element | null}).__tabbedNode);
      expect(stillOnTabbedNode, 'Must NOT steal focus when user already Tabbed away during pending').toBe(true);

      // 503 -> Retry -> 200 (focus NOT moved away): focus transfers cleanly to <h1>, scrollY === 0
      await page.getByRole('button', {name: 'Trang trước'}).click();
      await expect.poll(() => pending.length).toBe(1);
      pending.shift()!.resolve({status: 503, body: {message: 'Transient 503'}});
      await expect(retryBtn).toBeVisible({timeout: 10000});
      await retryBtn.focus();
      const scrollBefore200 = await page.evaluate(() => window.scrollY);
      await retryBtn.click();
      await expect.poll(() => pending.length).toBe(1);
      pending.shift()!.resolve({
        status: 200,
        body: {items: [makeEvent('911', 'SurveyTask', 'Khảo sát đoạn đầu tuyến khôi phục')], nextCursor: null},
      });
      await expect(page.locator('.activityTable tbody tr')).toContainText('khôi phục', {timeout: 10000});
      const focusAfter200 = await page.evaluate(() => ({
        tag: document.activeElement?.tagName,
        isRecordsTop: document.activeElement?.classList.contains('activityRecordsTop') ?? false,
        scrollY: window.scrollY,
      }));
      expect(focusAfter200.tag === 'H1' || focusAfter200.isRecordsTop).toBe(true);
      expect(Math.abs(focusAfter200.scrollY - scrollBefore200)).toBe(0);

      // 5) 503 -> Retry -> 403: focus transfers to 403 alert, strictly 1 alert, 0 Retry, 0 Làm mới, 0 filters
      await page.getByRole('button', {name: 'Làm mới'}).click();
      await expect.poll(() => pending.length).toBe(1);
      pending.shift()!.resolve({status: 503, body: {message: 'Transient 503 before 403'}});
      await expect(retryBtn).toBeVisible({timeout: 10000});
      await retryBtn.focus();
      await retryBtn.click();
      await expect.poll(() => pending.length).toBe(1);
      pending.shift()!.resolve({status: 403, body: {code: 'FORBIDDEN_403', message: 'Access denied'}});

      const forbiddenAlert = page.locator('[data-testid="activity-forbidden-alert"]');
      await expect(forbiddenAlert).toBeVisible({timeout: 10000});
      const after403 = await page.evaluate(() => ({
        isForbiddenFocused: document.activeElement?.getAttribute('data-testid') === 'activity-forbidden-alert',
        alertCount: document.querySelectorAll('.activityPage [role="alert"]').length,
        retryCount: document.querySelectorAll('.activityPage button.resourceRetry').length,
        refreshCount: Array.from(document.querySelectorAll('.activityPage button')).filter(b => b.textContent?.includes('Làm mới')).length,
        selectCount: document.querySelectorAll('.activityPage select').length,
        text: document.querySelector('.activityPage')?.textContent ?? '',
      }));
      expect(after403.isForbiddenFocused).toBe(true);
      expect(after403.alertCount).toBe(1);
      expect(after403.retryCount).toBe(0);
      expect(after403.refreshCount).toBe(0);
      expect(after403.selectCount).toBe(0);
      expect(after403.text).not.toMatch(/403|FORBIDDEN|HTTP/);

      await checkDom(page, info, `activity-31d-403-${vp.tag}`);
      const unexpected = errors.filter(e => !/^(?:503|403) \/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(e));
      expect(unexpected).toEqual([]);
    });
  }

  test('3.1-D3: Layout đa kích thước (1280/1440/1920/390), không tràn bảng, không đè badge, thu gọn sidebar & reduced motion', async ({page}, info) => {
    await page.setViewportSize({width: 1280, height: 800});
    await openSupervisor(page);
    const errors = observeUnexpectedErrors(page);

    await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: [
            {
              eventId: 'evt-layout-1',
              occurredAt: '2026-12-01T08:00:00Z',
              action: 'survey_task_updated',
              actorDisplay: 'Nguyễn Hoàng Minh Quân',
              source: {type: 'SurveyTask', id: 'a0000000-0000-4000-8000-000000000101'},
              summary: 'Cập nhật nhiệm vụ khảo sát đoạn đầu tuyến đường Kênh Đông và kiểm tra độ phẳng mặt đường.',
            },
            {
              eventId: 'evt-layout-2',
              occurredAt: '2026-12-01T08:15:00Z',
              action: 'geometry_draft_submitted',
              actorDisplay: 'Hệ thống',
              source: {type: 'RoadGeometryDraft', id: 'd0000000-0000-4000-8000-000000000102'},
              summary: 'Đã trình duyệt bản nháp tim tuyến.',
            },
            {
              eventId: 'evt-layout-3',
              occurredAt: '2026-12-01T08:30:00Z',
              action: 'case_created',
              actorDisplay: 'Trần Thị Bích Ngọc',
              source: {type: 'IncidentCase', id: 'c0000000-0000-4000-8000-000000000103'},
              summary: 'Tiếp nhận phản ánh ổ gà lớn tại lý trình Km2+350 hướng cầu vượt.',
            },
          ],
          nextCursor: 'layout-p2',
        }),
      });
    });

    await openActivity(page, PROJECT_A);
    await expect(page.locator('.activityTable tbody tr')).toHaveCount(3, {timeout: 10000});

    const assertDesktopTableFit = async (tag: string) => {
      const m = await page.evaluate(() => {
        const wrap = document.querySelector<HTMLElement>('.activityTableWrap')!;
        const wrapRect = wrap.getBoundingClientRect();
        const badgeOverflows = Array.from(document.querySelectorAll<HTMLElement>('.activityTable td.isEvent')).map(td => {
          const tdRect = td.getBoundingClientRect();
          const nodes = [
            ...Array.from(td.querySelectorAll<HTMLElement>('.supStatus')),
            ...Array.from(td.querySelectorAll<HTMLElement>('.supStatus span')),
          ];
          return nodes.reduce((max, el) => {
            const r = el.getBoundingClientRect();
            return Math.max(max, r.right - tdRect.right, tdRect.left - r.left);
          }, 0);
        });
        const linkOverflows = Array.from(document.querySelectorAll<HTMLElement>('.activityTable a.activityJump')).map(a => {
          const aRect = a.getBoundingClientRect();
          return Math.max(0, aRect.right - wrapRect.right);
        });
        const summaryWidths = Array.from(document.querySelectorAll<HTMLElement>('.activityTable td.isSummary')).map(td => td.getBoundingClientRect().width);
        return {
          pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
          tableOverflow: wrap.scrollWidth - wrap.clientWidth,
          maxBadgeOverflow: Math.max(0, ...badgeOverflows),
          maxLinkOverflow: Math.max(0, ...linkOverflows),
          minSummaryWidth: Math.min(...summaryWidths),
        };
      });
      expect(m.pageOverflow, `${tag}: page horizontal overflow`).toBeLessThanOrEqual(1);
      expect(m.tableOverflow, `${tag}: table horizontal overflow (must not borrow horizontal scroll)`).toBeLessThanOrEqual(1);
      expect(m.maxBadgeOverflow, `${tag}: badge must not overflow onto Đối tượng`).toBeLessThanOrEqual(1);
      expect(m.maxLinkOverflow, `${tag}: source link must not clip at right edge`).toBeLessThanOrEqual(1);
      expect(m.minSummaryWidth, `${tag}: summary column must stay readable`).toBeGreaterThanOrEqual(170);
      await checkDom(page, info, `activity-31d-layout-${tag}`);
    };

    // 1280x800 expanded sidebar
    await assertDesktopTableFit('1280-expanded');

    // Toggle sidebar collapse & verify 0px scroll jump + clean fit
    const collapseBtn = page.getByRole('button', {name: /Thu gọn thanh điều hướng/i});
    await collapseBtn.click();
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await assertDesktopTableFit('1280-collapsed');

    // Expand sidebar back + test preset click under reduced motion (0px scroll jump)
    await page.getByRole('button', {name: /Mở thanh điều hướng/i}).click();
    await page.waitForTimeout(150);
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.getByRole('button', {name: '7 ngày', exact: true}).click();
    await expect(page.locator('.activityTable tbody tr')).toHaveCount(3);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.emulateMedia({reducedMotion: 'no-preference'});

    // 1440x900
    await page.setViewportSize({width: 1440, height: 900});
    await page.waitForTimeout(120);
    await assertDesktopTableFit('1440');

    // 1920x1080
    await page.setViewportSize({width: 1920, height: 1080});
    await page.waitForTimeout(120);
    await assertDesktopTableFit('1920');

    // 390x844 mobile stacked cards
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForTimeout(150);
    const mobileMetrics = await page.evaluate(() => {
      const thead = document.querySelector<HTMLElement>('.activityTable thead');
      const theadHidden = thead ? getComputedStyle(thead).display === 'none' : false;
      const cards = document.querySelectorAll('.activityTable tbody tr').length;
      return {
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        theadHidden,
        cards,
      };
    });
    expect(mobileMetrics.pageOverflow, '390x844: zero horizontal overflow').toBeLessThanOrEqual(1);
    expect(mobileMetrics.theadHidden, '390x844: desktop thead hidden in card layout').toBe(true);
    expect(mobileMetrics.cards).toBe(3);
    await page.screenshot({path: info.outputPath('activity-31d-layout-390.png')});

    expect(errors).toEqual([]);
  });

  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    test(`${vp.tag} — 3.1-D4: Phân trang đáy bảng 15 dòng (GET chậm 650ms, trang mới ít dòng, 503+Retry, normal/reduce, user wheel & hit area 40px/44px)`, async ({page}, info) => {
      await page.setViewportSize({width: vp.w, height: vp.h});
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      const makePageRows = (prefix: string, count: number) =>
        Array.from({length: count}, (_, i) => ({
          eventId: `evt-${prefix}-${i + 1}`,
          occurredAt: `2026-12-01T08:${String(i).padStart(2, '0')}:00Z`,
          action: i % 2 === 0 ? 'survey_task_updated' : 'case_created',
          actorDisplay: i % 2 === 0 ? 'Nguyễn Hoàng Minh Quân' : 'Trần Thị Bích Ngọc',
          source: {
            type: i % 2 === 0 ? 'SurveyTask' : 'IncidentCase',
            id: `${i % 2 === 0 ? 'a' : 'c'}0000000-0000-4000-8000-${String(Number(prefix) * 100 + i + 1).padStart(12, '0')}`,
          },
          summary: `Bản ghi trang ${prefix} dòng ${i + 1}: kiểm tra mặt đường và đối chiếu dữ liệu khảo sát tuyến.`,
        }));

      type PendingReq = {resolve: (res: {status: number; body: unknown}) => void; url: string};
      const pending: PendingReq[] = [];
      let holdNext = false;
      let getCount = 0;

      await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
        getCount++;
        const reqUrl = route.request().url();
        const cursor = new URL(reqUrl).searchParams.get('cursor');
        if (holdNext) {
          const decision = await new Promise<{status: number; body: unknown}>(resolve => {
            pending.push({resolve, url: reqUrl});
          });
          await route.fulfill({status: decision.status, contentType: 'application/json', body: JSON.stringify(decision.body)});
          return;
        }
        if (cursor === 'd4-p2') {
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: makePageRows('2', 2), nextCursor: null})});
          return;
        }
        await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: makePageRows('1', 15), nextCursor: 'd4-p2'})});
      });

      await openActivity(page, PROJECT_A);
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(15, {timeout: 10000});

      // Verify desktop hit area >= 40px for Mở hồ sơ nguồn without table overflow or cell overlap
      const hitDesktop = await page.evaluate(() => {
        const wrap = document.querySelector<HTMLElement>('.activityTableWrap')!;
        const links = Array.from(document.querySelectorAll<HTMLElement>('.activityTable a.activityJump'));
        const minHeight = Math.min(...links.map(a => a.getBoundingClientRect().height));
        const maxLinkRightOverflow = Math.max(0, ...links.map(a => a.getBoundingClientRect().right - wrap.getBoundingClientRect().right));
        return {
          minHeight,
          tableOverflow: wrap.scrollWidth - wrap.clientWidth,
          maxLinkRightOverflow,
        };
      });
      expect(hitDesktop.minHeight, `${vp.tag}: desktop hit area must be >= 40px`).toBeGreaterThanOrEqual(40);
      expect(hitDesktop.tableOverflow, `${vp.tag}: 0 horizontal table overflow`).toBeLessThanOrEqual(1);
      expect(hitDesktop.maxLinkRightOverflow, `${vp.tag}: 0 right-edge link clipping`).toBeLessThanOrEqual(1);

      // 1) Scroll to bottom of 15-row table -> click Trang sau with slow 650ms GET (Page 2 has only 2 rows!)
      const nextBtn = page.getByRole('button', {name: 'Trang sau'});
      await nextBtn.scrollIntoViewIfNeeded();
      await page.waitForTimeout(80);
      const scrollBeforeNext = await page.evaluate(() => window.scrollY);
      expect(scrollBeforeNext, 'Must be scrolled well down on 15-row table').toBeGreaterThan(250);

      holdNext = true;
      const beforeGets = getCount;
      await page.evaluate(() => {
        const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Trang sau') ?? null;
        (window as unknown as {__nextBtnNode?: Element | null}).__nextBtnNode = btn;
      });
      await nextBtn.click();
      await expect.poll(() => pending.length).toBe(1);

      // During slow pending: 0px scroll collapse, same button node keeps focus, aria-disabled="true", 15 rows stay mounted, duplicate click blocked
      await page.waitForTimeout(650);
      const pendingSnap = await page.evaluate(() => ({
        scrollY: window.scrollY,
        rows: document.querySelectorAll('.activityTable tbody tr').length,
        sameNodeFocused: document.activeElement === (window as unknown as {__nextBtnNode?: Element | null}).__nextBtnNode,
        ariaDisabled: document.activeElement?.getAttribute('aria-disabled'),
      }));
      expect(Math.abs(pendingSnap.scrollY - scrollBeforeNext), 'scrollY must NOT collapse during slow pending GET').toBeLessThanOrEqual(1);
      expect(pendingSnap.rows, 'Current 15-row table must stay mounted during pending').toBe(15);
      expect(pendingSnap.sameNodeFocused, 'Focus must remain on Trang sau button during pending').toBe(true);
      expect(pendingSnap.ariaDisabled).toBe('true');
      await expect(page.locator('[data-testid="activity-pager-loading"]')).toContainText('Đang tải Trang 2');
      await checkDom(page, info, `activity-31d-pager-next-pending-${vp.tag}`);

      // Duplicate pointer click + Enter while pending must be blocked
      const nextBox = (await page.locator('.activityPager button').last().boundingBox())!;
      await page.mouse.click(nextBox.x + nextBox.width / 2, nextBox.y + nextBox.height / 2);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(60);
      expect(getCount, 'Duplicate click/Enter on pending pager button must be blocked').toBe(beforeGets + 1);

      // Start per-frame scrollY logger before releasing 200 (2 rows) under normal motion
      await page.evaluate(() => {
        const samples: number[] = [window.scrollY];
        (window as unknown as {__scrollSamples?: number[]; __stopLog?: () => void}).__scrollSamples = samples;
        let running = true;
        const tick = () => {
          samples.push(window.scrollY);
          if (running) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        (window as unknown as {__stopLog?: () => void}).__stopLog = () => { running = false; };
      });
      pending.shift()!.resolve({status: 200, body: {items: makePageRows('2', 2), nextCursor: null}});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2);
      await page.waitForTimeout(120);

      const normalResult = await page.evaluate(() => {
        (window as unknown as {__stopLog?: () => void}).__stopLog?.();
        const samples = (window as unknown as {__scrollSamples?: number[]}).__scrollSamples ?? [];
        let maxDelta = 0;
        for (let i = 1; i < samples.length; i++) {
          maxDelta = Math.max(maxDelta, Math.abs(samples[i] - samples[i - 1]));
        }
        return {
          maxDelta,
          finalScrollY: window.scrollY,
          activeTag: document.activeElement?.tagName,
          isRecordsTop: document.activeElement?.classList.contains('activityRecordsTop') ?? false,
        };
      });
      expect(normalResult.maxDelta, `${vp.tag} normal motion: smooth glide <= 108px/frame even when Page 2 has only 2 rows`).toBeLessThanOrEqual(112);
      expect(normalResult.activeTag, 'Focus must NOT drop to BODY after pagination').not.toBe('BODY');
      expect(normalResult.isRecordsTop).toBe(true);
      await checkDom(page, info, `activity-31d-pager-next-final-${vp.tag}`);

      // 2) Trang trước -> 503 -> keeps Page 2 & scrollY, inline Retry -> 200 (15 rows)
      await page.getByRole('button', {name: 'Trang trước'}).click();
      await expect.poll(() => pending.length).toBe(1);
      const prevScrollBefore503 = await page.evaluate(() => window.scrollY);
      pending.shift()!.resolve({status: 503, body: {message: 'Upstream timeout 503'}});

      const pageErrAlert = page.locator('[data-testid="activity-error-alert"]');
      await expect(pageErrAlert).toBeVisible({timeout: 10000});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2');
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2);
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - prevScrollBefore503)).toBeLessThanOrEqual(1);

      const pageRetryBtn = pageErrAlert.locator('button.resourceRetry');
      await expect(pageRetryBtn).toContainText('Thử tải lại Trang 1');
      await pageRetryBtn.click();
      await expect.poll(() => pending.length).toBe(1);
      const retryReq = pending.shift()!;
      expect(new URL(retryReq.url).searchParams.get('cursor')).toBeNull();
      retryReq.resolve({status: 200, body: {items: makePageRows('1', 15), nextCursor: 'd4-p2'}});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 1', {timeout: 10000});
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(15);

      // 3) Reduced motion: bottom of 15-row Page 1 -> Trang sau -> 200 (2 rows) jumps cleanly without 0-scroll collapse during pending
      await page.emulateMedia({reducedMotion: 'reduce'});
      await page.getByRole('button', {name: 'Trang sau'}).scrollIntoViewIfNeeded();
      await page.waitForTimeout(60);
      const reduceBefore = await page.evaluate(() => window.scrollY);
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await expect.poll(() => pending.length).toBe(1);
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - reduceBefore)).toBeLessThanOrEqual(1);
      pending.shift()!.resolve({status: 200, body: {items: makePageRows('2', 2), nextCursor: null}});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(2);
      expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
      await page.emulateMedia({reducedMotion: 'no-preference'});

      // 4) User manual wheel scroll during slow pending GET wins (no auto-scroll fighting user)
      holdNext = false;
      await page.getByRole('button', {name: 'Trang trước'}).click();
      await expect(page.locator('.activityTable tbody tr')).toHaveCount(15, {timeout: 10000});
      await page.getByRole('button', {name: 'Trang sau'}).scrollIntoViewIfNeeded();
      await page.waitForTimeout(60);
      holdNext = true;
      await page.getByRole('button', {name: 'Trang sau'}).click();
      await expect.poll(() => pending.length).toBe(1);
      await page.mouse.wheel(0, -180);
      await page.waitForTimeout(100);
      const userScrolledY = await page.evaluate(() => window.scrollY);
      pending.shift()!.resolve({status: 200, body: {items: makePageRows('2', 15), nextCursor: null}});
      await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
      await page.waitForTimeout(160);
      expect(Math.abs((await page.evaluate(() => window.scrollY)) - userScrolledY), 'User manual scroll must not be overridden').toBeLessThanOrEqual(4);

      const unexpected = errors.filter(e => !/^503 \/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(e));
      expect(unexpected).toEqual([]);
    });
  }

  test('3.1-D5: Smoke 390×844 (touch hit area >= 44px) & 1920×1080 (desktop hit area >= 40px) với bảng 15 dòng', async ({page}, info) => {
    await page.setViewportSize({width: 1920, height: 1080});
    await openSupervisor(page);
    const errors = observeUnexpectedErrors(page);

    const rows15 = Array.from({length: 15}, (_, i) => ({
      eventId: `evt-smoke-${i + 1}`,
      occurredAt: `2026-12-01T08:${String(i).padStart(2, '0')}:00Z`,
      action: 'survey_task_updated',
      actorDisplay: 'Nguyễn Hoàng Minh Quân',
      source: {type: 'SurveyTask', id: `a0000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`},
      summary: `Kiểm tra tuyến đường Kênh Đông mục ${i + 1}.`,
    }));

    await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
      await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: rows15, nextCursor: 'smoke-p2'})});
    });

    await openActivity(page, PROJECT_A);
    await expect(page.locator('.activityTable tbody tr')).toHaveCount(15, {timeout: 10000});

    // 1920x1080 desktop check
    const m1920 = await page.evaluate(() => {
      const wrap = document.querySelector<HTMLElement>('.activityTableWrap')!;
      const links = Array.from(document.querySelectorAll<HTMLElement>('.activityTable a.activityJump'));
      return {
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        tableOverflow: wrap.scrollWidth - wrap.clientWidth,
        minLinkHeight: Math.min(...links.map(a => a.getBoundingClientRect().height)),
      };
    });
    expect(m1920.pageOverflow).toBeLessThanOrEqual(1);
    expect(m1920.tableOverflow).toBeLessThanOrEqual(1);
    expect(m1920.minLinkHeight).toBeGreaterThanOrEqual(40);
    await page.screenshot({path: info.outputPath('activity-31d-smoke-1920.png')});

    // 390x844 mobile touch check
    await page.setViewportSize({width: 390, height: 844});
    await page.waitForTimeout(150);
    const m390 = await page.evaluate(() => {
      const links = Array.from(document.querySelectorAll<HTMLElement>('.activityTable a.activityJump'));
      return {
        pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
        minLinkHeight: Math.min(...links.map(a => a.getBoundingClientRect().height)),
      };
    });
    expect(m390.pageOverflow).toBeLessThanOrEqual(1);
    expect(m390.minLinkHeight).toBeGreaterThanOrEqual(44);
    await page.screenshot({path: info.outputPath('activity-31d-smoke-390.png')});

    expect(errors).toEqual([]);
  });

  for (const vp of [
    {w: 1280, h: 800, tag: '1280'},
    {w: 1440, h: 900, tag: '1440'},
  ]) {
    for (const motion of ['no-preference', 'reduce'] as const) {
      test(`${vp.tag} [${motion}] — 3.1-D6: Wheel trong lúc chờ sang trang biên (Trang sau→cuối & Trang trước→đầu) giữ scrollY=0px drift, giữ focus hợp lệ trong pager, Tab/Shift+Tab thật & không giành focus nếu đã tự rời`, async ({page}, info) => {
        await page.setViewportSize({width: vp.w, height: vp.h});
        await page.emulateMedia({reducedMotion: motion});
        await openSupervisor(page);
        const errors = observeUnexpectedErrors(page);

        const makeRows = (prefix: string) =>
          Array.from({length: 15}, (_, i) => ({
            eventId: `evt-edge-${prefix}-${i + 1}`,
            occurredAt: `2026-12-01T08:${String(i).padStart(2, '0')}:00Z`,
            action: i % 2 === 0 ? 'survey_task_updated' : 'case_created',
            actorDisplay: 'Nguyễn Hoàng Minh Quân',
            source: {
              type: i % 2 === 0 ? 'SurveyTask' : 'IncidentCase',
              id: `a0000000-0000-4000-8000-${String(Number(prefix) * 100 + i + 1).padStart(12, '0')}`,
            },
            summary: `Trang biên ${prefix} dòng ${i + 1}: kiểm tra mặt đường và đối chiếu dữ liệu khảo sát.`,
          }));

        type PendingReq = {resolve: (res: {status: number; body: unknown}) => void; url: string};
        const pending: PendingReq[] = [];
        let hold = false;
        let getCount = 0;

        await page.route(url => /\/api\/v1\/projects\/[^/]+\/reports\/timeline$/.test(url.pathname) && url.searchParams.get('pageSize') === '40', async route => {
          getCount++;
          const reqUrl = route.request().url();
          if (hold) {
            const res = await new Promise<{status: number; body: unknown}>(resolve => {
              pending.push({resolve, url: reqUrl});
            });
            await route.fulfill({status: res.status, contentType: 'application/json', body: JSON.stringify(res.body)});
            return;
          }
          await route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({items: makeRows('1'), nextCursor: 'edge-p2'})});
        });

        await openActivity(page, PROJECT_A);
        await expect(page.locator('.activityTable tbody tr')).toHaveCount(15, {timeout: 10000});

        // 1) Boundary A: Trang sau -> wheel during pending -> last page (nextCursor: null)
        const nextBtn = page.getByRole('button', {name: 'Trang sau'});
        await nextBtn.scrollIntoViewIfNeeded();
        await page.waitForTimeout(60);
        hold = true;
        const getsBeforeNext = getCount;
        await nextBtn.click();
        await expect.poll(() => pending.length).toBe(1);
        await page.mouse.wheel(0, -180);
        await page.waitForTimeout(100);
        const scrollAfterWheelNext = await page.evaluate(() => window.scrollY);
        pending.shift()!.resolve({status: 200, body: {items: makeRows('2'), nextCursor: null}});
        await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
        await page.waitForTimeout(80);

        const afterLastPage = await page.evaluate(() => ({
          scrollY: window.scrollY,
          tag: document.activeElement?.tagName,
          text: document.activeElement?.textContent?.trim(),
          inPager: Boolean(document.activeElement?.closest('.activityPager')),
          disabled: (document.activeElement as HTMLButtonElement | null)?.disabled ?? false,
        }));
        expect(Math.abs(afterLastPage.scrollY - scrollAfterWheelNext), 'scrollY drift must be 0px on last page').toBeLessThanOrEqual(1);
        expect(afterLastPage.tag, 'Focus must NOT drop to BODY when Trang sau disables').toBe('BUTTON');
        expect(afterLastPage.text).toBe('Trang trước');
        expect(afterLastPage.inPager).toBe(true);
        expect(afterLastPage.disabled).toBe(false);
        expect(getCount, 'No duplicate GET').toBe(getsBeforeNext + 1);

        // Real Shift+Tab and Tab from Trang trước work cleanly without focus trap
        await page.keyboard.press('Shift+Tab');
        expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Trang trước');

        if (motion === 'no-preference') {
          await checkDom(page, info, `activity-31d-edge-last-wheel-${vp.tag}`);
        }

        // 2) Boundary B: Trang trước -> wheel during pending -> Page 1 (cursors: [], prev disables!)
        const prevBtn = page.getByRole('button', {name: 'Trang trước'});
        await prevBtn.scrollIntoViewIfNeeded();
        await page.waitForTimeout(60);
        const getsBeforePrev = getCount;
        await prevBtn.click();
        await expect.poll(() => pending.length).toBe(1);
        await page.mouse.wheel(0, -180);
        await page.waitForTimeout(100);
        const scrollAfterWheelPrev = await page.evaluate(() => window.scrollY);
        pending.shift()!.resolve({status: 200, body: {items: makeRows('1'), nextCursor: 'edge-p2'}});
        await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 1', {timeout: 10000});
        await page.waitForTimeout(80);

        const afterFirstPage = await page.evaluate(() => ({
          scrollY: window.scrollY,
          tag: document.activeElement?.tagName,
          text: document.activeElement?.textContent?.trim(),
          inPager: Boolean(document.activeElement?.closest('.activityPager')),
          disabled: (document.activeElement as HTMLButtonElement | null)?.disabled ?? false,
        }));
        expect(Math.abs(afterFirstPage.scrollY - scrollAfterWheelPrev), 'scrollY drift must be 0px on Page 1').toBeLessThanOrEqual(1);
        expect(afterFirstPage.tag, 'Focus must NOT drop to BODY when Trang trước disables').toBe('BUTTON');
        expect(afterFirstPage.text).toBe('Trang sau');
        expect(afterFirstPage.inPager).toBe(true);
        expect(afterFirstPage.disabled).toBe(false);
        expect(getCount, 'No duplicate GET').toBe(getsBeforePrev + 1);

        // Real Shift+Tab and Tab from Trang sau work cleanly
        await page.keyboard.press('Shift+Tab');
        expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY');
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Trang sau');

        // 3) User already moved focus away to a persistent control during pending -> boundary arrives -> focus stays untouched!
        await nextBtn.click();
        await expect.poll(() => pending.length).toBe(1);
        await page.mouse.wheel(0, -160);
        const searchInput = page.getByLabel('Tìm trong nhật ký hoạt động');
        await searchInput.focus();
        await page.evaluate(() => {
          (window as unknown as {__userMovedEl?: Element | null}).__userMovedEl = document.activeElement;
        });
        pending.shift()!.resolve({status: 200, body: {items: makeRows('2'), nextCursor: null}});
        await expect(page.locator('[data-testid="activity-page-num"]')).toHaveText('Trang 2', {timeout: 10000});
        await page.waitForTimeout(80);
        const keptUserFocus = await page.evaluate(() => document.activeElement === (window as unknown as {__userMovedEl?: Element | null}).__userMovedEl);
        expect(keptUserFocus, 'Must keep user focus untouched when user already moved focus away').toBe(true);

        await page.emulateMedia({reducedMotion: 'no-preference'});
        expect(errors).toEqual([]);
      });
    }
  }
});
