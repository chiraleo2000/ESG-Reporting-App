import React from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { Header } from './Header';
import { MainNav } from './MainNav';
import { useAppStore } from '@/store/appStore';

const PROJECT_FREE = ['/dashboard', '/projects', '/settings', '/help', '/audit-log'];

export const Layout: React.FC = () => {
  const location = useLocation();
  const currentProject = useAppStore((state) => state.currentProject);
  const needsProject = !PROJECT_FREE.some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`));

  return (
    <div className="min-h-screen bg-earth-50 dark:bg-earth-950">
      <Header />
      <MainNav />
      <main id="main-panel" className="mx-auto min-h-[calc(100vh-8rem)] max-w-[1440px] p-4 md:p-6">
        {!currentProject && needsProject && (
          <div className="mb-4 rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-2.5 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
            Choose a project in the header, or{' '}
            <Link className="font-semibold underline" to="/projects">
              create one
            </Link>
            , before entering data.
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
};
