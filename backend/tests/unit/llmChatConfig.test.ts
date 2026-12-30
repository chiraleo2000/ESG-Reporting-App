jest.mock('../../src/services/settingsService', () => ({
  getSection: jest.fn(),
  getLlmApiKey: jest.fn(),
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { getSection, getLlmApiKey } from '../../src/services/settingsService';
import { environmentChatConfig, publicChatStatus, resolveChatConfig } from '../../src/services/llmConfig';

describe('chat runtime config', () => {
  const OLD_ENV = process.env;

  beforeEach(() => {
    jest.resetAllMocks();
    process.env = { ...OLD_ENV };
    delete process.env.OPENAI_API_KEY;
    delete process.env.AZURE_OPENAI_API_KEY;
    delete process.env.AZURE_OPENAI_ENDPOINT;
    delete process.env.OLLAMA_BASE_URL;
    delete process.env.LLM_PROVIDER;
    delete process.env.LLM_BASE_URL;
    delete process.env.LLM_API_KEY;
  });

  afterAll(() => {
    process.env = OLD_ENV;
  });

  it('is unconfigured when neither admin settings nor env provide a provider', async () => {
    (getSection as jest.Mock).mockResolvedValue({ provider: 'none' });
    const cfg = await resolveChatConfig();
    expect(cfg.configured).toBe(false);
    expect(cfg.provider).toBe('none');
    expect(publicChatStatus(cfg)).toEqual({
      configured: false,
      provider: 'none',
      model: null,
      source: 'none',
    });
    expect(JSON.stringify(publicChatStatus(cfg))).not.toMatch(/key/i);
  });

  it('uses saved admin settings over the environment', async () => {
    process.env.OPENAI_API_KEY = 'env-key';
    (getSection as jest.Mock).mockResolvedValue({
      provider: 'ollama',
      model: 'llama3.2',
      baseUrl: 'http://ollama:11434',
      temperature: 0.1,
      maxTokens: 512,
      timeoutMs: 8000,
    });
    (getLlmApiKey as jest.Mock).mockResolvedValue(null);
    const cfg = await resolveChatConfig();
    expect(cfg).toMatchObject({
      configured: true,
      provider: 'ollama',
      model: 'llama3.2',
      baseUrl: 'http://ollama:11434',
      source: 'database',
    });
  });

  it('falls back to OPENAI_API_KEY when admin provider is none', async () => {
    process.env.OPENAI_API_KEY = 'env-openai';
    process.env.LLM_MODEL = 'gpt-4o';
    (getSection as jest.Mock).mockResolvedValue({ provider: 'none' });
    const cfg = await resolveChatConfig();
    expect(cfg.configured).toBe(true);
    expect(cfg.provider).toBe('openai');
    expect(cfg.model).toBe('gpt-4o');
    expect(cfg.source).toBe('environment');
  });

  it('falls back to the environment when settings cannot be read', async () => {
    process.env.LLM_BASE_URL = 'http://127.0.0.1:1234/v1';
    (getSection as jest.Mock).mockRejectedValue(new Error('db down'));
    const cfg = await resolveChatConfig();
    expect(cfg.provider).toBe('custom');
    expect(cfg.configured).toBe(true);
    expect(String(cfg.version)).toMatch(/^env-fallback:/);
  });

  it('reads Azure from the environment', () => {
    process.env.AZURE_OPENAI_API_KEY = 'az';
    process.env.AZURE_OPENAI_ENDPOINT = 'https://example.openai.azure.com';
    process.env.AZURE_OPENAI_DEPLOYMENT = 'chat';
    expect(environmentChatConfig()).toMatchObject({
      provider: 'azure',
      model: 'chat',
      configured: true,
    });
  });
});
