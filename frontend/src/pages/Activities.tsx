import React, { useState, useEffect, useCallback } from 'react';
import { motion } from '@/lib/motion';
import {
  Plus,
  Search,
  Download,
  Upload,
  Zap,
  Truck,
  Factory,
  Droplets,
  Trash2,
  Plane,
  Building2,
  Leaf,
  Edit,
  Trash,
  Calculator,
  FileSpreadsheet,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  Clock,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button, IconButton } from '@/components/ui/Button';
import { Input, Select, Checkbox } from '@/components/ui/Input';
import { Badge, ScopeBadge, TierBadge } from '@/components/ui/Badge';
import { Modal, ModalFooter } from '@/components/ui/Modal';
import { Progress } from '@/components/ui/Progress';
import { FileUpload } from '@/components/ui/FileUpload';
import { EmissionCalculator } from '@/components/ui/EmissionCalculator';
import {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableEmpty,
} from '@/components/ui/Table';
import { Tabs, TabsList, TabsContent, TabWithBadge } from '@/components/ui/Tabs';
import { activitiesApi, filesApi, projectsApi, calculationsApi } from '@/lib/api';
import { useAppStore } from '@/store/appStore';
import { computeLedgerSummary, formatParticulateMass, formatTonnes } from '@/lib/carbonFormat';
import { useConfirm } from '@/components/ui/ConfirmProvider';

const activityCategories = [
  { id: 'stationary_combustion', name: 'Stationary Combustion', icon: Factory, scope: 'scope1' },
  { id: 'mobile_combustion', name: 'Mobile Combustion', icon: Truck, scope: 'scope1' },
  { id: 'purchased_electricity', name: 'Purchased Electricity', icon: Zap, scope: 'scope2' },
  { id: 'purchased_heat_steam', name: 'Purchased Heat/Steam', icon: Factory, scope: 'scope2' },
  { id: 'business_travel', name: 'Business Travel', icon: Plane, scope: 'scope3' },
  { id: 'employee_commuting', name: 'Employee Commuting', icon: Building2, scope: 'scope3' },
  { id: 'upstream_transport', name: 'Upstream Transport', icon: Truck, scope: 'scope3' },
  { id: 'downstream_transport', name: 'Downstream Transport', icon: Truck, scope: 'scope3' },
  { id: 'waste', name: 'Waste Generated', icon: Trash2, scope: 'scope3' },
  { id: 'purchased_goods', name: 'Purchased Goods', icon: Building2, scope: 'scope3' },
  { id: 'fuel_energy', name: 'Fuel & Energy', icon: Droplets, scope: 'scope3' },
  { id: 'process_emissions', name: 'Process Emissions', icon: Factory, scope: 'scope1' },
  { id: 'fugitive_emissions', name: 'Fugitive Emissions', icon: Droplets, scope: 'scope1' },
  { id: 'use_of_products', name: 'Use of Sold Products', icon: Building2, scope: 'scope3' },
];

const scope3Categories = [
  { value: 'purchased_goods', label: 'Cat 1: Purchased Goods & Services' },
  { value: 'capital_goods', label: 'Cat 2: Capital Goods' },
  { value: 'fuel_energy', label: 'Cat 3: Fuel & Energy Activities' },
  { value: 'upstream_transport', label: 'Cat 4: Upstream Transportation' },
  { value: 'waste', label: 'Cat 5: Waste Generated' },
  { value: 'business_travel', label: 'Cat 6: Business Travel' },
  { value: 'employee_commuting', label: 'Cat 7: Employee Commuting' },
  { value: 'upstream_leased', label: 'Cat 8: Upstream Leased Assets' },
  { value: 'downstream_transport', label: 'Cat 9: Downstream Transportation' },
  { value: 'processing', label: 'Cat 10: Processing of Sold Products' },
  { value: 'use_of_products', label: 'Cat 11: Use of Sold Products' },
  { value: 'end_of_life', label: 'Cat 12: End-of-Life Treatment' },
  { value: 'downstream_leased', label: 'Cat 13: Downstream Leased Assets' },
  { value: 'franchises', label: 'Cat 14: Franchises' },
];

const container = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.04 },
  },
};

const item = {
  hidden: { opacity: 0, y: 12 },
  show: { opacity: 1, y: 0 },
};

interface Activity {
  id: string;
  projectId: string;
  name: string;
  description?: string;
  scope: 'scope1' | 'scope2' | 'scope3';
  scope3Category?: string;
  activityType: string;
  quantity: number;
  unit: string;
  source?: string;
  tierLevel?: string;
  tierDirection?: string;
  dataSource?: string;
  dataQualityScore?: string | number;
  calculationStatus: string;
  totalEmissionsKgCo2e?: number;
  pm25Kg?: number | null;
  pm10Kg?: number | null;
  controlTechnology?: string;
  emissionFactorUsed?: any;
  createdAt: string;
  updatedAt: string;
}

interface Project {
  id: string;
  name: string;
  organization?: string;
}

function emptyActivityDescription(activityCount: number): string {
  return activityCount === 0
    ? 'Add your first activity to start tracking emissions'
    : 'Try adjusting your search or filters';
}

function ActivitySummary({
  projectId,
  activities,
  saving,
  onCalculateAll,
}: Readonly<{
  projectId: string;
  activities: Activity[];
  saving: boolean;
  onCalculateAll: () => void;
}>) {
  if (!projectId) return null;
  const summary = computeLedgerSummary(activities);
  const totalTonnes = summary.totalKg / 1000;

  return (
    <motion.div variants={item} className="grid grid-cols-1 md:grid-cols-4 gap-4">
      <Card variant="default" padding="sm">
        <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">Ledger Total (CO₂e)</p>
        <p className="mt-1 text-xl font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100">
          {formatTonnes(totalTonnes, 4)} <span className="text-xs font-normal text-earth-500">tCO₂e</span>
        </p>
        <p className="mt-1 text-xs font-mono text-earth-500">
          {Math.round(summary.totalKg).toLocaleString('en-US')} kgCO₂e
        </p>
      </Card>

      <Card variant="default" padding="sm">
        <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">Scope Reconciliation</p>
        <div className="mt-1.5 space-y-1 text-xs font-mono tabular-nums">
          <div className="flex items-center justify-between">
            <span className="text-teal-700 dark:text-teal-300">S1 Direct</span>
            <span>{formatTonnes(summary.scope1Kg / 1000)} t</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sky-700 dark:text-sky-300">S2 Energy</span>
            <span>{formatTonnes(summary.scope2Kg / 1000)} t</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-amber-700 dark:text-amber-300">S3 Chain</span>
            <span>{formatTonnes(summary.scope3Kg / 1000)} t</span>
          </div>
        </div>
      </Card>

      <Card variant="default" padding="sm">
        <div className="flex items-center justify-between mb-1">
          <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400">Audit Coverage</p>
          <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-300">
            {summary.calculatedCount}/{summary.totalCount}
          </span>
        </div>
        <Progress value={summary.coveragePct} max={100} size="sm" variant="grass" />
        <p className="mt-2 text-xs font-mono text-earth-500">
          {summary.pendingCount} pending · {summary.errorCount} errors
        </p>
      </Card>

      <Card variant="default" padding="sm" className="flex flex-col justify-between">
        <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 mb-2">Batch Engine</p>
        <Button
          variant="primary"
          className="w-full"
          onClick={onCalculateAll}
          disabled={saving || summary.totalCount === 0}
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Calculator className="w-4 h-4" />}
          Calculate All Emissions
        </Button>
      </Card>
    </motion.div>
  );
}

function ActivityTableBody({
  loading,
  selectedProjectId,
  filteredActivities,
  activityCount,
  selectedActivities,
  onToggleAll,
  onToggle,
  getIcon,
  onEdit,
  onDelete,
}: Readonly<{
  loading: boolean;
  selectedProjectId: string;
  filteredActivities: Activity[];
  activityCount: number;
  selectedActivities: string[];
  onToggleAll: () => void;
  onToggle: (id: string) => void;
  getIcon: (type: string) => React.ComponentType<{ className?: string }>;
  onEdit: (activity: Activity) => void;
  onDelete: (id: string) => void;
}>) {
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="w-7 h-7 animate-spin text-teal-600" />
        <span className="ml-2 text-sm font-mono text-earth-500">Loading carbon ledger...</span>
      </div>
    );
  }
  if (!selectedProjectId) {
    return (
      <div className="text-center py-12">
        <Building2 className="w-11 h-11 mx-auto text-earth-400 mb-3" />
        <h3 className="text-base font-medium text-earth-700 dark:text-earth-300 mb-1">Select a Project</h3>
        <p className="text-sm text-earth-500">Choose a project boundary to view and manage carbon ledger activities</p>
      </div>
    );
  }

  const filteredTotalKg = filteredActivities.reduce((sum, a) => sum + (a.totalEmissionsKgCo2e || 0), 0);

  return (
    <Table variant="default">
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <Checkbox
              aria-label="Select all activities"
              checked={selectedActivities.length === filteredActivities.length && filteredActivities.length > 0}
              onChange={onToggleAll}
            />
          </TableHead>
          <TableHead sortable>Activity & Source</TableHead>
          <TableHead sortable>Scope</TableHead>
          <TableHead>Tier / DQI</TableHead>
          <TableHead numeric sortable>Quantity</TableHead>
          <TableHead numeric sortable>Emissions (tCO₂e)</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="w-12">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {filteredActivities.length === 0 ? (
          <TableEmpty
            icon={<Leaf className="w-11 h-11" />}
            title="No activities found"
            description={emptyActivityDescription(activityCount)}
            colSpan={8}
          />
        ) : (
          filteredActivities.map((activity) => (
            <ActivityRow
              key={activity.id}
              activity={activity}
              selected={selectedActivities.includes(activity.id)}
              Icon={getIcon(activity.activityType)}
              onToggle={onToggle}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))
        )}
      </TableBody>
      {filteredActivities.length > 0 && (
        <TableFooter>
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={5} className="text-xs uppercase tracking-wider text-earth-600 dark:text-earth-300">
              Filtered Ledger Total ({filteredActivities.length} {filteredActivities.length === 1 ? 'entry' : 'entries'})
            </TableCell>
            <TableCell numeric className="text-teal-700 dark:text-teal-300">
              <div>{(filteredTotalKg / 1000).toFixed(4)} tCO₂e</div>
              <div className="text-[11px] font-normal text-earth-500">
                {Math.round(filteredTotalKg).toLocaleString('en-US')} kgCO₂e
              </div>
            </TableCell>
            <TableCell colSpan={2} />
          </TableRow>
        </TableFooter>
      )}
    </Table>
  );
}

function ActivityRow({
  activity,
  selected,
  Icon,
  onToggle,
  onEdit,
  onDelete,
}: Readonly<{
  activity: Activity;
  selected: boolean;
  Icon: React.ComponentType<{ className?: string }>;
  onToggle: (id: string) => void;
  onEdit: (activity: Activity) => void;
  onDelete: (id: string) => void;
}>) {
  return (
    <TableRow>
      <TableCell>
        <Checkbox aria-label={`Select ${activity.name}`} checked={selected} onChange={() => onToggle(activity.id)} />
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-earth-100 dark:bg-earth-800 border border-earth-200 dark:border-earth-700 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4 text-teal-700 dark:text-teal-300" />
          </div>
          <div className="min-w-0">
            <p className="font-medium text-earth-900 dark:text-earth-100 truncate">{activity.name}</p>
            <p className="text-[11px] font-mono text-earth-500 capitalize truncate">
              {activity.activityType.replaceAll('_', ' ')}
              {activity.dataSource ? ` · ${activity.dataSource}` : ''}
            </p>
          </div>
        </div>
      </TableCell>
      <TableCell>
        <ScopeBadge scope={activity.scope} size="sm" />
      </TableCell>
      <TableCell>
        <TierBadge tier={activity.tierLevel} quality={activity.dataQualityScore} />
      </TableCell>
      <TableCell numeric>
        <span className="font-medium text-earth-900 dark:text-earth-100">
          {activity.quantity.toLocaleString('en-US')}
        </span>
        <span className="text-xs text-earth-500 ml-1">{activity.unit}</span>
      </TableCell>
      <TableCell numeric>
        <ActivityEmissions
          kilograms={activity.totalEmissionsKgCo2e}
          pm25Kg={activity.pm25Kg}
          pm10Kg={activity.pm10Kg}
        />
      </TableCell>
      <TableCell>
        <ActivityStatus status={activity.calculationStatus} />
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-1">
          <IconButton icon={<Edit className="w-4 h-4" />} variant="ghost" size="sm" tooltip={`Edit ${activity.name}`} onClick={() => onEdit(activity)} />
          <IconButton icon={<Trash2 className="w-4 h-4" />} variant="ghost" size="sm" tooltip={`Delete ${activity.name}`} onClick={() => onDelete(activity.id)} />
        </div>
      </TableCell>
    </TableRow>
  );
}

function ActivityEmissions({
  kilograms,
  pm25Kg,
  pm10Kg,
}: Readonly<{
  kilograms?: number;
  pm25Kg?: number | null;
  pm10Kg?: number | null;
}>) {
  if (!kilograms) {
    return <span className="text-earth-400 font-mono">—</span>;
  }
  const hasPm = (pm25Kg !== null && pm25Kg !== undefined && pm25Kg > 0) ||
    (pm10Kg !== null && pm10Kg !== undefined && pm10Kg > 0);
  return (
    <div>
      <span className="font-semibold text-teal-700 dark:text-teal-300">{(kilograms / 1000).toFixed(4)}</span>
      <span className="text-[11px] text-earth-500 ml-1">tCO₂e</span>
      <div className="text-[11px] text-earth-400">
        {Math.round(kilograms).toLocaleString('en-US')} kg
      </div>
      {hasPm && (
        <div className="text-[10px] font-mono text-sky-700 dark:text-sky-300">
          PM2.5 {formatParticulateMass(pm25Kg ?? 0)} · PM10 {formatParticulateMass(pm10Kg ?? 0)}
        </div>
      )}
    </div>
  );
}

function statusVariant(status: string): 'grass' | 'error' | 'default' {
  if (status === 'calculated') return 'grass';
  if (status === 'error') return 'error';
  return 'default';
}

function ActivityStatus({ status }: Readonly<{ status: string }>) {
  return (
    <Badge variant={statusVariant(status)} size="sm">
      {status === 'calculated' && <CheckCircle className="w-3 h-3" />}
      {status === 'pending' && <Clock className="w-3 h-3" />}
      {status === 'error' && <AlertCircle className="w-3 h-3" />}
      {status}
    </Badge>
  );
}

export const Activities: React.FC = () => {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedScope, setSelectedScope] = useState('all');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [showCalculatorModal, setShowCalculatorModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedActivities, setSelectedActivities] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState('all');
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const currentProject = useAppStore((state) => state.currentProject);
  const [saving, setSaving] = useState(false);
  const [editingActivity, setEditingActivity] = useState<Activity | null>(null);

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    scope: 'scope1' as 'scope1' | 'scope2' | 'scope3',
    scope3Category: '',
    activityType: 'stationary_combustion',
    quantity: '',
    unit: 'kWh',
    source: '',
    tierLevel: 'tier1',
    dataSource: '',
    dataQualityScore: '',
    controlTechnology: 'none',
    notes: '',
  });

  const [calculatedEmissions, setCalculatedEmissions] = useState(0);
  const [previewFactor, setPreviewFactor] = useState(0);

  const emissionFactors: Record<string, Record<string, number>> = {
    stationary_combustion: { 'kWh': 0.184, 'l': 2.68, 'm3': 2.02, 'kg': 2.42 },
    mobile_combustion: { 'l': 2.31, 'km': 0.17 },
    purchased_electricity: { 'kWh': 0.4561, 'MWh': 456.1 },
    purchased_heat_steam: { 'kWh': 0.18, 'MWh': 180 },
    business_travel: { 'km': 0.195, 'miles': 0.314 },
    employee_commuting: { 'km': 0.17, 'miles': 0.274 },
    waste: { 'kg': 0.58, 'tonnes': 580 },
    upstream_transport: { 'tonne_km': 0.1 },
    downstream_transport: { 'tonne_km': 0.1 },
    purchased_goods: { 'kg': 2.0, 'USD': 0.5 },
    fuel_energy: { 'kWh': 0.03 },
    process_emissions: { 'tonne': 525 },
    fugitive_emissions: { 'kg': 2088 },
    use_of_products: { 'kWh': 0.42 },
  };

  useEffect(() => {
    void loadProjects();
  }, []);

  useEffect(() => {
    if (selectedProjectId) {
      void loadActivities();
    }
  }, [selectedProjectId]);

  useEffect(() => {
    const numValue = Number.parseFloat(formData.quantity) || 0;
    const activityFactors = emissionFactors[formData.activityType] || {};
    const factor = activityFactors[formData.unit] || 0;
    setPreviewFactor(factor);
    setCalculatedEmissions((numValue * factor) / 1000);
  }, [formData.quantity, formData.activityType, formData.unit]);

  const loadProjects = async () => {
    try {
      const response = await projectsApi.getAll();
      if (response.success && response.data) {
        const raw = response.data as { projects?: Project[] } | Project[];
        const projectData = Array.isArray(raw) ? raw : raw.projects || [];
        setProjects(projectData);
        if (projectData.length > 0 && !selectedProjectId) {
          setSelectedProjectId(projectData[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to load projects:', err);
    }
  };

  const loadActivities = useCallback(async () => {
    if (!selectedProjectId) return;

    setLoading(true);
    setError(null);

    try {
      const response = await activitiesApi.getByProject(selectedProjectId);
      if (response.success && response.data) {
        const raw = response.data as { activities?: Activity[] } | Activity[];
        setActivities(Array.isArray(raw) ? raw : raw.activities || []);
      } else {
        setError(response.error || 'Failed to load activities');
      }
    } catch (err) {
      setError('Failed to load activities');
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, [selectedProjectId]);

  const handleCreateActivity = async () => {
    if (!selectedProjectId) {
      setError('Please select a project first');
      return;
    }

    if (!formData.name || !formData.quantity || !formData.unit) {
      setError('Please fill in all required fields');
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const payload = {
        name: formData.name,
        description: formData.description || undefined,
        scope: formData.scope,
        scope3Category: formData.scope === 'scope3' ? formData.scope3Category : undefined,
        activityType: formData.activityType,
        quantity: Number.parseFloat(formData.quantity),
        unit: formData.unit,
        source: formData.source || undefined,
        tierLevel: formData.tierLevel,
        dataSource: formData.dataSource || undefined,
        dataQualityScore: formData.dataQualityScore || undefined,
        controlTechnology: formData.controlTechnology || 'none',
      };

      const response = await activitiesApi.createForProject(selectedProjectId, payload);

      if (response.success) {
        setFormData({
          name: '',
          description: '',
          scope: 'scope1',
          scope3Category: '',
          activityType: 'stationary_combustion',
          quantity: '',
          unit: 'kWh',
          source: '',
          tierLevel: 'tier1',
          dataSource: '',
          dataQualityScore: '',
          controlTechnology: 'none',
          notes: '',
        });
        setShowAddModal(false);
        await loadActivities();
      } else {
        setError(response.error || 'Failed to create activity');
      }
    } catch (err) {
      setError('Failed to create activity');
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateActivity = async () => {
    if (!editingActivity) return;

    setSaving(true);
    setError(null);

    try {
      const payload = {
        name: formData.name,
        description: formData.description || undefined,
        scope: formData.scope,
        scope3Category: formData.scope === 'scope3' ? formData.scope3Category : undefined,
        activityType: formData.activityType,
        quantity: Number.parseFloat(formData.quantity),
        unit: formData.unit,
        source: formData.source || undefined,
        tierLevel: formData.tierLevel,
        dataSource: formData.dataSource || undefined,
        dataQualityScore: formData.dataQualityScore || undefined,
        controlTechnology: formData.controlTechnology || 'none',
      };

      const response = await activitiesApi.update(editingActivity.id, payload);

      if (response.success) {
        setShowEditModal(false);
        setEditingActivity(null);
        await loadActivities();
      } else {
        setError(response.error || 'Failed to update activity');
      }
    } catch (err) {
      setError('Failed to update activity');
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const confirm = useConfirm();
  const handleDeleteActivity = async (activityId: string) => {
    if (!(await confirm({ title: 'Delete activity?', message: 'This activity will be removed from the project and its calculations.', confirmText: 'Delete', variant: 'danger' }))) return;

    try {
      const response = await activitiesApi.delete(activityId);
      if (response.success) {
        await loadActivities();
      } else {
        setError(response.error || 'Failed to delete activity');
      }
    } catch (err) {
      setError('Failed to delete activity');
      console.error(err);
    }
  };

  const handleBulkDelete = async () => {
    if (!(await confirm({ title: `Delete ${selectedActivities.length} activities?`, message: 'This removes the selected activities from the project. This cannot be undone.', confirmText: 'Delete all', variant: 'danger' }))) return;

    try {
      await Promise.all(selectedActivities.map((id) => activitiesApi.delete(id)));
      setSelectedActivities([]);
      await loadActivities();
    } catch (err) {
      setError('Failed to delete some activities');
      console.error(err);
    }
  };

  const handleCalculateAll = async () => {
    if (!selectedProjectId) return;

    setSaving(true);
    try {
      const response = await calculationsApi.calculateAll(selectedProjectId);
      if (response.success) {
        await loadActivities();
      } else {
        setError(response.error || 'Failed to calculate emissions');
      }
    } catch (err) {
      setError('Failed to calculate emissions');
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async (format: string = 'csv') => {
    if (!selectedProjectId) return;

    try {
      const response = await activitiesApi.export(selectedProjectId, format);
      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `activities-${selectedProjectId}.${format}`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        a.remove();
      }
    } catch (err) {
      setError('Failed to export activities');
      console.error(err);
    }
  };

  const openEditModal = (activity: Activity) => {
    setEditingActivity(activity);
    setFormData({
      name: activity.name,
      description: activity.description || '',
      scope: activity.scope,
      scope3Category: activity.scope3Category || '',
      activityType: activity.activityType,
      quantity: activity.quantity.toString(),
      unit: activity.unit,
      source: activity.source || '',
      tierLevel: activity.tierLevel || 'tier1',
      dataSource: activity.dataSource || '',
      dataQualityScore: activity.dataQualityScore ? String(activity.dataQualityScore) : '',
      controlTechnology: activity.controlTechnology || 'none',
      notes: '',
    });
    setShowEditModal(true);
  };

  const filteredActivities = activities.filter((activity) => {
    const matchesSearch =
      activity.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      Boolean(activity.description?.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesScope = selectedScope === 'all' || activity.scope === selectedScope;
    const matchesTab = activeTab === 'all' || activity.calculationStatus === activeTab;
    return matchesSearch && matchesScope && matchesTab;
  });

  const getIcon = (type: string) => {
    const category = activityCategories.find((c) => c.id === type);
    return category ? category.icon : Leaf;
  };

  const statusCounts = {
    all: activities.length,
    pending: activities.filter((a) => a.calculationStatus === 'pending').length,
    calculated: activities.filter((a) => a.calculationStatus === 'calculated').length,
    error: activities.filter((a) => a.calculationStatus === 'error').length,
  };

  const toggleSelectAll = () => {
    if (selectedActivities.length === filteredActivities.length) {
      setSelectedActivities([]);
    } else {
      setSelectedActivities(filteredActivities.map((a) => a.id));
    }
  };

  const toggleActivity = (id: string) => {
    setSelectedActivities((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  return (
    <motion.div
      variants={container}
      initial="hidden"
      animate="show"
      className="space-y-5"
    >
      {/* Page Header */}
      <motion.div variants={item} className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-earth-900 dark:text-earth-100">
            Activity Carbon Ledger
          </h1>
          <p className="text-sm text-earth-500 dark:text-earth-400 mt-1">
            Double-entry activity log with emission factor traceability, calculation tier, and DQI audit status
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Project"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            options={[
              { value: '', label: 'Select project...' },
              ...projects.map((p) => ({
                value: p.id,
                label: p.name,
              })),
            ]}
            className="w-56"
          />
          <Button variant="outline" size="sm" onClick={() => setShowCalculatorModal(true)}>
            <Calculator className="w-4 h-4" />
            Calculator
          </Button>
          <Button variant="outline" size="sm" onClick={() => setShowUploadModal(true)}>
            <Upload className="w-4 h-4" />
            Import
          </Button>
          <Button variant="outline" size="sm" onClick={() => void handleExport('csv')}>
            <Download className="w-4 h-4" />
            Export
          </Button>
          <Button variant="primary" size="sm" onClick={() => setShowAddModal(true)} disabled={!selectedProjectId}>
            <Plus className="w-4 h-4" />
            Add Activity
          </Button>
        </div>
      </motion.div>

      {/* Error Alert */}
      {error && (
        <motion.div variants={item} className="p-3.5 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-lg">
          <div className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
            <button onClick={() => setError(null)} className="ml-auto text-red-500 hover:text-red-700">×</button>
          </div>
        </motion.div>
      )}

      <ActivitySummary
        projectId={selectedProjectId}
        activities={activities}
        saving={saving}
        onCalculateAll={() => void handleCalculateAll()}
      />

      {/* Quick Activity Category Filter/Preset Strip */}
      <motion.div variants={item}>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5">
          {activityCategories.slice(0, 7).map((category) => {
            const Icon = category.icon;
            const count = activities.filter((a) => a.activityType === category.id).length;
            return (
              <Card
                key={category.id}
                variant="default"
                padding="sm"
                hover
                className="cursor-pointer"
                onClick={() => setFormData((prev) => ({ ...prev, activityType: category.id, scope: category.scope as any }))}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-earth-100 dark:bg-earth-800 border border-earth-200 dark:border-earth-700 flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-teal-700 dark:text-teal-300" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-earth-800 dark:text-earth-100 truncate">
                      {category.name}
                    </p>
                    <p className="text-[11px] font-mono text-earth-500">
                      {count} {count === 1 ? 'row' : 'rows'}
                    </p>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </motion.div>

      {/* Filters & Ledger Table */}
      <motion.div variants={item}>
        <Card variant="default">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
              <TabsList variant="default">
                <TabWithBadge value="all" label="All" badge={statusCounts.all} />
                <TabWithBadge value="pending" label="Pending" badge={statusCounts.pending} />
                <TabWithBadge value="calculated" label="Calculated" badge={statusCounts.calculated} />
                <TabWithBadge value="error" label="Errors" badge={statusCounts.error} />
              </TabsList>

              <div className="flex items-center gap-2.5">
                <Input
                  placeholder="Search activities..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  icon={<Search className="w-4 h-4" />}
                  className="w-60"
                />
                <Select
                  aria-label="Filter by scope"
                  value={selectedScope}
                  onChange={(e) => setSelectedScope(e.target.value)}
                  options={[
                    { value: 'all', label: 'All Scopes' },
                    { value: 'scope1', label: 'Scope 1' },
                    { value: 'scope2', label: 'Scope 2' },
                    { value: 'scope3', label: 'Scope 3' },
                  ]}
                  className="w-36"
                />
                <IconButton
                  icon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
                  variant="outline"
                  size="sm"
                  tooltip="Refresh activities"
                  onClick={() => void loadActivities()}
                  disabled={loading}
                />
              </div>
            </div>

            <TabsContent value={activeTab} forceMount>
              {selectedActivities.length > 0 && (
                <div className="flex items-center gap-4 p-2.5 mb-3 bg-earth-100 dark:bg-earth-800 rounded-lg border border-earth-200 dark:border-earth-700">
                  <span className="text-xs font-mono font-medium text-earth-700 dark:text-earth-300">
                    {selectedActivities.length} selected
                  </span>
                  <div className="flex items-center gap-2">
                    <Button variant="outline" size="sm" className="text-red-600" onClick={() => void handleBulkDelete()}>
                      <Trash className="w-3 h-3" />
                      Delete Selected
                    </Button>
                  </div>
                </div>
              )}

              <ActivityTableBody
                loading={loading}
                selectedProjectId={selectedProjectId}
                filteredActivities={filteredActivities}
                activityCount={activities.length}
                selectedActivities={selectedActivities}
                onToggleAll={toggleSelectAll}
                onToggle={toggleActivity}
                getIcon={getIcon}
                onEdit={openEditModal}
                onDelete={(id) => void handleDeleteActivity(id)}
              />
            </TabsContent>
          </Tabs>
        </Card>
      </motion.div>

      {/* Add Activity Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add Activity Ledger Entry"
        size="lg"
      >
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void handleCreateActivity(); }}>
          <Input
            label="Activity Name"
            placeholder="e.g., Office electricity consumption"
            required
            value={formData.name}
            onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
          />
          <Input
            label="Description"
            placeholder="Additional details about this activity"
            value={formData.description}
            onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Scope"
              required
              value={formData.scope}
              onChange={(e) => setFormData((prev) => ({ ...prev, scope: e.target.value as any }))}
              options={[
                { value: 'scope1', label: 'Scope 1 - Direct Emissions' },
                { value: 'scope2', label: 'Scope 2 - Energy Indirect' },
                { value: 'scope3', label: 'Scope 3 - Other Indirect' },
              ]}
            />
            {formData.scope === 'scope3' && (
              <Select
                label="Scope 3 Category"
                required
                value={formData.scope3Category}
                onChange={(e) => setFormData((prev) => ({ ...prev, scope3Category: e.target.value }))}
                options={[
                  { value: '', label: 'Select category...' },
                  ...scope3Categories,
                ]}
              />
            )}
          </div>
          <Select
            label="Activity Type"
            required
            value={formData.activityType}
            onChange={(e) => setFormData((prev) => ({ ...prev, activityType: e.target.value }))}
            options={activityCategories
              .filter((c) => c.scope === formData.scope || formData.scope === 'scope3')
              .map((c) => ({
                value: c.id,
                label: c.name,
              }))}
          />
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Quantity"
              type="number"
              step="any"
              placeholder="0"
              required
              className="font-mono"
              value={formData.quantity}
              onChange={(e) => setFormData((prev) => ({ ...prev, quantity: e.target.value }))}
            />
            <Select
              label="Unit"
              required
              value={formData.unit}
              onChange={(e) => setFormData((prev) => ({ ...prev, unit: e.target.value }))}
              options={[
                { value: 'kWh', label: 'kWh (Electricity)' },
                { value: 'MWh', label: 'MWh (Electricity)' },
                { value: 'l', label: 'Liters (Fuel)' },
                { value: 'm3', label: 'm³ (Natural Gas)' },
                { value: 'kg', label: 'kg (Mass)' },
                { value: 'tonnes', label: 'Tonnes (Mass)' },
                { value: 'km', label: 'km (Distance)' },
                { value: 'miles', label: 'Miles (Distance)' },
                { value: 'tonne_km', label: 'Tonne-km (Freight)' },
                { value: 'USD', label: 'USD (Spend)' },
                { value: 'EUR', label: 'EUR (Spend)' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Calculation Tier"
              value={formData.tierLevel}
              onChange={(e) => setFormData((prev) => ({ ...prev, tierLevel: e.target.value }))}
              options={[
                { value: 'tier1', label: 'Tier 1 - Default Factors' },
                { value: 'tier2', label: 'Tier 2 - Country Specific' },
                { value: 'tier3', label: 'Tier 3 - Facility Specific' },
              ]}
            />
            <Select
              label="Data Quality"
              value={formData.dataQualityScore}
              onChange={(e) => setFormData((prev) => ({ ...prev, dataQualityScore: e.target.value }))}
              options={[
                { value: '', label: 'Select quality...' },
                { value: '1', label: 'High (1) - Measured Data' },
                { value: '3', label: 'Medium (3) - Invoiced Data' },
                { value: '5', label: 'Low (5) - Estimated Data' },
              ]}
            />
          </div>
          <Input
            label="Data Source"
            placeholder="e.g., Utility invoice, meter reading"
            value={formData.dataSource}
            onChange={(e) => setFormData((prev) => ({ ...prev, dataSource: e.target.value }))}
          />
          <Select
            label="PM Abatement / Dust Control Device"
            value={formData.controlTechnology}
            onChange={(e) => setFormData((prev) => ({ ...prev, controlTechnology: e.target.value }))}
            options={[
              { value: 'none', label: 'None (Uncontrolled)' },
              { value: 'cyclone', label: 'Cyclone / Multi-cyclone (~25% PM2.5 / ~75% PM10)' },
              { value: 'wet_scrubber', label: 'Wet Scrubber (~85% PM2.5 / ~95% PM10)' },
              { value: 'esp', label: 'Electrostatic Precipitator ESP (~94% PM2.5 / ~98% PM10)' },
              { value: 'baghouse', label: 'Fabric Filter / Baghouse (~98.5% PM2.5 / ~99.5% PM10)' },
            ]}
          />

          {/* Formula Preview */}
          <div className="formula-block">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-teal-600" />
                <span className="text-xs font-semibold uppercase tracking-wider text-earth-600 dark:text-earth-300">
                  Formula Preview
                </span>
              </div>
              <div className="text-right">
                <span className="text-xl font-bold text-teal-700 dark:text-teal-300">
                  {calculatedEmissions.toFixed(4)}
                </span>
                <span className="text-xs text-earth-500 ml-1">tCO₂e</span>
              </div>
            </div>
            <p className="text-[11px] text-earth-500 mt-1.5">
              {(Number.parseFloat(formData.quantity) || 0).toLocaleString('en-US')} {formData.unit} × {previewFactor} kgCO₂e/{formData.unit} ÷ 1000 = {calculatedEmissions.toFixed(4)} tCO₂e
            </p>
          </div>
        </form>
        <ModalFooter>
          <Button variant="outline" onClick={() => setShowAddModal(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void handleCreateActivity()} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Add Activity
          </Button>
        </ModalFooter>
      </Modal>

      {/* Edit Activity Modal */}
      <Modal
        isOpen={showEditModal}
        onClose={() => { setShowEditModal(false); setEditingActivity(null); }}
        title="Edit Activity"
        size="lg"
      >
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void handleUpdateActivity(); }}>
          <Input
            label="Activity Name"
            placeholder="e.g., Office electricity consumption"
            required
            value={formData.name}
            onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
          />
          <Input
            label="Description"
            placeholder="Additional details about this activity"
            value={formData.description}
            onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
          />
          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Scope"
              required
              value={formData.scope}
              onChange={(e) => setFormData((prev) => ({ ...prev, scope: e.target.value as any }))}
              options={[
                { value: 'scope1', label: 'Scope 1 - Direct Emissions' },
                { value: 'scope2', label: 'Scope 2 - Energy Indirect' },
                { value: 'scope3', label: 'Scope 3 - Other Indirect' },
              ]}
            />
            {formData.scope === 'scope3' && (
              <Select
                label="Scope 3 Category"
                required
                value={formData.scope3Category}
                onChange={(e) => setFormData((prev) => ({ ...prev, scope3Category: e.target.value }))}
                options={[
                  { value: '', label: 'Select category...' },
                  ...scope3Categories,
                ]}
              />
            )}
          </div>
          <Select
            label="Activity Type"
            required
            value={formData.activityType}
            onChange={(e) => setFormData((prev) => ({ ...prev, activityType: e.target.value }))}
            options={activityCategories.map((c) => ({
              value: c.id,
              label: c.name,
            }))}
          />
          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Quantity"
              type="number"
              step="any"
              placeholder="0"
              required
              className="font-mono"
              value={formData.quantity}
              onChange={(e) => setFormData((prev) => ({ ...prev, quantity: e.target.value }))}
            />
            <Select
              label="Unit"
              required
              value={formData.unit}
              onChange={(e) => setFormData((prev) => ({ ...prev, unit: e.target.value }))}
              options={[
                { value: 'kWh', label: 'kWh (Electricity)' },
                { value: 'MWh', label: 'MWh (Electricity)' },
                { value: 'l', label: 'Liters (Fuel)' },
                { value: 'm3', label: 'm³ (Natural Gas)' },
                { value: 'kg', label: 'kg (Mass)' },
                { value: 'tonnes', label: 'Tonnes (Mass)' },
                { value: 'km', label: 'km (Distance)' },
                { value: 'miles', label: 'Miles (Distance)' },
                { value: 'tonne_km', label: 'Tonne-km (Freight)' },
                { value: 'USD', label: 'USD (Spend)' },
                { value: 'EUR', label: 'EUR (Spend)' },
              ]}
            />
          </div>
          <Select
            label="PM Abatement / Dust Control Device"
            value={formData.controlTechnology}
            onChange={(e) => setFormData((prev) => ({ ...prev, controlTechnology: e.target.value }))}
            options={[
              { value: 'none', label: 'None (Uncontrolled)' },
              { value: 'cyclone', label: 'Cyclone / Multi-cyclone (~25% PM2.5 / ~75% PM10)' },
              { value: 'wet_scrubber', label: 'Wet Scrubber (~85% PM2.5 / ~95% PM10)' },
              { value: 'esp', label: 'Electrostatic Precipitator ESP (~94% PM2.5 / ~98% PM10)' },
              { value: 'baghouse', label: 'Fabric Filter / Baghouse (~98.5% PM2.5 / ~99.5% PM10)' },
            ]}
          />
        </form>
        <ModalFooter>
          <Button variant="outline" onClick={() => { setShowEditModal(false); setEditingActivity(null); }}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void handleUpdateActivity()} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
            Save Changes
          </Button>
        </ModalFooter>
      </Modal>

      {/* File Upload Modal */}
      <Modal
        isOpen={showUploadModal}
        onClose={() => setShowUploadModal(false)}
        title="Import Activity Data"
        size="lg"
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-lg bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800">
            <div className="flex items-start gap-3">
              <FileSpreadsheet className="w-5 h-5 text-sky-600 mt-0.5" />
              <div>
                <p className="font-medium text-sky-900 dark:text-sky-100">Supported Formats</p>
                <p className="text-xs text-sky-700 dark:text-sky-300 mt-1">
                  Upload Excel (.xlsx, .xls) or CSV workbooks with columns: name, scope, activity_type, quantity, unit.
                </p>
              </div>
            </div>
          </div>

          <FileUpload
            accept=".xlsx,.xls,.csv"
            maxSize={25}
            maxFiles={1}
            onUpload={async (files) => {
              setUploadedFiles(files);
            }}
          />

          <div className="flex items-center gap-3 p-3 rounded-lg bg-earth-50 dark:bg-earth-800 border border-earth-200 dark:border-earth-700">
            <Checkbox aria-label="Auto-calculate emissions after import" />
            <div>
              <p className="text-sm font-medium text-earth-800 dark:text-earth-200">
                Auto-calculate emissions after import
              </p>
              <p className="text-xs text-earth-500">
                Automatically apply emission factors based on activity type
              </p>
            </div>
          </div>
        </div>
        <ModalFooter>
          <Button variant="outline" onClick={() => setShowUploadModal(false)}>
            Cancel
          </Button>
          {importMessage && <p className="px-1 text-sm text-earth-600">{importMessage}</p>}
          <Button
            variant="primary"
            disabled={uploadedFiles.length === 0 || importing || !currentProject}
            onClick={async () => {
              if (!currentProject || uploadedFiles.length === 0) {
                setImportMessage('Select a project and a file first.');
                return;
              }
              setImporting(true);
              setImportMessage(null);
              const uploaded = await filesApi.upload(uploadedFiles[0], currentProject.id);
              if (!uploaded?.success || !uploaded.data?.id) {
                setImportMessage(uploaded?.error || uploaded?.message || 'Upload failed');
                setImporting(false);
                return;
              }
              const imported = await filesApi.importAsActivities(uploaded.data.id, currentProject.id, {
                Name: 'Name',
                Scope: 'Scope',
                'Activity Type': 'Activity Type',
                Quantity: 'Quantity',
                Unit: 'Unit',
              });
              setImportMessage(imported.success ? `Imported ${(imported.data as { imported?: number })?.imported ?? 0} activities.` : (imported.error || 'Import failed'));
              setImporting(false);
              if (imported.success) setShowUploadModal(false);
            }}
          >
            <Upload className="w-4 h-4" />
            {importing ? 'Importing…' : 'Import Data'}
          </Button>
        </ModalFooter>
      </Modal>

      {/* Calculator Modal */}
      <Modal
        isOpen={showCalculatorModal}
        onClose={() => setShowCalculatorModal(false)}
        title="Emission Calculator"
        size="xl"
      >
        <EmissionCalculator
          onCalculate={(result) => {
            console.log('Calculation result:', result);
          }}
        />
      </Modal>
    </motion.div>
  );
};

export default Activities;
