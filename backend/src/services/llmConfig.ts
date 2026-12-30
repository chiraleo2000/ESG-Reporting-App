/**
 * Effective LLM / embedding configuration.
 *
 * Administrators manage the provider, model, endpoint and API key in
 * Settings > Administration > AI model (persisted in `system_settings`). Those
 * values take precedence over the environment defaults (OPENAI_API_KEY,
 * AZURE_OPENAI_*, EMBEDDING_MODEL). When no provider is saved (`none`) or the
 * stored settings cannot be read, the environment configuration is used, so a
 * database problem never takes the AI features down.
 *
 * The returned `version` changes on every saved LLM setting, which lets
 * long-lived consumers (EmbeddingService) drop their cached model immediately.
 */
import { getLlmConfigVersion } from '../config/runtimeSettings';
import { logger } from '../utils/logger';
import type { EmbeddingServiceConfig } from './embeddingService';
import { getLlmApiKey, getSection } from './settingsService';

export type ChatProviderName = 'none' | 'openai' | 'azure' | 'ollama' | 'custom';

interface SavedLlmSettings {
  provider?: ChatProviderName;
  model?: string;
  baseUrl?: string;
  embeddingModel?: string;
  embeddingDimensions?: number;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

export interface ChatRuntimeConfig {
  configured: boolean;
  provider: ChatProviderName;
  model: string;
  baseUrl: string;
  apiKey: string | null;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  source: 'database' | 'environment' | 'none';
  version: string;
}

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_TOKENS = 2048;
const DEFAULT_TEMPERATURE = 0.2;

function envTrim(name: string): string {
  return (process.env[name] || '').trim();
}

/** Environment fallback when admin settings leave the provider as `none`. */
export function environmentChatConfig(): ChatRuntimeConfig {
  const version = `env:${getLlmConfigVersion()}`;
  const timeoutMs = Number.parseInt(process.env.LLM_TIMEOUT_MS || '', 10) || DEFAULT_TIMEOUT_MS;
  const maxTokens = Number.parseInt(process.env.LLM_MAX_TOKENS || '', 10) || DEFAULT_MAX_TOKENS;
  const temperature = Number.parseFloat(process.env.LLM_TEMPERATURE || '') || DEFAULT_TEMPERATURE;
  const shared = { temperature, maxTokens, timeoutMs, version, source: 'environment' as const };

  if (envTrim('OPENAI_API_KEY')) {
    return {
      ...shared,
      configured: true,
      provider: 'openai',
      model: envTrim('LLM_MODEL') || envTrim('OPENAI_MODEL') || 'gpt-4o-mini',
      baseUrl: envTrim('OPENAI_BASE_URL') || 'https://api.openai.com/v1',
      apiKey: envTrim('OPENAI_API_KEY'),
    };
  }
  if (envTrim('AZURE_OPENAI_API_KEY') && envTrim('AZURE_OPENAI_ENDPOINT')) {
    return {
      ...shared,
      configured: true,
      provider: 'azure',
      model: envTrim('AZURE_OPENAI_DEPLOYMENT') || envTrim('LLM_MODEL') || 'gpt-4o-mini',
      baseUrl: envTrim('AZURE_OPENAI_ENDPOINT'),
      apiKey: envTrim('AZURE_OPENAI_API_KEY'),
    };
  }
  if (envTrim('OLLAMA_BASE_URL') || envTrim('LLM_PROVIDER') === 'ollama') {
    return {
      ...shared,
      configured: true,
      provider: 'ollama',
      model: envTrim('LLM_MODEL') || envTrim('OLLAMA_MODEL') || 'llama3.2',
      baseUrl: envTrim('OLLAMA_BASE_URL') || 'http://localhost:11434',
      apiKey: envTrim('LLM_API_KEY') || null,
    };
  }
  if (envTrim('LLM_BASE_URL')) {
    return {
      ...shared,
      configured: true,
      provider: 'custom',
      model: envTrim('LLM_MODEL') || 'local-model',
      baseUrl: envTrim('LLM_BASE_URL'),
      apiKey: envTrim('LLM_API_KEY') || envTrim('OPENAI_API_KEY') || null,
    };
  }

  return {
    ...shared,
    configured: false,
    provider: 'none',
    model: '',
    baseUrl: '',
    apiKey: null,
    source: 'none',
  };
}

function isChatReady(provider: ChatProviderName, baseUrl: string, apiKey: string | null): boolean {
  if (provider === 'none') return false;
  if (provider === 'openai' || provider === 'azure') return Boolean(apiKey);
  if (provider === 'custom') return Boolean(baseUrl);
  return true; // ollama
}

/**
 * Effective chat/completions configuration. Saved admin settings win over the
 * environment. Secrets stay on the server and are never part of public status.
 */
export async function resolveChatConfig(): Promise<ChatRuntimeConfig> {
  const env = environmentChatConfig();
  const version = getLlmConfigVersion();
  try {
    const saved = (await getSection('llm')) as SavedLlmSettings;
    if (!saved.provider || saved.provider === 'none') {
      return env.configured ? env : { ...env, version: `env:${version}` };
    }
    const apiKey = await getLlmApiKey();
    const provider = saved.provider;
    const baseUrl = (saved.baseUrl || '').trim();
    const savedModel = (saved.model || '').trim();
    const fallbackModel = provider === 'ollama' ? 'llama3.2' : 'gpt-4o-mini';
    const model = savedModel || fallbackModel;
    const configured = isChatReady(provider, baseUrl, apiKey);
    return {
      configured,
      provider,
      model,
      baseUrl,
      apiKey,
      temperature: saved.temperature ?? DEFAULT_TEMPERATURE,
      maxTokens: saved.maxTokens ?? DEFAULT_MAX_TOKENS,
      timeoutMs: saved.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      source: 'database',
      version: `db:${version}`,
    };
  } catch (error) {
    logger.warn('Could not read LLM chat settings; falling back to environment configuration', {
      error: error instanceof Error ? error.message : String(error),
    });
    return { ...env, version: `env-fallback:${version}` };
  }
}

/** Public status for authenticated clients. Never includes API keys. */
export function publicChatStatus(config: ChatRuntimeConfig) {
  return {
    configured: config.configured,
    provider: config.provider,
    model: config.model || null,
    source: config.source,
  };
}

export function environmentEmbeddingConfig(): EmbeddingServiceConfig {
  return {
    openaiApiKey: process.env.OPENAI_API_KEY,
    azureEndpoint: process.env.AZURE_OPENAI_ENDPOINT,
    azureApiKey: process.env.AZURE_OPENAI_API_KEY,
    defaultModel: process.env.EMBEDDING_MODEL || 'openai-ada-002',
  };
}

export async function resolveEmbeddingConfig(): Promise<EmbeddingServiceConfig> {
  const env = environmentEmbeddingConfig();
  const version = getLlmConfigVersion();
  try {
    const saved = (await getSection('llm')) as SavedLlmSettings;
    if (!saved.provider || saved.provider === 'none') {
      return { ...env, version: `env:${version}` };
    }
    const apiKey = await getLlmApiKey();
    return {
      ...env,
      provider: saved.provider,
      baseUrl: saved.baseUrl || undefined,
      apiKey,
      modelName: saved.embeddingModel || undefined,
      dimensions: saved.embeddingDimensions,
      timeoutMs: saved.timeoutMs,
      version: `db:${version}`,
    };
  } catch (error) {
    logger.warn('Could not read LLM settings; falling back to environment configuration', {
      error: error instanceof Error ? error.message : String(error),
    });
    return { ...env, version: `env-fallback:${version}` };
  }
}
