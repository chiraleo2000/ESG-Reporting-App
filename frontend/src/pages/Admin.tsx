import React, { useEffect } from 'react';
import { NavLink, Navigate, useParams } from 'react-router-dom';
import {
  Activity,
  Cpu,
  Database,
  HardDrive,
  History,
  Palette,
  ShieldCheck,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { ErrorBoundary } from '@/components/ui/ErrorState';
import { OverviewSection } from '@/components/admin/OverviewSection';
import { AppearanceSection } from '@/components/admin/AppearanceSection';
import { DatabaseSection } from '@/components/admin/DatabaseSection';
import { LlmSection } from '@/components/admin/LlmSection';
import { CacheSection } from '@/components/admin/CacheSection';
import { SecuritySection } from '@/components/admin/SecuritySection';
import { UsersSection } from '@/components/admin/UsersSection';
import { AuditSection } from '@/components/admin/AuditSection';

interface AdminSection {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
  component: React.FC;
}

export const ADMIN_SECTIONS: AdminSection[] = [
  { id: 'overview', name: 'Overview', description: 'System health, version and resources', icon: Activity, component: OverviewSection },
  { id: 'appearance', name: 'Appearance', description: 'Organization-wide theme, accent and density', icon: Palette, component: AppearanceSection },
  { id: 'database', name: 'Database', description: 'Connection status, pool and query options', icon: Database, component: DatabaseSection },
  { id: 'llm', name: 'AI model', description: 'LLM provider, API key and embeddings', icon: Cpu, component: LlmSection },
  { id: 'cache', name: 'Cache', description: 'Redis statistics, TTL and clearing', icon: HardDrive, component: CacheSection },
  { id: 'security', name: 'Security', description: 'Passwords, sessions, MFA and limits', icon: ShieldCheck, component: SecuritySection },
  { id: 'users', name: 'Users and roles', description: 'Accounts, roles and access', icon: Users, component: UsersSection },
  { id: 'audit', name: 'Audit log', description: 'System-wide change history', icon: History, component: AuditSection },
];

export const Admin: React.FC = () => {
  const { section } = useParams<{ section?: string }>();
  const active = ADMIN_SECTIONS.find((candidate) => candidate.id === section);

  useEffect(() => {
    const previous = document.title;
    document.title = `${active?.name ?? 'Administration'} · Administration`;
    return () => {
      document.title = previous;
    };
  }, [active]);

  if (!active) return <Navigate to="/admin/overview" replace />;
  const Content = active.component;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-earth-900 dark:text-earth-100">Administration</h1>
        <p className="mt-1 text-sm text-earth-600 dark:text-earth-300">
          Configure the platform. Only owners and administrators can see this area, and every change is audited.
        </p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row">
        <nav aria-label="Administration sections" className="lg:w-64 lg:shrink-0">
          <ul className="flex gap-1.5 overflow-x-auto pb-2 lg:flex-col lg:overflow-visible lg:pb-0">
            {ADMIN_SECTIONS.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.id} className="shrink-0 lg:shrink">
                  <NavLink
                    to={`/admin/${item.id}`}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-teal-600 text-white shadow-sm'
                          : 'text-earth-700 hover:bg-earth-100 dark:text-earth-200 dark:hover:bg-earth-800'
                      }`
                    }
                    title={item.description}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">{item.name}</span>
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </nav>

        <section aria-labelledby="admin-section-title" className="min-w-0 flex-1">
          <h2 id="admin-section-title" className="sr-only">
            {active.name}
          </h2>
          <p className="mb-4 text-sm text-earth-500 dark:text-earth-400">{active.description}</p>
          <ErrorBoundary resetKey={active.id}>
            <Content />
          </ErrorBoundary>
        </section>
      </div>
    </div>
  );
};

export default Admin;
