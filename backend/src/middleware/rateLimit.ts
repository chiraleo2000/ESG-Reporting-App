import { rateLimit } from 'express-rate-limit';
import { config } from '../config';
import { TooManyRequestsError } from './errorHandler';

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

/**
 * Build a limiter that reports through the shared error handler so a 429
 * uses the same envelope as every other error.
 */
const createLimiter = (max: number, message: string, windowMs: number = FIFTEEN_MINUTES_MS) =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, _res, next) => next(new TooManyRequestsError(message)),
  });

export const globalApiLimiter = createLimiter(
  config.rateLimit.maxRequests,
  'Too many requests, please try again later',
  config.rateLimit.windowMs
);

export const authRateLimiter = createLimiter(config.rateLimit.authMax, 'Too many authentication attempts');

export const mfaRateLimiter = createLimiter(config.rateLimit.mfaMax, 'Too many MFA attempts');
