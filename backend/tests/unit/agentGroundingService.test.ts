jest.mock('../../src/config/database', () => ({
  db: {
    query: jest.fn(),
    queryOne: jest.fn(),
  },
}));

import { db } from '../../src/config/database';
import {
  fallbackNarrative,
  groundingPromptBlock,
  loadProjectGrounding,
} from '../../src/services/agentGroundingService';

const project = {
  id: 'p-1',
  name: 'Sugar Mill',
  organization: 'ThaiSugar',
  industry: 'food',
  country: 'TH',
  baseline_year: 2023,
  reporting_year: 2026,
  status: 'active',
};

const activities = [
  {
    id: 'a-1', name: 'Boiler', scope: 'scope1', scope3_category: null, activity_type: 'stationary',
    quantity: 10, unit: 't', year: 2025, reporting_period_start: '2025-01-01',
    calculation_status: 'calculated', total_emissions_kg_co2e: 100, emission_factor: 10,
    emission_factor_used: 'ef-1', data_quality_score: 4, verification_status: 'verified',
  },
  {
    id: 'a-2', name: 'Grid power', scope: 'scope2', scope3_category: null, activity_type: 'electricity',
    quantity: 20, unit: 'kWh', year: 2026, reporting_period_start: '2026-02-01',
    calculation_status: 'calculated', total_emissions_kg_co2e: 110, emission_factor: 0.4,
    emission_factor_used: 'ef-2', data_quality_score: 3, verification_status: 'verified',
  },
  {
    id: 'a-3', name: 'Travel', scope: 'scope3', scope3_category: 'business_travel', activity_type: 'travel',
    quantity: 5, unit: 'km', year: 2026, reporting_period_start: '2026-03-01',
    calculation_status: 'pending', total_emissions_kg_co2e: null, emission_factor: null,
    emission_factor_used: null, data_quality_score: null, verification_status: 'unverified',
  },
  {
    id: 'a-4', name: 'Spike', scope: 'scope1', scope3_category: null, activity_type: 'process',
    quantity: 1, unit: 't', year: 2026, reporting_period_start: '2026-04-01',
    calculation_status: 'calculated', total_emissions_kg_co2e: 900, emission_factor: 2,
    emission_factor_used: 'ef-3', data_quality_score: 2, verification_status: 'unverified',
  },
  {
    id: 'a-5', name: 'Fleet A', scope: 'scope1', scope3_category: null, activity_type: 'mobile',
    quantity: 8, unit: 't', year: 2026, reporting_period_start: '2026-05-01',
    calculation_status: 'calculated', total_emissions_kg_co2e: 95, emission_factor: 2,
    emission_factor_used: 'ef-4', data_quality_score: 4, verification_status: 'verified',
  },
  {
    id: 'a-6', name: 'Fleet B', scope: 'scope1', scope3_category: null, activity_type: 'mobile',
    quantity: 9, unit: 't', year: 2026, reporting_period_start: '2026-06-01',
    calculation_status: 'calculated', total_emissions_kg_co2e: 105, emission_factor: 2,
    emission_factor_used: 'ef-5', data_quality_score: 4, verification_status: 'verified',
  },
];

describe('loadProjectGrounding', () => {
  beforeEach(() => {
    (db.queryOne as jest.Mock).mockResolvedValue(project);
    (db.query as jest.Mock).mockResolvedValue({ rows: activities, rowCount: activities.length });
  });

  it('uses calculated DB totals and flags missing factors, gaps, and outliers', async () => {
    const grounding = await loadProjectGrounding('p-1');
    expect(grounding.metrics.totalEmissionsKg).toBe(1310);
    expect(grounding.metrics.calculatedCount).toBe(5);
    expect(grounding.metrics.byScope.find((row) => row.scope === 'scope1')?.emissionsKg).toBe(1200);
    expect(grounding.quality.missingFactors.map((row) => row.id)).toEqual(['a-3']);
    expect(grounding.quality.uncalculated).toHaveLength(1);
    expect(grounding.quality.outliers.some((row) => row.id === 'a-4')).toBe(true);
    expect(grounding.quality.gaps.join(' ')).toMatch(/missing an emission factor/);
    expect(grounding.metrics.byYear.map((row) => row.period)).toEqual(['2025', '2026']);
  });

  it('throws when the project is missing', async () => {
    (db.queryOne as jest.Mock).mockResolvedValue(null);
    await expect(loadProjectGrounding('missing')).rejects.toThrow('Project not found');
  });

  it('puts official metrics into the prompt block and fallback text', async () => {
    const grounding = await loadProjectGrounding('p-1');
    const prompt = groundingPromptBlock(grounding);
    expect(prompt).toContain('"totalEmissionsKg": 1310');
    const fallback = fallbackNarrative(grounding, 'report');
    expect(fallback).toMatch(/Non-LLM summary/);
    expect(fallback).toContain('1310 kgCO2e');
  });
});
