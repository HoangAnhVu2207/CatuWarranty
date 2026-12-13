import {expect, test} from '@playwright/test';
import {demoAccounts} from '../tools/test-profile.mjs';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';

type Account = {key: string; email: string; password: string};

function pickPm(accounts: Account[]): Account {
  const pm = accounts.find(a => a.key === 'pm-kenh-dong') ?? accounts.find(a => a.key.startsWith('pm-'));
  if (!pm) throw new Error('Thiếu tài khoản PM trong demoAccounts().');
  return pm;
}

test('Docker thật · Mở toàn bộ 15 màn PM (gồm 5 màn mới) không lỗi 5xx, 0 pageerror, đạt DOM gate · 1920x1080 & 1280x800', async ({page}, info) => {
  const accounts = await demoAccounts() as Account[];
  const pm = pickPm(accounts);
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];

  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('response', res => {
    if (res.status() >= 500) serverErrors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });

  await page.setViewportSize({width: 1920, height: 1080});
  await page.goto('/');
  await page.getByLabel('Email').fill(pm.email);
  await page.getByRole('textbox', {name: 'Mật khẩu'}).fill(pm.password);
  await page.getByRole('button', {name: 'Đăng nhập'}).click();

  await expect(page.locator('.pmWorkspace')).toBeVisible();
  await expect(page.locator('.pmDashboard[data-route-ready="true"]')).toBeVisible();

  // Pick first live project link from dashboard
  const firstProjectHref = await page.locator('.pmDashRow h3 a').first().getAttribute('href');
  expect(firstProjectHref).toBeTruthy();
  const match = firstProjectHref!.match(/#\/pm\/projects\/([0-9a-f-]{36})/i);
  expect(match).toBeTruthy();
  const projectId = match![1];

  const screens: {name: string; hash: string; shot?: string}[] = [
    {name: 'Hồ sơ dự án', hash: `#/pm/projects/${projectId}`},
    {name: 'Hình học tuyến', hash: `#/pm/projects/${projectId}/alignment`},
    {name: 'Khảo sát', hash: `#/pm/projects/${projectId}/surveys`},
    {name: 'Hiện trường', hash: `#/pm/projects/${projectId}/field`},
    {name: 'Phản ánh', hash: `#/pm/projects/${projectId}/cases`},
    {name: 'Khiếm khuyết', hash: `#/pm/projects/${projectId}/defects`, shot: 'live-pm-defects-1920.png'},
    {name: 'Sửa chữa', hash: `#/pm/projects/${projectId}/repairs`},
    {name: 'Điều phối', hash: `#/pm/projects/${projectId}/coordination`, shot: 'live-pm-coordination-1920.png'},
    {name: 'Nghiên cứu AI', hash: `#/pm/projects/${projectId}/research`, shot: 'live-pm-research-1920.png'},
    {name: 'Báo cáo', hash: `#/pm/projects/${projectId}/reports`},
    {name: 'Lưu giữ', hash: `#/pm/projects/${projectId}/retention`, shot: 'live-pm-retention-1920.png'},
    {name: 'Ngoại tuyến', hash: `#/pm/projects/${projectId}/offline`},
    {name: 'Hồ sơ cá nhân PM', hash: '#/pm/profile', shot: 'live-pm-profile-1920.png'},
    {name: 'Thông báo PM', hash: '#/pm/notifications'},
  ];

  for (const s of screens) {
    await page.goto('/' + s.hash);
    await expect(page.getByRole('heading', {level: 1}).first()).toBeVisible();
    await page.waitForTimeout(350);
    await assertPmDomQuality(page);
    if (s.shot) {
      await page.screenshot({path: info.outputPath(s.shot)});
    }
  }

  // Also check 1280x800 on key new screens
  await page.setViewportSize({width: 1280, height: 800});
  for (const hash of [
    `#/pm/projects/${projectId}/defects`,
    `#/pm/projects/${projectId}/coordination`,
    `#/pm/projects/${projectId}/research`,
    `#/pm/projects/${projectId}/retention`,
    '#/pm/profile',
  ]) {
    await page.goto('/' + hash);
    await expect(page.getByRole('heading', {level: 1}).first()).toBeVisible();
    await page.waitForTimeout(250);
    await assertPmDomQuality(page);
  }

  expect(serverErrors, `Unexpected 5xx from live Docker BE: ${serverErrors.join(', ')}`).toEqual([]);
  expect(pageErrors, `Unexpected page errors: ${pageErrors.join(', ')}`).toEqual([]);
});
