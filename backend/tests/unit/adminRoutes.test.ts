/**
 * HTTP-level checks for /api/v1/admin/* and /api/v1/settings/*:
 * role enforcement, validation envelopes, audit logging and secret handling.
 */
import jwt from 'jsonwebtoken';
import request from 'supertest';

jest.mock('../../src/services/adminService', () => ({
  ...jest.requireActual('../../src/services/adminService'),
  getSystemHealth: jest.fn(),
  getSecurityOverview: jest.fn(),
  listUsers: jest.fn(),
  inviteUser: jest.fn(),
  updateUserAccess: jest.fn(),
  resetUserPassword: jest.fn(),
  clearCache: jest.fn(),
  getCacheStats: jest.fn(),
  testDatabaseConnection: jest.fn(),
  getDatabaseStatus: jest.fn(),
  testLlmConnection: jest.fn(),
  listAuditLogs: jest.fn(),
}));
jest.mock('../../src/services/settingsService', () => ({
  ...jest.requireActual('../../src/services/settingsService'),
  getAllSections: jest.fn(),
  getSection: jest.fn(),
  updateSection: jest.fn(),
  getEffectiveTheme: jest.fn(),
  setUserTheme: jest.fn(),
  resetUserTheme: jest.fn(),
}));
jest.mock('../../src/services/auditService', () => ({
  ...jest.requireActual('../../src/services/auditService'),
  logSecurityEvent: jest.fn().mockResolvedValue('audit-id'),
}));
jest.mock('../../src/config/redis', () => ({
  redis: {
    exists: jest.fn().mockResolvedValue(0),
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue('OK'),
    setex: jest.fn().mockResolvedValue('OK'),
    del: jest.fn().mockResolvedValue(1),
    ping: jest.fn().mockResolvedValue('PONG'),
    quit: jest.fn().mockResolvedValue('OK'),
    disconnect: jest.fn(),
  },
  cacheKeys: {
    tokenBlacklist: (token: string) => `blacklist:${token}`,
  },
  cache: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
    delPattern: jest.fn().mockResolvedValue(undefined),
    exists: jest.fn().mockResolvedValue(false),
    healthCheck: jest.fn().mockResolvedValue(true),
    close: jest.fn().mockResolvedValue(undefined),
  },
  redisClient: {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
    setex: jest.fn().mockResolvedValue(undefined),
    keys: { tokenBlacklist: (token: string) => `blacklist:${token}` },
  },
  cacheGet: jest.fn().mockResolvedValue(null),
  cacheSet: jest.fn().mockResolvedValue(undefined),
  cacheDel: jest.fn().mockResolvedValue(undefined),
  cacheExists: jest.fn().mockResolvedValue(false),
  cacheDelPattern: jest.fn().mockResolvedValue(undefined),
}));

import app from '../../src/app';
import { setCachedUserStatus, clearUserStatusCache } from '../../src/config/userStatusCache';
import * as admin from '../../src/services/adminService';
import * as settings from '../../src/services/settingsService';
import { logSecurityEvent } from '../../src/services/auditService';

const secret = process.env.JWT_SECRET as string;
const tokenFor = (role: string, active = true) => {
  // The auth middleware re-checks the account in the database; seed the status cache so these
  // HTTP-level tests exercise the routes without a live database.
  setCachedUserStatus('u-1', { isActive: active, role });
  return jwt.sign(
    { id: 'u-1', userId: 'u-1', email: `${role}@example.com`, name: role, role, signatureAuthorized: false },
    secret,
    { expiresIn: '5m' }
  );
};
const auth = (role: string, active = true) => ({ Authorization: `Bearer ${tokenFor(role, active)}` });
const USER_ID = '0b8fa5d5-0c4e-4b8e-a6f0-3b8e9a1c2d3e';

beforeEach(() => {
  jest.clearAllMocks();
  clearUserStatusCache();
});

describe('admin API: access control', () => {
  const endpoints: Array<[string, string]> = [
    ['get', '/api/v1/admin/overview'],
    ['get', '/api/v1/admin/health'],
    ['get', '/api/v1/admin/settings'],
    ['get', '/api/v1/admin/settings/llm'],
    ['put', '/api/v1/admin/settings/cache'],
    ['get', '/api/v1/admin/database'],
    ['post', '/api/v1/admin/database/test'],
    ['post', '/api/v1/admin/llm/test'],
    ['get', '/api/v1/admin/cache'],
    ['post', '/api/v1/admin/cache/clear'],
    ['get', '/api/v1/admin/security'],
    ['get', '/api/v1/admin/audit-logs'],
    ['get', '/api/v1/admin/users'],
    ['post', '/api/v1/admin/users'],
    ['patch', `/api/v1/admin/users/${USER_ID}`],
  ];

  it.each(endpoints)('%s %s requires authentication', async (method, url) => {
    const res = await (request(app) as any)[method](url);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
  });

  it.each(['viewer', 'editor', 'auditor', 'director'])('forbids the %s role', async (role) => {
    for (const [method, url] of endpoints) {
      const res = await (request(app) as any)[method](url).set(auth(role));
      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    }
  });

  it('rejects a still-valid token once the account has been deactivated', async () => {
    const res = await request(app).get('/api/v1/admin/health').set(auth('owner', false));
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, error: { code: 'UNAUTHORIZED' } });
    expect(admin.getSystemHealth).not.toHaveBeenCalled();
  });

  it('uses the current database role instead of the role baked into the token', async () => {
    const token = tokenFor('owner');
    setCachedUserStatus('u-1', { isActive: true, role: 'viewer' });
    const res = await request(app).get('/api/v1/admin/health').set({ Authorization: `Bearer ${token}` });
    expect(res.status).toBe(403);
  });

  it('lets owners in', async () => {
    (admin.getSystemHealth as jest.Mock).mockResolvedValue({ status: 'healthy' });
    const res = await request(app).get('/api/v1/admin/health').set(auth('owner'));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { status: 'healthy' } });
  });
});

describe('admin API: settings', () => {
  it('returns every section in the success envelope', async () => {
    (settings.getAllSections as jest.Mock).mockResolvedValue({ theme: {}, llm: { apiKey: null, apiKeyConfigured: true, apiKeyMasked: '••••1234' } });
    const res = await request(app).get('/api/v1/admin/settings').set(auth('owner'));
    expect(res.status).toBe(200);
    expect(res.body.data.llm.apiKey).toBeNull();
    expect(JSON.stringify(res.body)).not.toMatch(/sk-/);
  });

  it('rejects unknown sections', async () => {
    const res = await request(app).get('/api/v1/admin/settings/nope').set(auth('owner'));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects invalid values and unknown keys with field details', async () => {
    const res = await request(app)
      .put('/api/v1/admin/settings/cache')
      .set(auth('owner'))
      .send({ defaultTtlSeconds: 1, surprise: true });
    expect(res.status).toBe(422);
    expect(res.body.error.details.length).toBeGreaterThan(0);
    expect(settings.updateSection).not.toHaveBeenCalled();
  });

  it('saves, audits the changed field names only, and never audits secret values', async () => {
    (settings.updateSection as jest.Mock).mockResolvedValue({
      settings: { provider: 'openai', apiKey: null, apiKeyConfigured: true, apiKeyMasked: '••••9999' },
      changed: ['provider', 'apiKey'],
    });
    const res = await request(app)
      .put('/api/v1/admin/settings/llm')
      .set(auth('owner'))
      .send({ provider: 'openai', apiKey: 'sk-super-secret-9999' });

    expect(res.status).toBe(200);
    expect(res.body.meta.changed).toEqual(['provider', 'apiKey']);
    expect(JSON.stringify(res.body)).not.toContain('sk-super-secret');

    expect(settings.updateSection).toHaveBeenCalledWith('llm', { provider: 'openai', apiKey: 'sk-super-secret-9999' }, 'u-1');
    const auditCall = (logSecurityEvent as jest.Mock).mock.calls[0][0];
    expect(auditCall).toMatchObject({ entityType: 'system_settings', entityId: 'llm', details: { changed: ['provider', 'apiKey'] } });
    expect(JSON.stringify(auditCall)).not.toContain('sk-super-secret');
  });
});

describe('admin API: operations', () => {
  it('clears a cache scope and audits it', async () => {
    (admin.clearCache as jest.Mock).mockResolvedValue({ scope: 'grid', deleted: 4 });
    const res = await request(app).post('/api/v1/admin/cache/clear').set(auth('owner')).send({ scope: 'grid' });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ scope: 'grid', deleted: 4 });
    expect((logSecurityEvent as jest.Mock).mock.calls[0][0]).toMatchObject({ action: 'DELETE', entityType: 'cache', entityId: 'grid' });
  });

  it('refuses to clear an unknown scope (e.g. the token blacklist)', async () => {
    const res = await request(app).post('/api/v1/admin/cache/clear').set(auth('owner')).send({ scope: 'blacklist' });
    expect(res.status).toBe(422);
    expect(admin.clearCache).not.toHaveBeenCalled();
  });

  it('tests the LLM connection and returns a failed test as data, not as an HTTP error', async () => {
    (admin.testLlmConnection as jest.Mock).mockResolvedValue({ ok: false, provider: 'openai', message: 'rejected' });
    const res = await request(app).post('/api/v1/admin/llm/test').set(auth('owner')).send({ provider: 'openai' });
    expect(res.status).toBe(200);
    expect(res.body.data.ok).toBe(false);
  });

  it('lists users with pagination', async () => {
    (admin.listUsers as jest.Mock).mockResolvedValue({ rows: [{ id: USER_ID }], total: 41 });
    const res = await request(app).get('/api/v1/admin/users?page=2&limit=20&status=active').set(auth('owner'));
    expect(res.status).toBe(200);
    expect(res.body.pagination).toMatchObject({ page: 2, limit: 20, total: 41, totalPages: 3 });
    expect(admin.listUsers).toHaveBeenCalledWith(expect.objectContaining({ page: 2, limit: 20, status: 'active' }));
  });

  it('validates the invite body', async () => {
    const res = await request(app).post('/api/v1/admin/users').set(auth('owner')).send({ email: 'nope', name: '', role: 'god' });
    expect(res.status).toBe(422);
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['email', 'name', 'role']));
  });

  it('creates a user, returns the temporary password once and audits without it', async () => {
    (admin.inviteUser as jest.Mock).mockResolvedValue({ user: { id: USER_ID, email: 'new@example.com' }, temporaryPassword: 'Temp-Pass-123!' });
    const res = await request(app)
      .post('/api/v1/admin/users')
      .set(auth('owner'))
      .send({ email: 'New@Example.com', name: 'New User', role: 'editor' });
    expect(res.status).toBe(201);
    expect(res.body.data.temporaryPassword).toBe('Temp-Pass-123!');
    expect(JSON.stringify((logSecurityEvent as jest.Mock).mock.calls)).not.toContain('Temp-Pass-123!');
    expect(admin.inviteUser).toHaveBeenCalledWith(expect.objectContaining({ email: 'new@example.com' }));
  });

  it('requires a role or isActive when updating a user', async () => {
    const res = await request(app).patch(`/api/v1/admin/users/${USER_ID}`).set(auth('owner')).send({});
    expect(res.status).toBe(422);
  });

  it('rejects malformed user ids', async () => {
    const res = await request(app).patch('/api/v1/admin/users/not-a-uuid').set(auth('owner')).send({ isActive: false });
    expect(res.status).toBe(422);
  });

  it('only audits real changes', async () => {
    (admin.updateUserAccess as jest.Mock).mockResolvedValue({ user: { id: USER_ID }, changes: {} });
    await request(app).patch(`/api/v1/admin/users/${USER_ID}`).set(auth('owner')).send({ isActive: true });
    expect(logSecurityEvent).not.toHaveBeenCalled();

    (admin.updateUserAccess as jest.Mock).mockResolvedValue({ user: { id: USER_ID }, changes: { isActive: { from: true, to: false } } });
    const res = await request(app).patch(`/api/v1/admin/users/${USER_ID}`).set(auth('owner')).send({ isActive: false });
    expect(res.status).toBe(200);
    expect(logSecurityEvent).toHaveBeenCalledTimes(1);
  });

  it('paginates the system audit log', async () => {
    (admin.listAuditLogs as jest.Mock).mockResolvedValue({ rows: [], total: 0 });
    const res = await request(app).get('/api/v1/admin/audit-logs?limit=500').set(auth('owner'));
    expect(res.status).toBe(422);
    const ok = await request(app).get('/api/v1/admin/audit-logs?action=UPDATE').set(auth('owner'));
    expect(ok.status).toBe(200);
    expect(ok.body.pagination).toMatchObject({ page: 1, limit: 25 });
  });
});

describe('settings API: per-user theme (any authenticated user)', () => {
  const effective = { organization: {}, user: { mode: 'dark' }, effective: { mode: 'dark' } };

  it('requires authentication', async () => {
    expect((await request(app).get('/api/v1/settings/theme')).status).toBe(401);
  });

  it('lets a viewer read and save their own preference', async () => {
    (settings.getEffectiveTheme as jest.Mock).mockResolvedValue(effective);
    (settings.setUserTheme as jest.Mock).mockResolvedValue(effective);
    expect((await request(app).get('/api/v1/settings/theme').set(auth('viewer'))).status).toBe(200);

    const res = await request(app).put('/api/v1/settings/theme').set(auth('viewer')).send({ mode: 'dark', accent: 'ocean' });
    expect(res.status).toBe(200);
    expect(settings.setUserTheme).toHaveBeenCalledWith('u-1', { mode: 'dark', accent: 'ocean' });
  });

  it('rejects invalid colours and unknown keys', async () => {
    const bad = await request(app).put('/api/v1/settings/theme').set(auth('viewer')).send({ brandColor: 'blue' });
    expect(bad.status).toBe(422);
    const extra = await request(app).put('/api/v1/settings/theme').set(auth('viewer')).send({ role: 'owner' });
    expect(extra.status).toBe(422);
  });

  it('resets to the organisation default', async () => {
    (settings.resetUserTheme as jest.Mock).mockResolvedValue({ ...effective, user: null });
    const res = await request(app).delete('/api/v1/settings/theme').set(auth('viewer'));
    expect(res.status).toBe(200);
    expect(res.body.data.user).toBeNull();
  });
});
