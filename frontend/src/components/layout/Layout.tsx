import React, { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { MainNav } from './MainNav';
import { useAppStore } from '@/store/appStore';
import { ErrorBoundary } from '@/components/ui/ErrorState';
import { authApi } from '@/lib/api';

const PROJECT_FREE = ['/dashboard', '/projects', '/settings', '/help', '/audit-log', '/admin', '/security'];

export const Layout: React.FC = () => {
  const location = useLocation();
  const currentProject = useAppStore((state) => state.currentProject);
  const [mfaSetupRequired, setMfaSetupRequired] = useState(false);

  // An administrator can require MFA; remind people who have not set it up yet.
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve()
      .then(() => authApi.getCurrentUser())
      .then((response) => {
        if (!cancelled) setMfaSetupRequired(Boolean(response.success && response.data?.mfaSetupRequired));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const needsProject = !PROJECT_FREE.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));

  return (
    <div className="min-h-screen bg-earth-50 dark:bg-earth-950">
      <a href="#main-panel" className="skip-link">
        Skip to main content
      </a>
      <Header />
      <MainNav />
      <main id="main-panel" tabIndex={-1} className="mx-auto focus:outline-none min-h-[calc(100vh-8rem)] max-w-[1440px] p-4 md:p-6">
        {mfaSetupRequired && !location.pathname.startsWith('/settings') && (
          <div role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            Your administrator requires two-factor authentication.{' '}
            <Link className="font-semibold underline" to="/settings/security">
              Set it up now
            </Link>
            .
          </div>
        )}
        {!currentProject && needsProject && (
          <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
            Choose a project in the header, or{' '}
            <Link className="font-semibold underline" to="/projects">
              create one
            </Link>
            , before entering data.
          </div>
        )}
        <ErrorBoundary resetKey={location.pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  );
};
