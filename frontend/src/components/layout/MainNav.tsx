import React, { useMemo } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderOpen,
  Calculator,
  FileBarChart,
  PieChart,
  Plug,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { useAppStore } from '@/store/appStore';

interface SubTab {
  name: string;
  path: string;
}

interface MainTab {
  id: string;
  name: string;
  path: string;
  icon: LucideIcon;
  match: string[];
  children: SubTab[];
}

export const mainTabs: MainTab[] = [
  { id: 'home', name: 'Home', path: '/dashboard', icon: LayoutDashboard, match: ['/dashboard'], children: [] },
  {
    id: 'measure',
    name: 'Measure',
    path: '/projects',
    icon: FolderOpen,
    match: ['/projects', '/activities', '/emission-factors'],
    children: [
      { name: 'Projects', path: '/projects' },
      { name: 'Activities', path: '/activities' },
      { name: 'Factors', path: '/emission-factors' },
    ],
  },
  {
    id: 'calculate',
    name: 'Calculate',
    path: '/calculations',
    icon: Calculator,
    match: ['/calculations'],
    children: [
      { name: 'Calculator', path: '/calculations' },
      { name: 'PM2.5 / PM10', path: '/calculations/air-quality' },
      { name: 'History', path: '/calculations/history' },
    ],
  },
  {
    id: 'report',
    name: 'Report',
    path: '/reports',
    icon: FileBarChart,
    match: ['/reports', '/goals', '/signatures'],
    children: [
      { name: 'Reports', path: '/reports' },
      { name: 'Goals', path: '/goals' },
      { name: 'Signatures', path: '/signatures' },
    ],
  },
  {
    id: 'insights',
    name: 'Insights',
    path: '/analytics',
    icon: PieChart,
    match: ['/analytics'],
    children: [
      { name: 'Overview', path: '/analytics' },
      { name: 'Trends', path: '/analytics/trends' },
      { name: 'Benchmarks', path: '/analytics/benchmarks' },
    ],
  },
  {
    id: 'connect',
    name: 'Connect',
    path: '/connect',
    icon: Plug,
    match: ['/connect', '/import', '/export'],
    children: [
      { name: 'Sites', path: '/connect' },
      { name: 'Import', path: '/import' },
      { name: 'Export', path: '/export' },
    ],
  },
  {
    id: 'account',
    name: 'Account',
    path: '/settings',
    icon: UserRound,
    match: ['/settings', '/audit-log', '/help', '/admin'],
    children: [
      { name: 'Profile', path: '/settings' },
      { name: 'Audit', path: '/audit-log' },
      { name: 'Help', path: '/help' },
    ],
  },
];

function tabIsActive(tab: MainTab, pathname: string) {
  return tab.match.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export const MainNav: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const userRole = useAppStore((state) => state.user?.role?.toLowerCase());
  const currentProject = useAppStore((state) => state.currentProject);
  const accountChildren: SubTab[] = [
    { name: 'Profile', path: '/settings' },
    { name: 'Audit', path: '/audit-log' },
    { name: 'Help', path: '/help' },
  ];
  if (userRole === 'owner' || userRole === 'admin') {
    accountChildren.splice(1, 0, { name: 'Security', path: '/security' });
    accountChildren.push({ name: 'Admin', path: '/admin' });
  }
  const tabs = mainTabs.map((tab) =>
    tab.id === 'account' ? { ...tab, match: [...tab.match, '/security'], children: accountChildren } : tab
  );
  const activeIndex = Math.max(0, tabs.findIndex((tab) => tabIsActive(tab, location.pathname)));
  const active = tabs[activeIndex];

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const next = (activeIndex + direction + tabs.length) % tabs.length;
    void navigate(tabs[next].path);
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons[next]?.focus();
  };

  const purpose = useMemo(() => routePurpose(location.pathname), [location.pathname]);

  return (
    <div className="border-b border-earth-200 bg-white dark:border-earth-800 dark:bg-earth-900">
      <div className="mx-auto max-w-[1440px] px-4 md:px-6">
        <div
          role="tablist"
          aria-label="Main menu"
          tabIndex={0}
          className="flex gap-1 overflow-x-auto pt-2"
          onKeyDown={onKeyDown}
        >
          {tabs.map((tab, index) => {
            const Icon = tab.icon;
            const selected = index === activeIndex;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`main-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={selected ? 'main-panel' : undefined}
                tabIndex={selected ? 0 : -1}
                onClick={() => void navigate(tab.path)}
                className={`flex min-w-[6.75rem] shrink-0 items-center justify-center gap-2 rounded-t-lg border-b-2 px-3.5 py-2.5 text-sm font-semibold transition-colors duration-150 ${
                  selected
                    ? 'border-teal-600 bg-teal-50/70 text-teal-800 dark:border-teal-400 dark:bg-teal-950/40 dark:text-teal-200'
                    : 'border-transparent text-earth-600 hover:bg-earth-50 hover:text-earth-900 dark:text-earth-300 dark:hover:bg-earth-800'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                {tab.name}
              </button>
            );
          })}
        </div>
        {active.children.length > 0 && (
          <div className="flex gap-1.5 overflow-x-auto border-t border-earth-100 py-2 dark:border-earth-800" aria-label={`${active.name} sections`}>
            {active.children.map((child) => (
              <NavLink
                key={child.path}
                to={child.path}
                end={child.path === '/analytics' || child.path === '/calculations' || child.path === '/settings'}
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                    isActive
                      ? 'bg-earth-900 text-white dark:bg-teal-600 dark:text-white'
                      : 'text-earth-600 hover:bg-earth-100 hover:text-earth-900 dark:text-earth-300 dark:hover:bg-earth-800'
                  }`
                }
              >
                {child.name}
              </NavLink>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-earth-100 py-2 text-xs text-earth-500 dark:border-earth-800 dark:text-earth-400">
          <p>{purpose}</p>
          {currentProject && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-earth-600 dark:text-earth-300">
              <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
              Boundary: {currentProject.name}
              {currentProject.reportingYear ? ` (${currentProject.reportingYear})` : ''}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

const ROUTE_PURPOSES: ReadonlyArray<readonly [string, string]> = [
  ['/projects', 'Open a reporting project, or create one, before you enter activity data.'],
  ['/activities', 'Record the fuel, energy, and value-chain activities that feed the calculation.'],
  ['/emission-factors', 'Look up the factors used to turn activity data into emissions.'],
  ['/calculations/history', 'Review carbon footprint results already saved for this project.'],
  ['/calculations/air-quality', 'Estimate PM2.5 and PM10 dust emissions, abatement efficiency, and Thailand Clean Air Act compliance.'],
  ['/calculations', 'Run a calculation for the current project and inspect the method.'],
  ['/reports', 'Generate a compliance report and download or delete it.'],
  ['/goals', 'Track emission targets and how close the project is to them.'],
  ['/signatures', 'Sign a completed report or check that an existing signature is valid.'],
  ['/analytics/trends', 'See how emissions move across reporting periods.'],
  ['/analytics/benchmarks', 'Compare this project with the benchmark values already in the app.'],
  ['/analytics', 'Read the emissions overview for the current project.'],
  ['/connect', 'Connect a website, file server, or spreadsheet, then test it before you save.'],
  ['/import', 'Upload a workbook, check the rows, and create activities from it.'],
  ['/export', 'Download activities or a generated report for the current project.'],
  ['/security', 'Review platform security alerts and resolve incidents.'],
  ['/admin', 'Configure appearance, database, AI model, cache, security and users.'],
  ['/audit-log', 'See who changed this project and when.'],
  ['/help', 'A short guide to the seven main tabs.'],
  ['/settings', 'Update your profile and password.'],
  ['/ai-assistant', 'Chat, analyze project data, and draft custom narrative reports.'],
];

export function routePurpose(pathname: string): string {
  const match = ROUTE_PURPOSES.find(([prefix]) => pathname.startsWith(prefix));
  return match ? match[1] : 'Emissions, reports, and connections for the project selected in the header.';
}
