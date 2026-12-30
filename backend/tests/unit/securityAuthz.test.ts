/**
 * Authorization regression tests (IDOR / privilege checks) found during the security audit:
 * routes that take a project or report id must verify project membership, purpose-bound
 * tokens must not work as access tokens, and cross-project endpoints are owner-only.
 */
import jwt from 'jsonwebtoken';
import request from 'supertest';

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
import { db } from '../../src/config/database';
import { setCachedUserStatus, clearUserStatusCache } from '../../src/config/userStatusCache';

const secret = process.env.JWT_SECRET as string;
const PROJECT_ID = '11111111-1111-4111-8111-111111111111';
const REPORT_ID = '22222222-2222-4222-8222-222222222222';

const tokenFor = (role: string, extra: Record<string, unknown> = {}) => {
  setCachedUserStatus('u-1', { isActive: true, role });
  return jwt.sign(
    { id: 'u-1', userId: 'u-1', email: `${role}@example.com`, name: role, role, signatureAuthorized: true, ...extra },
    secret,
    { expiresIn: '5m' }
  );
};
const auth = (role: string) => ({ Authorization: `Bearer ${tokenFor(role)}` });

beforeEach(() => {
  jest.restoreAllMocks();
  clearUserStatusCache();
  // No project membership / no matching rows anywhere
  jest.spyOn(db, 'queryOne').mockResolvedValue(null as never);
  jest.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
});

describe('purpose-bound tokens', () => {
  it('does not accept an MFA challenge token as a Bearer access token', async () => {
    setCachedUserStatus('u-1', { isActive: true, role: 'owner' });
    const challenge = jwt.sign({ userId: 'u-1', type: 'mfa_challenge' }, secret, { expiresIn: '5m' });
    const res = await request(app).get('/api/v1/auth/me').set({ Authorization: `Bearer ${challenge}` });
    expect(res.status).toBe(401);
  });
});

describe('project-scoped writes require membership', () => {
  it('PUT /emission-factors/grid/override is forbidden for non-members', async () => {
    const res = await request(app)
      .put('/api/v1/emission-factors/grid/override')
      .set(auth('editor'))
      .send({ projectId: PROJECT_ID, country: 'TH', year: 2025, factorKgCo2PerKwh: 0.1, source: 's', justification: 'long enough justification' });
    expect([403, 422]).toContain(res.status);
    expect(res.status).not.toBe(200);
    expect(res.status).not.toBe(201);
  });

  it('POST /reports/batch-generate is forbidden for non-members', async () => {
    const res = await request(app)
      .post('/api/v1/reports/batch-generate')
      .set(auth('editor'))
      .send({ projectId: PROJECT_ID, standards: ['EU_CBAM'], format: 'pdf' });
    expect([403, 422]).toContain(res.status);
  });

  it('GET /reports/batch/:id/manifest of an unknown batch is not disclosed', async () => {
    const res = await request(app).get(`/api/v1/reports/batch/${REPORT_ID}/manifest`).set(auth('viewer'));
    expect([403, 404]).toContain(res.status);
  });
});

describe('signatures are bound to the report project', () => {
  it('POST /signatures/sign is forbidden when the caller is not a member of the report project', async () => {
    // The report resolves to a project but the caller has no membership row there.
    (db.queryOne as jest.Mock).mockImplementation(async (sql: string) =>
      sql.includes('FROM reports') ? { project_id: PROJECT_ID } : null
    );
    const res = await request(app)
      .post('/api/v1/signatures/sign')
      .set(auth('owner'))
      .send({ reportId: REPORT_ID, signatureType: 'approval' });
    expect([403, 422]).toContain(res.status);
    expect(db.query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO signatures'), expect.anything());
  });

  it('GET /signatures/:id/verify does not leak signature info for reports the caller cannot access', async () => {
    const res = await request(app).get(`/api/v1/signatures/${REPORT_ID}/verify`).set(auth('viewer'));
    expect(res.status).toBe(403);
  });

  it('GET /signatures/:id returns 404/403 without membership', async () => {
    const res = await request(app).get(`/api/v1/signatures/${REPORT_ID}`).set(auth('viewer'));
    expect([403, 404]).toContain(res.status);
  });
});

describe('cross-project and outbound-request endpoints are restricted', () => {
  it.each(['viewer', 'editor', 'director'])('embeddings API is owner-only (%s forbidden)', async (role) => {
    const res = await request(app).get('/api/v1/embeddings/stats').set(auth(role));
    expect(res.status).toBe(403);
  });

  it('data source connection test requires a project editor role', async () => {
    const res = await request(app)
      .post('/api/v1/data-sources/test-connection')
      .set(auth('viewer'))
      .send({ type: 'rest_api', config: { baseUrl: 'http://169.254.169.254/' } });
    expect(res.status).toBe(403);
  });
});
