import React, { useState } from 'react';
import { Lock, PlugZap, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { adminApi, type DatabaseOptions, type DatabaseStatus, type TestResult } from '@/lib/api';
import { fieldErrorsFrom, useApiResource } from '@/lib/hooks/useApiResource';
import { KeyValue, SaveBar, SectionCard, SectionError, SectionLoading, StatTile, StatusBadge } from './shared';

const toNumber = (text: string): number => (text.trim() === '' ? Number.NaN : Number(text));

export function validateDatabaseOptions(timeout: string, slow: string): Record<string, string> {
  const errors: Record<string, string> = {};
  const t = toNumber(timeout);
  const s = toNumber(slow);
  if (!Number.isInteger(t) || t < 0 || t > 600_000) {
    errors.statementTimeoutMs = 'Enter a whole number between 0 and 600000 (0 disables the timeout).';
  }
  if (!Number.isInteger(s) || s < 0 || s > 60_000) {
    errors.slowQueryThresholdMs = 'Enter a whole number between 0 and 60000 (0 disables slow-query logging).';
  }
  return errors;
}

const OptionsForm: React.FC<{ options: DatabaseOptions; onSaved: (next: DatabaseOptions) => void }> = ({
  options,
  onSaved,
}) => {
  const { addToast } = useToast();
  const [timeoutText, setTimeoutText] = useState(String(options.statementTimeoutMs));
  const [slow, setSlow] = useState(String(options.slowQueryThresholdMs));
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  const clientErrors = validateDatabaseOptions(timeoutText, slow);
  const errors = { ...serverErrors, ...clientErrors };
  const dirty = timeoutText !== String(options.statementTimeoutMs) || slow !== String(options.slowQueryThresholdMs);

  const save = async () => {
    setSaving(true);
    setServerErrors({});
    const response = await adminApi.updateSection('database', {
      statementTimeoutMs: Number(timeoutText),
      slowQueryThresholdMs: Number(slow),
    });
    setSaving(false);
    if (!response.success || !response.data) {
      setServerErrors(fieldErrorsFrom(response));
      addToast({ type: 'error', title: 'Could not save database options', description: response.error });
      return;
    }
    onSaved(response.data);
    addToast({ type: 'success', title: 'Database options saved', description: 'New connections use the updated timeout.' });
  };

  return (
    <SectionCard title="Query options" subtitle="Safe, validated settings. Applied to new connections without a restart.">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Statement timeout (ms)"
          type="number"
          inputMode="numeric"
          min={0}
          max={600000}
          value={timeoutText}
          error={dirty ? errors.statementTimeoutMs : serverErrors.statementTimeoutMs}
          hint="Cancel queries running longer than this. 0 = no limit."
          onChange={(event) => setTimeoutText(event.target.value)}
        />
        <Input
          label="Slow query log threshold (ms)"
          type="number"
          inputMode="numeric"
          min={0}
          max={60000}
          value={slow}
          error={dirty ? errors.slowQueryThresholdMs : serverErrors.slowQueryThresholdMs}
          hint="Queries at or above this duration are logged as warnings."
          onChange={(event) => setSlow(event.target.value)}
        />
      </div>
      <SaveBar
        dirty={dirty}
        saving={saving}
        canSave={Object.keys(clientErrors).length === 0}
        onSave={() => void save()}
        onDiscard={() => {
          setTimeoutText(String(options.statementTimeoutMs));
          setSlow(String(options.slowQueryThresholdMs));
          setServerErrors({});
        }}
      />
    </SectionCard>
  );
};

export const DatabaseSection: React.FC = () => {
  const { addToast } = useToast();
  const { data, loading, error, requestId, reload, setData } = useApiResource<DatabaseStatus>(() => adminApi.database());
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);

  if (loading && !data) return <SectionLoading label="Loading database status" />;
  if (error || !data) return <SectionError message={error ?? 'No data'} requestId={requestId} onRetry={() => void reload()} />;

  const runTest = async () => {
    setTesting(true);
    const response = await adminApi.testDatabase();
    setTesting(false);
    if (!response.success || !response.data) {
      addToast({ type: 'error', title: 'Test could not run', description: response.error });
      return;
    }
    setResult(response.data);
    addToast({
      type: response.data.ok ? 'success' : 'error',
      title: response.data.ok ? 'Database connection is healthy' : 'Database connection failed',
      description: response.data.message,
    });
  };

  const { connection, pool, server } = data;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="Status" value={<StatusBadge status={data.status} />} hint={`${data.latencyMs} ms round trip`} />
        <StatTile label="Server" value={server.version ?? 'n/a'} />
        <StatTile label="Database size" value={server.sizeMb === undefined ? 'n/a' : `${server.sizeMb} MB`} />
        <StatTile
          label="Connections"
          value={server.activeConnections === undefined ? 'n/a' : `${server.activeConnections} / ${server.maxConnections}`}
          hint="Active / server limit"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SectionCard
          title="Connection"
          subtitle="Read-only. Set with the DATABASE_URL environment variable."
          action={
            <Button
              variant="outline"
              size="sm"
              loading={testing}
              onClick={() => void runTest()}
              icon={<PlugZap className="h-4 w-4" aria-hidden="true" />}
            >
              Test connection
            </Button>
          }
        >
          <dl>
            <KeyValue label="Host">{connection.host ?? 'n/a'}</KeyValue>
            <KeyValue label="Port">{connection.port ?? 'n/a'}</KeyValue>
            <KeyValue label="Database">{connection.database ?? 'n/a'}</KeyValue>
            <KeyValue label="User">{connection.user || 'n/a'}</KeyValue>
            <KeyValue label="Password">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                {connection.password ? 'Configured' : 'Not set'}
              </span>
            </KeyValue>
            <KeyValue label="TLS">{connection.ssl ? 'Required' : 'Not required'}</KeyValue>
          </dl>
          {result && (
            <output
              className={`mt-4 block rounded-lg border px-3 py-2 text-sm ${
                result.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200'
              }`}
            >
              {result.message}
            </output>
          )}
        </SectionCard>

        <SectionCard
          title="Connection pool"
          subtitle="Sized with DATABASE_POOL_MIN / DATABASE_POOL_MAX (restart required)."
          action={
            <Button variant="ghost" size="sm" onClick={() => void reload()} icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}>
              Refresh
            </Button>
          }
        >
          <dl>
            <KeyValue label="Minimum">{pool.min}</KeyValue>
            <KeyValue label="Maximum">{pool.max}</KeyValue>
            <KeyValue label="Open now">{pool.total}</KeyValue>
            <KeyValue label="Idle">{pool.idle}</KeyValue>
            <KeyValue label="Waiting for a connection">{pool.waiting}</KeyValue>
          </dl>
        </SectionCard>
      </div>

      <OptionsForm
        key={`${data.options.statementTimeoutMs}-${data.options.slowQueryThresholdMs}`}
        options={data.options}
        onSaved={(options) => setData({ ...data, options })}
      />
    </div>
  );
};
