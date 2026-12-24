import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Leaf, LogOut, Monitor, Moon, Search, Sun } from 'lucide-react';
import { authApi, dataSourcesApi, projectsApi } from '@/lib/api';
import { useAppStore } from '@/store/appStore';
import { useThemeStore } from '@/store/themeStore';

const THEME_ICONS = {
  dark: Moon,
  system: Monitor,
  light: Sun,
} as const;

export const Header: React.FC = () => {
  const navigate = useNavigate();
  const { theme, setTheme } = useThemeStore();
  const { user, logout, projects, setProjects, currentProject, setCurrentProject } = useAppStore();
  const [query, setQuery] = useState('');
  const [syncLabel, setSyncLabel] = useState('No connections yet');
  const [hasActiveSync, setHasActiveSync] = useState(false);
  const [showSync, setShowSync] = useState(false);
  const [showUser, setShowUser] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void projectsApi
      .getAll()
      .then((response) => {
        if (cancelled || !response.success) return;
        const data = response.data as { projects?: unknown[] } | unknown[] | undefined;
        const list = Array.isArray(data) ? data : data?.projects || [];
        if (Array.isArray(list)) setProjects(list as typeof projects);
      })
      .catch(() => {
        // Keep existing project list if background fetch fails.
      });
    return () => {
      cancelled = true;
    };
  }, [setProjects]);

  useEffect(() => {
    if (!currentProject?.id) {
      setSyncLabel('Select a project to see connection status');
      setHasActiveSync(false);
      return;
    }
    let cancelled = false;
    void dataSourcesApi
      .list(currentProject.id)
      .then((response) => {
        if (cancelled) return;
        const rows = Array.isArray(response.data) ? response.data : [];
        if (!response.success || rows.length === 0) {
          setSyncLabel(response.success ? 'No sites connected' : response.error || 'Could not load connections');
          setHasActiveSync(false);
          return;
        }
        const latest = rows[0] as { name?: string; lastSyncStatus?: string; last_sync_status?: string };
        const status = latest.lastSyncStatus || latest.last_sync_status || 'pending';
        setSyncLabel(`${latest.name || 'Connection'}: ${status}`);
        setHasActiveSync(status === 'success' || status === 'connected' || status === 'active');
      })
      .catch(() => {
        if (!cancelled) {
          setSyncLabel('Could not load connections');
          setHasActiveSync(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [currentProject?.id]);

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return projects
      .filter((project) => project.name.toLowerCase().includes(needle))
      .slice(0, 6);
  }, [projects, query]);

  const cycleTheme = () => {
    const order = ['light', 'dark', 'system'] as const;
    const index = order.indexOf(theme);
    setTheme(order[(index + 1) % order.length]);
  };

  const ThemeIcon = THEME_ICONS[theme];

  return (
    <header className="sticky top-0 z-30 border-b border-earth-200 bg-white/95 backdrop-blur-md dark:border-earth-800 dark:bg-earth-900/95">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-3 px-4 py-2.5 md:px-6">
        <button
          type="button"
          className="flex items-center gap-2.5 font-semibold text-earth-900 dark:text-earth-100"
          onClick={() => void navigate('/dashboard')}
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-white shadow-sm">
            <Leaf className="h-4 w-4" />
          </span>
          <span className="tracking-tight">ESG Reporting</span>
          <span className="hidden sm:inline-flex items-center rounded border border-earth-200 bg-earth-100 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-earth-600 dark:border-earth-700 dark:bg-earth-800 dark:text-earth-300">
            GHG · ISO 14064
          </span>
        </button>

        <label className="relative min-w-[12rem] flex-1 max-w-md ml-auto md:ml-4">
          <span className="sr-only">Search projects</span>
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-earth-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search projects"
            className="w-full rounded-lg border border-earth-200 bg-earth-50 py-1.5 pl-9 pr-3 text-sm text-earth-900 placeholder-earth-400 focus:border-teal-500 focus:bg-white focus:outline-none dark:border-earth-700 dark:bg-earth-800 dark:text-earth-100"
          />
          {matches.length > 0 && (
            <ul className="absolute z-20 mt-1 w-full rounded-lg border border-earth-200 bg-white shadow-lg dark:border-earth-700 dark:bg-earth-900">
              {matches.map((project) => (
                <li key={project.id}>
                  <button
                    type="button"
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-earth-50 dark:hover:bg-earth-800"
                    onClick={() => {
                      setCurrentProject(project);
                      setQuery('');
                      void navigate('/projects');
                    }}
                  >
                    {project.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </label>

        <div className="flex items-center gap-2 ml-auto">
          <label className="text-sm text-earth-600 dark:text-earth-200">
            <span className="sr-only">Current project</span>
            <select
              aria-label="Current project"
              className="max-w-[14rem] rounded-lg border border-earth-200 bg-earth-50 px-3 py-1.5 text-sm font-medium text-earth-800 focus:border-teal-500 focus:outline-none dark:border-earth-700 dark:bg-earth-800 dark:text-earth-100"
              value={currentProject?.id || ''}
              onChange={(event) => {
                const next = projects.find((project) => project.id === event.target.value) || null;
                setCurrentProject(next);
              }}
            >
              <option value="">No project selected</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>

          <div className="relative">
            <button
              type="button"
              aria-label="Connection status"
              className="relative rounded-lg border border-earth-200 bg-white p-2 text-earth-600 hover:bg-earth-50 dark:border-earth-700 dark:bg-earth-800 dark:text-earth-200 dark:hover:bg-earth-700"
              onClick={() => setShowSync((open) => !open)}
            >
              <Bell className="h-4 w-4" />
              <span
                className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${
                  hasActiveSync ? 'bg-teal-500' : 'bg-earth-400'
                }`}
              />
            </button>
            {showSync && (
              <div className="absolute right-0 z-20 mt-2 w-68 rounded-lg border border-earth-200 bg-white p-3 text-xs shadow-lg dark:border-earth-700 dark:bg-earth-900">
                <p className="font-mono uppercase tracking-wider text-earth-400 mb-1">Telemetry Link</p>
                <p className="text-sm text-earth-800 dark:text-earth-100">{syncLabel}</p>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-label={`Theme ${theme}`}
            className="rounded-lg border border-earth-200 bg-white p-2 text-earth-600 hover:bg-earth-50 dark:border-earth-700 dark:bg-earth-800 dark:text-earth-200 dark:hover:bg-earth-700"
            onClick={cycleTheme}
          >
            <ThemeIcon className="h-4 w-4" />
          </button>

          <div className="relative">
            <button
              type="button"
              className="flex items-center gap-2 rounded-lg border border-earth-200 bg-earth-50 px-3 py-1.5 text-sm font-medium text-earth-800 hover:bg-earth-100 dark:border-earth-700 dark:bg-earth-800 dark:text-earth-100"
              onClick={() => setShowUser((open) => !open)}
            >
              <span>{user?.name || 'Account'}</span>
              {user?.role && (
                <span className="hidden md:inline-block rounded bg-earth-200/80 px-1.5 py-0.5 font-mono text-[10px] uppercase text-earth-600 dark:bg-earth-700 dark:text-earth-300">
                  {user.role}
                </span>
              )}
            </button>
            {showUser && (
              <button
                type="button"
                className="absolute right-0 z-20 mt-2 flex w-36 items-center gap-2 rounded-lg border border-earth-200 bg-white px-3 py-2 text-sm text-earth-700 shadow-lg hover:bg-earth-50 dark:border-earth-700 dark:bg-earth-900 dark:text-earth-100 dark:hover:bg-earth-800"
                onClick={() => {
                  void authApi.logout().finally(() => {
                    logout();
                    void navigate('/login');
                  });
                }}
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
