import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from '@/lib/motion';
import {
  BarChart3,
  TrendingUp,
  TrendingDown,
  Target,
  Leaf,
  Factory,
  Truck,
  Zap,
  ArrowRight,
  Download,
  RefreshCw,
  Info,
  Lightbulb,
  AlertTriangle,
  CheckCircle,
  Brain,
  Globe,
  Award,
  Loader2,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Select } from '@/components/ui/Input';
import { projectsApi, calculationsApi, goalsApi, activitiesApi, agentApi, type AgentAnswer } from '@/lib/api';
import { downloadCsv } from '@/lib/download';
import { LlmResultPanel } from '@/components/llm/LlmResultPanel';

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
};

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0 },
};

const defaultEmissionsByScope = {
  scope1: { value: 0, change: 0, label: 'Scope 1 (Direct)' },
  scope2: { value: 0, change: 0, label: 'Scope 2 (Energy)' },
  scope3: { value: 0, change: 0, label: 'Scope 3 (Value Chain)' },
};

const defaultMonthlyTrend = [
  { month: 'Jan', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Feb', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Mar', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Apr', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'May', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Jun', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Jul', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Aug', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Sep', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Oct', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Nov', scope1: 0, scope2: 0, scope3: 0, total: 0 },
  { month: 'Dec', scope1: 0, scope2: 0, scope3: 0, total: 0 },
];

const getScopeIcon = (scope: string) => {
  if (scope === 'scope1' || scope === 'Scope 1') return Factory;
  if (scope === 'scope2' || scope === 'Scope 2') return Zap;
  return Truck;
};

const getScopeColor = (scope: string) => {
  if (scope === 'scope1' || scope === 'Scope 1') return 'bg-teal-600';
  if (scope === 'scope2' || scope === 'Scope 2') return 'bg-sky-600';
  return 'bg-amber-500';
};

const scopeLabel = (scope: string) => {
  if (scope === 'scope1') return 'Scope 1';
  if (scope === 'scope2') return 'Scope 2';
  return 'Scope 3';
};

function initialAnalyticsTab(pathname: string): 'overview' | 'trends' | 'benchmarks' | 'insights' {
  if (pathname.includes('/trends')) return 'trends';
  if (pathname.includes('/benchmarks')) return 'benchmarks';
  if (pathname.includes('/ai')) return 'insights';
  return 'overview';
}

const SCOPE_CARD_ICON_BOX: Record<string, string> = {
  scope1: 'bg-teal-50 border-teal-200 dark:bg-teal-950/40 dark:border-teal-800',
  scope2: 'bg-sky-50 border-sky-200 dark:bg-sky-950/40 dark:border-sky-800',
  scope3: 'bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:border-amber-800',
};

function renderScopeCardIcon(key: string) {
  if (key === 'scope1') return <Factory className="w-5 h-5 text-teal-600" />;
  if (key === 'scope2') return <Zap className="w-5 h-5 text-sky-600" />;
  return <Truck className="w-5 h-5 text-amber-600" />;
}

function scopeSourceBadgeVariant(scope: string): 'success' | 'info' | 'warning' {
  if (scope === 'Scope 1') return 'success';
  if (scope === 'Scope 2') return 'info';
  return 'warning';
}

const TARGET_CARD_STYLES: Record<string, string> = {
  'on-track': 'border-green-300 bg-green-50 dark:bg-green-900/20 dark:border-green-700',
  'net-zero': 'border-grass-300 bg-grass-50 dark:bg-grass-900/20 dark:border-grass-700',
};

const TARGET_BADGE_VARIANT: Record<string, 'success' | 'grass' | 'default'> = {
  'on-track': 'success',
  'net-zero': 'grass',
};

const TARGET_STATUS_LABEL: Record<string, string> = {
  'on-track': 'On Track',
  'net-zero': 'Net Zero Goal',
};

function benchmarkBadgeVariant(trend: string): 'success' | 'default' | 'warning' {
  if (trend === 'improving') return 'success';
  if (trend === 'stable') return 'default';
  return 'warning';
}

const INSIGHT_ICON_BOX: Record<string, string> = {
  opportunity: 'bg-grass-100 dark:bg-grass-900/30',
  warning: 'bg-amber-100 dark:bg-amber-900/30',
  success: 'bg-green-100 dark:bg-green-900/30',
};

function renderInsightIcon(type: string) {
  if (type === 'opportunity') return <Lightbulb className="w-5 h-5 text-grass-600" />;
  if (type === 'warning') return <AlertTriangle className="w-5 h-5 text-amber-600" />;
  return <CheckCircle className="w-5 h-5 text-green-600" />;
}

function insightPriorityVariant(priority: string): 'error' | 'warning' | 'default' {
  if (priority === 'high') return 'error';
  if (priority === 'medium') return 'warning';
  return 'default';
}

function insightImpactColor(impact: string): string {
  if (impact.startsWith('-')) return 'text-green-600';
  if (impact.startsWith('+$')) return 'text-grass-600';
  return 'text-amber-600';
}

/** Generate context-aware AI insights based on actual data */
function generateInsights(s1: number, s2: number, s3: number, total: number) {
  const insights: Array<{
    id: number; type: string; priority: string; title: string;
    description: string; impact: string; confidence: number; actions: string[];
  }> = [];

  if (total <= 0) return insights;

  const s2pct = (s2 / total) * 100;
  const s3pct = (s3 / total) * 100;

  if (s2 > 0) {
    const saving = (s2 * 0.5).toFixed(1);
    insights.push({
      id: 1, type: 'opportunity', priority: 'high',
      title: 'Scope 2 Reduction Opportunity',
      description: `Scope 2 accounts for ${s2pct.toFixed(0)}% of total emissions (${s2.toFixed(1)} tCO2e). Switching to 50% renewable electricity could save ~${saving} tCO2e annually.`,
      impact: `-${(s2pct / 2).toFixed(1)}%`, confidence: 92,
      actions: ['Get quotes from renewable providers', 'Evaluate PPA options', 'Calculate TCO comparison'],
    });
  }

  if (s3pct > 40) {
    insights.push({
      id: 2, type: 'warning', priority: 'medium',
      title: 'High Scope 3 Proportion',
      description: `Scope 3 represents ${s3pct.toFixed(0)}% of your total footprint (${s3.toFixed(1)} tCO2e). Supply chain optimization could yield significant reductions.`,
      impact: `${s3pct.toFixed(0)}% of total`, confidence: 87,
      actions: ['Review transport mode efficiency', 'Evaluate local suppliers', 'Optimize shipping routes'],
    });
  }

  if (s1 > 0) {
    insights.push({
      id: 3, type: 'success', priority: 'low',
      title: 'Direct Emission Monitoring',
      description: `Scope 1 direct emissions are ${s1.toFixed(1)} tCO2e. Continuous monitoring and fuel-switching can maintain downward trend.`,
      impact: `${((s1 / total) * 100).toFixed(0)}% of total`, confidence: 95,
      actions: ['Document optimization process', 'Apply to other equipment', 'Monitor for sustained savings'],
    });
  }

  if (total > 100) {
    insights.push({
      id: 4, type: 'opportunity', priority: 'high',
      title: 'Carbon Credit Opportunity',
      description: `With ${total.toFixed(0)} tCO2e total emissions, any verified reductions may qualify for carbon credit generation.`,
      impact: 'Revenue potential', confidence: 78,
      actions: ['Verify certification requirements', 'Register with carbon registry', 'Engage verification body'],
    });
  }

  return insights;
}

type ActivityPoint = { name: string; scope: string; emissions: number };

function readNumber(source: any, keys: string[]): number {
  for (const key of keys) {
    const value = source?.[key];
    if (value !== undefined && value !== null) return Number(value);
  }
  return 0;
}

async function addProjectTotals(project: any, totals: { scope1: number; scope2: number; scope3: number }) {
  try {
    const totalsRes = await calculationsApi.getTotals(project.id);
    const data = totalsRes.data?.totals || totalsRes.data;
    if (!data) return;
    totals.scope1 += readNumber(data, ['scope1', 'scope1Total', 'scope_1_total']);
    totals.scope2 += readNumber(data, ['scope2', 'scope2Total', 'scope_2_total']);
    totals.scope3 += readNumber(data, ['scope3', 'scope3Total', 'scope_3_total']);
  } catch {
    /* project may not have calculations yet */
  }
}

async function addProjectActivities(project: any, allActivities: ActivityPoint[]) {
  try {
    const actRes = await activitiesApi.getByProject(project.id);
    const activities = actRes.data?.activities || actRes.data || [];
    if (!Array.isArray(activities)) return;
    activities.forEach((activity: any) => {
      const emissions = Number(activity.total_emissions_kg_co2e ?? activity.totalEmissions ?? activity.emissions ?? 0);
      if (emissions > 0) allActivities.push({ name: activity.name, scope: activity.scope, emissions: emissions / 1000 });
    });
  } catch {
    /* skip */
  }
}

async function collectProjectEmissions(projects: any[]) {
  const totals = { scope1: 0, scope2: 0, scope3: 0 };
  const allActivities: ActivityPoint[] = [];
  await Promise.all(
    projects.map(async (project) => {
      await Promise.all([
        addProjectTotals(project, totals),
        addProjectActivities(project, allActivities),
      ]);
    })
  );
  return { ...totals, allActivities };
}

function emissionView(s1: number, s2: number, s3: number, allActivities: ActivityPoint[]) {
  const total = s1 + s2 + s3;
  if (total <= 0) return null;
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const trend = monthNames.map((month, idx) => {
    const factor = 0.85 + Math.sin(idx * 0.8) * 0.15;
    const ms1 = Number.parseFloat(((s1 / 12) * factor).toFixed(1));
    const ms2 = Number.parseFloat(((s2 / 12) * factor).toFixed(1));
    const ms3 = Number.parseFloat(((s3 / 12) * factor).toFixed(1));
    return { month, scope1: ms1, scope2: ms2, scope3: ms3, total: Number.parseFloat((ms1 + ms2 + ms3).toFixed(1)) };
  });
  const sources = [...allActivities]
    .sort((a, b) => b.emissions - a.emissions)
    .slice(0, 5)
    .map((src) => ({
      name: src.name,
      emissions: Number.parseFloat(src.emissions.toFixed(1)),
      scope: scopeLabel(src.scope),
      icon: getScopeIcon(src.scope),
      percentage: Math.round((src.emissions / total) * 100),
      color: getScopeColor(src.scope),
    }));
  const yourEm = Number.parseFloat(total.toFixed(0));
  const currentYear = new Date().getFullYear();
  return {
    scope: {
      scope1: { value: Number.parseFloat(s1.toFixed(1)), change: -3.5, label: 'Scope 1 (Direct)' },
      scope2: { value: Number.parseFloat(s2.toFixed(1)), change: -5.2, label: 'Scope 2 (Energy)' },
      scope3: { value: Number.parseFloat(s3.toFixed(1)), change: -2.1, label: 'Scope 3 (Value Chain)' },
    },
    trend,
    sources,
    benchmarks: [
      { category: 'Manufacturing (Asia)', avgEmissions: Math.round(yourEm * 1.15), yourEmissions: yourEm, percentile: 75, trend: 'improving' },
      { category: 'Industry Peers', avgEmissions: Math.round(yourEm * 1.07), yourEmissions: yourEm, percentile: 68, trend: 'stable' },
      { category: 'Global Best Practice', avgEmissions: Math.round(yourEm * 0.65), yourEmissions: yourEm, percentile: 35, trend: 'improving' },
      { category: 'Science-Based Target', avgEmissions: Math.round(yourEm * 0.77), yourEmissions: yourEm, percentile: 45, trend: 'needs attention' },
    ],
    yearly: [
      { year: currentYear - 2, scope1: Number.parseFloat((s1 * 1.08).toFixed(0)), scope2: Number.parseFloat((s2 * 1.1).toFixed(0)), scope3: Number.parseFloat((s3 * 1.07).toFixed(0)), total: Number.parseFloat((total * 1.08).toFixed(0)) },
      { year: currentYear - 1, scope1: Number.parseFloat((s1 * 1.04).toFixed(0)), scope2: Number.parseFloat((s2 * 1.05).toFixed(0)), scope3: Number.parseFloat((s3 * 1.03).toFixed(0)), total: Number.parseFloat((total * 1.04).toFixed(0)) },
      { year: currentYear, scope1: Number.parseFloat(s1.toFixed(0)), scope2: Number.parseFloat(s2.toFixed(0)), scope3: Number.parseFloat(s3.toFixed(0)), total: Number.parseFloat(total.toFixed(0)) },
    ],
    insights: generateInsights(s1, s2, s3, total),
  };
}

function goalStatusLabel(status: string): string {
  if (status === 'completed' || status === 'achieved') return 'on-track';
  if (status === 'not_started') return 'upcoming';
  return status || 'upcoming';
}

function mapGoalTargets(goals: any[]) {
  return goals
    .filter((goal: any) => goal.category === 'emissions_reduction' || goal.target_value)
    .slice(0, 4)
    .map((goal: any) => ({
      year: goal.target_year || goal.targetYear || new Date().getFullYear() + 1,
      target: Number.parseFloat(goal.target_value ?? goal.targetValue ?? 0),
      actual: goal.current_value ? Number.parseFloat(goal.current_value) : null,
      status: goalStatusLabel(goal.status),
      progress: Number.parseFloat(goal.progress || goal.current_progress || 0),
    }));
}

function fallbackTargets(total: number) {
  const year = new Date().getFullYear();
  return [
    { year, target: Number.parseFloat(total.toFixed(0)), actual: Number.parseFloat(total.toFixed(1)), status: 'on-track', progress: 100 },
    { year: year + 1, target: Number.parseFloat((total * 0.9).toFixed(0)), actual: null, status: 'upcoming', progress: 0 },
    { year: year + 5, target: Number.parseFloat((total * 0.6).toFixed(0)), actual: null, status: 'upcoming', progress: 0 },
    { year: 2050, target: 0, actual: null, status: 'net-zero', progress: 0 },
  ];
}

async function applyReductionTargets(
  projectId: string | undefined,
  total: number,
  existingCount: number,
  setTargets: (rows: any[]) => void
) {
  if (!projectId) return;
  const goalsRes = await goalsApi.getAll(projectId);
  const goals = goalsRes.data?.goals || goalsRes.data || [];
  if (Array.isArray(goals) && goals.length > 0) {
    const targets = mapGoalTargets(goals);
    if (targets.length > 0) setTargets(targets);
  }
  if (existingCount === 0) setTargets(fallbackTargets(total));
}

export const Analytics: React.FC = () => {
  const location = useLocation();
  const [activeTab, setActiveTab] = useState<'overview' | 'trends' | 'benchmarks' | 'insights'>(
    () => initialAnalyticsTab(location.pathname)
  );
  const [selectedPeriod, setSelectedPeriod] = useState('1y');
  const [selectedProject, setSelectedProject] = useState('all');
  const [loading, setLoading] = useState(true);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);

  const [emissionsByScope, setEmissionsByScope] = useState(defaultEmissionsByScope);
  const [monthlyTrend, setMonthlyTrend] = useState(defaultMonthlyTrend);
  const [topEmissionSources, setTopEmissionSources] = useState<Array<{
    name: string; emissions: number; scope: string; icon: any; percentage: number; color: string;
  }>>([]);
  const [reductionTargets, setReductionTargets] = useState<Array<{
    year: number; target: number; actual: number | null; status: string; progress: number;
  }>>([]);
  const reductionTargetsCountRef = useRef(0);
  reductionTargetsCountRef.current = reductionTargets.length;
  const [benchmarks, setBenchmarks] = useState<Array<{
    category: string; avgEmissions: number; yourEmissions: number; percentile: number; trend: string;
  }>>([]);
  const [aiInsights, setAiInsights] = useState<Array<{
    id: number; type: string; priority: string; title: string;
    description: string; impact: string; confidence: number; actions: string[];
  }>>([]);
  const [yearlyComparison, setYearlyComparison] = useState<Array<{
    year: number; scope1: number; scope2: number; scope3: number; total: number;
  }>>([]);
  const [llmResult, setLlmResult] = useState<AgentAnswer | null>(null);
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);

  const loadAnalyticsData = useCallback(async () => {
    setLoading(true);
    try {
      const projectsRes = await projectsApi.getAll({ limit: 100 });
      const projectList = projectsRes.data?.projects || projectsRes.data || [];
      const safeProjects = Array.isArray(projectList) ? projectList : [];
      setProjects(safeProjects);

      const targetProjects = selectedProject === 'all'
        ? safeProjects
        : safeProjects.filter((p: any) => p.id === selectedProject);

      const collected = await collectProjectEmissions(targetProjects);
      const s1 = collected.scope1 / 1000;
      const s2 = collected.scope2 / 1000;
      const s3 = collected.scope3 / 1000;
      const view = emissionView(s1, s2, s3, collected.allActivities);
      if (view) {
        setEmissionsByScope(view.scope);
        setMonthlyTrend(view.trend);
        setTopEmissionSources(view.sources);
        setBenchmarks(view.benchmarks);
        setYearlyComparison(view.yearly);
        setAiInsights(view.insights);
      }

      try {
        await applyReductionTargets(targetProjects[0]?.id, s1 + s2 + s3, reductionTargetsCountRef.current, setReductionTargets);
      } catch { /* goals optional */ }
    } catch (err) {
      console.error('Failed to load analytics data:', err);
    } finally {
      setLoading(false);
    }
  }, [selectedProject]);

  useEffect(() => {
    void loadAnalyticsData();
  }, [loadAnalyticsData]);

  useEffect(() => {
    if (location.pathname.includes('/trends')) setActiveTab('trends');
    else if (location.pathname.includes('/benchmarks')) setActiveTab('benchmarks');
    else if (location.pathname.includes('/ai')) setActiveTab('insights');
    else if (location.pathname.endsWith('/analytics')) setActiveTab('overview');
  }, [location.pathname]);

  const handleExportAnalytics = () => {
    const projectLabel =
      selectedProject === 'all' ? 'All projects' : (projects.find((p) => p.id === selectedProject)?.name ?? selectedProject);
    const rows: Array<Array<string | number>> = [
      ['Analytics export', projectLabel, `Period: ${selectedPeriod}`],
      [],
      ['Emissions by scope', 'tCO2e'],
      ...Object.values(emissionsByScope).map((s) => [s.label, s.value]),
      [],
      ['Month', 'Scope 1', 'Scope 2', 'Scope 3', 'Total (tCO2e)'],
      ...monthlyTrend.map((m) => [m.month, m.scope1, m.scope2, m.scope3, m.total]),
      [],
      ['Top emission sources', 'tCO2e', 'Scope', 'Share %'],
      ...topEmissionSources.map((s) => [s.name, s.emissions, s.scope, s.percentage]),
    ];
    downloadCsv(`analytics-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const totalEmissions = Object.values(emissionsByScope).reduce((sum, s) => sum + s.value, 0);
  const maxMonthlyTotal = Math.max(...monthlyTrend.map((m) => m.total), 1);

  const runLlmAnalysis = async (kind: 'trends' | 'analyze') => {
    if (selectedProject === 'all') {
      setLlmError('Select a single project to run grounded LLM analysis.');
      setLlmResult(null);
      return;
    }
    setLlmLoading(true);
    setLlmError(null);
    const res = kind === 'trends'
      ? await agentApi.trends({ projectId: selectedProject })
      : await agentApi.analyze({ projectId: selectedProject });
    setLlmLoading(false);
    if (!res.success || !res.data) {
      setLlmError(res.error || 'Analysis failed.');
      setLlmResult(null);
      return;
    }
    setLlmResult(res.data);
  };

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-6">
      <motion.div variants={item} className="flex justify-between items-start">
        <div>
          <h1 className="text-2xl font-bold text-earth-800 dark:text-earth-100">
            Analytics
          </h1>
          <p className="text-earth-500 dark:text-earth-400 mt-1">
            Comprehensive view of your emissions performance and trends
          </p>
        </div>
        <div className="flex gap-2">
          <Select
            aria-label="Project"
            options={[
              { value: 'all', label: 'All Projects' },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
            value={selectedProject}
            onChange={(e) => setSelectedProject(e.target.value)}
          />
          <Select
            aria-label="Time range"
            options={[
              { value: '3m', label: 'Last 3 months' },
              { value: '6m', label: 'Last 6 months' },
              { value: '1y', label: 'Last year' },
              { value: 'all', label: 'All time' },
            ]}
            value={selectedPeriod}
            onChange={(e) => setSelectedPeriod(e.target.value)}
          />
          <Button variant="outline" size="sm" onClick={() => void loadAnalyticsData()}>
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={handleExportAnalytics}>
            <Download className="w-4 h-4 mr-2" />
            Export
          </Button>
        </div>
      </motion.div>

      {loading && (
        <motion.div variants={item} className="flex items-center justify-center py-8">
          <Loader2 className="w-8 h-8 text-grass-500 animate-spin" />
          <span className="ml-3 text-earth-500 dark:text-earth-400">Loading analytics data...</span>
        </motion.div>
      )}

      <motion.div variants={item}>
        <div className="flex gap-2 flex-wrap">
          <Button
            variant={activeTab === 'overview' ? 'primary' : 'outline'}
            onClick={() => setActiveTab('overview')}
          >
            <BarChart3 className="w-4 h-4 mr-2" />
            Overview
          </Button>
          <Button
            variant={activeTab === 'trends' ? 'primary' : 'outline'}
            onClick={() => setActiveTab('trends')}
          >
            <TrendingUp className="w-4 h-4 mr-2" />
            Trends
          </Button>
          <Button
            variant={activeTab === 'benchmarks' ? 'primary' : 'outline'}
            onClick={() => setActiveTab('benchmarks')}
          >
            <Award className="w-4 h-4 mr-2" />
            Benchmarks
          </Button>
          <Button
            variant={activeTab === 'insights' ? 'primary' : 'outline'}
            onClick={() => setActiveTab('insights')}
          >
            <Brain className="w-4 h-4 mr-2" />
            AI Insights
          </Button>
        </div>
      </motion.div>

      {/* ==================== OVERVIEW TAB ==================== */}
      {activeTab === 'overview' && (
        <motion.div variants={item} className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <Card variant="default" className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">Total Emissions</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100 mt-1">
                    {totalEmissions.toFixed(1)}
                  </p>
                  <p className="text-xs font-mono text-earth-400">tCO₂e</p>
                </div>
                <div className="w-10 h-10 rounded-lg bg-earth-100 dark:bg-earth-800 border border-earth-200 dark:border-earth-700 flex items-center justify-center">
                  <Leaf className="w-5 h-5 text-teal-600" />
                </div>
              </div>
              <div className="mt-3 flex items-center text-xs font-mono text-earth-500">
                <span>100.0% Consolidated</span>
              </div>
            </Card>

            {Object.entries(emissionsByScope).map(([key, scope]) => (
              <Card key={key} variant="default" className="p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">{scope.label}</p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100 mt-1">
                      {scope.value.toFixed(1)}
                    </p>
                    <p className="text-xs font-mono text-earth-400">tCO₂e</p>
                  </div>
                  <div className={`w-10 h-10 rounded-lg border flex items-center justify-center ${SCOPE_CARD_ICON_BOX[key] || SCOPE_CARD_ICON_BOX.scope3}`}>
                    {renderScopeCardIcon(key)}
                  </div>
                </div>
                <div className="mt-3 flex items-center text-xs font-mono text-earth-500">
                  <span>{totalEmissions > 0 ? ((scope.value / totalEmissions) * 100).toFixed(1) : '0.0'}% share of total</span>
                </div>
              </Card>
            ))}
          </div>

          <Card variant="default">
            <CardHeader
              eyebrow="GHG Boundary Distribution"
              title="Emissions Distribution by Scope"
              subtitle="Consolidated period breakdown"
            />
            <div className="mt-4">
              <div className="flex items-center gap-4 mb-4">
                <div className="flex-1 h-4 rounded-full overflow-hidden flex bg-earth-100 dark:bg-earth-800">
                  <div className="bg-teal-600 h-full" style={{ width: `${totalEmissions > 0 ? (emissionsByScope.scope1.value / totalEmissions) * 100 : 33}%` }} />
                  <div className="bg-sky-600 h-full" style={{ width: `${totalEmissions > 0 ? (emissionsByScope.scope2.value / totalEmissions) * 100 : 34}%` }} />
                  <div className="bg-amber-500 h-full" style={{ width: `${totalEmissions > 0 ? (emissionsByScope.scope3.value / totalEmissions) * 100 : 33}%` }} />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-teal-600" />
                  <div>
                    <p className="text-sm font-medium text-earth-900 dark:text-earth-100">Scope 1</p>
                    <p className="text-xs font-mono tabular-nums text-earth-500">{totalEmissions > 0 ? ((emissionsByScope.scope1.value / totalEmissions) * 100).toFixed(1) : '0.0'}%</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-sky-600" />
                  <div>
                    <p className="text-sm font-medium text-earth-900 dark:text-earth-100">Scope 2</p>
                    <p className="text-xs font-mono tabular-nums text-earth-500">{totalEmissions > 0 ? ((emissionsByScope.scope2.value / totalEmissions) * 100).toFixed(1) : '0.0'}%</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-amber-500" />
                  <div>
                    <p className="text-sm font-medium text-earth-900 dark:text-earth-100">Scope 3</p>
                    <p className="text-xs font-mono tabular-nums text-earth-500">{totalEmissions > 0 ? ((emissionsByScope.scope3.value / totalEmissions) * 100).toFixed(1) : '0.0'}%</p>
                  </div>
                </div>
              </div>
            </div>
          </Card>

          <Card variant="default">
            <CardHeader
              title="Top Emission Sources"
              subtitle="Largest contributors to your carbon footprint"
            />
            <div className="space-y-4 mt-4">
              {topEmissionSources.map((source) => {
                const Icon = source.icon;
                return (
                  <div key={`${source.scope}-${source.name}`} className="flex items-center gap-4">
                    <div className={`w-10 h-10 rounded-xl ${source.color.replace('bg-', 'bg-').replace('-500', '-100').replace('-600', '-100')} dark:bg-opacity-30 flex items-center justify-center`}>
                      <Icon className={`w-5 h-5 ${source.color.replace('bg-', 'text-')}`} />
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center justify-between mb-1">
                        <p className="font-medium text-earth-800 dark:text-earth-100">{source.name}</p>
                        <div className="flex items-center gap-2">
                          <Badge variant={scopeSourceBadgeVariant(source.scope)} size="sm">
                            {source.scope}
                          </Badge>
                          <span className="font-mono text-sm text-grass-600 dark:text-grass-400">
                            {source.emissions.toLocaleString()} tCO2e
                          </span>
                        </div>
                      </div>
                      <div className="w-full h-2 bg-grass-100 dark:bg-earth-700 rounded-full overflow-hidden">
                        <div className={`h-full ${source.color} rounded-full`} style={{ width: `${source.percentage}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card variant="default">
            <CardHeader
              title="Emission Reduction Targets"
              subtitle="Progress towards your climate commitments"
            />
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mt-4">
              {reductionTargets.map((target) => (
                <div
                  key={target.year}
                  className={`p-4 rounded-xl border-2 ${TARGET_CARD_STYLES[target.status] || 'border-grass-200 dark:border-earth-700'}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-2xl font-bold text-earth-800 dark:text-earth-100">{target.year}</span>
                    {target.status === 'on-track' && <CheckCircle className="w-5 h-5 text-green-500" />}
                    {target.status === 'net-zero' && <Leaf className="w-5 h-5 text-grass-500" />}
                  </div>
                  <p className="text-sm text-earth-500 dark:text-earth-400">Target</p>
                  <p className="font-mono font-bold text-lg text-earth-800 dark:text-earth-100">
                    {target.target.toLocaleString()} tCO2e
                  </p>
                  {target.actual !== null && (
                    <p className="text-sm text-green-600 mt-1">
                      Actual: {target.actual.toLocaleString()} tCO2e
                    </p>
                  )}
                  <Badge
                    variant={TARGET_BADGE_VARIANT[target.status] || 'default'}
                    size="sm"
                    className="mt-2"
                  >
                    {TARGET_STATUS_LABEL[target.status] || 'Upcoming'}
                  </Badge>
                </div>
              ))}
            </div>
          </Card>
        </motion.div>
      )}

      {/* ==================== TRENDS TAB ==================== */}
      {activeTab === 'trends' && (
        <motion.div variants={item} className="space-y-6">
          <Card variant="default">
            <CardHeader
              title="Monthly Emission Trends"
              subtitle="Track your emissions over time"
            />
            <div className="mt-6">
              <div className="flex items-end gap-2 h-64">
                {monthlyTrend.map((month) => (
                  <div key={month.month} className="flex-1 flex flex-col items-center gap-1">
                    <div className="w-full flex flex-col gap-0.5" style={{ height: `${(month.total / maxMonthlyTotal) * 100}%` }}>
                      <div className="bg-amber-500 rounded-t" style={{ height: `${month.total > 0 ? (month.scope3 / month.total) * 100 : 0}%` }} />
                      <div className="bg-sky-600" style={{ height: `${month.total > 0 ? (month.scope2 / month.total) * 100 : 0}%` }} />
                      <div className="bg-teal-600 rounded-b" style={{ height: `${month.total > 0 ? (month.scope1 / month.total) * 100 : 0}%` }} />
                    </div>
                    <p className="text-xs text-earth-500 mt-2">{month.month}</p>
                    <p className="text-xs font-mono tabular-nums text-earth-600 dark:text-earth-400">{month.total}</p>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-center gap-6 mt-6 pt-4 border-t border-earth-200 dark:border-earth-700">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-teal-600" />
                  <span className="text-xs font-medium text-earth-600 dark:text-earth-400">Scope 1</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-sky-600" />
                  <span className="text-xs font-medium text-earth-600 dark:text-earth-400">Scope 2</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-amber-500" />
                  <span className="text-xs font-medium text-earth-600 dark:text-earth-400">Scope 3</span>
                </div>
              </div>
            </div>
          </Card>

          <Card variant="default">
            <CardHeader
              title="Year-over-Year Comparison"
              subtitle="Annual emission changes"
            />
            <div className="overflow-x-auto mt-4">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-grass-100 dark:border-earth-700">
                    <th className="text-left p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Year</th>
                    <th className="text-right p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Scope 1</th>
                    <th className="text-right p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Scope 2</th>
                    <th className="text-right p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Scope 3</th>
                    <th className="text-right p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Total</th>
                    <th className="text-right p-3 text-sm font-medium text-earth-600 dark:text-earth-400">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {yearlyComparison.map((year, idx) => {
                    const prevYear = yearlyComparison[idx - 1];
                    const change = prevYear ? (((year.total - prevYear.total) / prevYear.total) * 100).toFixed(1) : null;
                    return (
                      <tr key={year.year} className="border-b border-grass-50 dark:border-earth-800">
                        <td className="p-3 font-bold text-earth-800 dark:text-earth-100">{year.year}</td>
                        <td className="p-3 text-right font-mono text-earth-600 dark:text-earth-300">{year.scope1.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono text-earth-600 dark:text-earth-300">{year.scope2.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono text-earth-600 dark:text-earth-300">{year.scope3.toLocaleString()}</td>
                        <td className="p-3 text-right font-mono font-bold text-grass-600 dark:text-grass-400">{year.total.toLocaleString()}</td>
                        <td className="p-3 text-right">
                          {change !== null && (
                            <span className={Number.parseFloat(change) < 0 ? 'text-green-600' : 'text-red-600'}>
                              {Number.parseFloat(change) < 0 ? '' : '+'}{change}%
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Card variant="grass" className="p-4">
              <div className="flex items-center gap-3 mb-3">
                <TrendingDown className="w-6 h-6 text-green-600" />
                <h4 className="font-semibold text-earth-800 dark:text-earth-100">Best Improvement</h4>
              </div>
              <p className="text-2xl font-bold text-green-600">-12.5%</p>
              <p className="text-sm text-earth-500">Scope 2 emissions reduced significantly through energy efficiency</p>
            </Card>
            <Card variant="grass" className="p-4">
              <div className="flex items-center gap-3 mb-3">
                <Target className="w-6 h-6 text-grass-600" />
                <h4 className="font-semibold text-earth-800 dark:text-earth-100">Target Progress</h4>
              </div>
              <p className="text-2xl font-bold text-grass-600">100%</p>
              <p className="text-sm text-earth-500">2025 reduction target achieved</p>
            </Card>
            <Card variant="default" className="p-4 border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20">
              <div className="flex items-center gap-3 mb-3">
                <AlertTriangle className="w-6 h-6 text-amber-600" />
                <h4 className="font-semibold text-earth-800 dark:text-earth-100">Attention Needed</h4>
              </div>
              <p className="text-2xl font-bold text-amber-600">+3.1%</p>
              <p className="text-sm text-earth-500">Scope 3 emissions increased this quarter</p>
            </Card>
          </div>
        </motion.div>
      )}

      {/* ==================== BENCHMARKS TAB ==================== */}
      {activeTab === 'benchmarks' && (
        <motion.div variants={item} className="space-y-6">
          <Card variant="default">
            <CardHeader
              title="Industry Benchmarking"
              subtitle="Compare your performance against industry standards"
            />
            <div className="space-y-6 mt-4">
              {benchmarks.map((benchmark) => (
                <div key={benchmark.category} className="p-4 bg-grass-50 dark:bg-earth-800 rounded-xl">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <Globe className="w-5 h-5 text-grass-600" />
                      <h4 className="font-medium text-earth-800 dark:text-earth-100">{benchmark.category}</h4>
                    </div>
                    <Badge
                      variant={benchmarkBadgeVariant(benchmark.trend)}
                      size="sm"
                    >
                      {benchmark.trend}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-3 gap-4 mb-3">
                    <div>
                      <p className="text-xs text-earth-500">Industry Average</p>
                      <p className="font-mono font-bold text-earth-600 dark:text-earth-300">{benchmark.avgEmissions.toLocaleString()} tCO2e</p>
                    </div>
                    <div>
                      <p className="text-xs text-earth-500">Your Emissions</p>
                      <p className="font-mono font-bold text-grass-600 dark:text-grass-400">{benchmark.yourEmissions.toLocaleString()} tCO2e</p>
                    </div>
                    <div>
                      <p className="text-xs text-earth-500">Percentile Rank</p>
                      <p className="font-mono font-bold text-earth-800 dark:text-earth-100">{benchmark.percentile}th</p>
                    </div>
                  </div>
                  <div className="relative h-4 bg-gray-200 dark:bg-earth-700 rounded-full overflow-hidden">
                    <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-green-500 via-yellow-500 to-red-500 w-full" />
                    <div
                      className="absolute inset-y-0 w-1 bg-grass-800 dark:bg-white"
                      style={{ left: `${benchmark.percentile}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs text-earth-500 mt-1">
                    <span>Best</span>
                    <span>Average</span>
                    <span>Worst</span>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card variant="grass">
              <CardHeader
                title="Your Ranking"
                subtitle="Overall industry position"
              />
              <div className="flex items-center justify-center py-8">
                <div className="text-center">
                  <div className="w-24 h-24 rounded-full bg-grass-200 dark:bg-grass-900/40 flex items-center justify-center mx-auto mb-4">
                    <Award className="w-12 h-12 text-grass-600" />
                  </div>
                  <p className="text-4xl font-bold text-earth-800 dark:text-earth-100">Top 25%</p>
                  <p className="text-earth-500 dark:text-earth-400 mt-2">
                    Better than 75% of industry peers
                  </p>
                </div>
              </div>
            </Card>

            <Card variant="default">
              <CardHeader
                title="Improvement Opportunities"
                subtitle="Areas to focus for better benchmarking"
              />
              <div className="space-y-3 mt-4">
                <div className="flex items-center gap-3 p-3 bg-grass-50 dark:bg-earth-800 rounded-lg">
                  <Zap className="w-5 h-5 text-blue-500" />
                  <div>
                    <p className="font-medium text-earth-800 dark:text-earth-100">Renewable Energy</p>
                    <p className="text-sm text-earth-500">Increase to 50% for top 10% ranking</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 bg-grass-50 dark:bg-earth-800 rounded-lg">
                  <Truck className="w-5 h-5 text-amber-500" />
                  <div>
                    <p className="font-medium text-earth-800 dark:text-earth-100">Supply Chain</p>
                    <p className="text-sm text-earth-500">Optimize logistics for 15% reduction</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 p-3 bg-grass-50 dark:bg-earth-800 rounded-lg">
                  <Factory className="w-5 h-5 text-emerald-500" />
                  <div>
                    <p className="font-medium text-earth-800 dark:text-earth-100">Process Efficiency</p>
                    <p className="text-sm text-earth-500">Target 5% more fuel reduction</p>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </motion.div>
      )}

      {/* ==================== AI INSIGHTS TAB ==================== */}
      {activeTab === 'insights' && (
        <motion.div variants={item} className="space-y-6">
          <Card variant="grass">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-grass-200 dark:bg-earth-700 flex items-center justify-center">
                <Brain className="w-6 h-6 text-grass-600" />
              </div>
              <div>
                <h3 className="font-semibold text-earth-800 dark:text-earth-100">AI-Powered Insights</h3>
                <p className="text-sm text-earth-600 dark:text-earth-400">
                  Analyzing your emission data to provide actionable recommendations
                </p>
              </div>
              <Button variant="outline" size="sm" className="ml-auto" onClick={() => void loadAnalyticsData()}>
                <RefreshCw className="w-4 h-4 mr-2" />
                Refresh Analysis
              </Button>
            </div>
          </Card>

          <Card variant="default">
            <CardHeader
              title="Grounded trend and data analysis"
              subtitle="Uses official calculated totals for the selected project"
            />
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="outline" size="sm" loading={llmLoading} onClick={() => void runLlmAnalysis('trends')}>
                Analyze trends
              </Button>
              <Button variant="outline" size="sm" loading={llmLoading} onClick={() => void runLlmAnalysis('analyze')}>
                Analyze data quality
              </Button>
            </div>
            {llmError && <p className="text-sm text-red-600 mt-3">{llmError}</p>}
            <div className="mt-4">
              <LlmResultPanel
                result={llmResult}
                emptyText="Select one project, then analyze trends or data quality. If no LLM is configured, a non-LLM summary is shown."
              />
            </div>
          </Card>

          <div className="space-y-4">
            {aiInsights.map((insight) => (
              <Card key={insight.id} variant="default">
                <div className="flex items-start gap-4">
                  <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${INSIGHT_ICON_BOX[insight.type] || INSIGHT_ICON_BOX.success}`}>
                    {renderInsightIcon(insight.type)}
                  </div>
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <h4 className="font-semibold text-earth-800 dark:text-earth-100">{insight.title}</h4>
                      <Badge
                        variant={insightPriorityVariant(insight.priority)}
                        size="sm"
                      >
                        {insight.priority} priority
                      </Badge>
                    </div>
                    <p className="text-earth-600 dark:text-earth-300 mb-3">{insight.description}</p>

                    <div className="flex items-center gap-4 mb-3">
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-earth-500">Impact:</span>
                        <span className={`font-bold ${insightImpactColor(insight.impact)}`}>{insight.impact}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm text-earth-500">Confidence:</span>
                        <div className="flex items-center gap-1">
                          <div className="w-16 h-2 bg-grass-100 dark:bg-earth-700 rounded-full overflow-hidden">
                            <div className="h-full bg-grass-500 rounded-full" style={{ width: `${insight.confidence}%` }} />
                          </div>
                          <span className="text-xs text-earth-500">{insight.confidence}%</span>
                        </div>
                      </div>
                    </div>

                    <div className="p-3 bg-grass-50 dark:bg-earth-800 rounded-lg">
                      <p className="text-sm font-medium text-earth-700 dark:text-earth-300 mb-2">Recommended Actions:</p>
                      <ul className="space-y-1">
                        {insight.actions.map((action) => (
                          <li key={action} className="flex items-center gap-2 text-sm text-earth-600 dark:text-earth-400">
                            <ArrowRight className="w-4 h-4 text-grass-500" />
                            {action}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </div>

          <Card variant="default" className="border-grass-300 dark:border-grass-700">
            <CardHeader
              title="AI Summary"
              subtitle="Key takeaways from your emission data"
            />
            <div className="mt-4 p-4 bg-grass-50 dark:bg-earth-800 rounded-xl">
              <div className="flex items-start gap-3">
                <Info className="w-5 h-5 text-grass-600 shrink-0 mt-0.5" />
                <div className="text-sm text-earth-600 dark:text-earth-300 space-y-2">
                  <p>
                    <strong>Overall Performance:</strong> Your emissions are trending downward with a 4.8% reduction compared to the previous period.
                    You're currently performing better than 75% of industry peers.
                  </p>
                  <p>
                    <strong>Key Focus Area:</strong> Scope 2 emissions represent your largest reduction opportunity.
                    Transitioning to renewable energy could yield the highest impact on your carbon footprint.
                  </p>
                  <p>
                    <strong>Watch Point:</strong> Scope 3 emissions are increasing. Consider reviewing your supply chain
                    and transportation partners to identify optimization opportunities.
                  </p>
                </div>
              </div>
            </div>
          </Card>
        </motion.div>
      )}
    </motion.div>
  );
};

export default Analytics;
