/**
 * Chat adapter: provider URLs, SSRF, empty completions, and credential failures.
 */
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import {
  buildChatRequest,
  chatComplete,
  extractChatContent,
  LlmUnavailableError,
} from '../../src/services/llmAdapter';
import type { ChatRuntimeConfig } from '../../src/services/llmConfig';

const mockFetch = jest.fn();
global.fetch = mockFetch as unknown as typeof fetch;

const baseConfig = (over: Partial<ChatRuntimeConfig> = {}): ChatRuntimeConfig => ({
  configured: true,
  provider: 'openai',
  model: 'gpt-4o-mini',
  baseUrl: '',
  apiKey: 'test-key',
  temperature: 0.2,
  maxTokens: 256,
  timeoutMs: 5000,
  source: 'database',
  version: 'db:1',
  ...over,
});

describe('buildChatRequest', () => {
  it('builds the OpenAI chat URL with a bearer token', () => {
    const req = buildChatRequest(baseConfig());
    expect(req.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(req.headers.Authorization).toBe('Bearer test-key');
  });

  it('builds the Azure deployment chat URL with api-key', () => {
    const req = buildChatRequest(baseConfig({
      provider: 'azure',
      baseUrl: 'https://example.openai.azure.com/',
      model: 'my-deploy',
    }));
    expect(req.url).toContain('/openai/deployments/my-deploy/chat/completions');
    expect(req.headers['api-key']).toBe('test-key');
    expect(req.headers.Authorization).toBeUndefined();
  });

  it('uses the Ollama OpenAI-compatible /v1 chat path', () => {
    const req = buildChatRequest(baseConfig({
      provider: 'ollama',
      baseUrl: 'http://localhost:11434',
      apiKey: null,
    }));
    expect(req.url).toBe('http://localhost:11434/v1/chat/completions');
  });

  it('posts custom / LM Studio bases to /chat/completions', () => {
    const req = buildChatRequest(baseConfig({
      provider: 'custom',
      baseUrl: 'http://127.0.0.1:1234/v1',
      apiKey: null,
    }));
    expect(req.url).toBe('http://127.0.0.1:1234/v1/chat/completions');
  });

  it('rejects a custom provider without a base URL', () => {
    expect(() => buildChatRequest(baseConfig({ provider: 'custom', baseUrl: '', apiKey: null })))
      .toThrow(LlmUnavailableError);
  });
});

describe('extractChatContent', () => {
  it('reads OpenAI-style choices', () => {
    expect(extractChatContent({ choices: [{ message: { content: '  hello  ' } }], usage: { prompt_tokens: 3 } }))
      .toMatchObject({ content: 'hello', promptTokens: 3 });
  });

  it('rejects empty completions', () => {
    expect(() => extractChatContent({ choices: [{ message: { content: '   ' } }] }))
      .toThrow(LlmUnavailableError);
  });
});

describe('chatComplete', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('returns model text and never includes the API key in the result', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: 'Trend is down' } }], usage: { completion_tokens: 4 } }),
    });
    const result = await chatComplete(baseConfig(), [{ role: 'user', content: 'hi' }]);
    expect(result.content).toBe('Trend is down');
    expect(JSON.stringify(result)).not.toContain('test-key');
    const [, init] = mockFetch.mock.calls[0];
    expect(init.redirect).toBe('error');
    expect(JSON.parse(init.body).model).toBe('gpt-4o-mini');
  });

  it('fails closed when the provider is not configured', async () => {
    await expect(chatComplete(baseConfig({ configured: false, provider: 'none' }), []))
      .rejects.toBeInstanceOf(LlmUnavailableError);
  });

  it('blocks metadata / link-local base URLs', async () => {
    await expect(chatComplete(baseConfig({
      provider: 'custom',
      baseUrl: 'http://169.254.169.254/v1',
      apiKey: null,
    }), [{ role: 'user', content: 'hi' }])).rejects.toThrow(/not allowed/);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('maps credential failures without echoing the key', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    await expect(chatComplete(baseConfig(), [{ role: 'user', content: 'hi' }]))
      .rejects.toThrow(/credentials/);
  });
});
