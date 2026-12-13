# PM Repair Producing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement PM creation of a repair package and proposal of a NORMAL repair item against the existing API contract.

**Architecture:** Keep API adapters in the existing repairs API module, compose forms inside the existing PM repair workspace, and route mutations through `usePmCommand` and `writeJson`. Reuse current PM shared components and styles, then add focused contract and Playwright coverage without changing shared BE code.

**Tech Stack:** React, TypeScript, Vite, existing `request`/`writeJson`, Playwright, current PM shared components and SCSS.

**Spec:** `docs/superpowers/specs/2026-12-07-pm-repair-producing.md`

## Global Constraints

- PM nghiệm thu trên Chrome 1280×800, zoom 100%, device scale 1.
- Chỉ làm Slice 1: tạo package và đề xuất NORMAL.
- Không thêm package/framework, không reset thay đổi sẵn có, không sửa BE.
- Mutation giữ CSRF, Idempotency-Key, If-Match, retry cùng key/body và giữ form khi conflict.
- Không hiển thị UUID, snake_case, HTTP code hoặc lỗi kỹ thuật thô.

---

### Task 1: Repair producing API contract adapters

**Files:**
- Modify: `src/live/Repairs/repairs.api.ts`
- Test: `tests/pm-repair-producing.spec.ts`

**Interfaces:**
- Add typed `RepairPackageCreateInput`, `RepairItemProposeInput`, response types and path helpers. Route both writes through `usePmCommand` and `writeJson`.

- [x] Add DTO types and path helpers for the two POST endpoints.
- [x] Cover body, `Idempotency-Key`, `If-Match`, CSRF bootstrap and response readback in the Playwright fixture.

### Task 2: PM create-package form

**Files:**
- Modify: `src/live/pm/FieldRepairs/repairs/PmRepairWorkspace.tsx`
- Modify: `src/live/pm/FieldRepairs/shared/PmReview.scss`
- Test: `tests/pm-repair-producing.spec.ts`

**Interfaces:**
- Render `CreateRepairPackageForm` from the PM repairs list.
- Accept project id and a selected defect/source scope. Submit through `usePmCommand`, then expose the created package to Task 3.

- [x] Add a create action and a form that wraps at 1280px.
- [x] Validate required defect, version, scope, reason and ordered bounds before sending.
- [x] Read the defect version and route from the project's APIs. Send the published segment set when selected and leave the optional layout unpinned.
- [x] Map success to a readable package summary and preserve list context.
- [x] Check loading, empty, long values, 403 and API failure.

### Task 3: NORMAL item proposal flow

**Files:**
- Modify: `src/live/pm/FieldRepairs/repairs/PmRepairWorkspace.tsx`
- Modify: `src/live/pm/PmWorkspace.tsx` to scope same-tab recovery to the user and project
- Test: `tests/pm-repair-producing.spec.ts`

**Interfaces:**
- Render `ProposeNormalItemForm` within package context.
- Select only `unresolvedMandatoryObligationIds` not already represented by an item, submit with package version, and read the item back.

- [x] Add the NORMAL form with plan, checklist version and reason fields.
- [x] Use `usePmCommand` to prevent duplicate clicks and replay the same request.
- [x] On conflict or F5, refresh through collection GETs and filter out obligations represented by an item. Preserve form text during conflict and block submission until refresh succeeds.
- [x] On success, re-read the list and verify `Chờ duyệt phương án`, item detail and the Supervisor's next step.

### Task 4: Route, persistence and visual regression coverage

**Files:**
- Test: `tests/pm-repair-producing.spec.ts`
- Modify: `tools/supervisor-capabilities.mjs`, `src/live/core/preview.ts`
- Test: `tools/supervisor-server.test.mjs`
- Evidence: `test-results/pm-slice1/`

**Interfaces:**
- Back/F5 returns to the same project and the saved package can be resumed in the same tab.
- Playwright covers the writes using API fixtures. The Docker read-only run uses an authenticated backend.

- [x] Test success, duplicate submit, same-key/body/version retry, conflict form retention and forbidden response.
- [x] Test Back/F5 in list, detail and between the two writes.
- [x] Capture 1280×800 screenshots after form open, submit, conflict/retry and return navigation.
- [x] Check horizontal overflow, text, controls and friendly errors.
- [x] Enable the two repair POST routes in the shared proxy policy and verify PM read-only mode with the action hidden.

### Task 5: Verification and self-review

**Files:**
- No production file unless a finding from Tasks 1–4 requires a focused fix.

- [x] Run the focused Playwright project with Chrome 1280×800.
- [x] Run `npm run build` and inspect the complete output.
- [x] Perform contract/role/version/idempotency and UI/regression/visual self-reviews.
- [x] Record API-real, simulated and unknown evidence in the final report before moving to the next PM slice.
- [x] Verify both successful POSTs from Chrome through the preview proxy, using an eligible test defect in an isolated SQL database. Verify PM 428, SUP 403, ETags, durable item state and Back/F5.
