import React, { useState, useEffect, useCallback } from 'react';
import { motion } from '@/lib/motion';
import {
  Search,
  Globe,
  Factory,
  Zap,
  Building,
  RefreshCw,
  Download,
  Loader2,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge, ScopeBadge } from '@/components/ui/Badge';
import { emissionFactorsApi } from '@/lib/api';
import { formatFactor } from '@/lib/carbonFormat';
import { downloadCsv } from '@/lib/download';

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.04 } },
};

const item = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0 },
};

const gridEmissionFactors = [
  { id: 1, country: 'Thailand', region: 'National Grid', year: 2025, factor: 0.4561, unit: 'kgCO2e/kWh', source: 'EGAT 2024' },
  { id: 2, country: 'Thailand', region: 'National Grid', year: 2024, factor: 0.4672, unit: 'kgCO2e/kWh', source: 'EGAT 2023' },
  { id: 3, country: 'Singapore', region: 'National Grid', year: 2025, factor: 0.4085, unit: 'kgCO2e/kWh', source: 'EMA Singapore' },
  { id: 4, country: 'China', region: 'North Grid', year: 2025, factor: 0.5810, unit: 'kgCO2e/kWh', source: 'NDRC China' },
  { id: 5, country: 'China', region: 'East Grid', year: 2025, factor: 0.5102, unit: 'kgCO2e/kWh', source: 'NDRC China' },
  { id: 6, country: 'Japan', region: 'Tokyo Electric', year: 2025, factor: 0.4410, unit: 'kgCO2e/kWh', source: 'TEPCO' },
  { id: 7, country: 'South Korea', region: 'KEPCO Grid', year: 2025, factor: 0.4590, unit: 'kgCO2e/kWh', source: 'KEPCO' },
  { id: 8, country: 'EU Average', region: 'European Union', year: 2025, factor: 0.2560, unit: 'kgCO2e/kWh', source: 'EEA' },
  { id: 9, country: 'UK', region: 'National Grid', year: 2025, factor: 0.2121, unit: 'kgCO2e/kWh', source: 'DEFRA' },
];

const fuelFactors = [
  { id: 1, fuel: 'Natural Gas', unit: 'kgCO2e/m³', factor: 2.02, scope: 'Scope 1', source: 'IPCC 2019' },
  { id: 2, fuel: 'Diesel', unit: 'kgCO2e/liter', factor: 2.68, scope: 'Scope 1', source: 'DEFRA 2024' },
  { id: 3, fuel: 'Petrol/Gasoline', unit: 'kgCO2e/liter', factor: 2.31, scope: 'Scope 1', source: 'DEFRA 2024' },
  { id: 4, fuel: 'LPG', unit: 'kgCO2e/kg', factor: 2.98, scope: 'Scope 1', source: 'IPCC 2019' },
  { id: 5, fuel: 'Coal (Bituminous)', unit: 'kgCO2e/kg', factor: 2.42, scope: 'Scope 1', source: 'IPCC 2019' },
  { id: 6, fuel: 'Fuel Oil', unit: 'kgCO2e/liter', factor: 3.17, scope: 'Scope 1', source: 'DEFRA 2024' },
];

const materialFactors = [
  { id: 1, material: 'Steel (BOF)', unit: 'tCO2e/tonne', factor: 1.95, category: 'CBAM Materials', source: 'EU CBAM' },
  { id: 2, material: 'Steel (EAF)', unit: 'tCO2e/tonne', factor: 0.35, category: 'CBAM Materials', source: 'EU CBAM' },
  { id: 3, material: 'Aluminum (Primary)', unit: 'tCO2e/tonne', factor: 15.15, category: 'CBAM Materials', source: 'EU CBAM' },
  { id: 4, material: 'Aluminum (Recycled)', unit: 'tCO2e/tonne', factor: 1.00, category: 'CBAM Materials', source: 'EU CBAM' },
  { id: 5, material: 'Cement', unit: 'tCO2e/tonne', factor: 0.73, category: 'CBAM Materials', source: 'EU CBAM' },
  { id: 6, material: 'Fertilizer (Urea)', unit: 'tCO2e/tonne', factor: 2.07, category: 'CBAM Materials', source: 'EU CBAM' },
];

type FactorTab = 'grid' | 'fuel' | 'materials';

const FACTOR_TITLES = {
  grid: 'Grid Electricity Emission Factors',
  fuel: 'Stationary & Mobile Fuel Factors',
  materials: 'Industrial & CBAM Material Factors',
} as const;

function factorsForTab(tab: FactorTab, grid: any[], fuel: any[], materials: any[]) {
  if (tab === 'grid') return grid;
  if (tab === 'fuel') return fuel;
  return materials;
}

function factorHeadings(tab: FactorTab) {
  if (tab === 'grid') {
    return (
      <>
        <th>Country</th>
        <th>Region / Utility</th>
        <th className="text-right font-mono">Year</th>
        <th className="text-right font-mono">Factor</th>
        <th>Unit</th>
        <th>Provenance</th>
      </>
    );
  }
  if (tab === 'fuel') {
    return (
      <>
        <th>Fuel Type</th>
        <th className="text-right font-mono">Factor</th>
        <th>Unit</th>
        <th>GHG Scope</th>
        <th>Provenance</th>
      </>
    );
  }
  return (
    <>
      <th>Material</th>
      <th className="text-right font-mono">Factor</th>
      <th>Unit</th>
      <th>Category</th>
      <th>Provenance</th>
    </>
  );
}

function factorCells(tab: FactorTab, factor: any) {
  if (tab === 'grid') {
    return (
      <>
        <td className="font-medium text-earth-900 dark:text-earth-100">{factor.country}</td>
        <td className="text-earth-600 dark:text-earth-300">{factor.region}</td>
        <td className="text-right font-mono tabular-nums text-earth-600 dark:text-earth-300">{factor.year}</td>
        <td className="text-right font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-300">
          {formatFactor(factor.factor, 4)}
        </td>
        <td>
          <code className="rounded bg-earth-100 dark:bg-earth-800 px-1.5 py-0.5 font-mono text-xs text-earth-700 dark:text-earth-300">
            {factor.unit}
          </code>
        </td>
        <td><Badge variant="default" size="sm">{factor.source}</Badge></td>
      </>
    );
  }
  if (tab === 'fuel') {
    return (
      <>
        <td className="font-medium text-earth-900 dark:text-earth-100">{factor.fuel}</td>
        <td className="text-right font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-300">
          {formatFactor(factor.factor, 4)}
        </td>
        <td>
          <code className="rounded bg-earth-100 dark:bg-earth-800 px-1.5 py-0.5 font-mono text-xs text-earth-700 dark:text-earth-300">
            {factor.unit}
          </code>
        </td>
        <td><ScopeBadge scope={factor.scope} size="sm" /></td>
        <td><Badge variant="default" size="sm">{factor.source}</Badge></td>
      </>
    );
  }
  return (
    <>
      <td className="font-medium text-earth-900 dark:text-earth-100">{factor.material}</td>
      <td className="text-right font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-300">
        {formatFactor(factor.factor, 4)}
      </td>
      <td>
        <code className="rounded bg-earth-100 dark:bg-earth-800 px-1.5 py-0.5 font-mono text-xs text-earth-700 dark:text-earth-300">
          {factor.unit}
        </code>
      </td>
      <td><Badge variant="warning" size="sm">{factor.category}</Badge></td>
      <td><Badge variant="default" size="sm">{factor.source}</Badge></td>
    </>
  );
}

function FactorTable({ tab, factors }: Readonly<{ tab: FactorTab; factors: any[] }>) {
  return (
    <Card variant="default">
      <CardHeader
        eyebrow="AR6 · GWP Reference Registry"
        title={FACTOR_TITLES[tab]}
        subtitle={`${factors.length} verified coefficient records`}
      />
      <div className="table-container">
        <table className="table">
          <thead>
            <tr>{factorHeadings(tab)}</tr>
          </thead>
          <tbody>
            {factors.map((factor: any) => (
              <tr key={factor.id}>{factorCells(tab, factor)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export const EmissionFactors: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'grid' | 'fuel' | 'materials'>('grid');
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [apiGridFactors, setApiGridFactors] = useState<any[]>([]);
  const [apiFuelFactors, setApiFuelFactors] = useState<any[]>([]);
  const [apiMaterialFactors, setApiMaterialFactors] = useState<any[]>([]);
  const [dataSource, setDataSource] = useState<'api' | 'fallback'>('fallback');

  const fetchEmissionFactors = useCallback(async () => {
    setLoading(true);
    try {
      const response = await emissionFactorsApi.getAll();
      const factors = response?.data || response || [];
      if (Array.isArray(factors) && factors.length > 0) {
        const grid: any[] = [];
        const fuel: any[] = [];
        const materials: any[] = [];

        factors.forEach((f: any) => {
          const name = (f.activity_type || f.activityType || f.name || '').toLowerCase();
          const category = (f.category || '').toLowerCase();
          const unit = (f.unit || '').toLowerCase();

          if (category.includes('grid') || category.includes('electricity') || name.includes('grid') || name.includes('electricity') || unit.includes('kwh')) {
            grid.push({
              id: f.id,
              country: f.region || f.country || f.source || 'N/A',
              region: f.activity_type || f.activityType || f.name || 'N/A',
              year: f.year || 2025,
              factor: Number.parseFloat(f.factor || f.emission_factor || f.value || '0'),
              unit: f.unit || 'kgCO2e/kWh',
              source: f.source || f.reference || 'Custom',
            });
          } else if (category.includes('fuel') || category.includes('combustion') || name.includes('diesel') || name.includes('gas') || name.includes('lpg') || name.includes('fuel') || name.includes('petrol') || name.includes('coal') || name.includes('bagasse')) {
            fuel.push({
              id: f.id,
              fuel: f.activity_type || f.activityType || f.name || 'N/A',
              unit: f.unit || 'kgCO2e/unit',
              factor: Number.parseFloat(f.factor || f.emission_factor || f.value || '0'),
              scope: f.scope ? `Scope ${f.scope}` : 'Scope 1',
              source: f.source || f.reference || 'Custom',
            });
          } else {
            materials.push({
              id: f.id,
              material: f.activity_type || f.activityType || f.name || 'N/A',
              unit: f.unit || 'tCO2e/tonne',
              factor: Number.parseFloat(f.factor || f.emission_factor || f.value || '0'),
              category: f.category || 'CBAM Materials',
              source: f.source || f.reference || 'Custom',
            });
          }
        });

        if (grid.length > 0) setApiGridFactors(grid);
        if (fuel.length > 0) setApiFuelFactors(fuel);
        if (materials.length > 0) setApiMaterialFactors(materials);
        if (grid.length > 0 || fuel.length > 0 || materials.length > 0) {
          setDataSource('api');
        }
      }
    } catch {
      console.warn('EmissionFactors: API not available, using reference data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchEmissionFactors();
  }, [fetchEmissionFactors]);

  const activeGridFactors = apiGridFactors.length > 0 ? apiGridFactors : gridEmissionFactors;
  const activeFuelFactors = apiFuelFactors.length > 0 ? apiFuelFactors : fuelFactors;
  const activeMaterialFactors = apiMaterialFactors.length > 0 ? apiMaterialFactors : materialFactors;

  const currentFactors = factorsForTab(activeTab, activeGridFactors, activeFuelFactors, activeMaterialFactors);

  const filteredFactors = currentFactors.filter((f: any) => {
    const searchLower = searchTerm.toLowerCase();
    if (activeTab === 'grid') {
      return f.country.toLowerCase().includes(searchLower) || f.region.toLowerCase().includes(searchLower);
    }
    if (activeTab === 'fuel') {
      return f.fuel.toLowerCase().includes(searchLower);
    }
    return f.material.toLowerCase().includes(searchLower);
  });

  const handleExportFactors = () => {
    if (filteredFactors.length === 0) return;
    const columns = Object.keys(filteredFactors[0]).filter((key) => key !== 'id');
    downloadCsv(`emission-factors-${activeTab}-${new Date().toISOString().slice(0, 10)}.csv`, [
      columns,
      ...filteredFactors.map((row: any) => columns.map((key) => row[key])),
    ]);
  };

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-5">
      <motion.div variants={item} className="flex flex-wrap justify-between items-start gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-earth-900 dark:text-earth-100">
            Emission Factors Registry
          </h1>
          <p className="text-sm text-earth-500 dark:text-earth-400 mt-1">
            Authoritative EGAT, IPCC, DEFRA, EEA, and EU CBAM conversion coefficients
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleExportFactors} disabled={filteredFactors.length === 0}>
            <Download className="w-4 h-4" />
            Export
          </Button>
          <Button variant="outline" size="sm" onClick={() => void fetchEmissionFactors()} disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            {loading ? 'Syncing...' : 'Sync'}
          </Button>
          {dataSource === 'api' && (
            <Badge variant="grass" dot>Live Registry</Badge>
          )}
        </div>
      </motion.div>

      {/* Stats Cards */}
      <motion.div variants={item} className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card variant="default" padding="sm">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 flex items-center justify-center">
              <Zap className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            </div>
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">Grid Factors</p>
              <p className="text-xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100">{activeGridFactors.length}</p>
            </div>
          </div>
        </Card>
        <Card variant="default" padding="sm">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 flex items-center justify-center">
              <Factory className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            </div>
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">Fuel Factors</p>
              <p className="text-xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100">{activeFuelFactors.length}</p>
            </div>
          </div>
        </Card>
        <Card variant="default" padding="sm">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-center">
              <Building className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">Materials</p>
              <p className="text-xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100">{activeMaterialFactors.length}</p>
            </div>
          </div>
        </Card>
        <Card variant="default" padding="sm">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-earth-100 dark:bg-earth-800 border border-earth-200 dark:border-earth-700 flex items-center justify-center">
              <Globe className="w-4 h-4 text-earth-700 dark:text-earth-300" />
            </div>
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">Regions</p>
              <p className="text-xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100">
                {new Set(activeGridFactors.map((f: any) => f.country)).size}
              </p>
            </div>
          </div>
        </Card>
      </motion.div>

      {/* Search and Filters */}
      <motion.div variants={item}>
        <Card variant="default" padding="sm">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="flex-1">
              <Input
                placeholder="Search emission factors..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                icon={<Search className="w-4 h-4" />}
              />
            </div>
            <div className="flex gap-2">
              <Button
                variant={activeTab === 'grid' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setActiveTab('grid')}
              >
                <Zap className="w-4 h-4" />
                Grid
              </Button>
              <Button
                variant={activeTab === 'fuel' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setActiveTab('fuel')}
              >
                <Factory className="w-4 h-4" />
                Fuel
              </Button>
              <Button
                variant={activeTab === 'materials' ? 'primary' : 'outline'}
                size="sm"
                onClick={() => setActiveTab('materials')}
              >
                <Building className="w-4 h-4" />
                Materials
              </Button>
            </div>
          </div>
        </Card>
      </motion.div>

      <motion.div variants={item}>
        <FactorTable tab={activeTab} factors={filteredFactors} />
      </motion.div>
    </motion.div>
  );
};

export default EmissionFactors;
