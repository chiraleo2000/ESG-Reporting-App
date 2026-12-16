import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Save, Undo2 } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ErrorState } from '@/components/ui/ErrorState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { useToast } from '@/components/ui/Toast';
import { adminApi, type SettingsSectionName, type SettingsSections } from '@/lib/api';
import { fieldErrorsFrom, useApiResource } from '@/lib/hooks/useApiResource';

export const SectionCard: React.FC<{
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ title, subtitle, action, children, className }) => (
  <Card variant="default" className={className}>
    <CardHeader title={title} subtitle={subtitle} action={action} />
    <div className="mt-4">{children}</div>
  </Card>
);

export const StatTile: React.FC<{ label: string; value: React.ReactNode; hint?: string }> = ({
  label,
  value,
  hint,
}) => (
  <div className="rounded-xl border border-earth-200 bg-earth-50/60 p-4 dark:border-earth-800 dark:bg-earth-900/60">
    <p className="text-xs font-semibold uppercase tracking-wider text-earth-500 dark:text-earth-400">{label}</p>
    <p className="mt-1 text-xl font-semibold text-earth-900 dark:text-earth-100">{value}</p>
    {hint && <p className="mt-0.5 text-xs text-earth-500 dark:text-earth-400">{hint}</p>}
  </div>
);

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  up: 'success',
  healthy: 'success',
  connected: 'success',
  degraded: 'warning',
  disabled: 'default',
  down: 'error',
  unhealthy: 'error',
  unreachable: 'error',
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => (
  <Badge variant={STATUS_VARIANT[status] ?? 'default'} size="sm" dot>
    {status}
  </Badge>
);

export const KeyValue: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-baseline justify-between gap-4 border-b border-earth-100 py-2.5 text-sm last:border-0 dark:border-earth-800">
    <dt className="text-earth-500 dark:text-earth-400">{label}</dt>
    <dd className="text-right font-medium text-earth-900 dark:text-earth-100">{children}</dd>
  </div>
);

export const SectionLoading: React.FC<{ label?: string }> = ({ label }) => (
  <div className="space-y-4">
    <SkeletonCard label={label} />
    <SkeletonCard />
  </div>
);

export const SectionError: React.FC<{ message: string; requestId?: string; onRetry: () => void }> = ({
  message,
  requestId,
  onRetry,
}) => <ErrorState title="Could not load this section" message={message} requestId={requestId} onRetry={onRetry} />;

/** Sticky-ish footer for forms: shows unsaved state and save/discard actions. */
export const SaveBar: React.FC<{
  dirty: boolean;
  saving: boolean;
  canSave?: boolean;
  onSave: () => void;
  onDiscard: () => void;
  saveLabel?: string;
}> = ({ dirty, saving, canSave = true, onSave, onDiscard, saveLabel = 'Save changes' }) => (
  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-earth-100 pt-4 dark:border-earth-800">
    <p className="text-sm text-earth-500 dark:text-earth-400" role="status" aria-live="polite">
      {dirty ? 'You have unsaved changes.' : 'All changes saved.'}
    </p>
    <div className="flex gap-2">
      <Button
        variant="ghost"
        size="sm"
        disabled={!dirty || saving}
        onClick={onDiscard}
        icon={<Undo2 className="h-4 w-4" aria-hidden="true" />}
      >
        Discard
      </Button>
      <Button
        size="sm"
        loading={saving}
        disabled={!dirty || !canSave}
        onClick={onSave}
        icon={<Save className="h-4 w-4" aria-hidden="true" />}
      >
        {saveLabel}
      </Button>
    </div>
  </div>
);

/** Changed top-level keys between the saved and the draft value. */
export function diffPatch<T extends object>(saved: T, draft: T): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  for (const key of Object.keys(draft) as Array<keyof T>) {
    if (JSON.stringify(saved[key]) !== JSON.stringify(draft[key])) patch[key as string] = draft[key];
  }
  return patch;
}

/**
 * Load one settings section into an editable draft with dirty tracking,
 * save (sending only changed fields), server field-error mapping and toasts.
 */
export function useSectionForm<K extends SettingsSectionName>(
  section: K,
  options: { extraPatch?: () => Record<string, unknown>; onSaved?: () => void } = {}
) {
  const { addToast } = useToast();
  const resource = useApiResource<SettingsSections[K]>(() => adminApi.getSection(section));
  const [draft, setDraft] = useState<SettingsSections[K] | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});

  const { data, setData } = resource;
  useEffect(() => {
    if (data) setDraft((JSON.parse(JSON.stringify(data)) as SettingsSections[K]));
  }, [data]);

  const patch = useMemo(() => {
    if (!data || !draft) return {};
    return { ...diffPatch(data as object, draft as object), ...(options.extraPatch?.() ?? {}) };
  }, [data, draft, options]);

  const dirty = Object.keys(patch).length > 0;

  const update = useCallback((changes: Partial<SettingsSections[K]>) => {
    setServerErrors({});
    setDraft((current) => (current ? { ...current, ...changes } : current));
  }, []);

  const discard = useCallback(() => {
    if (data) setDraft((JSON.parse(JSON.stringify(data)) as SettingsSections[K]));
    setServerErrors({});
  }, [data]);

  const save = useCallback(async () => {
    if (!dirty) return;
    setSaving(true);
    setServerErrors({});
    const response = await adminApi.updateSection(section, patch);
    setSaving(false);
    if (!response.success || !response.data) {
      setServerErrors(fieldErrorsFrom(response));
      addToast({ type: 'error', title: 'Could not save settings', description: response.error });
      return;
    }
    setData(response.data);
    addToast({ type: 'success', title: 'Settings saved' });
    options.onSaved?.();
  }, [addToast, dirty, options, patch, section, setData]);

  return { ...resource, draft, update, discard, save, saving, dirty, serverErrors, patch };
}
