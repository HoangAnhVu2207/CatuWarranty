import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from '@playwright/test';

const profiles = {
  docker: {
    environment: 'docker',
    supOrigin: 'http://127.0.0.1:4177',
    studioOrigin: 'https://localhost:8744',
    profileDirectory: 'SupervisorDockerProfile',
  },
  ubuntu: {
    environment: 'ubuntu',
    supOrigin: 'http://localhost:4178',
    studioOrigin: 'https://localhost:8745',
    profileDirectory: 'SupervisorUbuntuProfile',
  },
  'ubuntu-demo': {
    environment: 'ubuntu',
    supOrigin: 'https://localhost:8743',
    studioOrigin: 'https://localhost:8745',
    profileDirectory: 'SupervisorUbuntuDemoProfile',
  },
};
const name = process.env.RG_SUP_ENV || 'docker';
if (!Object.hasOwn(profiles, name)) throw Error('Chọn RG_SUP_ENV=docker, ubuntu hoặc ubuntu-demo.');

export const testProfile = Object.freeze({name, ...profiles[name]});
export const {supOrigin, studioOrigin} = testProfile;

const keys = {SUPERVISOR: 'supervisor-a', PM: 'pm-kenh-dong', OPERATOR: 'operator-kenh-dong', CREW: 'crew-kenh-dong-1'};

export async function demoAccounts() {
  const docker = testProfile.environment === 'docker';
  const variable = docker ? 'RG_LOCAL_ACCOUNTS' : 'RG_TEST_ACCOUNTS';
  const file = process.env[variable] || (docker ? 'E:/RoadGuardTestsTemp/convergence-20261203/demo-accounts.json' : undefined);
  if (!file) throw Error('Thiếu đường dẫn tài khoản thử trong ' + variable + '.');

  let accounts;
  try {
    const content = await readFile(file, 'utf8');
    accounts = docker ? JSON.parse(content) : [...content.matchAll(
      /^[ \t]*\|[^|\r\n]+\|[ \t]*\x60([^\x60\r\n]+)\x60[ \t]*\|[ \t]*\x60([^\x60\r\n]+)\x60[ \t]*\|[ \t]*\x60([^\x60\r\n]+)\x60[ \t]*\|/gm,
    )].map(([, key, email, password]) => ({key, email, password}));
  } catch {
    throw Error('Không đọc được tài khoản thử từ ' + variable + '.');
  }

  if (!Array.isArray(accounts) || !accounts.length) throw Error('Danh sách tài khoản thử trống trong ' + variable + '.');
  return accounts;
}

function actorAccount(accounts, role) {
  const account = accounts.find(candidate => candidate.key === keys[role]);
  if (!account?.email || !account.password) throw Error('Thiếu tài khoản thử cho ' + role + '.');
  return account;
}

export async function supervisorAccount() {
  const {RG_SUP_EMAIL: email, RG_SUP_PASSWORD: password} = process.env;
  if (testProfile.environment === 'docker' && email && password) {
    return {key: keys.SUPERVISOR, email, password};
  }
  return actorAccount(await demoAccounts(), 'SUPERVISOR');
}

export async function pmAccount() {
  return actorAccount(await demoAccounts(), 'PM');
}

function fillStudioLogin(frame, role, account) {
  return frame.evaluate(({origin, environment, role, email, password}) => {
    if (location.origin !== origin || document.documentElement.dataset.backend !== environment) return false;
    if (document.querySelector('[data-studio-role][aria-pressed=true]')?.dataset.studioRole !== role) return false;
    const form = document.querySelector('#login');
    if (!form || form.querySelector('button').disabled) return false;
    form.elements.email.value = email;
    form.elements.password.value = password;
    form.requestSubmit();
    return true;
  }, {origin: studioOrigin, environment: testProfile.environment, role, email: account.email, password: account.password});
}

export async function attachStudio(context, accounts) {
  await context.exposeBinding('roadguardTestSignIn', async ({page, frame}, role) => {
    if (frame !== page.mainFrame() || new URL(frame.url()).origin !== studioOrigin || !Object.hasOwn(keys, role)) return;
    return fillStudioLogin(frame, role, actorAccount(accounts, role));
  });
}

export async function openStudioRole(page, accounts, role, {project, step} = {}) {
  if (!Object.hasOwn(keys, role)) throw Error('Vai trò Studio không hợp lệ.');
  await page.goto(studioOrigin);
  if (new URL(page.url()).origin !== studioOrigin ||
      await page.locator('html').getAttribute('data-backend') !== testProfile.environment) {
    throw Error('Studio không kết nối với môi trường ' + testProfile.environment + '.');
  }

  await page.locator('[data-studio-role="' + role + '"]').click();
  await page.locator('html[data-studio-busy=false]').waitFor({state: 'attached'});
  const active = page.locator('#active-account');
  if (!(await active.textContent())?.endsWith(' · ' + role)) {
    if (!await fillStudioLogin(page.mainFrame(), role, actorAccount(accounts, role))) {
      throw Error('Form đăng nhập Studio chưa sẵn sàng cho ' + role + '.');
    }
    await page.waitForFunction(role =>
      document.documentElement.dataset.studioBusy === 'false' &&
      document.querySelector('#active-account')?.textContent.endsWith(' · ' + role), role);
  }

  if (project && role !== 'OPERATOR') await page.locator('#project').selectOption(project);
  if (step) await page.locator('[id=' + JSON.stringify(step) + ']').scrollIntoViewIfNeeded();
}

export async function verifySupervisorProfile(page) {
  const url = supOrigin + '/api/preview-config';
  const response = await page.goto(url);
  const config = response?.ok() && response.url() === url ? await response.json().catch(() => undefined) : undefined;
  const canCreateProject = testProfile.name !== 'ubuntu';
  if (config?.environment !== testProfile.environment || config.capabilities?.createProject !== canCreateProject) {
    throw Error('Web Sup chưa chạy đúng hồ sơ ' + testProfile.name + '.');
  }
  return config;
}

export async function readSupervisor(page, path, options = {}) {
  const url = new URL(path, supOrigin);
  if (new URL(page.url()).origin !== supOrigin || url.origin !== supOrigin || !url.pathname.startsWith('/api/v1/')) {
    throw Error('Kiểm tra GET cần trang và API cùng origin Web Sup.');
  }
  return page.evaluate(async ({path, headers, binary}) => {
    const response = await fetch(path, {headers, redirect:'error', cache:'no-store'});
    const result = {status:response.status, ok:response.ok, headers:Object.fromEntries(response.headers)};
    if (!binary || !response.ok) return {...result, body:await response.json().catch(() => null)};
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const sha256 = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
    return {...result, body:{size:bytes.length, sha256, prefix:new TextDecoder().decode(bytes.subarray(0, 5))}};
  }, {path:url.pathname + url.search, headers:options.headers, binary:options.binary});
}

export async function openSupervisor(page, accounts) {
  await verifySupervisorProfile(page);
  await page.goto(supOrigin);
  if (new URL(page.url()).origin !== supOrigin) throw Error('Web Sup chuyển hướng ngoài địa chỉ thử.');
  const last = await page.evaluate(() => localStorage.getItem('rg-last-view'));
  if (last && /^[a-f0-9-]{36}(\/(geometry|survey|field|plan|dataset|repairs)(\/[a-f0-9-]{36}){0,2})?$/i.test(last)) {
    await page.goto(supOrigin + '/#/' + last);
  }
  const login = page.getByRole('button', {name: 'Đăng nhập'});
  const logout = page.getByRole('button', {name: 'Đăng xuất'});
  await login.or(logout).waitFor();
  if (await login.isVisible()) {
    await page.waitForFunction(() => !document.querySelector('form button')?.disabled);
    if (await login.isVisible()) {
      const account = accounts ? actorAccount(accounts, 'SUPERVISOR') : await supervisorAccount();
      try {
        await page.getByLabel('Email').fill(account.email);
        await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
        await login.click();
      } catch {
        throw Error('Không gửi được form đăng nhập Supervisor.');
      }
    }
  }
  await logout.waitFor();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const accounts = await demoAccounts();
  const profile = join(process.env.LOCALAPPDATA || homedir(), 'RoadGuard', testProfile.profileDirectory);
  const context = await chromium.launchPersistentContext(profile, {channel: 'chrome', headless: false, viewport: null});
  try {
    await attachStudio(context, accounts);
    const page = context.pages()[0] || await context.newPage();
    await openSupervisor(page, accounts);
    await page.bringToFront();
    console.log('Web Sup ' + testProfile.name + ' đã mở trong hồ sơ Chrome riêng.');
  } catch (error) {
    await context.close();
    throw error;
  }
}

export async function openModule(page, name, groupName) {
  const mobile = page.getByRole('button', {name: 'Mở điều hướng', exact: true});
  if (await mobile.isVisible()) await mobile.click();
  const group = page.getByRole('button', {name: groupName, exact: true});
  if (await group.getAttribute('aria-expanded') !== 'true') await group.click();
  await page.getByRole('link', {name, exact: true}).click();
}
