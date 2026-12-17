/**
 * HTTP-level checks that the real Express app answers with the common
 * envelope (no database required: only auth-less / framework-level paths).
 */
import request from 'supertest';
import app from '../../src/app';
import { db, cache } from '../../src/config';

describe('app: common response envelope', () => {
  it('answers unknown routes with a 404 error envelope and a request id', async () => {
    const res = await request(app).get('/api/v1/definitely-missing');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: { code: 'NOT_FOUND', message: expect.stringContaining('/api/v1/definitely-missing') },
      requestId: expect.any(String),
    });
    expect(res.headers['x-request-id']).toBe(res.body.requestId);
  });

  it('echoes a caller supplied request id', async () => {
    const res = await request(app).get('/api/v1/definitely-missing').set('X-Request-Id', 'trace-abcdef123');

    expect(res.headers['x-request-id']).toBe('trace-abcdef123');
    expect(res.body.requestId).toBe('trace-abcdef123');
  });

  it('answers malformed JSON with a 400 envelope instead of a 500', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toEqual({ code: 'BAD_REQUEST', message: 'Malformed JSON in request body' });
  });

  it('rejects invalid bodies with a 422 validation envelope listing the fields', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({});

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ field: 'email' })])
    );
  });

  it('treats a POST without any body as an empty object (no 500 from destructuring)', async () => {
    const res = await request(app).post('/api/v1/auth/login');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('answers unauthenticated protected routes with a 401 envelope', async () => {
    const res = await request(app).get('/api/v1/projects');

    expect(res.status).toBe(401);
    expect(res.body).toEqual(
      expect.objectContaining({ success: false, error: expect.objectContaining({ code: 'UNAUTHORIZED' }) })
    );
  });

  it('answers a disallowed CORS origin with a 403 envelope', async () => {
    const res = await request(app).get('/api/v1').set('Origin', 'https://evil.example');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CORS_FORBIDDEN');
  });

  it('wraps the API index in the success envelope', async () => {
    const res = await request(app).get('/api/v1');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.name).toBe('ESG Reporting API');
  });

  it('sends security headers', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  describe('health probes', () => {
    afterEach(() => jest.restoreAllMocks());

    it('liveness never touches dependencies', async () => {
      const dbSpy = jest.spyOn(db, 'healthCheck');
      const res = await request(app).get('/health');

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('healthy');
      expect(dbSpy).not.toHaveBeenCalled();
    });

    it('readiness is 200 when the database is up (redis optional)', async () => {
      jest.spyOn(db, 'healthCheck').mockResolvedValue(true);
      jest.spyOn(cache, 'healthCheck').mockResolvedValue(false);

      const res = await request(app).get('/health/ready');

      expect(res.status).toBe(200);
      expect(res.body).toEqual(
        expect.objectContaining({ status: 'ready', checks: { database: 'up', redis: 'down' } })
      );
    });

    it('readiness is 503 when the database is down', async () => {
      jest.spyOn(db, 'healthCheck').mockRejectedValue(new Error('down'));
      jest.spyOn(cache, 'healthCheck').mockResolvedValue(true);

      const res = await request(app).get('/health/ready');

      expect(res.status).toBe(503);
      expect(res.body.checks.database).toBe('down');
    });
  });
});
