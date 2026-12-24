import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Layout } from '@/components/layout/Layout';
import { Login } from '@/pages/Login';
import { ToastProvider } from '@/components/ui/Toast';
import { ConfirmProvider } from '@/components/ui/ConfirmProvider';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { useThemeSync } from '@/lib/hooks/useThemeSync';
import { useThemeStore } from '@/store/themeStore';
import { useAppStore } from '@/store/appStore';
import { authApi } from '@/lib/api';

const Dashboard = lazy(() => import('@/pages/Dashboard').then((module) => ({ default: module.Dashboard })));
const Projects = lazy(() => import('@/pages/Projects').then((module) => ({ default: module.Projects })));
const Activities = lazy(() => import('@/pages/Activities').then((module) => ({ default: module.Activities })));
const Reports = lazy(() => import('@/pages/Reports').then((module) => ({ default: module.Reports })));
const Settings = lazy(() => import('@/pages/Settings').then((module) => ({ default: module.Settings })));
const EmissionFactors = lazy(() => import('@/pages/EmissionFactors').then((module) => ({ default: module.EmissionFactors })));
const Signatures = lazy(() => import('@/pages/Signatures').then((module) => ({ default: module.Signatures })));
const AuditLog = lazy(() => import('@/pages/AuditLog').then((module) => ({ default: module.AuditLog })));
const DataImport = lazy(() => import('@/pages/DataImport').then((module) => ({ default: module.DataImport })));
const DataExport = lazy(() => import('@/pages/DataExport').then((module) => ({ default: module.DataExport })));
const DataSources = lazy(() => import('@/pages/DataSources').then((module) => ({ default: module.DataSources })));
const AIAssistant = lazy(() => import('@/pages/AIAssistant').then((module) => ({ default: module.AIAssistant })));
const Analytics = lazy(() => import('@/pages/Analytics').then((module) => ({ default: module.Analytics })));
const Calculations = lazy(() => import('@/pages/Calculations').then((module) => ({ default: module.Calculations })));
const ESGGoals = lazy(() => import('@/pages/ESGGoals').then((module) => ({ default: module.ESGGoals })));
const HelpGuide = lazy(() => import('@/pages/HelpGuide').then((module) => ({ default: module.HelpGuide })));
const SecurityAlerts = lazy(() => import('@/pages/SecurityAlerts').then((module) => ({ default: module.SecurityAlerts })));
const Admin = lazy(() => import('@/pages/Admin').then((module) => ({ default: module.Admin })));
const AirQualityPM = lazy(() => import('@/pages/AirQualityPM').then((module) => ({ default: module.AirQualityPM })));

const hasSession = (isAuthenticated: boolean, token: string | null) => Boolean(isAuthenticated && token);

// Protected Route wrapper
const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const token = useAppStore((state) => state.token);

  if (!hasSession(isAuthenticated, token)) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

// Public Route wrapper (redirects to dashboard if already authenticated)
const PublicRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const token = useAppStore((state) => state.token);

  if (hasSession(isAuthenticated, token)) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

const OwnerRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const user = useAppStore((state) => state.user);
  const isAuthenticated = useAppStore((state) => state.isAuthenticated);
  const token = useAppStore((state) => state.token);
  const role = user?.role?.toLowerCase();
  if (!hasSession(isAuthenticated, token) || (role !== 'owner' && role !== 'admin')) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

/** Re-check the persisted session against /auth/me so a forged localStorage flag cannot keep a stale role. */
const SessionSync: React.FC = () => {
  const token = useAppStore((state) => state.token);

  useEffect(() => {
    if (!token) {
      if (useAppStore.getState().isAuthenticated) useAppStore.getState().logout();
      return;
    }

    let cancelled = false;
    void authApi.getCurrentUser().then((response) => {
      if (cancelled) return;
      if (response.success && response.data && typeof response.data.id === 'string' && typeof response.data.role === 'string') {
        const profile = response.data;
        useAppStore.getState().setUser({
          id: profile.id,
          email: profile.email,
          name: profile.name,
          role: profile.role,
          organization: profile.company || undefined,
        });
        return;
      }
      if (response.status === 401) useAppStore.getState().logout();
    }).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [token]);

  return null;
};

const App: React.FC = () => {
  const { theme } = useThemeStore();
  useThemeSync();

  // Apply theme on mount and when it changes
  useEffect(() => {
    const root = document.documentElement;
    
    // Remove existing theme classes
    root.classList.remove('light', 'dark');
    
    if (theme === 'system') {
      const systemTheme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      root.classList.add(systemTheme);
      
      // Listen for system theme changes
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const handleChange = (e: MediaQueryListEvent) => {
        root.classList.remove('light', 'dark');
        root.classList.add(e.matches ? 'dark' : 'light');
      };
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    } else {
      root.classList.add(theme);
    }
  }, [theme]);

  return (
    <ToastProvider>
      <ConfirmProvider>
      <Router>
        <SessionSync />
        <Suspense fallback={<PageSkeleton />}>
        <Routes>
          {/* Public Routes */}
          <Route path="/login" element={
            <PublicRoute>
              <Login />
            </PublicRoute>
          } />
          
          {/* Protected Routes with Layout */}
          <Route element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="projects" element={<Projects />} />
            <Route path="projects/*" element={<Projects />} />
            <Route path="activities" element={<Activities />} />
            <Route path="activities/*" element={<Activities />} />
            <Route path="calculations" element={<Calculations />} />
            <Route path="calculations/air-quality" element={<AirQualityPM />} />
            <Route path="calculations/*" element={<Calculations />} />
            <Route path="reports" element={<Reports />} />
            <Route path="reports/*" element={<Reports />} />
            <Route path="goals" element={<ESGGoals />} />
            <Route path="goals/*" element={<ESGGoals />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="analytics/*" element={<Analytics />} />
            <Route path="emission-factors" element={<EmissionFactors />} />
            <Route path="signatures" element={<Signatures />} />
            <Route path="audit-log" element={<AuditLog />} />
            <Route path="security" element={<OwnerRoute><SecurityAlerts /></OwnerRoute>} />
            <Route path="admin" element={<OwnerRoute><Navigate to="/admin/overview" replace /></OwnerRoute>} />
            <Route path="admin/:section" element={<OwnerRoute><Admin /></OwnerRoute>} />
            <Route path="import" element={<DataImport />} />
            <Route path="export" element={<DataExport />} />
            <Route path="connect" element={<DataSources />} />
            <Route path="ai-assistant" element={<AIAssistant />} />
            <Route path="settings" element={<Settings />} />
            <Route path="settings/*" element={<Settings />} />
            <Route path="help" element={<HelpGuide />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Route>
        </Routes>
        </Suspense>
      </Router>
      </ConfirmProvider>
    </ToastProvider>
  );
};

export default App;
