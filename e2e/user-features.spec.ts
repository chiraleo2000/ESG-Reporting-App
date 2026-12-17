import { test, expect, APIRequestContext } from '@playwright/test';
import { loginViaUi } from './helpers';

/**
 * Everyday user features exercised through the real UI against the running stack:
 *  - profile editing (persisted by the API),
 *  - notification preferences (persist across reloads),
 *  - Export Center (real downloads + history),
 *  - project details deep link and report details/download,
 *  - batch calculation from the workbench.
 * Each test registers its own user so shared demo data is never modified.
 */

const API = 'http://localhost:2047/api/v1';
const PASSWORD = 'Str0ng!Passw0rd#1';

async function createUser(request: APIRequestContext, label: string) {
  const email = `e2e-${label}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@example.com`;
  const reg = await request.post(`${API}/auth/register`, {
    data: { email, password: PASSWORD, name: `E2E ${label}`, company: 'E2E Org' },
  });
  expect(reg.status()).toBe(201);
  const login = await request.post(`${API}/auth/login`, { data: { email, password: PASSWORD } });
  expect(login.status()).toBe(200);
  const token = (await login.json()).data.token as string;
  return { email, token, headers: { Authorization: `Bearer ${token}` } };
}

async function seedProjectWithReport(request: APIRequestContext, headers: Record<string, string>) {
  const project = await request.post(`${API}/projects`, {
    headers,
    data: {
      name: 'E2E Feature Project',
      company: 'E2E Org',
      description: 'Created by the feature spec',
      baselineYear: 2024,
      reportingYear: 2025,
      reportingStandards: ['eu_cbam'],
    },
  });
  expect(project.status()).toBe(201);
  const projectId = (await project.json()).data.id as string;
  const activity = await request.post(`${API}/activities/project/${projectId}`, {
    headers,
    data: { name: 'Boiler diesel', scope: 'scope1', activityType: 'stationary_combustion', quantity: 1000, unit: 'l', year: 2024 },
  });
  expect(activity.status()).toBe(201);
  expect((await request.post(`${API}/calculate/project/${projectId}/all`, { headers })).status()).toBe(200);
  const report = await request.post(`${API}/reports/generate`, {
    headers,
    data: { projectId, standard: 'eu_cbam', format: 'pdf' },
  });
  expect(report.status()).toBe(201);
  return { projectId, reportId: (await report.json()).data.id as string };
}

test.describe('profile and preferences', () => {
  test('profile changes are saved through the API', async ({ page, request }) => {
    const user = await createUser(request, 'profile');
    await loginViaUi(page, user.email, PASSWORD);
    await page.goto('/settings/profile');

    await page.getByLabel('First Name').fill('Renamed');
    await page.getByLabel('Organization').fill('Renamed Org');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Profile saved.')).toBeVisible();

    const me = await request.get(`${API}/auth/me`, { headers: user.headers });
    expect((await me.json()).data).toMatchObject({ name: expect.stringContaining('Renamed'), company: 'Renamed Org' });

    // Email and role are read-only.
    await expect(page.getByLabel('Email')).toBeDisabled();
    await expect(page.getByLabel('Role')).toBeDisabled();
  });

  test('an empty name is rejected before reaching the API', async ({ page, request }) => {
    const user = await createUser(request, 'emptyname');
    await loginViaUi(page, user.email, PASSWORD);
    await page.goto('/settings/profile');
    await page.getByLabel('First Name').fill('');
    await page.getByLabel('Last Name').fill('');
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Please enter your name.' })).toBeVisible();
  });

  test('notification preferences persist across reloads', async ({ page, request }) => {
    const user = await createUser(request, 'prefs');
    await loginViaUi(page, user.email, PASSWORD);
    await page.goto('/settings/notifications');

    const firstEmail = page.getByRole('checkbox', { name: 'Email' }).first();
    await expect(firstEmail).toBeChecked();
    await firstEmail.uncheck();
    await page.getByRole('button', { name: 'Save Changes' }).click();
    await expect(page.getByText('Preferences saved on this device.')).toBeVisible();

    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Email' }).first()).not.toBeChecked();
  });
});

test.describe('export center', () => {
  test('exports emission factors, lists the export and keeps history after reload', async ({ page, request }) => {
    const user = await createUser(request, 'export');
    await loginViaUi(page, user.email, PASSWORD);
    await page.goto('/export');

    await expect(page.getByText('No exports yet')).toBeVisible();
    await page.getByRole('button', { name: /Emission Factors/ }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export Selected Data' }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^emission-factors-\d{4}-\d{2}-\d{2}\.(csv|json)$/);
    await expect(page.getByText(/Download started/)).toBeVisible();
    // Exactly one history row (the filename cell; the "Remove ..." button cell is excluded).
    const fileCell = page.getByRole('cell', { name: /^emission-factors-\d{4}-\d{2}-\d{2}\.(csv|json)$/ });
    await expect(fileCell).toHaveCount(1);

    await page.reload();
    await expect(fileCell).toHaveCount(1);

    await page.getByRole('button', { name: 'Clear history' }).click();
    await expect(page.getByText('No exports yet')).toBeVisible();
  });

  test('project data needs a project to be chosen', async ({ page, request }) => {
    const user = await createUser(request, 'exportproject');
    await loginViaUi(page, user.email, PASSWORD);
    await page.goto('/export');
    await page.getByRole('button', { name: /Audit Logs/ }).click();
    await page.getByRole('button', { name: 'Export Selected Data' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Choose one project' })).toBeVisible();
  });
});

test.describe('projects, reports and calculations', () => {
  test('project details open from a deep link', async ({ page, request }) => {
    const user = await createUser(request, 'details');
    const { projectId } = await seedProjectWithReport(request, user.headers);
    await loginViaUi(page, user.email, PASSWORD);

    await page.goto(`/projects/${projectId}`);
    const details = page.getByTestId('project-details');
    await expect(details).toBeVisible();
    await expect(details).toContainText('2024');
    await expect(page.getByRole('dialog')).toContainText('E2E Feature Project');
  });

  test('a report can be viewed and downloaded (or explains the MFA requirement)', async ({ page, request }) => {
    const user = await createUser(request, 'report');
    await seedProjectWithReport(request, user.headers);
    await loginViaUi(page, user.email, PASSWORD);
    await page.goto('/reports');

    await page.getByRole('button', { name: /^View / }).first().click();
    const details = page.getByTestId('report-details');
    await expect(details).toBeVisible();
    await expect(details).toContainText('EU CBAM');
    await expect(details).toContainText('Total emissions');

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 10000 }).catch(() => null),
      page.getByRole('dialog').getByRole('button', { name: 'Download' }).click(),
    ]);
    if (!download) {
      await expect(page.getByText(/two-factor authentication/i).first()).toBeVisible();
    }
  });

  test('a draft report (required fields missing) can be opened to read its validation notes', async ({ page, request }) => {
    const user = await createUser(request, 'draft');
    const project = await request.post(`${API}/projects`, {
      headers: user.headers,
      data: { name: 'Draft Project', baselineYear: 2024, reportingYear: 2025, reportingStandards: ['eu_cbam'] },
    });
    const projectId = (await project.json()).data.id as string;
    await request.post(`${API}/activities/project/${projectId}`, {
      headers: user.headers,
      data: { name: 'Power', scope: 'scope2', activityType: 'purchased_electricity', quantity: 500, unit: 'kWh', year: 2024 },
    });
    expect((await request.post(`${API}/calculate/project/${projectId}/all`, { headers: user.headers })).status()).toBe(200);
    const report = await request.post(`${API}/reports/generate`, {
      headers: user.headers,
      data: { projectId, standard: 'eu_cbam', format: 'pdf' },
    });
    expect(report.status()).toBe(201);

    await loginViaUi(page, user.email, PASSWORD);
    await page.goto('/reports');
    await page.getByRole('button', { name: /^View / }).first().click();
    const details = page.getByTestId('report-details');
    await expect(details).toContainText('Validation notes');
    // Drafts cannot be downloaded.
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Download' })).toHaveCount(0);
  });

  test('batch calculation runs for the chosen project', async ({ page, request }) => {
    const user = await createUser(request, 'batch');
    const project = await request.post(`${API}/projects`, {
      headers: user.headers,
      data: { name: 'Batch Project', baselineYear: 2024, reportingYear: 2025, reportingStandards: ['eu_cbam'] },
    });
    const projectId = (await project.json()).data.id as string;
    await request.post(`${API}/activities/project/${projectId}`, {
      headers: user.headers,
      data: { name: 'Power', scope: 'scope2', activityType: 'purchased_electricity', quantity: 5000, unit: 'kWh', year: 2024 },
    });

    await loginViaUi(page, user.email, PASSWORD);
    await page.goto('/calculations/batch');
    await page.getByLabel('Select Project').selectOption(projectId);
    await page.getByRole('button', { name: 'Start Batch Calculation' }).click();
    await expect(page.getByText('Batch calculation completed.')).toBeVisible();

    const totals = await request.get(`${API}/calculate/project/${projectId}/totals`, { headers: user.headers });
    expect((await totals.json()).data.scope2).toBeGreaterThan(0);
  });
});
