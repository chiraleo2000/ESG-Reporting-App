import React, { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';
import { settingsApi, type ThemeBundle, type ThemeSettings } from '@/lib/api';
import { useThemeStore } from '@/store/themeStore';
import { ThemeFields } from './ThemeFields';

/**
 * Personal appearance (Settings > Appearance). Changes apply instantly and are
 * saved to the account by `useThemeSync`; "Use organization default" clears the
 * personal override.
 */
export const UserAppearance: React.FC = () => {
  const { addToast } = useToast();
  const theme = useThemeStore((s) => s.theme);
  const accentColor = useThemeStore((s) => s.accentColor);
  const brandColor = useThemeStore((s) => s.brandColor);
  const density = useThemeStore((s) => s.density);
  const animationsEnabled = useThemeStore((s) => s.animationsEnabled);
  const [bundle, setBundle] = useState<ThemeBundle | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void settingsApi.getTheme().then((response) => {
      if (!cancelled && response.success && response.data) setBundle(response.data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const value: ThemeSettings = {
    mode: theme,
    accent: accentColor,
    brandColor,
    density,
    animations: animationsEnabled,
  };

  const handleChange = (patch: Partial<ThemeSettings>) => {
    const store = useThemeStore.getState();
    if (patch.mode) store.setTheme(patch.mode);
    if (patch.accent) store.setAccentColor(patch.accent);
    if (patch.brandColor !== undefined) store.setBrandColor(patch.brandColor);
    if (patch.density) store.setDensity(patch.density);
    if (patch.animations !== undefined) store.setAnimationsEnabled(patch.animations);
  };

  const resetToOrganization = async () => {
    setResetting(true);
    const response = await settingsApi.resetTheme();
    setResetting(false);
    if (!response.success || !response.data) {
      addToast({ type: 'error', title: 'Could not reset appearance', description: response.error });
      return;
    }
    setBundle(response.data);
    useThemeStore.getState().applyPreferences(response.data.effective);
    addToast({ type: 'success', title: 'Using the organization default' });
  };

  return (
    <Card variant="default">
      <CardHeader
        title="Appearance"
        subtitle="Changes apply immediately and follow you to any device you sign in from."
        action={
          bundle && (
            <Badge variant={bundle.user ? 'grass' : 'default'} size="sm">
              {bundle.user ? 'Personalized' : 'Organization default'}
            </Badge>
          )
        }
      />
      <div className="mt-5">
        <ThemeFields value={value} onChange={handleChange} />
      </div>
      <div className="mt-6 flex justify-end border-t border-earth-100 pt-4 dark:border-earth-800">
        <Button
          variant="outline"
          size="sm"
          loading={resetting}
          icon={<RotateCcw className="h-4 w-4" aria-hidden="true" />}
          onClick={() => void resetToOrganization()}
        >
          Use organization default
        </Button>
      </div>
    </Card>
  );
};
