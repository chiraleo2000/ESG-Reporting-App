import React from 'react';
import { Card } from '@/components/ui/Card';
import { ThemeFields } from '@/components/settings/ThemeFields';
import { SaveBar, SectionCard, SectionError, SectionLoading, useSectionForm } from './shared';

/** Organization-wide default appearance. Users can still personalize their own. */
export const AppearanceSection: React.FC = () => {
  const form = useSectionForm('theme');

  if (form.loading && !form.draft) return <SectionLoading label="Loading appearance defaults" />;
  if (form.error || !form.draft) {
    return <SectionError message={form.error ?? 'No data'} requestId={form.requestId} onRetry={() => void form.reload()} />;
  }

  return (
    <SectionCard
      title="Organization default appearance"
      subtitle="Applied to everyone who has not chosen their own appearance in Settings."
    >
      <ThemeFields value={form.draft} onChange={(patch) => form.update(patch)} />
      {form.serverErrors.brandColor && (
        <p role="alert" className="mt-2 text-sm text-error-600">{form.serverErrors.brandColor}</p>
      )}
      <Card variant="bordered" padding="sm" className="mt-6">
        <p className="text-sm text-earth-600 dark:text-earth-300">
          Personal choices always win. Users can return to this default from <strong>Settings → Appearance</strong>.
        </p>
      </Card>
      <SaveBar
        dirty={form.dirty}
        saving={form.saving}
        onSave={() => void form.save()}
        onDiscard={form.discard}
      />
    </SectionCard>
  );
};
