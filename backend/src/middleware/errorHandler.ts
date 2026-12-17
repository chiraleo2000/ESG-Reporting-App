import { Request, Response, NextFunction } from 'express';
import { logger } from '../utils/logger';
import { errorEnvelope } from '../utils/response';

// Custom error class
export class AppError extends Error {
  public statusCode: number;
  public isOperational: boolean;
  public code?: string;

  constructor(message: string, statusCode: number = 500, code?: string) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = true;
    this.code = code;
    
    Error.captureStackTrace(this, this.constructor);
  }
}

// Common error types
export class BadRequestError extends AppError {
  constructor(message: string = 'Bad Request') {
    super(message, 400, 'BAD_REQUEST');
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string = 'Unauthorized') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

export class ForbiddenError extends AppError {
  constructor(message: string = 'Forbidden') {
    super(message, 403, 'FORBIDDEN');
  }
}

export class NotFoundError extends AppError {
  constructor(message: string = 'Not Found') {
    super(message, 404, 'NOT_FOUND');
  }
}

export class ConflictError extends AppError {
  constructor(message: string = 'Conflict') {
    super(message, 409, 'CONFLICT');
  }
}

export class ValidationError extends AppError {
  public errors: Record<string, string>[];

  constructor(message: string = 'Validation Error', errors: Record<string, string>[] = []) {
    super(message, 422, 'VALIDATION_ERROR');
    this.errors = errors;
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message: string = 'Too many requests, please try again later') {
    super(message, 429, 'RATE_LIMITED');
  }
}

export class InternalServerError extends AppError {
  constructor(message: string = 'Internal Server Error') {
    super(message, 500, 'INTERNAL_ERROR');
  }
}

// 404 handler
export const notFoundHandler = (req: Request, res: Response, next: NextFunction) => {
  const error = new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`);
  next(error);
};

interface NormalizedError {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  operational: boolean;
}

// Postgres SQLSTATE codes that are caused by client input, not server faults
const PG_ERROR_MAP: Record<string, { statusCode: number; code: string; message: string }> = {
  '22P02': { statusCode: 400, code: 'BAD_REQUEST', message: 'Invalid input value' },
  '22003': { statusCode: 400, code: 'BAD_REQUEST', message: 'Numeric value out of range' },
  '23502': { statusCode: 400, code: 'BAD_REQUEST', message: 'A required value is missing' },
  '23505': { statusCode: 409, code: 'CONFLICT', message: 'Resource already exists' },
  '23503': { statusCode: 409, code: 'CONFLICT', message: 'Resource is referenced by, or references, another record' },
};

const PG_SQLSTATE = /^[0-9A-Z]{5}$/;

function lookupKnownError(err: Record<string, any>): NormalizedError | null {
  // Malformed / oversized request bodies (body-parser)
  if (err.type === 'entity.parse.failed') {
    return { statusCode: 400, code: 'BAD_REQUEST', message: 'Malformed JSON in request body', operational: true };
  }
  if (err.type === 'entity.too.large') {
    return { statusCode: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large', operational: true };
  }

  // File upload limits (multer)
  if (err.name === 'MulterError') {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    return {
      statusCode: tooLarge ? 413 : 400,
      code: tooLarge ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST',
      message: tooLarge ? 'Uploaded file is too large' : String(err.message),
      operational: true,
    };
  }

  // JWT problems surfaced outside the auth middleware
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return { statusCode: 401, code: 'UNAUTHORIZED', message: 'Invalid or expired token', operational: true };
  }

  // Database errors caused by client input
  if (typeof err.code === 'string' && PG_SQLSTATE.test(err.code) && PG_ERROR_MAP[err.code]) {
    return { ...PG_ERROR_MAP[err.code], operational: true };
  }

  return null;
}

/** Map any thrown value onto a status code / error code / safe message. */
function normalizeError(err: Error | AppError): NormalizedError {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      code: err.code || 'INTERNAL_ERROR',
      message: err.isOperational ? err.message : 'An unexpected error occurred',
      details: err instanceof ValidationError && err.errors.length > 0 ? err.errors : undefined,
      operational: err.isOperational,
    };
  }

  return lookupKnownError(err as unknown as Record<string, any>) ?? {
    statusCode: 500,
    code: 'INTERNAL_ERROR',
    message: 'An unexpected error occurred',
    operational: false,
  };
}

// Global error handler — the single place where error envelopes are produced
export const errorHandler = (
  err: Error | AppError,
  req: Request,
  res: Response,
  next: NextFunction
) => {
  const { statusCode, code, message, details, operational } = normalizeError(err);
  const requestId: string | undefined = res.locals?.requestId;

  // Log the error
  if (operational) {
    logger.warn('Operational error:', {
      message: err.message,
      statusCode,
      code,
      path: req.path,
      method: req.method,
      requestId,
    });
  } else {
    logger.error('Unexpected error:', {
      message: err.message,
      stack: err.stack,
      path: req.path,
      method: req.method,
      requestId,
    });
  }

  if (res.headersSent) {
    next(err);
    return;
  }

  const response = errorEnvelope(code, message, details, requestId);

  // Include stack trace in development
  if (process.env.NODE_ENV === 'development') {
    response.error.stack = err.stack;
  }

  res.status(statusCode).json(response);
};

// Async handler wrapper to catch async errors
export const asyncHandler = (
  fn: (req: Request, res: Response, next: NextFunction) => unknown
) => {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      Promise.resolve(fn(req, res, next)).catch(next);
    } catch (error) {
      // Synchronous handlers throw instead of rejecting.
      next(error);
    }
  };
};
