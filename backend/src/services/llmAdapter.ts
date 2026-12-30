/**
 * Chat/completions adapters for the configured LLM provider.
 *
 * Supports OpenAI, Azure OpenAI, Ollama, LM Studio, and any OpenAI-compatible
 * custom base URL. Outbound URLs go through the SSRF guard. API keys stay on
 * the server; callers receive only the generated text and token counts.
 */
import { assertSafeOutboundUrl } from '../utils/outboundUrl';
import type { ChatRuntimeConfig } from './llmConfig';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatCompletionResult {
  content: string;
  model: string;
  provider: string;
  promptTokens?: number;
  completionTokens?: number;
}

export class LlmUnavailableError extends Error {
  readonly code = 'LLM_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'LlmUnavailableError';
  }
}

export function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

type ChatRequest = { url: string; headers: Record<string, string> };

function jsonChatHeaders(): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
}

function applyOptionalBearer(headers: Record<string, string>, apiKey: string | null): void {
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
}

function openaiChatRequest(config: ChatRuntimeConfig, headers: Record<string, string>, base: string): ChatRequest {
  if (!config.apiKey) throw new LlmUnavailableError('OpenAI requires an API key.');
  headers.Authorization = `Bearer ${config.apiKey}`;
  return { url: `${base || 'https://api.openai.com/v1'}/chat/completions`, headers };
}

function azureChatRequest(config: ChatRuntimeConfig, headers: Record<string, string>, base: string): ChatRequest {
  if (!base) throw new LlmUnavailableError('Azure OpenAI requires a resource endpoint.');
  if (!config.apiKey) throw new LlmUnavailableError('Azure OpenAI requires an API key.');
  if (!config.model) throw new LlmUnavailableError('Azure OpenAI requires a deployment name.');
  headers['api-key'] = config.apiKey;
  const deployment = encodeURIComponent(config.model);
  return {
    url: `${base}/openai/deployments/${deployment}/chat/completions?api-version=2024-10-21`,
    headers,
  };
}

function ollamaChatRequest(
  config: ChatRuntimeConfig,
  headers: Record<string, string>,
  base: string = 'http://localhost:11434',
): ChatRequest {
  const origin = base.length === 0 ? 'http://localhost:11434' : base;
  const compat = origin.endsWith('/v1') ? origin : `${origin}/v1`;
  applyOptionalBearer(headers, config.apiKey);
  return { url: `${compat}/chat/completions`, headers };
}

function customChatRequest(config: ChatRuntimeConfig, headers: Record<string, string>, base: string): ChatRequest {
  if (!base) throw new LlmUnavailableError('A base URL is required for a custom LLM provider.');
  applyOptionalBearer(headers, config.apiKey);
  return { url: `${base}/chat/completions`, headers };
}

/** Chat URL and headers for the active provider. Does not perform I/O. */
export function buildChatRequest(config: ChatRuntimeConfig): ChatRequest {
  const headers = jsonChatHeaders();
  const base = stripTrailingSlashes((config.baseUrl || '').trim());

  switch (config.provider) {
    case 'openai':
      return openaiChatRequest(config, headers, base);
    case 'azure':
      return azureChatRequest(config, headers, base);
    case 'ollama':
      return ollamaChatRequest(config, headers, base);
    case 'custom':
      return customChatRequest(config, headers, base);
    default:
      throw new LlmUnavailableError('No LLM provider is configured.');
  }
}

export function extractChatContent(body: unknown): { content: string; promptTokens?: number; completionTokens?: number } {
  const payload = body as {
    choices?: Array<{ message?: { content?: unknown }; text?: unknown }>;
    message?: { content?: unknown };
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const raw =
    payload?.choices?.[0]?.message?.content
    ?? payload?.choices?.[0]?.text
    ?? payload?.message?.content;
  const content = typeof raw === 'string' ? raw.trim() : '';
  if (!content) {
    throw new LlmUnavailableError('The LLM provider returned an empty completion.');
  }
  return {
    content,
    promptTokens: payload.usage?.prompt_tokens,
    completionTokens: payload.usage?.completion_tokens,
  };
}

function chatBody(config: ChatRuntimeConfig, messages: ChatMessage[]): Record<string, unknown> {
  const body: Record<string, unknown> = {
    messages,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
    stream: false,
  };
  if (config.provider !== 'azure') {
    body.model = config.model;
  }
  return body;
}

function safeProviderError(error: unknown): string {
  if (error instanceof Error) return error.message.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
  return 'Unknown provider error';
}

/**
 * Call chat/completions on the configured provider.
 * Throws LlmUnavailableError when the provider is missing, blocked, or down.
 */
export async function chatComplete(
  config: ChatRuntimeConfig,
  messages: ChatMessage[]
): Promise<ChatCompletionResult> {
  if (!config.configured || config.provider === 'none') {
    throw new LlmUnavailableError('No LLM provider is configured.');
  }

  const { url, headers } = buildChatRequest(config);
  try {
    await assertSafeOutboundUrl(url);
  } catch {
    throw new LlmUnavailableError('The configured LLM base URL is not allowed.');
  }

  const timeoutMs = Math.min(Math.max(config.timeoutMs || 30_000, 1_000), 120_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(chatBody(config, messages)),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new LlmUnavailableError(`Could not reach the LLM provider: ${safeProviderError(error)}`);
  }

  if (!response.ok) {
    throw new LlmUnavailableError(
      response.status === 401 || response.status === 403
        ? `The LLM provider rejected the credentials (HTTP ${response.status}).`
        : `The LLM provider answered with HTTP ${response.status}.`
    );
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new LlmUnavailableError('The LLM provider returned a non-JSON response.');
  }

  const extracted = extractChatContent(parsed);
  return {
    content: extracted.content,
    model: config.model,
    provider: config.provider,
    promptTokens: extracted.promptTokens,
    completionTokens: extracted.completionTokens,
  };
}
