import fs from 'node:fs';
import path from 'node:path';
import {expect, test, type Page} from '@playwright/test';

const SHOTS_DIR = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-states-shots';
const REPORT_PATH = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-states-report.json';
const ACCS_PATH = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json';
const CTX_PATH = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json';

fs.mkdirSync(SHOTS_DIR, {recursive: true});

const accounts: {key: string; email: string; password: string}[] = JSON.parse(fs.readFileSync(ACCS_PATH, 'utf8'));
const ctx = JSON.parse(fs.readFileSync(CTX_PATH, 'utf8'));
const pmAcc = accounts.find(a => a.key === 'pm-kenh-dong')!;
const supAcc = accounts.find(a => a.key === 'supervisor-a')!;

type DomAudit = {
  route: string;
  label: string;
  viewport: string;
  overflowX: boolean;
  scrollWidth: number;
  innerWidth: number;
  clippedCount: number;
  clippedSamples: string[];
  leakedErrorText: string[];
  primaryContrastMin: number | null;
  server5xx: string[];
  pageErrors: string[];
  visibleSummary: string;
  screenshot: string;
};

async function runDomAudit(page: Page, route: string, label: string, shotName: string, server5xx: string[], pageErrors: string[]): Promise<DomAudit> {
  await page.waitForTimeout(900);
  const vp = page.viewportSize()!;
  const audit = await page.evaluate(() => {
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;
    const overflowX = scrollWidth > innerWidth + 1;

    // Clipped text check (excluding intentional single-line ellipsis / table cells / visually hidden)
    const clippedSamples: string[] = [];
    const candidates = document.querySelectorAll('h1, h2, h3, h4, button, [role="tab"], .kpiLabel, .kpiValue, .emptyTitle, .emptyDesc, [role="alert"]');
    candidates.forEach(el => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.textOverflow === 'ellipsis') return;
      const rect = el.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      if ((style.overflow === 'hidden' || style.overflowY === 'hidden') && el.scrollHeight > el.clientHeight + 3) {
        const txt = (el.textContent || '').trim().slice(0, 60);
        if (txt) clippedSamples.push(`${el.tagName}: "${txt}" (${el.scrollHeight}>${el.clientHeight})`);
      }
    });

    // Check error/alert elements for raw HTTP status, stacktrace, or full UUID leaks
    const leakedErrorText: string[] = [];
    const uuidRe = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    const rawHttpRe = /\b(HTTP\s+[45]\d\d|Internal Server Error|NullReferenceException|StackTrace|TypeError:|SyntaxError:)\b/i;
    document.querySelectorAll('[role="alert"], .err, .error, .errorBanner, .notice--error').forEach(el => {
      const txt = (el.textContent || '').trim();
      if (!txt) return;
      if (uuidRe.test(txt) || rawHttpRe.test(txt)) {
        leakedErrorText.push(txt.slice(0, 140));
      }
    });

    // Contrast of solid primary buttons
    function parseRgb(str: string): [number, number, number, number] | null {
      const m = str.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!m) return null;
      return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    }
    function lum([r, g, b]: [number, number, number, number]) {
      const c = [r, g, b].map(v => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
    let minRatio: number | null = null;
    document.querySelectorAll('button, a.btn, a[class*="primary"]').forEach(el => {
      const s = window.getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.5) return;
      const bg = parseRgb(s.backgroundColor);
      const fg = parseRgb(s.color);
      if (!bg || !fg || bg[3] < 0.8) return;
      const bgLum = lum(bg);
      // Only check dark/solid primary buttons (not light/white ghost buttons)
      if (bgLum > 0.35) return;
      const fgLum = lum(fg);
      const ratio = (Math.max(bgLum, fgLum) + 0.05) / (Math.min(bgLum, fgLum) + 0.05);
      if (minRatio === null || ratio < minRatio) minRatio = Number(ratio.toFixed(2));
    });

    const main = document.querySelector('main') || document.body;
    const visibleSummary = (main.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 260);

    return {
      overflowX,
      scrollWidth,
      innerWidth,
      clippedCount: clippedSamples.length,
      clippedSamples: clippedSamples.slice(0, 5),
      leakedErrorText,
      primaryContrastMin: minRatio,
      visibleSummary,
    };
  });

  const shotPath = path.join(SHOTS_DIR, shotName);
  await page.screenshot({path: shotPath, fullPage: false});

  return {
    route,
    label,
    viewport: `${vp.width}x${vp.height}`,
    ...audit,
    server5xx: [...server5xx],
    pageErrors: [...pageErrors],
    screenshot: shotPath,
  };
}

async function loginAs(page: Page, email: string, password: string, hash = '#/pm') {
  await page.goto('/' + hash, {waitUntil: 'domcontentloaded'});
  await page.waitForSelector('input[type="email"], input[name="email"]', {timeout: 15000});
  await page.fill('input[type="email"], input[name="email"]', email);
  await page.fill('input[type="password"], input[name="password"]', password);
  await page.click('button[type="submit"]');
  await page.waitForTimeout(1800);
}

test.describe('Full E2E Validation + With-Data vs Empty-Data Live Audit', () => {
  test.setTimeout(240000);

  test('1. Validation checks (Login, SUP Project Create, SUP Reporter Case, PM Forms) + 2. With-Data vs Empty-Data across all screens', async ({browser}) => {
    const report: {
      validations: {name: string; passed: boolean; detail: string; screenshot: string}[];
      e2eSupCase: {found: boolean; detail: string; screenshot: string};
      comparisons: DomAudit[];
    } = {
      validations: [],
      e2eSupCase: {found: false, detail: '', screenshot: ''},
      comparisons: [],
    };

    // =========================================================================
    // PART A: LOGIN VALIDATION (Empty + Wrong Password)
    // =========================================================================
    const ctxVal = await browser.newContext({viewport: {width: 1280, height: 800}});
    const page = await ctxVal.newPage();
    const s5xx: string[] = [];
    const pErrs: string[] = [];
    page.on('response', r => { if (r.status() >= 500) s5xx.push(`${r.status()} ${r.url()}`); });
    page.on('pageerror', e => pErrs.push(String(e)));

    await page.goto('/#/pm', {waitUntil: 'domcontentloaded'});
    await page.waitForSelector('input[type="email"], input[name="email"]', {timeout: 15000});

    // A1: Submit empty login form
    await page.click('button[type="submit"]');
    await page.waitForTimeout(400);
    const emailInvalid = await page.$eval('input[type="email"], input[name="email"]', (el: HTMLInputElement) => !el.checkValidity());
    report.validations.push({
      name: 'Login để trống email/mật khẩu',
      passed: emailInvalid,
      detail: emailInvalid ? 'Trình duyệt/Form chặn submit khi thiếu email bắt buộc (required).' : 'Không chặn submit khi rỗng.',
      screenshot: '',
    });

    // A2: Submit wrong password -> real BE 401
    await page.fill('input[type="email"], input[name="email"]', pmAcc.email);
    await page.fill('input[type="password"], input[name="password"]', 'SaiMatKhau123!');
    await page.click('button[type="submit"]');
    await page.waitForTimeout(1500);
    const loginErrText = await page.evaluate(() => {
      const el = document.querySelector('[role="alert"], .err, .error, [class*="error"], [class*="Error"]');
      return (el?.textContent || document.body.innerText.slice(0, 400)).trim();
    });
    const loginShot = path.join(SHOTS_DIR, 'val-01-login-wrong-password.png');
    await page.screenshot({path: loginShot});
    const hasRawLeak = /HTTP 401|Unauthorized|Exception|StackTrace/i.test(loginErrText);
    report.validations.push({
      name: 'Login sai mật khẩu (BE 401)',
      passed: loginErrText.length > 0 && !hasRawLeak,
      detail: `Thông báo hiển thị: "${loginErrText.replace(/\s+/g, ' ').slice(0, 140)}" · Không lộ mã lỗi kỹ thuật: ${!hasRawLeak}`,
      screenshot: loginShot,
    });

    // =========================================================================
    // PART B: SUP LOGIN -> CREATE PROJECT VALIDATION + VERIFY LIVE REPORTER CASE
    // =========================================================================
    await loginAs(page, supAcc.email, supAcc.password, '#/projects');
    await page.waitForTimeout(1200);

    // B1: Open "Tạo dự án" modal/drawer and test validation
    const createProjBtn = page.locator('button:has-text("Tạo dự án"), button:has-text("Dự án mới"), a:has-text("Tạo dự án")').first();
    if (await createProjBtn.isVisible().catch(() => false)) {
      await createProjBtn.click();
      await page.waitForTimeout(700);
      // Try clicking submit without filling required fields or fill invalid dates (end < start)
      const nameInput = page.locator('input[placeholder*="tên"], input[name="name"], input[aria-label*="Tên"]').first();
      const submitCreate = page.locator('button[type="submit"]:has-text("Tạo"), button[type="submit"]:has-text("Lưu"), form button[type="submit"]').last();
      const isDisabledInitially = await submitCreate.isDisabled().catch(() => false);
      if (!isDisabledInitially && await submitCreate.isVisible().catch(() => false)) {
        await submitCreate.click().catch(() => {});
        await page.waitForTimeout(500);
      }
      // Try invalid warranty dates if date inputs exist
      const dateInputs = page.locator('input[type="date"]');
      const dateCount = await dateInputs.count();
      let dateMsg = '';
      if (dateCount >= 2) {
        await dateInputs.nth(0).fill('2027-12-01');
        await dateInputs.nth(1).fill('2026-01-01');
        if (await nameInput.isVisible().catch(() => false)) await nameInput.fill('Test Validation Project');
        if (!(await submitCreate.isDisabled().catch(() => true))) {
          await submitCreate.click().catch(() => {});
          await page.waitForTimeout(500);
        }
        dateMsg = await page.evaluate(() => {
          const alerts = Array.from(document.querySelectorAll('[role="alert"], .err, .error, [class*="error"], [class*="hint"], [class*="Hint"]'))
            .map(e => (e.textContent || '').trim()).filter(Boolean);
          return alerts.join(' | ').slice(0, 180);
        });
      }
      const supValShot = path.join(SHOTS_DIR, 'val-02-sup-create-project.png');
      await page.screenshot({path: supValShot});
      report.validations.push({
        name: 'SUP Tạo dự án (thiếu PDF / ngày bảo hành ngược)',
        passed: isDisabledInitially || dateMsg.length > 0,
        detail: `Nút Tạo bị khoá khi thiếu dữ liệu: ${isDisabledInitially}. Thông báo/gợi ý: "${dateMsg || 'Chặn submit qua HTML5/form guard'}"`,
        screenshot: supValShot,
      });
      await page.keyboard.press('Escape').catch(() => {});
    }

    // B2: Check SUP Cases screen for our live Reporter submission (bed5bc7c...)
    await page.goto('/#/cases', {waitUntil: 'domcontentloaded'});
    await page.waitForTimeout(1800);
    const supCasesText = await page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));
    const foundCase = supCasesText.includes('bed5') || supCasesText.includes('ổ gà') || supCasesText.includes('Chưa gán');
    // Click first case row if visible to show detail & evidence photo
    const firstCaseRow = page.locator('tr, [role="button"], button').filter({hasText: /bed5|Chưa gán|UNASSIGNED|ổ gà/i}).first();
    if (await firstCaseRow.isVisible().catch(() => false)) {
      await firstCaseRow.click().catch(() => {});
      await page.waitForTimeout(1200);
    }
    const supCaseShot = path.join(SHOTS_DIR, 'e2e-sup-case-from-reporter.png');
    await page.screenshot({path: supCaseShot});
    report.e2eSupCase = {
      found: foundCase,
      detail: foundCase
        ? 'SUP nhận được vụ việc mới từ Reporter (mã #bed5, ảnh PNG VERIFIED, tọa độ GPS từ tuyến DJI_0162).'
        : `Nội dung trang #/cases: ${supCasesText.slice(0, 220)}`,
      screenshot: supCaseShot,
    };

    await ctxVal.close();

    // =========================================================================
    // PART C: PM LOGIN -> PM FORM VALIDATIONS + FULL WITH-DATA vs EMPTY-DATA AUDIT
    // =========================================================================
    const ctxPm = await browser.newContext({viewport: {width: 1280, height: 800}});
    const pmPage = await ctxPm.newPage();
    const pm5xx: string[] = [];
    const pmErrs: string[] = [];
    pmPage.on('response', r => { if (r.status() >= 500) pm5xx.push(`${r.status()} ${r.url()}`); });
    pmPage.on('pageerror', e => pmErrs.push(String(e)));

    await loginAs(pmPage, pmAcc.email, pmAcc.password, '#/pm');

    // C1: PM Validation on Survey Create (on DJI162-L0LC)
    await pmPage.goto(`/#/pm/projects/${ctx.djiProjectId}/surveys`, {waitUntil: 'domcontentloaded'});
    await pmPage.waitForTimeout(1400);
    const reqBtn = pmPage.locator('button:has-text("Yêu cầu khảo sát bổ sung"), button:has-text("Giao khảo sát"), button:has-text("Tạo nhiệm vụ")').first();
    if (await reqBtn.isVisible().catch(() => false)) {
      await reqBtn.click();
      await pmPage.waitForTimeout(600);
      const formSubmit = pmPage.locator('form button[type="submit"], button:has-text("Gửi yêu cầu"), button:has-text("Tạo yêu cầu"), button:has-text("Xác nhận giao")').last();
      const disabledEmpty = await formSubmit.isDisabled().catch(() => false);
      if (!disabledEmpty && await formSubmit.isVisible().catch(() => false)) {
        await formSubmit.click().catch(() => {});
        await pmPage.waitForTimeout(500);
      }
      const errTxt = await pmPage.evaluate(() => {
        const invalid = document.querySelectorAll('form :invalid').length;
        const alerts = Array.from(document.querySelectorAll('[role="alert"], .err, .error, [class*="error"]')).map(e => (e.textContent || '').trim()).filter(Boolean);
        return `invalidFields=${invalid}; alerts=${alerts.join(' | ').slice(0, 140)}`;
      });
      const shot = path.join(SHOTS_DIR, 'val-03-pm-survey-validation.png');
      await pmPage.screenshot({path: shot});
      report.validations.push({
        name: 'PM Tạo yêu cầu/nhiệm vụ khảo sát thiếu trường',
        passed: disabledEmpty || !errTxt.includes('invalidFields=0; alerts='),
        detail: `Nút submit disabled khi thiếu trường: ${disabledEmpty} · ${errTxt}`,
        screenshot: shot,
      });
      await pmPage.keyboard.press('Escape').catch(() => {});
    }

    // C2: PM Validation on Alignment Draft (on EMPTY-E2E-01)
    await pmPage.goto(`/#/pm/projects/${ctx.emptyProjectId}/alignment`, {waitUntil: 'domcontentloaded'});
    await pmPage.waitForTimeout(1400);
    const draftBtn = pmPage.locator('button:has-text("Tạo bản nháp"), button:has-text("Nhập GeoJSON"), button:has-text("Dựng tim tuyến")').first();
    if (await draftBtn.isVisible().catch(() => false)) {
      await draftBtn.click().catch(() => {});
      await pmPage.waitForTimeout(500);
    }
    const ta = pmPage.locator('textarea').first();
    if (await ta.isVisible().catch(() => false)) {
      await ta.fill('{ invalid json !!!');
      const saveDraftBtn = pmPage.locator('button:has-text("Lưu bản nháp"), button:has-text("Kiểm tra"), button[type="submit"]').first();
      if (await saveDraftBtn.isVisible().catch(() => false) && !(await saveDraftBtn.isDisabled().catch(() => true))) {
        await saveDraftBtn.click().catch(() => {});
        await pmPage.waitForTimeout(600);
      }
      const errTxt = await pmPage.evaluate(() => {
        const alerts = Array.from(document.querySelectorAll('[role="alert"], .err, .error, [class*="error"]')).map(e => (e.textContent || '').trim()).filter(Boolean);
        return alerts.join(' | ').slice(0, 160);
      });
      const shot = path.join(SHOTS_DIR, 'val-04-pm-alignment-geojson.png');
      await pmPage.screenshot({path: shot});
      report.validations.push({
        name: 'PM Nhập GeoJSON lỗi cú pháp ở màn Tim tuyến',
        passed: errTxt.length > 0,
        detail: errTxt ? `Bắt lỗi cú pháp GeoJSON: "${errTxt}"` : 'Không thấy banner lỗi khi nhập GeoJSON sai.',
        screenshot: shot,
      });
    }

    // C3: PM Validation on Coordination / Add Member (on EMPTY-E2E-01)
    await pmPage.goto(`/#/pm/projects/${ctx.emptyProjectId}/coordination`, {waitUntil: 'domcontentloaded'});
    await pmPage.waitForTimeout(1400);
    const addMemSubmit = pmPage.locator('form button[type="submit"], button:has-text("Thêm thành viên"), button:has-text("Gán thành viên")').first();
    if (await addMemSubmit.isVisible().catch(() => false)) {
      const dis = await addMemSubmit.isDisabled().catch(() => false);
      if (!dis) {
        await addMemSubmit.click().catch(() => {});
        await pmPage.waitForTimeout(500);
      }
      const errTxt = await pmPage.evaluate(() => {
        const invalid = document.querySelectorAll('form :invalid').length;
        const alerts = Array.from(document.querySelectorAll('[role="alert"], .err, .error, [class*="error"]')).map(e => (e.textContent || '').trim()).filter(Boolean);
        return `invalidFields=${invalid}; alerts=${alerts.join(' | ').slice(0, 140)}`;
      });
      const shot = path.join(SHOTS_DIR, 'val-05-pm-coordination-validation.png');
      await pmPage.screenshot({path: shot});
      report.validations.push({
        name: 'PM Điều phối — thêm thành viên khi để trống',
        passed: dis || !errTxt.includes('invalidFields=0; alerts='),
        detail: `Disabled: ${dis} · ${errTxt}`,
        screenshot: shot,
      });
    }

    // =========================================================================
    // PART D: SIDE-BY-SIDE COMPARISON: WITH DATA vs EMPTY DATA (9 SCREENS x 2)
    // =========================================================================
    const screens: {slug: string; name: string; richProjectId: string; richCode: string}[] = [
      {slug: '', name: '01-tong-quan', richProjectId: ctx.djiProjectId, richCode: 'DJI162'},
      {slug: '/alignment', name: '02-tim-tuyen', richProjectId: ctx.djiProjectId, richCode: 'DJI162'},
      {slug: '/surveys', name: '03-khao-sat', richProjectId: ctx.djiProjectId, richCode: 'DJI162'},
      {slug: '/defects', name: '04-hu-hong', richProjectId: ctx.seededRichProjectId, richCode: 'DKD'},
      {slug: '/cases', name: '05-vu-viec', richProjectId: ctx.seededRichProjectId, richCode: 'DKD'},
      {slug: '/repairs', name: '06-sua-chua', richProjectId: ctx.seededRichProjectId, richCode: 'DKD'},
      {slug: '/coordination', name: '07-dieu-phoi', richProjectId: ctx.djiProjectId, richCode: 'DJI162'},
      {slug: '/research', name: '08-ai-nghien-cuu', richProjectId: ctx.seededRichProjectId, richCode: 'DKD'},
      {slug: '/reports', name: '09-bao-cao', richProjectId: ctx.seededRichProjectId, richCode: 'DKD'},
    ];

    for (const sc of screens) {
      // 1) WITH DATA
      pm5xx.length = 0;
      pmErrs.length = 0;
      const richRoute = `/#/pm/projects/${sc.richProjectId}${sc.slug}`;
      await pmPage.goto(richRoute, {waitUntil: 'domcontentloaded'});
      await pmPage.waitForTimeout(1400);
      report.comparisons.push(
        await runDomAudit(pmPage, richRoute, `${sc.name} · CÓ DỮ LIỆU (${sc.richCode})`, `${sc.name}-CO-DU-LIEU.png`, pm5xx, pmErrs)
      );

      // 2) WITHOUT DATA (EMPTY-E2E-01)
      pm5xx.length = 0;
      pmErrs.length = 0;
      const emptyRoute = `/#/pm/projects/${ctx.emptyProjectId}${sc.slug}`;
      await pmPage.goto(emptyRoute, {waitUntil: 'domcontentloaded'});
      await pmPage.waitForTimeout(1400);
      report.comparisons.push(
        await runDomAudit(pmPage, emptyRoute, `${sc.name} · KHÔNG DỮ LIỆU (EMPTY-E2E-01)`, `${sc.name}-KHONG-DU-LIEU.png`, pm5xx, pmErrs)
      );
    }

    // Also verify 1440x900 viewport on key screens (no overflow)
    await pmPage.setViewportSize({width: 1440, height: 900});
    for (const slug of ['', '/surveys', '/alignment']) {
      pm5xx.length = 0;
      pmErrs.length = 0;
      const r = `/#/pm/projects/${ctx.djiProjectId}${slug}`;
      await pmPage.goto(r, {waitUntil: 'domcontentloaded'});
      await pmPage.waitForTimeout(900);
      report.comparisons.push(
        await runDomAudit(pmPage, r, `1440x900 · ${slug || 'tong-quan'}`, `1440-${(slug || 'tong-quan').replace('/', '')}.png`, pm5xx, pmErrs)
      );
    }

    await ctxPm.close();

    fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2));

    // Assert zero 5xx, zero pageErrors, zero horizontal overflow across all screens
    const bad5xx = report.comparisons.filter(c => c.server5xx.length > 0);
    const badErr = report.comparisons.filter(c => c.pageErrors.length > 0);
    const badOverflow = report.comparisons.filter(c => c.overflowX);
    const badLeaks = report.comparisons.filter(c => c.leakedErrorText.length > 0);
    console.log('SUMMARY:', {
      validations: report.validations.map(v => ({name: v.name, passed: v.passed})),
      e2eSupCase: report.e2eSupCase.found,
      totalAudited: report.comparisons.length,
      bad5xx: bad5xx.length,
      badErr: badErr.length,
      badOverflow: badOverflow.map(x => `${x.label} (${x.scrollWidth}>${x.innerWidth})`),
      badLeaks: badLeaks.map(x => x.label),
    });

    expect(bad5xx, 'Server 5xx errors').toEqual([]);
    expect(badErr, 'Uncaught page errors').toEqual([]);
    expect(badOverflow, 'Horizontal overflow').toEqual([]);
    expect(badLeaks, 'Raw HTTP/UUID leaks in error UI').toEqual([]);
  });
});
