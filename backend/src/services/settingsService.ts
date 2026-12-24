/**
 * Settings service
 *
 * Persists administrator-managed configuration in the `system_settings` table
 * (see database/migrations/20261216_system_settings.sql) and per-user theme
 * preferences in `users.metadata.theme`.
 *
 * - Sections: theme (org default), database, llm, cache, security.
 * - Defaults come from the validated environment; stored values override them.
 * - Secrets (LLM API key) are AES-256-GCM encrypted at rest and only ever
 *   returned masked ("••••1234") together with an `apiKeyConfigured` flag.
 */
import crypto from 'node:crypto';
import { z } from 'zod';
import { db } from '../config/database';
import { config } from '../config/env';
import { assertAllowedOutboundUrl } from '../utils/outboundUrl';
import {
  bumpLlmConfigVersion,
  DEFAULT_PASSWORD_POLICY,
  durationToMs,
  setCacheRuntime,
  setMfaEnforcement,
  setPasswordPolicy,
  setSessionRuntime,
  setSlowQueryThresholdMs,
  setStatementTimeoutMs,
} from '../config/runtimeSettings';
import { logger } from '../utils/logger';

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

export const SETTINGS_SECTIONS = ['theme', 'database', 'llm', 'cache', 'security'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export const ACCENT_PRESETS = ['teal', 'ocean', 'forest', 'sunset', 'violet', 'rose'] as const;

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Brand color must be a hex value such as #0d9488');

export const themeSchema = z.object({
  mode: z.enum(['light', 'dark', 'system']),
  accent: z.enum(ACCENT_PRESETS),
  brandColor: hexColor.nullable(),
  density: z.enum(['compact', 'comfortable', 'spacious']),
  animations: z.boolean(),
});
export type ThemeSettings = z.infer<typeof themeSchema>;

export const databaseSchema = z.object({
  statementTimeoutMs: z.number().int().min(0).max(600_000),
  slowQueryThresholdMs: z.number().int().min(0).max(60_000),
});
export type DatabaseSettings = z.infer<typeof databaseSchema>;

const httpUrl = z
  .string()
  .max(500)
  .refine((value) => {
    try {
      assertAllowedOutboundUrl(value);
      return true;
    } catch {
      return false;
    }
  }, 'Base URL must be a valid http(s) URL that is not a metadata or link-local address');

export const llmSchema = z.object({
  provider: z.enum(['none', 'openai', 'azure', 'ollama', 'custom']),
  model: z.string().max(200),
  baseUrl: z.union([httpUrl, z.literal('')]),
  // Write-only: undefined = keep, '' / null = clear, string = replace.
  apiKey: z.string().max(500).nullable().optional(),
  temperature: z.number().min(0).max(2),
  maxTokens: z.number().int().min(1).max(200_000),
  timeoutMs: z.number().int().min(1000).max(120_000),
  embeddingModel: z.string().max(200),
  embeddingDimensions: z.number().int().min(1).max(8192),
});
export type LlmSettingsInput = z.infer<typeof llmSchema>;

export const cacheSchema = z.object({
  enabled: z.boolean(),
  defaultTtlSeconds: z.number().int().min(10).max(604_800),
});
export type CacheSettings = z.infer<typeof cacheSchema>;

const duration = (min: string, max: string) =>
  z
    .string()
    .regex(/^\d+[smhd]$/, 'Use a duration such as 15m, 12h or 7d')
    .refine((value) => {
      const ms = durationToMs(value);
      return ms >= durationToMs(min) && ms <= durationToMs(max);
    }, `Duration must be between ${min} and ${max}`);

export const securitySchema = z.object({
  passwordPolicy: z.object({
    minLength: z.number().int().min(8).max(64),
    requireLowercase: z.boolean(),
    requireUppercase: z.boolean(),
    requireDigit: z.boolean(),
    requireSpecial: z.boolean(),
  }),
  accessTokenExpiresIn: duration('5m', '7d'),
  refreshTokenExpiresIn: duration('1h', '90d'),
  mfaEnforcement: z.enum(['off', 'privileged', 'all']),
});
export type SecuritySettings = z.infer<typeof securitySchema>;

const SECTION_SCHEMAS = {
  theme: themeSchema,
  database: databaseSchema,
  llm: llmSchema,
  cache: cacheSchema,
  security: securitySchema,
} as const;

/** Partial update schemas (clients send only the fields that changed). */
export const partialSectionSchema = (section: SettingsSection) => {
  const schema = SECTION_SCHEMAS[section];
  if (section === 'security') {
    return securitySchema
      .omit({ passwordPolicy: true })
      .partial()
      .extend({ passwordPolicy: securitySchema.shape.passwordPolicy.partial().strict().optional() })
      .strict();
  }
  return (schema as z.ZodObject<z.ZodRawShape>).partial().strict();
};

// ---------------------------------------------------------------------------
// Defaults (environment-driven)
// ---------------------------------------------------------------------------

export function getDefaults(): { [K in SettingsSection]: Record<string, unknown> } {
  return {
    theme: {
      mode: 'light',
      accent: 'teal',
      brandColor: null,
      density: 'comfortable',
      animations: true,
    } satisfies ThemeSettings,
    database: { statementTimeoutMs: 0, slowQueryThresholdMs: 1000 } satisfies DatabaseSettings,
    llm: {
      provider: 'none',
      model: '',
      baseUrl: '',
      apiKey: null,
      temperature: 0.2,
      maxTokens: 2048,
      timeoutMs: 30_000,
      embeddingModel: process.env.EMBEDDING_MODEL || 'text-embedding-3-small',
      embeddingDimensions: 1536,
    },
    cache: {
      enabled: true,
      defaultTtlSeconds: config.redis.ttlSeconds,
    } satisfies CacheSettings,
    security: {
      passwordPolicy: { ...DEFAULT_PASSWORD_POLICY },
      accessTokenExpiresIn: config.jwt.expiresIn,
      refreshTokenExpiresIn: config.jwt.refreshExpiresIn,
      mfaEnforcement: 'off',
    } satisfies SecuritySettings,
  };
}

// ---------------------------------------------------------------------------
// Secret handling
// ---------------------------------------------------------------------------

const ENC_PREFIX = 'enc:v1:';

function encryptionKey(): Buffer {
  return crypto.createHash('sha256').update(`${config.mfa.encryptionKey}:system-settings`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${body.toString('base64')}`;
}

export function decryptSecret(stored: string | null | undefined): string | null {
  if (!stored?.startsWith(ENC_PREFIX)) return null;
  try {
    const [iv, tag, body] = stored.slice(ENC_PREFIX.length).split(':');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64'));
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    logger.warn('Stored secret could not be decrypted (encryption key changed?)');
    return null;
  }
}

/** Mask a secret, keeping only the last four characters. */
export function maskSecret(secret: string | null | undefined): string | null {
  if (!secret) return null;
  return secret.length <= 4 ? '••••' : `••••${secret.slice(-4)}`;
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

type StoredValue = Record<string, unknown>;
const stored: Partial<Record<SettingsSection, StoredValue>> = {};
let tableReady = false;

export async function ensureSettingsTable(): Promise<void> {
  if (tableReady) return;
  await db.query(
    `CREATE TABLE IF NOT EXISTS system_settings (
       key VARCHAR(100) PRIMARY KEY,
       value JSONB NOT NULL DEFAULT '{}',
       updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
       created_at TIMESTAMP NOT NULL DEFAULT NOW(),
       updated_at TIMESTAMP NOT NULL DEFAULT NOW()
     )`
  );
  tableReady = true;
}

function merged(section: SettingsSection): StoredValue {
  const defaults = getDefaults()[section];
  const override = stored[section] ?? {};
  if (section === 'security') {
    const policy = {
      ...(defaults.passwordPolicy as object),
      ...(override.passwordPolicy as object | undefined),
    };
    return { ...defaults, ...override, passwordPolicy: policy };
  }
  return { ...defaults, ...override };
}

/** Push persisted values into the in-process runtime holders. */
function applyRuntime(section: SettingsSection): void {
  const value = merged(section);
  switch (section) {
    case 'cache': {
      const v = value as unknown as CacheSettings;
      setCacheRuntime({ enabled: v.enabled, defaultTtlSeconds: v.defaultTtlSeconds });
      break;
    }
    case 'security': {
      const v = value as unknown as SecuritySettings;
      setPasswordPolicy(v.passwordPolicy);
      setMfaEnforcement(v.mfaEnforcement);
      setSessionRuntime({
        accessTokenExpiresIn: v.accessTokenExpiresIn,
        refreshTokenExpiresIn: v.refreshTokenExpiresIn,
      });
      break;
    }
    case 'database': {
      const v = value as unknown as DatabaseSettings;
      setStatementTimeoutMs(v.statementTimeoutMs);
      setSlowQueryThresholdMs(v.slowQueryThresholdMs);
      break;
    }
    case 'llm':
      bumpLlmConfigVersion();
      break;
    default:
      break;
  }
}

/** Load every persisted section and apply it. Safe to call at start-up; never throws. */
export async function loadSettingsIntoRuntime(): Promise<void> {
  try {
    await ensureSettingsTable();
    const { rows } = await db.query<{ key: string; value: StoredValue }>(
      'SELECT key, value FROM system_settings'
    );
    for (const row of rows) {
      if ((SETTINGS_SECTIONS as readonly string[]).includes(row.key)) {
        stored[row.key as SettingsSection] = row.value ?? {};
      }
    }
    for (const section of SETTINGS_SECTIONS) applyRuntime(section);
    logger.info('System settings loaded', { sections: rows.map((r) => r.key) });
  } catch (error) {
    logger.warn('Could not load system settings; using environment defaults', { error });
  }
}

// ---------------------------------------------------------------------------
// Public views
// ---------------------------------------------------------------------------

export function toPublicView(section: SettingsSection, value: StoredValue): StoredValue {
  if (section !== 'llm') return value;
  const { apiKey, ...rest } = value as { apiKey?: string | null } & StoredValue;
  const plain = decryptSecret(apiKey ?? null);
  return {
    ...rest,
    apiKey: null,
    apiKeyConfigured: Boolean(plain),
    apiKeyMasked: maskSecret(plain),
  };
}

export async function getSection(section: SettingsSection): Promise<StoredValue> {
  await ensureSettingsTable();
  if (!stored[section]) {
    const row = await db.queryOne<{ value: StoredValue }>(
      'SELECT value FROM system_settings WHERE key = $1',
      [section]
    );
    stored[section] = row?.value ?? {};
  }
  return toPublicView(section, merged(section));
}

export async function getAllSections(): Promise<Record<SettingsSection, StoredValue>> {
  const entries = await Promise.all(
    SETTINGS_SECTIONS.map(async (section) => [section, await getSection(section)] as const)
  );
  return Object.fromEntries(entries) as Record<SettingsSection, StoredValue>;
}

/** Decrypted LLM API key for server-side use only (never sent to clients). */
export async function getLlmApiKey(): Promise<string | null> {
  await getSection('llm');
  return decryptSecret((stored.llm?.apiKey as string | undefined) ?? null);
}

export interface UpdateResult {
  settings: StoredValue;
  changed: string[];
}

function flatten(value: unknown, prefix = ''): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.entries(value as Record<string, unknown>).reduce<Record<string, unknown>>(
      (acc, [k, v]) => Object.assign(acc, flatten(v, prefix ? `${prefix}.${k}` : k)),
      {}
    );
  }
  return { [prefix]: value };
}

/** Overlay a partial patch onto the current section value (apiKey is handled separately). */
function applyPatch(
  section: SettingsSection,
  before: StoredValue,
  patch: Record<string, unknown>
): StoredValue {
  const next: StoredValue = { ...before };
  for (const [key, value] of Object.entries(patch)) {
    if (section === 'security' && key === 'passwordPolicy') {
      next.passwordPolicy = { ...(before.passwordPolicy as object), ...(value as object) };
    } else if (!(section === 'llm' && key === 'apiKey')) {
      next[key] = value;
    }
  }
  return next;
}

/** Decide the stored (encrypted) API key after a patch, and whether it changed. */
function resolveApiKeyUpdate(
  existing: string | null,
  patch: Record<string, unknown>
): { apiKey: string | null; changed: boolean } {
  if (!('apiKey' in patch)) return { apiKey: existing, changed: false };
  const incoming = patch.apiKey as string | null | undefined;
  if (incoming === null || incoming === '') {
    return { apiKey: null, changed: Boolean(existing) };
  }
  if (typeof incoming === 'string') {
    return { apiKey: encryptSecret(incoming), changed: true };
  }
  return { apiKey: existing, changed: false };
}

/**
 * Validate and persist a partial update. `patch` has already passed the
 * section's partial schema; the merged result is re-validated in full.
 * Returns the public (masked) view plus the list of changed field names
 * (names only, never values, so it is safe for audit logs).
 */
export async function updateSection(
  section: SettingsSection,
  patch: Record<string, unknown>,
  userId: string
): Promise<UpdateResult> {
  await getSection(section);
  const before = merged(section);
  const next = applyPatch(section, before, patch);

  // Full validation of the merged object (apiKey is validated separately).
  const validatable: StoredValue = { ...next };
  delete validatable.apiKey;
  const fullSchema: z.ZodType =
    section === 'llm' ? llmSchema.omit({ apiKey: true }) : SECTION_SCHEMAS[section];
  const parsed = fullSchema.safeParse(validatable);
  if (!parsed.success) {
    throw parsed.error;
  }
  const result: StoredValue = { ...(parsed.data as StoredValue) };

  const flatBefore = flatten(before);
  const flatAfter = flatten(result);
  const changed = Object.keys(flatten(patch)).filter(
    (key) => key !== 'apiKey' && JSON.stringify(flatBefore[key]) !== JSON.stringify(flatAfter[key])
  );

  if (section === 'llm') {
    const existing = (before.apiKey as string | null | undefined) ?? null;
    const apiKeyUpdate = resolveApiKeyUpdate(existing, patch);
    result.apiKey = apiKeyUpdate.apiKey;
    if (apiKeyUpdate.changed) changed.push('apiKey');
  }

  await db.query(
    `INSERT INTO system_settings (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [section, JSON.stringify(result), userId]
  );

  stored[section] = result;
  applyRuntime(section);

  return { settings: toPublicView(section, merged(section)), changed: [...new Set(changed)] };
}

// ---------------------------------------------------------------------------
// Theme: organisation default + per-user preference
// ---------------------------------------------------------------------------

export interface EffectiveTheme {
  organization: ThemeSettings;
  user: Partial<ThemeSettings> | null;
  effective: ThemeSettings;
}

export async function getEffectiveTheme(userId: string): Promise<EffectiveTheme> {
  const organization = (await getSection('theme')) as unknown as ThemeSettings;
  const row = await db.queryOne<{ metadata: { theme?: Partial<ThemeSettings> } | null }>(
    'SELECT metadata FROM users WHERE id = $1',
    [userId]
  );
  const raw = row?.metadata?.theme ?? null;
  const parsed = raw ? themeSchema.partial().safeParse(raw) : null;
  const user = parsed?.success ? parsed.data : null;
  return { organization, user, effective: { ...organization, ...user } };
}

export async function setUserTheme(
  userId: string,
  patch: Partial<ThemeSettings>
): Promise<EffectiveTheme> {
  const current = await getEffectiveTheme(userId);
  const nextUser = { ...current.user, ...patch };
  await db.query(
    `UPDATE users
        SET metadata = jsonb_set(COALESCE(metadata, '{}'::jsonb), '{theme}', $1::jsonb, true),
            updated_at = NOW()
      WHERE id = $2`,
    [JSON.stringify(nextUser), userId]
  );
  return getEffectiveTheme(userId);
}

export async function resetUserTheme(userId: string): Promise<EffectiveTheme> {
  await db.query(
    `UPDATE users SET metadata = COALESCE(metadata, '{}'::jsonb) - 'theme', updated_at = NOW() WHERE id = $1`,
    [userId]
  );
  return getEffectiveTheme(userId);
}

/** Test seam: forget cached state. */
export function __resetSettingsCacheForTests(): void {
  for (const key of Object.keys(stored)) delete stored[key as SettingsSection];
  tableReady = false;
}
