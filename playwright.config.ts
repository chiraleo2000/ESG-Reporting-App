import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright Configuration for ESG Reporting App E2E Tests
 *
 * Reports (regenerated on every run) go to test-reports/:
 *   test-reports/playwright-report/   HTML report
 *   test-reports/results/             JUnit + JSON results
 *   test-reports/screenshots/<project>/  UX/UI screenshot tour (e2e/screenshots.spec.ts)
 */
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  timeout: 60000,
  expect: { timeout: 10000 },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [
    ['html', { outputFolder: 'test-reports/playwright-report', open: 'never' }],
    ['junit', { outputFile: 'test-reports/results/playwright-junit.xml' }],
    ['json', { outputFile: 'test-reports/results/playwright.json' }],
    ['list'],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:2048',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'on-first-retry',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      // Mobile viewport: only the UX/UI screenshot tour + navigation checks.
      name: 'mobile',
      testMatch: /(screenshots|navigation)\.spec\.ts/,
      use: { ...devices['Pixel 7'] },
    },
  ],
  webServer: [
    {
      command: 'cd backend && npm run dev',
      url: 'http://localhost:2047/health',
      reuseExistingServer: true,
      timeout: 30000,
    },
    {
      command: 'cd frontend && npm run dev',
      url: 'http://localhost:2048',
      reuseExistingServer: true,
      timeout: 30000,
    },
  ],
});
