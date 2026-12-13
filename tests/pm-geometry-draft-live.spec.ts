import {expect, test, type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {demoAccounts, testProfile} from '../tools/test-profile.mjs';

const fixtureId = 'c2a42339-e6ea-4d33-9a61-0e2cc549cae6';
const fixtureCode = 'WEB-MX9Q5FHR';
const projectApi = `/api/v1/projects/${fixtureId}`;
const alignmentHash = `#/pm/projects/${fixtureId}/alignment`;
const draftsApi = `${projectApi}/road-geometry-drafts`;
const roadCode = 'W2-PM-LIVE';
const draftCreationKey = '23bb5ac8-f45f-441f-8ba0-abc7156b34c6';

test.use({baseURL: process.env.RG_PM_GEOMETRY_PREVIEW_ORIGIN ?? testProfile.supOrigin});

async function signIn(page: Page, key: string, workspace: string) {
  const account = (await demoAccounts()).find(candidate => candidate.key === key);
  if (!account) throw new Error('Thiếu tài khoản kiểm thử hình học.');
  await page.goto('/');
  await page.getByLabel('Email').fill(account.email);
  await page.getByLabel('Mật khẩu', {exact: true}).fill(account.password);
  await page.getByRole('button', {name: 'Đăng nhập'}).click();
  await expect(page.locator(workspace)).toBeVisible();
}

async function fixtureWorkPackage(page: Page) {
  const response = await page.request.get(`${projectApi}/work-package`);
  expect(response.status(), 'Đọc hồ sơ đúng dự án thử').toBe(200);
  const work = await response.json();
  expect(work.projectId).toBe(fixtureId);
  expect(work.projectCode ?? work.code).toBe(fixtureCode);
  return work;
}

test('PM saves a projected draft, reopens it after reload and previews it', async ({browser, page, baseURL}, testInfo) => {
  test.skip(process.env.RG_WRITE_GEOMETRY_FIXTURE !== '1' || testProfile.environment !== 'docker',
    'Ca ghi chỉ chạy trên hồ sơ hình học Docker dành riêng cho kiểm thử.');
  test.setTimeout(80_000);
  page.setDefaultTimeout(10_000);
  const origin = new URL(baseURL ?? '');
  expect(origin.hostname).toBe('127.0.0.1');
  expect(page.viewportSize()).toEqual({width: 1280, height: 800});
  const pageErrors: string[] = [];
  const network: Array<{method: string; path: string; status: number}> = [];
  page.on('pageerror', error => pageErrors.push(error.name));
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith(`${projectApi}/`)) {
      network.push({method: response.request().method(), path, status: response.status()});
    }
  });

  try {
    const initialWork = await test.step('Check preview capability and fixture identity as PM', async () => {
      const configuration = await page.request.get('/api/preview-config');
      expect(configuration.status()).toBe(200);
      const config = await configuration.json();
      expect(config.environment).toBe('docker');
      expect(config.capabilities.editRoadGeometryDrafts, 'Preview phải bật chức năng bản nháp PM').toBe(true);
      await signIn(page, 'pm-kenh-dong', '.pmWorkspace');
      return await fixtureWorkPackage(page);
    });

    await test.step('Find the dedicated project and open its draft workspace', async () => {
      await page.getByRole('link', {name: 'Danh sách dự án', exact: true}).click();
      await page.getByRole('searchbox', {name: 'Tìm dự án'}).fill(fixtureCode);
      await page.locator(`main a[href="#/pm/projects/${fixtureId}"]`).click();
      await page.getByRole('navigation', {name: 'Danh mục Quản lý dự án'})
        .getByRole('link', {name: 'Hình học tuyến', exact: true}).click();
      await expect(page).toHaveURL(new RegExp(`${alignmentHash}$`));
      await page.getByRole('button', {name: 'Mở bản nháp', exact: true}).click();
    });

    if (initialWork.engineeringUtmSrid == null) {
      await test.step('Confirm the missing CRS state, then prepare the dedicated fixture as SUP', async () => {
        await expect(page.getByText('Dự án chưa có hệ tọa độ kỹ thuật phù hợp')).toBeVisible();
        await page.screenshot({path: testInfo.outputPath('draft-after-open-no-srid.png')});
        const sup = await browser.newContext({baseURL, viewport: {width: 1920, height: 1080}});
        try {
          const supPage = await sup.newPage();
          await signIn(supPage, 'supervisor-a', '.supWorkspace:not(.pmWorkspace)');
          const work = await fixtureWorkPackage(supPage);
          expect(work.engineeringUtmSrid ?? null).toBeNull();
          const csrf = await supPage.request.get('/api/v1/auth/web/csrf');
          expect(csrf.status()).toBe(200);
          const {requestToken} = await csrf.json();
          const op = randomUUID();
          const prepared = await supPage.request.put(projectApi, {
            headers: {Origin: origin.origin, 'X-CSRF-TOKEN': requestToken, 'Idempotency-Key': op},
            data: {name: work.name, description: work.description, engineeringUtmSrid: 32648,
              startDate: work.startDate, endDate: work.endDate, expectedRowVersion: work.rowVersion, operationId: op},
          });
          network.push({method: 'PUT', path: projectApi, status: prepared.status()});
          const result = await prepared.json();
          expect(prepared.status(), `Cấu hình dự án thử (${result.code ?? prepared.status()})`).toBe(200);
          expect((await fixtureWorkPackage(supPage)).engineeringUtmSrid).toBe(32648);
        } finally {
          await sup.close();
        }
        await page.reload();
      });
    }

    const draftId = await test.step('Save the projected geometry as PM', async () => {
      expect((await fixtureWorkPackage(page)).engineeringUtmSrid).toBe(32648);
      // Replay only this fixture creation after an interrupted run, so no second draft is created.
      await page.route(url => url.origin === origin.origin && url.pathname === draftsApi, async route => {
        if (route.request().method() !== 'POST') return await route.continue();
        await route.continue({headers: {...route.request().headers(), 'idempotency-key': draftCreationKey}});
      });
      await expect(page.getByLabel(/Hệ tọa độ kỹ thuật \(/)).toHaveValue('32648');
      await page.getByLabel('Mã tuyến đường').fill(roadCode);
      await page.getByLabel('Tên tuyến đường').fill('Đường thử đọc tọa độ phẳng và phục hồi bản nháp');
      await page.getByLabel('Lý do thay đổi').fill('Kiểm thử lưu và mở lại bản nháp trong Chrome');
      const coordinates = page.getByLabel(/Nội dung tọa độ phẳng tim tuyến/);
      const source = JSON.stringify({
        type: 'LineString', coordinates: [[664328.344543, 1210418.193333], [664318.672874, 1210420.546107]],
      });
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser', {timeout: 8_000}),
        page.getByRole('button', {name: 'Chọn tệp tọa độ'}).click({timeout: 8_000}),
      ]);
      await chooser.setFiles({name: 'tim-tuyen-thu.geojson', mimeType: 'application/geo+json', buffer: Buffer.from(source)});
      await expect(coordinates).toHaveValue(source);
      await expect(page.getByText('tim-tuyen-thu.geojson', {exact: true})).toBeVisible();
      await page.screenshot({path: testInfo.outputPath('draft-after-file-choice.png')});
      const [saved] = await Promise.all([
        page.waitForResponse(response => response.request().method() === 'POST'
          && new URL(response.url()).pathname === draftsApi, {timeout: 12_000}),
        page.getByRole('button', {name: 'Lưu bản nháp', exact: true}).click(),
      ]);
      const receipt = await saved.json();
      expect(saved.status(), receipt.code).toBe(201);
      expect(receipt.projectId).toBe(fixtureId);
      expect(receipt.id).toMatch(/^[a-f0-9-]{36}$/i);
      return receipt.id as string;
    });

    await test.step('Reopen the same draft after F5 and preview it', async () => {
      await expect(page).toHaveURL(new RegExp(`draft=${draftId}`));
      await page.reload();
      await expect(page.getByLabel('Mã tuyến đường')).toHaveValue(roadCode);
      const [previewed] = await Promise.all([
        page.waitForResponse(response => response.request().method() === 'POST'
          && new URL(response.url()).pathname === `${draftsApi}/${draftId}/preview`, {timeout: 12_000}),
        page.getByRole('button', {name: 'Xem trước hình học đã lưu'}).click(),
      ]);
      const preview = await previewed.json();
      expect(previewed.status(), preview.code).toBe(200);
      const result = page.getByRole('status').filter({hasText: /Kết quả xem trước/});
      await expect(result).toBeVisible();
      await expect(result.getByText(/bản đồ nền WGS84/)).toHaveCount(1);
      const layout = await page.evaluate(() => {
        const content = document.querySelector('main')!.getBoundingClientRect();
        const controls = [...document.querySelectorAll('form > .pmGeometryDraftActions button')];
        return {
          viewport: [innerWidth, innerHeight],
          dpr: devicePixelRatio,
          scale: visualViewport?.scale,
          pageFits: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          actionsFit: controls.length === 2 && controls.every(control => control.getBoundingClientRect().right <= content.right),
        };
      });
      expect(layout).toMatchObject({viewport: [1280, 800], pageFits: true, actionsFit: true});
      expect(layout.dpr).toBeCloseTo(1, 5);
      expect(layout.scale).toBeCloseTo(1, 5);
      await page.screenshot({path: testInfo.outputPath('draft-after-preview.png')});
      expect(pageErrors).toEqual([]);
    });
  } finally {
    await testInfo.attach('geometry-network.json', {
      body: JSON.stringify({origin: origin.origin, fixtureId, network, pageErrors}, null, 2),
      contentType: 'application/json',
    });
  }
});
