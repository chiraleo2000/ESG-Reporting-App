/**
 * Settings service: defaults, partial updates, secret encryption/masking,
 * runtime application of security/cache settings, and theme preferences.
 */
import { ZodError } from 'zod';
import { getLlmConfigVersion } from '../../src/config/runtimeSettings';

jest.mock('../../src/config/database', () => ({
  db: { query: jest.fn(), queryOne: jest.fn() },
  pool: {},
}));

import { db } from '../../src/config/database';
import {
  __resetSettingsCacheForTests,
  decryptSecret,
  encryptSecret,
  getAllSections,
  getEffectiveTheme,
  getLlmApiKey,
  getSection,
  loadSettingsIntoRuntime,
  maskSecret,
  partialSectionSchema,
  resetUserTheme,
  setUserTheme,
  updateSection,
} from '../../src/services/settingsService';
import {
  DEFAULT_PASSWORD_POLICY,
  getCacheRuntime,
  getMfaEnforcement,
  getPasswordPolicy,
  getSessionRuntime,
  getStatementTimeoutMs,
  setCacheRuntime,
  setMfaEnforcement,
  setPasswordPolicy,
} from '../../src/config/runtimeSettings';

const query = db.query as jest.Mock;
const queryOne = db.queryOne as jest.Mock;

/** Fake persistence: remembers what updateSection wrote. */
function fakeStore() {
  const rows = new Map<string, unknown>();
  query.mockImplementation(async (sql: string, params?: unknown[]) => {
    if (/INSERT INTO system_settings/.test(sql)) {
      rows.set(params![0] as string, JSON.parse(params![1] as string));
    }
    if (/SELECT key, value FROM system_settings/.test(sql)) {
      return { rows: [...rows].map(([key, value]) => ({ key, value })), rowCount: rows.size };
    }
    return { rows: [], rowCount: 0 };
  });
  queryOne.mockImplementation(async (sql: string, params?: unknown[]) => {
    if (/SELECT value FROM system_settings/.test(sql)) {
      return rows.has(params![0] as string) ? { value: rows.get(params![0] as string) } : null;
    }
    return null;
  });
  return rows;
}

beforeEach(() => {
  jest.clearAllMocks();
  query.mockReset();
  queryOne.mockReset();
  __resetSettingsCacheForTests();
  setPasswordPolicy({ ...DEFAULT_PASSWORD_POLICY });
  setMfaEnforcement('off');
  setCacheRuntime({ enabled: true, defaultTtlSeconds: 86400 });
});

describe('secret helpers', () => {
  it('round-trips a secret and never stores it in plaintext', () => {
    const stored = encryptSecret('sk-test-1234567890');
    expect(stored.startsWith('enc:v1:')).toBe(true);
    expect(stored).not.toContain('sk-test');
    expect(decryptSecret(stored)).toBe('sk-test-1234567890');
  });

  it('uses a fresh IV per encryption', () => {
    expect(encryptSecret('same')).not.toBe(encryptSecret('same'));
  });

  it('returns null for tampered or foreign values', () => {
    const stored = encryptSecret('abc');
    expect(decryptSecret(stored.slice(0, -4) + 'AAAA')).toBeNull();
    expect(decryptSecret('plain-text')).toBeNull();
    expect(decryptSecret(null)).toBeNull();
  });

  it('masks everything but the last four characters', () => {
    expect(maskSecret('sk-abcdef1234')).toBe('••••1234');
    expect(maskSecret('abc')).toBe('••••');
    expect(maskSecret(null)).toBeNull();
  });
});

describe('getSection / getAllSections', () => {
  it('returns environment-driven defaults when nothing is stored', async () => {
    fakeStore();
    const security = await getSection('security');
    expect(security).toMatchObject({
      passwordPolicy: DEFAULT_PASSWORD_POLICY,
      mfaEnforcement: 'off',
    });
    const llm = await getSection('llm');
    expect(llm).toMatchObject({ provider: 'none', apiKey: null, apiKeyConfigured: false, apiKeyMasked: null });
  });

  it('returns every section', async () => {
    fakeStore();
    const all = await getAllSections();
    expect(Object.keys(all).sort()).toEqual(['cache', 'database', 'llm', 'security', 'theme']);
  });
});

describe('updateSection', () => {
  it('validates the merged result and rejects out-of-range values', async () => {
    fakeStore();
    await expect(updateSection('cache', { defaultTtlSeconds: 1 }, 'u1')).rejects.toBeInstanceOf(ZodError);
    await expect(updateSection('theme', { brandColor: 'red' }, 'u1')).rejects.toBeInstanceOf(ZodError);
    expect(query.mock.calls.some(([sql]) => /INSERT INTO system_settings/.test(sql))).toBe(false);
  });

  it('applies cache settings to the runtime and reports only changed field names', async () => {
    fakeStore();
    const result = await updateSection('cache', { enabled: false, defaultTtlSeconds: 600 }, 'u1');
    expect(result.changed.sort()).toEqual(['defaultTtlSeconds', 'enabled']);
    expect(getCacheRuntime()).toEqual({ enabled: false, defaultTtlSeconds: 600 });
  });

  it('does not list unchanged fields', async () => {
    fakeStore();
    const result = await updateSection('cache', { enabled: true }, 'u1');
    expect(result.changed).toEqual([]);
  });

  it('merges the password policy deeply and applies session/MFA settings', async () => {
    fakeStore();
    const result = await updateSection(
      'security',
      {
        passwordPolicy: { minLength: 14, requireSpecial: false },
        accessTokenExpiresIn: '2h',
        mfaEnforcement: 'all',
      },
      'u1'
    );
    expect(result.settings).toMatchObject({
      passwordPolicy: { minLength: 14, requireSpecial: false, requireUppercase: true },
    });
    expect(getPasswordPolicy().minLength).toBe(14);
    expect(getPasswordPolicy().requireSpecial).toBe(false);
    expect(getMfaEnforcement()).toBe('all');
    expect(getSessionRuntime().accessTokenExpiresIn).toBe('2h');
    expect(result.changed).toEqual(
      expect.arrayContaining(['passwordPolicy.minLength', 'accessTokenExpiresIn', 'mfaEnforcement'])
    );
  });

  it('rejects unsafe token lifetimes', async () => {
    fakeStore();
    await expect(updateSection('security', { accessTokenExpiresIn: '30d' }, 'u1')).rejects.toBeInstanceOf(ZodError);
    await expect(updateSection('security', { accessTokenExpiresIn: 'forever' }, 'u1')).rejects.toBeInstanceOf(ZodError);
  });

  it('applies the statement timeout to the database runtime', async () => {
    fakeStore();
    await updateSection('database', { statementTimeoutMs: 15000 }, 'u1');
    expect(getStatementTimeoutMs()).toBe(15000);
  });

  describe('LLM api key', () => {
    it('encrypts the key at rest and only exposes a masked view', async () => {
      const rows = fakeStore();
      const result = await updateSection(
        'llm',
        { provider: 'openai', model: 'gpt-4o', apiKey: 'sk-live-secret-9876' },
        'u1'
      );

      const persisted = JSON.stringify(rows.get('llm'));
      expect(persisted).not.toContain('sk-live-secret');
      expect(persisted).toContain('enc:v1:');

      expect(result.settings).toMatchObject({
        provider: 'openai',
        apiKey: null,
        apiKeyConfigured: true,
        apiKeyMasked: '••••9876',
      });
      expect(JSON.stringify(result.settings)).not.toContain('sk-live-secret');
      expect(result.changed).toContain('apiKey');
      expect(await getLlmApiKey()).toBe('sk-live-secret-9876');
    });

    it('keeps the existing key when the field is omitted', async () => {
      fakeStore();
      await updateSection('llm', { provider: 'openai', apiKey: 'sk-keep-me-0001' }, 'u1');
      const result = await updateSection('llm', { temperature: 0.7 }, 'u1');
      expect(result.settings).toMatchObject({ apiKeyConfigured: true, apiKeyMasked: '••••0001', temperature: 0.7 });
      expect(result.changed).toEqual(['temperature']);
    });

    it('clears the key on null or empty string', async () => {
      fakeStore();
      await updateSection('llm', { apiKey: 'sk-temp-0002' }, 'u1');
      const result = await updateSection('llm', { apiKey: null }, 'u1');
      expect(result.settings).toMatchObject({ apiKeyConfigured: false, apiKeyMasked: null });
      expect(result.changed).toContain('apiKey');
      expect(await getLlmApiKey()).toBeNull();
    });

    it('bumps the LLM config version so cached embedding models are dropped', async () => {
      fakeStore();
      const before = getLlmConfigVersion();
      await updateSection('llm', { provider: 'ollama', model: 'llama3' }, 'u1');
      expect(getLlmConfigVersion()).toBeGreaterThan(before);
    });

    it('rejects non-http base URLs', async () => {
      fakeStore();
      await expect(updateSection('llm', { baseUrl: 'file:///etc/passwd' }, 'u1')).rejects.toBeInstanceOf(ZodError);
    });
  });
});

describe('partialSectionSchema', () => {
  it('rejects unknown fields so typos are not silently ignored', () => {
    expect(partialSectionSchema('cache').safeParse({ enabeld: true }).success).toBe(false);
    expect(partialSectionSchema('security').safeParse({ passwordPolicy: { nope: 1 } }).success).toBe(false);
  });

  it('accepts partial objects', () => {
    expect(partialSectionSchema('theme').safeParse({ mode: 'dark' }).success).toBe(true);
    expect(partialSectionSchema('security').safeParse({ passwordPolicy: { minLength: 12 } }).success).toBe(true);
  });
});

describe('loadSettingsIntoRuntime', () => {
  it('applies persisted values at start-up', async () => {
    const rows = fakeStore();
    rows.set('cache', { enabled: false, defaultTtlSeconds: 120 });
    rows.set('security', { mfaEnforcement: 'privileged', passwordPolicy: { minLength: 12 } });
    await loadSettingsIntoRuntime();
    expect(getCacheRuntime()).toEqual({ enabled: false, defaultTtlSeconds: 120 });
    expect(getMfaEnforcement()).toBe('privileged');
    expect(getPasswordPolicy().minLength).toBe(12);
  });

  it('never throws when the database is unavailable', async () => {
    query.mockRejectedValue(new Error('connection refused'));
    await expect(loadSettingsIntoRuntime()).resolves.toBeUndefined();
  });
});

describe('theme preferences', () => {
  it('lets the user preference override the organisation default', async () => {
    fakeStore();
    queryOne.mockImplementation(async (sql: string) => {
      if (/FROM users/.test(sql)) return { metadata: { theme: { mode: 'dark', density: 'compact' } } };
      return null;
    });
    const theme = await getEffectiveTheme('u1');
    expect(theme.organization.mode).toBe('light');
    expect(theme.user).toEqual({ mode: 'dark', density: 'compact' });
    expect(theme.effective).toMatchObject({ mode: 'dark', density: 'compact', accent: 'teal' });
  });

  it('ignores corrupt stored preferences', async () => {
    fakeStore();
    queryOne.mockImplementation(async (sql: string) =>
      /FROM users/.test(sql) ? { metadata: { theme: { mode: 'neon' } } } : null
    );
    const theme = await getEffectiveTheme('u1');
    expect(theme.user).toBeNull();
    expect(theme.effective.mode).toBe('light');
  });

  it('persists only the user preference on set and removes it on reset', async () => {
    fakeStore();
    queryOne.mockImplementation(async (sql: string) =>
      /FROM users/.test(sql) ? { metadata: {} } : null
    );
    await setUserTheme('u1', { accent: 'ocean' });
    const write = query.mock.calls.find(([sql]) => /jsonb_set/.test(sql));
    expect(write?.[1]).toEqual([JSON.stringify({ accent: 'ocean' }), 'u1']);

    await resetUserTheme('u1');
    expect(query.mock.calls.some(([sql]) => /- 'theme'/.test(sql))).toBe(true);
  });
});
