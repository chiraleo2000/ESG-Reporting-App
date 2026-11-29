import React, { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { motion } from '@/lib/motion';
import {
  Calculator,
  Zap,
  Factory,
  Leaf,
  History,
  Play,
  RefreshCw,
  Download,
  Info,
  CheckCircle,
  Clock,
  Plus,
  Settings,
  Edit,
  Trash2,
  Save,
  FileText,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Select, Toggle } from '@/components/ui/Input';
import { Badge, ScopeBadge } from '@/components/ui/Badge';
import { projectsApi, calculationsApi, activitiesApi } from '@/lib/api';
import { formatFactor, formatTonnes } from '@/lib/carbonFormat';

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.04 } },
};

const item = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0 },
};

const calculationMethods = {
  scope1_stationary: {
    name: 'Stationary Combustion',
    scope: 'scope1' as const,
    formula: 'E = Q_fuel × EF_fuel × GWP_100',
    uncertainty: '±3.5%',
    gwpBasis: 'IPCC AR6',
    description: 'Direct emissions from fuel combustion in stationary equipment (boilers, furnaces, generators)',
  },
  scope1_mobile: {
    name: 'Mobile Combustion',
    scope: 'scope1' as const,
    formula: 'E = (Distance ÷ Efficiency) × EF_fuel',
    uncertainty: '±5.0%',
    gwpBasis: 'IPCC AR6',
    description: 'Direct emissions from company-owned or controlled vehicles',
  },
  scope2_location: {
    name: 'Location-Based (Scope 2)',
    scope: 'scope2' as const,
    formula: 'E = E_kWh × EF_grid',
    uncertainty: '±2.5%',
    gwpBasis: 'GHG Protocol S2',
    description: 'Indirect emissions from purchased electricity using grid average factors',
  },
  scope2_market: {
    name: 'Market-Based (Scope 2)',
    scope: 'scope2' as const,
    formula: 'E = E_kWh × EF_supplier',
    uncertainty: '±2.0%',
    gwpBasis: 'GHG Protocol S2',
    description: 'Indirect emissions using supplier-specific or contractual factors',
  },
  scope3_transport: {
    name: 'Transportation & Distribution',
    scope: 'scope3' as const,
    formula: 'E = Mass_t × Distance_km × EF_mode',
    uncertainty: '±8.0%',
    gwpBasis: 'GLEC / DEFRA',
    description: 'Upstream/downstream transportation of goods',
  },
  scope3_purchased: {
    name: 'Purchased Goods & Services',
    scope: 'scope3' as const,
    formula: 'E = Mass_t × EF_cradle_to_gate',
    uncertainty: '±10.0%',
    gwpBasis: 'EU CBAM / EPD',
    description: 'Embodied emissions in purchased materials',
  },
};

const initialCustomFactors = [
  { id: 101, name: 'Company Solar Mix', category: 'electricity', factor: 0.12, unit: 'kgCO2e/kWh', source: 'Internal Audit 2024', region: 'Company', editable: true },
  { id: 102, name: 'Local Supplier Steel', category: 'material', factor: 1200, unit: 'kgCO2e/tonne', source: 'Supplier EPD', region: 'Thailand', editable: true },
];

type BatchProjectRow = {
  id: string;
  name: string;
  pendingActivities: number;
  scope1: number;
  scope2: number;
  scope3: number;
  estimatedEmissions: number;
};

type HistoryRow = {
  id: string;
  name: string;
  project: string;
  method: string;
  inputs: Record<string, any>;
  result: number;
  resultUnit: string;
  status: string;
  calculatedAt: string;
  calculatedBy: string;
  notes: string;
};

function renderHistoryMethodIcon(method: string) {
  if (method.includes('scope1')) return <Factory className="w-4 h-4 text-teal-600" />;
  if (method.includes('scope2')) return <Zap className="w-4 h-4 text-sky-600" />;
  return <Leaf className="w-4 h-4 text-amber-600" />;
}

async function fetchProjectBatchRow(proj: { id: string; name: string }): Promise<BatchProjectRow | null> {
  try {
    const actRes = await activitiesApi.getByProject(proj.id);
    const activities = actRes.data?.activities || actRes.data || [];
    const acts = Array.isArray(activities) ? activities : [];
    const s1 = acts.filter((a: any) => a.scope === 'scope1').length;
    const s2 = acts.filter((a: any) => a.scope === 'scope2').length;
    const s3 = acts.filter((a: any) => a.scope === 'scope3').length;
    const totalEm = acts.reduce((sum: number, a: any) =>
      sum + (Number(a.total_emissions_kg_co2e ?? a.totalEmissionsKgCo2e ?? a.totalEmissions ?? 0) / 1000), 0);
    return {
      id: proj.id,
      name: proj.name,
      pendingActivities: acts.length,
      scope1: s1,
      scope2: s2,
      scope3: s3,
      estimatedEmissions: Number.parseFloat(totalEm.toFixed(2)),
    };
  } catch {
    return null;
  }
}

async function fetchProjectHistoryEntries(proj: { id: string; name: string }): Promise<HistoryRow[]> {
  try {
    const histRes = await calculationsApi.getHistory(proj.id);
    const history = histRes.data || {};
    const entries: HistoryRow[] = [];
    const pushEntry = (h: any, method: string, name: string, result: number) => {
      entries.push({
        id: h.id || `${proj.id}-${method}-${entries.length}`,
        name,
        project: proj.name,
        method,
        inputs: {},
        result,
        resultUnit: 'tCO2e',
        status: 'completed',
        calculatedAt: h.createdAt || h.created_at || new Date().toISOString(),
        calculatedBy: 'System',
        notes: '',
      });
    };
    (history.cfpHistory || []).forEach((h: any) => pushEntry(h, 'CFP', h.productName || 'Product footprint', Number(h.cfpTotal || 0)));
    (history.cfoHistory || []).forEach((h: any) => pushEntry(h, 'CFO', h.organizationName || 'Organization footprint', Number(h.cfoTotal || 0)));
    (history.auditHistory || []).forEach((h: any) => pushEntry(h, h.action || 'CALCULATE', h.action || 'Calculation', 0));
    return entries;
  } catch {
    return [];
  }
}

export const Calculations: React.FC = () => {
  const location = useLocation();
  const [activeTab, setActiveTab] = useState<'calculator' | 'batch' | 'history'>(
    location.pathname.includes('/history') ? 'history' : 'calculator'
  );
  const [selectedMethod, setSelectedMethod] = useState<string>('scope2_location');
  const [customFactors, setCustomFactors] = useState(initialCustomFactors);
  const [showFormulaDetails, setShowFormulaDetails] = useState(true);
  const [showCustomFactorForm, setShowCustomFactorForm] = useState(false);
  const [selectedProject, setSelectedProject] = useState('');
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);

  const [batchProjects, setBatchProjects] = useState<BatchProjectRow[]>([]);
  const [calculationHistory, setCalculationHistory] = useState<HistoryRow[]>([]);

  const [calculatorInputs, setCalculatorInputs] = useState<Record<string, number>>({});
  const [calculationResult, setCalculationResult] = useState<number | null>(null);
  const [resultBreakdown, setResultBreakdown] = useState<any>(null);

  const [newFactor, setNewFactor] = useState({
    name: '',
    category: 'electricity',
    factor: '',
    unit: '',
    source: '',
    region: '',
  });

  const loadData = useCallback(async () => {
    try {
      const projRes = await projectsApi.getAll();
      const projList = projRes.data?.projects || projRes.data || [];
      const safeProjects = Array.isArray(projList) ? projList : [];

      const batchResults = await Promise.all(safeProjects.map(fetchProjectBatchRow));
      setBatchProjects(batchResults.filter((row): row is BatchProjectRow => row !== null));

      try {
        const perProjectHistory = await Promise.all(safeProjects.slice(0, 5).map(fetchProjectHistoryEntries));
        const historyEntries = perProjectHistory.flat();
        if (historyEntries.length > 0) {
          setCalculationHistory(historyEntries);
        }
      } catch { /* history optional */ }
    } catch (err) {
      console.error('Failed to load calculations data:', err);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (location.pathname.includes('/history')) setActiveTab('history');
    else if (location.pathname.includes('/batch')) setActiveTab('batch');
  }, [location.pathname]);

  const currentMethod = calculationMethods[selectedMethod as keyof typeof calculationMethods];

  const performCalculation = () => {
    let result = 0;
    let breakdown: any = {};

    switch (selectedMethod) {
      case 'scope1_stationary':
        result = (calculatorInputs.fuel_quantity || 0) * (calculatorInputs.emission_factor || 2.68);
        breakdown = {
          formula: `${calculatorInputs.fuel_quantity || 0} × ${calculatorInputs.emission_factor || 2.68}`,
          steps: [
            `Fuel Consumption: ${calculatorInputs.fuel_quantity || 0} liters`,
            `Emission Factor: ${calculatorInputs.emission_factor || 2.68} kgCO2e/liter`,
            `Result: ${result.toFixed(2)} kgCO2e`,
          ],
        };
        break;
      case 'scope1_mobile': {
        const fuelUsed = (calculatorInputs.distance || 0) / (calculatorInputs.fuel_efficiency || 10);
        result = fuelUsed * (calculatorInputs.emission_factor || 2.31);
        breakdown = {
          formula: `(${calculatorInputs.distance || 0} ÷ ${calculatorInputs.fuel_efficiency || 10}) × ${calculatorInputs.emission_factor || 2.31}`,
          steps: [
            `Distance: ${calculatorInputs.distance || 0} km`,
            `Fuel Efficiency: ${calculatorInputs.fuel_efficiency || 10} km/liter`,
            `Fuel Used: ${fuelUsed.toFixed(2)} liters`,
            `Emission Factor: ${calculatorInputs.emission_factor || 2.31} kgCO2e/liter`,
            `Result: ${result.toFixed(2)} kgCO2e`,
          ],
        };
        break;
      }
      case 'scope2_location':
        result = (calculatorInputs.electricity || 0) * (calculatorInputs.grid_factor || 0.4561);
        breakdown = {
          formula: `${calculatorInputs.electricity || 0} × ${calculatorInputs.grid_factor || 0.4561}`,
          steps: [
            `Electricity: ${calculatorInputs.electricity || 0} kWh`,
            `Grid Factor: ${calculatorInputs.grid_factor || 0.4561} kgCO2e/kWh`,
            `Result: ${result.toFixed(2)} kgCO2e`,
          ],
        };
        break;
      case 'scope2_market':
        result = (calculatorInputs.electricity || 0) * (calculatorInputs.supplier_factor || 0.3);
        breakdown = {
          formula: `${calculatorInputs.electricity || 0} × ${calculatorInputs.supplier_factor || 0.3}`,
          steps: [
            `Electricity: ${calculatorInputs.electricity || 0} kWh`,
            `Supplier Factor: ${calculatorInputs.supplier_factor || 0.3} kgCO2e/kWh`,
            `Result: ${result.toFixed(2)} kgCO2e`,
          ],
        };
        break;
      case 'scope3_transport':
        result = (calculatorInputs.weight || 0) * (calculatorInputs.distance || 0) * (calculatorInputs.mode_factor || 0.107);
        breakdown = {
          formula: `${calculatorInputs.weight || 0} × ${calculatorInputs.distance || 0} × ${calculatorInputs.mode_factor || 0.107}`,
          steps: [
            `Weight: ${calculatorInputs.weight || 0} tonnes`,
            `Distance: ${calculatorInputs.distance || 0} km`,
            `Mode Factor: ${calculatorInputs.mode_factor || 0.107} kgCO2e/tonne-km`,
            `Result: ${result.toFixed(2)} kgCO2e`,
          ],
        };
        break;
      case 'scope3_purchased':
        result = (calculatorInputs.quantity || 0) * (calculatorInputs.material_factor || 1950);
        breakdown = {
          formula: `${calculatorInputs.quantity || 0} × ${calculatorInputs.material_factor || 1950}`,
          steps: [
            `Quantity: ${calculatorInputs.quantity || 0} tonnes`,
            `Material Factor: ${calculatorInputs.material_factor || 1950} kgCO2e/tonne`,
            `Result: ${result.toFixed(2)} kgCO2e`,
          ],
        };
        break;
      default:
        break;
    }

    setCalculationResult(result);
    setResultBreakdown(breakdown);
  };

  const addCustomFactor = () => {
    if (!newFactor.name || !newFactor.factor) return;
    const newId = Math.max(...customFactors.map((f) => f.id), 100) + 1;
    setCustomFactors([
      ...customFactors,
      {
        id: newId,
        name: newFactor.name,
        category: newFactor.category,
        factor: Number.parseFloat(newFactor.factor),
        unit: newFactor.unit,
        source: newFactor.source,
        region: newFactor.region,
        editable: true,
      },
    ]);
    setNewFactor({ name: '', category: 'electricity', factor: '', unit: '', source: '', region: '' });
    setShowCustomFactorForm(false);
  };

  const deleteCustomFactor = (id: number) => {
    setCustomFactors(customFactors.filter((f) => f.id !== id));
  };

  const formatDate = (dateStr: string) => {
    return new Date(dateStr).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const selectedBatchProject = batchProjects.find((p) => p.id === selectedProject);

  return (
    <motion.div variants={container} initial="hidden" animate="show" className="space-y-5">
      <motion.div variants={item} className="flex flex-wrap justify-between items-start gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-earth-900 dark:text-earth-100">
            GHG Calculation Workbench
          </h1>
          <p className="text-sm text-earth-500 dark:text-earth-400 mt-1">
            Auditable GHG Protocol equations, dimensional verification, batch computation, and history
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm">
            <Download className="w-4 h-4" />
            Export All
          </Button>
          <Button variant="outline" size="sm">
            <Settings className="w-4 h-4" />
            Settings
          </Button>
        </div>
      </motion.div>

      <motion.div variants={item}>
        <div className="flex gap-2 flex-wrap">
          <Button
            variant={activeTab === 'calculator' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('calculator')}
          >
            <Calculator className="w-4 h-4" />
            Calculator
          </Button>
          <Button
            variant={activeTab === 'batch' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('batch')}
          >
            <Play className="w-4 h-4" />
            Batch Calculate
          </Button>
          <Button
            variant={activeTab === 'history' ? 'primary' : 'outline'}
            size="sm"
            onClick={() => setActiveTab('history')}
          >
            <History className="w-4 h-4" />
            History ({calculationHistory.length})
          </Button>
        </div>
      </motion.div>

      {activeTab === 'calculator' && (
        <motion.div variants={item} className="space-y-5">
          <Card variant="default">
            <CardHeader
              eyebrow="Step 1 · Methodology Selection"
              title="Select Calculation Method"
              subtitle="Choose the GHG Protocol equation and emission boundary"
            />
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-2">
              {Object.entries(calculationMethods).map(([key, method]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSelectedMethod(key);
                    setCalculatorInputs({});
                    setCalculationResult(null);
                  }}
                  className={`p-4 rounded-lg border text-left transition-all ${
                    selectedMethod === key
                      ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/30 dark:border-teal-500'
                      : 'border-earth-200 dark:border-earth-700 hover:border-earth-300 dark:hover:border-earth-600'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <ScopeBadge scope={method.scope} size="sm" />
                    <span className="font-mono text-[10px] text-earth-500">{method.gwpBasis}</span>
                    {selectedMethod === key && <CheckCircle className="w-4 h-4 text-teal-600 ml-auto" />}
                  </div>
                  <p className="font-semibold text-sm text-earth-900 dark:text-earth-100">{method.name}</p>
                  <p className="text-xs text-earth-500 dark:text-earth-400 mt-1 line-clamp-2">{method.description}</p>
                </button>
              ))}
            </div>
          </Card>

          <Card variant="grass">
            <div className="flex items-center justify-between">
              <CardHeader
                eyebrow={`${currentMethod.gwpBasis} · Uncertainty ${currentMethod.uncertainty}`}
                title={currentMethod.name}
                subtitle={currentMethod.description}
              />
              <Button variant="ghost" size="sm" onClick={() => setShowFormulaDetails(!showFormulaDetails)}>
                {showFormulaDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </Button>
            </div>
            {showFormulaDetails && (
              <div className="formula-block flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] uppercase tracking-wider text-earth-500 block mb-1">
                    Governing Equation
                  </span>
                  <span className="text-lg md:text-xl font-bold text-teal-700 dark:text-teal-300">
                    {currentMethod.formula}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ScopeBadge scope={currentMethod.scope} />
                  <Badge variant="default" size="sm">Uncertainty {currentMethod.uncertainty}</Badge>
                </div>
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Card variant="default">
              <CardHeader
                eyebrow="Step 2 · Activity Data"
                title="Input Parameters"
                subtitle="Enter metered quantities and verified factors"
              />
              <div className="space-y-4 mt-2">
                {selectedMethod === 'scope1_stationary' && (
                  <>
                    <Input
                      label="Fuel Quantity (liters)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 5000"
                      value={calculatorInputs.fuel_quantity || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, fuel_quantity: Number.parseFloat(e.target.value) || 0 })}
                    />
                    <Select
                      label="Emission Factor (kgCO2e/liter)"
                      options={[
                        { value: '2.68', label: 'Diesel - 2.68 kgCO2e/liter (DEFRA)' },
                        { value: '2.31', label: 'Petrol - 2.31 kgCO2e/liter (DEFRA)' },
                        { value: '1.51', label: 'LPG - 1.51 kgCO2e/kg (IPCC)' },
                      ]}
                      value={String(calculatorInputs.emission_factor || '2.68')}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, emission_factor: Number.parseFloat(e.target.value) || 2.68 })}
                    />
                  </>
                )}

                {selectedMethod === 'scope1_mobile' && (
                  <>
                    <Input
                      label="Distance Traveled (km)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 1000"
                      value={calculatorInputs.distance || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, distance: Number.parseFloat(e.target.value) || 0 })}
                    />
                    <Input
                      label="Fuel Efficiency (km/liter)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 12"
                      value={calculatorInputs.fuel_efficiency || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, fuel_efficiency: Number.parseFloat(e.target.value) || 0 })}
                    />
                    <Select
                      label="Emission Factor (kgCO2e/liter)"
                      options={[
                        { value: '2.31', label: 'Petrol - 2.31 kgCO2e/liter (DEFRA)' },
                        { value: '2.68', label: 'Diesel - 2.68 kgCO2e/liter (DEFRA)' },
                      ]}
                      value={String(calculatorInputs.emission_factor || '2.31')}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, emission_factor: Number.parseFloat(e.target.value) || 2.31 })}
                    />
                  </>
                )}

                {selectedMethod === 'scope2_location' && (
                  <>
                    <Input
                      label="Electricity Consumed (kWh)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 10000"
                      value={calculatorInputs.electricity || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, electricity: Number.parseFloat(e.target.value) || 0 })}
                    />
                    <Select
                      label="Grid Emission Factor (kgCO2e/kWh)"
                      options={[
                        { value: '0.4561', label: 'Thailand - 0.4561 (EGAT 2024)' },
                        { value: '0.4085', label: 'Singapore - 0.4085 (EMA)' },
                        { value: '0.5810', label: 'China North - 0.5810 (NDRC)' },
                        { value: '0.2560', label: 'EU Average - 0.2560 (EEA)' },
                        { value: '0.2121', label: 'UK - 0.2121 (DEFRA)' },
                      ]}
                      value={String(calculatorInputs.grid_factor || '0.4561')}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, grid_factor: Number.parseFloat(e.target.value) || 0.4561 })}
                    />
                  </>
                )}

                {selectedMethod === 'scope2_market' && (
                  <div className="space-y-4">
                    <Input
                      label="Electricity Consumed (kWh)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 10000"
                      value={calculatorInputs.electricity || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, electricity: Number.parseFloat(e.target.value) || 0 })}
                    />
                    <Input
                      label="Supplier Emission Factor (kgCO2e/kWh)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 0.3"
                      value={calculatorInputs.supplier_factor || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, supplier_factor: Number.parseFloat(e.target.value) || 0 })}
                      hint="Factor from your electricity supplier's contract or I-REC certificate"
                    />
                  </div>
                )}

                {selectedMethod === 'scope3_transport' && (
                  <>
                    <Input
                      label="Weight (tonnes)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 100"
                      value={calculatorInputs.weight || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, weight: Number.parseFloat(e.target.value) || 0 })}
                    />
                    <Input
                      label="Distance (km)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 500"
                      value={calculatorInputs.distance || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, distance: Number.parseFloat(e.target.value) || 0 })}
                    />
                    <Select
                      label="Transport Mode Factor (kgCO2e/tonne-km)"
                      options={[
                        { value: '0.107', label: 'Road Freight - 0.107 (DEFRA)' },
                        { value: '0.016', label: 'Rail Freight - 0.016 (DEFRA)' },
                        { value: '0.008', label: 'Sea Freight - 0.008 (DEFRA)' },
                        { value: '0.602', label: 'Air Freight - 0.602 (DEFRA)' },
                      ]}
                      value={String(calculatorInputs.mode_factor || '0.107')}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, mode_factor: Number.parseFloat(e.target.value) || 0.107 })}
                    />
                  </>
                )}

                {selectedMethod === 'scope3_purchased' && (
                  <>
                    <Input
                      label="Quantity (tonnes)"
                      type="number"
                      className="font-mono"
                      placeholder="e.g., 50"
                      value={calculatorInputs.quantity || ''}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, quantity: Number.parseFloat(e.target.value) || 0 })}
                    />
                    <Select
                      label="Material Emission Factor (kgCO2e/tonne)"
                      options={[
                        { value: '1950', label: 'Steel (BOF) - 1,950 (EU CBAM)' },
                        { value: '350', label: 'Steel (EAF) - 350 (EU CBAM)' },
                        { value: '15150', label: 'Aluminum (Primary) - 15,150 (EU CBAM)' },
                        { value: '1000', label: 'Aluminum (Recycled) - 1,000 (EU CBAM)' },
                        { value: '730', label: 'Cement - 730 (EU CBAM)' },
                        { value: '2070', label: 'Fertilizer (Urea) - 2,070 (EU CBAM)' },
                      ]}
                      value={String(calculatorInputs.material_factor || '1950')}
                      onChange={(e) => setCalculatorInputs({ ...calculatorInputs, material_factor: Number.parseFloat(e.target.value) || 1950 })}
                    />
                  </>
                )}

                <Button variant="primary" className="w-full" onClick={performCalculation}>
                  <Calculator className="w-4 h-4" />
                  Calculate Emissions
                </Button>
              </div>
            </Card>

            <Card variant={calculationResult !== null ? 'grass' : 'default'}>
              <CardHeader
                eyebrow="Step 3 · Audit Trace Output"
                title="Calculation Result"
                subtitle="GHG emissions in CO₂ equivalent"
              />
              <div className="flex flex-col items-center justify-center py-6">
                {calculationResult !== null ? (
                  <>
                    <p className="text-4xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100">
                      {calculationResult.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-sm font-mono text-earth-500 mt-1">kgCO₂e</p>
                    <p className="text-base font-mono font-semibold text-teal-700 dark:text-teal-300 mt-2">
                      = {formatTonnes(calculationResult / 1000, 4)} tCO₂e
                    </p>

                    {resultBreakdown && (
                      <div className="formula-block w-full mt-5 space-y-2">
                        <p className="text-[11px] uppercase tracking-wider text-earth-500">Traceability Ledger</p>
                        <p className="font-semibold text-teal-700 dark:text-teal-300">
                          {resultBreakdown.formula} = {calculationResult.toFixed(2)} kgCO₂e
                        </p>
                        <div className="space-y-1 pt-1 border-t border-earth-200 dark:border-earth-700">
                          {resultBreakdown.steps.map((step: string) => (
                            <p key={step} className="text-xs text-earth-600 dark:text-earth-400">
                              {step}
                            </p>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex gap-2 mt-5">
                      <Button variant="outline" size="sm">
                        <Save className="w-4 h-4" />
                        Save
                      </Button>
                      <Button variant="outline" size="sm">
                        <Download className="w-4 h-4" />
                        Export
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => {
                        setCalculationResult(null);
                        setResultBreakdown(null);
                      }}>
                        <RefreshCw className="w-4 h-4" />
                        Reset
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="text-center py-8">
                    <Calculator className="w-11 h-11 mx-auto text-earth-300 dark:text-earth-600 mb-3" />
                    <p className="text-sm text-earth-500 dark:text-earth-400">
                      Select a method and enter activity parameters to compute emissions
                    </p>
                  </div>
                )}
              </div>
            </Card>
          </div>

          <Card variant="default">
            <CardHeader
              eyebrow="Facility Coefficients"
              title="Custom Emission Factors"
              subtitle="Project-specific or supplier EPD factors"
              action={
                <Button variant="primary" size="sm" onClick={() => setShowCustomFactorForm(!showCustomFactorForm)}>
                  <Plus className="w-4 h-4" />
                  Add Factor
                </Button>
              }
            />
            {showCustomFactorForm && (
              <div className="p-4 bg-earth-50 dark:bg-earth-800 rounded-lg border border-earth-200 dark:border-earth-700 mt-2 mb-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Input
                    label="Factor Name"
                    placeholder="e.g., Local Grid Mix"
                    value={newFactor.name}
                    onChange={(e) => setNewFactor({ ...newFactor, name: e.target.value })}
                  />
                  <Select
                    label="Category"
                    options={[
                      { value: 'electricity', label: 'Electricity' },
                      { value: 'fuel', label: 'Fuel' },
                      { value: 'transport', label: 'Transport' },
                      { value: 'material', label: 'Material' },
                    ]}
                    value={newFactor.category}
                    onChange={(e) => setNewFactor({ ...newFactor, category: e.target.value })}
                  />
                  <Input
                    label="Factor Value"
                    type="number"
                    className="font-mono"
                    placeholder="e.g., 0.45"
                    value={newFactor.factor}
                    onChange={(e) => setNewFactor({ ...newFactor, factor: e.target.value })}
                  />
                  <Input
                    label="Unit"
                    placeholder="e.g., kgCO2e/kWh"
                    value={newFactor.unit}
                    onChange={(e) => setNewFactor({ ...newFactor, unit: e.target.value })}
                  />
                  <Input
                    label="Source"
                    placeholder="e.g., Internal Audit"
                    value={newFactor.source}
                    onChange={(e) => setNewFactor({ ...newFactor, source: e.target.value })}
                  />
                  <Input
                    label="Region"
                    placeholder="e.g., Thailand"
                    value={newFactor.region}
                    onChange={(e) => setNewFactor({ ...newFactor, region: e.target.value })}
                  />
                </div>
                <div className="flex justify-end gap-2 mt-4">
                  <Button variant="ghost" size="sm" onClick={() => setShowCustomFactorForm(false)}>Cancel</Button>
                  <Button variant="primary" size="sm" onClick={addCustomFactor}>
                    <Save className="w-4 h-4" />
                    Save Factor
                  </Button>
                </div>
              </div>
            )}
            <div className="table-container mt-2">
              <table className="table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Category</th>
                    <th className="text-right font-mono">Factor</th>
                    <th>Unit</th>
                    <th>Source</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customFactors.map((factor) => (
                    <tr key={factor.id}>
                      <td className="font-medium text-earth-900 dark:text-earth-100">{factor.name}</td>
                      <td><Badge variant="default" size="sm">{factor.category}</Badge></td>
                      <td className="text-right font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-300">
                        {formatFactor(factor.factor, 4)}
                      </td>
                      <td className="font-mono text-xs text-earth-600 dark:text-earth-300">{factor.unit}</td>
                      <td className="text-xs text-earth-500">{factor.source}</td>
                      <td>
                        <div className="flex gap-1">
                          <Button variant="ghost" size="sm"><Edit className="w-4 h-4" /></Button>
                          <Button variant="ghost" size="sm" onClick={() => deleteCustomFactor(factor.id)}>
                            <Trash2 className="w-4 h-4 text-red-500" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {customFactors.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-earth-500">
                        No custom factors defined. Click "Add Factor" to create one.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </motion.div>
      )}

      {activeTab === 'batch' && (
        <motion.div variants={item} className="space-y-5">
          <Card variant="default">
            <CardHeader
              eyebrow="Automated Batch Engine"
              title="Batch Calculation"
              subtitle="Calculate emissions for all pending activities in a project boundary"
            />
            <div className="space-y-5 mt-2">
              <Select
                label="Select Project"
                options={[
                  { value: '', label: 'Choose a project...' },
                  ...batchProjects.map((p) => ({
                    value: p.id,
                    label: `${p.name} (${p.pendingActivities} activities)`,
                  })),
                ]}
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
              />

              {selectedBatchProject ? (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <Card variant="default" padding="sm">
                      <p className="text-[11px] font-mono uppercase tracking-wider text-teal-700">Scope 1</p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100 mt-1">{selectedBatchProject.scope1}</p>
                      <p className="text-xs text-earth-500">activities</p>
                    </Card>
                    <Card variant="default" padding="sm">
                      <p className="text-[11px] font-mono uppercase tracking-wider text-sky-700">Scope 2</p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100 mt-1">{selectedBatchProject.scope2}</p>
                      <p className="text-xs text-earth-500">activities</p>
                    </Card>
                    <Card variant="default" padding="sm">
                      <p className="text-[11px] font-mono uppercase tracking-wider text-amber-700">Scope 3</p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100 mt-1">{selectedBatchProject.scope3}</p>
                      <p className="text-xs text-earth-500">activities</p>
                    </Card>
                    <Card variant="default" padding="sm">
                      <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500">Est. Total</p>
                      <p className="text-2xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-300 mt-1">
                        {formatTonnes(selectedBatchProject.estimatedEmissions)}
                      </p>
                      <p className="text-xs font-mono text-earth-500">tCO₂e</p>
                    </Card>
                  </div>

                  <div className="p-4 bg-earth-50 dark:bg-earth-800 rounded-lg border border-earth-200 dark:border-earth-700">
                    <h4 className="text-xs font-mono uppercase tracking-wider text-earth-500 mb-3">Batch Controls</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="flex items-center justify-between p-3 bg-white dark:bg-earth-900 rounded-lg border border-earth-200 dark:border-earth-700">
                        <span className="text-sm text-earth-700 dark:text-earth-300">Use verified emission factors only</span>
                        <Toggle checked={true} onChange={() => {}} />
                      </div>
                      <div className="flex items-center justify-between p-3 bg-white dark:bg-earth-900 rounded-lg border border-earth-200 dark:border-earth-700">
                        <span className="text-sm text-earth-700 dark:text-earth-300">Include uncertainty analysis</span>
                        <Toggle checked={false} onChange={() => {}} />
                      </div>
                      <div className="flex items-center justify-between p-3 bg-white dark:bg-earth-900 rounded-lg border border-earth-200 dark:border-earth-700">
                        <span className="text-sm text-earth-700 dark:text-earth-300">Generate detailed breakdown</span>
                        <Toggle checked={true} onChange={() => {}} />
                      </div>
                      <div className="flex items-center justify-between p-3 bg-white dark:bg-earth-900 rounded-lg border border-earth-200 dark:border-earth-700">
                        <span className="text-sm text-earth-700 dark:text-earth-300">Auto-save to history</span>
                        <Toggle checked={true} onChange={() => {}} />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button variant="outline" size="sm">
                      <FileText className="w-4 h-4" />
                      Preview Calculations
                    </Button>
                    <Button variant="primary" size="sm">
                      <Play className="w-4 h-4" />
                      Start Batch Calculation
                    </Button>
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center justify-center py-10">
                  <Play className="w-10 h-10 text-earth-300 dark:text-earth-600 mb-2" />
                  <p className="text-sm text-earth-500">Select a project to start batch calculation</p>
                </div>
              )}
            </div>
          </Card>
        </motion.div>
      )}

      {activeTab === 'history' && (
        <motion.div variants={item}>
          <Card variant="default">
            <CardHeader
              eyebrow="Immutable Runs"
              title="Calculation History"
              subtitle={`${calculationHistory.length} saved calculation runs`}
              action={
                <div className="flex gap-2">
                  <Button variant="outline" size="sm">
                    <Download className="w-4 h-4" />
                    Export All
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void loadData()}>
                    <RefreshCw className="w-4 h-4" />
                    Refresh
                  </Button>
                </div>
              }
            />
            <div className="space-y-2.5 mt-2">
              {calculationHistory.map((calc) => (
                <div
                  key={calc.id}
                  className="border border-earth-200 dark:border-earth-700 rounded-lg overflow-hidden"
                >
                  <button
                    type="button"
                    className="w-full p-3.5 flex items-center justify-between hover:bg-earth-50 dark:hover:bg-earth-800/60 transition-colors"
                    onClick={() => setExpandedHistory(expandedHistory === calc.id ? null : calc.id)}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-earth-100 dark:bg-earth-800 border border-earth-200 dark:border-earth-700 flex items-center justify-center">
                        {renderHistoryMethodIcon(calc.method)}
                      </div>
                      <div className="text-left">
                        <p className="font-medium text-sm text-earth-900 dark:text-earth-100">{calc.name}</p>
                        <p className="text-xs text-earth-500">{calc.project}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="font-mono tabular-nums font-semibold text-sm text-teal-700 dark:text-teal-300">
                          {calc.result.toLocaleString('en-US')} {calc.resultUnit}
                        </p>
                        <p className="text-[11px] font-mono text-earth-500">{formatDate(calc.calculatedAt)}</p>
                      </div>
                      {calc.status === 'completed' ? (
                        <Badge variant="grass" size="sm">
                          <CheckCircle className="w-3 h-3" />
                          Completed
                        </Badge>
                      ) : (
                        <Badge variant="warning" size="sm">
                          <Clock className="w-3 h-3" />
                          Processing
                        </Badge>
                      )}
                      {expandedHistory === calc.id ? <ChevronUp className="w-4 h-4 text-earth-400" /> : <ChevronDown className="w-4 h-4 text-earth-400" />}
                    </div>
                  </button>
                  {expandedHistory === calc.id && (
                    <div className="p-4 bg-earth-50 dark:bg-earth-800/60 border-t border-earth-200 dark:border-earth-700">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                        <div>
                          <p className="text-xs font-mono uppercase text-earth-500 mb-1">Method</p>
                          <p className="text-earth-900 dark:text-earth-100">
                            {calculationMethods[calc.method as keyof typeof calculationMethods]?.name || calc.method}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-mono uppercase text-earth-500 mb-1">Inputs</p>
                          <p className="font-mono text-xs text-earth-700 dark:text-earth-300">
                            {Object.entries(calc.inputs).map(([k, v]) => `${k}: ${v}`).join(', ') || 'Project snapshot'}
                          </p>
                        </div>
                        <div>
                          <p className="text-xs font-mono uppercase text-earth-500 mb-1">Calculated By</p>
                          <p className="text-earth-900 dark:text-earth-100">{calc.calculatedBy}</p>
                        </div>
                      </div>
                      {calc.notes && (
                        <div className="mt-3 p-3 bg-white dark:bg-earth-900 rounded-lg border border-earth-200 dark:border-earth-700 text-xs text-earth-600 dark:text-earth-300">
                          <Info className="w-3.5 h-3.5 inline mr-1.5" />
                          {calc.notes}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {calculationHistory.length === 0 && (
                <p className="text-center py-8 text-sm text-earth-500">
                  No saved calculation runs recorded yet.
                </p>
              )}
            </div>
          </Card>
        </motion.div>
      )}
    </motion.div>
  );
};

export default Calculations;
