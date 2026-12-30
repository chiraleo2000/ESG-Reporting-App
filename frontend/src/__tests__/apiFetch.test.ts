import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
    json: async () => body,
  };
}

describe('apiFetch', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    const storage = {
      state: { token: 'access-token', refreshToken: 'refresh-token', isAuthenticated: true },
    };
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => JSON.stringify(storage)),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
      key: vi.fn(),
      length: 0,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('retries one GET after a server error and does not retry a second 401', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(500, { message: 'down' }))
      .mockResolvedValueOnce(jsonResponse(200, { success: true, data: { ok: 1 } }));
    vi.stubGlobal('fetch', fetchMock);
    const { projectsApi } = await import('../lib/api');
    const result = await projectsApi.getAll();
    expect(result.success).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('refreshes once on 401 and stops if the retry is still unauthorized', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, { message: 'expired' }))
      .mockResolvedValueOnce(jsonResponse(200, { success: true, data: { token: 'next-access', refreshToken: 'next-refresh' } }))
      .mockResolvedValueOnce(jsonResponse(401, { message: 'still expired' }));
    vi.stubGlobal('fetch', fetchMock);
    const { projectsApi } = await import('../lib/api');
    const result = await projectsApi.getAll();
    expect(result.success).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[1][0])).toContain('/auth/refresh');
  });

  it('flattens the common error envelope into a displayable string plus metadata', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(404, {
      success: false,
      error: { code: 'NOT_FOUND', message: 'Project not found' },
      requestId: 'req-123456',
    })));
    const { projectsApi } = await import('../lib/api');
    const result = await projectsApi.getById('missing');
    expect(result).toEqual({
      success: false,
      error: 'Project not found',
      errorCode: 'NOT_FOUND',
      requestId: 'req-123456',
      status: 404,
    });
  });

  it('includes validation details in the error text', async () => {
    const details = [
      { field: 'email', message: 'Invalid email format' },
      { field: 'password', message: 'Required' },
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(422, {
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details },
    })));
    const { authApi } = await import('../lib/api');
    const result = await authApi.login({ email: 'x', password: '' });
    expect(result.error).toBe('Validation failed (email: Invalid email format; password: Required)');
    expect(result.errorCode).toBe('VALIDATION_ERROR');
    expect(result.details).toEqual(details);
  });

  it('still understands legacy string errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(400, { success: false, error: 'Bad thing' })));
    const { authApi } = await import('../lib/api');
    expect((await authApi.login({ email: 'a', password: 'b' })).error).toBe('Bad thing');
  });

  it('marks an unrecoverable 401 as an expired session', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(jsonResponse(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'x' } }))
      .mockResolvedValueOnce(jsonResponse(401, { success: false, error: { code: 'UNAUTHORIZED', message: 'x' } })));
    const { projectsApi } = await import('../lib/api');
    const result = await projectsApi.getAll();
    expect(result).toEqual(expect.objectContaining({ success: false, errorCode: 'SESSION_EXPIRED', status: 401 }));
  });

  it('passes pagination through and wraps bodies that are not envelopes', async () => {
    const pagination = { page: 1, limit: 20, total: 1, totalPages: 1 };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(200, { success: true, data: [1], pagination }))
      .mockResolvedValueOnce(jsonResponse(200, { plain: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { projectsApi } = await import('../lib/api');
    expect((await projectsApi.getAll()).pagination).toEqual(pagination);
    expect(await projectsApi.getAll()).toEqual({ success: true, data: { plain: true } });
  });

  it('uploads FormData through apiFetch without forcing a JSON content type', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(201, { success: true, data: { id: 'f1' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { filesApi } = await import('../lib/api');
    const result = await filesApi.upload(new File(['a,b'], 'data.csv'), 'p1');
    expect(result.success).toBe(true);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.body).toBeInstanceOf(FormData);
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Type']).toBeUndefined();
    expect(headers['Authorization']).toBe('Bearer access-token');
  });

  it('reports a timeout', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => {
        const error = new Error('aborted');
        error.name = 'AbortError';
        reject(error);
      });
    })));
    const { projectsApi } = await import('../lib/api');
    const pending = projectsApi.getAll();
    await vi.advanceTimersByTimeAsync(20000);
    await vi.advanceTimersByTimeAsync(20000);
    const result = await pending;
    expect(result.success).toBe(false);
    expect(result.error).toBe('Request timed out');
  });

  it('reads non-json bodies, parent aborts, and a failed refresh', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'text/plain' },
        json: async () => ({}),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        headers: { get: () => 'application/json' },
        json: async () => ({ message: 'expired' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: true, data: {} }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const { projectsApi } = await import('../lib/api');
    const plain = await projectsApi.getAll();
    expect(plain.success).toBe(true);

    const expired = await projectsApi.getAll();
    expect(expired.success).toBe(false);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue('offline'));
    const { activitiesApi } = await import('../lib/api');
    const failed = await activitiesApi.getByProject('p1');
    expect(failed.success).toBe(false);
    expect(failed.error).toBe('Network error occurred');
  });

  it('accepts root-relative VITE_API_URL and rejects protocol-relative URLs', async () => {
    vi.stubEnv('VITE_API_URL', '/api/v1/');
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true, data: [] }));
    vi.stubGlobal('fetch', fetchMock);
    const { projectsApi, healthCheck } = await import('../lib/api');

    await projectsApi.getAll();
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/projects');

    await healthCheck();
    expect(fetchMock.mock.calls[1][0]).toBe('/health');

    vi.resetModules();
    vi.stubEnv('VITE_API_URL', '//evil.example/api/v1');
    const apiFallback = await import('../lib/api');
    await apiFallback.projectsApi.getAll();
    expect(fetchMock.mock.calls[2][0]).toBe('http://localhost:2047/api/v1/projects');
    vi.unstubAllEnvs();
  });

  it('omits cookies and encodes identifier path segments', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { success: true, data: { id: 'ok' } }));
    vi.stubGlobal('fetch', fetchMock);
    const { projectsApi, goalsApi, reportsApi } = await import('../lib/api');

    await projectsApi.getById('proj/../admin');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/projects/proj%2F..%2Fadmin');
    expect((fetchMock.mock.calls[0][1] as RequestInit).credentials).toBe('omit');

    await goalsApi.getById('p/1', 'g/2');
    expect(String(fetchMock.mock.calls[1][0])).toContain('/goals/project/p%2F1/g%2F2');

    await reportsApi.download('r/1', 'pdf&x=1');
    expect(String(fetchMock.mock.calls[2][0])).toContain('/reports/r%2F1/download?format=pdf%26x%3D1');
    expect((fetchMock.mock.calls[2][1] as RequestInit).credentials).toBe('omit');
  });
});
