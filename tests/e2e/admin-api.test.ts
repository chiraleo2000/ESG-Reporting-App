/**
 * ESG Reporting App - Administration & settings API (live)
 *
 * Exercises /api/v1/admin/* and /api/v1/settings/theme against a running stack:
 * access control, the common { success, data } / { success: false, error } envelope,
 * validation, secret masking, audit trail and the user lifecycle.
 */
import axios, { AxiosInstance } from 'axios';

const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:2047';
const ADMIN = { email: 'admin@esgdemo.com', password: 'Demo@123' };

describe('Administration & settings API', () => {
  let anon: AxiosInstance;
  let admin: AxiosInstance;
  let viewer: AxiosInstance;
  let adminId = '';
  const viewerUser = {
    email: `admin-api-viewer-${Date.now()}@example.com`,
    password: 'Str0ng!Passw0rd#1',
    name: 'Admin API Viewer',
  };
  let invitedId = '';

  const client = (token?: string) =>
    axios.create({
      baseURL: `${BACKEND_URL}/api/v1`,
      timeout: 30000,
      validateStatus: () => true,
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

  beforeAll(async () => {
    anon = client();
    const login = await anon.post('/auth/login', ADMIN);
    expect(login.status).toBe(200);
    admin = client(login.data.data.token);
    adminId = login.data.data.user.id;

    const reg = await anon.post('/auth/register', { ...viewerUser, company: 'Admin API Org' });
    expect(reg.status).toBeLessThan(300);
    const viewerLogin = await anon.post('/auth/login', { email: viewerUser.email, password: viewerUser.password });
    expect(viewerLogin.status).toBe(200);
    viewer = client(viewerLogin.data.data.token);
  });

  describe('access control', () => {
    it('rejects anonymous requests with the error envelope', async () => {
      const response = await anon.get('/admin/settings');
      expect(response.status).toBe(401);
      expect(response.data.success).toBe(false);
      expect(response.data.error.message).toEqual(expect.any(String));
    });

    it.each(['/admin/overview', '/admin/settings', '/admin/cache', '/admin/security', '/admin/users', '/admin/audit-logs'])(
      'forbids non-admin users from GET %s',
      async (path) => {
        const response = await viewer.get(path);
        expect(response.status).toBe(403);
        expect(response.data.success).toBe(false);
      }
    );

    it('lets any signed-in user read their own theme but not write org settings', async () => {
      expect((await viewer.get('/settings/theme')).status).toBe(200);
      const put = await viewer.put('/admin/settings/theme', { mode: 'dark' });
      expect(put.status).toBe(403);
    });
  });

  describe('overview, health and app info', () => {
    it('returns the system overview', async () => {
      const response = await admin.get('/admin/overview');
      expect(response.status).toBe(200);
      expect(response.data.success).toBe(true);
      expect(response.data.data.health.components.database.status).toBe('up');
      expect(response.data.data.app.version).toMatch(/^\d+\.\d+\.\d+/);
    });

    it('returns health and app info without leaking environment secrets', async () => {
      const health = await admin.get('/admin/health');
      expect(health.status).toBe(200);
      const info = await admin.get('/admin/app-info');
      expect(info.status).toBe(200);
      const text = JSON.stringify([health.data, info.data]);
      expect(text).not.toMatch(/JWT_SECRET|password=|postgres:\/\/[^*]*:[^*@]+@/i);
    });
  });

  describe('settings sections', () => {
    it('lists every section with defaults and never returns the LLM key', async () => {
      const response = await admin.get('/admin/settings');
      expect(response.status).toBe(200);
      const sections = response.data.data;
      for (const name of ['theme', 'database', 'llm', 'cache', 'security']) expect(sections[name]).toBeDefined();
      expect(sections.llm.apiKey).toBeNull();
    });

    it('validates input with field-level details (422)', async () => {
      const response = await admin.put('/admin/settings/cache', { defaultTtlSeconds: 1 });
      expect(response.status).toBe(422);
      expect(response.data.success).toBe(false);
      expect(JSON.stringify(response.data)).toMatch(/defaultTtlSeconds/);
    });

    it('rejects unknown sections and unknown fields', async () => {
      expect((await admin.get('/admin/settings/nope')).status).toBeGreaterThanOrEqual(400);
      expect((await admin.put('/admin/settings/cache', { enabled: true, bogus: 1 })).status).toBe(422);
    });

    it('saves a cache change, applies it, and restores the original', async () => {
      const before = (await admin.get('/admin/settings/cache')).data.data;
      const update = await admin.put('/admin/settings/cache', { defaultTtlSeconds: before.defaultTtlSeconds === 1234 ? 1235 : 1234 });
      expect(update.status).toBe(200);
      expect(update.data.success).toBe(true);
      const restore = await admin.put('/admin/settings/cache', { defaultTtlSeconds: before.defaultTtlSeconds });
      expect(restore.status).toBe(200);
      expect(restore.data.data.defaultTtlSeconds).toBe(before.defaultTtlSeconds);
    });

    it('stores an LLM API key encrypted and only returns a masked hint', async () => {
      const original = (await admin.get('/admin/settings/llm')).data.data;
      const secret = 'sk-live-TESTKEY-1234567890abcd';
      const save = await admin.put('/admin/settings/llm', { provider: 'ollama', model: 'llama3', apiKey: secret });
      expect(save.status).toBe(200);
      expect(JSON.stringify(save.data)).not.toContain(secret);
      expect(save.data.data.apiKeyConfigured).toBe(true);
      expect(save.data.data.apiKeyMasked).toMatch(/abcd$/);

      const read = await admin.get('/admin/settings/llm');
      expect(JSON.stringify(read.data)).not.toContain(secret);

      // Restore the original provider and model, and remove the test key.
      const clear = await admin.put('/admin/settings/llm', { provider: original.provider, model: original.model, apiKey: '' });
      expect(clear.status).toBe(200);
      expect(clear.data.data.apiKeyConfigured).toBe(false);
    });

    it('reports a failed LLM connection test as data, not as a server error', async () => {
      const response = await admin.post('/admin/llm/test', { provider: 'custom', baseUrl: 'http://127.0.0.1:9/v1' });
      expect(response.status).toBe(200);
      expect(response.data.data.ok).toBe(false);
    });
  });

  describe('database, cache and security views', () => {
    it('shows the database status with a masked connection and passes the connection test', async () => {
      const status = await admin.get('/admin/database');
      expect(status.status).toBe(200);
      expect(JSON.stringify(status.data)).not.toMatch(/:\/\/[^/\s"]*:[^@\s"*]+@/);
      const test = await admin.post('/admin/database/test');
      expect(test.status).toBe(200);
      expect(test.data.data.ok).toBe(true);
    });

    it('returns cache statistics and a clear action that spares sessions', async () => {
      const stats = await admin.get('/admin/cache');
      expect(stats.status).toBe(200);
      expect(Array.isArray(stats.data.data.clearableScopes)).toBe(true);
      expect(stats.data.data.clearableScopes).not.toContain('blacklist');
      const clear = await admin.post('/admin/cache/clear', { scope: 'grid' });
      expect(clear.status).toBe(200);
      expect((await admin.post('/admin/cache/clear', { scope: 'blacklist' })).status).toBe(422);
    });

    it('returns the read-only security overview', async () => {
      const response = await admin.get('/admin/security');
      expect(response.status).toBe(200);
      expect(response.data.data.rateLimit).toBeDefined();
      expect(response.data.data.cors).toBeDefined();
    });
  });

  describe('users and roles', () => {
    it('lists users with pagination', async () => {
      const response = await admin.get('/admin/users', { params: { limit: 5 } });
      expect(response.status).toBe(200);
      expect(Array.isArray(response.data.data)).toBe(true);
      expect(response.data.pagination).toBeDefined();
      expect(JSON.stringify(response.data)).not.toMatch(/password_hash|passwordHash/);
    });

    it('invites a user, rejects duplicates and shows a temporary password once', async () => {
      const email = `admin-api-invited-${Date.now()}@example.com`;
      const invite = await admin.post('/admin/users', { email, name: 'Invited Person', role: 'editor' });
      expect(invite.status).toBe(201);
      expect(invite.data.data.temporaryPassword).toEqual(expect.any(String));
      invitedId = invite.data.data.user.id;

      expect((await admin.post('/admin/users', { email, name: 'Dup', role: 'viewer' })).status).toBe(409);
      expect((await admin.post('/admin/users', { email: 'not-an-email', name: '', role: 'viewer' })).status).toBe(422);

      const list = await admin.get('/admin/users', { params: { search: email } });
      expect(JSON.stringify(list.data)).not.toContain(invite.data.data.temporaryPassword);
    });

    it('changes the role and deactivates the invited user', async () => {
      const role = await admin.patch(`/admin/users/${invitedId}`, { role: 'auditor' });
      expect(role.status).toBe(200);
      const off = await admin.patch(`/admin/users/${invitedId}`, { isActive: false });
      expect(off.status).toBe(200);
      const reset = await admin.post(`/admin/users/${invitedId}/reset-password`);
      expect(reset.status).toBe(200);
      expect(reset.data.data.temporaryPassword).toEqual(expect.any(String));
    });

    it('stops a deactivated user\'s existing access token immediately and honours role changes', async () => {
      const email = `admin-api-revoked-${Date.now()}@example.com`;
      const invite = await admin.post('/admin/users', { email, name: 'Revoked Person', role: 'editor' });
      expect(invite.status).toBe(201);
      const userId = invite.data.data.user.id;

      const login = await anon.post('/auth/login', { email, password: invite.data.data.temporaryPassword });
      expect(login.status).toBe(200);
      const user = client(login.data.data.token);
      expect((await user.get('/auth/me')).status).toBe(200);

      // A role change takes effect on the next request (token still says "editor").
      expect((await admin.patch(`/admin/users/${userId}`, { role: 'viewer' })).status).toBe(200);
      expect((await user.get('/admin/users')).status).toBe(403);

      expect((await admin.patch(`/admin/users/${userId}`, { isActive: false })).status).toBe(200);
      const after = await user.get('/auth/me');
      expect(after.status).toBe(401);
      expect(after.data.success).toBe(false);
      expect((await anon.post('/auth/login', { email, password: invite.data.data.temporaryPassword })).status).toBeGreaterThanOrEqual(400);

      // Re-activating restores access without a new token.
      expect((await admin.patch(`/admin/users/${userId}`, { isActive: true })).status).toBe(200);
      expect((await user.get('/auth/me')).status).toBe(200);
    });

    it('never lets an administrator demote or deactivate themselves', async () => {
      expect((await admin.patch(`/admin/users/${adminId}`, { isActive: false })).status).toBeGreaterThanOrEqual(400);
      expect((await admin.patch(`/admin/users/${adminId}`, { role: 'viewer' })).status).toBeGreaterThanOrEqual(400);
    });

    it('rejects malformed ids', async () => {
      expect((await admin.patch('/admin/users/not-a-uuid', { isActive: false })).status).toBe(422);
    });
  });

  describe('audit trail', () => {
    it('records the changes made above without secrets', async () => {
      const response = await admin.get('/admin/audit-logs', { params: { limit: 50 } });
      expect(response.status).toBe(200);
      const text = JSON.stringify(response.data);
      expect(text).not.toContain('sk-live-TESTKEY');
      expect(text).not.toContain('Str0ng!Passw0rd#1');
      expect(response.data.data.length).toBeGreaterThan(0);
    });
  });

  describe('personal theme', () => {
    it('round-trips a personal preference and falls back to the organization default', async () => {
      const put = await viewer.put('/settings/theme', { accent: 'violet', density: 'compact' });
      expect(put.status).toBe(200);
      expect(put.data.data.effective.accent).toBe('violet');
      const get = await viewer.get('/settings/theme');
      expect(get.data.data.user.density).toBe('compact');

      expect((await viewer.put('/settings/theme', { accent: 'not-a-colour' })).status).toBe(422);
      expect((await viewer.put('/settings/theme', { brandColor: 'red' })).status).toBe(422);

      const reset = await viewer.delete('/settings/theme');
      expect(reset.status).toBe(200);
      expect(reset.data.data.user).toBeNull();
    });
  });
});
