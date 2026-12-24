/**
 * Administration service
 *
 * Read/diagnose/maintain operations behind Settings > Administration:
 * user & role management, system health, database status/test, cache
 * statistics and clearing, LLM connectivity test, security overview and the
 * system-wide audit log. Nothing here ever returns secrets.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, pool } from '../config/database';
import { redis } from '../config/redis';
import { config } from '../config/env';
import {
  checkPasswordPolicy,
  getCacheRuntime,
  getMfaEnforcement,
  getPasswordPolicy,
  getSessionRuntime,
} from '../config/runtimeSettings';
import { invalidateUserStatus } from '../config/userStatusCache';
import { hashPassword } from '../middleware/auth';
import { BadRequestError, ConflictError, NotFoundError } from '../middleware/errorHandler';
import { generateId } from '../utils/helpers';
import { logger } from '../utils/logger';
import { getLlmApiKey, getSection } from './settingsService';
import { assertAllowedOutboundUrl } from '../utils/outboundUrl';

// ---------------------------------------------------------------------------
// App info
// ---------------------------------------------------------------------------

let cachedVersion: string | null = null;

export function getAppVersion(): string {
  if (cachedVersion) return cachedVersion;
  const candidates = [
    path.resolve(__dirname, '../../package.json'),
    path.resolve(__dirname, '../package.json'),
    path.resolve(process.cwd(), 'package.json'),
  ];
  for (const file of candidates) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: string };
      if (parsed.version) {
        cachedVersion = parsed.version;
        return cachedVersion;
      }
    } catch {
      /* try next candidate */
    }
  }
  cachedVersion = process.env.APP_VERSION || '1.0.0';
  return cachedVersion;
}

export function getAppInfo() {
  return {
    name: 'ESG Reporting Platform',
    version: getAppVersion(),
    environment: config.nodeEnv,
    nodeVersion: process.version,
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    commit: process.env.GIT_COMMIT || process.env.GIT_SHA || null,
    startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    standards: Object.keys(config.standards),
  };
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

interface ComponentHealth {
  status: 'up' | 'down' | 'disabled';
  latencyMs: number | null;
  detail?: string;
}

async function timed(fn: () => Promise<unknown>): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const start = Date.now();
  try {
    await fn();
    return { ok: true, latencyMs: Date.now() - start };
  } catch (error) {
    return { ok: false, latencyMs: Date.now() - start, error: safeError(error) };
  }
}

/** Error text without connection strings, hosts or credentials. */
export function safeError(error: unknown): string {
  let raw: string;
  if (error instanceof Error) raw = error.message;
  else if (typeof error === 'string' || typeof error === 'number') raw = String(error);
  else raw = 'Unknown error';
  return raw
    .replaceAll(/\b[a-z][a-z0-9+.-]*:\/\/[^\s]+/gi, '[redacted-url]')
    .replaceAll(/(password|secret|token|key)=\S+/gi, '$1=[redacted]')
    .slice(0, 300);
}

export async function getSystemHealth() {
  const [dbCheck, redisCheck] = await Promise.all([
    timed(() => pool.query('SELECT 1')),
    timed(() => redis.ping()),
  ]);
  const database: ComponentHealth = {
    status: dbCheck.ok ? 'up' : 'down',
    latencyMs: dbCheck.latencyMs,
    ...(dbCheck.error ? { detail: dbCheck.error } : {}),
  };
  const cache: ComponentHealth = !getCacheRuntime().enabled
    ? { status: 'disabled', latencyMs: null, detail: 'Cache disabled in settings' }
    : {
        status: redisCheck.ok ? 'up' : 'down',
        latencyMs: redisCheck.latencyMs,
        ...(redisCheck.error ? { detail: redisCheck.error } : {}),
      };

  const memory = process.memoryUsage();
  let overall: 'healthy' | 'degraded' | 'unhealthy' = 'unhealthy';
  if (database.status === 'up') {
    overall = cache.status === 'down' ? 'degraded' : 'healthy';
  }

  return {
    status: overall,
    checkedAt: new Date().toISOString(),
    components: { database, cache },
    process: {
      uptimeSeconds: Math.round(process.uptime()),
      rssMb: Math.round(memory.rss / 1048576),
      heapUsedMb: Math.round(memory.heapUsed / 1048576),
      heapTotalMb: Math.round(memory.heapTotal / 1048576),
      cpuCount: os.cpus().length,
      loadAverage: os.loadavg().map((n) => Math.round(n * 100) / 100),
      freeMemoryMb: Math.round(os.freemem() / 1048576),
      totalMemoryMb: Math.round(os.totalmem() / 1048576),
    },
  };
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

function describeConnection() {
  try {
    const url = new URL(config.database.url);
    return {
      host: url.hostname,
      port: url.port ? Number(url.port) : 5432,
      database: url.pathname.replace(/^\//, ''),
      user: decodeURIComponent(url.username || ''),
      password: url.password ? '••••••••' : null,
      ssl: /sslmode=(require|verify)/i.test(url.search),
    };
  } catch {
    return { host: null, port: null, database: null, user: null, password: null, ssl: false };
  }
}

export async function getDatabaseStatus() {
  const check = await timed(() => pool.query('SELECT 1'));
  let server: Record<string, unknown> = {};
  if (check.ok) {
    try {
      const { rows } = await db.query<{
        version: string;
        size_bytes: string;
        connections: string;
        max_connections: string;
      }>(
        `SELECT version() AS version,
                pg_database_size(current_database())::text AS size_bytes,
                (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database())::text AS connections,
                current_setting('max_connections') AS max_connections`
      );
      const row = rows[0];
      server = {
        version: row.version.split(' on ')[0],
        sizeMb: Math.round((Number(row.size_bytes) / 1048576) * 10) / 10,
        activeConnections: Number(row.connections),
        maxConnections: Number(row.max_connections),
      };
    } catch (error) {
      server = { error: safeError(error) };
    }
  }
  return {
    status: check.ok ? 'connected' : 'unreachable',
    latencyMs: check.latencyMs,
    ...(check.error ? { error: check.error } : {}),
    connection: describeConnection(),
    pool: {
      min: config.database.poolMin,
      max: config.database.poolMax,
      total: pool.totalCount,
      idle: pool.idleCount,
      waiting: pool.waitingCount,
    },
    server,
  };
}

export async function testDatabaseConnection() {
  const result = await timed(async () => {
    const { rows } = await pool.query('SELECT NOW() AS now');
    return rows[0];
  });
  return {
    ok: result.ok,
    latencyMs: result.latencyMs,
    message: result.ok ? `Connected in ${result.latencyMs} ms` : (result.error ?? 'Connection failed'),
  };
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

export const CACHE_SCOPES = {
  'emission-factors': 'ef:*',
  grid: 'grid:*',
  serpapi: 'serpapi:*',
  calculations: 'calc:*',
  reports: 'report:*',
  projects: 'project:*',
  users: 'user:*',
  audit: 'audit:*',
} as const;
export type CacheScope = keyof typeof CACHE_SCOPES | 'all';

const SCAN_LIMIT = 20_000;

async function scanKeys(match: string, limit = SCAN_LIMIT): Promise<{ keys: string[]; truncated: boolean }> {
  const keys: string[] = [];
  let cursor = '0';
  do {
    const [next, batch] = await redis.scan(cursor, 'MATCH', match, 'COUNT', 500);
    cursor = next;
    keys.push(...batch);
    if (keys.length >= limit) return { keys: keys.slice(0, limit), truncated: true };
  } while (cursor !== '0');
  return { keys, truncated: false };
}

function parseInfo(info: string): Record<string, string> {
  return Object.fromEntries(
    info
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith('#') && line.includes(':'))
      .map((line) => {
        const idx = line.indexOf(':');
        return [line.slice(0, idx), line.slice(idx + 1)];
      })
  );
}

export async function getCacheStats() {
  const runtime = getCacheRuntime();
  try {
    const [infoRaw, dbSize] = await Promise.all([redis.info(), redis.dbsize()]);
    const info = parseInfo(infoRaw);
    const hits = Number(info.keyspace_hits ?? 0);
    const misses = Number(info.keyspace_misses ?? 0);
    const { keys, truncated } = await scanKeys('*');
    const namespaces: Record<string, number> = {};
    for (const key of keys) {
      const ns = key.includes(':') ? key.split(':')[0] : 'other';
      namespaces[ns] = (namespaces[ns] ?? 0) + 1;
    }
    return {
      connected: true,
      enabled: runtime.enabled,
      defaultTtlSeconds: runtime.defaultTtlSeconds,
      version: info.redis_version ?? null,
      uptimeSeconds: Number(info.uptime_in_seconds ?? 0),
      usedMemory: info.used_memory_human ?? null,
      connectedClients: Number(info.connected_clients ?? 0),
      totalKeys: dbSize,
      hits,
      misses,
      hitRatePercent: hits + misses > 0 ? Math.round((hits / (hits + misses)) * 1000) / 10 : null,
      namespaces,
      namespacesTruncated: truncated,
      clearableScopes: ['all', ...Object.keys(CACHE_SCOPES)],
    };
  } catch (error) {
    return {
      connected: false,
      enabled: runtime.enabled,
      defaultTtlSeconds: runtime.defaultTtlSeconds,
      error: safeError(error),
      clearableScopes: ['all', ...Object.keys(CACHE_SCOPES)],
    };
  }
}

/**
 * Delete cached keys. Auth token blacklist entries (`blacklist:*`) are never
 * touched so clearing the cache cannot resurrect logged-out sessions.
 */
export async function clearCache(scope: CacheScope): Promise<{ scope: CacheScope; deleted: number }> {
  const patterns = scope === 'all' ? Object.values(CACHE_SCOPES) : [CACHE_SCOPES[scope]];
  const perPattern = await Promise.all(
    patterns.map(async (pattern) => {
      const { keys } = await scanKeys(pattern, 100_000);
      const batches: string[][] = [];
      for (let i = 0; i < keys.length; i += 500) {
        batches.push(keys.slice(i, i + 500));
      }
      const counts = await Promise.all(batches.map((batch) => redis.unlink(...batch)));
      return counts.reduce((sum, count) => sum + count, 0);
    })
  );
  const deleted = perPattern.reduce((sum, count) => sum + count, 0);
  return { scope, deleted };
}

// ---------------------------------------------------------------------------
// LLM connection test
// ---------------------------------------------------------------------------

export interface LlmTestInput {
  provider?: 'none' | 'openai' | 'azure' | 'ollama' | 'custom';
  baseUrl?: string;
  apiKey?: string | null;
}

/** Remove trailing "/" characters without a backtracking regular expression. */
function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

/** Build the models-listing URL and auth headers for the chosen provider. */
export function buildLlmRequest(
  provider: string,
  baseUrl: string,
  apiKey: string | null | undefined
): { url: string; headers: Record<string, string> } {
  const headers: Record<string, string> = { Accept: 'application/json' };
  switch (provider) {
    case 'openai':
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      return { url: `${baseUrl || 'https://api.openai.com/v1'}/models`, headers };
    case 'azure':
      if (!baseUrl) throw new BadRequestError('Azure OpenAI requires a base URL (your resource endpoint).');
      if (apiKey) headers['api-key'] = apiKey;
      return { url: `${baseUrl}/openai/models?api-version=2024-10-21`, headers };
    case 'ollama':
      return { url: `${baseUrl || 'http://localhost:11434'}/api/tags`, headers };
    default:
      if (!baseUrl) throw new BadRequestError('A base URL is required for a custom provider.');
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      return { url: `${baseUrl}/models`, headers };
  }
}

function describeLlmHttpFailure(status: number): string {
  return status === 401 || status === 403
    ? `The provider rejected the credentials (HTTP ${status}).`
    : `The provider answered with HTTP ${status}.`;
}

export async function testLlmConnection(input: LlmTestInput = {}) {
  const saved = (await getSection('llm')) as {
    provider: string;
    baseUrl: string;
    timeoutMs: number;
  };
  const provider = input.provider ?? saved.provider;
  if (provider === 'none') {
    throw new BadRequestError('No LLM provider is configured. Choose a provider first.');
  }
  const baseUrl = stripTrailingSlashes((input.baseUrl ?? saved.baseUrl ?? '').trim());
  // The stored key is only ever sent to the stored endpoint: testing a different base URL
  // must come with its own key, otherwise the saved secret could be exfiltrated (SSRF).
  const savedBaseUrl = stripTrailingSlashes((saved.baseUrl ?? '').trim());
  const apiKey = input.apiKey || (baseUrl === savedBaseUrl ? await getLlmApiKey() : null);

  const { url, headers } = buildLlmRequest(provider, baseUrl, apiKey);

  try {
    assertAllowedOutboundUrl(url);
  } catch {
    throw new BadRequestError('Base URL must be a valid http(s) URL that is not a metadata or link-local address');
  }
  if (provider !== 'ollama' && !apiKey) {
    return { ok: false, provider, latencyMs: 0, message: 'No API key is saved for this provider.' };
  }

  const start = Date.now();
  try {
    const response = await fetch(url, {
      headers,
      redirect: 'error', // never follow redirects (keeps credentials and probes on the target host)
      signal: AbortSignal.timeout(Math.min(saved.timeoutMs || 10_000, 15_000)),
    });
    const latencyMs = Date.now() - start;
    if (!response.ok) {
      return {
        ok: false,
        provider,
        latencyMs,
        status: response.status,
        message: describeLlmHttpFailure(response.status),
      };
    }
    let modelCount: number | null = null;
    try {
      const body = (await response.json()) as { data?: unknown[]; models?: unknown[] };
      modelCount = (body.data ?? body.models ?? []).length;
    } catch {
      /* non-JSON success body is fine */
    }
    const modelSuffix = modelCount === null ? '' : ` (${modelCount} models available)`;
    return {
      ok: true,
      provider,
      latencyMs,
      status: response.status,
      modelCount,
      message: `Connected in ${latencyMs} ms${modelSuffix}`,
    };
  } catch (error) {
    logger.warn('LLM connection test failed', { provider, error: safeError(error) });
    return {
      ok: false,
      provider,
      latencyMs: Date.now() - start,
      message: `Could not reach the provider: ${safeError(error)}`,
    };
  }
}

// ---------------------------------------------------------------------------
// Security overview + audit
// ---------------------------------------------------------------------------

export async function getSecurityOverview() {
  const session = getSessionRuntime();
  let mfa = { enabledUsers: 0, activeUsers: 0 };
  let unresolvedAlerts: number | null = null;
  try {
    const row = await db.queryOne<{ enabled: string; active: string }>(
      `SELECT count(*) FILTER (WHERE mfa_enabled = true AND is_active = true)::text AS enabled,
              count(*) FILTER (WHERE is_active = true)::text AS active
         FROM users`
    );
    mfa = { enabledUsers: Number(row?.enabled ?? 0), activeUsers: Number(row?.active ?? 0) };
    const alerts = await db.queryOne<{ count: string }>(
      'SELECT count(*)::text AS count FROM security_alerts WHERE resolved = false'
    );
    unresolvedAlerts = Number(alerts?.count ?? 0);
  } catch (error) {
    logger.warn('Security overview partially unavailable', { error: safeError(error) });
  }
  return {
    passwordPolicy: getPasswordPolicy(),
    session: {
      accessTokenExpiresIn: session.accessTokenExpiresIn,
      refreshTokenExpiresIn: session.refreshTokenExpiresIn,
    },
    mfa: { enforcement: getMfaEnforcement(), ...mfa },
    rateLimit: {
      windowMs: config.rateLimit.windowMs,
      maxRequests: config.rateLimit.maxRequests,
      authMax: config.rateLimit.authMax,
      mfaMax: config.rateLimit.mfaMax,
      editable: false,
      note: 'Rate limits are set with environment variables (RATE_LIMIT_*) and need a restart to change.',
    },
    cors: { allowedOrigins: config.cors.origin, editable: false },
    audit: { retentionDays: config.audit.retentionDays },
    trustProxy: config.trustProxy,
    unresolvedAlerts,
  };
}

export interface AuditQuery {
  page: number;
  limit: number;
  action?: string;
  entityType?: string;
  search?: string;
}

export async function listAuditLogs(query: AuditQuery) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (query.action) {
    params.push(query.action);
    where.push(`a.action = $${params.length}`);
  }
  if (query.entityType) {
    params.push(query.entityType);
    where.push(`a.entity_type = $${params.length}`);
  }
  if (query.search) {
    params.push(`%${query.search}%`);
    where.push(`(u.email ILIKE $${params.length} OR u.name ILIKE $${params.length} OR a.entity_id ILIKE $${params.length})`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(
    (
      await db.queryOne<{ count: string }>(
        `SELECT count(*)::text AS count FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ${clause}`,
        params
      )
    )?.count ?? 0
  );
  const offset = (query.page - 1) * query.limit;
  const { rows } = await db.query(
    `SELECT a.id, a.action, a.entity_type AS "entityType", a.entity_id AS "entityId",
            a.details, a.ip_address AS "ipAddress", a.created_at AS "createdAt",
            u.email AS "userEmail", u.name AS "userName"
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       ${clause}
       ORDER BY a.created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, offset]
  );
  return { rows, total };
}

// ---------------------------------------------------------------------------
// Users & roles
// ---------------------------------------------------------------------------

export const ASSIGNABLE_ROLES = ['owner', 'director', 'auditor', 'editor', 'viewer'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];
const PRIVILEGED_ROLES = new Set(['owner', 'admin']);

export interface UserListQuery {
  page: number;
  limit: number;
  search?: string;
  role?: string;
  status?: 'active' | 'inactive';
}

const USER_COLUMNS = `id, email, name, organization AS company, role, is_active AS "isActive",
  mfa_enabled AS "mfaEnabled", last_login_at AS "lastLogin", created_at AS "createdAt"`;

export async function listUsers(query: UserListQuery) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (query.search) {
    params.push(`%${query.search}%`);
    where.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length})`);
  }
  if (query.role) {
    params.push(query.role);
    where.push(`role = $${params.length}`);
  }
  if (query.status) {
    params.push(query.status === 'active');
    where.push(`is_active = $${params.length}`);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = Number(
    (await db.queryOne<{ count: string }>(`SELECT count(*)::text AS count FROM users ${clause}`, params))
      ?.count ?? 0
  );
  const { rows } = await db.query(
    `SELECT ${USER_COLUMNS} FROM users ${clause}
      ORDER BY created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, query.limit, (query.page - 1) * query.limit]
  );
  return { rows, total };
}

/** Random password that satisfies the current policy. */
export function generateTemporaryPassword(): string {
  const policy = getPasswordPolicy();
  const length = Math.max(16, policy.minLength + 4);
  const sets = {
    lower: 'abcdefghijkmnopqrstuvwxyz',
    upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    digit: '23456789',
    special: '!@#$%^&*-_=+?',
  };
  const all = Object.values(sets).join('');
  const pick = (chars: string) => chars[crypto.randomInt(chars.length)];
  const chars = [pick(sets.lower), pick(sets.upper), pick(sets.digit), pick(sets.special)];
  while (chars.length < length) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  const password = chars.join('');
  return checkPasswordPolicy(password).length === 0 ? password : generateTemporaryPassword();
}

export interface InviteInput {
  email: string;
  name: string;
  role: AssignableRole;
  company?: string;
}

export async function inviteUser(input: InviteInput) {
  const email = input.email.trim().toLowerCase();
  const existing = await db.queryOne('SELECT id FROM users WHERE lower(email) = $1', [email]);
  if (existing) throw new ConflictError('A user with this email already exists');

  const temporaryPassword = generateTemporaryPassword();
  const id = generateId();
  await db.query(
    `INSERT INTO users (id, email, password_hash, name, role, organization, is_active)
     VALUES ($1, $2, $3, $4, $5, $6, true)`,
    [id, email, await hashPassword(temporaryPassword), input.name.trim(), input.role, input.company ?? null]
  );
  const user = await db.queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
  return { user, temporaryPassword };
}

export async function updateUserAccess(
  actorId: string,
  targetId: string,
  patch: { role?: AssignableRole; isActive?: boolean }
) {
  const target = await db.queryOne<{ id: string; role: string; is_active: boolean }>(
    'SELECT id, role, is_active FROM users WHERE id = $1',
    [targetId]
  );
  if (!target) throw new NotFoundError('User not found');

  const nextRole = patch.role ?? target.role;
  const nextActive = patch.isActive ?? target.is_active;
  if (nextRole === target.role && nextActive === target.is_active) {
    return { user: await db.queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [targetId]), changes: {} };
  }

  if (actorId === targetId) {
    throw new BadRequestError('You cannot change your own role or deactivate your own account');
  }

  const losesPrivilege =
    PRIVILEGED_ROLES.has(target.role) &&
    target.is_active &&
    (!PRIVILEGED_ROLES.has(nextRole) || !nextActive);
  if (losesPrivilege) {
    const others = await db.queryOne<{ count: string }>(
      `SELECT count(*)::text AS count FROM users
        WHERE id <> $1 AND is_active = true AND role IN ('owner', 'admin')`,
      [targetId]
    );
    if (Number(others?.count ?? 0) === 0) {
      throw new BadRequestError('At least one active owner or administrator must remain');
    }
  }

  await db.query(
    'UPDATE users SET role = $1, is_active = $2, updated_at = NOW() WHERE id = $3',
    [nextRole, nextActive, targetId]
  );
  // Make the change effective for already-issued access tokens right away.
  invalidateUserStatus(targetId);

  if (!nextActive) {
    try {
      await db.query(
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
        [targetId]
      );
    } catch (error) {
      logger.warn('Could not revoke refresh tokens for deactivated user', { error: safeError(error) });
    }
  }

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (nextRole !== target.role) changes.role = { from: target.role, to: nextRole };
  if (nextActive !== target.is_active) changes.isActive = { from: target.is_active, to: nextActive };
  return { user: await db.queryOne(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [targetId]), changes };
}

export async function resetUserPassword(targetId: string) {
  const target = await db.queryOne<{ id: string }>('SELECT id FROM users WHERE id = $1', [targetId]);
  if (!target) throw new NotFoundError('User not found');
  const temporaryPassword = generateTemporaryPassword();
  await db.query(
    'UPDATE users SET password_hash = $1, password_changed_at = NOW(), updated_at = NOW() WHERE id = $2',
    [await hashPassword(temporaryPassword), targetId]
  );
  try {
    await db.query(
      'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL',
      [targetId]
    );
  } catch (error) {
    logger.warn('Could not revoke refresh tokens after password reset', { error: safeError(error) });
  }
  return { temporaryPassword };
}
