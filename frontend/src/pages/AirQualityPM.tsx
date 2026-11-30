import React, { useCallback, useEffect, useId, useState } from 'react';
import {
  Wind,
  Factory,
  Calculator,
  Upload,
  RefreshCw,
  Trash2,
  Download,
  ShieldCheck,
  AlertTriangle,
  Activity as ActivityIcon,
  Plus,
} from 'lucide-react';
import { Card, CardHeader, StatCard } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from '@/components/ui/Table';
import { particulatesApi } from '@/lib/api';
import { useAppStore } from '@/store/appStore';
import {
  THAILAND_PCD_LIMITS,
  formatDustConcentration,
  formatParticulateMass,
} from '@/lib/carbonFormat';

interface ParticulateFactorOption {
  id: string;
  processName: string;
  activityType: string;
  unit: string;
  pm10FactorKg: number;
  pm25FactorKg: number;
  source: string;
  defaultControl: string;
}

interface ControlTechOption {
  id: string;
  name: string;
  pm10EfficiencyPct: number;
  pm25EfficiencyPct: number;
  description: string;
}

interface MeasurementRow {
  id: string;
  stationName: string;
  measurementType: string;
  pm25UgM3: number | null;
  pm10UgM3: number | null;
  stackPmMgNm3: number | null;
  stackFlowNm3Hr: number | null;
  operatingHours: number | null;
  pm25KgEstimated: number | null;
  pm10KgEstimated: number | null;
  controlTechnology: string;
  dataSource: string;
  periodStart: string | null;
  periodEnd: string | null;
  compliance?: {
    overallStatus: 'compliant' | 'warning' | 'exceeded' | 'unknown';
  };
  createdAt: string;
}

interface ProjectPmSummary {
  projectId: string;
  activityCount: number;
  calculatedActivityCount: number;
  measurementCount: number;
  activityPm25Kg: number;
  activityPm10Kg: number;
  stackPm25Kg: number;
  stackPm10Kg: number;
  totalPm25Kg: number;
  totalPm10Kg: number;
  totalPm25Tonnes: number;
  totalPm10Tonnes: number;
  ambientAverage: {
    pm25UgM3: number | null;
    pm10UgM3: number | null;
    sampleCount: number;
    compliance: {
      overallStatus: 'compliant' | 'warning' | 'exceeded' | 'unknown';
      pm25: { status: string; ratioToPcdPct: number | null };
      pm10: { status: string; ratioToPcdPct: number | null };
    };
  };
  byActivityType: Array<{
    activityType: string;
    pm25Kg: number;
    pm10Kg: number;
    count: number;
  }>;
}

interface EstimateResult {
  factorId?: string;
  matchedProcess?: string;
  source?: string;
  unit?: string;
  pm25FactorKg?: number;
  pm10FactorKg?: number;
  pm25ControlEfficiencyPct?: number;
  pm10ControlEfficiencyPct?: number;
  uncontrolledPm25Kg?: number;
  uncontrolledPm10Kg?: number;
  pm25Kg?: number;
  pm10Kg?: number;
  pm25Formula?: string;
  pm10Formula?: string;
}

const DEFAULT_FACTORS: ParticulateFactorOption[] = [
  { id: 'bagasse_boiler', processName: 'Bagasse-Fired Boiler (Sugar Mill CHP)', activityType: 'stationary_combustion', unit: 'tonne', pm10FactorKg: 7.8, pm25FactorKg: 4.2, source: 'US EPA AP-42 Ch. 9.10.1', defaultControl: 'wet_scrubber' },
  { id: 'coal_boiler', processName: 'Coal Industrial Boiler', activityType: 'stationary_combustion', unit: 'tonne', pm10FactorKg: 23.0, pm25FactorKg: 6.0, source: 'US EPA AP-42 Ch. 1.1', defaultControl: 'esp' },
  { id: 'diesel_generator', processName: 'Stationary Diesel Engine / Generator', activityType: 'stationary_combustion', unit: 'liters', pm10FactorKg: 0.0025, pm25FactorKg: 0.0024, source: 'US EPA AP-42 Ch. 3.3', defaultControl: 'none' },
  { id: 'cement_clinker_kiln', processName: 'Cement Clinker Rotary Kiln', activityType: 'process_emissions', unit: 'tonne', pm10FactorKg: 65.0, pm25FactorKg: 28.0, source: 'US EPA AP-42 Ch. 11.6', defaultControl: 'baghouse' },
  { id: 'steel_eaf', processName: 'Electric Arc Furnace (EAF) Steelmaking', activityType: 'process_emissions', unit: 'tonne', pm10FactorKg: 18.0, pm25FactorKg: 12.5, source: 'US EPA AP-42 Ch. 12.5', defaultControl: 'baghouse' },
  { id: 'sugarcane_open_burning', processName: 'Sugarcane Field Open Burning', activityType: 'open_burning', unit: 'tonne', pm10FactorKg: 8.5, pm25FactorKg: 7.2, source: 'US EPA AP-42 Ch. 2.5 / Thai PCD', defaultControl: 'none' },
];

const DEFAULT_CONTROLS: ControlTechOption[] = [
  { id: 'none', name: 'Uncontrolled (No Abatement)', pm10EfficiencyPct: 0, pm25EfficiencyPct: 0, description: '0% capture' },
  { id: 'cyclone', name: 'Cyclone / Multi-cyclone', pm10EfficiencyPct: 75, pm25EfficiencyPct: 25, description: 'Coarse fly-ash collector' },
  { id: 'wet_scrubber', name: 'Wet Scrubber (Venturi / Spray)', pm10EfficiencyPct: 95, pm25EfficiencyPct: 85, description: 'Boiler flue-gas scrubbing' },
  { id: 'esp', name: 'Electrostatic Precipitator (ESP)', pm10EfficiencyPct: 98, pm25EfficiencyPct: 94, description: 'High-efficiency electrostatic trap' },
  { id: 'baghouse', name: 'Fabric Filter (Baghouse)', pm10EfficiencyPct: 99.5, pm25EfficiencyPct: 98.5, description: 'Submicron PM2.5 filtration' },
];

const STATUS_BADGE_VARIANTS: Record<string, 'success' | 'warning' | 'error' | 'default'> = {
  compliant: 'success',
  warning: 'warning',
  exceeded: 'error',
  unknown: 'default',
};

const STATUS_LABELS: Record<string, string> = {
  compliant: 'PCD Compliant',
  warning: 'Near Limit (≥80%)',
  exceeded: 'PCD Exceeded',
  unknown: 'No Sample',
};

const SAMPLE_CSV = [
  'station_name,measurement_type,pm25_ug_m3,pm10_ug_m3,stack_pm_mg_nm3,stack_flow_nm3_hr,operating_hours,control_technology,period_start,period_end,data_source',
  'North Perimeter Station,ambient_24h,24.5,68.2,,,,,2026-11-01,2026-11-30,PCD-Sensor',
  'Boiler Stack #1,stack_cems,,,42.5,28000,720,wet_scrubber,2026-11-01,2026-11-30,Stack-CEMS',
].join('\n');

function parseOptionalNumber(raw?: string): number | undefined {
  if (!raw || !raw.trim()) return undefined;
  const val = Number.parseFloat(raw.trim());
  return Number.isFinite(val) ? val : undefined;
}

export function parseParticulateCsv(csvText: string): Array<Record<string, unknown>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const rows: Array<Record<string, unknown>> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    const cell = (name: string): string => {
      const idx = headers.indexOf(name);
      return idx >= 0 && cols[idx] !== undefined ? cols[idx].trim() : '';
    };
    const stationName = cell('station_name') || cell('stationname') || `Station ${i}`;
    rows.push({
      stationName,
      measurementType: cell('measurement_type') || cell('measurementtype') || 'ambient_24h',
      pm25UgM3: parseOptionalNumber(cell('pm25_ug_m3') || cell('pm25ugm3')),
      pm10UgM3: parseOptionalNumber(cell('pm10_ug_m3') || cell('pm10ugm3')),
      stackPmMgNm3: parseOptionalNumber(cell('stack_pm_mg_nm3') || cell('stackpmmgnm3')),
      stackFlowNm3Hr: parseOptionalNumber(cell('stack_flow_nm3_hr') || cell('stackflownm3hr')),
      operatingHours: parseOptionalNumber(cell('operating_hours') || cell('operatinghours')),
      controlTechnology: cell('control_technology') || cell('controltechnology') || 'none',
      periodStart: cell('period_start') || null,
      periodEnd: cell('period_end') || null,
      dataSource: cell('data_source') || 'csv_import',
    });
  }
  return rows;
}

export const AirQualityPM: React.FC = () => {
  const currentProject = useAppStore((state) => state.currentProject);
  const csvTextareaId = useId();
  const [factors, setFactors] = useState<ParticulateFactorOption[]>(DEFAULT_FACTORS);
  const [controls, setControls] = useState<ControlTechOption[]>(DEFAULT_CONTROLS);
  const [summary, setSummary] = useState<ProjectPmSummary | null>(null);
  const [measurements, setMeasurements] = useState<MeasurementRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Process Estimator State
  const [selectedFactorId, setSelectedFactorId] = useState<string>('bagasse_boiler');
  const [processQuantity, setProcessQuantity] = useState<string>('1000');
  const [selectedControl, setSelectedControl] = useState<string>('wet_scrubber');
  const [customEffPm25, setCustomEffPm25] = useState<string>('');
  const [estimateResult, setEstimateResult] = useState<EstimateResult | null>(null);

  // Ambient / Stack Entry State
  const [stationName, setStationName] = useState('Factory Perimeter North');
  const [measurementType, setMeasurementType] = useState('ambient_24h');
  const [pm25UgM3, setPm25UgM3] = useState('28.4');
  const [pm10UgM3, setPm10UgM3] = useState('72.0');
  const [stackPmMgNm3, setStackPmMgNm3] = useState('');
  const [stackFlowNm3Hr, setStackFlowNm3Hr] = useState('');
  const [operatingHours, setOperatingHours] = useState('');
  const [dataSource, setDataSource] = useState('PCD-Average');

  // CSV Import State
  const [csvText, setCsvText] = useState(SAMPLE_CSV);

  const loadStandards = useCallback(async () => {
    try {
      const res = await particulatesApi.getStandards();
      const payload = res.data as {
        emissionFactors?: ParticulateFactorOption[];
        controlTechnologies?: ControlTechOption[];
      } | undefined;
      if (res.success && payload?.emissionFactors?.length) {
        setFactors(payload.emissionFactors);
      }
      if (res.success && payload?.controlTechnologies?.length) {
        setControls(payload.controlTechnologies);
      }
    } catch {
      // Retain built-in defaults if offline
    }
  }, []);

  const loadProjectData = useCallback(async () => {
    if (!currentProject?.id) {
      setSummary(null);
      setMeasurements([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sumRes, measRes] = await Promise.all([
        particulatesApi.getProjectSummary(currentProject.id),
        particulatesApi.listMeasurements(currentProject.id),
      ]);
      if (sumRes.success && sumRes.data) {
        setSummary(sumRes.data as ProjectPmSummary);
      }
      if (measRes.success && Array.isArray(measRes.data)) {
        setMeasurements(measRes.data as MeasurementRow[]);
      }
    } catch {
      setError('Could not load project particulate matter inventory');
    } finally {
      setLoading(false);
    }
  }, [currentProject?.id]);

  useEffect(() => {
    void loadStandards();
  }, [loadStandards]);

  useEffect(() => {
    void loadProjectData();
  }, [loadProjectData]);

  const runProcessEstimate = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    const chosenFactor = factors.find((f) => f.id === selectedFactorId) || factors[0];
    const qty = Number.parseFloat(processQuantity) || 0;
    const customEff = parseOptionalNumber(customEffPm25);

    try {
      const res = await particulatesApi.estimate({
        mode: 'process',
        factorId: chosenFactor.id,
        activityType: chosenFactor.activityType,
        unit: chosenFactor.unit,
        quantity: qty,
        controlTechnology: selectedControl,
        customPm25ControlEfficiencyPct: customEff,
      });
      if (res.success && res.data) {
        setEstimateResult(res.data as EstimateResult);
      } else {
        setError(res.error || 'Failed to estimate particulate emissions');
      }
    } catch {
      const ctrl = controls.find((c) => c.id === selectedControl) || controls[0];
      const eff25 = customEff ?? ctrl.pm25EfficiencyPct;
      const eff10 = ctrl.pm10EfficiencyPct;
      const unctrl25 = qty * chosenFactor.pm25FactorKg;
      const unctrl10 = qty * chosenFactor.pm10FactorKg;
      const pm25Kg = Number((unctrl25 * (1 - eff25 / 100)).toFixed(4));
      const pm10Kg = Number((unctrl10 * (1 - eff10 / 100)).toFixed(4));
      setEstimateResult({
        factorId: chosenFactor.id,
        matchedProcess: chosenFactor.processName,
        source: chosenFactor.source,
        unit: chosenFactor.unit,
        pm25FactorKg: chosenFactor.pm25FactorKg,
        pm10FactorKg: chosenFactor.pm10FactorKg,
        pm25ControlEfficiencyPct: eff25,
        pm10ControlEfficiencyPct: eff10,
        uncontrolledPm25Kg: Number(unctrl25.toFixed(4)),
        uncontrolledPm10Kg: Number(unctrl10.toFixed(4)),
        pm25Kg,
        pm10Kg,
        pm25Formula: `${qty} × ${chosenFactor.pm25FactorKg} × (1 - ${eff25}/100) = ${pm25Kg} kg PM2.5`,
        pm10Formula: `${qty} × ${chosenFactor.pm10FactorKg} × (1 - ${eff10}/100) = ${pm10Kg} kg PM10`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRecalculateProject = async () => {
    if (!currentProject?.id) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await particulatesApi.calculateProjectAll(currentProject.id);
      if (res.success) {
        const data = res.data as { updatedCount?: number } | undefined;
        setNotice(`Recalculated PM2.5 & PM10 for ${data?.updatedCount ?? 0} project activities.`);
        await loadProjectData();
      } else {
        setError(res.error || 'Could not recalculate project PM');
      }
    } catch {
      setError('Failed to recalculate project particulate emissions');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEstimateAsMeasurement = async () => {
    if (!currentProject?.id || !estimateResult) return;
    setBusy(true);
    setError(null);
    try {
      const res = await particulatesApi.createMeasurement(currentProject.id, {
        stationName: estimateResult.matchedProcess || 'Process Estimate',
        measurementType: 'process_estimate',
        pm25KgEstimated: estimateResult.pm25Kg,
        pm10KgEstimated: estimateResult.pm10Kg,
        controlTechnology: selectedControl,
        dataSource: estimateResult.source || 'AP-42 Estimate',
      });
      if (res.success) {
        setNotice('Saved process PM estimate to project ledger.');
        await loadProjectData();
      } else {
        setError(res.error || 'Could not save estimate');
      }
    } catch {
      setError('Failed to save process PM estimate');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMeasurement = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!currentProject?.id) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await particulatesApi.createMeasurement(currentProject.id, {
        stationName: stationName.trim(),
        measurementType,
        pm25UgM3: parseOptionalNumber(pm25UgM3),
        pm10UgM3: parseOptionalNumber(pm10UgM3),
        stackPmMgNm3: parseOptionalNumber(stackPmMgNm3),
        stackFlowNm3Hr: parseOptionalNumber(stackFlowNm3Hr),
        operatingHours: parseOptionalNumber(operatingHours),
        controlTechnology: selectedControl,
        dataSource,
      });
      if (res.success) {
        setNotice('Recorded particulate monitoring sample.');
        await loadProjectData();
      } else {
        setError(res.error || 'Failed to record measurement');
      }
    } catch {
      setError('Failed to save particulate measurement');
    } finally {
      setBusy(false);
    }
  };

  const handleCsvImport = async () => {
    if (!currentProject?.id) return;
    const rows = parseParticulateCsv(csvText);
    if (rows.length === 0) {
      setError('Please provide CSV with a header row and at least one measurement row.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await particulatesApi.importMeasurements(currentProject.id, rows);
      if (res.success) {
        const data = res.data as { importedCount?: number } | undefined;
        setNotice(`Imported ${data?.importedCount ?? rows.length} dust measurement rows.`);
        await loadProjectData();
      } else {
        setError(res.error || 'CSV import failed');
      }
    } catch {
      setError('Failed to import particulate CSV');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMeasurement = async (id: string) => {
    if (!currentProject?.id) return;
    setBusy(true);
    try {
      await particulatesApi.deleteMeasurement(currentProject.id, id);
      await loadProjectData();
    } catch {
      setError('Failed to delete measurement');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    const blob = new Blob([SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'clean-air-pm-template.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const ambientStatus = summary?.ambientAverage.compliance.overallStatus || 'unknown';
  const ambientStatusVariant = STATUS_BADGE_VARIANTS[ambientStatus] || 'default';
  const ambientStatusLabel = STATUS_LABELS[ambientStatus] || 'No Sample';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <Badge variant="info" size="sm">Thailand Clean Air Act · พ.ร.บ. อากาศสะอาด</Badge>
            <Badge variant={ambientStatusVariant} size="sm">{ambientStatusLabel}</Badge>
          </div>
          <h1 className="text-2xl font-bold text-earth-900 dark:text-earth-50 tracking-tight">
            Particulate Matter Accounting (PM2.5 &amp; PM10)
          </h1>
          <p className="text-sm text-earth-600 dark:text-earth-400 mt-1">
            Estimate production dust via US EPA AP-42 / EMEP-EEA factors, abatement control efficiencies, stack CEMS, and Thailand PCD ambient averages (PRTR-ready).
          </p>
        </div>
        <Button
          variant="primary"
          size="sm"
          loading={busy}
          disabled={!currentProject?.id}
          onClick={() => void handleRecalculateProject()}
        >
          <RefreshCw className="w-4 h-4" />
          Recalculate Project PM
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-teal-300 bg-teal-50 px-4 py-3 text-sm text-teal-800 dark:border-teal-800 dark:bg-teal-950/30 dark:text-teal-200">
          {notice}
        </div>
      )}

      {/* Project KPI Telemetry Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total PM2.5 Inventory"
          value={formatParticulateMass(summary?.totalPm25Kg ?? 0)}
          subvalue={`${summary?.activityCount ?? 0} activities · ${summary?.stackPm25Kg ?? 0} kg stack CEMS`}
          icon={<Wind className="w-5 h-5" />}
        />
        <StatCard
          title="Total PM10 Inventory"
          value={formatParticulateMass(summary?.totalPm10Kg ?? 0)}
          subvalue="Controlled direct process + combustion"
          icon={<Factory className="w-5 h-5" />}
        />
        <StatCard
          title="Ambient Avg PM2.5"
          value={formatDustConcentration(summary?.ambientAverage.pm25UgM3)}
          subvalue={`Thai PCD 24h limit: ${THAILAND_PCD_LIMITS.pm25_24h} µg/m³`}
          icon={<ShieldCheck className="w-5 h-5" />}
        />
        <StatCard
          title="Ambient Avg PM10"
          value={formatDustConcentration(summary?.ambientAverage.pm10UgM3)}
          subvalue={`Thai PCD 24h limit: ${THAILAND_PCD_LIMITS.pm10_24h} µg/m³ · Stack ≤ ${THAILAND_PCD_LIMITS.stack_biomass_mg_nm3} mg/Nm³`}
          icon={<AlertTriangle className="w-5 h-5" />}
        />
      </div>

      <Tabs defaultValue="estimator">
        <TabsList>
          <TabsTrigger value="estimator" icon={<Calculator className="w-4 h-4" />}>
            Process PM Estimator
          </TabsTrigger>
          <TabsTrigger value="monitoring" icon={<ActivityIcon className="w-4 h-4" />}>
            Ambient Avg &amp; Stack CEMS
          </TabsTrigger>
          <TabsTrigger value="import" icon={<Upload className="w-4 h-4" />}>
            Import Dust Averages (CSV)
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: PROCESS ESTIMATOR */}
        <TabsContent value="estimator">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mt-4">
            <Card className="lg:col-span-6">
              <CardHeader
                title="Production &amp; Combustion Dust Estimator"
                subtitle="AP-42 / EMEP-EEA uncontrolled emission factors with abatement reduction"
              />
              <div className="space-y-4">
                <Select
                  label="Process / Fuel Source"
                  value={selectedFactorId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedFactorId(nextId);
                    const found = factors.find((f) => f.id === nextId);
                    if (found) setSelectedControl(found.defaultControl);
                  }}
                  options={factors.map((f) => ({
                    value: f.id,
                    label: `${f.processName} (${f.pm25FactorKg} PM2.5 / ${f.pm10FactorKg} PM10 kg/${f.unit})`,
                  }))}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Activity Quantity"
                    type="number"
                    min="0"
                    step="any"
                    value={processQuantity}
                    onChange={(e) => setProcessQuantity(e.target.value)}
                  />
                  <Select
                    label="Control / Abatement Device"
                    value={selectedControl}
                    onChange={(e) => setSelectedControl(e.target.value)}
                    options={controls.map((c) => ({
                      value: c.id,
                      label: `${c.name} (${c.pm25EfficiencyPct}% PM2.5)`,
                    }))}
                  />
                </div>

                <Input
                  label="Custom PM2.5 Capture Efficiency % (Optional override)"
                  type="number"
                  min="0"
                  max="99.9"
                  step="0.1"
                  placeholder="Leave blank to use standard device efficiency"
                  value={customEffPm25}
                  onChange={(e) => setCustomEffPm25(e.target.value)}
                />

                <div className="flex flex-wrap gap-3 pt-2">
                  <Button
                    variant="primary"
                    loading={busy}
                    onClick={() => void runProcessEstimate()}
                  >
                    <Calculator className="w-4 h-4" />
                    Estimate PM2.5 &amp; PM10
                  </Button>
                  {estimateResult && currentProject?.id && (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleSaveEstimateAsMeasurement()}
                    >
                      <Plus className="w-4 h-4" />
                      Save to Project Ledger
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            <Card className="lg:col-span-6">
              <CardHeader
                title="Scientific Calculation Breakdown"
                subtitle="Equation: E_PM = Activity × EF_uncontrolled × (1 − η / 100)"
              />
              {estimateResult ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 dark:border-teal-800 dark:bg-teal-950/30">
                      <p className="text-xs font-medium text-teal-800 dark:text-teal-300">Controlled PM2.5</p>
                      <p className="mt-1 font-mono text-xl font-bold tabular-nums text-teal-900 dark:text-teal-100">
                        {formatParticulateMass(estimateResult.pm25Kg ?? 0)}
                      </p>
                      <p className="text-[11px] font-mono text-earth-500 mt-1">
                        Uncontrolled: {formatParticulateMass(estimateResult.uncontrolledPm25Kg ?? 0)} (-{estimateResult.pm25ControlEfficiencyPct}%)
                      </p>
                    </div>
                    <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 dark:border-sky-800 dark:bg-sky-950/30">
                      <p className="text-xs font-medium text-sky-800 dark:text-sky-300">Controlled PM10</p>
                      <p className="mt-1 font-mono text-xl font-bold tabular-nums text-sky-900 dark:text-sky-100">
                        {formatParticulateMass(estimateResult.pm10Kg ?? 0)}
                      </p>
                      <p className="text-[11px] font-mono text-earth-500 mt-1">
                        Uncontrolled: {formatParticulateMass(estimateResult.uncontrolledPm10Kg ?? 0)} (-{estimateResult.pm10ControlEfficiencyPct}%)
                      </p>
                    </div>
                  </div>
                  <div className="rounded-lg border border-earth-200 bg-earth-50 p-3 font-mono text-xs space-y-1.5 dark:border-earth-700 dark:bg-earth-900/40">
                    <p className="text-earth-700 dark:text-earth-200">{estimateResult.pm25Formula}</p>
                    <p className="text-earth-700 dark:text-earth-200">{estimateResult.pm10Formula}</p>
                    <p className="text-[11px] text-earth-500">Source: {estimateResult.source}</p>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-earth-300 p-6 text-center text-sm text-earth-500 dark:border-earth-700">
                  Run an estimate to inspect controlled vs. uncontrolled PM2.5 and PM10 mass formulas.
                </div>
              )}
            </Card>
          </div>
        </TabsContent>

        {/* TAB 2: AMBIENT AVERAGE & STACK CEMS */}
        <TabsContent value="monitoring">
          <div className="space-y-6 mt-4">
            <Card>
              <CardHeader
                title="Record Ambient Average or Stack CEMS Sample"
                subtitle="Supports 24-hour / annual perimeter µg/m³ averages and continuous stack emission mass conversion"
              />
              <form className="grid grid-cols-1 md:grid-cols-4 gap-4" onSubmit={(e) => void handleCreateMeasurement(e)}>
                <Input
                  label="Station / Stack Name"
                  required
                  value={stationName}
                  onChange={(e) => setStationName(e.target.value)}
                />
                <Select
                  label="Measurement Type"
                  value={measurementType}
                  onChange={(e) => setMeasurementType(e.target.value)}
                  options={[
                    { value: 'ambient_24h', label: 'Ambient 24-hr Average (µg/m³)' },
                    { value: 'ambient_annual', label: 'Ambient Annual Average (µg/m³)' },
                    { value: 'stack_cems', label: 'Stack CEMS (mg/Nm³ + Flow)' },
                    { value: 'process_estimate', label: 'Manual Process Mass Estimate' },
                  ]}
                />
                <Input
                  label="PM2.5 (µg/m³)"
                  type="number"
                  step="any"
                  value={pm25UgM3}
                  onChange={(e) => setPm25UgM3(e.target.value)}
                />
                <Input
                  label="PM10 (µg/m³)"
                  type="number"
                  step="any"
                  value={pm10UgM3}
                  onChange={(e) => setPm10UgM3(e.target.value)}
                />
                <Input
                  label="Stack PM (mg/Nm³)"
                  type="number"
                  step="any"
                  placeholder="Optional for CEMS"
                  value={stackPmMgNm3}
                  onChange={(e) => setStackPmMgNm3(e.target.value)}
                />
                <Input
                  label="Stack Flow (Nm³/hr)"
                  type="number"
                  step="any"
                  placeholder="e.g. 28000"
                  value={stackFlowNm3Hr}
                  onChange={(e) => setStackFlowNm3Hr(e.target.value)}
                />
                <Input
                  label="Operating Hours"
                  type="number"
                  step="any"
                  placeholder="e.g. 720"
                  value={operatingHours}
                  onChange={(e) => setOperatingHours(e.target.value)}
                />
                <Input
                  label="Data Source"
                  value={dataSource}
                  onChange={(e) => setDataSource(e.target.value)}
                />
                <div className="md:col-span-4 flex justify-end">
                  <Button type="submit" variant="primary" loading={busy} disabled={!currentProject?.id}>
                    <Plus className="w-4 h-4" />
                    Record Monitoring Entry
                  </Button>
                </div>
              </form>
            </Card>

            <Card>
              <CardHeader
                title="Monitoring &amp; Stack CEMS Ledger"
                subtitle={loading ? 'Refreshing particulate records...' : `${measurements.length} recorded monitoring entries`}
              />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Station / Stack</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead className="text-right">PM2.5 (µg/m³)</TableHead>
                    <TableHead className="text-right">PM10 (µg/m³)</TableHead>
                    <TableHead className="text-right">Est. PM2.5 / PM10</TableHead>
                    <TableHead>PCD Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {measurements.length === 0 ? (
                    <TableEmpty
                      colSpan={7}
                      title="No particulate monitoring entries yet"
                      description="Add an ambient 24-hr/annual average, stack CEMS reading, or import a CSV dataset."
                    />
                  ) : (
                    measurements.map((row) => {
                      const status = row.compliance?.overallStatus || 'unknown';
                      return (
                        <TableRow key={row.id}>
                          <TableCell className="font-medium">{row.stationName}</TableCell>
                          <TableCell className="font-mono text-xs">{row.measurementType}</TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatDustConcentration(row.pm25UgM3)}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums">
                            {formatDustConcentration(row.pm10UgM3)}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-xs">
                            {row.pm25KgEstimated !== null || row.pm10KgEstimated !== null
                              ? `${formatParticulateMass(row.pm25KgEstimated ?? 0)} / ${formatParticulateMass(row.pm10KgEstimated ?? 0)}`
                              : '—'}
                          </TableCell>
                          <TableCell>
                            <Badge variant={STATUS_BADGE_VARIANTS[status] || 'default'} size="sm">
                              {STATUS_LABELS[status] || 'Logged'}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Delete ${row.stationName}`}
                              onClick={() => void handleDeleteMeasurement(row.id)}
                            >
                              <Trash2 className="w-4 h-4 text-red-500" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 3: BULK IMPORT DUST AVERAGES */}
        <TabsContent value="import">
          <Card className="mt-4">
            <CardHeader
              title="Bulk Import Average PM2.5 / PM10 &amp; Stack Datasets (CSV)"
              subtitle="Import ambient sensor averages or CEMS logs directly into Clean Air Act reporting"
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadSampleCsv}
                >
                  <Download className="w-4 h-4" />
                  Download CSV Template
                </Button>
              }
            />
            <div className="space-y-4">
              <div>
                <label htmlFor={csvTextareaId} className="block text-sm font-medium text-earth-700 dark:text-earth-300 mb-1.5">
                  Paste CSV Content or Edit Sample Rows
                </label>
                <textarea
                  id={csvTextareaId}
                  rows={6}
                  className="w-full rounded-lg border border-earth-200 bg-earth-50 p-3 font-mono text-xs text-earth-800 dark:border-earth-700 dark:bg-earth-900 dark:text-earth-100"
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs text-earth-500">
                  Parsed rows ready: <span className="font-mono font-semibold">{parseParticulateCsv(csvText).length}</span>
                </p>
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={!currentProject?.id}
                  onClick={() => void handleCsvImport()}
                >
                  <Upload className="w-4 h-4" />
                  Import Measurements
                </Button>
              </div>
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};
