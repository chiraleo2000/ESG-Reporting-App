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

interface SavedLlmSettings {
  provider?: 'none' | 'openai' | 'azure' | 'ollama' | 'custom';
  baseUrl?: string;
  embeddingModel?: string;
  embeddingDimensions?: number;
  timeoutMs?: number;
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
