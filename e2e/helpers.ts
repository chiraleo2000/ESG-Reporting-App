import { expect, Page } from '@playwright/test';

export const DEMO_ADMIN = { email: 'admin@esgdemo.com', password: 'Demo@123' };

/** Open /login and make sure the "Sign In" (not "Create Account") form is showing. */
export async function openSignIn(page: Page) {
  await page.goto('/login');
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
  await page.goto('/login');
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
