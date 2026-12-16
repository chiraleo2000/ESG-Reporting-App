import { useEffect } from 'react';
import { settingsApi } from '../api';
import { useAppStore } from '@/store/appStore';
import { useThemeStore, type ThemePrefs } from '@/store/themeStore';

const SAVE_DEBOUNCE_MS = 800;

type ThemeSlice = ReturnType<typeof useThemeStore.getState>;

const toPrefs = (state: ThemeSlice): ThemePrefs => ({
  mode: state.theme,
  accent: state.accentColor,
  brandColor: state.brandColor,
  density: state.density,
  animations: state.animationsEnabled,
});

const same = (a: ThemePrefs, b: ThemePrefs) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Keeps appearance in sync with the account:
 *  - after sign-in, loads the effective theme (personal preference, else the
 *    organisation default) and applies it;
 *  - afterwards, saves local changes (header toggle, Settings > Appearance) to
 *    the account with a short debounce.
 */
export function useThemeSync(): void {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);

  useEffect(() => {
    if (!isAuthenticated) return;

    let cancelled = false;
    let hydrating = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    void settingsApi
      .getTheme()
      .then((response) => {
        if (cancelled) return;
        if (response.success && response.data) {
          useThemeStore.getState().applyPreferences(response.data.effective);
        }
      })
      .catch(() => {
        /* offline or not yet migrated: keep the locally stored appearance */
      })
      .finally(() => {
        hydrating = false;
      });

    const unsubscribe = useThemeStore.subscribe((state, previous) => {
      if (hydrating) return;
      const next = toPrefs(state);
      if (same(next, toPrefs(previous))) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        void settingsApi.updateTheme(next).catch(() => undefined);
      }, SAVE_DEBOUNCE_MS);
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe();
    };
  }, [isAuthenticated]);
}
