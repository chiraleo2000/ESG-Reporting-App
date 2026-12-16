import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { diffPatch } from '@/components/admin/shared';
import { validateDatabaseOptions } from '@/components/admin/DatabaseSection';
import { validateLlm } from '@/components/admin/LlmSection';
import { validateTtl } from '@/components/admin/CacheSection';
import { validateMinLength } from '@/components/admin/SecuritySection';
import { validateInvite, ROLE_OPTIONS } from '@/components/admin/UsersSection';
import { summarizeDetails } from '@/components/admin/AuditSection';
import { ADMIN_SECTIONS } from '@/pages/Admin';
import { fieldErrorsFrom } from '@/lib/hooks/useApiResource';
import { adminApi, settingsApi, type LlmSettings } from '@/lib/api';
import { contrastRatio, formatDuration } from '@/lib/utils';
import { applyAppearance, useThemeStore } from '@/store/themeStore';

const llm = (overrides: Partial<LlmSettings> = {}): LlmSettings => ({
  provider: 'openai',
  model: 'gpt-4o-mini',
  baseUrl: '',
  apiKey: null,
  apiKeyConfigured: false,
  apiKeyMasked: null,
  temperature: 0.2,
  maxTokens: 2048,
  timeoutMs: 30000,
  embeddingModel: 'text-embedding-3-small',
  embeddingDimensions: 1536,
  ...overrides,
});

describe('admin form validators', () => {
  it('validates database options', () => {
    expect(validateDatabaseOptions('30000', '500')).toEqual({});
    expect(validateDatabaseOptions('0', '0')).toEqual({});
    expect(validateDatabaseOptions('', '5').statementTimeoutMs).toMatch(/whole number/);
    expect(validateDatabaseOptions('700000', '5').statementTimeoutMs).toBeDefined();
    expect(validateDatabaseOptions('10', '1.5').slowQueryThresholdMs).toBeDefined();
    expect(validateDatabaseOptions('10', '60001').slowQueryThresholdMs).toBeDefined();
  });

  it('validates LLM settings', () => {
    expect(validateLlm(llm())).toEqual({});
    expect(validateLlm(llm({ provider: 'none', model: '' }))).toEqual({});
    expect(validateLlm(llm({ model: ' ' })).model).toBeDefined();
    expect(validateLlm(llm({ baseUrl: 'ftp://host' })).baseUrl).toMatch(/http/);
    expect(validateLlm(llm({ baseUrl: 'not a url' })).baseUrl).toBeDefined();
    expect(validateLlm(llm({ provider: 'azure', baseUrl: '' })).baseUrl).toMatch(/required/);
    expect(validateLlm(llm({ provider: 'custom', baseUrl: 'https://llm.local/v1' }))).toEqual({});
    expect(validateLlm(llm({ temperature: 3 })).temperature).toBeDefined();
    expect(validateLlm(llm({ maxTokens: 0 })).maxTokens).toBeDefined();
    expect(validateLlm(llm({ timeoutMs: 10 })).timeoutMs).toBeDefined();
    expect(validateLlm(llm({ embeddingDimensions: 9000 })).embeddingDimensions).toBeDefined();
  });

  it('validates cache TTL and password length', () => {
    expect(validateTtl('3600')).toBeUndefined();
    expect(validateTtl('')).toBeDefined();
    expect(validateTtl('5')).toBeDefined();
    expect(validateTtl('1.5')).toBeDefined();
    expect(validateTtl('604801')).toBeDefined();
    expect(validateMinLength(12)).toBeUndefined();
    expect(validateMinLength(7)).toBeDefined();
    expect(validateMinLength(65)).toBeDefined();
    expect(validateMinLength(Number.NaN)).toBeDefined();
  });

  it('validates invitations and exposes assignable roles', () => {
    expect(validateInvite({ email: 'a@b.co', name: 'Ada' })).toEqual({});
    expect(validateInvite({ email: 'nope', name: '' })).toEqual({
      email: expect.any(String),
      name: expect.any(String),
    });
    expect(ROLE_OPTIONS.map((role) => role.value)).toEqual(['viewer', 'editor', 'auditor', 'director', 'owner']);
  });
});

describe('admin helpers', () => {
  it('diffPatch returns only changed top-level keys', () => {
    const saved = { a: 1, b: { x: 1 }, c: 'same' };
    expect(diffPatch(saved, { a: 2, b: { x: 1 }, c: 'same' })).toEqual({ a: 2 });
    expect(diffPatch(saved, { a: 1, b: { x: 2 }, c: 'same' })).toEqual({ b: { x: 2 } });
    expect(diffPatch(saved, { ...saved })).toEqual({});
  });

  it('summarizeDetails never prints raw secrets', () => {
    expect(summarizeDetails(null)).toBe('');
    expect(summarizeDetails({ changed: ['model', 'apiKey'] })).toBe('Changed: model, apiKey');
    expect(summarizeDetails({ changed: [] })).toBe('Changed: nothing');
    expect(summarizeDetails({ changes: { role: { from: 'viewer', to: 'editor' } } })).toBe('role: viewer → editor');
    expect(summarizeDetails({ deleted: 4 })).toBe('4 entries removed');
    expect(summarizeDetails({ ok: false })).toBe('Failed');
    expect(summarizeDetails({ ok: true })).toBe('Succeeded');
    expect(summarizeDetails({ email: 'a@b.co', password: 'secret' })).toBe('a@b.co');
    expect(summarizeDetails({ other: 1 })).toBe('');
  });

  it('maps validation details onto fields', () => {
    expect(
      fieldErrorsFrom({
        details: [
          { field: 'model', message: 'Required' },
          { field: 'model', message: 'Ignored duplicate' },
          { field: 3, message: 'bad' },
          null,
        ],
      } as never)
    ).toEqual({ model: 'Required' });
    expect(fieldErrorsFrom({} as never)).toEqual({});
  });

  it('formats durations and contrast ratios', () => {
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(3700)).toMatch(/1h/);
    expect(contrastRatio('#0f766e')).toBeGreaterThan(4.5);
    expect(contrastRatio('#facc15')).toBeLessThan(4.5);
  });

  it('declares unique admin sections', () => {
    const ids = ADMIN_SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['overview', 'appearance', 'database', 'llm', 'cache', 'security', 'users', 'audit']);
  });
});

describe('theme store appearance', () => {
  beforeEach(() => {
    useThemeStore.setState({ theme: 'light', accentColor: 'teal', brandColor: null, density: 'comfortable', animationsEnabled: true });
  });

  it('reflects accent, density and motion on <html>', () => {
    useThemeStore.getState().setAccentColor('violet');
    useThemeStore.getState().setDensity('compact');
    useThemeStore.getState().setAnimationsEnabled(false);
    const root = document.documentElement;
    expect(root.dataset.accent).toBe('violet');
    expect(root.dataset.density).toBe('compact');
    expect(root.dataset.motion).toBe('reduced');
  });

  it('uses a custom brand colour, and clears it when an accent is chosen', () => {
    useThemeStore.getState().setBrandColor('#112233');
    expect(document.documentElement.dataset.accent).toBe('custom');
    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('#112233');
    useThemeStore.getState().setBrandColor('nonsense');
    expect(useThemeStore.getState().brandColor).toBeNull();
    useThemeStore.getState().setBrandColor('#112233');
    useThemeStore.getState().setAccentColor('rose');
    expect(useThemeStore.getState().brandColor).toBeNull();
    expect(document.documentElement.dataset.accent).toBe('rose');
    expect(document.documentElement.style.getPropertyValue('--brand')).toBe('');
  });

  it('applies server preferences and ignores invalid values', () => {
    useThemeStore.getState().applyPreferences({ mode: 'dark', accent: 'ocean', density: 'spacious', animations: false });
    expect(useThemeStore.getState()).toMatchObject({ theme: 'dark', accentColor: 'ocean', density: 'spacious', animationsEnabled: false });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    useThemeStore.getState().applyPreferences({ accent: 'bogus' as never, brandColor: 'red' });
    expect(useThemeStore.getState().accentColor).toBe('ocean');
    expect(useThemeStore.getState().brandColor).toBeNull();
    useThemeStore.getState().setTheme('light');
  });

  it('keeps compactMode and density in sync', () => {
    useThemeStore.getState().setCompactMode(true);
    expect(useThemeStore.getState().density).toBe('compact');
    useThemeStore.getState().setCompactMode(false);
    expect(useThemeStore.getState().density).toBe('comfortable');
  });

  it('applyAppearance falls back to defaults for unknown values', () => {
    applyAppearance({ accentColor: 'nope' as never, brandColor: null, density: undefined as never, animationsEnabled: true });
    expect(document.documentElement.dataset.accent).toBe('teal');
    expect(document.documentElement.dataset.density).toBe('comfortable');
  });
});

describe('admin and settings API wrappers', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ success: true, data: { ok: true } }),
      text: async () => '{"success":true,"data":{"ok":true}}',
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const lastCall = () => {
    const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit | undefined];
    return { url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined };
  };

  it('calls the documented admin endpoints', async () => {
    await adminApi.overview();
    expect(lastCall().url).toContain('/admin/overview');
    await adminApi.updateSection('cache', { enabled: false });
    expect(lastCall()).toMatchObject({ method: 'PUT', body: { enabled: false } });
    expect(lastCall().url).toContain('/admin/settings/cache');
    await adminApi.clearCache('grid');
    expect(lastCall()).toMatchObject({ method: 'POST', body: { scope: 'grid' } });
    await adminApi.testDatabase();
    expect(lastCall()).toMatchObject({ method: 'POST' });
    expect(lastCall().url).toContain('/admin/database/test');
    await adminApi.cleanupEmbeddingCache();
    expect(lastCall().url).toContain('/embeddings/cache/cleanup');
  });

  it('calls the user theme endpoints', async () => {
    await settingsApi.getTheme();
    expect(lastCall().url).toContain('/settings/theme');
    await settingsApi.updateTheme({ mode: 'dark', accent: 'teal', brandColor: null, density: 'compact', animations: true });
    expect(lastCall()).toMatchObject({ method: 'PUT', body: { mode: 'dark', density: 'compact' } });
    await settingsApi.resetTheme();
    expect(lastCall().method).toBe('DELETE');
  });
});
