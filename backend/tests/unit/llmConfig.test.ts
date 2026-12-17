/**
 * LLM settings -> embedding code path.
 * Database (system_settings) overrides the environment, falls back safely, and
 * a saved change invalidates the cached embedding model.
 */
import { Pool } from 'pg';

jest.mock('../../src/services/settingsService', () => ({
  getSection: jest.fn(),
  getLlmApiKey: jest.fn(),
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { getSection, getLlmApiKey } from '../../src/services/settingsService';
import { bumpLlmConfigVersion } from '../../src/config/runtimeSettings';
import { resolveEmbeddingConfig, environmentEmbeddingConfig } from '../../src/services/llmConfig';
import { EmbeddingService } from '../../src/services/embeddingService';

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;
const query = jest.fn();
const pool = { query } as unknown as Pool;

const saved = (over: Record<string, unknown> = {}) => ({
  provider: 'openai',
  baseUrl: '',
  embeddingModel: 'text-embedding-3-small',
  embeddingDimensions: 3,
  timeoutMs: 5000,
  ...over,
});
const vector = (values = [0.1, 0.2, 0.3]) => ({ ok: true, json: async () => ({ data: [{ embedding: values }] }) });

describe('resolveEmbeddingConfig', () => {
  const OLD_ENV = process.env;
  beforeEach(() => {
    jest.resetAllMocks();
    process.env = { ...OLD_ENV, OPENAI_API_KEY: 'env-key', EMBEDDING_MODEL: 'openai-ada-002' };
  });
  afterAll(() => {
    process.env = OLD_ENV;
  });

  it('reads defaults from the environment', () => {
    expect(environmentEmbeddingConfig()).toMatchObject({ openaiApiKey: 'env-key', defaultModel: 'openai-ada-002' });
  });

  it('uses the environment when no provider is saved', async () => {
    (getSection as jest.Mock).mockResolvedValue(saved({ provider: 'none' }));
    const cfg = await resolveEmbeddingConfig();
    expect(cfg.provider).toBeUndefined();
    expect(cfg.openaiApiKey).toBe('env-key');
    expect(String(cfg.version)).toMatch(/^env:/);
  });

  it('lets saved database settings override the environment', async () => {
    (getSection as jest.Mock).mockResolvedValue(saved({ provider: 'ollama', baseUrl: 'http://ollama:11434', embeddingModel: 'nomic-embed-text' }));
    (getLlmApiKey as jest.Mock).mockResolvedValue('db-key');
    const cfg = await resolveEmbeddingConfig();
    expect(cfg).toMatchObject({
      provider: 'ollama',
      baseUrl: 'http://ollama:11434',
      apiKey: 'db-key',
      modelName: 'nomic-embed-text',
      dimensions: 3,
      timeoutMs: 5000,
    });
    expect(String(cfg.version)).toMatch(/^db:/);
  });

  it('falls back to the environment when settings cannot be read', async () => {
    (getSection as jest.Mock).mockRejectedValue(new Error('db down'));
    const cfg = await resolveEmbeddingConfig();
    expect(cfg.provider).toBeUndefined();
    expect(cfg.openaiApiKey).toBe('env-key');
    expect(String(cfg.version)).toMatch(/^env-fallback:/);
  });

  it('changes the version when LLM settings are saved', async () => {
    (getSection as jest.Mock).mockResolvedValue(saved());
    (getLlmApiKey as jest.Mock).mockResolvedValue('k');
    const a = await resolveEmbeddingConfig();
    bumpLlmConfigVersion();
    const b = await resolveEmbeddingConfig();
    expect(a.version).not.toEqual(b.version);
  });
});

describe('EmbeddingService with a configuration provider', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    query.mockResolvedValue({ rows: [], rowCount: 0 });
  });

  it('calls the saved provider endpoint with the saved key and model', async () => {
    const provider = jest.fn().mockResolvedValue({
      provider: 'custom', baseUrl: 'https://gw.example.com/v1/', apiKey: 'db-key', modelName: 'my-embed', dimensions: 3, timeoutMs: 4000, version: 'db:1',
    });
    mockFetch.mockResolvedValue(vector());
    const service = new EmbeddingService(pool, provider);

    await expect(service.generateEmbedding('hello')).resolves.toEqual([0.1, 0.2, 0.3]);

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://gw.example.com/v1/embeddings');
    expect(init.headers.Authorization).toBe('Bearer db-key');
    expect(JSON.parse(init.body).model).toBe('my-embed');
    expect(service.getActiveModelInfo()).toEqual({ provider: 'custom', model: 'my-embed', source: 'database' });
  });

  it('uses Ollama defaults without requiring a key', async () => {
    mockFetch.mockResolvedValue(vector());
    const service = new EmbeddingService(pool, async () => ({ provider: 'ollama', modelName: 'nomic-embed-text', dimensions: 3, version: 1 }));
    await service.generateEmbedding('x');
    expect(mockFetch.mock.calls[0][0]).toBe('http://localhost:11434/v1/embeddings');
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBeUndefined();
  });

  it('uses a catalogue row for openai/azure and falls back to the saved key', async () => {
    query.mockResolvedValueOnce({
      rows: [{ id: 'm1', name: 'openai-3-small', provider: 'openai', model_name: 'text-embedding-3-small', dimensions: 3, max_tokens: 8191, settings: {} }],
    });
    mockFetch.mockResolvedValue(vector());
    const service = new EmbeddingService(pool, async () => ({ provider: 'openai', apiKey: 'db-key', modelName: 'text-embedding-3-small', dimensions: 3, version: 1 }));
    await service.generateEmbedding('x');
    expect(mockFetch.mock.calls[0][0]).toBe('https://api.openai.com/v1/embeddings');
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe('Bearer db-key');
  });

  it('supports an Azure override with the saved endpoint', async () => {
    mockFetch.mockResolvedValue(vector());
    const service = new EmbeddingService(pool, async () => ({ provider: 'azure', baseUrl: 'https://res.openai.azure.com', apiKey: 'az', modelName: 'dep', dimensions: 3, version: 1 }));
    await service.generateEmbedding('x');
    expect(mockFetch.mock.calls[0][0]).toContain('https://res.openai.azure.com/openai/deployments/dep/embeddings');
    expect(mockFetch.mock.calls[0][1].headers['api-key']).toBe('az');
  });

  it('rejects vectors whose length differs from the configured dimensions', async () => {
    mockFetch.mockResolvedValue(vector([1, 2]));
    const service = new EmbeddingService(pool, async () => ({ provider: 'custom', baseUrl: 'https://gw', modelName: 'm', dimensions: 3, version: 1 }));
    await expect(service.generateEmbedding('x')).rejects.toThrow(/2 dimensions but 3 are configured/);
  });

  it('requires a base URL for a custom provider and reports provider errors', async () => {
    const noUrl = new EmbeddingService(pool, async () => ({ provider: 'custom', modelName: 'm', version: 1 }));
    await expect(noUrl.generateEmbedding('x')).rejects.toThrow(/base URL is required/);

    mockFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: 'boom' }) });
    const failing = new EmbeddingService(pool, async () => ({ provider: 'ollama', modelName: 'm', version: 1 }));
    await expect(failing.generateEmbedding('x')).rejects.toThrow('Embedding provider error: boom');

    mockFetch.mockResolvedValue({ ok: false, status: 502, json: async () => { throw new Error('html'); } });
    await expect(failing.generateEmbedding('x')).rejects.toThrow('Embedding provider error: HTTP 502');
  });

  it('reloads the model immediately when the configuration version changes', async () => {
    let cfg: Record<string, unknown> = { provider: 'custom', baseUrl: 'https://one', modelName: 'm1', version: 'db:1' };
    const provider = jest.fn(async () => cfg);
    mockFetch.mockResolvedValue(vector());
    const service = new EmbeddingService(pool, provider as never);

    await service.generateEmbedding('a');
    await service.generateEmbedding('b'); // same version -> no reload
    expect(mockFetch.mock.calls[1][0]).toBe('https://one/embeddings');

    cfg = { provider: 'custom', baseUrl: 'https://two', modelName: 'm2', version: 'db:2' };
    await service.generateEmbedding('c');
    expect(mockFetch.mock.calls[2][0]).toBe('https://two/embeddings');
    expect(JSON.parse(mockFetch.mock.calls[2][1].body).model).toBe('m2');
  });

  it('keeps the previous configuration when the resolver fails', async () => {
    const provider = jest
      .fn()
      .mockResolvedValueOnce({ provider: 'custom', baseUrl: 'https://one', modelName: 'm', version: 1 })
      .mockRejectedValue(new Error('settings unavailable'));
    mockFetch.mockResolvedValue(vector());
    const service = new EmbeddingService(pool, provider);
    await service.generateEmbedding('a');
    await expect(service.generateEmbedding('b')).resolves.toBeDefined();
  });

  it('falls back to the environment configuration (catalogue model) when no provider is saved', async () => {
    query.mockResolvedValueOnce({
      rows: [{ id: 'm1', name: 'openai-ada-002', provider: 'openai', model_name: 'text-embedding-ada-002', dimensions: 1536, max_tokens: 8191, settings: {} }],
    });
    mockFetch.mockResolvedValue(vector());
    const service = new EmbeddingService(pool, async () => ({ openaiApiKey: 'env-key', defaultModel: 'openai-ada-002', version: 'env:1' }));
    await service.generateEmbedding('x');
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe('Bearer env-key');
    expect(service.getActiveModelInfo()?.source).toBe('environment');
  });

  it('exposes no model info before initialisation', () => {
    expect(new EmbeddingService(pool, {}).getActiveModelInfo()).toBeNull();
  });
});
