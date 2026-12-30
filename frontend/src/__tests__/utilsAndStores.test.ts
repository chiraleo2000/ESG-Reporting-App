import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cn,
  formatCurrency,
  formatNumber,
  formatEmissions,
  formatDate,
  truncate,
  getInitials,
  debounce,
  generateId,
  calculateChange,
  getScopeLabel,
  getScopeColor,
  isSafeOtpauthUrl,
  encodePathSegment,
} from '@/lib/utils';
import { useAppStore, type Project, type Activity, type Report } from '@/store/appStore';
import { useAuthStore, useUser, useToken, useIsAuthenticated } from '@/store/authStore';
import { useThemeStore } from '@/store/themeStore';

describe('utils.ts complete coverage', () => {
  it('merges classes and formats currencies, numbers, and emissions tiers', () => {
    expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
    expect(formatCurrency(1234.5)).toBe('$1,234.50');
    expect(formatCurrency(99.9, 'EUR')).toContain('99.90');
    expect(formatNumber(12345.678, 2)).toBe('12,345.68');
    expect(formatNumber(42)).toBe('42');

    expect(formatEmissions(1500000)).toBe('1.50M tCO₂e');
    expect(formatEmissions(2500, 'kg')).toBe('2.50k kg');
    expect(formatEmissions(125.4)).toBe('125.40 tCO₂e');
  });

  it('formats short, long, and relative dates across ranges', () => {
    vi.useFakeTimers();
    const now = new Date('2026-11-29T12:00:00Z');
    vi.setSystemTime(now);

    expect(formatDate(now, 'relative')).toBe('Today');
    expect(formatDate(new Date('2026-11-28T12:00:00Z'), 'relative')).toBe('Yesterday');
    expect(formatDate(new Date('2026-11-25T12:00:00Z'), 'relative')).toBe('4 days ago');
    expect(formatDate(new Date('2026-11-10T12:00:00Z'), 'relative')).toBe('2 weeks ago');
    expect(formatDate(new Date('2026-08-15T12:00:00Z'), 'relative')).toBe('3 months ago');
    expect(formatDate(new Date('2024-01-01T12:00:00Z'), 'relative')).toBe('2 years ago');

    expect(formatDate('2026-05-01T00:00:00Z', 'long')).toContain('2026');
    expect(formatDate('2026-05-01T00:00:00Z', 'short')).toContain('2026');
    vi.useRealTimers();
  });

  it('handles text helpers, debounce, IDs, percentage change, and scope helpers', () => {
    vi.useFakeTimers();
    expect(truncate('short', 10)).toBe('short');
    expect(truncate('carbon emissions monitoring', 6)).toBe('carbon...');
    expect(getInitials('Chira Leo')).toBe('CL');

    const spy = vi.fn();
    const debounced = debounce(spy, 100);
    debounced('first');
    debounced('second');
    expect(spy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('second');
    vi.useRealTimers();

    expect(typeof generateId()).toBe('string');
    expect(generateId().length).toBeGreaterThan(8);

    expect(calculateChange(50, 0)).toBe(100);
    expect(calculateChange(0, 0)).toBe(0);
    expect(calculateChange(150, 100)).toBe(50);

    expect(getScopeLabel('scope1')).toContain('Scope 1');
    expect(getScopeLabel('scope2')).toContain('Scope 2');
    expect(getScopeLabel('scope3')).toContain('Scope 3');
    expect(getScopeColor('scope1')).toBe('#16a34a');
    expect(getScopeColor('scope2')).toBe('#22c55e');
    expect(getScopeColor('scope3')).toBe('#86efac');

    expect(isSafeOtpauthUrl('otpauth://totp/ESG:user?secret=ABC')).toBe(true);
    expect(isSafeOtpauthUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeOtpauthUrl('https://example.com')).toBe(false);
    expect(isSafeOtpauthUrl(null)).toBe(false);
    expect(isSafeOtpauthUrl(undefined)).toBe(false);
    expect(isSafeOtpauthUrl('')).toBe(false);
    expect(isSafeOtpauthUrl('not a url')).toBe(false);
    expect(encodePathSegment('a/b?x=1')).toBe('a%2Fb%3Fx%3D1');
    expect(encodePathSegment('../admin')).toBe('..%2Fadmin');
  });
});

describe('appStore, authStore, and themeStore actions', () => {
  beforeEach(() => {
    useAppStore.getState().logout();
    useAppStore.setState({ projects: [], reports: [], error: null, successMessage: null, isLoading: false });
    useThemeStore.setState({
      theme: 'light',
      accentColor: 'teal',
      sidebarCollapsed: false,
      compactMode: false,
      animationsEnabled: true,
    });
  });

  it('manages auth, projects, activities, calculations, reports, and UI flags in appStore', () => {
    const store = useAppStore.getState();
    store.setUser({ id: 'u1', email: 'a@b.c', name: 'A', role: 'owner' });
    store.setToken('tok-1');
    store.setRefreshToken('ref-1');
    expect(useAppStore.getState().isAuthenticated).toBe(true);

    const p1: Project = {
      id: 'p1',
      name: 'Mill A',
      baselineYear: 2023,
      reportingYear: 2026,
      status: 'active',
      standards: ['CBAM'],
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    };
    const p2: Project = { ...p1, id: 'p2', name: 'Mill B' };

    store.setProjects([p1]);
    store.addProject(p2);
    store.setCurrentProject(p1);
    store.updateProject('p1', { name: 'Mill A Updated' });
    store.updateProject('other', { name: 'Ignored' });
    expect(useAppStore.getState().currentProject?.name).toBe('Mill A Updated');
    expect(useAppStore.getState().projects).toHaveLength(2);

    store.deleteProject('p1');
    store.deleteProject('nonexistent');
    expect(useAppStore.getState().currentProject).toBeNull();
    expect(useAppStore.getState().projects).toHaveLength(1);

    const act1: Activity = {
      id: 'a1',
      projectId: 'p2',
      name: 'Diesel',
      scope: 'scope1',
      activityType: 'fuel',
      activityData: 100,
      activityUnit: 'L',
      calculationTier: 'tier1',
      year: 2026,
    };
    store.setActivities([act1]);
    store.addActivity({ ...act1, id: 'a2', name: 'Grid Power', scope: 'scope2' });
    store.updateActivity('a1', { activityData: 200 });
    expect(useAppStore.getState().activities.find((a) => a.id === 'a1')?.activityData).toBe(200);
    store.deleteActivity('a2');
    expect(useAppStore.getState().activities).toHaveLength(1);

    store.setCalculationResult({
      projectId: 'p2',
      totalEmissions: 500,
      scope1Total: 300,
      scope2Total: 200,
      scope3Total: 0,
      scope3ByCategory: {},
      emissionsByYear: { 2026: 500 },
      hotSpots: [],
      dataQualityScore: 0.9,
      calculatedAt: '2026-11-29',
    });
    expect(useAppStore.getState().calculationResult?.totalEmissions).toBe(500);

    const r1: Report = {
      id: 'r1',
      projectId: 'p2',
      name: 'Annual CBAM',
      standard: 'CBAM',
      status: 'draft',
      reportingYear: 2026,
      generatedAt: '2026-11-29',
    };
    store.setReports([]);
    store.addReport(r1);
    expect(useAppStore.getState().reports).toHaveLength(1);

    store.setLoading(true);
    store.setError('err');
    store.setSuccessMessage('ok');
    expect(useAppStore.getState().isLoading).toBe(true);
    store.clearMessages();
    expect(useAppStore.getState().error).toBeNull();
    expect(useAppStore.getState().successMessage).toBeNull();

    store.logout();
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(useAppStore.getState().token).toBeNull();
  });

  it('exposes authStore hook and selector hooks', () => {
    let snapshot: ReturnType<typeof useAuthStore> | null = null;
    let u: ReturnType<typeof useUser> = null;
    let tok: ReturnType<typeof useToken> = null;
    let authed = false;

    const Probe = () => {
      snapshot = useAuthStore();
      u = useUser();
      tok = useToken();
      authed = useIsAuthenticated();
      return null;
    };

    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(React.createElement(Probe)));

    act(() => {
      snapshot?.setUser({ id: 'u-auth', email: 'u@test.com', name: 'Tester', role: 'editor' });
      snapshot?.setToken('jwt-token');
    });
    expect(authed).toBe(true);
    expect(u).toMatchObject({ email: 'u@test.com' });
    expect(tok).toBe('jwt-token');

    act(() => {
      snapshot?.logout();
    });
    expect(authed).toBe(false);
    act(() => root.unmount());
    el.remove();
  });

  it('updates theme, accent color, layout flags, and system theme listener in themeStore', () => {
    const t = useThemeStore.getState();
    t.setTheme('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    t.setTheme('system');
    t.setAccentColor('teal');
    t.toggleSidebar();
    t.setSidebarCollapsed(false);
    t.setCompactMode(true);
    t.setAnimationsEnabled(false);

    const next = useThemeStore.getState();
    expect(next.theme).toBe('system');
    expect(next.accentColor).toBe('teal');
    expect(next.sidebarCollapsed).toBe(false);
    expect(next.compactMode).toBe(true);
    expect(next.animationsEnabled).toBe(false);

    t.setTheme('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('does not restore a forged authenticated flag without a token and user', async () => {
    const memory: Record<string, string> = {
      'esg-app-storage': JSON.stringify({
        state: {
          isAuthenticated: true,
          token: null,
          user: { id: 'u1', email: 'a@b.c', name: 'A', role: 'owner' },
          refreshToken: 12,
        },
        version: 0,
      }),
    };
    (window.localStorage.getItem as ReturnType<typeof vi.fn>).mockImplementation((key: string) => memory[key] ?? null);
    (window.localStorage.setItem as ReturnType<typeof vi.fn>).mockImplementation((key: string, value: string) => {
      memory[key] = value;
    });

    await useAppStore.persist.rehydrate();
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    expect(useAppStore.getState().token).toBeNull();
    expect(useAppStore.getState().refreshToken).toBeNull();

    (window.localStorage.getItem as ReturnType<typeof vi.fn>).mockReset();
    (window.localStorage.setItem as ReturnType<typeof vi.fn>).mockReset();
  });
});
