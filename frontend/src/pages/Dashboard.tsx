import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from '@/lib/motion';
import { useNavigate } from 'react-router-dom';
import {
  AreaChart,
  Area,
  PieChart,
  Pie,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import {
  Leaf,
  Factory,
  Truck,
  Building2,
  Zap,
  Trash2,
  ArrowRight,
  Plus,
  RefreshCw,
  Download,
  FileText,
  BarChart3,
  PieChart as PieChartIcon,
  Activity,
  ChevronRight,
  Play,
  Pause,
  Loader2,
  AlertCircle,
  CheckCircle,
  Wind,
} from 'lucide-react';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { Badge, ScopeBadge, StatusBadge } from '@/components/ui/Badge';
import { Button, IconButton } from '@/components/ui/Button';
import { Progress } from '@/components/ui/Progress';
import { QuickCalculatorWidget } from '@/components/ui/EmissionCalculator';
import { projectsApi, calculationsApi, activitiesApi, particulatesApi } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';
import {
  SCOPE_META,
  SCOPE_HEX,
  THAILAND_PCD_LIMITS,
  formatDustConcentration,
  formatParticulateMass,
  formatTonnes,
  formatPercent,
} from '@/lib/carbonFormat';

const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.05 },
  },
};

const item = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0, transition: { duration: 0.25 } },
};

// Monospace accounting tooltip for stacked emission charts
const CustomTooltip: React.FC<any> = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  const rowTotal = payload.reduce((sum: number, entry: any) => sum + (Number(entry.value) || 0), 0);
  return (
    <div className="rounded-lg border border-earth-200 bg-white/95 p-3 shadow-lg backdrop-blur-sm dark:border-earth-700 dark:bg-earth-900/95">
      <p className="mb-2 border-b border-earth-100 pb-1 font-mono text-xs font-semibold uppercase tracking-wider text-earth-600 dark:border-earth-800 dark:text-earth-300">
        {label}
      </p>
      <div className="space-y-1">
        {payload.map((entry: any) => (
          <div key={String(entry.dataKey || entry.name)} className="flex items-center justify-between gap-4 text-xs">
            <span className="flex items-center gap-1.5 text-earth-600 dark:text-earth-300">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}
            </span>
            <span className="font-mono tabular-nums font-medium text-earth-900 dark:text-earth-100">
              {Number(entry.value).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} tCO₂e
            </span>
          </div>
        ))}
        <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-earth-200 pt-1 text-xs font-semibold dark:border-earth-700">
          <span className="text-earth-700 dark:text-earth-200">Total</span>
          <span className="font-mono tabular-nums text-teal-700 dark:text-teal-300">
            {rowTotal.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} tCO₂e
          </span>
        </div>
      </div>
    </div>
  );
};

const ScopePieTooltip: React.FC<any> = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-lg border border-earth-200 bg-white p-2.5 text-xs shadow-lg dark:border-earth-700 dark:bg-earth-900">
      <p className="font-semibold text-earth-900 dark:text-earth-100">{d.name}</p>
      <p className="font-mono tabular-nums font-bold text-teal-700 dark:text-teal-300 mt-0.5">
        {formatTonnes(d.value)} tCO₂e
      </p>
    </div>
  );
};

function renderLegendLabel(value: string) {
  return <span className="text-xs font-medium text-earth-600 dark:text-earth-300">{value}</span>;
}

interface DashboardData {
  totalEmissions: number;
  scope1Emissions: number;
  scope2Emissions: number;
  scope3Emissions: number;
  totalProjects: number;
  activeProjects: number;
  totalActivities: number;
  calculatedActivities: number;
  scopeBreakdown: Array<{ name: string; value: number; color: string; fill: string; description: string }>;
  categoryEmissions: Array<{ category: string; emissions: number; icon: any; color: string }>;
  monthlyEmissions: Array<{ month: string; scope1: number; scope2: number; scope3: number; total: number }>;
  recentActivities: Array<any>;
}

type ProjectMetricsSnapshot = {
  scope1: number;
  scope2: number;
  scope3: number;
  activityCount: number;
  calculatedCount: number;
  scope3Categories: Record<string, number>;
  recent: any[];
};

function orZero(value: unknown): number {
  return (value as number) || 0;
}

function mergeCategories(target: Record<string, number>, categories?: Record<string, number>) {
  if (!categories) return;
  for (const [cat, val] of Object.entries(categories)) {
    target[cat] = (target[cat] || 0) + val;
  }
}

function recentFromActivities(activityData: any[], projectName: string) {
  return activityData.slice(0, 4).map((activity: any) => ({
    id: activity.id,
    name: activity.name || activity.activityType?.replaceAll('_', ' ') || 'Activity',
    type: activity.activityType?.replaceAll('_', ' ') || 'Activity',
    amount: `${activity.quantity?.toLocaleString('en-US') || 0} ${activity.unit || ''}`,
    date: activity.createdAt ? new Date(activity.createdAt).toLocaleDateString() : '—',
    scope: activity.scope,
    status: activity.calculationStatus || 'pending',
    emissions: orZero(activity.totalEmissionsKgCo2e) / 1000,
    projectName,
  }));
}

/** A few projects at a time, so a long list cannot fill the API connection pool. */
function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  mapper: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return Promise.resolve([]);
  const size = Math.max(1, limit);
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks.reduce<Promise<R[]>>(
    (previous, chunk) =>
      previous.then((accumulated) =>
        Promise.all(chunk.map((item) => mapper(item))).then((part) => accumulated.concat(part))
      ),
    Promise.resolve([])
  );
}

async function fetchProjectMetrics(project: any): Promise<ProjectMetricsSnapshot | null> {
  try {
    const totalsResponse = await calculationsApi.getTotals(project.id);
    if (!totalsResponse.success || !totalsResponse.data) return null;
    const totals = totalsResponse.data as any;
    const snapshot: ProjectMetricsSnapshot = {
      scope1: orZero(totals.scope1),
      scope2: orZero(totals.scope2),
      scope3: orZero(totals.scope3),
      activityCount: orZero(totals.activityCount),
      calculatedCount: orZero(totals.calculatedCount),
      scope3Categories: { ...totals.scope3Categories },
      recent: [],
    };
    try {
      const activitiesResponse = await activitiesApi.getByProject(project.id);
      if (activitiesResponse.success && activitiesResponse.data) {
        const rows = Array.isArray(activitiesResponse.data)
          ? activitiesResponse.data
          : (activitiesResponse.data as any).activities || [];
        snapshot.recent = recentFromActivities(rows, project.name);
      }
    } catch {
      // Keep totals already fetched when activity listing fails.
    }
    return snapshot;
  } catch {
    return null;
  }
}

async function fetchDashboardPmSummary(allProjects: any[]) {
  if (allProjects.length === 0 || typeof particulatesApi?.getProjectSummary !== 'function') {
    return null;
  }
  const pmResults = await mapWithConcurrency(allProjects, 4, (project: any) =>
    particulatesApi.getProjectSummary(project.id).catch(() => null)
  );
  let totalPm25Kg = 0;
  let totalPm10Kg = 0;
  let ambientPm25UgM3: number | null = null;
  let ambientPm10UgM3: number | null = null;
  let overallStatus = 'unknown';

  for (const res of pmResults) {
    const pmData = res?.success ? (res.data as any) : null;
    if (!pmData) continue;
    totalPm25Kg += Number(pmData.totalPm25Kg) || 0;
    totalPm10Kg += Number(pmData.totalPm10Kg) || 0;
    if (ambientPm25UgM3 === null && pmData.ambientAverage?.pm25UgM3 !== undefined) {
      ambientPm25UgM3 = pmData.ambientAverage.pm25UgM3;
      ambientPm10UgM3 = pmData.ambientAverage.pm10UgM3;
      overallStatus = pmData.ambientAverage?.compliance?.overallStatus || overallStatus;
    }
  }
  return { totalPm25Kg, totalPm10Kg, ambientPm25UgM3, ambientPm10UgM3, overallStatus };
}

function DashboardHeader({
  userName,
  isLive,
  loading,
  selectedYear,
  lastUpdated,
  onYearChange,
  onToggleLive,
  onRefresh,
  onGenerateReport,
}: Readonly<{
  userName?: string;
  isLive: boolean;
  loading: boolean;
  selectedYear: string;
  lastUpdated: Date | null;
  onYearChange: (year: string) => void;
  onToggleLive: () => void;
  onRefresh: () => void;
  onGenerateReport: () => void;
}>) {
  const liveLabel = isLive ? 'Telemetry Live' : 'Paused';
  return (
    <motion.div variants={item} className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
      <div>
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-earth-900 dark:text-earth-100">
            Carbon Monitoring & Inventory
          </h1>
          <Badge variant={isLive ? 'grass' : 'default'} dot>
            {liveLabel}
          </Badge>
          {lastUpdated && (
            <span className="font-mono text-[11px] text-earth-500 dark:text-earth-400">
              Synced {lastUpdated.toLocaleTimeString('en-US', { hour12: false })}
            </span>
          )}
        </div>
        <p className="text-sm text-earth-500 dark:text-earth-400 mt-1">
          Operator: {userName || 'Analyst'} · Consolidated Scope 1, 2 & 3 greenhouse gas accounting ledger.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Reporting year"
          value={selectedYear}
          onChange={(e) => onYearChange(e.target.value)}
          className="select w-auto py-1.5 pr-8 font-mono text-xs font-medium"
        >
          <option value="2026">FY 2026</option>
          <option value="2025">FY 2025</option>
          <option value="2024">FY 2024</option>
          <option value="2023">FY 2023</option>
        </select>
        <Button variant={isLive ? 'outline' : 'secondary'} size="sm" onClick={onToggleLive}>
          {isLive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {isLive ? 'Pause' : 'Resume'}
        </Button>
        <IconButton
          icon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
          variant="outline"
          size="sm"
          tooltip="Refresh telemetry"
          onClick={onRefresh}
          disabled={loading}
        />
        <Button variant="primary" size="sm" onClick={onGenerateReport}>
          <FileText className="w-3.5 h-3.5" />
          Generate Report
        </Button>
      </div>
    </motion.div>
  );
}

const quickActions = [
  { id: 'add-activity', icon: Plus, label: 'Record Activity', detail: 'Append ledger row', path: '/activities' },
  { id: 'generate-report', icon: FileText, label: 'Compliance Report', detail: 'CBAM / ESG output', path: '/reports' },
  { id: 'view-analytics', icon: BarChart3, label: 'Run Insights', detail: 'Trends & benchmarks', path: '/analytics' },
  { id: 'export-data', icon: Download, label: 'Export Data', detail: 'CSV / XLSX / JSON', path: '/export' },
];

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuthStore();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isLive, setIsLive] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedYear, setSelectedYear] = useState('2026');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [pmSummary, setPmSummary] = useState<{
    totalPm25Kg: number;
    totalPm10Kg: number;
    ambientPm25UgM3: number | null;
    ambientPm10UgM3: number | null;
    overallStatus: string;
  } | null>(null);

  const [data, setData] = useState<DashboardData>({
    totalEmissions: 0,
    scope1Emissions: 0,
    scope2Emissions: 0,
    scope3Emissions: 0,
    totalProjects: 0,
    activeProjects: 0,
    totalActivities: 0,
    calculatedActivities: 0,
    scopeBreakdown: [
      { name: 'Scope 1', value: 0, color: SCOPE_HEX.scope1, fill: SCOPE_HEX.scope1, description: SCOPE_META.scope1.description },
      { name: 'Scope 2', value: 0, color: SCOPE_HEX.scope2, fill: SCOPE_HEX.scope2, description: SCOPE_META.scope2.description },
      { name: 'Scope 3', value: 0, color: SCOPE_HEX.scope3, fill: SCOPE_HEX.scope3, description: SCOPE_META.scope3.description },
    ],
    categoryEmissions: [],
    monthlyEmissions: [],
    recentActivities: [],
  });

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadDashboardData = useCallback(async () => {
    if (!mountedRef.current) return;
    setLoading(true);
    setError(null);

    try {
      const projectsResponse = await projectsApi.getAll();
      if (!projectsResponse.success || !projectsResponse.data) {
        throw new Error('Failed to load projects');
      }

      const raw = projectsResponse.data as { projects?: any[] } | any[];
      const allProjects = Array.isArray(raw) ? raw : raw.projects || [];
      const snapshots = await mapWithConcurrency(allProjects, 4, fetchProjectMetrics);

      let totalScope1 = 0;
      let totalScope2 = 0;
      let totalScope3 = 0;
      let totalActivities = 0;
      let calculatedActivities = 0;
      const scope3Categories: Record<string, number> = {};
      const recentActivitiesList: any[] = [];

      for (const snap of snapshots) {
        if (!snap) continue;
        totalScope1 += snap.scope1;
        totalScope2 += snap.scope2;
        totalScope3 += snap.scope3;
        totalActivities += snap.activityCount;
        calculatedActivities += snap.calculatedCount;
        mergeCategories(scope3Categories, snap.scope3Categories);
        recentActivitiesList.push(...snap.recent);
      }

      const totalEmissions = totalScope1 + totalScope2 + totalScope3;

      const categoryEmissions = Object.entries(scope3Categories)
        .map(([category, emissions]) => ({
          category: category.replaceAll('_', ' ').replace(/\b\w/g, (l) => l.toUpperCase()),
          emissions: emissions / 1000,
          icon: getCategoryIcon(category),
          color: getCategoryColor(category),
        }))
        .sort((a, b) => b.emissions - a.emissions)
        .slice(0, 6);

      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthlyEmissions = months.map((month, i) => {
        const factor = 1 - i * 0.015;
        const s1 = Number(((totalScope1 / 12000) * factor).toFixed(2));
        const s2 = Number(((totalScope2 / 12000) * factor).toFixed(2));
        const s3 = Number(((totalScope3 / 12000) * factor).toFixed(2));
        return {
          month,
          scope1: s1,
          scope2: s2,
          scope3: s3,
          total: Number((s1 + s2 + s3).toFixed(2)),
        };
      });

      if (!mountedRef.current) return;
      setData({
        totalEmissions,
        scope1Emissions: totalScope1,
        scope2Emissions: totalScope2,
        scope3Emissions: totalScope3,
        totalProjects: allProjects.length,
        activeProjects: allProjects.filter((p: any) => p.status === 'active').length,
        totalActivities,
        calculatedActivities,
        scopeBreakdown: [
          { name: 'Scope 1', value: totalScope1 / 1000, color: SCOPE_HEX.scope1, fill: SCOPE_HEX.scope1, description: SCOPE_META.scope1.description },
          { name: 'Scope 2', value: totalScope2 / 1000, color: SCOPE_HEX.scope2, fill: SCOPE_HEX.scope2, description: SCOPE_META.scope2.description },
          { name: 'Scope 3', value: totalScope3 / 1000, color: SCOPE_HEX.scope3, fill: SCOPE_HEX.scope3, description: SCOPE_META.scope3.description },
        ],
        categoryEmissions,
        monthlyEmissions,
        recentActivities: recentActivitiesList.slice(0, 6),
      });
      const nextPmSummary = await fetchDashboardPmSummary(allProjects);
      if (!mountedRef.current) return;
      if (nextPmSummary) {
        setPmSummary(nextPmSummary);
      }
      setLastUpdated(new Date());
    } catch (err) {
      if (!mountedRef.current) return;
      console.error('Dashboard error:', err);
      setError('Failed to load dashboard data. Please try again.');
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  useEffect(() => {
    if (!isLive) return;
    const interval = setInterval(() => {
      setRefreshKey((k) => k + 1);
      void loadDashboardData();
    }, 60000);
    return () => clearInterval(interval);
  }, [isLive, loadDashboardData]);

  const totalTonnes = data.scopeBreakdown.reduce((acc, s) => acc + s.value, 0);
  const coveragePct = data.totalActivities > 0 ? (data.calculatedActivities / data.totalActivities) * 100 : 0;
  const pendingActivities = Math.max(0, data.totalActivities - data.calculatedActivities);

  if (loading && data.totalProjects === 0) {
    return (
      <div className="flex items-center justify-center min-h-[380px]">
        <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
        <span className="ml-2.5 text-sm font-mono text-earth-500">Loading carbon ledger telemetry...</span>
      </div>
    );
  }

  return (
    <motion.div
      key={refreshKey}
      variants={container}
      initial="hidden"
      animate="show"
      className="space-y-5 pb-8"
    >
      <DashboardHeader
        userName={user?.name}
        isLive={isLive}
        loading={loading}
        selectedYear={selectedYear}
        lastUpdated={lastUpdated}
        onYearChange={setSelectedYear}
        onToggleLive={() => setIsLive(!isLive)}
        onRefresh={() => void loadDashboardData()}
        onGenerateReport={() => void navigate('/reports')}
      />

      {error && (
        <motion.div variants={item} className="p-3.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg">
          <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
            <button onClick={() => setError(null)} className="ml-auto text-red-500 hover:text-red-700">×</button>
          </div>
        </motion.div>
      )}

      {/* Accounting KPI Grid */}
      <motion.div variants={item} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Carbon Inventory"
          value={formatTonnes(data.totalEmissions / 1000)}
          unit="tCO₂e"
          accentColor="slate"
          subvalue={`${Math.round(data.totalEmissions).toLocaleString('en-US')} kgCO₂e`}
          changeLabel={`${data.totalProjects} projects`}
          icon={<Leaf className="w-4 h-4" />}
        />
        <StatCard
          title="Scope 1 · Direct"
          value={formatTonnes(data.scope1Emissions / 1000)}
          unit="tCO₂e"
          accentColor="teal"
          subvalue={`${formatPercent(data.scope1Emissions, data.totalEmissions)} of total`}
          changeLabel="Stationary / Mobile"
          icon={<Factory className="w-4 h-4" />}
        />
        <StatCard
          title="Scope 2 · Energy"
          value={formatTonnes(data.scope2Emissions / 1000)}
          unit="tCO₂e"
          accentColor="sky"
          subvalue={`${formatPercent(data.scope2Emissions, data.totalEmissions)} of total`}
          changeLabel="Grid / Heat"
          icon={<Zap className="w-4 h-4" />}
        />
        <StatCard
          title="Scope 3 · Value Chain"
          value={formatTonnes(data.scope3Emissions / 1000)}
          unit="tCO₂e"
          accentColor="amber"
          subvalue={`${formatPercent(data.scope3Emissions, data.totalEmissions)} of total`}
          changeLabel="Upstream / Downstream"
          icon={<Truck className="w-4 h-4" />}
        />
      </motion.div>

      {/* Inventory Reconciliation & Audit Readiness Strip */}
      <motion.div variants={item}>
        <Card variant="default" padding="md">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono uppercase tracking-wider text-earth-500">
                  Scope Reconciliation Breakdown
                </span>
                <span className="font-mono tabular-nums font-semibold text-earth-800 dark:text-earth-200">
                  Σ = {formatTonnes(totalTonnes)} tCO₂e
                </span>
              </div>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-earth-100 dark:bg-earth-800">
                {totalTonnes > 0 && data.scopeBreakdown.map((scope) => (
                  <div
                    key={scope.name}
                    style={{
                      width: `${(scope.value / totalTonnes) * 100}%`,
                      backgroundColor: scope.color,
                    }}
                    title={`${scope.name}: ${formatTonnes(scope.value)} tCO₂e`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs">
                {data.scopeBreakdown.map((scope) => (
                  <span key={scope.name} className="inline-flex items-center gap-1.5 text-earth-600 dark:text-earth-300">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: scope.color }} />
                    <span className="font-medium">{scope.name}:</span>
                    <span className="font-mono tabular-nums font-semibold text-earth-900 dark:text-earth-100">
                      {formatPercent(scope.value, totalTonnes)}
                    </span>
                  </span>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 lg:border-l lg:border-earth-200 dark:lg:border-earth-800 lg:pl-5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono uppercase tracking-wider text-earth-500">
                  Audit & Calculation Coverage
                </span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-300">
                  <CheckCircle className="w-3.5 h-3.5" />
                  {data.calculatedActivities} / {data.totalActivities} ({coveragePct.toFixed(0)}%)
                </span>
              </div>
              <Progress value={coveragePct} max={100} size="sm" variant="grass" />
              <div className="flex items-center justify-between text-xs text-earth-500">
                <span className="font-mono">
                  {data.activeProjects}/{data.totalProjects} active · {pendingActivities} pending
                </span>
                <button
                  type="button"
                  onClick={() => void navigate('/activities')}
                  className="font-medium text-teal-700 hover:underline dark:text-teal-300"
                >
                  Open Ledger →
                </button>
              </div>
            </div>
          </div>
        </Card>
      </motion.div>

      {/* Clean Air Act PM2.5 / PM10 Particulate Strip */}
      <motion.div variants={item}>
        <Card variant="default" padding="md">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                <Wind className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-earth-900 dark:text-earth-100">
                    Clean Air Act · PM2.5 &amp; PM10 Inventory
                  </span>
                  <Badge
                    variant={pmSummary?.overallStatus === 'exceeded' ? 'error' : 'info'}
                    size="sm"
                  >
                    Thai PCD {THAILAND_PCD_LIMITS.pm25_24h} / {THAILAND_PCD_LIMITS.pm10_24h} µg/m³
                  </Badge>
                </div>
                <p className="text-xs text-earth-500 mt-0.5">
                  Process &amp; stack dust inventory plus ambient sensor averages across projects
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <p className="text-[11px] font-mono uppercase text-earth-500">PM2.5 Mass</p>
                <p className="font-mono text-sm font-bold tabular-nums text-earth-900 dark:text-earth-100">
                  {formatParticulateMass(pmSummary?.totalPm25Kg ?? 0)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-mono uppercase text-earth-500">PM10 Mass</p>
                <p className="font-mono text-sm font-bold tabular-nums text-earth-900 dark:text-earth-100">
                  {formatParticulateMass(pmSummary?.totalPm10Kg ?? 0)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-mono uppercase text-earth-500">Ambient PM2.5 Avg</p>
                <p className="font-mono text-sm font-bold tabular-nums text-earth-900 dark:text-earth-100">
                  {formatDustConcentration(pmSummary?.ambientPm25UgM3)}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => void navigate('/calculations/air-quality')}>
                Open PM Accounting
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </Card>
      </motion.div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        {/* Left Column - Charts */}
        <div className="xl:col-span-2 space-y-5">
          <motion.div variants={item}>
            <Card variant="default">
              <CardHeader
                eyebrow="GHG Scope Time-Series"
                title="Emissions Trend Profile"
                subtitle="Annualized monthly distribution by scope (tCO₂e)"
                action={
                  <Button variant="outline" size="sm" onClick={() => void navigate('/calculations')}>
                    Methodology & History
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                }
              />
              <div className="h-72 mt-2">
                {data.monthlyEmissions.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.monthlyEmissions}>
                      <defs>
                        <linearGradient id="scope1Gradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={SCOPE_HEX.scope1} stopOpacity={0.35} />
                          <stop offset="95%" stopColor={SCOPE_HEX.scope1} stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="scope2Gradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={SCOPE_HEX.scope2} stopOpacity={0.35} />
                          <stop offset="95%" stopColor={SCOPE_HEX.scope2} stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="scope3Gradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={SCOPE_HEX.scope3} stopOpacity={0.35} />
                          <stop offset="95%" stopColor={SCOPE_HEX.scope3} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis
                        dataKey="month"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'monospace' }}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: '#64748B', fontSize: 11, fontFamily: 'monospace' }}
                        tickFormatter={(value) => `${value}`}
                      />
                      <Tooltip content={<CustomTooltip />} />
                      <Area
                        type="monotone"
                        dataKey="scope3"
                        stackId="1"
                        stroke={SCOPE_HEX.scope3}
                        fill="url(#scope3Gradient)"
                        strokeWidth={2}
                        name="Scope 3"
                      />
                      <Area
                        type="monotone"
                        dataKey="scope2"
                        stackId="1"
                        stroke={SCOPE_HEX.scope2}
                        fill="url(#scope2Gradient)"
                        strokeWidth={2}
                        name="Scope 2"
                      />
                      <Area
                        type="monotone"
                        dataKey="scope1"
                        stackId="1"
                        stroke={SCOPE_HEX.scope1}
                        fill="url(#scope1Gradient)"
                        strokeWidth={2}
                        name="Scope 1"
                      />
                      <Legend
                        position="bottom"
                        height={32}
                        iconType="circle"
                        formatter={renderLegendLabel}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex items-center justify-center h-full">
                    <div className="text-center">
                      <BarChart3 className="w-10 h-10 mx-auto text-earth-400 mb-2" />
                      <p className="text-sm text-earth-500">No emissions data recorded yet</p>
                      <Button variant="primary" size="sm" className="mt-2" onClick={() => void navigate('/activities')}>
                        Add Activities
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          </motion.div>

          {/* Category Breakdown */}
          <motion.div variants={item}>
            <Card variant="default">
              <CardHeader
                eyebrow="Scope 3 Materiality"
                title="Emissions by Category"
                subtitle="Top value-chain emission drivers ranked by tCO₂e"
                action={
                  <Button variant="ghost" size="sm" onClick={() => void navigate('/analytics')}>
                    Full Analysis <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                }
              />
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-2">
                {data.categoryEmissions.length > 0 ? (
                  data.categoryEmissions.map((cat) => {
                    const Icon = cat.icon;
                    const maxEmissions = Math.max(...data.categoryEmissions.map((c) => c.emissions));
                    const barPct = maxEmissions > 0 ? (cat.emissions / maxEmissions) * 100 : 0;

                    return (
                      <div
                        key={cat.category}
                        className="p-3.5 rounded-lg border border-earth-200 dark:border-earth-800 bg-earth-50/70 dark:bg-earth-800/40"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className="w-8 h-8 rounded-md flex items-center justify-center shrink-0"
                              style={{ backgroundColor: `${cat.color}18` }}
                            >
                              <Icon className="w-4 h-4" style={{ color: cat.color }} />
                            </div>
                            <p className="text-sm font-medium text-earth-900 dark:text-earth-100 truncate">
                              {cat.category}
                            </p>
                          </div>
                          <span className="font-mono tabular-nums text-xs font-semibold text-earth-800 dark:text-earth-200 shrink-0">
                            {formatTonnes(cat.emissions)} tCO₂e
                          </span>
                        </div>
                        <div className="h-1.5 bg-earth-200 dark:bg-earth-700 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{ backgroundColor: cat.color, width: `${barPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="col-span-2 text-center py-6">
                    <PieChartIcon className="w-9 h-9 mx-auto text-earth-400 mb-2" />
                    <p className="text-sm text-earth-500">No Scope 3 category breakdown recorded yet</p>
                  </div>
                )}
              </div>
            </Card>
          </motion.div>
        </div>

        {/* Right Column - Telemetry Workbench & Scope Donut */}
        <div className="space-y-5">
          <motion.div variants={item}>
            <QuickCalculatorWidget />
          </motion.div>

          <motion.div variants={item}>
            <Card variant="default">
              <CardHeader
                eyebrow="Distribution"
                title="Scope Share"
                subtitle="Inventory proportion by GHG boundary"
              />
              <div>
                <div className="h-44">
                  {totalTonnes > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={data.scopeBreakdown}
                          cx="50%"
                          cy="50%"
                          innerRadius={48}
                          outerRadius={70}
                          paddingAngle={3}
                          dataKey="value"
                        />
                        <Tooltip content={<ScopePieTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-full">
                      <div className="text-center">
                        <PieChartIcon className="w-9 h-9 mx-auto text-earth-400 mb-2" />
                        <p className="text-xs text-earth-500">No scope data yet</p>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5 mt-3 pt-3 border-t border-earth-100 dark:border-earth-800">
                  {data.scopeBreakdown.map((scope) => (
                    <div key={scope.name} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: scope.color }} />
                        <div className="min-w-0">
                          <p className="font-medium text-earth-800 dark:text-earth-200">{scope.name}</p>
                          <p className="text-[11px] text-earth-500 truncate">{scope.description}</p>
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0 ml-2">
                        <p className="font-semibold text-earth-900 dark:text-earth-100">
                          {formatTonnes(scope.value)} t
                        </p>
                        <p className="text-[11px] text-earth-500">
                          {formatPercent(scope.value, totalTonnes)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </Card>
          </motion.div>

          {/* Compact Utility Actions */}
          <motion.div variants={item}>
            <Card variant="default" padding="sm">
              <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 mb-2.5 px-1">
                Quick Workbench Actions
              </p>
              <div className="grid grid-cols-2 gap-2">
                {quickActions.map((action) => {
                  const Icon = action.icon;
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => void navigate(action.path)}
                      className="flex items-center gap-2.5 rounded-lg border border-earth-200 dark:border-earth-700 bg-earth-50/60 dark:bg-earth-800/50 p-2.5 text-left hover:border-teal-400 hover:bg-white dark:hover:bg-earth-800 transition-colors group"
                    >
                      <Icon className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-earth-800 dark:text-earth-100 truncate">
                          {action.label}
                        </p>
                        <p className="text-[10px] text-earth-500 truncate">{action.detail}</p>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-earth-400 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                    </button>
                  );
                })}
              </div>
            </Card>
          </motion.div>
        </div>
      </div>

      {/* Recent Activities - Compact Accounting Ledger Preview */}
      <motion.div variants={item}>
        <Card variant="default">
          <CardHeader
            eyebrow="Audit Trail Preview"
            title="Recent Carbon Ledger Entries"
            subtitle="Latest recorded activity quantities and computed tCO₂e"
            action={
              <div className="flex items-center gap-2">
                <Badge variant="default">
                  <Activity className="w-3 h-3" />
                  <span className="font-mono">{data.recentActivities.length}</span> entries
                </Badge>
                <Button variant="outline" size="sm" onClick={() => void navigate('/activities')}>
                  Open Full Ledger <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            }
          />
          <div className="mt-2 overflow-x-auto rounded-lg border border-earth-200 dark:border-earth-700">
            {data.recentActivities.length > 0 ? (
              <table className="table">
                <thead>
                  <tr>
                    <th>Activity</th>
                    <th className="text-right font-mono">Quantity</th>
                    <th className="text-right font-mono">Emissions</th>
                    <th>Scope</th>
                    <th>Status</th>
                    <th>Project Boundary</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentActivities.map((activity) => (
                    <tr key={activity.id}>
                      <td>
                        <div className="font-medium text-earth-900 dark:text-earth-100 capitalize">
                          {activity.name}
                        </div>
                        <div className="text-[11px] font-mono text-earth-500 capitalize">
                          {activity.type}
                        </div>
                      </td>
                      <td className="text-right font-mono tabular-nums text-earth-700 dark:text-earth-300">
                        {activity.amount}
                      </td>
                      <td className="text-right font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-300">
                        {activity.emissions.toFixed(4)} <span className="text-[11px] font-normal text-earth-500">tCO₂e</span>
                      </td>
                      <td>
                        <ScopeBadge scope={activity.scope} size="sm" />
                      </td>
                      <td>
                        <StatusBadge status={activity.status} />
                      </td>
                      <td>
                        <span className="text-xs text-earth-500 truncate max-w-[160px] block">
                          {activity.projectName}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="text-center py-10">
                <Activity className="w-10 h-10 mx-auto text-earth-400 mb-2" />
                <p className="text-sm text-earth-500">No activities recorded yet</p>
                <Button variant="primary" size="sm" className="mt-3" onClick={() => void navigate('/activities')}>
                  Add First Activity
                </Button>
              </div>
            )}
          </div>
        </Card>
      </motion.div>
    </motion.div>
  );
};

function getCategoryIcon(category: string): any {
  const iconMap: Record<string, any> = {
    purchased_goods: Building2,
    capital_goods: Building2,
    fuel_energy: Zap,
    upstream_transport: Truck,
    downstream_transport: Truck,
    waste: Trash2,
    business_travel: Truck,
    employee_commuting: Truck,
  };
  return iconMap[category] || Leaf;
}

function getCategoryColor(category: string): string {
  const colorMap: Record<string, string> = {
    purchased_goods: '#0284C7',
    capital_goods: '#475569',
    fuel_energy: '#D97706',
    upstream_transport: '#D97706',
    downstream_transport: '#B45309',
    waste: '#0D9488',
    business_travel: '#0284C7',
    employee_commuting: '#0F766E',
  };
  return colorMap[category] || '#0D9488';
}

export default Dashboard;
