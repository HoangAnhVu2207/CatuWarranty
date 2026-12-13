import {expect, test} from '@playwright/test';
import {openSupervisor} from '../tools/test-profile.mjs';
import {checkDom, interact, observeUnexpectedErrors} from './stage-one-checks';

const calendarProject = '72f84201-c001-4000-8000-000000000001';
const flight = {
  project: 'b3a871ad-97f6-4d32-921e-aaa5a5ccaceb',
  task: 'e4c5b41b-c80b-43be-8ce1-28094f7aa066',
  dataset: 'a049bd62-025c-4343-a679-938a9e7f89ba',
  work: '338a278a-03be-48b1-951d-bf156a36c9b5',
};
const field = {
  project: '8a07fd58-089e-46c9-8c96-ef6d07bf3c33',
  caseId: 'abcba119-4f8c-484b-b854-69bd22071b3f',
};
const repairs = {
  packageId: 'e74854d4-28d2-4696-af4b-97f6ff0fa470',
  item: '90444660-95ed-4c1c-bacc-a8acf3e8730c',
};
const coverageProject = '6f039840-13dd-4161-b7c5-7c318df89621';

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test.describe(`Chặng 3 · ${width}×${height}`, () => {
    test.use({viewport: {width, height}, reducedMotion: 'reduce'});

    test('09B · Nghiệm thu mặc định Chờ tôi xử lý, chuyển Lịch sử thật & giữ link cũ · Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // Legacy deep link to repair-plan tab
      await page.goto(`/#/${calendarProject}/approvals/repair-plan`);
      const main = page.locator('main');
      await expect(main.getByRole('button', {name: 'Chờ tôi xử lý'})).toHaveAttribute('aria-pressed', 'true');
      await expect(main.getByRole('tab', {name: /Phương án sửa chữa/})).toHaveAttribute('aria-selected', 'true');
      await checkDom(page, info, 's3-09b-legacy-tab');

      // Switch to repair-final and verify no inferred "Đã xác nhận hoàn tất gần đây" history
      await interact(main.getByRole('tab', {name: /Nghiệm thu sửa chữa/}), page, info, 's3-09b-repair-final', async () => {
        await expect(main.getByText(/Đã xác nhận hoàn tất gần đây/)).toHaveCount(0);
      });

      // Switch to Lịch sử, verify URL persists across F5
      const historyBtn = main.getByRole('button', {name: 'Lịch sử'});
      await interact(historyBtn, page, info, 's3-09b-history-mode', async () => {
        await expect(historyBtn).toHaveAttribute('aria-pressed', 'true');
        await expect(page).toHaveURL(/mode=history/);
        await expect(main.getByRole('heading', {name: 'Lịch sử quyết định đã xử lý'})).toBeVisible();
      });

      await page.reload();
      await expect(main.getByRole('button', {name: 'Lịch sử'})).toHaveAttribute('aria-pressed', 'true');
      await checkDom(page, info, 's3-09b-history-f5');

      // Switch back to Chờ tôi xử lý
      await interact(main.getByRole('button', {name: 'Chờ tôi xử lý'}), page, info, 's3-09b-back-pending', async () => {
        await expect(page).not.toHaveURL(/mode=history/);
        await expect(main.getByRole('tab', {name: /Tim tuyến/})).toBeVisible();
      });
      expect(errors).toEqual([]);
    });

    test('09B · Lịch sử lọc đúng cặp nguồn+quyết định thật, ẩn summary thô, giữ lọc qua F5/Back và ghi PARTIAL · mock', async ({page}, info) => {
      await openSupervisor(page);
      await page.route(url => url.pathname.endsWith('/repair-packages'), async route => {
        await route.fulfill({status: 503, json: {code: 'fixture_repairs_down'}});
      });
      await page.route(url => url.pathname.endsWith('/reports/timeline'), async route => {
        await route.fulfill({
          status: 200,
          json: {
            items: [
              {
                eventId: 'ev-noise-accept',
                action: 'survey_task_accept',
                occurredAt: '2026-12-05T07:00:00Z',
                actorDisplay: 'Phi công A',
                source: {type: 'SurveyRequest', id: 'aaaaaaaa-1111-4111-8111-111111111111', version: '1'},
                summary: 'Survey task workflow recorded.',
              },
              {
                eventId: 'ev-noise-proposed',
                action: 'REPAIR.PROPOSED',
                occurredAt: '2026-12-05T07:30:00Z',
                actorDisplay: 'PM A',
                source: {type: 'RepairItem', id: 'bbbbbbbb-1111-4111-8111-111111111111', version: '1'},
                summary: 'Repair workflow event recorded; decision and evidence contents require their own read authority.',
              },
              {
                eventId: 'ev-noise-submitted',
                action: 'survey_dataset_submitted',
                occurredAt: '2026-12-05T07:45:00Z',
                actorDisplay: 'Phi công A',
                source: {type: 'SurveyDataVersion', id: 'cccccccc-1111-4111-8111-111111111111', version: '1'},
                summary: 'Dataset submitted.',
              },
              {
                eventId: 'ev-noise-retry',
                action: 'processing_job_retried',
                occurredAt: '2026-12-05T07:50:00Z',
                source: {type: 'ProcessingJob', id: 'eeeeeeee-1111-4111-8111-111111111111', version: '1'},
                summary: 'AI processing workflow event recorded.',
              },
              {
                eventId: 'ev-real-approved',
                action: 'REPAIR.APPROVED',
                occurredAt: '2026-12-05T08:00:00Z',
                actorDisplay: 'Giám sát viên A',
                source: {type: 'RepairItem', id: 'dddddddd-1111-4111-8111-111111111111', version: '2'},
                summary: 'Repair workflow event recorded; decision and evidence contents require their own read authority.',
              },
              {
                eventId: 'ev-real-confirmed',
                action: 'repair_final_confirmed',
                occurredAt: '2026-12-05T08:30:00Z',
                actorDisplay: 'Giám sát viên A',
                source: {type: 'RepairItem', id: 'dddddddd-2222-4222-8222-222222222222', version: '3'},
                summary: 'Repair workflow event recorded; decision and evidence contents require their own read authority.',
              },
            ],
            availability: {
              availability: 'PARTIAL',
              reasonCodes: ['CASE_CANDIDATE_HISTORY_NOT_INCLUDED'],
            },
          },
        });
      });

      await page.goto(`/#/${calendarProject}/approvals`);
      const main = page.locator('main');
      await expect(main.getByRole('alert').filter({hasText: 'Hồ sơ sửa chữa'})).toBeVisible();
      await expect(main.getByText('Không có hồ sơ tồn đọng')).toHaveCount(0);
      await checkDom(page, info, 's3-09b-partial-source-error-mock');

      await interact(main.getByRole('button', {name: 'Lịch sử'}), page, info, 's3-09b-partial-timeline-mock', async () => {
        const banner = main.locator('[data-availability="PARTIAL"]');
        await expect(banner).toBeVisible();
        await expect(banner).toContainText('Có dữ liệu một phần');
        const rows = main.locator('.approvalsHistoryItem');
        // Only the 2 real decisions (REPAIR.APPROVED & repair_final_confirmed) are shown — NOT survey_task_accept / REPAIR.PROPOSED / submitted / retried
        await expect(rows).toHaveCount(2);
        await expect(rows.nth(0)).toContainText('Đã duyệt phương án sửa chữa');
        await expect(rows.nth(1)).toContainText('Đã xác nhận hoàn tất sửa chữa');
        // Never leak raw English summary
        await expect(main.getByText(/Repair workflow event recorded|AI processing workflow event recorded/i)).toHaveCount(0);
        // When repair item isn't matched in loaded repairs, link label must be "Mở danh sách sửa chữa"
        await expect(rows.nth(0).getByRole('link', {name: 'Mở danh sách sửa chữa'})).toHaveAttribute('href', `#/${calendarProject}/repairs`);
      });

      // Filter Sửa chữa syncs to URL and survives F5
      const repairFilter = main.getByRole('group', {name: 'Lọc lịch sử theo loại hồ sơ'}).getByRole('button', {name: 'Sửa chữa'});
      await interact(repairFilter, page, info, 's3-09b-history-filter-repair-mock', async () => {
        await expect(repairFilter).toHaveAttribute('aria-pressed', 'true');
        await expect(page).toHaveURL(/mode=history/);
        await expect(page).toHaveURL(/kind=repair/);
      });
      await page.reload();
      await expect(main.getByRole('group', {name: 'Lọc lịch sử theo loại hồ sơ'}).getByRole('button', {name: 'Sửa chữa'})).toHaveAttribute('aria-pressed', 'true');
      await expect(main.locator('.approvalsHistoryItem')).toHaveCount(2);
      await checkDom(page, info, 's3-09b-history-filter-f5-mock');
    });

    test('10A · Phản ánh phân rõ 2 phạm vi không trộn dự án; Chuông & Thông báo phân biệt đã đọc · Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      await page.goto(`/#/${field.project}/cases`);
      const main = page.locator('main');
      await expect(main.locator('[data-case-scope="project"]')).toBeVisible();
      await expect(main.getByText(/Phạm vi đang xem: Trong dự án/)).toBeVisible();
      await checkDom(page, info, 's3-10a-cases-project');

      await interact(main.getByRole('radio', {name: 'Chưa gán dự án'}).or(main.getByText('Chưa gán dự án', {exact: true})).first(), page, info, 's3-10a-cases-unassigned', async () => {
        await expect(main.locator('[data-case-scope="unassigned"]')).toBeVisible();
        await expect(main.getByText(/Phạm vi đang xem: Chưa gán dự án/)).toBeVisible();
        await expect(page).toHaveURL(/scope=unassigned/);
      });

      // Switch project via ProjectPicker → scope resets to project (no bleed!)
      const picker = page.locator('.supAccountBar .supPickerTrigger');
      await interact(picker, page, info, 's3-10a-switch-project-open', async () => {
        await expect(page.locator('#sup-project-popover')).toBeVisible();
      });
      const otherProject = page.locator('#sup-project-popover .supPickerCard').filter({hasNotText: 'RG-TN-MXARDNAR'}).first();
      await interact(otherProject, page, info, 's3-10a-switched-project', async () => {
        await expect(main.locator('[data-case-scope="project"]')).toBeVisible();
        await expect(page).not.toHaveURL(/scope=unassigned/);
      });

      // Open NotificationBell popover → go to full Notifications page
      const bell = page.locator('.supAccountBar .supBellBtn');
      await interact(bell, page, info, 's3-10a-bell-open', async () => {
        await expect(page.locator('#sup-notif-popover')).toBeVisible();
      });
      await interact(page.locator('#sup-notif-popover').getByRole('link', {name: /Xem tất cả thông báo/}), page, info, 's3-10a-inbox-full', async () => {
        await expect(page).toHaveURL(/\/notifications$/);
        await expect(main.getByRole('heading', {name: 'Thông báo'})).toBeVisible();
      });
      const readFilter = main.getByRole('button', {name: /Đã đọc \(\d+\)/});
      if (await readFilter.count()) {
        await interact(readFilter, page, info, 's3-10a-inbox-read-filter', async () => {
          await expect(readFilter).toHaveAttribute('aria-pressed', 'true');
        });
      }
      expect(errors).toEqual([]);
    });

    test('11B · Một màn Tuyến hai tab giữ đoạn đang chọn qua đổi tab, F5 và link cũ /coverage · Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      await page.goto(`/#/${coverageProject}/geometry`);
      const main = page.locator('main');
      await expect(main.getByRole('heading', {name: /Tuyến & Phạm vi bảo hành/})).toBeVisible();
      const segBtn = main.getByRole('button', {name: /Chọn đoạn \d+ trên thước/}).first();
      await interact(segBtn, page, info, 's3-11b-select-segment', async () => {
        await expect(segBtn).toHaveAttribute('aria-pressed', 'true');
        await expect(page).toHaveURL(/segment=/);
      });

      await interact(main.getByRole('tab', {name: 'Phạm vi bảo hành'}), page, info, 's3-11b-tab-coverage', async () => {
        await expect(page).toHaveURL(/tab=coverage/);
        await expect(main.locator('.coverageSelectedBanner')).toBeVisible();
        await expect(main.getByText(/Mốc Km/).first()).toBeVisible();
      });

      // F5 keeps coverage tab + selected segment
      await page.reload();
      await expect(main.getByRole('tab', {name: 'Phạm vi bảo hành'})).toHaveAttribute('aria-selected', 'true');
      await expect(main.locator('.coverageSelectedBanner')).toBeVisible();
      await checkDom(page, info, 's3-11b-f5-preserved');

      // Switch back to Bản đồ → segment stays selected
      await interact(main.getByRole('tab', {name: 'Bản đồ'}), page, info, 's3-11b-back-map', async () => {
        await expect(main.getByRole('button', {name: /Chọn đoạn \d+ trên thước/}).first()).toHaveAttribute('aria-pressed', 'true');
      });

      // Legacy /coverage URL opens unified Tuyến on Phạm vi bảo hành tab
      await page.goto(`/#/${coverageProject}/coverage`);
      await expect(main.getByRole('tab', {name: 'Phạm vi bảo hành'})).toHaveAttribute('aria-selected', 'true');
      await checkDom(page, info, 's3-11b-legacy-coverage-url');
      expect(errors).toEqual([]);
    });

    test('12B+A · Khảo sát ưu tiên Chờ bổ sung & gần hạn, 1 lối vào và hạn hiện 1 lần · mock + Docker', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // Real Docker detail: verify due date appears once
      await page.goto(`/#/${flight.project}/surveys/${flight.task}`);
      const main = page.locator('main');
      await expect(main.getByTestId('task-due-once')).toBeVisible();
      await expect(main.locator('dt').filter({hasText: 'Hạn hoàn thành'})).toHaveCount(0);
      await checkDom(page, info, 's3-12b-detail-docker');

      // Controlled mock for priority sorting (Chờ bổ sung first, then near-due, then no-due) & single entry link
      const nearDue = new Date(Date.now() + 12 * 3600_000).toISOString();
      await page.route(url => /\/survey-tasks\/(11111111|22222222|33333333)-.*\/datasets$/.test(url.pathname), async route => {
        await route.fulfill({status: 200, json: {items: []}});
      });
      await page.route(url => url.pathname.endsWith(`/projects/${calendarProject}/survey-tasks`), async route => {
        await route.fulfill({
          status: 200,
          json: {
            items: [
              {id: '11111111-0000-4000-8000-000000000001', projectId: calendarProject, surveyType: 'PERIODIC', status: 'ASSIGNED'},
              {id: '22222222-0000-4000-8000-000000000002', projectId: calendarProject, surveyType: 'AD_HOC', status: 'ASSIGNED', dueAt: nearDue},
              {id: '33333333-0000-4000-8000-000000000003', projectId: calendarProject, surveyType: 'BASELINE', status: 'NEEDS_SUPPLEMENT', dueAt: nearDue},
            ],
          },
        });
      });
      await page.goto(`/#/${calendarProject}/surveys`);
      const cards = main.locator('.rgMediaCard');
      await expect(cards).toHaveCount(3);
      // First card must be NEEDS_SUPPLEMENT (#3333), second near-due (#2222), third no-due (#1111)
      await expect(cards.nth(0)).toContainText('#3333');
      await expect(cards.nth(1)).toContainText('#2222');
      await expect(cards.nth(2)).toContainText('Chưa có hạn nộp');
      // Strictly 1 anchor link per card
      await expect(cards.nth(0).locator('a')).toHaveCount(1);
      await checkDom(page, info, 's3-12b-priority-order-mock');
      expect(errors).toEqual([]);
    });

    test('13B+A · Sửa chữa gom 3 nhóm, 1 lối vào, không gộp ngoại lệ vào Đã hoàn tất · Docker + mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // Real Docker list & detail
      await page.goto(`/#/${flight.project}/repairs`);
      const main = page.locator('main');
      await expect(main.getByRole('group', {name: 'Nhóm hồ sơ sửa chữa'})).toBeVisible();
      const firstRow = main.locator('tbody tr').first();
      await expect(firstRow.locator('a')).toHaveCount(1);
      await checkDom(page, info, 's3-13b-list-docker');

      await interact(main.locator(`tbody a[href="#/${flight.project}/repairs/${repairs.packageId}/${repairs.item}"]`), page, info, 's3-13b-detail-docker', async () => {
        await expect(main.locator('.repairNextStepBanner')).toBeVisible();
      });

      // Mock to verify CorrectionRequired & InProgress & Cancelled are NEVER in Đã hoàn tất
      await page.route(url => url.pathname.endsWith(`/projects/${calendarProject}/repair-packages`), async route => {
        await route.fulfill({status: 200, json: {items: [{id: 'pack-1'}]}});
      });
      await page.route(url => url.pathname.endsWith(`/projects/${calendarProject}/repair-packages/pack-1/items`), async route => {
        await route.fulfill({
          status: 200,
          json: {
            items: [
              {id: 'r-1', mode: 'Normal', state: 'ReadyToAssign', version: '1', projectId: calendarProject, defectId: 'd-1', defectTypeCode: 'POTHOLE', stationLabel: 'Km 1+200'},
              {id: 'r-2', mode: 'Normal', state: 'InProgress', version: '1', projectId: calendarProject, defectId: 'd-2', defectTypeCode: 'CRACK', stationLabel: 'Km 2+100'},
              {id: 'r-3', mode: 'Normal', state: 'CorrectionRequired', version: '1', projectId: calendarProject, defectId: 'd-3', repairPlan: 'Chỉnh hồ sơ vá ổ gà'},
              {id: 'r-4', mode: 'Normal', state: 'Confirmed', version: '1', projectId: calendarProject, defectId: 'd-4', repairPlan: 'Hoàn tất vá mặt đường'},
              {id: 'r-5', mode: 'Normal', state: 'Cancelled', version: '1', projectId: calendarProject, defectId: 'd-5', repairPlan: 'Hạng mục đã hủy'},
            ],
          },
        });
      });
      await page.goto(`/#/${calendarProject}/repairs`);
      const groups = main.getByRole('group', {name: 'Nhóm hồ sơ sửa chữa'});
      await expect(groups.getByRole('button', {name: 'Chờ phân công (1)'})).toBeVisible();
      await expect(groups.getByRole('button', {name: 'Cần kiểm tra (2)'})).toBeVisible();
      await expect(groups.getByRole('button', {name: 'Đã hoàn tất (1)'})).toBeVisible();
      await expect(groups.getByRole('button', {name: 'Đã hủy (1)'})).toBeVisible();
      await interact(groups.getByRole('button', {name: 'Đã hoàn tất (1)'}), page, info, 's3-13b-completed-only-mock', async () => {
        await expect(main.locator('tbody tr')).toHaveCount(1);
        await expect(main.locator('tbody tr').first()).toContainText('Hoàn tất vá mặt đường');
      });
      expect(errors).toEqual([]);
    });

    test('14B · Video AI mở thẳng lượt cuối sau phân trang, giữ ID chỉ định, đổi lượt cô lập nguồn & Back về nhiệm vụ · mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);
      const mockTask = 'eeeeeeee-1111-4111-8111-111111111111';
      const mockDataset = 'ffffffff-1111-4111-8111-111111111111';
      const run1 = {workId: '99999999-1111-4111-8111-111111111111', jobId: 'job-1', currentAttemptId: 'att-1', sourceVideoFileId: 'vid-1', state: 'Ingested'};
      // Deliberately give run2 a lexicographically SMALLER UUID to prove latest is last row (not max UUID!)
      const run2 = {workId: '11111111-2222-4222-8222-222222222222', jobId: 'job-2', currentAttemptId: 'att-2', sourceVideoFileId: 'vid-2', state: 'Ingested'};

      await page.route(url => url.pathname === `/api/v1/datasets/${mockDataset}`, route =>
        route.fulfill({status: 200, json: {projectId: calendarProject, surveyTaskId: mockTask}}));
      await page.route(url => url.pathname === `/api/v1/datasets/${mockDataset}/coverage`, route =>
        route.fulfill({status: 200, json: {methodVersion: '1', items: []}}));
      await page.route(url => url.pathname === `/api/v1/projects/${calendarProject}/ai-videos`, route => {
        const offset = Number(new URL(route.request().url()).searchParams.get('offset') ?? '0');
        if (offset === 0) return route.fulfill({status: 200, json: {items: [run1], hasMore: true}});
        return route.fulfill({status: 200, json: {items: [run2], hasMore: false}});
      });
      await page.route(url => url.pathname.endsWith('/preview'), route => {
        const vid = route.request().url().includes('vid-2') ? 'vid-2' : 'vid-1';
        return route.fulfill({status: 200, json: {sourceVideoFileId: vid, status: 'READY', contentPath: `/api/v1/files/${vid}/preview/content`}});
      });
      await page.route(url => url.pathname.includes('/processing-jobs/'), route => {
        const isTwo = route.request().url().includes('job-2');
        return route.fulfill({status: 200, json: {id: isTwo ? 'job-2' : 'job-1', jobType: 'AI_ANALYSIS', status: 'SUCCEEDED', attemptNumber: isTwo ? 2 : 1}});
      });
      await page.route(url => url.pathname.endsWith('/telemetry'), route => {
        const isTwo = route.request().url().includes(run2.workId);
        return route.fulfill({
          status: 200,
          json: {
            workId: isTwo ? run2.workId : run1.workId,
            attemptId: isTwo ? 'att-2' : 'att-1',
            sourceVideoFileId: isTwo ? 'vid-2' : 'vid-1',
            positionMeaning: 'DRONE_REFERENCE_NOT_GROUND_LOCATION',
            measuredTelemetryStatus: 'PAIRED_SRT',
            intervals: [{startMs: 0, endMs: 10000, latitude: isTwo ? 10.822222 : 10.711111, longitude: isTwo ? 106.722222 : 106.611111}],
          },
        });
      });
      await page.route(url => url.pathname.includes('/detections'), route => {
        const isTwo = route.request().url().includes('job-2');
        return route.fulfill({
          status: 200,
          json: {
            jobId: isTwo ? 'job-2' : 'job-1',
            attemptId: isTwo ? 'att-2' : 'att-1',
            items: [{detectionId: isTwo ? 'det-2' : 'det-1', typeCode: isTwo ? 'CRACK' : 'POTHOLE', timestampMs: 1500, confidence: 0.92}],
            hasMore: false,
          },
        });
      });
      await page.route(url => url.pathname.includes('/ai-candidates/'), route => {
        const isTwo = route.request().url().includes('det-2');
        return route.fulfill({
          status: 200,
          json: {
            detectionId: isTwo ? 'det-2' : 'det-1',
            frameFileId: isTwo ? 'frm-2' : 'frm-1',
            projectId: calendarProject,
            jobId: isTwo ? 'job-2' : 'job-1',
            runId: isTwo ? run2.workId : run1.workId,
            attemptId: isTwo ? 'att-2' : 'att-1',
            sourceVideoFileId: isTwo ? 'vid-2' : 'vid-1',
            typeCode: isTwo ? 'CRACK' : 'POTHOLE',
            timestampMs: 1500,
            confidence: 0.92,
          },
        });
      });
      await page.route(url => /\/api\/v1\/files\/frm-[12]\/content$/.test(url.pathname), route =>
        route.fulfill({path: 'public/media/frame2.jpg', contentType: 'image/jpeg'}));
      await page.route(url => /\/api\/v1\/files\/vid-[12]\/preview\/content$/.test(url.pathname), route =>
        route.fulfill({status: 200, contentType: 'video/mp4', body: Buffer.alloc(0)}));

      // 1) Opening dataset without workId auto-selects LAST row (run2, #1111) across paginated pages
      await page.goto(`/#/${calendarProject}/dataset/${mockDataset}`);
      const main = page.locator('main');
      await expect(main.locator(`[data-active-work="${run2.workId}"]`)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(run2.workId));
      await expect(main.getByTestId('detection-gps')).toContainText('10.822222, 106.722222');
      await expect(main.getByRole('link', {name: 'Về nhiệm vụ khảo sát'})).toHaveAttribute('href', `#/${calendarProject}/surveys/${mockTask}`);
      await checkDom(page, info, 's3-14b-latest-run-mock');

      // 2) Switching run in selector updates URL & isolates detection + GPS to run1 (#9999)
      const picker = main.getByLabel('Chọn lượt phân tích video');
      await picker.selectOption(run1.workId);
      await expect(main.locator(`[data-active-work="${run1.workId}"]`)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(run1.workId));
      await expect(main.getByTestId('detection-gps')).toContainText('10.711111, 106.611111');
      await checkDom(page, info, 's3-14b-switched-run-mock');

      // 3) Opening direct link with explicit run1 workId keeps run1 (does NOT overwrite to run2)
      await page.goto(`/#/${calendarProject}/dataset/${mockDataset}/${run1.workId}`);
      await expect(main.locator(`[data-active-work="${run1.workId}"]`)).toBeVisible();
      await expect(main.getByTestId('detection-gps')).toContainText('10.711111, 106.611111');
      expect(errors).toEqual([]);
    });

    test('15B · Kiểm định AI tách Kết quả kiểm định & Nhật ký kỹ thuật, ẩn kỹ thuật khi chỉ đọc · Docker + mock', async ({page}, info) => {
      await openSupervisor(page);
      const errors = observeUnexpectedErrors(page);

      // Docker Supervisor (has capabilities): switch between Kết quả kiểm định & Nhật ký kỹ thuật
      await page.goto(`/#/${calendarProject}/ai-models`);
      const main = page.locator('main');
      await expect(main.getByRole('tab', {name: /Kết quả kiểm định/})).toHaveAttribute('aria-selected', 'true');
      // Never show raw endpoint / create-run invitation
      await expect(main.getByText(/POST \/validation-runs/)).toHaveCount(0);
      await checkDom(page, info, 's3-15b-results-docker');

      await interact(main.getByRole('tab', {name: /Nhật ký kỹ thuật/}), page, info, 's3-15b-technical-docker', async () => {
        await expect(page).toHaveURL(/tab=technical/);
        await expect(main.getByRole('heading', {name: /Chỉ số kỹ thuật kiểm định/})).toBeVisible();
      });

      // Read-only mock: verify read-only users see summary, no create prompt, and technical metrics gated
      await page.route('**/api/preview-config', route => route.fulfill({status: 200, json: {environment: 'docker', capabilities: {}}}));
      await page.route(url => url.pathname.endsWith('/reports/items'), route => route.fulfill({
        status: 200,
        json: {
          items: [{id: 'val-1', metric: 'validationMetrics', type: 'ValidationRun', version: '1', mae: 0.42, rmse: 0.55, bias: 0.12, unit: 'cm', used: 18, excluded: 2, measurementType: 'DEPTH'}],
          availability: {availability: 'AVAILABLE', reasonCodes: []},
        },
      }));
      await page.goto(`/#/${calendarProject}/ai-models`);
      await page.reload();
      await expect(main.getByText(/Đo cao hơn thực tế khoảng 0.12 cm/)).toBeVisible();
      await expect(main.getByText(/POST \/validation-runs/)).toHaveCount(0);
      await checkDom(page, info, 's3-15b-readonly-results-mock');

      await interact(main.getByRole('tab', {name: /Nhật ký kỹ thuật/}), page, info, 's3-15b-readonly-technical-mock', async () => {
        await expect(main.getByText(/Phiên chỉ đọc chỉ xem được phần tóm tắt kết quả kiểm định/)).toBeVisible();
      });
      expect(errors).toEqual([]);
    });
  });
}
