import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from '@/lib/motion';
import {
  Calculator,
  Zap,
  Truck,
  Factory,
  Plane,
  Droplets,
  Trash2,
  Building2,
  Info,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Button } from './Button';
import { Input, Select } from './Input';
import { Card, CardHeader } from './Card';
import { Badge, ScopeBadge } from './Badge';
import { Progress } from './Progress';
import { SCOPE_HEX, formatTonnes } from '@/lib/carbonFormat';

interface EmissionFactor {
  id: string;
  name: string;
  category: string;
  unit: string;
  factor: number;
  co2e: number;
  source: string;
  region?: string;
  year?: number;
}

interface CalculationInput {
  category: string;
  subcategory?: string;
  value: number;
  unit: string;
  emissionFactor?: EmissionFactor;
}

interface CalculationResult {
  input: CalculationInput;
  emissions: number;
  scope: 'scope1' | 'scope2' | 'scope3';
  uncertainty?: number;
  methodology?: string;
}

const categories = [
  {
    id: 'electricity',
    name: 'Electricity',
    icon: Zap,
    scope: 'scope2' as const,
    color: 'text-sky-600 dark:text-sky-400',
    bgColor: 'bg-sky-50 dark:bg-sky-950/40',
    units: ['kWh', 'MWh'],
    defaultFactor: 0.4561,
  },
  {
    id: 'natural_gas',
    name: 'Natural Gas',
    icon: Factory,
    scope: 'scope1' as const,
    color: 'text-teal-600 dark:text-teal-400',
    bgColor: 'bg-teal-50 dark:bg-teal-950/40',
    units: ['m³', 'therms', 'MMBtu'],
    defaultFactor: 2.02,
  },
  {
    id: 'transport_diesel',
    name: 'Diesel Vehicles',
    icon: Truck,
    scope: 'scope1' as const,
    color: 'text-teal-700 dark:text-teal-300',
    bgColor: 'bg-teal-50 dark:bg-teal-950/40',
    units: ['liters', 'gallons', 'km'],
    defaultFactor: 2.68,
  },
  {
    id: 'transport_petrol',
    name: 'Petrol Vehicles',
    icon: Truck,
    scope: 'scope1' as const,
    color: 'text-teal-600 dark:text-teal-400',
    bgColor: 'bg-teal-50 dark:bg-teal-950/40',
    units: ['liters', 'gallons', 'km'],
    defaultFactor: 2.31,
  },
  {
    id: 'business_travel_flight',
    name: 'Air Travel',
    icon: Plane,
    scope: 'scope3' as const,
    color: 'text-amber-600 dark:text-amber-400',
    bgColor: 'bg-amber-50 dark:bg-amber-950/40',
    units: ['km', 'miles', 'passenger-km'],
    defaultFactor: 0.255,
  },
  {
    id: 'water',
    name: 'Water Supply',
    icon: Droplets,
    scope: 'scope3' as const,
    color: 'text-amber-600 dark:text-amber-400',
    bgColor: 'bg-amber-50 dark:bg-amber-950/40',
    units: ['m³', 'liters', 'gallons'],
    defaultFactor: 0.344,
  },
  {
    id: 'waste',
    name: 'Waste Disposal',
    icon: Trash2,
    scope: 'scope3' as const,
    color: 'text-amber-700 dark:text-amber-300',
    bgColor: 'bg-amber-50 dark:bg-amber-950/40',
    units: ['kg', 'tonnes'],
    defaultFactor: 0.58,
  },
];

const formatNumber = (num: number, decimals = 2): string => {
  return num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
};

export const EmissionCalculator: React.FC<{
  onCalculate?: (result: CalculationResult) => void;
  compact?: boolean;
}> = ({ onCalculate, compact = false }) => {
  const [selectedCategory, setSelectedCategory] = useState(categories[0]);
  const [value, setValue] = useState<string>('');
  const [unit, setUnit] = useState(categories[0].units[0]);
  const [customFactor, setCustomFactor] = useState<string>('');
  const [isCalculating, setIsCalculating] = useState(false);

  const activeFactor = useMemo(
    () => Number.parseFloat(customFactor) || selectedCategory.defaultFactor,
    [customFactor, selectedCategory]
  );

  const numericValue = useMemo(() => Number.parseFloat(value) || 0, [value]);

  const emissions = useMemo(() => numericValue * activeFactor, [numericValue, activeFactor]);

  const handleCategoryChange = (categoryId: string) => {
    const category = categories.find((c) => c.id === categoryId);
    if (category) {
      setSelectedCategory(category);
      setUnit(category.units[0]);
      setCustomFactor('');
    }
  };

  const handleCalculate = useCallback(() => {
    if (!value || emissions <= 0) return;
    setIsCalculating(true);

    setTimeout(() => {
      const result: CalculationResult = {
        input: {
          category: selectedCategory.id,
          value: Number.parseFloat(value),
          unit,
        },
        emissions,
        scope: selectedCategory.scope,
        uncertainty: 5,
        methodology: 'GHG Protocol',
      };

      onCalculate?.(result);
      setIsCalculating(false);
    }, 250);
  }, [value, unit, selectedCategory, emissions, onCalculate]);

  const Icon = selectedCategory.icon;

  if (compact) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Select
            value={selectedCategory.id}
            onChange={(e) => handleCategoryChange(e.target.value)}
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />
          <Input
            type="number"
            placeholder="Value"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <div className="formula-block flex items-center justify-between">
          <span className="text-earth-500">
            {numericValue.toLocaleString('en-US')} × {activeFactor}
          </span>
          <span className="font-bold text-teal-700 dark:text-teal-300">
            {formatTonnes(emissions / 1000, 4)} tCO₂e
          </span>
        </div>
      </div>
    );
  }

  return (
    <Card variant="default" className="overflow-hidden">
      <CardHeader
        eyebrow="GHG Protocol · AR6 Basis"
        title="Emission Calculator"
        subtitle="Deterministic EF × Activity Quantity workbench"
        action={
          <Badge variant="grass" dot>
            Live Engine
          </Badge>
        }
      />

      <div className="space-y-5">
        {/* Category Selection */}
        <div>
          <p className="block text-xs font-semibold uppercase tracking-wider text-earth-600 dark:text-earth-400 mb-2.5">
            Activity Category
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {categories.slice(0, 8).map((category) => {
              const CategoryIcon = category.icon;
              const isSelected = selectedCategory.id === category.id;
              return (
                <motion.button
                  key={category.id}
                  type="button"
                  onClick={() => handleCategoryChange(category.id)}
                  className={`p-3 rounded-lg border transition-all flex flex-col items-center gap-2
                    ${isSelected
                      ? 'border-teal-600 bg-teal-50/70 dark:bg-teal-950/30 dark:border-teal-500'
                      : 'border-earth-200 dark:border-earth-700 hover:border-earth-300 dark:hover:border-earth-600'
                    }`}
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                >
                  <div className={`w-9 h-9 rounded-lg ${category.bgColor} flex items-center justify-center`}>
                    <CategoryIcon className={`w-4 h-4 ${category.color}`} />
                  </div>
                  <span className="text-xs font-medium text-earth-800 dark:text-earth-200 text-center">
                    {category.name}
                  </span>
                  <ScopeBadge scope={category.scope} size="sm" />
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Value Input */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label
              htmlFor="calc-activity-quantity"
              className="block text-xs font-semibold uppercase tracking-wider text-earth-600 dark:text-earth-400 mb-1.5"
            >
              Activity Quantity
            </label>
            <div className="relative">
              <Input
                id="calc-activity-quantity"
                type="number"
                placeholder="Enter value..."
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="font-mono text-base pr-24"
              />
              <div className="absolute right-2 top-1/2 -translate-y-1/2">
                <select
                  aria-label="Activity Unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="bg-earth-100 dark:bg-earth-800 rounded-md px-2 py-1 font-mono text-xs border border-earth-200 dark:border-earth-700 focus:ring-2 focus:ring-teal-500 cursor-pointer"
                >
                  {selectedCategory.units.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="calc-emission-factor"
              className="block text-xs font-semibold uppercase tracking-wider text-earth-600 dark:text-earth-400 mb-1.5"
            >
              Emission Factor (optional)
            </label>
            <Input
              id="calc-emission-factor"
              type="number"
              placeholder={selectedCategory.defaultFactor.toString()}
              value={customFactor}
              onChange={(e) => setCustomFactor(e.target.value)}
              className="font-mono"
              helperText={`Default: ${selectedCategory.defaultFactor} kgCO₂e/${selectedCategory.units[0]}`}
            />
          </div>
        </div>

        {/* Equation & Telemetry Result */}
        <div className="rounded-xl border border-earth-200 dark:border-earth-700 bg-earth-900 dark:bg-earth-950 p-5 text-white">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-wider text-earth-400 mb-1">
                Computed Carbon Footprint
              </p>
              <div className="flex items-baseline gap-2.5">
                <span className="text-3xl font-bold font-mono tabular-nums text-white">
                  {formatTonnes(emissions / 1000, 4)}
                </span>
                <span className="text-sm font-mono text-teal-300">tCO₂e</span>
                <span className="text-xs font-mono text-earth-400">
                  ({formatNumber(emissions)} kgCO₂e)
                </span>
              </div>
            </div>

            <div className={`w-12 h-12 rounded-lg ${selectedCategory.bgColor} flex items-center justify-center shrink-0`}>
              <Icon className={`w-6 h-6 ${selectedCategory.color}`} />
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-earth-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-earth-300">
            <span className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-teal-400" />
              E = {numericValue.toLocaleString('en-US')} {unit} × {activeFactor} kgCO₂e/{unit}
            </span>
            <ScopeBadge scope={selectedCategory.scope} size="sm" />
          </div>
        </div>

        <Button
          variant="primary"
          className="w-full"
          onClick={handleCalculate}
          disabled={!value || emissions <= 0}
          loading={isCalculating}
        >
          <Calculator className="w-4 h-4" />
          Record Calculation
        </Button>
      </div>
    </Card>
  );
};

// Quick Calculator Widget (for dashboard telemetry panel)
export const QuickCalculatorWidget: React.FC<{
  onResult?: (emissions: number, scope: string) => void;
}> = ({ onResult }) => {
  const [category, setCategory] = useState(categories[0]);
  const [value, setValue] = useState('');

  const numericValue = Number.parseFloat(value) || 0;
  const emissions = useMemo(() => numericValue * category.defaultFactor, [numericValue, category]);

  useEffect(() => {
    if (emissions > 0 && onResult) {
      onResult(emissions, category.scope);
    }
  }, [emissions, category.scope, onResult]);

  const Icon = category.icon;

  return (
    <Card variant="default" padding="md">
      <div className="flex items-center justify-between gap-3 mb-3.5">
        <div className="flex items-center gap-2.5">
          <div className={`w-9 h-9 rounded-lg ${category.bgColor} flex items-center justify-center`}>
            <Icon className={`w-4 h-4 ${category.color}`} />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-earth-900 dark:text-earth-100">Quick Estimator</h4>
            <p className="text-[11px] font-mono text-earth-500">EF: {category.defaultFactor} kgCO₂e/{category.units[0]}</p>
          </div>
        </div>
        <ScopeBadge scope={category.scope} size="sm" />
      </div>

      <div className="space-y-2.5">
        <select
          value={category.id}
          onChange={(e) => {
            const cat = categories.find((c) => c.id === e.target.value);
            if (cat) setCategory(cat);
          }}
          aria-label="Emission category"
          className="select py-2 text-sm"
        >
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>

        <div className="relative">
          <input
            type="number"
            placeholder="Enter quantity..."
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="input py-2 pr-16 font-mono text-sm"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-earth-500">
            {category.units[0]}
          </span>
        </div>

        <div className="formula-block flex items-center justify-between">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-earth-400">Estimated</p>
            <p className="text-xs text-earth-600 dark:text-earth-400">
              {numericValue} × {category.defaultFactor}
            </p>
          </div>
          <div className="text-right">
            <p className="text-base font-bold font-mono tabular-nums text-teal-700 dark:text-teal-300">
              {formatNumber(emissions)} <span className="text-xs font-normal">kgCO₂e</span>
            </p>
            <p className="text-[11px] font-mono text-earth-500">
              {formatTonnes(emissions / 1000, 4)} tCO₂e
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
};

// Scope Summary Component
export const ScopeSummary: React.FC<{
  scope1: number;
  scope2: number;
  scope3: number;
  comparison?: { scope1: number; scope2: number; scope3: number };
}> = ({ scope1, scope2, scope3, comparison }) => {
  const total = scope1 + scope2 + scope3;
  const scopes = [
    { name: 'Scope 1', value: scope1, color: SCOPE_HEX.scope1, icon: Factory },
    { name: 'Scope 2', value: scope2, color: SCOPE_HEX.scope2, icon: Zap },
    { name: 'Scope 3', value: scope3, color: SCOPE_HEX.scope3, icon: Building2 },
  ];

  return (
    <div className="space-y-4">
      {scopes.map((scope, index) => {
        const percentage = total > 0 ? (scope.value / total) * 100 : 0;
        const prevValue = comparison ? Object.values(comparison)[index] : null;
        const change = prevValue ? ((scope.value - prevValue) / prevValue) * 100 : null;

        return (
          <div key={scope.name} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div
                  className="w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: scope.color }}
                />
                <span className="text-sm font-medium text-earth-700 dark:text-earth-300">
                  {scope.name}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <span className="text-sm font-semibold text-earth-900 dark:text-earth-100">
                  {formatNumber(scope.value / 1000)} tCO₂e
                </span>
                {change !== null && (
                  <span className={`flex items-center text-xs ${change < 0 ? 'text-emerald-600' : 'text-red-500'}`}>
                    {change < 0 ? <TrendingDown className="w-3 h-3 mr-0.5" /> : <TrendingUp className="w-3 h-3 mr-0.5" />}
                    {Math.abs(change).toFixed(1)}%
                  </span>
                )}
              </div>
            </div>
            <Progress value={percentage} max={100} variant="grass" size="sm" />
          </div>
        );
      })}

      <div className="pt-3 border-t border-earth-200 dark:border-earth-700">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-earth-500">Total Inventory</span>
          <span className="text-lg font-bold font-mono tabular-nums text-earth-900 dark:text-earth-100">
            {formatNumber(total / 1000)} tCO₂e
          </span>
        </div>
      </div>
    </div>
  );
};

export default EmissionCalculator;
