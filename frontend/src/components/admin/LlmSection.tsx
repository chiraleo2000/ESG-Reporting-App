import React, { useState } from 'react';
import { KeyRound, PlugZap, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { adminApi, type LlmSettings, type TestResult } from '@/lib/api';
import { SaveBar, SectionCard, SectionError, SectionLoading, useSectionForm } from './shared';

const PROVIDERS = [
  { value: 'none', label: 'Not configured' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'azure', label: 'Azure OpenAI' },
  { value: 'ollama', label: 'Ollama (local)' },
  { value: 'custom', label: 'OpenAI-compatible (custom)' },
];

const PROVIDER_HINTS: Record<string, string> = {
  none: 'AI features stay disabled until a provider is configured.',
  openai: 'Leave the base URL empty to use https://api.openai.com/v1.',
  azure: 'Base URL is your resource endpoint, e.g. https://my-resource.openai.azure.com.',
  ollama: 'Runs on your own hardware. Leave the base URL empty for http://localhost:11434.',
  custom: 'Any server that implements the OpenAI-style /models endpoint (vLLM, LM Studio, gateways).',
};

export function validateLlm(draft: LlmSettings): Record<string, string> {
  const errors: Record<string, string> = {};
  if (draft.provider !== 'none' && !draft.model.trim()) errors.model = 'Enter the model name, for example gpt-4o-mini.';
  if (draft.baseUrl) {
    try {
      const url = new URL(draft.baseUrl);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
    } catch {
      errors.baseUrl = 'Enter a full URL starting with http:// or https://';
    }
  } else if (draft.provider === 'azure' || draft.provider === 'custom') {
    errors.baseUrl = 'A base URL is required for this provider.';
  }
  if (!(draft.temperature >= 0 && draft.temperature <= 2)) errors.temperature = 'Temperature must be between 0 and 2.';
  if (!Number.isInteger(draft.maxTokens) || draft.maxTokens < 1 || draft.maxTokens > 200_000) {
    errors.maxTokens = 'Enter a whole number between 1 and 200000.';
  }
  if (!Number.isInteger(draft.timeoutMs) || draft.timeoutMs < 1000 || draft.timeoutMs > 120_000) {
    errors.timeoutMs = 'Enter a timeout between 1000 and 120000 ms.';
  }
  if (!Number.isInteger(draft.embeddingDimensions) || draft.embeddingDimensions < 1 || draft.embeddingDimensions > 8192) {
    errors.embeddingDimensions = 'Enter a whole number between 1 and 8192.';
  }
  return errors;
}

/** Key typed in the form, if any, so a test can use it before it is saved. */
function apiKeyOverride(typedKey: string): { apiKey?: string } {
  const key = typedKey.trim();
  return key ? { apiKey: key } : {};
}

/** Request patch for the API key field: remove it, replace it, or leave it untouched. */
function apiKeyPatch(removed: boolean, typedKey: string): { apiKey?: string | null } {
  if (removed) return { apiKey: null };
  const key = typedKey.trim();
  return key ? { apiKey: key } : {};
}
function apiKeyHint(removed: boolean, configured: boolean): string {
  if (removed) return 'The saved key will be removed when you save.';
  return configured ? 'A key is saved. Paste a new one to replace it.' : 'No key saved yet.';
}

const RESULT_OK_CLASSES =
  'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200';
const RESULT_FAILED_CLASSES =
  'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200';

const TestResultNotice: React.FC<{ result: TestResult }> = ({ result }) => (
  <output
    className={`mt-4 block rounded-lg border px-3 py-2 text-sm ${result.ok ? RESULT_OK_CLASSES : RESULT_FAILED_CLASSES}`}
  >
    {result.message}
  </output>
);
const num = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text));

export const LlmSection: React.FC = () => {
  const { addToast } = useToast();
  const confirm = useConfirm();
  const [newKey, setNewKey] = useState('');
  const [keyRemoved, setKeyRemoved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);

  const form = useSectionForm('llm', {
    extraPatch: () => apiKeyPatch(keyRemoved, newKey),
    onSaved: () => {
      setNewKey('');
      setKeyRemoved(false);
    },
  });

  if (form.loading && !form.draft) return <SectionLoading label="Loading LLM settings" />;
  if (form.error || !form.draft) {
    return <SectionError message={form.error ?? 'No data'} requestId={form.requestId} onRetry={() => void form.reload()} />;
  }

  const draft = form.draft;
  const errors = { ...form.serverErrors, ...validateLlm(draft) };
  const hasKey = !keyRemoved && (draft.apiKeyConfigured || newKey.trim().length > 0);
  const disabled = draft.provider === 'none';

  const runTest = async () => {
    setTesting(true);
    const response = await adminApi.testLlm({
      provider: draft.provider,
      baseUrl: draft.baseUrl,
      ...apiKeyOverride(newKey),
    });
    setTesting(false);
    if (!response.success || !response.data) {
      setResult({ ok: false, latencyMs: 0, message: response.error ?? 'The test could not run.' });
      return;
    }
    setResult(response.data);
    addToast({
      type: response.data.ok ? 'success' : 'warning',
      title: response.data.ok ? 'LLM provider reachable' : 'LLM provider test failed',
      description: response.data.message,
    });
  };

  const removeKey = async () => {
    const ok = await confirm({
      title: 'Remove the saved API key?',
      message: 'AI features that need this key will stop working until a new key is saved. The change is applied when you save.',
      confirmText: 'Remove key',
      variant: 'danger',
    });
    if (ok) {
      setKeyRemoved(true);
      setNewKey('');
    }
  };

  return (
    <div className="space-y-6">
      <SectionCard
        title="Language model connection"
        subtitle="Used by AI-assisted features. The API key is encrypted at rest and never shown again after saving."
        action={
          <Button
            variant="outline"
            size="sm"
            loading={testing}
            disabled={disabled}
            onClick={() => void runTest()}
            icon={<PlugZap className="h-4 w-4" aria-hidden="true" />}
          >
            Test connection
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <Select
              label="Provider"
              value={draft.provider}
              options={PROVIDERS}
              onChange={(event) => {
                form.update({ provider: event.target.value as LlmSettings['provider'] });
                setResult(null);
              }}
            />
            <p className="mt-1.5 text-xs text-earth-500 dark:text-earth-400">{PROVIDER_HINTS[draft.provider]}</p>
          </div>
          <Input
            label="Model"
            value={draft.model}
            disabled={disabled}
            placeholder="gpt-4o-mini"
            error={errors.model}
            onChange={(event) => form.update({ model: event.target.value })}
          />
          <Input
            label="Base URL"
            value={draft.baseUrl}
            disabled={disabled}
            placeholder="https://api.example.com/v1"
            error={errors.baseUrl}
            onChange={(event) => form.update({ baseUrl: event.target.value.trim() })}
          />
          <div>
            <Input
              label="API key"
              type="password"
              autoComplete="new-password"
              value={newKey}
              disabled={disabled}
              icon={<KeyRound className="h-4 w-4" aria-hidden="true" />}
              placeholder={hasKey && draft.apiKeyMasked && !newKey ? draft.apiKeyMasked : 'Paste a key to save it'}
              hint={apiKeyHint(keyRemoved, draft.apiKeyConfigured)}
              error={errors.apiKey}
              onChange={(event) => {
                setNewKey(event.target.value);
                setKeyRemoved(false);
              }}
            />
            <div className="mt-2 flex items-center gap-2">
              <Badge variant={hasKey ? 'success' : 'default'} size="sm">
                {hasKey ? 'Key configured' : 'No key'}
              </Badge>
              {draft.apiKeyConfigured && !keyRemoved && (
                <Button variant="ghost" size="sm" icon={<Trash2 className="h-4 w-4" aria-hidden="true" />} onClick={() => void removeKey()}>
                  Remove key
                </Button>
              )}
            </div>
          </div>
        </div>

        {result && <TestResultNotice result={result} />}
      </SectionCard>

      <SectionCard title="Generation" subtitle="Defaults for text generation requests.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input
            label="Temperature"
            type="number"
            step="0.1"
            min={0}
            max={2}
            value={Number.isNaN(draft.temperature) ? '' : draft.temperature}
            disabled={disabled}
            hint="0 = focused, 2 = creative"
            error={errors.temperature}
            onChange={(event) => form.update({ temperature: num(event.target.value) })}
          />
          <Input
            label="Max tokens"
            type="number"
            min={1}
            value={Number.isNaN(draft.maxTokens) ? '' : draft.maxTokens}
            disabled={disabled}
            error={errors.maxTokens}
            onChange={(event) => form.update({ maxTokens: num(event.target.value) })}
          />
          <Input
            label="Request timeout (ms)"
            type="number"
            min={1000}
            value={Number.isNaN(draft.timeoutMs) ? '' : draft.timeoutMs}
            disabled={disabled}
            error={errors.timeoutMs}
            onChange={(event) => form.update({ timeoutMs: num(event.target.value) })}
          />
        </div>
      </SectionCard>

      <SectionCard title="Embeddings" subtitle="Model used to index documents for semantic search.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Embedding model"
            value={draft.embeddingModel}
            error={errors.embeddingModel}
            onChange={(event) => form.update({ embeddingModel: event.target.value })}
          />
          <Input
            label="Dimensions"
            type="number"
            min={1}
            value={Number.isNaN(draft.embeddingDimensions) ? '' : draft.embeddingDimensions}
            hint="Must match the vector column size in the database."
            error={errors.embeddingDimensions}
            onChange={(event) => form.update({ embeddingDimensions: num(event.target.value) })}
          />
        </div>
        <SaveBar
          dirty={form.dirty}
          saving={form.saving}
          canSave={Object.keys(validateLlm(draft)).length === 0}
          onSave={() => void form.save()}
          onDiscard={() => {
            form.discard();
            setNewKey('');
            setKeyRemoved(false);
          }}
        />
      </SectionCard>
    </div>
  );
};
