import React, { useState } from 'react';
import { Eraser, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input, Select, Toggle } from '@/components/ui/Input';
import { Alert, useToast } from '@/components/ui/Toast';
import { useConfirm } from '@/components/ui/ConfirmProvider';
import { EmptyState } from '@/components/ui/EmptyState';
import { adminApi, type CacheStats } from '@/lib/api';
import { useApiResource } from '@/lib/hooks/useApiResource';
import { formatDuration } from '@/lib/utils';
import {
  KeyValue,
  SaveBar,
  SectionCard,
  SectionError,
  SectionLoading,
  StatTile,
  StatusBadge,
  useSectionForm,
} from './shared';

const SCOPE_LABELS: Record<string, string> = {
  all: 'Everything (all application caches)',
  'emission-factors': 'Emission factors',
  grid: 'Grid emission factors',
  serpapi: 'Web search results',
  calculations: 'Calculation results',
  reports: 'Report previews',
  projects: 'Project data',
  users: 'User project lists',
  audit: 'Audit summaries',
};

export function validateTtl(text: string): string | undefined {
  const value = Number(text);
  if (text.trim() === '' || !Number.isInteger(value) || value < 10 || value > 604_800) {
    return 'Enter whole seconds between 10 and 604800 (7 days).';
  }
  return undefined;
}

const Stats: React.FC<{ stats: CacheStats }> = ({ stats }) => (
  <>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatTile
        label="Redis"
        value={<StatusBadge status={stats.connected ? 'connected' : 'unreachable'} />}
        hint={stats.version ? `v${stats.version}` : stats.error}
      />
      <StatTile label="Cached entries" value={stats.totalKeys ?? 'n/a'} hint={stats.usedMemory ? `${stats.usedMemory} used` : undefined} />
      <StatTile
        label="Hit rate"
        value={stats.hitRatePercent === null || stats.hitRatePercent === undefined ? 'n/a' : `${stats.hitRatePercent}%`}
        hint={stats.hits === undefined ? undefined : `${stats.hits} hits · ${stats.misses} misses`}
      />
      <StatTile label="Uptime" value={stats.uptimeSeconds === undefined ? 'n/a' : formatDuration(stats.uptimeSeconds)} hint={`${stats.connectedClients ?? 0} clients`} />
    </div>
  </>
);

export const CacheSection: React.FC = () => {
  const { addToast } = useToast();
  const confirm = useConfirm();
  const stats = useApiResource<CacheStats>(() => adminApi.cache());
  const form = useSectionForm('cache', { onSaved: () => void stats.reload() });
  const [scope, setScope] = useState('all');
  const [busy, setBusy] = useState<'clear' | 'embeddings' | null>(null);
  const [ttlText, setTtlText] = useState<string | null>(null);

  if ((stats.loading && !stats.data) || (form.loading && !form.draft)) return <SectionLoading label="Loading cache status" />;
  if (stats.error || !stats.data) {
    return <SectionError message={stats.error ?? 'No data'} requestId={stats.requestId} onRetry={() => void stats.reload()} />;
  }
  if (form.error || !form.draft) {
    return <SectionError message={form.error ?? 'No data'} requestId={form.requestId} onRetry={() => void form.reload()} />;
  }

  const data = stats.data;
  const draft = form.draft;
  const ttlValue = ttlText ?? String(draft.defaultTtlSeconds);
  const ttlError = ttlText !== null ? validateTtl(ttlText) : form.serverErrors.defaultTtlSeconds;
  const namespaces = Object.entries(data.namespaces ?? {}).sort((a, b) => b[1] - a[1]);

  const clear = async () => {
    const ok = await confirm({
      title: scope === 'all' ? 'Clear all cached data?' : `Clear ${SCOPE_LABELS[scope] ?? scope}?`,
      message:
        'Cached values are rebuilt on demand, so the next requests may be slower. Sign-in sessions are not affected.',
      confirmText: 'Clear cache',
      variant: 'danger',
    });
    if (!ok) return;
    setBusy('clear');
    const response = await adminApi.clearCache(scope);
    setBusy(null);
    if (!response.success) {
      addToast({ type: 'error', title: 'Could not clear the cache', description: response.error });
      return;
    }
    addToast({ type: 'success', title: response.message ?? 'Cache cleared' });
    void stats.reload();
  };

  const cleanupEmbeddings = async () => {
    const ok = await confirm({
      title: 'Clean up expired embeddings?',
      message: 'Removes expired entries from the semantic-search embedding cache.',
      confirmText: 'Clean up',
    });
    if (!ok) return;
    setBusy('embeddings');
    const response = await adminApi.cleanupEmbeddingCache();
    setBusy(null);
    addToast(
      response.success
        ? { type: 'success', title: 'Embedding cache cleaned up' }
        : { type: 'error', title: 'Cleanup failed', description: response.error }
    );
  };

  return (
    <div className="space-y-6">
      {!data.connected && (
        <Alert type="warning" title="Redis is not reachable">
          The app keeps working without a cache, but responses may be slower. {data.error}
        </Alert>
      )}
      <Stats stats={data} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SectionCard
          title="Cache behavior"
          subtitle="Takes effect immediately for new cache entries."
          action={
            <Button variant="ghost" size="sm" onClick={() => void stats.reload()} loading={stats.loading} icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}>
              Refresh
            </Button>
          }
        >
          <div className="space-y-5">
            <Toggle
              label="Enable caching"
              description="When off, every request reads fresh data. Useful while troubleshooting."
              checked={draft.enabled}
              onChange={(enabled) => form.update({ enabled })}
            />
            <Input
              label="Default time-to-live (seconds)"
              type="number"
              inputMode="numeric"
              min={10}
              max={604800}
              value={ttlValue}
              error={ttlError}
              hint="How long entries live when no specific TTL is set."
              onChange={(event) => {
                setTtlText(event.target.value);
                const next = Number(event.target.value);
                if (!validateTtl(event.target.value)) form.update({ defaultTtlSeconds: next });
              }}
              onBlur={() => {
                if (!validateTtl(ttlValue)) setTtlText(null);
              }}
            />
          </div>
          <SaveBar
            dirty={form.dirty}
            saving={form.saving}
            canSave={ttlText === null || !validateTtl(ttlText)}
            onSave={() => void form.save()}
            onDiscard={() => {
              form.discard();
              setTtlText(null);
            }}
          />
        </SectionCard>

        <SectionCard title="Clear cache" subtitle="Remove cached values. Sign-in sessions are never touched.">
          <div className="space-y-4">
            <Select
              label="What to clear"
              value={scope}
              options={data.clearableScopes.map((value) => ({ value, label: SCOPE_LABELS[value] ?? value }))}
              onChange={(event) => setScope(event.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                size="sm"
                loading={busy === 'clear'}
                disabled={!data.connected}
                icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void clear()}
              >
                Clear selected cache
              </Button>
              <Button
                variant="outline"
                size="sm"
                loading={busy === 'embeddings'}
                icon={<Eraser className="h-4 w-4" aria-hidden="true" />}
                onClick={() => void cleanupEmbeddings()}
              >
                Clean up embeddings
              </Button>
            </div>
          </div>
        </SectionCard>
      </div>

      <SectionCard title="What is cached" subtitle="Entries by area (sampled up to 20,000 keys).">
        {namespaces.length === 0 ? (
          <EmptyState
            variant="minimal"
            title="The cache is empty"
            description="Entries appear here as people use the app."
          />
        ) : (
          <dl>
            {namespaces.map(([name, count]) => (
              <KeyValue key={name} label={name}>
                {count}
              </KeyValue>
            ))}
          </dl>
        )}
      </SectionCard>
    </div>
  );
};
