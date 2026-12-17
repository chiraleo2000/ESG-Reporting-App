import { test, expect, Page } from '@playwright/test';
import { loginViaUi, registerViaUi } from './helpers';

/**
 * Administration area + personalisation:
 *  - admin-only access (UI redirect and API 403),
 *  - every section renders,
 *  - confirm dialogs guard destructive actions,
 *  - user lifecycle (add -> temporary password -> deactivate),
 *  - appearance preferences persist across reloads,
 *  - keyboard skip link.
 */

const API = 'http://localhost:2047/api/v1';
const SECTIONS: Array<{ id: string; link: string; marker: RegExp }> = [
  { id: 'overview', link: 'Overview', marker: /Application|Uptime/ },
  { id: 'appearance', link: 'Appearance', marker: /Organization default|Color mode/ },
  { id: 'database', link: 'Database', marker: /Connection|Pool/ },
  { id: 'llm', link: 'AI model', marker: /Provider|API key/ },
  { id: 'cache', link: 'Cache', marker: /Cache behavior/ },
  { id: 'security', link: 'Security', marker: /Password policy|Rate limiting/ },
  { id: 'users', link: 'Users and roles', marker: /Add user/ },
  { id: 'audit', link: 'Audit log', marker: /Audit|audit/ },
];

async function adminNav(page: Page) {
  return page.getByRole('navigation', { name: 'Administration sections' });
}

test.describe('administration', () => {
  test('owner reaches every admin section from the Account tab', async ({ page }) => {
    await loginViaUi(page);
    await page.getByRole('tab', { name: 'Account' }).click();
    await page.getByRole('link', { name: 'Admin', exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/overview/);
    await expect(page.getByRole('heading', { name: 'Administration', level: 1 })).toBeVisible();

    for (const section of SECTIONS) {
      await (await adminNav(page)).getByRole('link', { name: section.link }).click();
      await expect(page).toHaveURL(new RegExp(`/admin/${section.id}$`));
      await expect((await adminNav(page)).getByRole('link', { name: section.link })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByText(section.marker).first()).toBeVisible({ timeout: 15000 });
      await expect(page.getByText(/something went wrong|this page hit a problem/i)).toHaveCount(0);
    }
  });

  test('unknown admin sections fall back to the overview', async ({ page }) => {
    await loginViaUi(page);
    await page.goto('/admin/nope');
    await expect(page).toHaveURL(/\/admin\/overview/);
  });

  test('cache clearing needs confirmation', async ({ page }) => {
    await loginViaUi(page);
    await page.goto('/admin/cache');
    const clear = page.getByRole('button', { name: 'Clear selected cache' });
    await expect(clear).toBeEnabled({ timeout: 15000 });

    await clear.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Clear all cached data?');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);

    await clear.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Clear cache' }).click();
    await expect(page.getByText(/cache cleared|cleared/i).first()).toBeVisible();
  });

  test('settings validate input before saving', async ({ page }) => {
    await loginViaUi(page);
    await page.goto('/admin/cache');
    const ttl = page.getByLabel('Default time-to-live (seconds)');
    await expect(ttl).toBeVisible({ timeout: 15000 });
    await ttl.fill('3');
    await expect(page.getByText(/between 10 and 604800/)).toBeVisible();
    await expect(ttl).toHaveAttribute('aria-invalid', 'true');
  });

  test('add a user, see the one-time password and deactivate the account', async ({ page }) => {
    const email = `e2e-admin-${Date.now()}@example.com`;
    await loginViaUi(page);
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Add user' }).first().click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Create user' }).click();
    await expect(dialog.getByText(/valid email/i)).toBeVisible();

    await dialog.getByLabel('Email').fill(email);
    await dialog.getByLabel('Full name').fill('E2E Added User');
    await dialog.getByRole('button', { name: 'Create user' }).click();

    await expect(page.getByTestId('temporary-password')).toBeVisible();
    await expect(page.getByText('Shown only once')).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();

    await page.getByPlaceholder('Name or email').fill(email);
    const row = page.getByRole('row', { name: email });
    await expect(row).toHaveCount(1, { timeout: 15000 });
    await row.getByRole('button', { name: 'Deactivate E2E Added User' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
    await expect(row.getByRole('button', { name: 'Reactivate E2E Added User' })).toBeVisible({ timeout: 15000 });
  });

  test('non-admin users are kept out of the admin area (UI and API)', async ({ page }) => {
    const email = `e2e-viewer-${Date.now()}@example.com`;
    const password = 'Str0ng!Passw0rd#1';
    await registerViaUi(page, { name: 'E2E Plain User', email, password });
    await expect(page.getByText(/account created successfully/i)).toBeVisible({ timeout: 15000 });
    await page.locator('input[type="password"]').first().fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page.getByRole('tab', { name: 'Home' })).toBeVisible({ timeout: 20000 });

    await page.goto('/admin/overview');
    await expect(page).toHaveURL(/\/dashboard/);
    await page.getByRole('tab', { name: 'Account' }).click();
    await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);

    const token = await page.evaluate(() => {
      const stored = window.localStorage.getItem('esg-app-storage') ?? '';
      const match = /"token":"([^"]+)"/.exec(stored);
      return match?.[1] ?? '';
    });
    expect(token).not.toBe('');
    const response = await page.request.get(`${API}/admin/overview`, { headers: { Authorization: `Bearer ${token}` } });
    expect(response.status()).toBe(403);
    const body = await response.json();
    expect(body.success).toBe(false);
  });

  test('API rejects anonymous admin requests with the common error envelope', async ({ request }) => {
    const response = await request.get(`${API}/admin/settings`);
    expect(response.status()).toBe(401);
    expect((await response.json()).success).toBe(false);
  });
});

test.describe('personalisation and accessibility', () => {
  test('accent and density persist across reloads and can be reset', async ({ page }) => {
    await loginViaUi(page);
    await page.goto('/settings/appearance');
    const saved = page.waitForResponse(
      (response) => /\/theme/.test(response.url()) && response.request().method() !== 'GET',
      { timeout: 10_000 }
    );
    await page.getByText('Violet', { exact: true }).click();
    await page.getByText('Compact', { exact: false }).first().click();
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'violet');
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
    await saved;
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'violet');

    await page.getByRole('button', { name: /Use organization default/ }).click();
    await expect(page.getByText('Using the organization default')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-accent', 'violet');
  });

  test('skip link is the first tab stop and moves focus to the content', async ({ page }) => {
    await loginViaUi(page);
    await page.goto('/dashboard');
    await expect(page.locator('#main-panel')).toBeVisible();
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#main-panel')).toBeFocused();
  });

  test('dialogs trap focus and close with Escape', async ({ page }) => {
    await loginViaUi(page);
    await page.goto('/admin/cache');
    await page.getByRole('button', { name: 'Clear selected cache' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
