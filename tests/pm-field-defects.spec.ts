import {expect, test} from '@playwright/test';
import {assertPmDomQuality} from './fixtures/pm-dom-audit';
import {mockPmSession} from './fixtures/pm-session';

const PROJECT = '8a07fd58-089e-46c9-8c96-ef6d07bf3c33';
const TASK_ID = '22000000-0000-4000-8000-000000000001';
const CREATED_TASK_ID = '22000000-0000-4000-8000-000000000002';
const DEFECT_ID = '22000000-0000-4000-8000-000000000011';
const ROUTE_VERSION_ID = '22000000-0000-4000-8000-000000000012';
const SEGMENT_SET_ID = '22000000-0000-4000-8000-000000000013';
const SEGMENT_ID = '22000000-0000-4000-8000-000000000014';
const CREW_A = '22000000-0000-4000-8000-000000000021';
const CREW_B = '22000000-0000-4000-8000-000000000022';
const SUBMISSION_ID = '22000000-0000-4000-8000-000000000031';
const IMPACT_ID = '22000000-0000-4000-8000-000000000041';
const FILE_ID = '22000000-0000-4000-8000-000000000051';
const SOURCE_EVIDENCE_ID = '22000000-0000-4000-8000-000000000052';
const SOURCE_REPORT_ID = '22000000-0000-4000-8000-000000000061';
const DECISION_ID = '22000000-0000-4000-8000-000000000071';
const NEW_DECISION_ID = '22000000-0000-4000-8000-000000000072';
const PUBLIC_ID = '22000000-0000-4000-8000-000000000081';
const CHECKSUM = 'a'.repeat(64);
const ROOT = `/api/v1/projects/${PROJECT}`;

const VIEWPORTS = [
  {name: '1920x1080', width: 1920, height: 1080},
  {name: '1280x800', width: 1280, height: 800},
] as const;

for (const vp of VIEWPORTS) {
  test.describe(`PM Hiện trường & Khiếm khuyết · ${vp.name} · API mô phỏng`, () => {
    test.use({viewport: {width: vp.width, height: vp.height}});

    test('Tạo nhiệm vụ hiện trường trên PmFieldListPage & kiểm tra chế độ chỉ đọc', async ({page}) => {
      await mockPmSession(page, PROJECT, {manageFieldTasks: true});
      const tasks: Array<Record<string, unknown>> = [
        {
          id: TASK_ID,
          projectId: PROJECT,
          defectId: DEFECT_ID,
          taskCode: 'FIELD-001A',
          purpose: 'PreMeasurement',
          mode: 'MEASURE_ONLY',
          status: 'InProgress',
          assignedToUserId: CREW_A,
          dueAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
          version: 'AAAAAAAAAAA=',
        },
      ];
      let createCalls = 0;

      await page.route(`**${ROOT}/field-inspection-tasks?*`, route =>
        route.fulfill({json: {items: tasks, nextCursor: null}}),
      );
      await page.route(`**${ROOT}/field-inspection-tasks`, async route => {
        if (route.request().method() === 'GET') {
          return route.fulfill({json: {items: tasks, nextCursor: null}});
        }
        createCalls += 1;
        const headers = route.request().headers();
        expect(headers['x-csrf-token']).toBe('fixture-csrf');
        expect(headers['idempotency-key']).toBeTruthy();
        expect(headers['if-match']).toBeUndefined();
        const body = route.request().postDataJSON();
        expect(body).toMatchObject({
          defectId: DEFECT_ID,
          defectVersion: 'BBBBBBBBBBB=',
          sourceKind: 'REPORTER',
          routeVersionId: ROUTE_VERSION_ID,
          segmentSetId: SEGMENT_SET_ID,
          purpose: 'PRE_MEASUREMENT',
          requiredMeasurementType: 1,
          assignedToUserId: CREW_A,
        });
        const created = {
          id: CREATED_TASK_ID,
          projectId: PROJECT,
          defectId: DEFECT_ID,
          taskCode: 'FIELD-NEW1',
          purpose: 'PreMeasurement',
          mode: 'MEASURE_ONLY',
          status: 'NewAssigned',
          assignedToUserId: CREW_A,
          dueAt: body.dueAt,
          version: 'AAAAAAAAAAE=',
        };
        tasks.unshift(created);
        await route.fulfill({status: 201, json: created});
      });

      await page.route(`**${ROOT}/defects?*`, route =>
        route.fulfill({
          json: {
            items: [
              {
                id: DEFECT_ID,
                projectId: PROJECT,
                defectTypeCode: 'POTHOLE',
                severity: 'HIGH',
                status: 'OPEN',
                roadSectionVersionId: ROUTE_VERSION_ID,
                version: 'BBBBBBBBBBB=',
              },
            ],
            nextCursor: null,
          },
        }),
      );
      await page.route(`**${ROOT}/members?*`, route =>
        route.fulfill({
          json: {
            items: [
              {
                membershipId: '22000000-0000-4000-8000-000000000091',
                userId: CREW_A,
                displayName: 'Đội hiện trường số 1',
                role: 'CREW',
                status: 'ACTIVE',
              },
            ],
            nextCursor: null,
          },
        }),
      );
      await page.route(`**${ROOT}/geometry-package`, route =>
        route.fulfill({
          json: {
            projectId: PROJECT,
            route: {routeVersionId: ROUTE_VERSION_ID, isCurrent: true},
            segmentSet: {id: SEGMENT_SET_ID, status: 'PUBLISHED', segments: []},
          },
        }),
      );

      await page.goto(`/#/pm/projects/${PROJECT}/field`);
      await expect(page.locator('.pmFieldList')).toHaveAttribute('data-route-ready', 'true');
      await assertPmDomQuality(page);

      await page.getByRole('button', {name: 'Tạo nhiệm vụ mới'}).click();
      const createRegion = page.getByRole('region', {name: 'Tạo nhiệm vụ đo đạc hiện trường'});
      await expect(createRegion).toBeVisible();
      await createRegion.getByLabel('Khiếm khuyết cần đo đạc').selectOption(DEFECT_ID);
      await createRegion.getByLabel('Đội hiện trường phụ trách').selectOption(CREW_A);
      await assertPmDomQuality(page);

      await createRegion.getByRole('button', {name: 'Tạo nhiệm vụ', exact: true}).click();
      await expect(page.getByText('Đã tạo nhiệm vụ đo đạc hiện trường mới.')).toBeVisible();
      await expect(page.getByRole('button', {name: 'Sao chép mã nhiệm vụ FIELD-NEW1'}).first()).toBeVisible();
      expect(createCalls).toBe(1);
      await assertPmDomQuality(page);
    });

    test('Điều hành chi tiết nhiệm vụ hiện trường (6 thao tác + xung đột 412 + chỉ đọc)', async ({page}) => {
      await mockPmSession(page, PROJECT, {manageFieldTasks: true});
      let version = 'AAAAAAAAAAA=';
      let status = 'Submitted';
      let assignCalls = 0;
      const calledEndpoints: string[] = [];

      const taskUrl = `${ROOT}/field-inspection-tasks/${TASK_ID}`;
      await page.route(`**${taskUrl}`, route =>
        route.fulfill({
          json: {
            id: TASK_ID,
            projectId: PROJECT,
            defectId: DEFECT_ID,
            taskCode: 'FIELD-ACT1',
            purpose: 'PreMeasurement',
            mode: 'MEASURE_ONLY',
            status,
            assignmentId: '22000000-0000-4000-8000-000000000099',
            assignedToUserId: CREW_A,
            latestSubmissionId: SUBMISSION_ID,
            routeVersionId: ROUTE_VERSION_ID,
            segmentSetId: SEGMENT_SET_ID,
            dueAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
            version,
          },
        }),
      );
      await page.route(`**${taskUrl}/geometry`, route =>
        route.fulfill({json: {taskId: TASK_ID, projectId: PROJECT, segments: []}}),
      );
      await page.route(`**${ROOT}/members?*`, route =>
        route.fulfill({
          json: {
            items: [
              {
                membershipId: '22000000-0000-4000-8000-000000000091',
                userId: CREW_A,
                displayName: 'Đội hiện trường số 1',
                role: 'CREW',
                status: 'ACTIVE',
              },
              {
                membershipId: '22000000-0000-4000-8000-000000000092',
                userId: CREW_B,
                displayName: 'Đội hiện trường số 2',
                role: 'CREW',
                status: 'ACTIVE',
              },
            ],
            nextCursor: null,
          },
        }),
      );

      await page.route(`**${taskUrl}/assign`, async route => {
        assignCalls += 1;
        const h = route.request().headers();
        expect(h['x-csrf-token']).toBe('fixture-csrf');
        expect(h['idempotency-key']).toBeTruthy();
        if (assignCalls === 1) {
          expect(h['if-match']).toBe('"AAAAAAAAAAA="');
          version = 'AAAAAAAAAAE=';
          return route.fulfill({status: 412, json: {code: 'concurrency_conflict'}});
        }
        expect(h['if-match']).toBe('"AAAAAAAAAAE="');
        calledEndpoints.push('assign');
        version = 'AAAAAAAAAAI=';
        await route.fulfill({status: 201, json: {id: TASK_ID, projectId: PROJECT, status, version}});
      });

      await page.route(`**${taskUrl}/reassign`, async route => {
        expect(route.request().headers()['if-match']).toBe(`"${version}"`);
        calledEndpoints.push('reassign');
        version = 'AAAAAAAAAAM=';
        await route.fulfill({status: 201, json: {id: TASK_ID, projectId: PROJECT, status, version}});
      });

      await page.route(`**${taskUrl}/reviews`, async route => {
        expect(route.request().headers()['if-match']).toBe(`"${version}"`);
        expect(route.request().postDataJSON()).toMatchObject({
          submissionId: SUBMISSION_ID,
          decision: 'CONFIRM',
        });
        calledEndpoints.push('reviews');
        version = 'AAAAAAAAAAQ=';
        await route.fulfill({
          status: 201,
          json: {
            id: '22000000-0000-4000-8000-000000000039',
            taskId: TASK_ID,
            submissionId: SUBMISSION_ID,
            decision: 'CONFIRM',
            receiptActivation: 'NOT_APPLICABLE',
          },
        });
      });

      await page.route(`**${taskUrl}/location-impact-decisions`, async route => {
        expect(route.request().headers()['if-match']).toBe(`"${version}"`);
        expect(route.request().postDataJSON()).toMatchObject({
          impactId: IMPACT_ID,
          action: 'VERIFY',
        });
        calledEndpoints.push('location-impact-decisions');
        version = 'AAAAAAAAAAU=';
        await route.fulfill({
          status: 201,
          json: {
            id: '22000000-0000-4000-8000-000000000049',
            impactId: IMPACT_ID,
            taskId: TASK_ID,
            action: 'VERIFY',
            executionStatus: 'APPLIED',
            facts: {},
          },
        });
      });

      await page.route(`**${taskUrl}/evidence-reuse`, async route => {
        expect(route.request().headers()['if-match']).toBe(`"${version}"`);
        expect(route.request().postDataJSON()).toMatchObject({
          fileId: FILE_ID,
          sourceEvidenceId: SOURCE_EVIDENCE_ID,
          sourceKind: 'REPORTER',
          expectedChecksum: CHECKSUM,
        });
        calledEndpoints.push('evidence-reuse');
        version = 'AAAAAAAAAAY=';
        await route.fulfill({
          status: 201,
          json: {
            id: '22000000-0000-4000-8000-000000000059',
            taskId: TASK_ID,
            fileId: FILE_ID,
            sourceKind: 'REPORTER',
            fileChecksum: CHECKSUM,
            reason: 'Ảnh phản ánh đủ rõ nét',
            occurredAt: new Date().toISOString(),
          },
        });
      });

      await page.route(`**${taskUrl}/cancel`, async route => {
        expect(route.request().headers()['if-match']).toBe(`"${version}"`);
        calledEndpoints.push('cancel');
        status = 'Cancelled';
        version = 'AAAAAAAAAAc=';
        await route.fulfill({status: 201, json: {id: TASK_ID, projectId: PROJECT, status, version}});
      });

      await page.goto(`/#/pm/projects/${PROJECT}/field/tasks/${TASK_ID}`);
      const actionsRegion = page.getByRole('region', {name: 'Điều hành nhiệm vụ hiện trường'});
      await expect(actionsRegion).toBeVisible();
      await assertPmDomQuality(page);

      // 1. Assign with 412 conflict preserving reason input
      await actionsRegion.getByRole('button', {name: 'Phân công đội'}).click();
      await actionsRegion.getByLabel('Đội phụ trách').selectOption(CREW_B);
      await actionsRegion.getByLabel('Lý do phân công').fill('Điều phối đội gần tuyến nhất.');
      await actionsRegion.getByRole('button', {name: 'Xác nhận phân công'}).click();
      await expect(actionsRegion.getByRole('alert')).toContainText(/vừa thay đổi/);
      await expect(actionsRegion.getByLabel('Lý do phân công')).toHaveValue('Điều phối đội gần tuyến nhất.');
      await actionsRegion.getByRole('button', {name: 'Xác nhận phân công'}).click();
      await expect(actionsRegion.getByRole('status')).toContainText('Đã phân công đội hiện trường');

      // 2. Reassign
      await actionsRegion.getByRole('button', {name: 'Phân công lại'}).click();
      const reassignCrew = actionsRegion.getByLabel('Đội phụ trách');
      await expect(reassignCrew).toBeEnabled();
      if (await reassignCrew.evaluate(el => el.tagName === 'SELECT')) await reassignCrew.selectOption(CREW_A);
      else await reassignCrew.fill(CREW_A);
      await actionsRegion.getByLabel('Lý do phân công lại').fill('Chuyển về đội phụ trách đoạn đầu.');
      await actionsRegion.getByRole('button', {name: 'Xác nhận phân công lại'}).click();
      await expect(actionsRegion.getByRole('status')).toContainText('Đã phân công lại');

      // 3. Review
      await actionsRegion.getByRole('button', {name: 'Duyệt kết quả đo đạc'}).click();
      await actionsRegion.getByLabel('Nhận xét và căn cứ duyệt').fill('Đủ ảnh và số đo đạt yêu cầu.');
      await actionsRegion.getByRole('button', {name: 'Xác nhận duyệt kết quả'}).click();
      await expect(actionsRegion.getByRole('status')).toContainText('Đã ghi nhận kết quả duyệt');

      // 4. Location impact decision
      await actionsRegion.getByRole('button', {name: 'Quyết định tác động vị trí'}).click();
      await actionsRegion.getByLabel('Mã tác động vị trí').fill(IMPACT_ID);
      await actionsRegion.getByLabel('Hướng xử lý').selectOption('VERIFY');
      await actionsRegion.getByLabel('Lý do quyết định').fill('Cần xác minh lại vị trí sau cập nhật tuyến.');
      await actionsRegion.getByRole('button', {name: 'Áp dụng quyết định vị trí'}).click();
      await expect(actionsRegion.getByRole('status')).toContainText('Đã áp dụng quyết định xử lý tác động vị trí');

      // 5. Evidence reuse
      await actionsRegion.getByRole('button', {name: 'Tái sử dụng minh chứng'}).click();
      await actionsRegion.getByLabel('Mã tệp minh chứng').fill(FILE_ID);
      await actionsRegion.getByLabel('Mã bản ghi minh chứng nguồn').fill(SOURCE_EVIDENCE_ID);
      await actionsRegion.getByLabel('Mã kiểm tra SHA-256').fill(CHECKSUM);
      await actionsRegion.getByLabel('Lý do cho phép tái sử dụng').fill('Ảnh phản ánh rõ ràng vị trí trước đo.');
      await actionsRegion.getByRole('button', {name: 'Xác nhận tái sử dụng minh chứng'}).click();
      await expect(actionsRegion.getByRole('status')).toContainText('Đã cấp phép tái sử dụng minh chứng');

      // 6. Cancel
      await actionsRegion.getByRole('button', {name: 'Hủy nhiệm vụ'}).click();
      await actionsRegion.getByLabel('Lý do hủy nhiệm vụ').fill('Hạng mục đã được gộp sang đợt khác.');
      await actionsRegion.getByRole('button', {name: 'Xác nhận hủy nhiệm vụ'}).click();
      await expect(actionsRegion.getByRole('status')).toContainText('Đã hủy nhiệm vụ hiện trường');

      expect(calledEndpoints).toEqual([
        'assign',
        'reassign',
        'reviews',
        'location-impact-decisions',
        'evidence-reuse',
        'cancel',
      ]);
      await assertPmDomQuality(page);
    });

    test('Khiếm khuyết & Ứng viên nguồn (2 tab, đánh giá + 412, xác minh, công bố/thu hồi, quyết định ứng viên)', async ({page}) => {
      await mockPmSession(page, PROJECT, {manageDefectsAndCandidates: true});
      let defectVersion = 'AAAAAAAAAAA=';
      let defectStatus = 'OPEN';
      let defectSeverity = 'MEDIUM';
      let assessCalls = 0;
      const calledWrites: string[] = [];

      const defectRow = () => ({
        id: DEFECT_ID,
        projectId: PROJECT,
        roadSectionVersionId: ROUTE_VERSION_ID,
        segmentId: SEGMENT_ID,
        defectTypeCode: 'POTHOLE',
        causeCategoryCode: 'TRAFFIC_LOAD',
        severity: defectSeverity,
        status: defectStatus,
        version: defectVersion,
      });

      await page.route(`**${ROOT}/defects?*`, route =>
        route.fulfill({json: {items: [defectRow()], nextCursor: null}}),
      );
      await page.route(`**${ROOT}/defects/${DEFECT_ID}`, route =>
        route.fulfill({json: defectRow()}),
      );
      await page.route(`**${ROOT}/defects/${DEFECT_ID}/sources?*`, route =>
        route.fulfill({
          json: {
            defectId: DEFECT_ID,
            location: {status: 'VERIFIED', srid: 4326},
            items: [
              {
                sourceKind: 'REPORT',
                sourceId: SOURCE_REPORT_ID,
                description: 'Ổ gà sâu tại làn xe phải gần cầu vượt',
                receivedAt: '2026-12-06T03:00:00Z',
                evidence: [
                  {
                    kind: 'REPORT_PHOTO',
                    evidenceId: SOURCE_EVIDENCE_ID,
                    fileId: FILE_ID,
                    capturedAt: '2026-12-06T02:55:00Z',
                  },
                ],
              },
            ],
            measurementEvidence: [],
            nextCursor: null,
          },
        }),
      );

      await page.route(`**${ROOT}/defects/${DEFECT_ID}/assessments`, async route => {
        assessCalls += 1;
        const h = route.request().headers();
        expect(h['x-csrf-token']).toBe('fixture-csrf');
        expect(h['idempotency-key']).toBeTruthy();
        if (assessCalls === 1) {
          expect(h['if-match']).toBe('"AAAAAAAAAAA="');
          defectVersion = 'AAAAAAAAAAE=';
          return route.fulfill({status: 412, json: {code: 'concurrency_conflict'}});
        }
        expect(h['if-match']).toBe('"AAAAAAAAAAE="');
        calledWrites.push('assessments');
        defectSeverity = 'HIGH';
        defectVersion = 'AAAAAAAAAAI=';
        await route.fulfill({json: defectRow()});
      });

      await page.route(`**${ROOT}/defects/${DEFECT_ID}/verification-decisions`, async route => {
        expect(route.request().headers()['if-match']).toBe(`"${defectVersion}"`);
        expect(route.request().postDataJSON()).toMatchObject({
          decision: 'CONFIRM',
          verificationMethod: 'EXISTING_EVIDENCE',
          evidenceIds: [SOURCE_EVIDENCE_ID],
        });
        calledWrites.push('verification-decisions');
        defectStatus = 'VERIFIED';
        defectVersion = 'AAAAAAAAAAM=';
        await route.fulfill({json: defectRow()});
      });

      await page.route(`**${ROOT}/defects/${DEFECT_ID}/publications`, async route => {
        expect(route.request().headers()['idempotency-key']).toBeTruthy();
        calledWrites.push('publications');
        await route.fulfill({
          status: 201,
          json: {
            publicId: PUBLIC_ID,
            damageCategory: 'POTHOLE',
            publicStatus: 'PUBLISHED',
            publishedAt: '2026-12-07T08:00:00Z',
          },
        });
      });

      await page.route(`**${ROOT}/publications/${PUBLIC_ID}/withdraw`, async route => {
        expect(route.request().headers()['idempotency-key']).toBeTruthy();
        calledWrites.push('withdraw');
        await route.fulfill({
          json: {
            publicId: PUBLIC_ID,
            damageCategory: 'POTHOLE',
            publicStatus: 'WITHDRAWN',
            publishedAt: '2026-12-07T08:05:00Z',
          },
        });
      });

      await page.route(`**${ROOT}/candidates?*`, route =>
        route.fulfill({
          json: {
            source: {kind: 'REPORT', id: SOURCE_REPORT_ID, version: 'SRC-V1'},
            geometryVersion: 'GEO-V1',
            algorithmVersion: 'ALG-1',
            matchingLocationStatus: 'VERIFIED',
            items: [
              {
                defectId: DEFECT_ID,
                version: defectVersion,
                segmentId: SEGMENT_ID,
                priorityGroup: 1,
                distanceMeters: 4.5,
                accuracyMeters: 2.0,
                reasonCodes: ['SOURCE_NOT_EXTERNALLY_VERIFIED'],
                evidenceRefs: [SOURCE_EVIDENCE_ID],
                historySummary: {sourceLinkCount: 2},
              },
            ],
            nextCursor: null,
          },
        }),
      );

      await page.route(`**${ROOT}/candidate-decisions?*`, route =>
        route.fulfill({
          json: {
            status: 'DECIDED',
            sourceKind: 'REPORT',
            sourceId: SOURCE_REPORT_ID,
            decisionId: DECISION_ID,
            decision: 'KEEP_NEW',
            defectId: DEFECT_ID,
            reason: 'Quyết định ban đầu từ phản ánh.',
            decidedAt: '2026-12-06T05:00:00Z',
            version: 'CCCCCCCCCCC=',
          },
        }),
      );

      await page.route(`**${ROOT}/candidate-decisions/${DECISION_ID}`, route =>
        route.fulfill({
          json: {
            id: DECISION_ID,
            sourceKind: 'REPORT',
            sourceId: SOURCE_REPORT_ID,
            decision: 'KEEP_NEW',
            defectId: DEFECT_ID,
            version: 'CCCCCCCCCCC=',
            supersedesDecisionId: null,
          },
        }),
      );

      await page.route(`**${ROOT}/candidate-decisions/${NEW_DECISION_ID}`, route =>
        route.fulfill({
          json: {
            id: NEW_DECISION_ID,
            sourceKind: 'REPORT',
            sourceId: SOURCE_REPORT_ID,
            decision: 'LINK_EXISTING',
            defectId: DEFECT_ID,
            version: 'CCCCCCCCCCE=',
            supersedesDecisionId: DECISION_ID,
          },
        }),
      );

      await page.route(`**${ROOT}/candidate-decisions`, async route => {
        if (route.request().method() !== 'POST') return route.fallback();
        const h = route.request().headers();
        expect(h['x-csrf-token']).toBe('fixture-csrf');
        expect(h['idempotency-key']).toBeTruthy();
        expect(route.request().postDataJSON()).toMatchObject({
          sourceKind: 'REPORT',
          sourceId: SOURCE_REPORT_ID,
          sourceVersion: 'SRC-V1',
          geometryVersion: 'GEO-V1',
          decision: 'LINK_EXISTING',
          targetDefectId: DEFECT_ID,
          targetVersion: defectVersion,
        });
        calledWrites.push('candidate-decisions');
        await route.fulfill({
          status: 201,
          json: {
            id: NEW_DECISION_ID,
            sourceKind: 'REPORT',
            sourceId: SOURCE_REPORT_ID,
            decision: 'LINK_EXISTING',
            defectId: DEFECT_ID,
            version: 'CCCCCCCCCCE=',
            supersedesDecisionId: DECISION_ID,
          },
        });
      });

      await page.goto(`/#/pm/projects/${PROJECT}/defects`);
      const screen = page.locator('.pmDefectsPage');
      await expect(screen).toHaveAttribute('data-route-ready', 'true');
      await assertPmDomQuality(page);

      // Select defect row
      await screen.getByRole('button', {name: 'Chi tiết'}).click();
      const detail = screen.getByRole('region', {name: 'Chi tiết khiếm khuyết'});
      await expect(detail).toBeVisible();
      await expect(detail.getByText('Ổ gà sâu tại làn xe phải gần cầu vượt')).toBeVisible();
      await assertPmDomQuality(page);

      // Assess with 412 conflict preserving inputs
      await detail.getByRole('button', {name: 'Đánh giá khiếm khuyết'}).click();
      await detail.getByLabel('Mức độ nghiêm trọng').selectOption('HIGH');
      await detail.getByLabel('Lý do đánh giá').fill('Mức độ sâu ảnh hưởng trực tiếp an toàn xe máy.');
      await detail.getByRole('button', {name: 'Lưu đánh giá'}).click();
      await expect(detail.getByRole('alert')).toContainText(/vừa thay đổi/);
      await expect(detail.getByLabel('Lý do đánh giá')).toHaveValue('Mức độ sâu ảnh hưởng trực tiếp an toàn xe máy.');
      await detail.getByRole('button', {name: 'Lưu đánh giá'}).click();
      await expect(detail.getByRole('status').filter({hasText: 'Đã lưu đánh giá khiếm khuyết.'})).toBeVisible();

      // Verify
      await detail.getByRole('button', {name: 'Quyết định xác minh'}).click();
      await detail.locator('.pmDefectEvidenceChip input[type="checkbox"]').first().check();
      await detail.getByLabel('Lý do quyết định xác minh').fill('Ảnh hiện trường rõ ràng và trùng khớp vị trí.');
      await detail.getByRole('button', {name: 'Xác nhận quyết định'}).click();
      await expect(detail.getByRole('status').filter({hasText: 'Đã ghi nhận quyết định xác minh'})).toBeVisible();

      // Publish & Withdraw
      await detail.getByRole('button', {name: 'Công bố khiếm khuyết'}).click();
      await detail.getByRole('button', {name: 'Xác nhận công bố'}).click();
      await expect(detail.getByText('Đang công bố')).toBeVisible();

      await detail.getByRole('button', {name: 'Thu hồi công bố'}).click();
      await detail.getByRole('button', {name: 'Xác nhận thu hồi công bố'}).click();
      await expect(detail.getByText('Đã thu hồi', {exact: true})).toBeVisible();
      await assertPmDomQuality(page);

      // Switch to Tab 2: Candidates & Candidate Decisions
      await screen.getByRole('tab', {name: 'Ứng viên & Quyết định nguồn'}).click();
      await screen.getByLabel('Mã nguồn cần đối chiếu').fill(SOURCE_REPORT_ID);
      await screen.getByRole('button', {name: 'Tra cứu ứng viên'}).click();
      await expect(screen.getByRole('table', {name: 'Danh sách khiếm khuyết ứng viên'})).toBeVisible();
      await assertPmDomQuality(page);

      await screen.getByRole('button', {name: 'Xem chi tiết quyết định'}).click();
      await expect(screen.getByRole('region', {name: 'Chi tiết quyết định ứng viên'})).toBeVisible();

      await screen.getByRole('button', {name: 'Chọn liên kết'}).click();
      await screen.getByLabel('Lý do quyết định').fill('Trùng vị trí với khiếm khuyết đã xác minh.');
      await screen.getByRole('button', {name: 'Xác nhận quyết định nguồn'}).click();
      await expect(screen.getByRole('status').filter({hasText: 'Đã lưu quyết định cho ứng viên nguồn.'})).toBeVisible();

      expect(calledWrites).toEqual([
        'assessments',
        'verification-decisions',
        'publications',
        'withdraw',
        'candidate-decisions',
      ]);
      await assertPmDomQuality(page);
    });
  });
}
