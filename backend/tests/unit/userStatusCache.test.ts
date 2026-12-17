import {
  clearUserStatusCache,
  getCachedUserStatus,
  invalidateUserStatus,
  setCachedUserStatus,
  USER_STATUS_TTL_MS,
} from '../../src/config/userStatusCache';

describe('userStatusCache', () => {
  beforeEach(() => clearUserStatusCache());

  it('returns null for unknown users', () => {
    expect(getCachedUserStatus('nobody')).toBeNull();
  });

  it('stores and returns a status until the TTL elapses', () => {
    setCachedUserStatus('u1', { isActive: true, role: 'editor' }, 1000);
    expect(getCachedUserStatus('u1', 1000 + USER_STATUS_TTL_MS - 1)).toEqual({ isActive: true, role: 'editor' });
    expect(getCachedUserStatus('u1', 1000 + USER_STATUS_TTL_MS)).toBeNull();
  });

  it('invalidates a single user', () => {
    setCachedUserStatus('u1', { isActive: true, role: 'editor' });
    setCachedUserStatus('u2', { isActive: true, role: 'viewer' });
    invalidateUserStatus('u1');
    expect(getCachedUserStatus('u1')).toBeNull();
    expect(getCachedUserStatus('u2')).not.toBeNull();
  });

  it('stays bounded by evicting the oldest entries', () => {
    for (let i = 0; i < 5100; i++) setCachedUserStatus(`u${i}`, { isActive: true, role: 'viewer' });
    expect(getCachedUserStatus('u0')).toBeNull();
    expect(getCachedUserStatus('u5099')).not.toBeNull();
  });
});
