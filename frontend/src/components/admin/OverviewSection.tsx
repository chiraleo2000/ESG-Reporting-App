import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { adminApi } from '@/lib/api';
import { useApiResource } from '@/lib/hooks/useApiResource';
import { formatDuration } from '@/lib/utils';
import { KeyValue, SectionCard, SectionError, SectionLoading, StatTile, StatusBadge } from './shared';

export const OverviewSection: React.FC = () => {
  const { data, loading, error, requestId, reload } = useApiResource(() => adminApi.overview());

  if (loading && !data) return <SectionLoading label="Loading system overview" />;
  if (error || !data) return <SectionError message={error ?? 'No data'} requestId={requestId} onRetry={() => void reload()} />;

  const { app, health, security } = data;
  const memoryPercent = Math.round((health.process.rssMb / Math.max(1, health.process.totalMemoryMb)) * 100);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="System" value={<StatusBadge status={health.status} />} hint={`Checked ${new Date(health.checkedAt).toLocaleTimeString()}`} />
        <StatTile
          label="Database"
          value={<StatusBadge status={health.components.database.status} />}
          hint={health.components.database.latencyMs === null ? undefined : `${health.components.database.latencyMs} ms`}
        />
        <StatTile
          label="Cache"
          value={<StatusBadge status={health.components.cache.status} />}
          hint={health.components.cache.latencyMs === null ? health.components.cache.detail : `${health.components.cache.latencyMs} ms`}
        />
        <StatTile label="Uptime" value={formatDuration(health.process.uptimeSeconds)} hint={`Node ${app.nodeVersion}`} />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <SectionCard
          title="Application"
          subtitle="Build and runtime details"
          action={
            <Button variant="outline" size="sm" onClick={() => void reload()} loading={loading} icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}>
              Refresh
            </Button>
          }
        >
          <dl>
            <KeyValue label="Name">{app.name}</KeyValue>
            <KeyValue label="Version">{app.version}</KeyValue>
            <KeyValue label="Environment">{app.environment}</KeyValue>
            <KeyValue label="Platform">{app.platform}</KeyValue>
            <KeyValue label="Started">{new Date(app.startedAt).toLocaleString()}</KeyValue>
            {app.commit && <KeyValue label="Commit">{app.commit}</KeyValue>}
            <KeyValue label="Standards">{app.standards.length} supported</KeyValue>
          </dl>
        </SectionCard>

        <SectionCard title="Resources" subtitle="API server process">
          <dl>
            <KeyValue label="Memory (RSS)">{health.process.rssMb} MB ({memoryPercent}% of host)</KeyValue>
            <KeyValue label="Heap used">{health.process.heapUsedMb} / {health.process.heapTotalMb} MB</KeyValue>
            <KeyValue label="CPU cores">{health.process.cpuCount}</KeyValue>
            <KeyValue label="Load average">{health.process.loadAverage.join(' · ')}</KeyValue>
            <KeyValue label="Free host memory">{health.process.freeMemoryMb} MB</KeyValue>
          </dl>
        </SectionCard>
      </div>

      <SectionCard title="Security posture" subtitle="Change these under Security">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatTile
            label="MFA enrolled"
            value={`${security.mfa.enabledUsers} / ${security.mfa.activeUsers}`}
            hint={`Enforcement: ${security.mfa.enforcement}`}
          />
          <StatTile label="Session length" value={security.session.accessTokenExpiresIn} hint={`Refresh ${security.session.refreshTokenExpiresIn}`} />
          <StatTile
            label="Open security alerts"
            value={security.unresolvedAlerts ?? 'n/a'}
            hint={`Audit retention ${security.audit.retentionDays} days`}
          />
        </div>
      </SectionCard>
    </div>
  );
};
