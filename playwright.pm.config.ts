import {defineConfig} from '@playwright/test';
import {testProfile} from './tools/test-profile.mjs';

const showDemo = process.env.RG_SHOW_DEMO === '1' || process.env.RG_SHOW === '1';

export default defineConfig({
  testDir: 'tests',
  testMatch: ['pm-*.spec.ts'],
  outputDir: 'test-results/pm-' + testProfile.name,
  expect: {timeout: 7000},
  workers: 1,
  retries: 0,
  timeout: 45000,
  use: {
    channel: 'chrome',
    baseURL: process.env.RG_PM_TEST_ORIGIN || testProfile.supOrigin,
    viewport: {width: 1280, height: 800},
    deviceScaleFactor: 1,
    trace: 'off',
    screenshot: 'off',
    headless: !showDemo,
    ignoreHTTPSErrors: testProfile.name === 'ubuntu-demo',
    launchOptions: {args: ['--force-device-scale-factor=1'], slowMo: showDemo ? 350 : 0},
  },
});
