import { expect, Page } from '@playwright/test';

export const DEMO_ADMIN = { email: 'admin@esgdemo.com', password: 'Demo@123' };

/** page.goto that retries when the stack is briefly unavailable (container restart, ERR_ABORTED). */
export async function gotoWithRetry(page: Page, url: string, attempts = 4) {
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      return;
    } catch (error) {
      if (attempt >= attempts) throw error;
      await page.waitForTimeout(1000 * attempt);
    }
  }
}

/** Open /login and make sure the "Sign In" (not "Create Account") form is showing. */
export async function openSignIn(page: Page) {
  await gotoWithRetry(page, '/login');
  await expect(page.locator('input[type="email"]')).toBeVisible();
  const signInTab = page.getByRole('button', { name: /^sign in$/i }).first();
  if (await signInTab.isVisible().catch(() => false)) await signInTab.click();
}

/** Log in through the UI and wait until the main navigation is available. */
export async function loginViaUi(page: Page, email = DEMO_ADMIN.email, password = DEMO_ADMIN.password) {
  await openSignIn(page);
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').click();
  await expect(page.getByRole('tab', { name: 'Home' })).toBeVisible({ timeout: 20000 });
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
  const wantDark = mode === 'dark';
  const isDark = async () => (await page.locator('html.dark').count()) > 0;
  if ((await isDark()) === wantDark) return;
  const saved = page
    .waitForResponse((res) => /\/theme/.test(res.url()) && res.request().method() !== 'GET', { timeout: 8000 })
    .catch(() => undefined);
  for (let i = 0; i < 4 && (await isDark()) !== wantDark; i++) {
    await page.getByRole('button', { name: /^theme/i }).click();
    await page
      .locator('html.dark')
      .waitFor({ state: wantDark ? 'attached' : 'detached', timeout: 700 })
      .catch(() => undefined);
  }
  await expect(page.locator('html.dark')).toHaveCount(wantDark ? 1 : 0);
  await saved;
}
