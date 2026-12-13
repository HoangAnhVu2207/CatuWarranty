import type {Page} from '@playwright/test';

export async function mockPmSession(
  page: Page,
  projectId: string,
  capabilities: Record<string, boolean>,
) {
  const project = {projectId, projectCode: 'QA-PM', name: 'Dự án kiểm thử PM', status: 'ACTIVE'};
  await page.route('**/api/preview-config', route =>
    route.fulfill({json: {environment: 'docker', capabilities}}));
  await page.route('**/api/v1/auth/web/session', route => route.fulfill({json: {
    user: {id: '11111111-1111-4111-8111-111111111111', role: 'PM', displayName: 'PM kiểm thử'},
  }}));
  await page.route('**/api/v1/auth/web/csrf', route =>
    route.fulfill({json: {requestToken: 'fixture-csrf'}}));
  await page.route('**/api/v1/projects?*', route =>
    route.fulfill({json: {items: [project], nextCursor: null}}));
  await page.route('**/api/v1/projects/overviews?*', route => route.fulfill({json: []}));
  await page.route(`**/api/v1/projects/${projectId}/work-package`, route =>
    route.fulfill({json: {...project, roadSections: []}}));
  await page.route('**/api/v1/notifications?*', route =>
    route.fulfill({json: {items: [], nextCursor: null}}));
}
