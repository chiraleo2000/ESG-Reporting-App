/**
 * Common API response envelope: response helpers, central error mapping,
 * request-id middleware, rate-limit errors and the project update schema.
 */
import { Request, Response, NextFunction } from 'express';
import {
  buildPagination,
  successEnvelope,
  errorEnvelope,
  sendSuccess,
  sendCreated,
} from '../../src/utils/response';
import {
  errorHandler,
  TooManyRequestsError,
  BadRequestError,
} from '../../src/middleware/errorHandler';
import { requestId, REQUEST_ID_HEADER } from '../../src/middleware/requestId';
import { createProjectSchema, updateProjectSchema } from '../../src/middleware/validation';

jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

function mockRes(locals: Record<string, unknown> = {}): any {
  const res: any = { locals };
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.setHeader = jest.fn();
  return res;
}

describe('response helpers', () => {
  it('buildPagination computes totalPages', () => {
    expect(buildPagination(2, 20, 45)).toEqual({ page: 2, limit: 20, total: 45, totalPages: 3 });
  });

  it('buildPagination never divides by zero', () => {
    expect(buildPagination(1, 0, 10).totalPages).toBe(10);
  });

  it('successEnvelope omits absent optional fields', () => {
    expect(successEnvelope({ id: 1 })).toEqual({ success: true, data: { id: 1 } });
    expect(successEnvelope(undefined, { message: 'done' })).toEqual({ success: true, message: 'done' });
  });

  it('successEnvelope keeps falsy data values', () => {
    expect(successEnvelope(0)).toEqual({ success: true, data: 0 });
  });

  it('successEnvelope includes pagination and meta', () => {
    const pagination = buildPagination(1, 10, 1);
    expect(successEnvelope([1], { pagination, meta: { source: 'cache' } })).toEqual({
      success: true,
      data: [1],
      pagination,
      meta: { source: 'cache' },
    });
  });

  it('errorEnvelope shapes code/message/details/requestId', () => {
    expect(errorEnvelope('X', 'bad')).toEqual({ success: false, error: { code: 'X', message: 'bad' } });
    expect(errorEnvelope('X', 'bad', [1], 'rid')).toEqual({
      success: false,
      error: { code: 'X', message: 'bad', details: [1] },
      requestId: 'rid',
    });
  });

  it('sendSuccess defaults to 200 and sendCreated uses 201', () => {
    const ok = mockRes();
    sendSuccess(ok, { a: 1 });
    expect(ok.status).toHaveBeenCalledWith(200);
    expect(ok.json).toHaveBeenCalledWith({ success: true, data: { a: 1 } });

    const created = mockRes();
    sendCreated(created, { id: 'x' }, { message: 'Created' });
    expect(created.status).toHaveBeenCalledWith(201);
    expect(created.json).toHaveBeenCalledWith({ success: true, data: { id: 'x' }, message: 'Created' });
  });
});

describe('errorHandler mapping', () => {
  const req = { path: '/x', method: 'GET' } as Request;
  const next: NextFunction = jest.fn();

  const run = (err: unknown, locals: Record<string, unknown> = {}) => {
    const res = mockRes(locals);
    errorHandler(err as Error, req, res as Response, next);
    return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
  };

  it('maps malformed JSON bodies to 400', () => {
    const { status, body } = run(Object.assign(new SyntaxError('bad json'), { type: 'entity.parse.failed' }));
    expect(status).toBe(400);
    expect(body.error).toEqual(expect.objectContaining({ code: 'BAD_REQUEST', message: 'Malformed JSON in request body' }));
  });

  it('maps oversized bodies to 413', () => {
    const { status, body } = run(Object.assign(new Error('too big'), { type: 'entity.too.large' }));
    expect(status).toBe(413);
    expect(body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('maps multer size errors to 413 and other multer errors to 400', () => {
    const tooLarge = run(Object.assign(new Error('File too large'), { name: 'MulterError', code: 'LIMIT_FILE_SIZE' }));
    expect(tooLarge.status).toBe(413);
    const other = run(Object.assign(new Error('Unexpected field'), { name: 'MulterError', code: 'LIMIT_UNEXPECTED_FILE' }));
    expect(other.status).toBe(400);
    expect(other.body.error.message).toBe('Unexpected field');
  });

  it('maps JWT errors to 401', () => {
    const { status, body } = run(Object.assign(new Error('jwt expired'), { name: 'TokenExpiredError' }));
    expect(status).toBe(401);
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it.each([
    ['22P02', 400, 'BAD_REQUEST'],
    ['23505', 409, 'CONFLICT'],
    ['23503', 409, 'CONFLICT'],
  ])('maps Postgres %s to %i', (pgCode, expectedStatus, expectedCode) => {
    const { status, body } = run(Object.assign(new Error('pg detail that must not leak'), { code: pgCode }));
    expect(status).toBe(expectedStatus);
    expect(body.error.code).toBe(expectedCode);
    expect(body.error.message).not.toContain('leak');
  });

  it('keeps unknown database errors as opaque 500s', () => {
    const { status, body } = run(Object.assign(new Error('relation missing'), { code: '42P01' }));
    expect(status).toBe(500);
    expect(body.error.message).toBe('An unexpected error occurred');
  });

  it('maps rate limiting to 429 RATE_LIMITED', () => {
    const { status, body } = run(new TooManyRequestsError('slow down'));
    expect(status).toBe(429);
    expect(body).toEqual({ success: false, error: { code: 'RATE_LIMITED', message: 'slow down' } });
  });

  it('echoes the request id in the error envelope', () => {
    const { body } = run(new BadRequestError('nope'), { requestId: 'req-1234567' });
    expect(body.requestId).toBe('req-1234567');
  });

  it('delegates when headers were already sent', () => {
    const res = mockRes();
    res.headersSent = true;
    const localNext = jest.fn();
    const err = new BadRequestError('late');
    errorHandler(err, req, res as Response, localNext);
    expect(localNext).toHaveBeenCalledWith(err);
    expect(res.json).not.toHaveBeenCalled();
  });
});

describe('requestId middleware', () => {
  const run = (header?: string) => {
    const res = mockRes();
    const next = jest.fn();
    const req = { get: jest.fn().mockReturnValue(header) } as unknown as Request;
    requestId(req, res as Response, next);
    return { res, next };
  };

  it('generates an id when none is supplied', () => {
    const { res, next } = run();
    const id = res.locals.requestId as string;
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.setHeader).toHaveBeenCalledWith(REQUEST_ID_HEADER, id);
    expect(next).toHaveBeenCalled();
  });

  it('reuses a well-formed incoming id', () => {
    const { res } = run('client-req-12345');
    expect(res.locals.requestId).toBe('client-req-12345');
  });

  it('replaces unsafe incoming ids', () => {
    const { res } = run('bad id\r\nX-Injected: 1');
    expect(res.locals.requestId).not.toContain('Injected');
  });
});

describe('project schemas', () => {
  const base = { name: 'P', baselineYear: 2023, reportingYear: 2024 };

  it('create defaults reportingStandards to []', () => {
    const parsed = createProjectSchema.parse(base);
    expect(parsed.reportingStandards).toEqual([]);
  });

  it('update does NOT default reportingStandards (partial updates must not wipe them)', () => {
    const parsed = updateProjectSchema.parse({ description: 'only this' });
    expect(parsed).toEqual({ description: 'only this' });
    expect('reportingStandards' in parsed).toBe(false);
  });

  it('update still validates reportingStandards when provided', () => {
    expect(updateProjectSchema.safeParse({ reportingStandards: ['nope'] }).success).toBe(false);
    expect(updateProjectSchema.parse({ reportingStandards: ['eu_cbam'] }).reportingStandards).toEqual(['eu_cbam']);
  });
});
