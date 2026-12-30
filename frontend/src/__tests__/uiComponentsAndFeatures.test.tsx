import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Badge, StatusBadge, ScopeBadge, TierBadge } from '@/components/ui/Badge';
import { Button, IconButton } from '@/components/ui/Button';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { Input, Select, Textarea, Checkbox, Toggle } from '@/components/ui/Input';
import { Progress, CircularProgress, Spinner, Skeleton } from '@/components/ui/Progress';
import {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
  TableEmpty,
} from '@/components/ui/Table';
import { Tabs, TabsList, TabsTrigger, TabsContent, TabWithBadge } from '@/components/ui/Tabs';
import {
  EmissionCalculator,
  QuickCalculatorWidget,
  ScopeSummary,
} from '@/components/ui/EmissionCalculator';
import { Header } from '@/components/layout/Header';
import { Layout } from '@/components/layout/Layout';
import { AuditLog } from '@/pages/AuditLog';
import { EmissionFactors } from '@/pages/EmissionFactors';
import { Calculations } from '@/pages/Calculations';
import { Dashboard } from '@/pages/Dashboard';
import { Analytics } from '@/pages/Analytics';
import { Reports } from '@/pages/Reports';
import { ESGGoals } from '@/pages/ESGGoals';
import { Activities } from '@/pages/Activities';
import { useAppStore } from '@/store/appStore';
import { useThemeStore } from '@/store/themeStore';
import {
  auditLogsApi,
  calculationsApi,
  dataSourcesApi,
  emissionFactorsApi,
  goalsApi,
  projectsApi,
  activitiesApi,
  reportsApi,
} from '@/lib/api';

function mount(node: React.ReactNode) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function setInputValue(input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const proto = Object.getPrototypeOf(input);
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('UI primitives & interactive features', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    useThemeStore.setState({ theme: 'light' });
    useAppStore.setState({
      user: { id: 'u-1', name: 'Engineer', email: 'eng@esg.local', role: 'owner' },
      token: 'tok',
      isAuthenticated: true,
      projects: [{ id: 'p-1', name: 'Biomass Plant', baselineYear: 2023, reportingYear: 2026, status: 'active', standards: [], createdAt: '', updatedAt: '' }],
      currentProject: { id: 'p-1', name: 'Biomass Plant', baselineYear: 2023, reportingYear: 2026, status: 'active', standards: [], createdAt: '', updatedAt: '' },
    });
  });

  it('renders Badge, StatusBadge, ScopeBadge, and TierBadge variants', () => {
    const onRemove = vi.fn();
    const { container, unmount } = mount(
      <div>
        <Badge variant="grass" dot removable onRemove={onRemove}>Measured</Badge>
        <StatusBadge status="calculated" />
        <StatusBadge status="verified" />
        <StatusBadge status="error" />
        <StatusBadge status="custom_state" />
        <ScopeBadge scope="scope1" size="sm" />
        <ScopeBadge scope="scope2" size="md" />
        <ScopeBadge scope="scope3" size="lg" />
        <TierBadge tier="tier2" quality="high" />
        <TierBadge tier="tier1" quality="medium" />
        <TierBadge tier="tier3" quality="low" />
        <TierBadge tier="tier1" quality={1} />
        <TierBadge tier="tier2" quality={3} />
        <TierBadge tier="tier3" quality={5} />
        <TierBadge />
      </div>
    );

    expect(container.textContent).toContain('Calculated');
    expect(container.textContent).toContain('Verified');
    expect(container.textContent).toContain('Scope 1');
    expect(container.textContent).toContain('T2· DQI:H');
    expect(container.textContent).toContain('T3· DQI:L');
    // The API returns the data-quality score as a number (1 best .. 5 worst).
    expect(container.textContent).toContain('T1· DQI:H');
    expect(container.textContent).toContain('T2· DQI:M');

    const removeBtn = container.querySelector('button[aria-label="Remove"]') as HTMLButtonElement;
    act(() => removeBtn.click());
    expect(onRemove).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('renders static & clickable Card, CardHeader, and StatCard', () => {
    const onCardClick = vi.fn();
    const { container, unmount } = mount(
      <div>
        <Card variant="grass" onClick={onCardClick} hover>Clickable Card</Card>
        <Card variant="bordered">
          <CardHeader eyebrow="GHG Inventory" title="Emissions" subtitle="Monthly" icon={<span>I</span>} action={<span>Act</span>} />
          <StatCard
            title="Scope 1"
            value="42.50"
            unit="tCO₂e"
            subvalue="42,500 kgCO₂e"
            accentColor="teal"
            change={-4.5}
            changeLabel="YoY"
            trend="up"
            icon={<span>F</span>}
          />
        </Card>
      </div>
    );

    const cardButton = container.querySelector('button') as HTMLButtonElement;
    expect(cardButton).not.toBeNull();
    act(() => cardButton.click());
    expect(onCardClick).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('GHG Inventory');
    expect(container.textContent).toContain('42.50');
    unmount();
  });

  it('renders Table, sortable TableHead, numeric TableCell, TableFooter, and TableEmpty', () => {
    const onSort = vi.fn();
    const { container, unmount } = mount(
      <Table variant="striped">
        <TableCaption>Ledger table</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead sortable sortDirection="asc" onSort={onSort}>Name</TableHead>
            <TableHead sortable sortDirection="desc" numeric>Emissions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Diesel</TableCell>
            <TableCell numeric>12.3400</TableCell>
          </TableRow>
          <TableEmpty colSpan={2} title="Empty row" />
        </TableBody>
        <TableFooter>
          <TableRow>
            <TableCell>Total</TableCell>
            <TableCell numeric>12.3400</TableCell>
          </TableRow>
        </TableFooter>
      </Table>
    );

    const headers = container.querySelectorAll('th');
    act(() => headers[0].click());
    expect(onSort).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('12.3400');
    expect(container.textContent).toContain('Empty row');
    unmount();
  });

  it('renders Input, Select, Textarea, Checkbox, Toggle, Button, Tabs, and Progress', () => {
    const onToggle = vi.fn();
    const onTab = vi.fn();
    const { container, unmount } = mount(
      <div>
        <Input label="Quantity" error="Required" icon={<span>#</span>} iconPosition="right" />
        <Input label="Source" hint="Utility bill" icon={<span>@</span>} iconPosition="left" variant="grass" />
        <Select label="Unit" placeholder="Pick unit" options={[{ value: 'kWh', label: 'kWh' }]} defaultValue="" />
        <Textarea label="Notes" hint="Optional notes" />
        <Checkbox label="Verified" defaultChecked />
        <Toggle label="Live" description="Auto sync" checked={true} onChange={onToggle} />
        <Button variant="primary" loading>Saving</Button>
        <IconButton icon={<span>+</span>} variant="outline" tooltip="Add" />
        <Progress value={65} showLabel label="Audit" variant="gradient" />
        <CircularProgress value={80} label="Done" />
        <Spinner size="lg" />
        <Skeleton variant="rounded" width={120} height={24} />
        <Tabs defaultValue="one" onValueChange={onTab}>
          <TabsList variant="underlined">
            <TabWithBadge value="one" label="First" badge={2} variant="underlined" />
            <TabsTrigger value="two" variant="underlined">Second</TabsTrigger>
          </TabsList>
          <TabsContent value="one">Panel One</TabsContent>
          <TabsContent value="two">Panel Two</TabsContent>
        </Tabs>
      </div>
    );

    const toggleBtn = container.querySelector('[role="switch"]') as HTMLButtonElement;
    act(() => toggleBtn.click());
    expect(onToggle).toHaveBeenCalledWith(false);

    const tabBtns = container.querySelectorAll('[role="tab"]');
    act(() => (tabBtns[1] as HTMLButtonElement).click());
    expect(onTab).toHaveBeenCalledWith('two');
    expect(container.textContent).toContain('Panel Two');
    unmount();
  });

  it('calculates emissions interactively in EmissionCalculator, compact mode, QuickCalculatorWidget, and ScopeSummary', async () => {
    vi.useFakeTimers();
    const onCalc = vi.fn();
    const { container, unmount } = mount(
      <div>
        <EmissionCalculator onCalculate={onCalc} />
        <EmissionCalculator compact />
        <QuickCalculatorWidget />
        <ScopeSummary scope1={10000} scope2={20000} scope3={30000} comparison={{ scope1: 12000, scope2: 18000, scope3: 30000 }} />
      </div>
    );

    const qtyInput = container.querySelector('#calc-activity-quantity') as HTMLInputElement;
    act(() => setInputValue(qtyInput, '1000'));
    const recordBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Record Calculation')
    ) as HTMLButtonElement;
    act(() => recordBtn.click());
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(onCalc).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('60.00 tCO₂e');
    vi.useRealTimers();
    unmount();
  });
});

describe('Layout & feature page data flows', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    useAppStore.setState({
      user: { id: 'u-1', name: 'Scientist', email: 'sci@esg.local', role: 'owner' },
      token: 'tok',
      isAuthenticated: true,
      projects: [{ id: 'p-1', name: 'Refinery A', baselineYear: 2024, reportingYear: 2026, status: 'active', standards: [], createdAt: '', updatedAt: '' }],
      currentProject: { id: 'p-1', name: 'Refinery A', baselineYear: 2024, reportingYear: 2026, status: 'active', standards: [], createdAt: '', updatedAt: '' },
    });
  });

  it('renders Header interactions and Layout project prompt', async () => {
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [{ id: 'p-1', name: 'Refinery A' }] as any,
    });
    vi.spyOn(dataSourcesApi, 'list').mockResolvedValue({
      success: true,
      data: [{ id: 'ds-1', name: 'Grid Telemetry', lastSyncStatus: 'success' }] as any,
    });

    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/activities']}>
        <Header />
        <Layout />
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });

    const themeBtn = container.querySelector('button[aria-label^="Theme "]') as HTMLButtonElement;
    act(() => themeBtn.click());
    expect(useThemeStore.getState().theme).toBe('dark');

    const bellBtn = container.querySelector('button[aria-label="Connection status"]') as HTMLButtonElement;
    act(() => bellBtn.click());
    expect(container.textContent).toContain('Grid Telemetry: success');

    const searchInput = container.querySelector('input[placeholder="Search projects"]') as HTMLInputElement;
    act(() => setInputValue(searchInput, 'Refinery'));
    expect(container.querySelectorAll('ul button').length).toBeGreaterThan(0);

    unmount();
  });

  it('renders AuditLog rows and error states', async () => {
    vi.spyOn(auditLogsApi, 'getByProject').mockResolvedValueOnce({
      success: true,
      data: [{ id: 'aud-1', action: 'CALCULATE', entityType: 'activity', userName: 'Auditor', createdAt: '2026-11-29T00:00:00Z' }] as any,
    });

    const { container, unmount } = mount(
      <MemoryRouter>
        <AuditLog />
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain('CALCULATE');
    expect(container.textContent).toContain('Auditor');
    unmount();
  });

  it('renders EmissionFactors tabs and API sync', async () => {
    vi.spyOn(emissionFactorsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [
        { id: 91, category: 'grid', region: 'Thailand', activity_type: 'EGAT', factor: 0.4561, unit: 'kgCO2e/kWh', source: 'EGAT' },
        { id: 92, category: 'fuel', activity_type: 'Diesel', factor: 2.68, unit: 'kgCO2e/liter', scope: 1, source: 'DEFRA' },
        { id: 93, category: 'material', activity_type: 'Cement', factor: 0.73, unit: 'tCO2e/tonne', source: 'CBAM' },
      ] as any,
    });

    const { container, unmount } = mount(
      <MemoryRouter>
        <EmissionFactors />
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toContain('Live Registry');

    const fuelBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Fuel')) as HTMLButtonElement;
    act(() => fuelBtn.click());
    expect(container.textContent).toContain('Diesel');

    const matBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Materials')) as HTMLButtonElement;
    act(() => matBtn.click());
    expect(container.textContent).toContain('Cement');
    unmount();
  });

  it('computes formulas in Calculations workbench across tabs', async () => {
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [{ id: 'p-1', name: 'Refinery A' }] as any,
    });
    vi.spyOn(activitiesApi, 'getByProject').mockResolvedValue({
      success: true,
      data: [{ id: 'a-1', scope: 'scope2', totalEmissionsKgCo2e: 10000 }] as any,
    });
    vi.spyOn(calculationsApi, 'getHistory').mockResolvedValue({
      success: true,
      data: { cfpHistory: [{ id: 'h-1', productName: 'Refined Sugar', cfpTotal: 12.5 }], cfoHistory: [], auditHistory: [] } as any,
    });

    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/calculations']}>
        <Calculations />
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });

    const calcBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Calculate Emissions')
    ) as HTMLButtonElement;
    act(() => calcBtn.click());
    expect(container.textContent).toContain('kgCO₂e');

    const historyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('History')
    ) as HTMLButtonElement;
    act(() => historyBtn.click());
    expect(container.textContent).toContain('Refined Sugar');
    unmount();
  });

  it('renders Dashboard accounting telemetry from project totals', async () => {
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [{ id: 'p-1', name: 'Refinery A', status: 'active' }] as any,
    });
    vi.spyOn(calculationsApi, 'getTotals').mockResolvedValue({
      success: true,
      data: {
        scope1: 15000,
        scope2: 80000,
        scope3: 50000,
        activityCount: 4,
        calculatedCount: 3,
        scope3Categories: { purchased_goods: 50000 },
      } as any,
    });
    vi.spyOn(activitiesApi, 'getByProject').mockResolvedValue({
      success: true,
      data: [
        {
          id: 'a-1',
          name: 'Grid Power',
          activityType: 'purchased_electricity',
          quantity: 100000,
          unit: 'kWh',
          scope: 'scope2',
          calculationStatus: 'calculated',
          totalEmissionsKgCo2e: 45610,
          createdAt: '2026-11-01T00:00:00Z',
        },
      ] as any,
    });

    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Dashboard />
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('145.00');
    expect(container.textContent).toContain('Grid Power');
    expect(container.textContent).toContain('3 / 4');
    unmount();
  });

  it('renders Analytics overview, trends, benchmarks, and AI insights tabs', async () => {
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [{ id: 'p-1', name: 'Refinery A' }] as any,
    });
    vi.spyOn(calculationsApi, 'getTotals').mockResolvedValue({
      success: true,
      data: { scope1: 20000, scope2: 80000, scope3: 100000 } as any,
    });
    vi.spyOn(activitiesApi, 'getByProject').mockResolvedValue({
      success: true,
      data: [{ id: 'a-1', name: 'Boiler Gas', scope: 'scope1', totalEmissionsKgCo2e: 20000 }] as any,
    });
    vi.spyOn(goalsApi, 'getAll').mockResolvedValue({ success: true, data: [] as any });

    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/analytics']}>
        <Analytics />
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('200.0');

    const trendsBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Trends')) as HTMLButtonElement;
    act(() => trendsBtn.click());
    expect(container.textContent).toContain('Year-over-Year Comparison');

    const benchBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Benchmarks')) as HTMLButtonElement;
    act(() => benchBtn.click());
    expect(container.textContent).toContain('Industry Benchmarking');

    const insightsBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('AI Insights')) as HTMLButtonElement;
    act(() => insightsBtn.click());
    expect(container.textContent).toContain('Scope 2 Reduction Opportunity');
    unmount();
  });

  it('renders Activities carbon ledger with scope reconciliation and totals footer', async () => {
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [{ id: 'p-1', name: 'Refinery A' }] as any,
    });
    vi.spyOn(activitiesApi, 'getByProject').mockResolvedValue({
      success: true,
      data: [
        {
          id: 'act-1',
          projectId: 'p-1',
          name: 'Natural Gas Boiler',
          scope: 'scope1',
          activityType: 'stationary_combustion',
          quantity: 1000,
          unit: 'm3',
          tierLevel: 'tier2',
          dataQualityScore: 'high',
          calculationStatus: 'calculated',
          totalEmissionsKgCo2e: 2020,
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-01T00:00:00Z',
        },
      ] as any,
    });

    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/activities']}>
        <Activities />
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Natural Gas Boiler');
    expect(container.textContent).toContain('Filtered Ledger Total (1 entry)');
    expect(container.textContent).toContain('T2· DQI:H');
    unmount();
  });

  it('renders Reports and ESGGoals summaries from API', async () => {
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [{ id: 'p-1', name: 'Refinery A' }] as any,
    });
    vi.spyOn(reportsApi, 'getByProject').mockResolvedValue({
      success: true,
      data: [
        { id: 'r-1', standard: 'eu_cbam', format: 'pdf', status: 'completed', createdAt: '2026-11-15T00:00:00Z', reportData: { totals: { total: 50000 } } },
      ] as any,
    });
    vi.spyOn(goalsApi, 'getAll').mockResolvedValue({
      success: true,
      data: {
        goals: [
          {
            id: 'g-1',
            projectId: 'p-1',
            name: 'Cut Scope 2 50%',
            category: 'energy_efficiency',
            targetType: 'percentage',
            scope: 'scope2',
            baselineValue: 100,
            baselineYear: 2024,
            targetValue: 50,
            targetYear: 2030,
            targetUnit: 'tCO2e',
            currentValue: 25,
            progressPercentage: 50,
            status: 'on_track',
            priority: 'high',
            sbtiAligned: true,
            parisAligned: true,
          },
        ],
      } as any,
    });
    vi.spyOn(goalsApi, 'getSummary').mockResolvedValue({
      success: true,
      data: { overall: { totalGoals: 1, averageProgress: 50, achieved: 0, onTrack: 1, atRisk: 0, behind: 0, sbtiAligned: 1, parisAligned: 1 }, byCategory: [], byScope: [] } as any,
    });

    const rMount = mount(<MemoryRouter><Reports /></MemoryRouter>);
    const gMount = mount(<MemoryRouter><ESGGoals /></MemoryRouter>);

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(rMount.container.textContent).toContain('EU_CBAM Report - Refinery A');
    expect(gMount.container.textContent).toContain('Cut Scope 2 50%');
    expect(gMount.container.textContent).toContain('50.0%');
    rMount.unmount();
    gMount.unmount();
  });
});
