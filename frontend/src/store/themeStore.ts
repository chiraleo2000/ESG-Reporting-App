import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'light' | 'dark' | 'system';
export const ACCENT_COLORS = ['teal', 'ocean', 'forest', 'sunset', 'violet', 'rose'] as const;
export type AccentColor = (typeof ACCENT_COLORS)[number];
export type Density = 'compact' | 'comfortable' | 'spacious';

/** Appearance preferences exchanged with the API (`/settings/theme`). */
export interface ThemePrefs {
  mode: Theme;
  accent: AccentColor;
  brandColor: string | null;
  density: Density;
  animations: boolean;
}

interface ThemeState {
  theme: Theme;
  accentColor: AccentColor;
  /** Custom brand colour (hex). Overrides the accent preset when set. */
  brandColor: string | null;
  density: Density;
  sidebarCollapsed: boolean;
  /** Kept for backwards compatibility: true when density is "compact". */
  compactMode: boolean;
  animationsEnabled: boolean;

  // Actions
  setTheme: (theme: Theme) => void;
  setAccentColor: (color: AccentColor) => void;
  setBrandColor: (color: string | null) => void;
  setDensity: (density: Density) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setCompactMode: (compact: boolean) => void;
  setAnimationsEnabled: (enabled: boolean) => void;
  /** Apply preferences received from the server (does not write back). */
  applyPreferences: (prefs: Partial<ThemePrefs>) => void;
}

const isAccent = (value: unknown): value is AccentColor =>
  typeof value === 'string' && (ACCENT_COLORS as readonly string[]).includes(value);

const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: 'light',
      accentColor: 'teal',
      brandColor: null,
      density: 'comfortable',
      sidebarCollapsed: false,
      compactMode: false,
      animationsEnabled: true,

      setTheme: (theme) => {
        set({ theme });
        applyTheme(theme);
      },

      setAccentColor: (accentColor) => set({ accentColor, brandColor: null }),

      setBrandColor: (brandColor) => set({ brandColor: brandColor && isHex(brandColor) ? brandColor : null }),

      setDensity: (density) => set({ density, compactMode: density === 'compact' }),

      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),

      setCompactMode: (compactMode) =>
        set((state) => {
          if (compactMode) return { compactMode, density: 'compact' as const };
          return { compactMode, density: state.density === 'compact' ? ('comfortable' as const) : state.density };
        }),

      setAnimationsEnabled: (animationsEnabled) => set({ animationsEnabled }),

      applyPreferences: (prefs) =>
        set((state) => {
          const density = prefs.density ?? state.density;
          const theme = prefs.mode ?? state.theme;
          if (prefs.mode) applyTheme(theme);
          let brandColor = state.brandColor;
          if (prefs.brandColor !== undefined) brandColor = isHex(prefs.brandColor) ? prefs.brandColor : null;
          return {
            theme,
            accentColor: isAccent(prefs.accent) ? prefs.accent : state.accentColor,
            brandColor,
            density,
            compactMode: density === 'compact',
            animationsEnabled: prefs.animations ?? state.animationsEnabled,
          };
        }),
    }),
    {
      name: 'esg-theme-storage',
      version: 2,
      // v1 stored accents such as "grass" that no longer exist, and had no density.
      migrate: (persisted) => {
        const state = (persisted ?? {}) as Partial<ThemeState>;
        return {
          ...state,
          accentColor: isAccent(state.accentColor) ? state.accentColor : 'teal',
          brandColor: isHex(state.brandColor) ? state.brandColor : null,
          density: state.compactMode ? 'compact' : (state.density ?? 'comfortable'),
        } as ThemeState;
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyTheme(state.theme);
          applyAppearance(state);
        }
      },
    }
  )
);

// Apply theme to document
function applyTheme(theme: Theme) {
  const root = document.documentElement;

  if (theme === 'system') {
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    root.classList.toggle('dark', systemTheme === 'dark');
  } else {
    root.classList.toggle('dark', theme === 'dark');
  }
}

/** Reflect accent, brand colour, density and motion on <html> (consumed by globals.css). */
export function applyAppearance(
  state: Pick<ThemeState, 'accentColor' | 'brandColor' | 'density' | 'animationsEnabled'>
) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const brand = isHex(state.brandColor) ? state.brandColor : null;
  const preset = isAccent(state.accentColor) ? state.accentColor : 'teal';
  root.dataset.accent = brand ? 'custom' : preset;
  root.dataset.density = state.density ?? 'comfortable';
  root.dataset.motion = state.animationsEnabled === false ? 'reduced' : 'full';
  if (brand) root.style.setProperty('--brand', brand);
  else root.style.removeProperty('--brand');
}

// Keep <html> in sync with every change, whatever its source.
if (typeof window !== 'undefined') {
  applyAppearance(useThemeStore.getState());
  useThemeStore.subscribe((state) => applyAppearance(state));

  // Listen for system theme changes
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    const state = useThemeStore.getState();
    if (state.theme === 'system') {
      document.documentElement.classList.toggle('dark', e.matches);
    }
  });
}
