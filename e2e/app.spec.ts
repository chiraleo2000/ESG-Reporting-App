import { test, expect } from '@playwright/test';
import { DEMO_ADMIN, loginViaUi, openSignIn, registerViaUi } from './helpers';

/**
 * ESG Reporting Application - core UI journeys
 * Authentication, protected routing, each main area, responsive layout, accessibility basics.
 */

const NEW_USER_PASSWORD = process.env.E2E_TEST_PASSWORD || 'SecureTest@123!';

test.describe('Authentication', () => {
  test('login page shows the sign-in form with labelled fields', async ({ page }) => {
    await openSignIn(page);
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();
    expect(await page.locator('label').count()).toBeGreaterThan(0);
  });

  test('registers a new user, who can then sign in', async ({ page }) => {
    const user = {
      name: 'E2E Playwright User',
      email: `e2e_playwright_${Date.now()}@test.com`,
      password: NEW_USER_PASSWORD,
      company: 'Test Organization',
    };
    await registerViaUi(page, user);
    // The form switches back to "Sign In" with a confirmation, then the new user can sign in.
    await expect(page.getByText(/account created successfully/i)).toBeVisible({ timeout: 15000 });
    await expect(page.locator('input[type="email"]')).toHaveValue(user.email);
    await page.locator('input[type="password"]').first().fill(user.password);
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole('tab', { name: 'Home', selected: true })).toBeVisible({ timeout: 20000 });
  });

  test('registration rejects mismatched passwords', async ({ page }) => {
    await registerViaUi(page, {
      name: 'Mismatch User',
      email: `mismatch_${Date.now()}@test.com`,
      password: NEW_USER_PASSWORD,
      confirmPassword: 'Different@123',
    });
    await expect(page.getByText('Passwords do not match')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
  test('signs in with the demo admin account', async ({ page }) => {
    await loginViaUi(page);
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('heading', { name: /carbon monitoring/i })).toBeVisible();
  });

  test('rejects invalid credentials and stays on the login page', async ({ page }) => {
    await openSignIn(page);
    await page.locator('input[type="email"]').fill('invalid@test.com');
    await page.locator('input[type="password"]').first().fill('wrongpassword');
    await page.locator('button[type="submit"]').click();
    await expect(page.getByText(/invalid email or password/i)).toBeVisible({ timeout: 10000 });
    await expect(page).toHaveURL(/\/login/);
  });

  test('signed-out visitors are redirected from protected routes to login', async ({ page }) => {
    for (const route of ['/projects', '/activities', '/reports', '/analytics', '/settings']) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});

test.describe('Signed-in areas', () => {
  test.beforeEach(async ({ page }) => {
    await loginViaUi(page, DEMO_ADMIN.email, DEMO_ADMIN.password);
  });

  const areas: Array<{ name: string; route: string; tab: string; text: RegExp }> = [
    { name: 'dashboard', route: '/dashboard', tab: 'Home', text: /carbon monitoring/i },
    { name: 'projects', route: '/projects', tab: 'Measure', text: /project/i },
    { name: 'activities', route: '/activities', tab: 'Measure', text: /activit/i },
    { name: 'reports', route: '/reports', tab: 'Report', text: /report/i },
    { name: 'analytics', route: '/analytics', tab: 'Insights', text: /analytics|insight|trend/i },
    { name: 'settings', route: '/settings', tab: 'Account', text: /settings|profile|account/i },
  ];

  for (const area of areas) {
    test(`${area.name} page renders its content`, async ({ page }) => {
      await page.goto(area.route);
      await expect(page).toHaveURL(new RegExp(area.route));
      await expect(page.getByRole('tab', { name: area.tab, selected: true })).toBeVisible();
      await expect(page.getByRole('heading').first()).toBeVisible();
      await expect(page.getByText(area.text).first()).toBeVisible();
      await expect(page.getByText(/something went wrong|application error/i)).toHaveCount(0);
    });
  }

  test('main navigation exposes every top-level tab', async ({ page }) => {
    for (const name of ['Home', 'Measure', 'Calculate', 'Report', 'Insights', 'Connect', 'Account']) {
      await expect(page.getByRole('tab', { name })).toBeVisible();
    }
  });

  test('signed-in session survives a page reload', async ({ page }) => {
    await page.reload();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole('tab', { name: 'Home' })).toBeVisible();
  });
});

test.describe('Responsive layout (no horizontal overflow)', () => {
  const sizes = [
    { name: 'mobile', width: 375, height: 667 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'desktop', width: 1920, height: 1080 },
  ];
  for (const size of sizes) {
    test(`login page fits a ${size.name} viewport`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await openSignIn(page);
      const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
      expect(bodyWidth).toBeLessThanOrEqual(size.width);
    });
  }
});

test.describe('Accessibility basics', () => {
  test('page has a title and a top-level heading', async ({ page }) => {
    await page.goto('/login');
    expect((await page.title()).length).toBeGreaterThan(0);
    await expect(page.locator('h1').first()).toBeVisible();
  });
});
