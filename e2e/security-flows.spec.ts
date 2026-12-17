import { test, expect, APIRequestContext } from '@playwright/test';
import { DEMO_ADMIN, loginViaUi } from './helpers';

/**
 * UI checks for the flows that sit behind the project-membership / role checks added by the
 * security hardening: report signing, password change (other sessions are signed out), the admin
 * LLM connection test and the owner-only embeddings cleanup.
 */

const API = 'http://localhost:2047/api/v1';
const PASSWORD = 'Str0ng!Passw0rd#1';

async function loginApi(request: APIRequestContext, email: string, password: string) {
  const res = await request.post(`${API}/auth/login`, { data: { email, password } });
  expect(res.status()).toBe(200);
  const data = (await res.json()).data;
  return { token: data.token as string, refreshToken: data.refreshToken as string };
}

test.describe('security-hardened flows (UI)', () => {
  test('an authorised project owner signs a report from the Signatures page', async ({ page, request }) => {
    const admin = await loginApi(request, DEMO_ADMIN.email, DEMO_ADMIN.password);
    const headers = { Authorization: `Bearer ${admin.token}` };
    const project = await request.post(`${API}/projects`, {
      headers,
      data: {
        name: `Signing Project ${Date.now()}`,
        company: 'Signing Org',
        baselineYear: 2024,
        reportingYear: 2025,
        reportingStandards: ['thai_esg'],
      },
    });
    expect(project.status()).toBe(201);
    const projectId = (await project.json()).data.id as string;
    await request.post(`${API}/activities/project/${projectId}`, {
      headers,
      data: { name: 'Boiler diesel', scope: 'scope1', activityType: 'stationary_combustion', quantity: 400, unit: 'liters', year: 2024 },
    });
    expect((await request.post(`${API}/calculate/project/${projectId}/all`, { headers })).status()).toBe(200);
    const report = await request.post(`${API}/reports/generate`, {
      headers,
      data: { projectId, standard: 'thai_esg', format: 'pdf' },
    });
    expect(report.status()).toBe(201);
    const reportId = (await report.json()).data.id as string;

    await loginViaUi(page);
    await page.getByLabel('Current project').selectOption(projectId);
    await page.goto('/signatures');
    await expect(page.getByLabel('Current project')).toHaveValue(projectId);
    await page.locator('label', { hasText: 'Choose a report' }).locator('select').selectOption(reportId);
    await page.getByRole('button', { name: 'Sign report' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Report signed.' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Verify' })).toBeVisible();
  });

  test('changing the password signs other sessions out', async ({ page, request }) => {
    const email = `e2e-pwd-${Date.now()}@example.com`;
    const reg = await request.post(`${API}/auth/register`, {
      data: { email, password: PASSWORD, name: 'E2E Password', company: 'E2E Org' },
    });
    expect(reg.status()).toBe(201);
    const otherSession = await loginApi(request, email, PASSWORD);

    await loginViaUi(page, email, PASSWORD);
    await page.goto('/settings/security');
    const newPassword = 'An0ther!Passw0rd#2';
    await page.getByLabel('Current password').fill(PASSWORD);
    await page.getByLabel('New password').fill(newPassword);
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Password updated' })).toBeVisible();

    const stale = await request.post(`${API}/auth/refresh`, { data: { refreshToken: otherSession.refreshToken } });
    expect(stale.status()).toBe(401);
    const relogin = await request.post(`${API}/auth/login`, { data: { email, password: newPassword } });
    expect(relogin.status()).toBe(200);
  });

  test('the admin LLM connection test reports its result', async ({ page }) => {
    await loginViaUi(page);
    await page.goto('/admin/llm');
    // Nothing is saved: the test uses the values currently typed into the form.
    await page.getByLabel('Provider').selectOption('custom');
    await page.getByLabel('Base URL').fill('http://127.0.0.1:9/v1');
    await page.getByRole('button', { name: 'Test connection' }).click();
    await expect(page.getByText('LLM provider test failed').first()).toBeVisible({ timeout: 30000 });
  });

  test('the owner can clean up the embedding cache after confirming', async ({ page }) => {
    await loginViaUi(page);
    await page.goto('/admin/cache');
    await page.getByRole('button', { name: 'Clean up embeddings' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Clean up' }).click();
    await expect(page.getByText('Embedding cache cleaned up')).toBeVisible();
  });
});
