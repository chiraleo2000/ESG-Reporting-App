import {
  THAILAND_CLEAN_AIR_STANDARDS,
  CONTROL_TECHNOLOGIES,
  PARTICULATE_EMISSION_FACTORS,
  resolveControlTechnology,
  lookupParticulateFactors,
  calculateActivityParticulates,
  calculateStackMassEmissions,
  evaluateAmbientCompliance,
} from '../../src/services/particulateService';

describe('particulateService (Thailand Clean Air Act PM2.5 & PM10)', () => {
  it('exposes Thailand PCD, DIW, WHO thresholds, controls, and AP-42/EMEP factors', () => {
    expect(THAILAND_CLEAN_AIR_STANDARDS.ambient.pm25_24h_ug_m3).toBe(37.5);
    expect(THAILAND_CLEAN_AIR_STANDARDS.ambient.pm25_annual_ug_m3).toBe(15);
    expect(THAILAND_CLEAN_AIR_STANDARDS.ambient.pm10_24h_ug_m3).toBe(120);
    expect(THAILAND_CLEAN_AIR_STANDARDS.ambient.pm10_annual_ug_m3).toBe(50);
    expect(THAILAND_CLEAN_AIR_STANDARDS.stack.biomassBoilerPmMgNm3).toBe(90);
    expect(THAILAND_CLEAN_AIR_STANDARDS.prtrLinked).toBe(true);
    expect(PARTICULATE_EMISSION_FACTORS.length).toBeGreaterThanOrEqual(20);
    expect(resolveControlTechnology('BAGHOUSE').pm25EfficiencyPct).toBe(98.5);
    expect(resolveControlTechnology('unknown_xyz').id).toBe('none');
  });

  it('matches direct factorId, process keywords, unit scaling, and indirect Scope 2 exclusions', () => {
    const direct = lookupParticulateFactors('stationary_combustion', 'kg', undefined, 'bagasse_boiler');
    expect(direct.matched).toBe(true);
    expect(direct.factorId).toBe('bagasse_boiler');
    expect(direct.pm10FactorKg).toBeCloseTo(0.0078, 6);
    expect(direct.pm25FactorKg).toBeCloseTo(0.0042, 6);

    const keyword = lookupParticulateFactors('process_emissions', 'tonne', 'Clinker Rotary Kiln #1');
    expect(keyword.factorId).toBe('cement_clinker_kiln');
    expect(keyword.pm10FactorKg).toBe(65);

    const indirect = lookupParticulateFactors('purchased_electricity', 'kWh', 'Grid Power');
    expect(indirect.matched).toBe(false);
    expect(indirect.pm25FactorKg).toBe(0);
    expect(indirect.pm10FactorKg).toBe(0);
  });

  it('calculates controlled and uncontrolled PM2.5/PM10 with efficiency clamping', () => {
    const bagasseScrubbed = calculateActivityParticulates({
      activityType: 'stationary_combustion',
      quantity: 1000,
      unit: 'tonne',
      factorId: 'bagasse_boiler',
      controlTechnology: 'wet_scrubber',
    });
    expect(bagasseScrubbed.uncontrolledPm25Kg).toBe(4200);
    expect(bagasseScrubbed.uncontrolledPm10Kg).toBe(7800);
    expect(bagasseScrubbed.pm25Kg).toBe(630);
    expect(bagasseScrubbed.pm10Kg).toBe(390);
    expect(bagasseScrubbed.pm25Formula).toContain('630 kg PM2.5');

    const clamped = calculateActivityParticulates({
      activityType: 'open_burning',
      quantity: 10,
      unit: 'tonne',
      nameOrDescription: 'sugarcane open burn',
      customPm25ControlEfficiencyPct: 120,
      customPm10ControlEfficiencyPct: -5,
      customPm25FactorKg: 7.0,
      customPm10FactorKg: 9.0,
    });
    expect(clamped.pm25ControlEfficiencyPct).toBe(99.9);
    expect(clamped.pm10ControlEfficiencyPct).toBe(0);
    expect(clamped.pm10Kg).toBe(90);
    expect(CONTROL_TECHNOLOGIES.cyclone.pm10EfficiencyPct).toBe(75);
  });

  it('converts stack CEMS concentration + flow to mass and evaluates DIW compliance', () => {
    const okStack = calculateStackMassEmissions({
      stackPmMgNm3: 42.5,
      flowNm3PerHr: 28000,
      operatingHours: 720,
    });
    // 42.5 * 28000 * 720 / 1e6 = 856.8 kg total PM
    expect(okStack.totalPmKg).toBeCloseTo(856.8, 3);
    expect(okStack.pm10Kg).toBeCloseTo(856.8 * 0.85, 3);
    expect(okStack.pm25Kg).toBeCloseTo(856.8 * 0.6, 3);
    expect(okStack.complianceStatus).toBe('compliant');

    const warnStack = calculateStackMassEmissions({
      stackPmMgNm3: 75,
      flowNm3PerHr: 1000,
      operatingHours: 10,
    });
    expect(warnStack.complianceStatus).toBe('warning');

    const badStack = calculateStackMassEmissions({
      stackPmMgNm3: 110,
      flowNm3PerHr: 1000,
      operatingHours: 10,
      stackLimitMgNm3: 90,
    });
    expect(badStack.complianceStatus).toBe('exceeded');
  });

  it('evaluates 24-hour and annual ambient dust averages against Thai PCD limits', () => {
    const clean = evaluateAmbientCompliance(20, 60, '24h');
    expect(clean.overallStatus).toBe('compliant');

    const warn = evaluateAmbientCompliance(32, 80, '24h');
    expect(warn.overallStatus).toBe('warning');

    const exceeded24 = evaluateAmbientCompliance(40, 110, '24h');
    expect(exceeded24.overallStatus).toBe('exceeded');
    expect(exceeded24.pm25.status).toBe('exceeded');

    const exceededAnnual = evaluateAmbientCompliance(16, 55, 'annual');
    expect(exceededAnnual.overallStatus).toBe('exceeded');
    expect(exceededAnnual.pm25.pcdLimitUgM3).toBe(15);
    expect(exceededAnnual.pm10.pcdLimitUgM3).toBe(50);

    const unknown = evaluateAmbientCompliance(null, null, '24h');
    expect(unknown.overallStatus).toBe('unknown');
  });
});
