/**
 * Project-scoped grounding data for LLM prompts and deterministic fallbacks.
 * Official totals always come from calculated activity rows in the database.
 */
import { db } from '../config/database';
import { NotFoundError } from '../middleware/errorHandler';
import { roundTo } from '../utils/helpers';

export interface GroundingActivity {
  id: string;
  name: string;
  scope: string;
  scope3Category: string | null;
  activityType: string;
  quantity: number | null;
  unit: string | null;
  year: number | null;
  periodStart: string | null;
  calculationStatus: string;
  emissionsKg: number | null;
  emissionFactor: number | null;
  hasFactor: boolean;
  dataQualityScore: number | null;
  verificationStatus: string | null;
}

export interface ScopeTotal {
  scope: string;
  emissionsKg: number;
  activityCount: number;
}

export interface CategoryTotal {
  category: string;
  emissionsKg: number;
  activityCount: number;
}

export interface PeriodTotal {
  period: string;
  scope1: number;
  scope2: number;
  scope3: number;
  total: number;
}

export interface OutlierActivity {
  id: string;
  name: string;
  emissionsKg: number;
  zScore: number;
}

/** Numeric columns that PostgreSQL may return as strings or numbers. */
type NumericDbValue = string | number | null;

export interface ProjectGrounding {
  project: {
    id: string;
    name: string;
    organization: string | null;
    industry: string | null;
    country: string | null;
    baselineYear: number;
    reportingYear: number;
    status: string;
  };
  metrics: {
    totalEmissionsKg: number;
    calculatedCount: number;
    pendingCount: number;
    activityCount: number;
    byScope: ScopeTotal[];
    byCategory: CategoryTotal[];
    byYear: PeriodTotal[];
    byMonth: PeriodTotal[];
  };
  quality: {
    missingFactors: Array<{ id: string; name: string; scope: string }>;
    uncalculated: Array<{ id: string; name: string; status: string }>;
    missingQualityScore: Array<{ id: string; name: string }>;
    unverified: Array<{ id: string; name: string }>;
    outliers: OutlierActivity[];
    gaps: string[];
  };
  activities: GroundingActivity[];
}

/** Convert unknown DB/cell values to strings without Object's default '[object Object]'. */
function stringifyUnknown(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (typeof value === 'symbol') return value.toString();
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  }
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

function num(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(stringifyUnknown(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function isoDate(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = stringifyUnknown(value);
  return text.length >= 10 ? text.slice(0, 10) : text;
}

function monthKey(periodStart: string | null, year: number | null): string {
  if (periodStart && periodStart.length >= 7) return periodStart.slice(0, 7);
  if (year) return `${year}-00`;
  return 'unknown';
}

function detectOutliers(activities: GroundingActivity[]): OutlierActivity[] {
  const calculated = activities.filter((a) => a.emissionsKg !== null && a.calculationStatus === 'calculated');
  if (calculated.length < 3) return [];
  const values = calculated.map((a) => a.emissionsKg as number);
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  if (std === 0) return [];
  return calculated
    .map((a) => ({
      id: a.id,
      name: a.name,
      emissionsKg: a.emissionsKg as number,
      zScore: roundTo(((a.emissionsKg as number) - mean) / std, 2),
    }))
    .filter((row) => Math.abs(row.zScore) >= 2)
    .sort((a, b) => Math.abs(b.zScore) - Math.abs(a.zScore))
    .slice(0, 15);
}

function emptyPeriod(): PeriodTotal {
  return { period: '', scope1: 0, scope2: 0, scope3: 0, total: 0 };
}

function addToPeriod(map: Map<string, PeriodTotal>, key: string, scope: string, emissions: number) {
  const row = map.get(key) ?? { ...emptyPeriod(), period: key };
  if (scope === 'scope1') row.scope1 += emissions;
  else if (scope === 'scope2') row.scope2 += emissions;
  else row.scope3 += emissions;
  row.total += emissions;
  map.set(key, row);
}

export async function loadProjectGrounding(projectId: string): Promise<ProjectGrounding> {
  const project = await db.queryOne<{
    id: string;
    name: string;
    organization: string | null;
    industry: string | null;
    country: string | null;
    baseline_year: number;
    reporting_year: number;
    status: string;
  }>(
    `SELECT id, name, organization, industry, country, baseline_year, reporting_year, status
     FROM projects WHERE id = $1`,
    [projectId]
  );
  if (!project) throw new NotFoundError('Project not found');

  const activityResult = await db.query<{
    id: string;
    name: string;
    scope: string;
    scope3_category: string | null;
    activity_type: string;
    quantity: NumericDbValue;
    unit: string | null;
    year: number | null;
    reporting_period_start: Date | string | null;
    calculation_status: string;
    total_emissions_kg_co2e: NumericDbValue;
    emission_factor: NumericDbValue;
    emission_factor_used: string | null;
    data_quality_score: number | null;
    verification_status: string | null;
  }>(
    `SELECT id, name, scope, scope3_category, activity_type,
            COALESCE(quantity, activity_data) AS quantity,
            COALESCE(unit, activity_unit) AS unit,
            year, reporting_period_start, calculation_status,
            total_emissions_kg_co2e, emission_factor, emission_factor_used,
            data_quality_score, verification_status
     FROM activities
     WHERE project_id = $1
     ORDER BY year NULLS LAST, name
     LIMIT 500`,
    [projectId]
  );

  const activities: GroundingActivity[] = activityResult.rows.map((row) => {
    const hasFactor = row.emission_factor !== null && row.emission_factor !== undefined
      || Boolean(row.emission_factor_used);
    return {
      id: row.id,
      name: row.name,
      scope: row.scope,
      scope3Category: row.scope3_category,
      activityType: row.activity_type,
      quantity: row.quantity === null || row.quantity === undefined ? null : num(row.quantity),
      unit: row.unit,
      year: row.year,
      periodStart: isoDate(row.reporting_period_start),
      calculationStatus: row.calculation_status || 'pending',
      emissionsKg: row.total_emissions_kg_co2e === null || row.total_emissions_kg_co2e === undefined
        ? null
        : num(row.total_emissions_kg_co2e),
      emissionFactor: row.emission_factor === null || row.emission_factor === undefined
        ? null
        : num(row.emission_factor),
      hasFactor,
      dataQualityScore: row.data_quality_score,
      verificationStatus: row.verification_status,
    };
  });

  const calculated = activities.filter((a) => a.calculationStatus === 'calculated' && a.emissionsKg !== null);
  const totalEmissionsKg = roundTo(calculated.reduce((sum, a) => sum + (a.emissionsKg || 0), 0), 4);

  const scopeMap = new Map<string, ScopeTotal>();
  const categoryMap = new Map<string, CategoryTotal>();
  const yearMap = new Map<string, PeriodTotal>();
  const monthMap = new Map<string, PeriodTotal>();

  for (const activity of calculated) {
    const emissions = activity.emissionsKg || 0;
    const scopeRow = scopeMap.get(activity.scope) ?? { scope: activity.scope, emissionsKg: 0, activityCount: 0 };
    scopeRow.emissionsKg += emissions;
    scopeRow.activityCount += 1;
    scopeMap.set(activity.scope, scopeRow);

    if (activity.scope === 'scope3' && activity.scope3Category) {
      const cat = categoryMap.get(activity.scope3Category) ?? {
        category: activity.scope3Category,
        emissionsKg: 0,
        activityCount: 0,
      };
      cat.emissionsKg += emissions;
      cat.activityCount += 1;
      categoryMap.set(activity.scope3Category, cat);
    }

    addToPeriod(yearMap, String(activity.year || 'unknown'), activity.scope, emissions);
    addToPeriod(monthMap, monthKey(activity.periodStart, activity.year), activity.scope, emissions);
  }

  const missingFactors = activities
    .filter((a) => !a.hasFactor)
    .map((a) => ({ id: a.id, name: a.name, scope: a.scope }));
  const uncalculated = activities
    .filter((a) => a.calculationStatus !== 'calculated')
    .map((a) => ({ id: a.id, name: a.name, status: a.calculationStatus }));
  const missingQualityScore = activities
    .filter((a) => a.dataQualityScore === null || a.dataQualityScore === undefined)
    .map((a) => ({ id: a.id, name: a.name }));
  const unverified = activities
    .filter((a) => !a.verificationStatus || a.verificationStatus === 'unverified')
    .map((a) => ({ id: a.id, name: a.name }));
  const outliers = detectOutliers(activities);

  const gaps: string[] = [];
  if (activities.length === 0) gaps.push('The project has no activities.');
  if (missingFactors.length > 0) gaps.push(`${missingFactors.length} activities are missing an emission factor.`);
  if (uncalculated.length > 0) gaps.push(`${uncalculated.length} activities are not calculated.`);
  if (missingQualityScore.length > 0) gaps.push(`${missingQualityScore.length} activities have no data-quality score.`);
  if (unverified.length > 0) gaps.push(`${unverified.length} activities are unverified.`);
  if (outliers.length > 0) gaps.push(`${outliers.length} calculated activities look like emission outliers.`);

  const roundPeriod = (row: PeriodTotal): PeriodTotal => ({
    period: row.period,
    scope1: roundTo(row.scope1, 4),
    scope2: roundTo(row.scope2, 4),
    scope3: roundTo(row.scope3, 4),
    total: roundTo(row.total, 4),
  });

  return {
    project: {
      id: project.id,
      name: project.name,
      organization: project.organization,
      industry: project.industry,
      country: project.country,
      baselineYear: project.baseline_year,
      reportingYear: project.reporting_year,
      status: project.status,
    },
    metrics: {
      totalEmissionsKg,
      calculatedCount: calculated.length,
      pendingCount: activities.length - calculated.length,
      activityCount: activities.length,
      byScope: [...scopeMap.values()].map((row) => ({
        ...row,
        emissionsKg: roundTo(row.emissionsKg, 4),
      })),
      byCategory: [...categoryMap.values()].map((row) => ({
        ...row,
        emissionsKg: roundTo(row.emissionsKg, 4),
      })),
      byYear: [...yearMap.values()].map(roundPeriod).sort((a, b) => a.period.localeCompare(b.period)),
      byMonth: [...monthMap.values()].map(roundPeriod).sort((a, b) => a.period.localeCompare(b.period)),
    },
    quality: {
      missingFactors: missingFactors.slice(0, 50),
      uncalculated: uncalculated.slice(0, 50),
      missingQualityScore: missingQualityScore.slice(0, 50),
      unverified: unverified.slice(0, 50),
      outliers,
      gaps,
    },
    activities: activities.slice(0, 80),
  };
}

/** Compact JSON for prompts. Official totals are included as-is. */
export function groundingPromptBlock(grounding: ProjectGrounding): string {
  return JSON.stringify(
    {
      project: grounding.project,
      officialMetrics: grounding.metrics,
      dataQuality: {
        gaps: grounding.quality.gaps,
        missingFactors: grounding.quality.missingFactors,
        uncalculated: grounding.quality.uncalculated,
        outliers: grounding.quality.outliers,
        missingQualityScoreCount: grounding.quality.missingQualityScore.length,
        unverifiedCount: grounding.quality.unverified.length,
      },
      sampleActivities: grounding.activities.map((a) => ({
        id: a.id,
        name: a.name,
        scope: a.scope,
        category: a.scope3Category,
        type: a.activityType,
        year: a.year,
        status: a.calculationStatus,
        emissionsKg: a.emissionsKg,
        hasFactor: a.hasFactor,
      })),
    },
    null,
    2
  );
}

export function fallbackNarrative(grounding: ProjectGrounding, kind: 'trends' | 'analysis' | 'report' | 'chat'): string {
  const { project, metrics, quality } = grounding;
  const scopeLines = metrics.byScope
    .map((row) => `- ${row.scope}: ${row.emissionsKg} kgCO2e across ${row.activityCount} calculated activities`)
    .join('\n') || '- No calculated scope totals yet.';
  const yearLines = metrics.byYear
    .map((row) => `- ${row.period}: total ${row.total} kgCO2e (S1 ${row.scope1}, S2 ${row.scope2}, S3 ${row.scope3})`)
    .join('\n') || '- No yearly totals yet.';
  const gapLines = quality.gaps.map((gap) => `- ${gap}`).join('\n') || '- No data-quality gaps were detected from the stored rows.';
  const outlierLines = quality.outliers
    .map((row) => `- ${row.name}: ${row.emissionsKg} kgCO2e (z=${row.zScore})`)
    .join('\n') || '- No statistical outliers at |z| ≥ 2.';

  const header =
    `Non-LLM summary for ${project.name} (${project.reportingYear}). ` +
    `Official calculated total: ${metrics.totalEmissionsKg} kgCO2e from ${metrics.calculatedCount} calculated activities.`;

  if (kind === 'trends') {
    return `${header}\n\nEmissions by year:\n${yearLines}\n\nEmissions by scope:\n${scopeLines}`;
  }
  if (kind === 'analysis') {
    return `${header}\n\nData-quality gaps:\n${gapLines}\n\nOutliers:\n${outlierLines}\n\nScope totals:\n${scopeLines}`;
  }
  if (kind === 'report') {
    return (
      `${header}\n\nThis narrative was generated from stored project metrics because the LLM provider was unavailable.\n\n` +
      `Scope totals:\n${scopeLines}\n\nYearly totals:\n${yearLines}\n\nData-quality notes:\n${gapLines}\n\n` +
      `This text is advisory. GHG calculations, signatures, and report approval remain on the deterministic services.`
    );
  }
  return `${header}\n\nScope totals:\n${scopeLines}\n\nGaps:\n${gapLines}`;
}
