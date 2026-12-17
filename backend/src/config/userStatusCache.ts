/**
 * Short-lived cache of per-user account status used by the authentication
 * middleware.
 *
 * A signed access token stays cryptographically valid until it expires, so the
 * middleware re-checks the account (active flag + current role) against the
 * database. To keep that off the hot path the result is cached for a few
 * seconds; deactivating a user or changing a role calls `invalidateUserStatus`
 * so the change applies immediately on this instance and within
 * `USER_STATUS_TTL_MS` on any other instance.
 *
 * Kept free of database imports so it can be shared without import cycles.
 */

export const USER_STATUS_TTL_MS = 10_000;
const MAX_ENTRIES = 5_000;

export interface UserStatus {
  isActive: boolean;
  role: string;
}

interface Entry extends UserStatus {
  expiresAt: number;
}

const cache = new Map<string, Entry>();

export function getCachedUserStatus(userId: string, now: number = Date.now()): UserStatus | null {
  const entry = cache.get(userId);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    cache.delete(userId);
    return null;
  }
  return { isActive: entry.isActive, role: entry.role };
}

export function setCachedUserStatus(userId: string, status: UserStatus, now: number = Date.now()): void {
  if (cache.size >= MAX_ENTRIES) {
    // Drop the oldest entry (Map preserves insertion order).
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.delete(userId);
  cache.set(userId, { ...status, expiresAt: now + USER_STATUS_TTL_MS });
}

/** Forget a user's cached status so the next request re-reads the database. */
export function invalidateUserStatus(userId: string): void {
  cache.delete(userId);
}

export function clearUserStatusCache(): void {
  cache.clear();
}
