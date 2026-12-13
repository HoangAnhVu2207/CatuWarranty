import {expect, test, type Locator, type Page} from '@playwright/test';
import {openSupervisor} from '../tools/test-profile.mjs';
import {checkDom, interact, observeUnexpectedErrors} from './stage-one-checks';

const project = '11111111-1111-4111-8111-111111111111';
const submittedTask = '22222222-2222-4222-8222-222222222222';
const emptyTask = '33333333-3333-4333-8333-333333333333';
const dataset = '44444444-4444-4444-8444-444444444444';
const processedWork = '55555555-5555-4555-8555-555555555555';
const pendingWork = '66666666-6666-4666-8666-666666666666';
const frame = '77777777-7777-4777-8777-777777777777';
const detection = '88888888-8888-4888-8888-888888888888';
const job = '99999999-9999-4999-8999-999999999999';
const attempt = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const video = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const flight = {project: 'b3a871ad-97f6-4d32-921e-aaa5a5ccaceb', task: 'e4c5b41b-c80b-43be-8ce1-28094f7aa066',
  dataset: 'a049bd62-025c-4343-a679-938a9e7f89ba', work: '338a278a-03be-48b1-951d-bf156a36c9b5'};
const field = {project: '8a07fd58-089e-46c9-8c96-ef6d07bf3c33', task: 'ccbbef56-28bd-4f9c-ae5c-63ad001bde28',
  file: '6444e7fb-9022-4b0f-aa88-c69c5de76d4f', case: 'abcba119-4f8c-484b-b854-69bd22071b3f'};
const repairs = {packageId: 'e74854d4-28d2-4696-af4b-97f6ff0fa470', item: '90444660-95ed-4c1c-bacc-a8acf3e8730c'};
const coverageProject = '6f039840-13dd-4161-b7c5-7c318df89621';

const hash = (targetProject: string, screen: string) => `/#/${targetProject}/${screen}`;
const photo = (surface: Locator) => surface.locator('[data-preview-kind="photo"] img');

async function assertImage(image: Locator) {
  await image.scrollIntoViewIfNeeded();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
}

async function mockMediaProvenance(page: Page) {
  const tasks = [
    {id: submittedTask, surveyType: 'BASELINE', status: 'SUBMITTED', projectId: project},
    {id: emptyTask, surveyType: 'PERIODIC', status: 'ASSIGNED', projectId: project},
  ];
  const completed = {workId: processedWork, jobId: job, currentAttemptId: attempt, sourceVideoFileId: video, state: 'Ingested'};
  const pending = {workId: pendingWork, jobId: frame, currentAttemptId: attempt, sourceVideoFileId: video, state: 'Pending'};
  const candidate = {detectionId: detection, frameFileId: frame, projectId: project, jobId: job, runId: processedWork, attemptId: attempt,
    sourceVideoFileId: video, typeCode: 'POTHOLE', timestampMs: 2000, confidence: 0.9};
  const backend = `/api/v1/projects/${project}`;
  await page.route('**/api/preview-config', route => route.fulfill({json: {environment: 'docker', capabilities: {}}}));
  await page.route('**/api/v1/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/auth/web/session')) return route.fulfill({json: {user: {id: 'supervisor', displayName: 'Giám sát viên', role: 'SUPERVISOR'}}});
    if (pathname.endsWith('/projects')) return route.fulfill({json: {items: [{projectId: project, name: 'Đường kênh Đông', projectCode: 'ĐK-01'}]}});
    if (pathname === `${backend}/survey-tasks`) return route.fulfill({json: {items: tasks}});
    if (pathname.endsWith(`/survey-tasks/${submittedTask}/datasets`)) return route.fulfill({json: {items: [{id: dataset}]}});
    if (pathname === `${backend}/ai-videos`) return route.fulfill({json: {items: [completed, pending]}});
    if (pathname === `${backend}/ai-jobs/${job}/detections`) return route.fulfill({json: {items: [candidate]}});
    if (pathname === `${backend}/ai-candidates/${detection}`) return route.fulfill({json: candidate});
    if (pathname === `/api/v1/files/${frame}/content`) return route.fulfill({path: 'public/media/frame2.jpg', contentType: 'image/jpeg'});
    return route.fulfill({json: {items: []}});
  });
}

for (const width of [1280, 1440]) {
  test.describe(`Ảnh nhận diện · ${width}px`, () => {
    test.use({viewport: {width, height: width === 1280 ? 800 : 900}, reducedMotion: 'reduce'});

    test('giữ đúng ảnh theo nhiệm vụ và lượt phân tích · mock', async ({page}) => {
      await mockMediaProvenance(page);
      await page.goto(`/#/${project}/surveys`);
      const surveys = page.locator('.rgMediaCard');
      const completedSurvey = surveys.filter({hasText: 'Khảo sát cơ sở'});
      await expect(completedSurvey.locator('[data-preview-kind="photo"] img')).toHaveAttribute('src', `/api/v1/files/${frame}/content`);
      await expect(surveys.filter({hasText: 'Khảo sát định kỳ'}).locator('[data-preview-kind="empty"]')).toBeVisible();

      await page.goto(`/#/${project}/ai`);
      const ai = page.locator('.rgMediaCard');
      await expect(ai.filter({hasText: 'Chuyến bay #5555'}).locator('[data-preview-kind="photo"] img'))
        .toHaveAttribute('src', `/api/v1/files/${frame}/content`);
      await expect(ai.filter({hasText: 'Chuyến bay #6666'}).locator('[data-preview-kind="empty"]')).toBeVisible();
    });

    test('xem bản đồ và ảnh minh họa, chuyển chế độ hiển thị dự án · Docker', async ({page}, info) => {
      test.setTimeout(60000);
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto('/#/dashboard');
      await interact(page.getByRole('button', {name: 'Xem dạng lưới thẻ'}), page, info, 'du-an-the', async () => {
        await expect(page).toHaveURL(/view=cards/);
        await expect(page.locator('.supDashCard').first()).toBeVisible();
      });
      const cards = page.locator('.supDashCard');
      const illustration = cards.locator('[data-preview-kind="illustration"] img').first();
      await assertImage(illustration);
      await checkDom(page, info, 'du-an-anh-minh-hoa');
      await page.getByRole('searchbox', {name: 'Tìm dự án'}).fill('RG-TN-MXARDNAR');
      const routeCard = cards.filter({has: page.locator(`a[href="#/${field.project}/project"]`)});
      await expect(cards).toHaveCount(1);
      await expect(routeCard.locator('[data-preview-kind="route"] canvas')).toBeVisible({timeout: 12000});
      await expect(routeCard.getByText('Tim tuyến minh họa', {exact: true})).toBeVisible();
      await checkDom(page, info, 'du-an-tim-tuyen');
      await interact(page.getByRole('button', {name: 'Xem dạng danh sách'}), page, info, 'du-an-danh-sach', async () => {
        await expect(page.getByRole('list', {name: 'Danh sách dự án'})).toBeVisible();
      });
      expect(errors).toEqual([]);
    });

    test('mở nhiệm vụ, lượt nộp, video và chế độ bảng AI · Docker', async ({page}, info) => {
      test.setTimeout(90000);
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const surveyPath = `#/${flight.project}/surveys/${flight.task}`;
      const surveyLink = page.locator(`a[href="${surveyPath}"]`).filter({hasText: 'Mở nhiệm vụ'});
      await page.goto(hash(flight.project, 'surveys'));
      await expect(surveyLink).toBeVisible();
      await assertImage(photo(page.locator('.rgMediaCard').filter({has: surveyLink})));
      await checkDom(page, info, 'khao-sat-the-anh');
      const datasetLink = page.locator(`a[data-testid="dataset"][href="#/${flight.project}/dataset/${flight.dataset}"]`);
      await interact(surveyLink, page, info, 'khao-sat-mo-nhiem-vu', async () => {
        await expect(page).toHaveURL(/\/surveys\//);
        await assertImage(photo(page.locator('.supTaskCard').filter({has: datasetLink})));
      });
      await interact(datasetLink, page, info, 'video-mo-luot-nop', async () => {
        await expect(page.getByRole('heading', {name: 'Video khảo sát'})).toBeVisible();
        await expect(page).toHaveURL(new RegExp(flight.work));
        await expect(page.locator('video').first()).toBeVisible();
      });
      await page.goBack();
      await expect(datasetLink).toBeVisible();
      await page.goBack();
      await expect(surveyLink).toBeVisible();
      await checkDom(page, info, 'khao-sat-quay-lai');

      await page.goto(hash(flight.project, 'ai'));
      const active = page.locator('.rgMediaCard').filter({hasText: 'Chuyến bay #338a'});
      await assertImage(photo(active));
      await interact(page.getByText('Bảng chi tiết', {exact: true}), page, info, 'ai-bang-chi-tiet', async () => {
        await expect(page.locator('.aiHubTable')).toBeVisible();
      });
      await interact(page.getByText('Thẻ ảnh AI', {exact: true}), page, info, 'ai-the-anh', async () => {
        await assertImage(photo(active));
      });
      await interact(active.getByRole('link', {name: 'Video & 180°'}), page, info, 'ai-mo-video', async () => {
        await expect(page).toHaveURL(new RegExp(flight.work));
        await expect(page.locator('video').first()).toBeVisible();
      });
      expect(errors).toEqual([]);
    });

    test('hiện trường giữ ảnh theo hồ sơ, mở ảnh phản ánh · Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto(hash(field.project, 'field/' + field.task));
      const evidence = photo(page.locator('.supTaskCard'));
      await expect(evidence).toHaveAttribute('src', new RegExp(`/field-inspection-tasks/${field.task}/evidence/${field.file}/content$`));
      await assertImage(evidence);
      await checkDom(page, info, 'hien-truong-anh-minh-chung');

      await page.goto(hash(field.project, 'cases/' + field.case));
      const original = page.getByRole('button', {name: 'Mở ảnh gốc', exact: true}).first();
      await assertImage(photo(original));
      await interact(original, page, info, 'phan-anh-mo-anh-goc', async () => {
        await assertImage(page.getByRole('dialog').locator('img'));
      });
      await interact(page.getByRole('dialog').getByRole('button', {name: 'Đóng ảnh', exact: true}), page, info, 'phan-anh-dong-anh', async () => {
        await expect(page.getByRole('dialog')).toHaveCount(0);
      });
      expect(errors).toEqual([]);
    });

    test('xem ảnh trước và sau sửa chữa ở hai chế độ · Docker', async ({page}, info) => {
      test.setTimeout(60000);
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto(hash(flight.project, 'repairs'));
      const repair = page.locator(`a[href="#/${flight.project}/repairs/${repairs.packageId}/${repairs.item}"]`).first();
      const comparison = page.locator('.baWrap');
      await interact(repair, page, info, 'sua-chua-mo-ho-so', async () => {
        await expect(page).toHaveURL(new RegExp(repairs.item));
        await assertImage(comparison.locator('img').first());
        await assertImage(comparison.locator('img').last());
      });
      const equal = page.getByRole('slider', {name: 'Tỷ lệ so sánh ảnh trước và sau sửa chữa'});
      await equal.press('ArrowRight');
      await expect(equal).toHaveAttribute('aria-valuenow', /^(?!50$)\d+$/);
      await checkDom(page, info, 'sua-chua-so-sanh-keo');
      await interact(comparison.getByText('Song song', {exact: true}), page, info, 'sua-chua-song-song', async () => {
        await expect(comparison.locator('.baSideCard')).toHaveCount(2);
      });
      await interact(comparison.getByRole('button', {name: /Trước sửa chữa/}), page, info, 'sua-chua-phong-anh-truoc', async () => {
        await assertImage(page.getByRole('dialog').locator('img'));
      });
      await interact(page.getByRole('dialog').getByRole('button', {name: 'Đóng ảnh', exact: true}), page, info, 'sua-chua-dong-anh', async () => {
        await expect(page.getByRole('dialog')).toHaveCount(0);
      });
      await interact(comparison.getByText('Vuốt trượt', {exact: true}), page, info, 'sua-chua-vuot-truot', async () => {
        await expect(equal).toBeVisible();
      });
      await interact(comparison.getByRole('button', {name: 'Phóng to ảnh sau'}), page, info, 'sua-chua-phong-anh-sau', async () => {
        await assertImage(page.getByRole('dialog').locator('img'));
      });
      expect(errors).toEqual([]);
    });

    test('xem bản đồ đoạn rồi mở thẻ phạm vi bảo hành · Docker', async ({page}, info) => {
      test.setTimeout(60000);
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      await page.goto(hash(coverageProject, 'geometry'));
      const segment = page.getByRole('button', {name: /Chọn đoạn \d+ trên thước/}).first();
      await interact(segment, page, info, 'tuyen-chon-doan', async () => {
        await expect(segment).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByText(/Đang xem đoạn \d+/)).toBeVisible();
      });
      await interact(page.getByRole('tab', {name: 'Phạm vi bảo hành'}), page, info, 'pham-vi-the-bao-hanh', async () => {
        const coverage = page.locator('.recordCard').filter({hasText: 'Phạm vi bảo hành'}).first();
        await expect(coverage.locator('[data-preview-kind="empty"]')).toBeVisible();
        await expect(coverage.getByText(/Mốc Km/)).toBeVisible();
      });
      expect(errors).toEqual([]);
    });
  });
}
