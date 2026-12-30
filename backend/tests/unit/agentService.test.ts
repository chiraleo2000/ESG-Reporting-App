jest.mock('../../src/config/database', () => ({
  db: { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }), queryOne: jest.fn() },
}));
jest.mock('../../src/services/llmConfig', () => ({
  resolveChatConfig: jest.fn(),
  publicChatStatus: jest.fn((cfg) => ({
    configured: cfg.configured,
    provider: cfg.provider,
    model: cfg.model || null,
    source: cfg.source,
  })),
}));
jest.mock('../../src/services/llmAdapter', () => ({
  chatComplete: jest.fn(),
  LlmUnavailableError: class LlmUnavailableError extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'LlmUnavailableError';
    }
  },
}));
jest.mock('../../src/services/agentGroundingService', () => {
  const actual = jest.requireActual('../../src/services/agentGroundingService');
  return {
    ...actual,
    loadProjectGrounding: jest.fn(),
  };
});
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { resolveChatConfig } from '../../src/services/llmConfig';
import { chatComplete, LlmUnavailableError } from '../../src/services/llmAdapter';
import { loadProjectGrounding } from '../../src/services/agentGroundingService';
import {
  analyzeProjectData,
  analyzeTrends,
  chatWithAgent,
  generateNarrativeReport,
  invokeReadOnlyTool,
} from '../../src/services/agentService';

const config = {
  configured: true,
  provider: 'openai' as const,
  model: 'gpt-4o-mini',
  baseUrl: '',
  apiKey: 'secret-key',
  temperature: 0.2,
  maxTokens: 256,
  timeoutMs: 5000,
  source: 'database' as const,
  version: 'db:1',
};

const grounding = {
  project: {
    id: 'p-1', name: 'Mill', organization: null, industry: null, country: 'TH',
    baselineYear: 2023, reportingYear: 2026, status: 'active',
  },
  metrics: {
    totalEmissionsKg: 42,
    calculatedCount: 2,
    pendingCount: 0,
    activityCount: 2,
    byScope: [{ scope: 'scope1', emissionsKg: 42, activityCount: 2 }],
    byCategory: [],
    byYear: [{ period: '2026', scope1: 42, scope2: 0, scope3: 0, total: 42 }],
    byMonth: [],
  },
  quality: {
    missingFactors: [],
    uncalculated: [],
    missingQualityScore: [],
    unverified: [],
    outliers: [],
    gaps: [],
  },
  activities: [],
};

describe('agentService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (resolveChatConfig as jest.Mock).mockResolvedValue(config);
    (loadProjectGrounding as jest.Mock).mockResolvedValue(grounding);
    (chatComplete as jest.Mock).mockResolvedValue({
      content: 'Official total is 42 kgCO2e.',
      model: 'gpt-4o-mini',
      provider: 'openai',
    });
  });

  it('grounds trend prompts in official metrics and returns them in metadata', async () => {
    const result = await analyzeTrends({ userId: 'u-1', projectId: 'p-1' });
    expect(result.metrics?.totalEmissionsKg).toBe(42);
    expect(result.meta.llmUsed).toBe(true);
    const messages = (chatComplete as jest.Mock).mock.calls[0][1] as Array<{ content: string }>;
    expect(messages.some((turn) => turn.content.includes('"totalEmissionsKg": 42'))).toBe(true);
    expect(JSON.stringify(result)).not.toContain('secret-key');
  });

  it('falls back to a labeled non-LLM summary when the provider is down', async () => {
    (chatComplete as jest.Mock).mockRejectedValue(new LlmUnavailableError('provider down'));
    const result = await analyzeProjectData({ userId: 'u-1', projectId: 'p-1' });
    expect(result.meta.llmUsed).toBe(false);
    expect(result.meta.source).toBe('fallback');
    expect(result.content).toMatch(/Non-LLM summary/);
    expect(result.content).toContain('42 kgCO2e');
    expect(result.meta.reason).toMatch(/non-LLM/i);
  });

  it('falls back when no provider is configured', async () => {
    (resolveChatConfig as jest.Mock).mockResolvedValue({ ...config, configured: false, provider: 'none', apiKey: null });
    const result = await analyzeTrends({ userId: 'u-1', projectId: 'p-1' });
    expect(chatComplete).not.toHaveBeenCalled();
    expect(result.meta.source).toBe('fallback');
    expect(result.metrics?.totalEmissionsKg).toBe(42);
  });

  it('never marks generated narratives as signed or submitted', async () => {
    const result = await generateNarrativeReport({
      userId: 'u-1',
      projectId: 'p-1',
      tone: 'auditor',
      language: 'English',
      wording: 'Use short sentences',
      format: 'json',
    });
    expect(result.meta.signed).toBe(false);
    expect(result.meta.submitted).toBe(false);
    expect(result.meta.advisory).toBe(true);
    expect(result.formatted.mimeType).toBe('application/json');
    expect(result.formatted.content).toContain('42');
    const prompt = JSON.stringify((chatComplete as jest.Mock).mock.calls[0][1]);
    expect(prompt).toContain('auditor');
    expect(prompt).toContain('Use short sentences');
  });

  it('returns a clear unconfigured chat message when no project is selected', async () => {
    (resolveChatConfig as jest.Mock).mockResolvedValue({ ...config, configured: false, provider: 'none' });
    const result = await chatWithAgent({ userId: 'u-1', message: 'Hello' });
    expect(result.meta.llmUsed).toBe(false);
    expect(result.content).toMatch(/No LLM provider is configured/);
  });

  it('exposes read-only tools from grounding data', async () => {
    await expect(invokeReadOnlyTool('get_project_summary', 'p-1')).resolves.toMatchObject({
      metrics: { totalEmissionsKg: 42 },
    });
    await expect(invokeReadOnlyTool('drop_table', 'p-1')).resolves.toBeNull();
  });
});
