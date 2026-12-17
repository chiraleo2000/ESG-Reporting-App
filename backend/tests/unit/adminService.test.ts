/**
 * Administration service: user/role guards, temporary passwords, cache clearing,
 * error redaction, database/LLM diagnostics.
 */
jest.mock('../../src/config/database', () => ({
  db: { query: jest.fn(), queryOne: jest.fn() },
  pool: { query: jest.fn(), totalCount: 3, idleCount: 2, waitingCount: 0 },
}));
jest.mock('../../src/config/redis', () => ({
  redis: {
    scan: jest.fn(),
    unlink: jest.fn(),
    ping: jest.fn(),
    info: jest.fn(),
    dbsize: jest.fn(),
  },
}));
jest.mock('../../src/middleware/auth', () => ({ hashPassword: jest.fn(async (p: string) => `hash:${p}`) }));
jest.mock('../../src/services/settingsService', () => ({
  getSection: jest.fn(),
  getLlmApiKey: jest.fn(),
}));

import { db, pool } from '../../src/config/database';
import { hashPassword } from '../../src/middleware/auth';
import { redis } from '../../src/config/redis';
import { getCachedUserStatus, setCachedUserStatus } from '../../src/config/userStatusCache';
import * as settings from '../../src/services/settingsService';
import { checkPasswordPolicy, setPasswordPolicy, DEFAULT_PASSWORD_POLICY } from '../../src/config/runtimeSettings';
import {
  buildLlmRequest,
  clearCache,
  generateTemporaryPassword,
  getAppInfo,
  getCacheStats,
  getDatabaseStatus,
  getSystemHealth,
  inviteUser,
  resetUserPassword,
  safeError,
  testDatabaseConnection,
  testLlmConnection,
  updateUserAccess,
} from '../../src/services/adminService';

const query = db.query as jest.Mock;
const queryOne = db.queryOne as jest.Mock;
const poolQuery = pool.query as jest.Mock;
const redisMock = redis as unknown as Record<string, jest.Mock>;

beforeEach(() => {
  jest.resetAllMocks();
  (hashPassword as jest.Mock).mockImplementation(async (p: string) => `hash:${p}`);
  setPasswordPolicy({ ...DEFAULT_PASSWORD_POLICY });
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

describe('buildLlmRequest', () => {
  it('builds provider-specific URLs and auth headers', () => {
    expect(buildLlmRequest('openai', '', 'k')).toEqual({
      url: 'https://api.openai.com/v1/models',
      headers: { Accept: 'application/json', Authorization: 'Bearer k' },
    });
    expect(buildLlmRequest('azure', 'https://x.openai.azure.com', 'k')).toEqual({
      url: 'https://x.openai.azure.com/openai/models?api-version=2024-10-21',
      headers: { Accept: 'application/json', 'api-key': 'k' },
    });
    expect(buildLlmRequest('ollama', '', null).url).toBe('http://localhost:11434/api/tags');
    expect(buildLlmRequest('custom', 'https://llm.local', 'k').url).toBe('https://llm.local/models');
  });

  it('requires a base URL for azure and custom providers', () => {
    expect(() => buildLlmRequest('azure', '', 'k')).toThrow('Azure OpenAI requires a base URL');
    expect(() => buildLlmRequest('custom', '', 'k')).toThrow('A base URL is required');
  });
});

describe('safeError', () => {
  it('redacts URLs and credential-looking values', () => {
    const text = safeError(new Error('connect failed postgresql://postgres:hunter2@db:5432/esg password=hunter2 token=abc'));
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('postgresql://');
    expect(text).toContain('[redacted-url]');
  });
});

describe('generateTemporaryPassword', () => {
  it('always satisfies the active password policy', () => {
    setPasswordPolicy({ minLength: 30, requireLowercase: true, requireUppercase: true, requireDigit: true, requireSpecial: true });
    for (let i = 0; i < 25; i++) {
      const password = generateTemporaryPassword();
      expect(password.length).toBeGreaterThanOrEqual(30);
      expect(checkPasswordPolicy(password)).toEqual([]);
    }
  });

  it('produces different values', () => {
    expect(generateTemporaryPassword()).not.toBe(generateTemporaryPassword());
  });
});

describe('inviteUser', () => {
  it('rejects duplicate emails', async () => {
    queryOne.mockResolvedValueOnce({ id: 'x' });
    await expect(inviteUser({ email: 'A@B.com', name: 'A', role: 'viewer' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('creates a hashed-password user and returns the temporary password once', async () => {
    queryOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'new', email: 'a@b.com', role: 'editor' });
    const { user, temporaryPassword } = await inviteUser({ email: 'A@B.com', name: ' Ann ', role: 'editor' });
    expect(user).toMatchObject({ email: 'a@b.com' });
    const insert = query.mock.calls.find(([sql]) => /INSERT INTO users/.test(sql))!;
    expect(insert[1][1]).toBe('a@b.com');
    expect(insert[1][2]).toBe(`hash:${temporaryPassword}`);
    expect(insert[1][3]).toBe('Ann');
    expect(JSON.stringify(user)).not.toContain(temporaryPassword);
  });
});

describe('updateUserAccess', () => {
  const target = (over = {}) => ({ id: 't', role: 'viewer', is_active: true, ...over });

  it('404s for unknown users', async () => {
    queryOne.mockResolvedValueOnce(null);
    await expect(updateUserAccess('a', 't', { role: 'editor' })).rejects.toMatchObject({ statusCode: 404 });
  });

  it('refuses self changes', async () => {
    queryOne.mockResolvedValueOnce(target({ id: 'a', role: 'owner' }));
    await expect(updateUserAccess('a', 'a', { role: 'viewer' })).rejects.toMatchObject({ statusCode: 400 });
  });

  it('refuses to remove the last active owner/admin', async () => {
    queryOne
      .mockResolvedValueOnce(target({ role: 'owner' }))
      .mockResolvedValueOnce({ count: '0' });
    await expect(updateUserAccess('a', 't', { isActive: false })).rejects.toThrow(/At least one active owner/);
    expect(query).not.toHaveBeenCalled();
  });

  it('allows demoting an owner when another remains and records the change', async () => {
    queryOne
      .mockResolvedValueOnce(target({ role: 'owner' }))
      .mockResolvedValueOnce({ count: '1' })
      .mockResolvedValueOnce({ id: 't', role: 'viewer' });
    const result = await updateUserAccess('a', 't', { role: 'viewer' });
    expect(result.changes).toEqual({ role: { from: 'owner', to: 'viewer' } });
    expect(query.mock.calls[0][0]).toMatch(/UPDATE users SET role/);
  });

  it('revokes refresh tokens when deactivating', async () => {
    queryOne.mockResolvedValueOnce(target()).mockResolvedValueOnce({ id: 't' });
    const result = await updateUserAccess('a', 't', { isActive: false });
    expect(result.changes).toEqual({ isActive: { from: true, to: false } });
    expect(query.mock.calls.some(([sql]) => /UPDATE refresh_tokens SET revoked_at/.test(sql))).toBe(true);
  });

  it('invalidates the cached account status so a deactivation applies to live tokens', async () => {
    setCachedUserStatus('t', { isActive: true, role: 'viewer' });
    queryOne.mockResolvedValueOnce(target()).mockResolvedValueOnce({ id: 't' });
    await updateUserAccess('a', 't', { isActive: false });
    expect(getCachedUserStatus('t')).toBeNull();
  });

  it('is a no-op when nothing changes', async () => {
    queryOne.mockResolvedValueOnce(target()).mockResolvedValueOnce({ id: 't' });
    const result = await updateUserAccess('a', 't', { role: 'viewer' });
    expect(result.changes).toEqual({});
    expect(query).not.toHaveBeenCalled();
  });
});

describe('resetUserPassword', () => {
  it('404s for unknown users', async () => {
    queryOne.mockResolvedValueOnce(null);
    await expect(resetUserPassword('missing')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('stores only the hash and revokes sessions', async () => {
    queryOne.mockResolvedValueOnce({ id: 't' });
    const { temporaryPassword } = await resetUserPassword('t');
    const update = query.mock.calls.find(([sql]) => /SET password_hash/.test(sql))!;
    expect(update[1][0]).toBe(`hash:${temporaryPassword}`);
    expect(query.mock.calls.some(([sql]) => /refresh_tokens/.test(sql))).toBe(true);
  });
});

describe('cache', () => {
  it('clears only application namespaces and never the token blacklist', async () => {
    redisMock.scan.mockImplementation(async (_cursor: string, _m: string, pattern: string) => [
      '0',
      pattern === 'ef:*' ? ['ef:a', 'ef:b'] : [],
    ]);
    redisMock.unlink.mockResolvedValue(2);

    const result = await clearCache('all');

    const patterns = redisMock.scan.mock.calls.map((call) => call[2]);
    expect(patterns).not.toContain('*');
    expect(patterns.some((p: string) => p.startsWith('blacklist'))).toBe(false);
    expect(result).toEqual({ scope: 'all', deleted: 2 });
    expect(redisMock.unlink).toHaveBeenCalledWith('ef:a', 'ef:b');
  });

  it('clears a single scope', async () => {
    redisMock.scan.mockResolvedValue(['0', ['grid:TH:2025']]);
    redisMock.unlink.mockResolvedValue(1);
    const result = await clearCache('grid');
    expect(redisMock.scan).toHaveBeenCalledWith('0', 'MATCH', 'grid:*', 'COUNT', 500);
    expect(result.deleted).toBe(1);
  });

  it('reports stats with namespaces and hit rate', async () => {
    redisMock.info.mockResolvedValue('redis_version:8.0.0\r\nkeyspace_hits:30\r\nkeyspace_misses:10\r\nused_memory_human:1M\r\n');
    redisMock.dbsize.mockResolvedValue(3);
    redisMock.scan.mockResolvedValue(['0', ['ef:1', 'ef:2', 'grid:1']]);
    const stats = await getCacheStats();
    expect(stats).toMatchObject({ connected: true, hitRatePercent: 75, totalKeys: 3, namespaces: { ef: 2, grid: 1 } });
  });

  it('degrades gracefully when Redis is down', async () => {
    redisMock.info.mockRejectedValue(new Error('connect ECONNREFUSED redis://secret@host'));
    const stats = await getCacheStats();
    expect(stats.connected).toBe(false);
    expect(JSON.stringify(stats)).not.toContain('secret@host');
  });
});

describe('database', () => {
  it('describes the connection without exposing the password', async () => {
    poolQuery.mockResolvedValue({ rows: [{ '?column?': 1 }] });
    query.mockResolvedValueOnce({
      rows: [{ version: 'PostgreSQL 19 on x86_64', size_bytes: '10485760', connections: '4', max_connections: '100' }],
    });
    const status = await getDatabaseStatus();
    expect(status.status).toBe('connected');
    expect(status.server).toMatchObject({ version: 'PostgreSQL 19', sizeMb: 10, activeConnections: 4 });
    expect(JSON.stringify(status)).not.toContain('postgres123');
    expect(status.pool).toMatchObject({ total: 3, idle: 2, waiting: 0 });
  });

  it('reports a failed connection test without leaking the URL', async () => {
    poolQuery.mockRejectedValue(new Error('connect ECONNREFUSED postgresql://u:p@h/db'));
    const result = await testDatabaseConnection();
    expect(result.ok).toBe(false);
    expect(result.message).not.toContain('u:p@h');
  });
});

describe('health and app info', () => {
  it('is healthy when both dependencies answer', async () => {
    poolQuery.mockResolvedValue({});
    redisMock.ping.mockResolvedValue('PONG');
    const health = await getSystemHealth();
    expect(health.components.database.status).toBe('up');
    expect(['healthy', 'degraded']).toContain(health.status);
  });

  it('is unhealthy without a database', async () => {
    poolQuery.mockRejectedValue(new Error('down'));
    redisMock.ping.mockResolvedValue('PONG');
    expect((await getSystemHealth()).status).toBe('unhealthy');
  });

  it('exposes version and runtime info', () => {
    expect(getAppInfo()).toMatchObject({ name: expect.any(String), version: expect.stringMatching(/^\d+\.\d+\.\d+/), nodeVersion: process.version });
  });
});

describe('testLlmConnection', () => {
  const originalFetch = global.fetch;
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('requires a provider', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'none', baseUrl: '', timeoutMs: 5000 });
    await expect(testLlmConnection()).rejects.toMatchObject({ statusCode: 400 });
  });

  it('fails fast without an API key and does not call the network', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'openai', baseUrl: '', timeoutMs: 5000 });
    (settings.getLlmApiKey as jest.Mock).mockResolvedValue(null);
    global.fetch = jest.fn() as unknown as typeof fetch;
    const result = await testLlmConnection();
    expect(result.ok).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('sends the key as a bearer header and reports the model count', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'openai', baseUrl: '', timeoutMs: 5000 });
    (settings.getLlmApiKey as jest.Mock).mockResolvedValue('sk-saved');
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: [{}, {}] }) }) as unknown as typeof fetch;
    const result = await testLlmConnection();
    expect(result).toMatchObject({ ok: true, modelCount: 2 });
    const [url, init] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/models');
    expect(init.headers.Authorization).toBe('Bearer sk-saved');
    expect(JSON.stringify(result)).not.toContain('sk-saved');
  });

  it('prefers unsaved form values over the saved ones', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'openai', baseUrl: '', timeoutMs: 5000 });
    (settings.getLlmApiKey as jest.Mock).mockResolvedValue('sk-saved');
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ models: [{}] }) }) as unknown as typeof fetch;
    await testLlmConnection({ provider: 'ollama', baseUrl: 'http://localhost:11434/' });
    expect((global.fetch as jest.Mock).mock.calls[0][0]).toBe('http://localhost:11434/api/tags');
  });

  it('never sends the saved API key to a different base URL (SSRF / key exfiltration)', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'custom', baseUrl: 'https://llm.example/v1', timeoutMs: 5000 });
    (settings.getLlmApiKey as jest.Mock).mockResolvedValue('sk-saved');
    global.fetch = jest.fn() as unknown as typeof fetch;
    const result = await testLlmConnection({ baseUrl: 'https://attacker.example/v1' });
    expect(result.ok).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('does not follow redirects when probing a provider', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'ollama', baseUrl: '', timeoutMs: 5000 });
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) }) as unknown as typeof fetch;
    await testLlmConnection();
    expect((global.fetch as jest.Mock).mock.calls[0][1].redirect).toBe('error');
  });

  it('explains rejected credentials', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'custom', baseUrl: 'https://llm.example/v1', timeoutMs: 5000 });
    (settings.getLlmApiKey as jest.Mock).mockResolvedValue('k');
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 }) as unknown as typeof fetch;
    const result = await testLlmConnection();
    expect(result).toMatchObject({ ok: false, status: 401 });
    expect(result.message).toMatch(/rejected the credentials/);
  });

  it('reports network failures as a failed test, not an exception', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'ollama', baseUrl: '', timeoutMs: 5000 });
    global.fetch = jest.fn().mockRejectedValue(new Error('fetch failed')) as unknown as typeof fetch;
    const result = await testLlmConnection();
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/Could not reach the provider/);
  });

  it('requires a base URL for custom providers', async () => {
    (settings.getSection as jest.Mock).mockResolvedValue({ provider: 'custom', baseUrl: '', timeoutMs: 5000 });
    await expect(testLlmConnection()).rejects.toMatchObject({ statusCode: 400 });
  });
});
