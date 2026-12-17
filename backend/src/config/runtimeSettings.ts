/**
 * Runtime settings
 *
 * A tiny in-process holder for the few configuration values that administrators
 * can change from Settings > Administration without a redeploy. Defaults come
 * from the validated environment (`config`); `settingsService` overwrites them
 * with the values persisted in the `system_settings` table at start-up and on
 * every update.
 *
 * Kept free of database imports so that low-level modules (redis, auth,
 * validation) can read it without creating import cycles.
 */
import { config } from './env';

export interface PasswordPolicy {
  minLength: number;
  requireLowercase: boolean;
  requireUppercase: boolean;
  requireDigit: boolean;
  requireSpecial: boolean;
}

export type MfaEnforcement = 'off' | 'privileged' | 'all';

export interface CacheRuntime {
  enabled: boolean;
  defaultTtlSeconds: number;
}

export interface SessionRuntime {
  accessTokenExpiresIn: string;
  refreshTokenExpiresIn: string;
}

export const DEFAULT_PASSWORD_POLICY: PasswordPolicy = {
  minLength: 10,
  requireLowercase: true,
  requireUppercase: true,
  requireDigit: true,
  requireSpecial: true,
};

let passwordPolicy: PasswordPolicy = { ...DEFAULT_PASSWORD_POLICY };
let mfaEnforcement: MfaEnforcement = 'off';
let cacheRuntime: CacheRuntime = {
  enabled: true,
  defaultTtlSeconds: config.redis?.ttlSeconds ?? 86400,
};
let sessionRuntime: SessionRuntime = {
  accessTokenExpiresIn: config.jwt?.expiresIn ?? '24h',
  refreshTokenExpiresIn: config.jwt?.refreshExpiresIn ?? '7d',
};
let statementTimeoutMs = 0;
let slowQueryThresholdMs = 1000;

export const getPasswordPolicy = (): PasswordPolicy => passwordPolicy;
export const setPasswordPolicy = (next: PasswordPolicy): void => {
  passwordPolicy = { ...next };
};

export const getMfaEnforcement = (): MfaEnforcement => mfaEnforcement;
export const setMfaEnforcement = (next: MfaEnforcement): void => {
  mfaEnforcement = next;
};

export const getCacheRuntime = (): CacheRuntime => cacheRuntime;
export const setCacheRuntime = (next: CacheRuntime): void => {
  cacheRuntime = { ...next };
};

export const getSessionRuntime = (): SessionRuntime => sessionRuntime;
export const setSessionRuntime = (next: SessionRuntime): void => {
  sessionRuntime = { ...next };
};

/**
 * Monotonic counter bumped whenever the stored LLM settings are (re)applied, so
 * consumers that cache a provider/model (embeddings) can invalidate immediately.
 */
let llmConfigVersion = 0;
export const getLlmConfigVersion = (): number => llmConfigVersion;
export const bumpLlmConfigVersion = (): void => {
  llmConfigVersion += 1;
};

export const getStatementTimeoutMs = (): number => statementTimeoutMs;
export const setStatementTimeoutMs = (next: number): void => {
  statementTimeoutMs = next;
};

export const getSlowQueryThresholdMs = (): number => slowQueryThresholdMs;
export const setSlowQueryThresholdMs = (next: number): void => {
  slowQueryThresholdMs = next;
};

/**
 * Check a password against a policy and return every violated rule.
 * An empty array means the password is acceptable.
 */
export function checkPasswordPolicy(
  password: string,
  policy: PasswordPolicy = passwordPolicy
): string[] {
  const problems: string[] = [];
  if (password.length < policy.minLength) {
    problems.push(`Password must be at least ${policy.minLength} characters`);
  }
  if (policy.requireLowercase && !/[a-z]/.test(password)) {
    problems.push('Password must include a lowercase letter');
  }
  if (policy.requireUppercase && !/[A-Z]/.test(password)) {
    problems.push('Password must include an uppercase letter');
  }
  if (policy.requireDigit && !/\d/.test(password)) {
    problems.push('Password must include a digit');
  }
  if (policy.requireSpecial && !/[^A-Za-z0-9]/.test(password)) {
    problems.push('Password must include a special character');
  }
  return problems;
}

/** Parse "15m", "24h", "7d" style durations into milliseconds (0 when invalid). */
export function durationToMs(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) return 0;
  const unit: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
  return Number(match[1]) * unit[match[2]];
}
