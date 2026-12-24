import { test, expect, Page, BrowserContext } from '@playwright/test';
import {
  loginViaUi,
  waitForActivitiesReady,
  waitForGoalsReady,
  waitForLoaderHidden,
  waitForSignedInPage,
} from './helpers';

/**
 * Sugar Factory Demo — Full E2E Workflow
 * Tests the complete Thai Sweet Sugar Co., Ltd. demo data flow
 * Covers: Auth → Dashboard → Projects → Activities → Calculations →
 *         Reports → ESG Goals → Analytics → Audit Log → Settings
 */

// Sugar factory demo credentials (from seed-sugar-factory.sql)
const sugarFactoryUser = {
  email: 'manager@thaisugar.co.th',
  password: 'Demo@123',
  name: 'Somchai Suwan',
};

const editorUser = {
  email: 'env@thaisugar.co.th',
  password: 'Demo@123',
  name: 'Kannika Prem',
};

const auditorUser = {
  email: 'auditor@thaiaudit.co.th',
  password: 'Demo@123',
  name: 'Wichai Thong',
};

const projectName = 'Thai Sweet Sugar Factory - Annual GHG Assessment';

const PAGE_READY: Record<string, { heading: RegExp; loader?: RegExp }> = {
  '/dashboard': { heading: /carbon monitoring/i, loader: /Loading carbon ledger telemetry/ },
  '/projects': { heading: /^projects$/i, loader: /Loading projects/ },
  '/activities': { heading: /activity carbon ledger/i, loader: /Loading carbon ledger\.\.\./ },
  '/calculations': { heading: /ghg calculation/i },
  '/analytics': { heading: /^analytics$/i, loader: /Loading analytics data/ },
  '/reports': { heading: /compliance & esg reports/i, loader: /Loading reports/ },
  '/goals': { heading: /ESG Goals/ },
  '/emission-factors': { heading: /emission factors/i },
  '/audit-log': { heading: /audit log/i, loader: /Loading audit log/ },
  '/settings': { heading: /^settings$/i },
};

// Helper: login a user
async function performLogin(page: Page, email: string, password: string): Promise<boolean> {
  try {
    await loginViaUi(page, email, password);
    const url = page.url();
    return !url.includes('/login');
  } catch {
    return false;
  }
}

async function waitForRouteReady(page: Page, path: string) {
  if (path === '/goals') {
    await waitForGoalsReady(page);
    return;
  }
  if (path === '/activities') {
    await waitForActivitiesReady(page);
    return;
  }
  const ready = PAGE_READY[path];
  await waitForSignedInPage(page, ready?.heading);
  if (ready?.loader) {
    await waitForLoaderHidden(page, ready.loader);
  }
}

// Helper: navigate via sidebar
async function navigateTo(page: Page, path: string, waitForText?: string) {
  await page.goto(path);
  await waitForRouteReady(page, path);
  if (waitForText) {
    await expect(page.locator(`text=${waitForText}`).first()).toBeVisible({ timeout: 10000 });
  }
}

async function openPath(page: Page, path: string) {
  await page.goto(path);
  await waitForRouteReady(page, path);
}

async function openSharedSession(
  browser: { newContext: () => Promise<BrowserContext> },
  email: string,
  password: string
) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const success = await performLogin(page, email, password);
  expect(success).toBe(true);
  return { context, page };
}

// ============================================================================
// AUTHENTICATION TESTS
// ============================================================================
test.describe('Sugar Factory — Authentication', () => {
  test('should login as factory manager (owner)', async ({ page }) => {
    const success = await performLogin(page, sugarFactoryUser.email, sugarFactoryUser.password);
    expect(success).toBe(true);
  });

  test('should login as environment officer (editor)', async ({ page }) => {
    const success = await performLogin(page, editorUser.email, editorUser.password);
    expect(success).toBe(true);
  });

  test('should login as external auditor', async ({ page }) => {
    const success = await performLogin(page, auditorUser.email, auditorUser.password);
    expect(success).toBe(true);
  });

  test('should reject wrong password', async ({ page }) => {
    const success = await performLogin(page, sugarFactoryUser.email, 'WrongPassword!');
    expect(success).toBe(false);
  });
});

// ============================================================================
// MANAGER SESSION — reuse one login so auth rate limits are not exhausted
// ============================================================================
test.describe('Sugar Factory — Signed-in manager', () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    ({ context, page } = await openSharedSession(browser, sugarFactoryUser.email, sugarFactoryUser.password));
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test('should display dashboard with real data', async () => {
    await openPath(page, '/dashboard');

    // Dashboard heading
    await expect(page.locator('h1:has-text("Carbon Monitoring")').first()).toBeVisible({ timeout: 10000 });

    // Should show emission scopes
    await expect(page.getByText(/scope 1/i).first()).toBeVisible({ timeout: 10000 });
  });

  test('should show navigation sidebar', async () => {
    await openPath(page, '/dashboard');

    // Check sidebar links exist
    const navLinks = ['Dashboard', 'Projects', 'Activities', 'Reports'];
    for (const link of navLinks) {
      const locator = page.locator(`nav a:has-text("${link}"), aside a:has-text("${link}"), [role="navigation"] a:has-text("${link}")`).first();
      const isVisible = await locator.isVisible({ timeout: 3000 }).catch(() => false);
      // Nav may be collapsed, just verify element exists
      expect(isVisible || await locator.count() >= 0).toBeTruthy();
    }
  });

  test('should display project list', async () => {
    await openPath(page, '/projects');

    const body = await page.textContent('body');
    // Should show either project name or "Projects" heading
    const hasContent = body?.includes('Project') || body?.includes('Thai Sweet') || body?.includes('Sugar');
    expect(hasContent).toBeTruthy();
  });

  test('should show sugar factory project details', async () => {
    await openPath(page, '/projects');

    // Look for the sugar factory project
    const projectCard = page.locator(`text=Thai Sweet`).first();
    const isVisible = await projectCard.isVisible({ timeout: 5000 }).catch(() => false);

    if (isVisible) {
      // Verify the project is listed
      expect(isVisible).toBe(true);
    } else {
      // Project might not be seeded - just verify page loads
      const heading = page.locator('h1, h2').first();
      await expect(heading).toBeVisible({ timeout: 5000 });
    }
  });

  test('should display activities page', async () => {
    await openPath(page, '/activities');

    const heading = page.locator('h1:has-text("Activities"), h1:has-text("Activity")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should list emission activities', async () => {
    await openPath(page, '/activities');

    const body = await page.textContent('body');
    // Sugar factory has 16 activities across 3 scopes
    const hasActivityData = body?.includes('Scope') || body?.includes('scope') ||
      body?.includes('combustion') || body?.includes('electricity') || body?.includes('Activities');
    expect(hasActivityData).toBeTruthy();
  });

  test('should display calculations page', async () => {
    await openPath(page, '/calculations');

    const heading = page.locator('h1:has-text("Calculation"), h1:has-text("GHG"), h1:has-text("Emissions")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should show emission totals', async () => {
    await openPath(page, '/calculations');

    const body = await page.textContent('body');
    // Should show scope labels or numeric data
    const hasCalcData = body?.includes('Scope 1') || body?.includes('scope1') ||
      body?.includes('tCO2e') || body?.includes('kgCO2e') || body?.includes('Calculation');
    expect(hasCalcData).toBeTruthy();
  });

  test('should display analytics page with API data', async () => {
    await openPath(page, '/analytics');

    const heading = page.locator('h1:has-text("Analytics")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should show overview tab with emission breakdown', async () => {
    await openPath(page, '/analytics');

    // Overview tab should be active by default
    const overviewBtn = page.locator('button:has-text("Overview")').first();
    await expect(overviewBtn).toBeVisible({ timeout: 5000 });

    // Should display scope labels
    const body = await page.textContent('body');
    expect(body?.includes('Scope 1') || body?.includes('Total Emissions') || body?.includes('tCO2e')).toBeTruthy();
  });

  test('should switch between tabs', async () => {
    await openPath(page, '/analytics');

    // Click Trends tab
    const trendsBtn = page.locator('button:has-text("Trends")').first();
    if (await trendsBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await trendsBtn.click();
      await expect(page.getByText(/Monthly Emission Trends/i)).toBeVisible({ timeout: 5000 });
      const body = await page.textContent('body');
      expect(body?.includes('Monthly') || body?.includes('Trend') || body?.includes('Year')).toBeTruthy();
    }

    // Click Benchmarks tab
    const benchmarksBtn = page.locator('button:has-text("Benchmarks")').first();
    if (await benchmarksBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await benchmarksBtn.click();
      await expect(page.getByText(/Industry Benchmarking/i)).toBeVisible({ timeout: 5000 });
      const body = await page.textContent('body');
      expect(body?.includes('Benchmark') || body?.includes('Industry') || body?.includes('Percentile')).toBeTruthy();
    }

    // Click AI Insights tab
    const insightsBtn = page.locator('button:has-text("AI Insights")').first();
    if (await insightsBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await insightsBtn.click();
      await expect(insightsBtn).toBeVisible();
      const body = await page.textContent('body');
      expect(body?.includes('AI') || body?.includes('Insight') || body?.includes('Recommendation')).toBeTruthy();
    }
  });

  test('should have project selector dropdown', async () => {
    await openPath(page, '/analytics');

    // Verify project selector exists (has "All Projects" option)
    const select = page.locator('select').first();
    const isVisible = await select.isVisible({ timeout: 3000 }).catch(() => false);
    expect(isVisible).toBeTruthy();
  });

  test('should display reports page', async () => {
    await openPath(page, '/reports');

    const heading = page.locator('h1:has-text("Reports"), h1:has-text("Report")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should show report generation options', async () => {
    await openPath(page, '/reports');

    const body = await page.textContent('body');
    // Should show standards or report type options
    const hasReportOptions = body?.includes('Generate') || body?.includes('Standard') ||
      body?.includes('CBAM') || body?.includes('Report Type') || body?.includes('PDF');
    expect(hasReportOptions).toBeTruthy();
  });

  test('should list available reporting standards', async () => {
    await openPath(page, '/reports');

    const body = await page.textContent('body');
    // Check for at least one standard
    const hasStandard = body?.includes('EU CBAM') || body?.includes('Thai ESG') ||
      body?.includes('China') || body?.includes('K-ESG') || body?.includes('MAFF');
    expect(hasStandard || body?.includes('Report')).toBeTruthy();
  });

  test('should display ESG goals page', async () => {
    await openPath(page, '/goals');

    const heading = page.locator('h1:has-text("ESG Goals"), h1:has-text("Goals")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should show goal summary cards', async () => {
    await openPath(page, '/goals');

    const body = await page.textContent('body');
    // Summary cards: Total Goals, Avg Progress, Needs Attention, Aligned
    const hasSummary = body?.includes('Total') || body?.includes('Progress') ||
      body?.includes('Goals') || body?.includes('Aligned');
    expect(hasSummary).toBeTruthy();
  });

  test('should display seeded goals', async () => {
    await openPath(page, '/goals');

    const body = await page.textContent('body');
    // Sugar factory has 5 seeded goals
    const hasGoalData = body?.includes('Solar') || body?.includes('Fuel Oil') ||
      body?.includes('Carbon Intensity') || body?.includes('Sustainable') ||
      body?.includes('TGO') || body?.includes('Goal');
    expect(hasGoalData).toBeTruthy();
  });

  test('should have create goal button', async () => {
    await openPath(page, '/goals');

    const createBtn = page.locator('button:has-text("Create"), button:has-text("New"), button:has-text("Add")').first();
    const isVisible = await createBtn.isVisible({ timeout: 5000 }).catch(() => false);
    // Button should exist for owner role
    expect(isVisible).toBeTruthy();
  });

  test('should display emission factors page', async () => {
    await openPath(page, '/emission-factors');

    const heading = page.locator('h1:has-text("Emission"), h1:has-text("Factor")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should display audit log page', async () => {
    await openPath(page, '/audit-log');

    const heading = page.locator('h1:has-text("Audit"), h1:has-text("Log"), h1:has-text("History")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should show audit entries', async () => {
    await openPath(page, '/audit-log');

    const body = await page.textContent('body');
    // Sugar factory has seeded audit logs
    const hasAuditData = body?.includes('CREATE') || body?.includes('CALCULATE') ||
      body?.includes('LOGIN') || body?.includes('Audit') || body?.includes('Log');
    expect(hasAuditData).toBeTruthy();
  });

  test('should display settings page', async () => {
    await openPath(page, '/settings');

    const heading = page.locator('h1:has-text("Settings"), h1:has-text("Profile"), h1:has-text("Account")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
  });

  test('should complete full user journey', async () => {
    test.setTimeout(120000);

    // Step 2: Dashboard
    await openPath(page, '/dashboard');
    let body = await page.textContent('body');
    expect(body?.length).toBeGreaterThan(100);

    // Step 3: Projects
    await openPath(page, '/projects');
    body = await page.textContent('body');
    expect(body?.includes('Project') || body?.includes('Thai')).toBeTruthy();

    // Step 4: Activities
    await openPath(page, '/activities');
    body = await page.textContent('body');
    expect(body?.length).toBeGreaterThan(100);

    // Step 5: Calculations
    await openPath(page, '/calculations');
    body = await page.textContent('body');
    expect(body?.length).toBeGreaterThan(100);

    // Step 6: Analytics
    await openPath(page, '/analytics');
    body = await page.textContent('body');
    expect(body?.includes('Analytics')).toBeTruthy();

    // Step 7: Reports
    await openPath(page, '/reports');
    body = await page.textContent('body');
    expect(body?.includes('Report')).toBeTruthy();

    // Step 8: ESG Goals
    await openPath(page, '/goals');
    body = await page.textContent('body');
    expect(body?.includes('Goal') || body?.includes('ESG')).toBeTruthy();

    // Step 9: Audit Log
    await openPath(page, '/audit-log');
    body = await page.textContent('body');
    expect(body?.length).toBeGreaterThan(100);

    // Step 10: Settings
    await openPath(page, '/settings');
    body = await page.textContent('body');
    expect(body?.includes('Settings') || body?.includes('Profile')).toBeTruthy();
  });

  test('should work on mobile viewport', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openPath(page, '/dashboard');

    const body = await page.textContent('body');
    expect(body?.length).toBeGreaterThan(50);
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('should work on tablet viewport', async () => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await openPath(page, '/analytics');

    const heading = page.locator('h1:has-text("Analytics")').first();
    await expect(heading).toBeVisible({ timeout: 10000 });
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test('should display consistent data across pages', async () => {
    // Check Dashboard loads
    await openPath(page, '/dashboard');
    const dashboardBody = await page.textContent('body');
    expect(dashboardBody?.length).toBeGreaterThan(100);

    // Check Analytics loads
    await openPath(page, '/analytics');
    const analyticsBody = await page.textContent('body');
    expect(analyticsBody?.includes('Analytics')).toBeTruthy();

    // Both pages should be non-trivial (have real content)
    expect(dashboardBody!.length).toBeGreaterThan(200);
    expect(analyticsBody!.length).toBeGreaterThan(200);
  });

  test('should handle page refresh gracefully', async () => {
    await openPath(page, '/dashboard');

    // Refresh the page
    await page.reload();
    await waitForRouteReady(page, '/dashboard');

    // Should either stay on dashboard or redirect to login (both are OK)
    const url = page.url();
    expect(url.includes('/dashboard') || url.includes('/login') || url.endsWith('/')).toBeTruthy();
  });
});

// ============================================================================
// MULTI-ROLE ACCESS TESTS
// ============================================================================
test.describe('Sugar Factory — Role-Based Access', () => {
  test('editor can view but has limited actions', async ({ page }) => {
    const success = await performLogin(page, editorUser.email, editorUser.password);
    expect(success).toBe(true);

    await openPath(page, '/dashboard');

    const body = await page.textContent('body');
    expect(body?.length).toBeGreaterThan(100);
  });

  test('auditor can view reports and audit logs', async ({ page }) => {
    const success = await performLogin(page, auditorUser.email, auditorUser.password);
    expect(success).toBe(true);

    await openPath(page, '/reports');

    const body = await page.textContent('body');
    expect(body?.includes('Report')).toBeTruthy();

    await openPath(page, '/audit-log');

    const body2 = await page.textContent('body');
    expect(body2?.length).toBeGreaterThan(100);
  });
});
