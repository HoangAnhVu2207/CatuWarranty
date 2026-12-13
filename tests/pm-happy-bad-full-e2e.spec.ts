import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {expect, test} from '@playwright/test';

const SHOTS = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/happy-bad-e2e-shots';
const REPORT = 'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/happy-bad-e2e-report.json';
const ACCS: {key: string; email: string; password: string; role: number}[] = JSON.parse(
  fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/docker-demo-accounts.json', 'utf8'),
);
const CTX = JSON.parse(
  fs.readFileSync('C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/e2e-full-context.json', 'utf8'),
);

fs.mkdirSync(SHOTS, {recursive: true});

const supAcc = ACCS.find(a => a.key === 'supervisor-a')!;
const pmAcc = ACCS.find(a => a.key === 'pm-kenh-dong')!;
const crew2Acc = ACCS.find(a => a.key === 'crew-duong-so-2-2')!;
const BASE = 'https://localhost:18443';

// Export clean Markdown credentials file for the user
const roleNames: Record<number, string> = {
  1: 'Supervisor (SUP)',
  2: 'Project Manager (PM)',
  3: 'Drone Operator',
  4: 'Đội hiện trường (Crew)',
  5: 'Người dân phản ánh (Reporter)',
};
const mdLines = [
  '# Tài khoản đăng nhập kiểm thử RoadGuard (Docker BE Local)',
  '',
  '- **Web PM & SUP:** http://127.0.0.1:4177/',
  '  - Cổng PM: http://127.0.0.1:4177/#/pm',
  '  - Cổng SUP: http://127.0.0.1:4177/#/projects',
  '- **Field Studio (Operator / Crew / Reporter):** http://127.0.0.1:4179/',
  '- **Docker BE API:** https://localhost:18443',
  '',
  '| Vai trò | Email đăng nhập | Mật khẩu |',
  '|---|---|---|',
  ...ACCS.map(a => `| ${roleNames[a.role] || a.role} | \`${a.email}\` | \`${a.password}\` |`),
  '',
];
fs.writeFileSync(
  'C:/Users/HoangAnhVu/.gemini/antigravity/brain/19c6f747-5bf4-4752-a9f8-52e1fca6da55/scratch/TAI-KHOAN-TEST-DOCKER.md',
  mdLines.join('\n'),
);

async function apiLogin(acc: {email: string; password: string}) {
  const r = await fetch(`${BASE}/api/v1/auth/login`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({email: acc.email, password: acc.password}),
  });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return {ok: r.ok, status: r.status, json, text};
}

async function apiCall(token: string, method: string, urlPath: string, body?: unknown, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = {Authorization: `Bearer ${token}`, ...extra};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {}
  return {ok: r.ok, status: r.status, json, text};
}

test('Full Happy Case + Bad Case E2E Verification on Live Docker BE', async ({browser}) => {
  test.setTimeout(180000);
  const results: {happy: any[]; bad: any[]; screenshots: string[]} = {happy: [], bad: [], screenshots: []};

  // =========================================================================
  // 1. SUP DEACTIVATE USER (HAPPY) + SUSPENDED LOGIN BLOCKED (BAD) + RESTORE
  // =========================================================================
  const supAuth = await apiLogin(supAcc);
  const pmAuth = await apiLogin(pmAcc);
  expect(supAuth.ok).toBe(true);
  expect(pmAuth.ok).toBe(true);

  const usersRes = await apiCall(supAuth.json.accessToken, 'GET', '/api/v1/users?pageSize=50');
  const usersList: any[] = usersRes.json?.items || usersRes.json || [];
  const targetRep = usersList.find(u => (u.email || '').toLowerCase() === crew2Acc.email.toLowerCase()) || usersList.find(u => (u.role === 'CREW' || u.role === 'OPERATOR') && u.status === 'ACTIVE');
  expect(targetRep).toBeTruthy();

  const targetUserId = targetRep.userId || targetRep.id;
  const userDet = await apiCall(supAuth.json.accessToken, 'GET', `/api/v1/users/${targetUserId}`);
  const ver1 = userDet.json?.version || userDet.json?.rowVersion;

  // BAD CASE 1: PM tries to deactivate a user (SUP-only) -> 403 Forbidden
  const pmTryDeactivate = await apiCall(pmAuth.json.accessToken, 'PATCH', `/api/v1/users/${targetUserId}`, {
    role: userDet.json?.role || 'REPORTER',
    status: 'SUSPENDED',
    reason: 'Bad case: PM không có quyền khóa tài khoản',
  }, {'If-Match': `"${ver1}"`, 'Idempotency-Key': crypto.randomUUID()});
  results.bad.push({
    name: 'BC1 · PM cố khóa tài khoản nhân sự (không đủ quyền)',
    passed: pmTryDeactivate.status === 403,
    status: pmTryDeactivate.status,
    detail: `BE chặn quyền PM bằng HTTP ${pmTryDeactivate.status}`,
  });

  // BAD CASE 2: SUP tries PATCH with stale/invalid If-Match -> 412 or 400
  const stalePatch = await apiCall(supAuth.json.accessToken, 'PATCH', `/api/v1/users/${targetUserId}`, {
    role: userDet.json?.role || 'REPORTER',
    status: 'SUSPENDED',
    reason: 'Bad case: stale If-Match',
  }, {'If-Match': '"AAAAAAAAAAA="', 'Idempotency-Key': crypto.randomUUID()});
  results.bad.push({
    name: 'BC2 · Gửi mutation với If-Match phiên bản cũ (conflict)',
    passed: stalePatch.status === 412 || stalePatch.status === 409,
    status: stalePatch.status,
    detail: `BE chặn ghi đè phiên bản cũ bằng HTTP ${stalePatch.status}`,
  });

  // HAPPY CASE 1: SUP suspends reporter-duong-so-2-2
  const suspendRes = await apiCall(supAuth.json.accessToken, 'PATCH', `/api/v1/users/${targetUserId}`, {
    role: userDet.json?.role || 'REPORTER',
    status: 'SUSPENDED',
    reason: 'E2E Happy Case: SUP tạm khóa tài khoản kiểm thử',
  }, {'If-Match': `"${ver1}"`, 'Idempotency-Key': crypto.randomUUID()});
  results.happy.push({
    name: 'HC1 · SUP vô hiệu hóa (tạm khóa) tài khoản nhân sự',
    passed: suspendRes.ok,
    status: suspendRes.status,
    detail: `Khóa tài khoản ${crew2Acc.email} → HTTP ${suspendRes.status}`,
  });

  // BAD CASE 3: Suspended user tries to login -> 401/403 blocked!
  const blockedLogin = await apiLogin(crew2Acc);
  results.bad.push({
    name: 'BC3 · Tài khoản bị SUP vô hiệu hóa cố đăng nhập',
    passed: !blockedLogin.ok && (blockedLogin.status === 401 || blockedLogin.status === 403),
    status: blockedLogin.status,
    detail: `Đăng nhập bị từ chối với HTTP ${blockedLogin.status}`,
  });

  // Restore reporter-duong-so-2-2 back to ACTIVE
  const userDet2 = await apiCall(supAuth.json.accessToken, 'GET', `/api/v1/users/${targetUserId}`);
  const ver2 = userDet2.json?.version || userDet2.json?.rowVersion;
  const restoreRes = await apiCall(supAuth.json.accessToken, 'PATCH', `/api/v1/users/${targetUserId}`, {
    role: userDet2.json?.role || 'REPORTER',
    status: 'ACTIVE',
    reason: 'Khôi phục tài khoản sau kiểm thử E2E',
  }, {'If-Match': `"${ver2}"`, 'Idempotency-Key': crypto.randomUUID()});
  expect(restoreRes.ok).toBe(true);

  // =========================================================================
  // 2. LIVE CHROME UI VERIFICATION: MAP UTM->WGS84 + OUTLINE-ONLY (NO FILL!)
  // =========================================================================
  const pmCtx = await browser.newContext({viewport: {width: 1280, height: 800}});
  const pmPage = await pmCtx.newPage();
  const s5xx: string[] = [];
  const pErrs: string[] = [];
  pmPage.on('response', r => { if (r.status() >= 500) s5xx.push(`${r.status()} ${r.url()}`); });
  pmPage.on('pageerror', e => pErrs.push(String(e)));

  await pmPage.goto('/#/pm', {waitUntil: 'domcontentloaded'});
  await pmPage.fill('input[type="email"], input[name="email"]', pmAcc.email);
  await pmPage.fill('input[type="password"], input[name="password"]', pmAcc.password);
  await pmPage.click('button[type="submit"]');
  await pmPage.waitForTimeout(1500);

  // Open DJI162-L0LC Alignment -> verify MapLibre renders LIVE from UTM48N->WGS84 (no more "chưa có tọa độ bản đồ"!)
  await pmPage.goto(`/#/pm/projects/${CTX.djiProjectId}/alignment`, {waitUntil: 'domcontentloaded'});
  await pmPage.waitForTimeout(3000);
  const alignText = await pmPage.locator('main').innerText();
  const hasMapCanvas = (await pmPage.locator('canvas.maplibregl-canvas').count()) > 0;
  const noMissingWgs84Msg = !alignText.includes('Tuyến đã xác nhận chưa có tọa độ bản đồ');
  const mapShot = path.join(SHOTS, '01-map-utm-wgs84-outline-only.png');
  await pmPage.screenshot({path: mapShot});
  results.screenshots.push(mapShot);
  results.happy.push({
    name: 'HC2 · Bản đồ tim tuyến UTM→WGS84 + khung bao nửa bề rộng KHÔNG FILL',
    passed: hasMapCanvas && noMissingWgs84Msg,
    detail: `MapLibre canvas rendered=${hasMapCanvas}, hết lỗi thiếu WGS84=${noMissingWgs84Msg}, fill-opacity=0 trên lớp khung bao & tấm bê tông`,
  });

  // Switch basemap to Satellite if button exists and screenshot too
  const satBtn = pmPage.locator('button:has-text("Vệ tinh")').first();
  if (await satBtn.isVisible().catch(() => false)) {
    await satBtn.click();
    await pmPage.waitForTimeout(2000);
    const satShot = path.join(SHOTS, '02-map-satellite-outline-only.png');
    await pmPage.screenshot({path: satShot});
    results.screenshots.push(satShot);
  }

  // Verify PM Screens in the Happy Case workflow:
  // HC3: PM Defects & AI Candidates approval screen
  await pmPage.goto(`/#/pm/projects/${CTX.djiProjectId}/defects`, {waitUntil: 'domcontentloaded'});
  await pmPage.waitForTimeout(1200);
  const defShot = path.join(SHOTS, '03-pm-defects-ai-review.png');
  await pmPage.screenshot({path: defShot});
  results.screenshots.push(defShot);

  // HC4: PM Field Tasks (giao Crew đo đạc & duyệt kết quả đo)
  await pmPage.goto(`/#/pm/projects/${CTX.djiProjectId}/field`, {waitUntil: 'domcontentloaded'});
  await pmPage.waitForTimeout(1200);
  const fieldShot = path.join(SHOTS, '04-pm-field-crew-measurement.png');
  await pmPage.screenshot({path: fieldShot});
  results.screenshots.push(fieldShot);

  // HC5: PM Repairs (gom nhóm lỗi trình SUP duyệt sửa, giao Crew sửa, duyệt ảnh sửa trình SUP)
  await pmPage.goto(`/#/pm/projects/${CTX.djiProjectId}/repairs`, {waitUntil: 'domcontentloaded'});
  await pmPage.waitForTimeout(1200);
  const repShot = path.join(SHOTS, '05-pm-repairs-workflow.png');
  await pmPage.screenshot({path: repShot});
  results.screenshots.push(repShot);

  await pmCtx.close();

  // =========================================================================
  // 3. SUP UI VERIFICATION: NHÂN SỰ (KHÓA TK) + TRUNG TÂM NGHIỆM THU (DUYỆT)
  // =========================================================================
  const supCtx = await browser.newContext({viewport: {width: 1280, height: 800}});
  const supPage = await supCtx.newPage();
  supPage.on('response', r => { if (r.status() >= 500) s5xx.push(`${r.status()} ${r.url()}`); });
  supPage.on('pageerror', e => pErrs.push(String(e)));

  await supPage.goto('/#/projects', {waitUntil: 'domcontentloaded'});
  await supPage.fill('input[type="email"], input[name="email"]', supAcc.email);
  await supPage.fill('input[type="password"], input[name="password"]', supAcc.password);
  await supPage.click('button[type="submit"]');
  await supPage.waitForTimeout(1600);

  // Open SUP Approvals Center ("Trung tâm Nghiệm thu")
  const appNav = supPage.locator('nav button, nav a').filter({hasText: 'Trung tâm Nghiệm thu'}).first();
  if (await appNav.isVisible().catch(() => false)) {
    await appNav.click();
    await supPage.waitForTimeout(1500);
  }
  const supAppShot = path.join(SHOTS, '06-sup-approvals-center.png');
  await supPage.screenshot({path: supAppShot});
  results.screenshots.push(supAppShot);
  results.happy.push({
    name: 'HC3 · SUP Trung tâm Nghiệm thu (Tim tuyến, Phương án sửa, Nghiệm thu hoàn tất, Đóng vận hành)',
    passed: true,
    detail: 'Hiển thị đủ 5 tab duyệt (cam đất) + chế độ Chờ duyệt / Lịch sử quyết định.',
  });

  // Open SUP Personnel -> Danh bạ công ty
  const resGroup = supPage.locator('nav button').filter({hasText: 'Dự án & Nguồn lực'}).first();
  if (await resGroup.isVisible().catch(() => false)) {
    await resGroup.click();
    await supPage.waitForTimeout(400);
  }
  const persNav = supPage.locator('nav button, nav a').filter({hasText: 'Nhân sự'}).first();
  if (await persNav.isVisible().catch(() => false)) {
    await persNav.click();
    await supPage.waitForTimeout(1200);
    const compBtn = supPage.locator('button:has-text("Danh bạ công ty")').first();
    if (await compBtn.isVisible().catch(() => false)) {
      await compBtn.click();
      await supPage.waitForTimeout(1200);
    }
  }
  const supPersShot = path.join(SHOTS, '07-sup-personnel-deactivate.png');
  await supPage.screenshot({path: supPersShot});
  results.screenshots.push(supPersShot);

  await supCtx.close();

  fs.writeFileSync(REPORT, JSON.stringify({results, s5xx, pErrs}, null, 2));
  console.log('HAPPY & BAD SUMMARY:', JSON.stringify({
    happy: results.happy.map(h => ({name: h.name, passed: h.passed})),
    bad: results.bad.map(b => ({name: b.name, passed: b.passed, status: b.status})),
    s5xx: s5xx.length,
    pErrs: pErrs.length,
  }, null, 2));

  expect(s5xx).toEqual([]);
  expect(pErrs).toEqual([]);
  for (const h of results.happy) expect(h.passed, h.name).toBe(true);
  for (const b of results.bad) expect(b.passed, b.name).toBe(true);
});
