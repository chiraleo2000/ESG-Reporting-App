/**
 * Common API response envelope
 *
 * Every endpoint answers with one of two shapes:
 *
 *   Success: { success: true,  data?, message?, pagination?, meta? }
 *   Error:   { success: false, error: { code, message, details? }, requestId? }
 *
 * Success payloads are built with the helpers below; error payloads are
 * produced centrally by `errorHandler` (controllers just `throw` an AppError).
 */
import type { Response } from 'express';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface SuccessEnvelope<T = unknown> {
  success: true;
  data?: T;
  message?: string;
  pagination?: PaginationMeta;
  meta?: Record<string, unknown>;
}

export interface ErrorBody {
  code: string;
  message: string;
  details?: unknown;
  stack?: string;
}

export interface ErrorEnvelope {
  success: false;
  error: ErrorBody;
  requestId?: string;
}

export interface SendOptions {
  status?: number;
  message?: string;
  pagination?: PaginationMeta;
  meta?: Record<string, unknown>;
}

/** Build the pagination block returned alongside list payloads. */
export function buildPagination(page: number, limit: number, total: number): PaginationMeta {
  const safeLimit = limit > 0 ? limit : 1;
  return {
    page,
    limit,
    total,
    totalPages: Math.ceil(total / safeLimit),
  };
}

/** Build a success envelope (exported separately so it can be unit tested). */
export function successEnvelope<T>(data?: T, options: SendOptions = {}): SuccessEnvelope<T> {
  const body: SuccessEnvelope<T> = { success: true };
  if (data !== undefined) body.data = data;
  if (options.message) body.message = options.message;
  if (options.pagination) body.pagination = options.pagination;
  if (options.meta) body.meta = options.meta;
  return body;
}

/** Build an error envelope. */
export function errorEnvelope(
  code: string,
  message: string,
  details?: unknown,
  requestId?: string
): ErrorEnvelope {
  const error: ErrorBody = { code, message };
  if (details !== undefined) error.details = details;
  const body: ErrorEnvelope = { success: false, error };
  if (requestId) body.requestId = requestId;
  return body;
}

/** Send a success response (200 by default). */
export function sendSuccess<T>(res: Response, data?: T, options: SendOptions = {}): void {
  res.status(options.status ?? 200).json(successEnvelope(data, options));
}

/** Send a 201 Created response. */
export function sendCreated<T>(
  res: Response,
  data?: T,
  options: Omit<SendOptions, 'status'> = {}
): void {
  sendSuccess(res, data, { ...options, status: 201 });
}
