/**
 * Auth Middleware Unit Tests — comprehensive coverage
 * Covers: authenticate, optionalAuth, authorize, authorizeSignature,
 * authorizeProjectOwner, generateTokens, verifyRefreshToken, generateToken,
 * hashPassword, comparePassword
 */

import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';

// Mock config BEFORE importing the module
jest.mock('../../src/config', () => ({
  config: {
    jwt: {
      secret: 'test-secret-key-123',
      refreshSecret: 'test-refresh-secret-key-456',
      expiresIn: '24h',
      refreshExpiresIn: '7d',
    },
    signature: {
      authorizedRoles: ['owner', 'director', 'auditor'],
    },
  },
}));

// Mock database for authorizeProjectMember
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
  },
  cacheKeys: {
    tokenBlacklist: (token: string) => `blacklist:${token}`,
  },
}));

jest.mock('../../src/services/auditService', () => ({
  logSecurityEvent: jest.fn().mockResolvedValue('audit-id'),
}));

jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import {
  authenticate,
  optionalAuth,
  authorize,
  authorizeSignature,
  authorizeProjectOwner,
  authorizeProjectMember,
  requireMfaCompleted,
  generateTokens,
  verifyRefreshToken,
  generateToken,
  hashPassword,
  comparePassword,
} from '../../src/middleware/auth';

import { db } from '../../src/config/database';
import { redis } from '../../src/config/redis';
import { clearUserStatusCache, invalidateUserStatus, USER_STATUS_TTL_MS } from '../../src/config/userStatusCache';

function mockRequest(overrides: any = {}): any {
  return {
    headers: {},
    params: {},
    body: {},
    user: undefined,
    ...overrides,
  };
}

function mockResponse(): any {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('Auth Middleware', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearUserStatusCache();
    (db.queryOne as jest.Mock).mockResolvedValue({ is_active: true, role: 'owner' });
  });

  // ==========================================================================
  // authenticate
  // ==========================================================================
  describe('authenticate', () => {
    it('should attach user to request with valid token', async () => {
      const payload = { userId: 'u-1', email: 'test@test.com', name: 'Test', role: 'owner' };
      const token = jwt.sign(payload, 'test-secret-key-123', { expiresIn: '1h' });
      const req = mockRequest({ headers: { authorization: `Bearer ${token}` } });
      const res = mockResponse();
      const next = jest.fn();

      await authenticate(req, res, next);

      expect(req.user).toBeDefined();
      expect(req.user.userId).toBe('u-1');
      expect(next).toHaveBeenCalledWith();
    });

    it('rejects an MFA challenge token presented as a Bearer access token (MFA bypass)', async () => {
      const token = jwt.sign({ userId: 'u-1', type: 'mfa_challenge' }, 'test-secret-key-123', { expiresIn: '5m' });
      const req = mockRequest({ headers: { authorization: `Bearer ${token}` } });
      const next = jest.fn();

      await authenticate(req, mockResponse(), next);

      expect(req.user).toBeUndefined();
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
    });

    it('does not attach a user from an MFA challenge token in optionalAuth', async () => {
      const token = jwt.sign({ userId: 'u-1', type: 'mfa_challenge' }, 'test-secret-key-123', { expiresIn: '5m' });
      const req = mockRequest({ headers: { authorization: `Bearer ${token}` } });
      const next = jest.fn();

      await optionalAuth(req, mockResponse(), next);

      expect(req.user).toBeUndefined();
      expect(next).toHaveBeenCalledWith();
    });

    it('should call next with UnauthorizedError when no header', async () => {
      const req = mockRequest({ headers: {} });
      const res = mockResponse();
      const next = jest.fn();

      await authenticate(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('No authentication token'),
      }));
    });

    it('should call next with UnauthorizedError when header has no Bearer', async () => {
      const req = mockRequest({ headers: { authorization: 'Basic xyz' } });
      const res = mockResponse();
      const next = jest.fn();

      await authenticate(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('No authentication token'),
      }));
    });

    it('should call next with UnauthorizedError for invalid token', async () => {
      const req = mockRequest({ headers: { authorization: 'Bearer invalid.token.here' } });
      const res = mockResponse();
      const next = jest.fn();

      await authenticate(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Invalid authentication token'),
      }));
    });

    it('should call next with UnauthorizedError for expired token', async () => {
      // TokenExpiredError extends JsonWebTokenError, so the first catch branch fires
      const now = Math.floor(Date.now() / 1000);
      const payload = { userId: 'u-1', iat: now - 3600, exp: now - 1800 };
      const token = jwt.sign(payload, 'test-secret-key-123');
      const req = mockRequest({ headers: { authorization: `Bearer ${token}` } });
      const res = mockResponse();
      const next = jest.fn();

      await authenticate(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: 'Authentication token expired',
      }));
    });

    describe('account status (deactivation / role changes)', () => {
      const signToken = (role = 'owner') =>
        jwt.sign({ userId: 'u-1', id: 'u-1', email: 't@t.com', name: 'T', role }, 'test-secret-key-123', { expiresIn: '1h' });
      const run = async (token: string) => {
        const req = mockRequest({ headers: { authorization: `Bearer ${token}` } });
        const next = jest.fn();
        await authenticate(req, mockResponse(), next);
        return { req, next };
      };

      it('rejects a still-valid token once the user is deactivated', async () => {
        (db.queryOne as jest.Mock).mockResolvedValueOnce({ is_active: false, role: 'owner' });
        const { req, next } = await run(signToken());
        expect(req.user).toBeUndefined();
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('disabled') }));
      });

      it('rejects a token for a user that no longer exists', async () => {
        (db.queryOne as jest.Mock).mockResolvedValueOnce(null);
        const { next } = await run(signToken());
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('no longer exists') }));
      });

      it('rejects a token that carries no subject', async () => {
        const token = jwt.sign({ email: 'x@y.z', role: 'owner' }, 'test-secret-key-123', { expiresIn: '1h' });
        const { next } = await run(token);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('disabled') }));
        expect(db.queryOne).not.toHaveBeenCalled();
      });

      it('uses the current database role instead of the stale token role', async () => {
        (db.queryOne as jest.Mock).mockResolvedValueOnce({ is_active: true, role: 'viewer' });
        const { req, next } = await run(signToken('owner'));
        expect(next).toHaveBeenCalledWith();
        expect(req.user.role).toBe('viewer');
      });

      it('caches the status, and applies a deactivation right after invalidation', async () => {
        const token = signToken();
        await run(token);
        await run(token);
        expect(db.queryOne).toHaveBeenCalledTimes(1);

        (db.queryOne as jest.Mock).mockResolvedValueOnce({ is_active: false, role: 'owner' });
        invalidateUserStatus('u-1');
        const { next } = await run(token);
        expect(db.queryOne).toHaveBeenCalledTimes(2);
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('disabled') }));
      });

      it('re-reads the database after the cache TTL elapses', async () => {
        const token = signToken();
        const now = Date.now();
        const spy = jest.spyOn(Date, 'now');
        spy.mockReturnValue(now);
        await run(token);
        spy.mockReturnValue(now + USER_STATUS_TTL_MS + 1);
        await run(token);
        expect(db.queryOne).toHaveBeenCalledTimes(2);
      });

      it('fails closed when the status lookup errors', async () => {
        (db.queryOne as jest.Mock).mockRejectedValueOnce(new Error('db down'));
        const { req, next } = await run(signToken());
        expect(req.user).toBeUndefined();
        expect(next).toHaveBeenCalledWith(expect.objectContaining({ message: 'db down' }));
      });
    });
  });

  // ==========================================================================
  // optionalAuth
  // ==========================================================================
  describe('optionalAuth', () => {
    it('should attach user when valid token present', async () => {
      const payload = { userId: 'u-1', email: 'a@b.com', role: 'viewer' };
      const token = jwt.sign(payload, 'test-secret-key-123', { expiresIn: '1h' });
      const req = mockRequest({ headers: { authorization: `Bearer ${token}` } });
      const res = mockResponse();
      const next = jest.fn();

      await optionalAuth(req, res, next);

      expect(req.user).toBeDefined();
      expect(req.user.userId).toBe('u-1');
      expect(next).toHaveBeenCalledWith();
    });

    it('should proceed without user when no header', async () => {
      const req = mockRequest({ headers: {} });
      const res = mockResponse();
      const next = jest.fn();

      await optionalAuth(req, res, next);

      expect(req.user).toBeUndefined();
      expect(next).toHaveBeenCalledWith();
    });

    it('should proceed without user on invalid token', async () => {
      const req = mockRequest({ headers: { authorization: 'Bearer invalid' } });
      const res = mockResponse();
      const next = jest.fn();

      await optionalAuth(req, res, next);

      expect(req.user).toBeUndefined();
      expect(next).toHaveBeenCalledWith();
    });
  });

  // ==========================================================================
  // authorize
  // ==========================================================================
  describe('authorize', () => {
    it('should allow authorized role', () => {
      const middleware = authorize('owner', 'director');
      const req = mockRequest({ user: { userId: 'u-1', role: 'owner' } });
      const res = mockResponse();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalledWith();
    });

    it('should reject unauthorized role', () => {
      const middleware = authorize('owner', 'director');
      const req = mockRequest({ user: { userId: 'u-1', role: 'viewer' } });
      const res = mockResponse();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Insufficient permissions'),
      }));
    });

    it('should reject when no user authenticated', () => {
      const middleware = authorize('owner');
      const req = mockRequest({});
      const res = mockResponse();
      const next = jest.fn();

      middleware(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Authentication required'),
      }));
    });
  });

  // ==========================================================================
  // authorizeSignature
  // ==========================================================================
  describe('authorizeSignature', () => {
    it('should allow authorized signer with correct role', () => {
      const req = mockRequest({ user: { userId: 'u-1', role: 'owner', signatureAuthorized: true } });
      const res = mockResponse();
      const next = jest.fn();

      authorizeSignature(req, res, next);

      expect(next).toHaveBeenCalledWith();
    });

    it('should reject when not signature authorized', () => {
      const req = mockRequest({ user: { userId: 'u-1', role: 'owner', signatureAuthorized: false } });
      const res = mockResponse();
      const next = jest.fn();

      authorizeSignature(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Not authorized to sign'),
      }));
    });

    it('should reject when role is not in authorizedRoles', () => {
      const req = mockRequest({ user: { userId: 'u-1', role: 'viewer', signatureAuthorized: true } });
      const res = mockResponse();
      const next = jest.fn();

      authorizeSignature(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('role is not authorized'),
      }));
    });

    it('should reject when no user', () => {
      const req = mockRequest({});
      const res = mockResponse();
      const next = jest.fn();

      authorizeSignature(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Authentication required'),
      }));
    });
  });

  // ==========================================================================
  // authorizeProjectMember / authorizeProjectOwner
  // ==========================================================================
  describe('authorizeProjectMember', () => {
    it('should allow member meeting min role', async () => {
      (db.queryOne as jest.Mock).mockResolvedValue({ role: 'owner' });
      const middleware = authorizeProjectMember('owner');
      const req = mockRequest({ user: { userId: 'u-1' }, params: { projectId: 'p-1' } });
      const res = mockResponse();
      const next = jest.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith();
      expect(req.projectRole).toBe('owner');
    });

    it('should allow editor when minRole is viewer', async () => {
      (db.queryOne as jest.Mock).mockResolvedValue({ role: 'editor' });
      const middleware = authorizeProjectMember('viewer');
      const req = mockRequest({ user: { userId: 'u-1' }, params: { projectId: 'p-1' } });
      const res = mockResponse();
      const next = jest.fn();

      await middleware(req, res, next);
      expect(next).toHaveBeenCalledWith();
    });

    it('should reject insufficient role', async () => {
      (db.queryOne as jest.Mock).mockResolvedValue({ role: 'viewer' });
      const middleware = authorizeProjectMember('editor');
      const req = mockRequest({ user: { userId: 'u-1' }, params: { projectId: 'p-1' } });
      const res = mockResponse();
      const next = jest.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Insufficient project permissions'),
      }));
    });

    it('should reject non-member', async () => {
      (db.queryOne as jest.Mock).mockResolvedValue(null);
      const middleware = authorizeProjectMember('viewer');
      const req = mockRequest({ user: { userId: 'u-1' }, params: { projectId: 'p-1' } });
      const res = mockResponse();
      const next = jest.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Not authorized to access'),
      }));
    });

    it('should reject when no user', async () => {
      const middleware = authorizeProjectMember('viewer');
      const req = mockRequest({ params: { projectId: 'p-1' } });
      const res = mockResponse();
      const next = jest.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Authentication required'),
      }));
    });

    it('should reject when no project ID', async () => {
      const middleware = authorizeProjectMember('viewer');
      const req = mockRequest({ user: { userId: 'u-1' }, params: {}, body: {} });
      const res = mockResponse();
      const next = jest.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('Project ID required'),
      }));
    });

    it('should use custom param name via authorizeProjectOwner alias', async () => {
      (db.queryOne as jest.Mock).mockResolvedValue({ role: 'owner' });
      const middleware = authorizeProjectOwner('pid');
      const req = mockRequest({ user: { userId: 'u-1' }, params: { pid: 'p-1' } });
      const res = mockResponse();
      const next = jest.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith();
    });

    it('should use body projectId when param missing', async () => {
      (db.queryOne as jest.Mock).mockResolvedValue({ role: 'owner' });
      const middleware = authorizeProjectOwner();
      const req = mockRequest({ user: { userId: 'u-1' }, params: {}, body: { projectId: 'p-1' } });
      const res = mockResponse();
      const next = jest.fn();

      await middleware(req, res, next);

      expect(next).toHaveBeenCalledWith();
    });

    it('should reject blacklisted tokens in authenticate', async () => {
      (redis.exists as jest.Mock).mockResolvedValueOnce(1);
      const payload = { userId: 'u-1', email: 'test@test.com', name: 'Test', role: 'owner' };
      const token = jwt.sign(payload, 'test-secret-key-123', { expiresIn: '1h' });
      const req = mockRequest({ headers: { authorization: `Bearer ${token}` } });
      const res = mockResponse();
      const next = jest.fn();

      await authenticate(req, res, next);

      expect(next).toHaveBeenCalledWith(expect.objectContaining({
        message: expect.stringContaining('revoked'),
      }));
      (redis.exists as jest.Mock).mockResolvedValue(0);
    });
  });

  // ==========================================================================
  // generateTokens
  // ==========================================================================
  describe('generateTokens', () => {
    it('should generate access and refresh tokens', () => {
      const payload = {
        id: 'u-1',
        userId: 'u-1',
        email: 'test@test.com',
        name: 'Test',
        role: 'owner' as const,
        signatureAuthorized: true,
      };

      const tokens = generateTokens(payload);

      expect(tokens).toHaveProperty('accessToken');
      expect(tokens).toHaveProperty('refreshToken');
      expect(typeof tokens.accessToken).toBe('string');
      expect(typeof tokens.refreshToken).toBe('string');

      // Verify access token content
      const decoded = jwt.verify(tokens.accessToken, 'test-secret-key-123') as any;
      expect(decoded.userId).toBe('u-1');
    });
  });

  // ==========================================================================
  // verifyRefreshToken
  // ==========================================================================
  describe('verifyRefreshToken', () => {
    it('should verify valid refresh token', () => {
      const token = jwt.sign(
        { userId: 'u-1', type: 'refresh' },
        'test-refresh-secret-key-456',
        { expiresIn: '7d' }
      );

      const result = verifyRefreshToken(token);
      expect(result).toEqual({ userId: 'u-1' });
    });

    it('should throw for non-refresh token', () => {
      const token = jwt.sign(
        { userId: 'u-1', type: 'access' },
        'test-refresh-secret-key-456',
        { expiresIn: '1h' }
      );

      expect(() => verifyRefreshToken(token)).toThrow('Invalid refresh token');
    });

    it('should throw for invalid token', () => {
      expect(() => verifyRefreshToken('invalid-token')).toThrow();
    });
  });

  // ==========================================================================
  // generateToken
  // ==========================================================================
  describe('generateToken', () => {
    it('should generate a JWT for a user', () => {
      const user = {
        id: 'u-1',
        email: 'test@test.com',
        name: 'Test User',
        company: 'TestCo',
        role: 'owner' as const,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const token = generateToken(user);
      expect(typeof token).toBe('string');

      const decoded = jwt.verify(token, 'test-secret-key-123') as any;
      expect(decoded.userId).toBe('u-1');
      expect(decoded.email).toBe('test@test.com');
      expect(decoded.signatureAuthorized).toBe(true); // owner is in authorizedRoles
    });

    it('should set signatureAuthorized false for viewer', () => {
      const user = {
        id: 'u-2',
        email: 'viewer@test.com',
        name: 'Viewer',
        company: null,
        role: 'viewer' as const,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const token = generateToken(user);
      const decoded = jwt.verify(token, 'test-secret-key-123') as any;
      expect(decoded.signatureAuthorized).toBe(false);
    });
  });

  // ==========================================================================
  // hashPassword / comparePassword
  // ==========================================================================
  describe('hashPassword', () => {
    it('should hash a password', async () => {
      const hash = await hashPassword('mypassword');
      expect(hash).toBeDefined();
      expect(hash).not.toBe('mypassword');
      expect(hash.startsWith('$2')).toBe(true); // bcrypt prefix
    });
  });

  describe('requireMfaCompleted', () => {
    it('allows roles below director without an otp amr claim', () => {
      const req = mockRequest({ user: { id: 'u-1', role: 'editor', amr: ['pwd'] } });
      const res = mockResponse();
      const next = jest.fn();

      requireMfaCompleted(req, res, next);

      expect(next).toHaveBeenCalledWith();
    });

    it('rejects owner and director sessions that have not completed TOTP', () => {
      const res = mockResponse();
      const next = jest.fn();

      requireMfaCompleted(mockRequest({ user: { id: 'u-1', role: 'owner', amr: ['pwd'] } }), res, next);
      requireMfaCompleted(
        mockRequest({
          user: { id: 'u-2', role: 'viewer', amr: ['pwd'] },
          projectRole: 'director',
        }),
        res,
        next
      );

      expect(next).toHaveBeenNthCalledWith(1, expect.objectContaining({
        message: 'MFA verification required for this operation',
      }));
      expect(next).toHaveBeenNthCalledWith(2, expect.objectContaining({
        message: 'MFA verification required for this operation',
      }));
    });

    it('allows owner when amr includes otp', () => {
      const req = mockRequest({ user: { id: 'u-1', role: 'owner', amr: ['pwd', 'otp'] } });
      const res = mockResponse();
      const next = jest.fn();

      requireMfaCompleted(req, res, next);

      expect(next).toHaveBeenCalledWith();
    });
  });

  describe('comparePassword', () => {
    it('should return true for matching password', async () => {
      const hash = await hashPassword('secret123');
      const result = await comparePassword('secret123', hash);
      expect(result).toBe(true);
    });

    it('should return false for non-matching password', async () => {
      const hash = await hashPassword('secret123');
      const result = await comparePassword('wrong', hash);
      expect(result).toBe(false);
    });
  });
});
