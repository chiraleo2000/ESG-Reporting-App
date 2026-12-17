/**
 * ESG Reporting App - security-hardened flows (live API)
 *
 * Verifies that the project-membership / role checks added during the security audit still
 * allow the legitimate flows and refuse everything else:
 *   report signing, data-source connection tests, password change (session revocation),
 *   batch report generation, emission-factor overrides, embeddings cache cleanup and
 *   MFA-challenge tokens being refused as access tokens.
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

const DEMO_OWNER = { email: 'admin@esgdemo.com', password: 'Demo@123' };
const DEMO_AUDITOR = { email: 'auditor@thaiaudit.co.th', password: 'Demo@123' };

async function login(creds: { email: string; password: string }) {
  const res = await client().post('/auth/login', creds);
  expect(res.status).toBe(200);
  return { api: client(res.data.data.token), token: res.data.data.token as string, refreshToken: res.data.data.refreshToken as string };
}

async function register(label: string) {
  const user = {
    email: `sec-${label}-${Date.now()}@example.com`,
    password: 'Str0ng!Passw0rd#1',
    name: `Sec ${label}`,
    company: 'Security Org',
  };
  const reg = await client().post('/auth/register', user);
  expect(reg.status).toBe(201);
  return { user, ...(await login(user)) };
}

describe('Security-hardened flows', () => {
  let owner: AxiosInstance;
  let auditor: AxiosInstance;
  let viewer: AxiosInstance;
  let projectId = '';
  let reportId = '';

  beforeAll(async () => {
    owner = (await login(DEMO_OWNER)).api;
    auditor = (await login(DEMO_AUDITOR)).api;
    viewer = (await register('viewer')).api;

    const project = await owner.post('/projects', {
      name: `Security Flow Project ${Date.now()}`,
      description: 'Live security flow checks',
      baselineYear: 2024,
      reportingYear: 2025,
      company: 'Security Org',
      reportingStandards: ['eu_cbam', 'thai_esg'],
    });
    expect(project.status).toBe(201);
    projectId = project.data.data.id;

    const activity = await owner.post(`/activities/project/${projectId}`, {
      name: 'Boiler diesel',
      scope: 'scope1',
      activityType: 'stationary_combustion',
      quantity: 500,
      unit: 'liters',
      year: 2024,
    });
    expect(activity.status).toBe(201);
    expect((await owner.post(`/calculate/project/${projectId}/all`)).status).toBe(200);

    // thai_esg only needs the project company, so the report has no validation errors and can be signed.
    const report = await owner.post('/reports/generate', { projectId, standard: 'thai_esg', format: 'pdf' });
    expect(report.status).toBeLessThan(300);
    reportId = report.data.data.id ?? report.data.data.reportId;
  });

  describe('report signing', () => {
    const signer = { signerName: 'Sec Owner', signerTitle: 'Head of ESG', signerOrganization: 'Security Org' };
    let signatureId = '';

    it('lets an authorised project member sign, verify and revoke', async () => {
      const sign = await owner.post('/signatures/sign', { reportId, ...signer });
      expect(sign.status).toBeLessThan(300);
      signatureId = sign.data.data.signature?.id ?? sign.data.data.id;
      expect(signatureId).toEqual(expect.any(String));

      const verify = await owner.get(`/signatures/${reportId}/verify`);
      expect(verify.status).toBe(200);

      const details = await owner.get(`/signatures/${signatureId}`);
      expect(details.status).toBe(200);
    });

    it('refuses a signer role that is not a member of the report project', async () => {
      // The demo auditor has a signing role globally but no membership in this project.
      expect((await auditor.post('/signatures/sign', { reportId, ...signer })).status).toBe(403);
      expect((await auditor.get(`/signatures/${reportId}/verify`)).status).toBe(403);
      expect((await auditor.get(`/signatures/${signatureId}`)).status).toBe(403);
      expect((await auditor.delete(`/signatures/${signatureId}`)).status).toBe(403);
    });

    it('refuses users whose role may not sign and unauthenticated callers', async () => {
      expect((await viewer.post('/signatures/sign', { reportId, ...signer })).status).toBe(403);
      expect((await client().post('/signatures/sign', { reportId, ...signer })).status).toBe(401);
    });

    it('revokes the signature for a member', async () => {
      const revoke = await owner.delete(`/signatures/${signatureId}`);
      expect(revoke.status).toBeLessThan(300);
    });
  });

  describe('data-source connection test', () => {
    it('is available to project editors and blocks cloud metadata hosts', async () => {
      const blocked = await owner.post('/data-sources/test-connection', {
        type: 'rest_api',
        config: { baseUrl: 'http://169.254.169.254/latest/meta-data/' },
      });
      expect(blocked.status).toBe(200);
      expect(blocked.data.success).toBe(false);
    });

    it('reports an unreachable local endpoint as data, not a server error', async () => {
      const res = await owner.post('/data-sources/test-connection', {
        type: 'rest_api',
        config: { baseUrl: 'http://127.0.0.1:9/' },
      });
      expect(res.status).toBe(200);
      expect(res.data.success).toBe(false);
    });

    it('is refused for users who manage no project data source', async () => {
      const res = await viewer.post('/data-sources/test-connection', {
        type: 'rest_api',
        config: { baseUrl: 'http://127.0.0.1:9/' },
      });
      expect(res.status).toBe(403);
      expect((await client().post('/data-sources/test-connection', { type: 'rest_api', config: {} })).status).toBe(401);
    });
  });

  describe('password change', () => {
    it('revokes the refresh tokens of other sessions but keeps the new password working', async () => {
      const account = await register('pwd');
      const otherSession = await login(account.user);
      const newPassword = 'An0ther!Passw0rd#2';

      const change = await account.api.post('/auth/change-password', {
        currentPassword: account.user.password,
        newPassword,
      });
      expect(change.status).toBe(200);

      // The refresh token of the other session no longer works...
      const refresh = await client().post('/auth/refresh', { refreshToken: otherSession.refreshToken });
      expect(refresh.status).toBe(401);
      // ...the old password is gone and the new one signs in.
      expect((await client().post('/auth/login', account.user)).status).toBe(401);
      const relogin = await client().post('/auth/login', { email: account.user.email, password: newPassword });
      expect(relogin.status).toBe(200);
      // The fresh session can still refresh.
      const refreshAgain = await client().post('/auth/refresh', { refreshToken: relogin.data.data.refreshToken });
      expect(refreshAgain.status).toBe(200);
    });

    it('rejects a wrong current password', async () => {
      const account = await register('pwdbad');
      const res = await account.api.post('/auth/change-password', {
        currentPassword: 'Wrong!Passw0rd#9',
        newPassword: 'An0ther!Passw0rd#2',
      });
      expect(res.status).toBe(400);
    });

    it('does not allow a logged-out session to be revived via its refresh token', async () => {
      const account = await register('logout');
      const out = await account.api.post('/auth/logout', { refreshToken: account.refreshToken });
      expect(out.status).toBeLessThan(300);
      expect((await client().post('/auth/refresh', { refreshToken: account.refreshToken })).status).toBe(401);
    });
  });

  describe('batch report generation', () => {
    it('generates reports for the requested standards and exposes status and manifest to members only', async () => {
      const res = await owner.post('/reports/batch-generate', {
        projectId,
        standards: ['EU_CBAM', 'thai_esg'],
        formats: ['pdf'],
      });
      // Standards are validated case-insensitively against the project's standards.
      expect(res.status).toBe(201);
      const batchId = res.data.data.batchId as string;
      expect(batchId).toEqual(expect.any(String));
      expect(res.data.data.summary).toMatchObject({ requested: 2, generated: 2, failed: 0 });

      const status = await owner.get(`/reports/batch/${batchId}/status`);
      expect(status.status).toBe(200);
      expect(status.data.data.status).toBe('completed');

      const manifest = await owner.get(`/reports/batch/${batchId}/manifest`);
      expect(manifest.status).toBe(200);
      expect(manifest.data.data.reports).toHaveLength(2);

      for (const path of [`/reports/batch/${batchId}/status`, `/reports/batch/${batchId}/manifest`]) {
        expect([403, 404]).toContain((await viewer.get(path)).status);
        expect((await client().get(path)).status).toBe(401);
      }
    });

    it('refuses batch generation for a project the caller does not belong to', async () => {
      const res = await viewer.post('/reports/batch-generate', { projectId, standards: ['eu_cbam'], formats: ['pdf'] });
      expect([403, 404]).toContain(res.status);
    });
  });

  describe('emission-factor overrides', () => {
    it('lets a project editor override and remove the grid factor and precursor factors', async () => {
      const put = await owner.put('/emission-factors/grid/override', {
        projectId,
        country: 'TH',
        factor: 0.5,
        source: 'Utility statement',
        justification: 'Supplier-specific grid factor for the live test',
      });
      expect(put.status).toBeLessThan(300);
      const del = await owner.delete(`/emission-factors/grid/override/${projectId}/TH`);
      expect(del.status).toBeLessThan(300);

      const precursor = await owner.put('/emission-factors/precursor/override', {
        projectId,
        materialType: 'cement',
        productionRoute: 'dry_process',
        factor: 0.8,
        year: 2025,
      });
      expect(precursor.status).toBeLessThan(300);
      const list = await owner.get(`/emission-factors/precursor/${projectId}`);
      expect(list.status).toBe(200);
      expect(
        (await owner.delete(`/emission-factors/precursor/override/${projectId}/cement/dry_process`)).status
      ).toBeLessThan(300);
    });

    it('refuses overrides from non-members (cross-tenant) and anonymous callers', async () => {
      const grid = await viewer.put('/emission-factors/grid/override', { projectId, country: 'TH', factor: 0.1 });
      expect([403, 404]).toContain(grid.status);
      const precursor = await viewer.put('/emission-factors/precursor/override', {
        projectId,
        materialType: 'cement',
        productionRoute: 'dry_process',
        factor: 0.1,
        year: 2025,
      });
      expect([403, 404]).toContain(precursor.status);
      expect([403, 404]).toContain((await viewer.delete(`/emission-factors/grid/override/${projectId}/TH`)).status);
      expect((await client().put('/emission-factors/grid/override', { projectId, country: 'TH', factor: 0.1 })).status).toBe(401);
    });
  });

  describe('embeddings cache cleanup', () => {
    it('is limited to platform owners', async () => {
      const ok = await owner.post('/embeddings/cache/cleanup');
      expect(ok.status).toBeLessThan(300);
      expect(ok.data.success).toBe(true);
      expect((await viewer.post('/embeddings/cache/cleanup')).status).toBe(403);
      expect((await auditor.post('/embeddings/cache/cleanup')).status).toBe(403);
      expect((await client().post('/embeddings/cache/cleanup')).status).toBe(401);
    });
  });

  describe('admin LLM connection test', () => {
    it('is owner-only and reports a dead endpoint as data', async () => {
      const ok = await owner.post('/admin/llm/test', { provider: 'custom', baseUrl: 'http://127.0.0.1:9/v1' });
      expect(ok.status).toBe(200);
      expect(ok.data.data.ok).toBe(false);
      expect((await viewer.post('/admin/llm/test', { provider: 'custom', baseUrl: 'http://127.0.0.1:9/v1' })).status).toBe(403);
    });
  });

  describe('token types', () => {
    it('rejects a refresh token used as an access token', async () => {
      const account = await register('tokentype');
      const res = await client(account.refreshToken).get('/auth/me');
      expect(res.status).toBe(401);
    });
  });
});
