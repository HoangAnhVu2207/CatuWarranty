import {defineConfig} from '@playwright/test';
import {testProfile} from './tools/test-profile.mjs';

const showDemo = process.env.RG_SHOW_DEMO === '1' || process.env.RG_SHOW === '1';
const standard = ['supervisor.spec.ts', 'login-visual.spec.ts', 'desktop-24inch.spec.ts', 'supervisor-v2.spec.ts'];
const workflow = [
  ...((process.env.RG_LOCAL_TASK || process.env.RG_LOCAL_DATASET) ? ['local-flight.spec.ts'] : []),
  ...(process.env.RG_LOCAL_DATASET ? ['local-repair.spec.ts'] : []),
];
const docker = [
  ...standard,
  'stage-one-interactive.spec.ts',
  'stage-one-urgent.spec.ts',
  'stage-two-navigation.spec.ts',
  'stage-three-workflows.spec.ts',
  'stage-four-admin.spec.ts',
  'typography-pack1-shell.spec.ts',
  'motion-quickjump.spec.ts',
  'motion-history-restore.spec.ts',
  'motion-intentional-jump.spec.ts',
  'motion-retention-22c.spec.ts',
  'motion-retention-22c-b.spec.ts',
  'motion-retention-22c-c.spec.ts',
  'activity-log-31.spec.ts',
  'route-map-32.spec.ts',
  'geometry-adapter.spec.ts',
  'geometry-confirmed-task2.spec.ts',
  'reports-sample-badge-task3.spec.ts',
  'reports-180-label-task4.spec.ts',
  'geometry-reports-polish-task5.spec.ts',
  'media-card-provenance.spec.ts',
  'live-interface.spec.ts',
  'analysis-states.spec.ts',
  'case-personnel.spec.ts',
  'coverage.spec.ts',
  'agenda-inbox.spec.ts',
  'fast-track-repair.spec.ts',
  'project-lifecycle.spec.ts',
  'reports.spec.ts',
  'ux-audit.spec.ts',
  'local-workflow.spec.ts',
  ...workflow,
];
const ubuntu = [
  'login-visual.spec.ts',
  'desktop-24inch.spec.ts',
  'supervisor-v2.spec.ts',
  'ubuntu-read.spec.ts',
  ...(testProfile.name === 'ubuntu-demo' ? ['roadguard-stage-one.spec.ts'] : []),
  ...(testProfile.name === 'ubuntu-demo' && process.env.RG_UBUNTU_CREATE_PROJECT === '1' ? ['local-workflow.spec.ts'] : []),
  ...(testProfile.name === 'ubuntu-demo' ? workflow : []),
];

export default defineConfig({
  testDir: 'tests',
  testMatch: testProfile.environment === 'docker' ? docker : ubuntu,
  outputDir: 'test-results/' + testProfile.name,
  expect: {timeout: 7000},
  workers: 1,
  retries: 0,
  timeout: 45000,
  use: {
    channel: 'chrome',
    baseURL: testProfile.supOrigin,
    trace: 'off',
    screenshot: 'off',
    headless: !showDemo,
    ignoreHTTPSErrors: testProfile.name === 'ubuntu-demo',
    launchOptions: {slowMo: showDemo ? 350 : 0},
  },
});
