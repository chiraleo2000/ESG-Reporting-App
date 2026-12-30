/**
 * HTTP authz for /api/v1/agent/* — membership required on project-scoped calls.
 */
import jwt from 'jsonwebtoken';
import request from 'supertest';

jest.mock('../../src/services/agentService', () => ({
  getAgentStatus: jest.fn(),
  chatWithAgent: jest.fn(),
  analyzeTrends: jest.fn(),
  analyzeProjectData: jest.fn(),
  generateNarrativeReport: jest.fn(),
  invokeReadOnlyTool: jest.fn(),
  READ_ONLY_TOOLS: [{ name: 'get_project_summary', description: 'summary' }],
}));
jest.mock('../../src/services/auditService', () => ({
  ...jest.requireActual('../../src/services/auditService'),
  logSecurityEvent: jest.fn().mockResolvedValue('audit-id'),
}));
jest.mock('../../src/config/database', () => ({
  pool: { query: jest.fn() },
  db: {
    query: jest.fn(),
    queryOne: jest.fn(),
  },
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
import { db } from '../../src/config/database';
import { setCachedUserStatus, clearUserStatusCache } from '../../src/config/userStatusCache';
import * as agent from '../../src/services/agentService';

const secret = process.env.JWT_SECRET as string;
const PROJECT_ID = '0b8fa5d5-0c4e-4b8e-a6f0-3b8e9a1c2d3e';

const tokenFor = (role: string) => {
  setCachedUserStatus('u-1', { isActive: true, role });
  return jwt.sign(
    { id: 'u-1', userId: 'u-1', email: `${role}@example.com`, name: role, role, signatureAuthorized: false },
    secret,
    { expiresIn: '5m' }
  );
};
const auth = (role = 'editor') => ({ Authorization: `Bearer ${tokenFor(role)}` });

const okAnswer = {
  content: 'ok',
  meta: { llmUsed: true, source: 'llm', provider: 'openai', model: 'gpt', advisory: true, signed: false, submitted: false },
};

beforeEach(() => {
  jest.clearAllMocks();
  clearUserStatusCache();
  (agent.getAgentStatus as jest.Mock).mockResolvedValue({ configured: true, provider: 'openai', model: 'gpt', source: 'database' });
  (agent.chatWithAgent as jest.Mock).mockResolvedValue(okAnswer);
  (agent.analyzeTrends as jest.Mock).mockResolvedValue(okAnswer);
  (agent.analyzeProjectData as jest.Mock).mockResolvedValue(okAnswer);
  (agent.generateNarrativeReport as jest.Mock).mockResolvedValue({ ...okAnswer, format: 'markdown', formatted: { content: 'ok' } });
  (agent.invokeReadOnlyTool as jest.Mock).mockResolvedValue({ metrics: { totalEmissionsKg: 1 } });
});

describe('agent routes', () => {
  it('rejects unauthenticated status checks', async () => {
    const res = await request(app).get('/api/v1/agent/status');
    expect(res.status).toBe(401);
  });

  it('returns provider status without secrets', async () => {
    const res = await request(app).get('/api/v1/agent/status').set(auth());
    expect(res.status).toBe(200);
    expect(res.body.data.provider).toBe('openai');
    expect(JSON.stringify(res.body)).not.toMatch(/apiKey|secret/i);
  });

  it('forbids trend analysis when the user is not a project member', async () => {
    (db.queryOne as jest.Mock).mockResolvedValue(null);
    const res = await request(app)
      .post('/api/v1/agent/trends')
      .set(auth('viewer'))
      .send({ projectId: PROJECT_ID });
    expect(res.status).toBe(403);
    expect(agent.analyzeTrends).not.toHaveBeenCalled();
  });

  it('allows a project viewer to run analysis', async () => {
    (db.queryOne as jest.Mock).mockResolvedValue({ role: 'viewer' });
    const res = await request(app)
      .post('/api/v1/agent/analyze')
      .set(auth('viewer'))
      .send({ projectId: PROJECT_ID });
    expect(res.status).toBe(200);
    expect(agent.analyzeProjectData).toHaveBeenCalled();
  });

  it('requires membership for narrative generation', async () => {
    (db.queryOne as jest.Mock).mockResolvedValue({ role: 'editor' });
    const res = await request(app)
      .post('/api/v1/agent/reports/generate')
      .set(auth())
      .send({ projectId: PROJECT_ID, tone: 'executive', format: 'markdown' });
    expect(res.status).toBe(200);
    expect(agent.generateNarrativeReport).toHaveBeenCalled();
  });

  it('validates chat payloads', async () => {
    const res = await request(app).post('/api/v1/agent/chat').set(auth()).send({ message: '' });
    expect(res.status).toBe(422);
  });
});
