import { expect, Page } from '@playwright/test';

export const DEMO_ADMIN = { email: 'admin@esgdemo.com', password: 'Demo@123' };

/**
 * Open a page, retrying when the dev server is briefly unreachable.
 * Each attempt is bounded, and the next one waits until the server answers
 * instead of sleeping. A closed page is not retried: that means the test
 * timeout already tore the browser down.
 */
export function gotoWithRetry(page: Page, url: string, attempts = 3): Promise<void> {
  return attemptGoto(page, url, 1, attempts);
}

async function attemptGoto(page: Page, url: string, attempt: number, attempts: number): Promise<void> {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  } catch (error) {
    if (page.isClosed() || attempt >= attempts) throw error;
    await page.request.get(url, { timeout: 5_000, failOnStatusCode: false }).catch(() => undefined);
    if (page.isClosed()) throw error;
    await attemptGoto(page, url, attempt + 1, attempts);
  }
}

/** Open /login and make sure the "Sign In" (not "Create Account") form is showing. */
export async function openSignIn(page: Page) {
  await gotoWithRetry(page, '/login');
  // The dev server can still be transforming the first modules after the document loads.
  await expect(page.locator('input[type="email"]')).toBeVisible({ timeout: 30_000 });
  const signInTab = page.getByRole('button', { name: /^sign in$/i }).first();
  if (await signInTab.isVisible().catch(() => false)) await signInTab.click();
}

/**
 * Log in through the UI and wait until the main navigation is available.
 * One retry covers the full reload Vite performs the first time it optimizes a dependency.
 */
export async function loginViaUi(page: Page, email = DEMO_ADMIN.email, password = DEMO_ADMIN.password) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      await openSignIn(page);
      await page.locator('input[type="email"]').fill(email);
      await page.locator('input[type="password"]').first().fill(password);
      await page.locator('button[type="submit"]').click();
      await expect(page.getByRole('tab', { name: 'Home' })).toBeVisible({ timeout: 20_000 });
      return;
    } catch (error) {
      lastError = error;
      if (attempt === 2 || page.isClosed()) throw error;
    }
  }
  throw lastError;
}

/** Register a brand-new user through the UI (the "Create Account" form). */
export async function registerViaUi(
  page: Page,
  user: { name: string; email: string; password: string; company?: string; confirmPassword?: string }
) {
  await gotoWithRetry(page, '/login');
  await expect(page.locator('input[type="email"]')).toBeVisible();
  const createTab = page.getByRole('button', { name: /^create account$/i }).first();
  if (await createTab.isVisible().catch(() => false)) await createTab.click();
  await page.locator('input[name="name"]').fill(user.name);
  await page.locator('input[name="email"]').fill(user.email);
  if (user.company) await page.locator('input[name="company"]').fill(user.company);
  await page.locator('input[name="password"]').fill(user.password);
  await page.locator('input[name="confirmPassword"]').fill(user.confirmPassword ?? user.password);
  await page.locator('button[type="submit"]').click();
}

/**
 * Force the light or dark appearance through the header theme button and wait until the choice is
 * saved to the demo account (the app persists it server-side, so a test that leaves dark mode on
 * would otherwise leak into every later test and into the refreshed screenshots).
 */
export async function setColorMode(page: Page, mode: 'light' | 'dark') {
  if (page.isClosed()) return;
  const wantDark = mode === 'dark';
  const isDark = async () => (await page.locator('html.dark').count()) > 0;
  if ((await isDark()) === wantDark) return;
  const saved = page
    .waitForResponse((res) => /\/theme/.test(res.url()) && res.request().method() !== 'GET', { timeout: 8000 })
    .catch(() => undefined);
  // Clicks are ordered: each one toggles the current mode, so they cannot run together.
  await clickThemeUntil(page, wantDark, 4);
  await expect(page.locator('html.dark')).toHaveCount(wantDark ? 1 : 0);
  await saved;
}

async function clickThemeUntil(page: Page, wantDark: boolean, clicksLeft: number): Promise<void> {
  const isDark = (await page.locator('html.dark').count()) > 0;
  if (clicksLeft <= 0 || isDark === wantDark || page.isClosed()) return;
  await page.getByRole('button', { name: /^theme/i }).click();
  await page
    .locator('html.dark')
    .waitFor({ state: wantDark ? 'attached' : 'detached', timeout: 700 })
    .catch(() => undefined);
  await clickThemeUntil(page, wantDark, clicksLeft - 1);
}
