/**
 * ESG Reporting App - strict end-to-end user journey (live API)
 *
 * Unlike the broad smoke suites, every assertion here is exact: a user registers, edits
 * their profile, creates a project and activities, calculates emissions, generates a report
 * and manages it through the flat `/reports/:id` routes. Negative paths cover validation,
 * cross-account isolation and unauthenticated access.
 */
import axios, { AxiosInstance } from 'axios';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:2047';

const client = (token?: string): AxiosInstance =>
  axios.create({
    baseURL: `${BACKEND_URL}/api/v1`,
    timeout: 60000,
    validateStatus: () => true,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

async function registerAndLogin(label: string) {
  const anon = client();
  const user = {
    email: `journey-${label}-${Date.now()}@example.com`,
    password: 'Str0ng!Passw0rd#1',
    name: `Journey ${label}`,
    company: 'Journey Org',
  };
  const reg = await anon.post('/auth/register', user);
  expect(reg.status).toBe(201);
  const login = await anon.post('/auth/login', { email: user.email, password: user.password });
  expect(login.status).toBe(200);
  return { user, api: client(login.data.data.token) };
}

describe('Strict user journey', () => {
  let owner: AxiosInstance;
  let stranger: AxiosInstance;
  let projectId = '';
  let reportId = '';
  const activityIds: string[] = [];

  beforeAll(async () => {
    owner = (await registerAndLogin('owner')).api;
    stranger = (await registerAndLogin('stranger')).api;
  });

  describe('profile', () => {
    it('updates name and organization and returns the new values', async () => {
      const res = await owner.put('/auth/me', { name: '  Renamed Journey  ', company: 'Renamed Org' });
      expect(res.status).toBe(200);
      expect(res.data.data).toMatchObject({ name: 'Renamed Journey', company: 'Renamed Org' });

      const me = await owner.get('/auth/me');
      expect(me.data.data).toMatchObject({ name: 'Renamed Journey', company: 'Renamed Org' });
    });

    it.each([
      [{ name: '' }, 'empty name'],
      [{ name: '   ' }, 'blank name'],
      [{ name: 'x'.repeat(300) }, 'over-long name'],
      [{ name: { $gt: '' } }, 'object name'],
      [{ company: 42 }, 'numeric company'],
    ])('rejects %j (%s)', async (body, _label) => {
      const res = await owner.put('/auth/me', body);
      expect(res.status).toBe(400);
      expect(res.data.success).toBe(false);
    });

    it('requires authentication', async () => {
      expect((await client().put('/auth/me', { name: 'Nope' })).status).toBe(401);
    });
  });

  describe('project, activities and calculation', () => {
    it('creates a project', async () => {
      const res = await owner.post('/projects', {
        name: `Journey Project ${Date.now()}`,
        description: 'Strict journey',
        baselineYear: 2024,
        reportingYear: 2025,
        reportingStandards: ['eu_cbam'],
      });
      expect(res.status).toBe(201);
      projectId = res.data.data.id;
      expect(projectId).toEqual(expect.any(String));
    });

    it('validates activity input', async () => {
      const res = await owner.post(`/activities/project/${projectId}`, { name: '', scope: 'scope9', quantity: -1 });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    });

    it('records scope 1 and scope 2 activities', async () => {
      const diesel = await owner.post(`/activities/project/${projectId}`, {
        name: 'Boiler diesel',
        scope: 'scope1',
        activityType: 'stationary_combustion',
        quantity: 2000,
        unit: 'liters',
        year: 2024,
      });
      expect(diesel.status).toBe(201);
      const power = await owner.post(`/activities/project/${projectId}`, {
        name: 'Grid electricity',
        scope: 'scope2',
        activityType: 'purchased_electricity',
        quantity: 120000,
        unit: 'kWh',
        year: 2024,
      });
      expect(power.status).toBe(201);
      activityIds.push(diesel.data.data.id, power.data.data.id);
    });

    it('refuses to generate a report before emissions are calculated', async () => {
      const res = await owner.post('/reports/generate', { projectId, standard: 'eu_cbam', format: 'pdf' });
      expect(res.status).toBe(400);
      expect(res.data.error.message).toMatch(/calculate/i);
    });

    it('calculates emissions for the whole project', async () => {
      const res = await owner.post(`/calculate/project/${projectId}/all`);
      expect(res.status).toBe(200);
      const totals = await owner.get(`/calculate/project/${projectId}/totals`);
      expect(totals.status).toBe(200);
      expect(res.data.data.summary).toMatchObject({ total: 2, calculated: 2, errors: 0 });
      // 2000 l diesel x 2.68 kgCO2e/l
      expect(Number(totals.data.data.scope1)).toBeCloseTo(5360, 0);
      expect(Number(totals.data.data.scope2)).toBeGreaterThan(0);
      expect(totals.data.data.pendingActivities).toBe(0);
    });
  });

  describe('reports (flat routes used by the UI)', () => {
    it('rejects a standard the project does not use', async () => {
      const res = await owner.post('/reports/generate', { projectId, standard: 'thai_esg', format: 'pdf' });
      expect(res.status).toBe(400);
    });

    it('generates a report', async () => {
      const res = await owner.post('/reports/generate', { projectId, standard: 'eu_cbam', format: 'pdf' });
      expect(res.status).toBeLessThan(300);
      reportId = res.data.data.id ?? res.data.data.reportId;
      expect(reportId).toEqual(expect.any(String));
    });

    it('lists it for the project with the fields the UI shows', async () => {
      const res = await owner.get(`/reports/project/${projectId}`);
      expect(res.status).toBe(200);
      const rows = Array.isArray(res.data.data) ? res.data.data : res.data.data.reports;
      const row = rows.find((r: { id: string }) => r.id === reportId);
      expect(row).toMatchObject({ standard: 'eu_cbam' });
      expect(row.name).toEqual(expect.any(String));
      expect(row).toHaveProperty('reportingYear');
    });

    it('fetches the report by id (not 404)', async () => {
      const res = await owner.get(`/reports/${reportId}`);
      expect(res.status).toBe(200);
      expect(res.data.data.id ?? res.data.data.report?.id).toBe(reportId);
    });

    it('serves the file, or demands MFA for privileged roles', async () => {
      const res = await owner.get(`/reports/${reportId}/download`, { responseType: 'arraybuffer' });
      expect([200, 403]).toContain(res.status);
      if (res.status === 200) {
        expect(Number(res.headers['content-length'] ?? res.data.byteLength)).toBeGreaterThan(0);
      } else {
        expect(Buffer.from(res.data).toString()).toMatch(/multi-factor|mfa/i);
      }
    });

    it('hides the report from other accounts', async () => {
      expect([403, 404]).toContain((await stranger.get(`/reports/${reportId}`)).status);
      expect([403, 404]).toContain((await stranger.delete(`/reports/${reportId}`)).status);
      expect([403, 404]).toContain((await stranger.get(`/reports/project/${projectId}`)).status);
      expect((await client().get(`/reports/${reportId}`)).status).toBe(401);
    });

    it('does not reveal unknown report ids and deletes the report', async () => {
      // Membership is checked before existence, so unknown ids look the same as foreign ones.
      expect([403, 404]).toContain((await owner.get('/reports/00000000-0000-4000-8000-000000000000')).status);
      expect((await owner.delete(`/reports/${reportId}`)).status).toBe(200);
      expect([403, 404]).toContain((await owner.get(`/reports/${reportId}`)).status);
    });
  });

  describe('isolation', () => {
    it('keeps another account away from the project and its activities', async () => {
      expect([403, 404]).toContain((await stranger.get(`/projects/${projectId}`)).status);
      expect([403, 404]).toContain((await stranger.get(`/activities/project/${projectId}`)).status);
      expect([403, 404]).toContain((await stranger.post(`/calculate/project/${projectId}/all`)).status);
    });
  });
});
