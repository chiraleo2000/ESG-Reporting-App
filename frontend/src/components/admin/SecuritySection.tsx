import React from 'react';
import { Info } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Input, Select, Toggle } from '@/components/ui/Input';
import { adminApi, type SecurityOverview } from '@/lib/api';
import { useApiResource } from '@/lib/hooks/useApiResource';
import { formatDuration } from '@/lib/utils';
import { KeyValue, SaveBar, SectionCard, SectionError, SectionLoading, StatTile, useSectionForm } from './shared';

const ACCESS_LIFETIMES = ['15m', '30m', '1h', '4h', '12h', '24h', '3d', '7d'];
const REFRESH_LIFETIMES = ['1d', '3d', '7d', '14d', '30d', '90d'];

const withCurrent = (options: string[], current: string) =>
  (options.includes(current) ? options : [...options, current]).map((value) => ({ value, label: value }));

export function validateMinLength(value: number): string | undefined {
  if (!Number.isInteger(value) || value < 8 || value > 64) return 'Enter a whole number between 8 and 64.';
  return undefined;
}

const MFA_OPTIONS = [
  { value: 'off', label: 'Optional for everyone' },
  { value: 'privileged', label: 'Required for owners, directors and auditors' },
  { value: 'all', label: 'Required for everyone' },
];

const ReadOnlyOverview: React.FC<{ overview: SecurityOverview }> = ({ overview }) => (
  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
    <SectionCard
      title="Rate limiting"
      subtitle="Read-only"
      action={<Badge size="sm">Environment</Badge>}
    >
      <dl>
        <KeyValue label="Window">{formatDuration(overview.rateLimit.windowMs / 1000)}</KeyValue>
        <KeyValue label="API requests per window">{overview.rateLimit.maxRequests}</KeyValue>
        <KeyValue label="Sign-in attempts per window">{overview.rateLimit.authMax}</KeyValue>
        <KeyValue label="MFA attempts per window">{overview.rateLimit.mfaMax}</KeyValue>
      </dl>
      <p className="mt-3 flex items-start gap-2 text-xs text-earth-500 dark:text-earth-400">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {overview.rateLimit.note}
      </p>
    </SectionCard>

    <SectionCard title="CORS and audit" subtitle="Read-only" action={<Badge size="sm">Environment</Badge>}>
      <p className="mb-2 text-sm font-medium text-earth-700 dark:text-earth-200">Allowed origins</p>
      <ul className="mb-4 space-y-1.5">
        {overview.cors.allowedOrigins.map((origin) => (
          <li key={origin} className="rounded-md bg-earth-100 px-2.5 py-1.5 font-mono text-xs text-earth-800 dark:bg-earth-800 dark:text-earth-100">
            {origin}
          </li>
        ))}
      </ul>
      <dl>
        <KeyValue label="Audit log retention">{overview.audit.retentionDays} days</KeyValue>
        <KeyValue label="Behind a proxy">{overview.trustProxy ? 'Yes' : 'No'}</KeyValue>
      </dl>
      <p className="mt-3 flex items-start gap-2 text-xs text-earth-500 dark:text-earth-400">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        Set with the CORS_ORIGIN environment variable. Changing it needs a restart.
      </p>
    </SectionCard>
  </div>
);

export const SecuritySection: React.FC = () => {
  const form = useSectionForm('security');
  const overview = useApiResource<SecurityOverview>(() => adminApi.security());

  if ((form.loading && !form.draft) || (overview.loading && !overview.data)) {
    return <SectionLoading label="Loading security settings" />;
  }
  if (form.error || !form.draft) {
    return <SectionError message={form.error ?? 'No data'} requestId={form.requestId} onRetry={() => void form.reload()} />;
  }

  const draft = form.draft;
  const policy = draft.passwordPolicy;
  const lengthError = validateMinLength(policy.minLength) ?? form.serverErrors['passwordPolicy.minLength'];
  const setPolicy = (changes: Partial<typeof policy>) => form.update({ passwordPolicy: { ...policy, ...changes } });

  return (
    <div className="space-y-6">
      {overview.data && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <StatTile
            label="MFA adoption"
            value={`${overview.data.mfa.enabledUsers} / ${overview.data.mfa.activeUsers}`}
            hint="Active users with MFA"
          />
          <StatTile label="Open alerts" value={overview.data.unresolvedAlerts ?? 'n/a'} hint="Unresolved security alerts" />
          <StatTile label="Audit retention" value={`${overview.data.audit.retentionDays} d`} />
        </div>
      )}

      <SectionCard
        title="Password policy"
        subtitle="Applies to new passwords. Existing passwords keep working until they are changed."
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Input
            label="Minimum length"
            type="number"
            inputMode="numeric"
            min={8}
            max={64}
            value={Number.isNaN(policy.minLength) ? '' : policy.minLength}
            error={lengthError}
            hint="8 to 64 characters. Longer is stronger."
            onChange={(event) => setPolicy({ minLength: event.target.value === '' ? Number.NaN : Number(event.target.value) })}
          />
          <div className="space-y-4">
            <Toggle label="Require a lowercase letter" checked={policy.requireLowercase} onChange={(requireLowercase) => setPolicy({ requireLowercase })} />
            <Toggle label="Require an uppercase letter" checked={policy.requireUppercase} onChange={(requireUppercase) => setPolicy({ requireUppercase })} />
            <Toggle label="Require a digit" checked={policy.requireDigit} onChange={(requireDigit) => setPolicy({ requireDigit })} />
            <Toggle label="Require a special character" checked={policy.requireSpecial} onChange={(requireSpecial) => setPolicy({ requireSpecial })} />
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Sessions and sign-in" subtitle="New sign-ins use these lifetimes. Existing sessions keep theirs.">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Select
            label="Access token lifetime"
            value={draft.accessTokenExpiresIn}
            options={withCurrent(ACCESS_LIFETIMES, draft.accessTokenExpiresIn)}
            error={form.serverErrors.accessTokenExpiresIn}
            onChange={(event) => form.update({ accessTokenExpiresIn: event.target.value })}
          />
          <Select
            label="Refresh token lifetime"
            value={draft.refreshTokenExpiresIn}
            options={withCurrent(REFRESH_LIFETIMES, draft.refreshTokenExpiresIn)}
            error={form.serverErrors.refreshTokenExpiresIn}
            onChange={(event) => form.update({ refreshTokenExpiresIn: event.target.value })}
          />
          <Select
            label="Multi-factor authentication"
            value={draft.mfaEnforcement}
            options={MFA_OPTIONS}
            error={form.serverErrors.mfaEnforcement}
            onChange={(event) => form.update({ mfaEnforcement: event.target.value as typeof draft.mfaEnforcement })}
          />
        </div>
        <p className="mt-3 flex items-start gap-2 text-xs text-earth-500 dark:text-earth-400">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          When MFA is required, people without it are prompted to set it up after signing in. Shorter access tokens are
          safer; the refresh token keeps people signed in.
        </p>
        <SaveBar
          dirty={form.dirty}
          saving={form.saving}
          canSave={!validateMinLength(policy.minLength)}
          onSave={() => void form.save()}
          onDiscard={form.discard}
        />
      </SectionCard>

      {overview.data && <ReadOnlyOverview overview={overview.data} />}
    </div>
  );
};
