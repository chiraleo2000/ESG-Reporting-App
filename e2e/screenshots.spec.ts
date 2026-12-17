import { test, expect, Page } from '@playwright/test';
import path from 'node:path';
import { gotoWithRetry, setColorMode } from './helpers';

/**
 * UX/UI screenshot tour.
 *
 * Visits every key page of the app (logged in as the demo admin) and saves a
 * screenshot per page (full page on desktop, viewport only on mobile) into test-reports/screenshots/<project>/ for
 * the desktop and mobile Playwright projects. Each step also asserts that the
 * page really rendered (right main tab selected, a heading is visible, no
 * crash screen, no bounce back to the login page).
 */

const SHOT_ROOT = path.join(__dirname, '..', 'test-reports', 'screenshots');

/** Mobile shots are viewport-only to keep the repository small; desktop shots are full page. */
const isMobile = (testInfo: { project: { name: string } }) => testInfo.project.name === 'mobile';

const pages: Array<{ slug: string; route: string; tab: string }> = [
  { slug: '01-dashboard', route: '/dashboard', tab: 'Home' },
  { slug: '02-projects', route: '/projects', tab: 'Measure' },
  { slug: '03-activities', route: '/activities', tab: 'Measure' },
  { slug: '04-emission-factors', route: '/emission-factors', tab: 'Measure' },
  { slug: '05-calculations', route: '/calculations', tab: 'Calculate' },
  { slug: '06-air-quality-pm', route: '/calculations/air-quality', tab: 'Calculate' },
  { slug: '07-reports', route: '/reports', tab: 'Report' },
  { slug: '08-goals', route: '/goals', tab: 'Report' },
  { slug: '09-signatures', route: '/signatures', tab: 'Report' },
  { slug: '10-analytics', route: '/analytics', tab: 'Insights' },
  { slug: '11-connect', route: '/connect', tab: 'Connect' },
  { slug: '12-import', route: '/import', tab: 'Connect' },
  { slug: '13-export', route: '/export', tab: 'Connect' },
  { slug: '14-settings', route: '/settings', tab: 'Account' },
  { slug: '15-audit-log', route: '/audit-log', tab: 'Account' },
  { slug: '16-security', route: '/security', tab: 'Account' },
  { slug: '17-help', route: '/help', tab: 'Account' },
  { slug: '19-admin-overview', route: '/admin/overview', tab: 'Account' },
  { slug: '20-admin-appearance', route: '/admin/appearance', tab: 'Account' },
  { slug: '21-admin-database', route: '/admin/database', tab: 'Account' },
  { slug: '22-admin-llm', route: '/admin/llm', tab: 'Account' },
  { slug: '23-admin-cache', route: '/admin/cache', tab: 'Account' },
  { slug: '24-admin-security', route: '/admin/security', tab: 'Account' },
  { slug: '25-admin-users', route: '/admin/users', tab: 'Account' },
  { slug: '26-admin-audit', route: '/admin/audit', tab: 'Account' },
  { slug: '27-settings-appearance', route: '/settings/appearance', tab: 'Account' },
];

async function loginAsDemoAdmin(page: Page) {
  await gotoWithRetry(page, '/login');
  const signIn = page.getByRole('button', { name: /^sign in$/i }).first();
  if (await signIn.isVisible().catch(() => false)) await signIn.click();
  await expect(page.locator('input[type="email"]')).toBeVisible();
  await page.locator('input[type="email"]').fill('admin@esgdemo.com');
  await page.locator('input[type="password"]').first().fill('Demo@123');
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('tab', { name: 'Home' })).toBeVisible({ timeout: 20000 });
}

async function expectHealthyPage(page: Page, tab: string) {
  await expect(page).not.toHaveURL(/\/login/);
  await expect(page.getByRole('tab', { name: tab, selected: true })).toBeVisible({ timeout: 15000 });
  await expect(page.locator('main, [role="main"], #root').first()).toBeVisible();
  await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/something went wrong|unexpected error|application error/i)).toHaveCount(0);
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
  // Wait on an observable condition instead of a fixed delay: web fonts loaded and every
  // finite CSS/Web animation (page transitions, scale-in, fades) finished.
  await page.evaluate(async () => {
    await document.fonts?.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
        .map((animation) => animation.finished.catch(() => undefined))
    );
  });
}

test.describe('UX/UI screenshot tour', () => {
  test.describe.configure({ mode: 'serial' });

  test('login page renders the sign-in form', async ({ page }, testInfo) => {
    await gotoWithRetry(page, '/login');
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();
    await settle(page);
    await page.screenshot({
      path: path.join(SHOT_ROOT, testInfo.project.name, '00-login.png'),
      fullPage: !isMobile(testInfo),
    });
  });

  test('every key page renders and is captured', async ({ page }, testInfo) => {
    test.setTimeout(240000);
    await loginAsDemoAdmin(page);

    for (const entry of pages) {
      await test.step(`${entry.route} (${entry.tab})`, async () => {
        await page.goto(entry.route);
        await expectHealthyPage(page, entry.tab);
        await settle(page);
        await page.screenshot({
          path: path.join(SHOT_ROOT, testInfo.project.name, `${entry.slug}.png`),
          fullPage: !isMobile(testInfo),
        });
      });
    }
  });

  test('dashboard in dark mode', async ({ page }, testInfo) => {
    await loginAsDemoAdmin(page);
    await setColorMode(page, 'dark');
    try {
      await expectHealthyPage(page, 'Home');
      await settle(page);
      await page.screenshot({
        path: path.join(SHOT_ROOT, testInfo.project.name, '18-dashboard-dark.png'),
        fullPage: !isMobile(testInfo),
      });
    } finally {
      await setColorMode(page, 'light');
    }
  });
});
