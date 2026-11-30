/**
 * Scientific carbon accounting & environmental telemetry formatting utilities.
 * Single source of truth for GHG Protocol scope palette, precision formatting,
 * and ledger reconciliation totals.
 */

export type GhgScopeKey = 'scope1' | 'scope2' | 'scope3';

export interface ScopeMeta {
  key: GhgScopeKey;
  code: 'S1' | 'S2' | 'S3';
  label: string;
  title: string;
  description: string;
  hex: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  dotClass: string;
  barClass: string;
}

export const SCOPE_META: Record<GhgScopeKey, ScopeMeta> = {
  scope1: {
    key: 'scope1',
    code: 'S1',
    label: 'Scope 1',
    title: 'Direct Emissions',
    description: 'Stationary, mobile, process & fugitive',
    hex: '#0D9488',
    bgClass: 'bg-teal-50 dark:bg-teal-950/40',
    textClass: 'text-teal-700 dark:text-teal-300',
    borderClass: 'border-teal-200 dark:border-teal-800',
    dotClass: 'bg-teal-600 dark:bg-teal-400',
    barClass: 'bg-teal-600',
  },
  scope2: {
    key: 'scope2',
    code: 'S2',
    label: 'Scope 2',
    title: 'Energy Indirect',
    description: 'Purchased electricity, steam, heating & cooling',
    hex: '#0284C7',
    bgClass: 'bg-sky-50 dark:bg-sky-950/40',
    textClass: 'text-sky-700 dark:text-sky-300',
    borderClass: 'border-sky-200 dark:border-sky-800',
    dotClass: 'bg-sky-600 dark:bg-sky-400',
    barClass: 'bg-sky-600',
  },
  scope3: {
    key: 'scope3',
    code: 'S3',
    label: 'Scope 3',
    title: 'Value Chain',
    description: 'Upstream & downstream embedded emissions',
    hex: '#D97706',
    bgClass: 'bg-amber-50 dark:bg-amber-950/40',
    textClass: 'text-amber-700 dark:text-amber-300',
    borderClass: 'border-amber-200 dark:border-amber-800',
    dotClass: 'bg-amber-600 dark:bg-amber-400',
    barClass: 'bg-amber-500',
  },
};

export const SCOPE_HEX: Record<GhgScopeKey, string> = {
  scope1: SCOPE_META.scope1.hex,
  scope2: SCOPE_META.scope2.hex,
  scope3: SCOPE_META.scope3.hex,
};

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Resolve scope metadata from a scope identifier string (`scope1`, `Scope 1`, etc.).
 */
export function getScopeMeta(scope?: string): ScopeMeta {
  const normalized = (scope || '').toLowerCase().replace(/[\s_-]/g, '');
  if (normalized === 'scope1' || normalized === '1' || normalized === 's1') return SCOPE_META.scope1;
  if (normalized === 'scope2' || normalized === '2' || normalized === 's2') return SCOPE_META.scope2;
  return SCOPE_META.scope3;
}

/**
 * Format tonnes CO2e with consistent scientific/accounting precision.
 * Uses 4 decimals for small sub-tonne values when `decimals` is omitted.
 */
export function formatTonnes(tonnes: number, decimals?: number): string {
  const safe = finiteOrZero(tonnes);
  const resolvedDecimals = decimals ?? (Math.abs(safe) > 0 && Math.abs(safe) < 1 ? 4 : 2);
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: resolvedDecimals,
    maximumFractionDigits: resolvedDecimals,
  });
}

/**
 * Convert kgCO2e into paired tonnes and kg representations for dual-unit telemetry.
 */
export function formatEmissionsDual(kgCo2e: number): {
  tonnes: number;
  kg: number;
  tonnesLabel: string;
  kgLabel: string;
} {
  const kg = finiteOrZero(kgCo2e);
  const tonnes = kg / 1000;
  return {
    tonnes,
    kg,
    tonnesLabel: `${formatTonnes(tonnes)} tCO₂e`,
    kgLabel: `${kg.toLocaleString('en-US', { maximumFractionDigits: 2 })} kgCO₂e`,
  };
}

/**
 * Format share percentage safely without divide-by-zero NaN.
 */
export function formatPercent(part: number, total: number, decimals = 1): string {
  const safePart = finiteOrZero(part);
  const safeTotal = finiteOrZero(total);
  if (safeTotal <= 0) {
    return `${(0).toFixed(decimals)}%`;
  }
  const pct = (safePart / safeTotal) * 100;
  return `${pct.toFixed(decimals)}%`;
}

/**
 * Format an emission factor with explicit fixed decimal precision (default 4).
 */
export function formatFactor(factor: number, decimals = 4): string {
  const safe = finiteOrZero(factor);
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export interface LedgerActivityLike {
  scope?: string;
  totalEmissionsKgCo2e?: number;
  calculationStatus?: string;
}

export interface LedgerSummary {
  scope1Kg: number;
  scope2Kg: number;
  scope3Kg: number;
  totalKg: number;
  totalCount: number;
  calculatedCount: number;
  pendingCount: number;
  errorCount: number;
  coveragePct: number;
}

/**
 * Compute reconciled accounting totals and calculation coverage across ledger rows.
 */
export function computeLedgerSummary(activities: LedgerActivityLike[]): LedgerSummary {
  let scope1Kg = 0;
  let scope2Kg = 0;
  let scope3Kg = 0;
  let calculatedCount = 0;
  let pendingCount = 0;
  let errorCount = 0;

  for (const row of activities) {
    const kg = finiteOrZero(row.totalEmissionsKgCo2e ?? 0);
    const scopeKey = getScopeMeta(row.scope).key;
    if (scopeKey === 'scope1') scope1Kg += kg;
    else if (scopeKey === 'scope2') scope2Kg += kg;
    else scope3Kg += kg;

    const status = (row.calculationStatus || 'pending').toLowerCase();
    if (status === 'calculated' || status === 'verified') {
      calculatedCount += 1;
    } else if (status === 'error' || status === 'failed') {
      errorCount += 1;
    } else {
      pendingCount += 1;
    }
  }

  const totalKg = scope1Kg + scope2Kg + scope3Kg;
  const totalCount = activities.length;
  const coveragePct = totalCount > 0 ? (calculatedCount / totalCount) * 100 : 0;

  return {
    scope1Kg,
    scope2Kg,
    scope3Kg,
    totalKg,
    totalCount,
    calculatedCount,
    pendingCount,
    errorCount,
    coveragePct,
  };
}

/**
 * Thailand Clean Air Act / Pollution Control Department (PCD) & DIW thresholds.
 */
export const THAILAND_PCD_LIMITS = {
  pm25_24h: 37.5,
  pm25_annual: 15,
  pm10_24h: 120,
  pm10_annual: 50,
  stack_biomass_mg_nm3: 90,
  stack_general_mg_nm3: 50,
} as const;

/**
 * Format particulate matter mass (PM2.5 / PM10) with appropriate g / kg / t unit scaling.
 */
export function formatParticulateMass(kg: number): string {
  const safe = finiteOrZero(kg);
  if (Math.abs(safe) >= 1000) {
    return `${formatTonnes(safe / 1000, 3)} t`;
  }
  if (Math.abs(safe) > 0 && Math.abs(safe) < 0.01) {
    return `${(safe * 1000).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} g`;
  }
  return `${safe.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} kg`;
}

/**
 * Format ambient dust concentration in µg/m³.
 */
export function formatDustConcentration(ugM3: number | null | undefined): string {
  if (ugM3 === null || ugM3 === undefined || !Number.isFinite(ugM3)) {
    return '—';
  }
  return `${ugM3.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} µg/m³`;
}
