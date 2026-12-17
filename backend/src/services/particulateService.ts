import { roundTo } from '../utils/helpers';

export type ControlTechnologyKey =
  | 'none'
  | 'cyclone'
  | 'wet_scrubber'
  | 'esp'
  | 'baghouse';

export type ComplianceStatus = 'compliant' | 'warning' | 'exceeded';

export interface ControlTechnologySpec {
  id: ControlTechnologyKey;
  name: string;
  pm10EfficiencyPct: number;
  pm25EfficiencyPct: number;
  description: string;
}

export interface ParticulateEmissionFactor {
  id: string;
  processName: string;
  activityType: string;
  keywords: string[];
  unit: string;
  pm10FactorKg: number;
  pm25FactorKg: number;
  source: string;
  defaultControl: ControlTechnologyKey;
}

export interface ParticulateCalculationInput {
  activityType: string;
  quantity: number;
  unit: string;
  nameOrDescription?: string;
  factorId?: string;
  controlTechnology?: string;
  customPm25ControlEfficiencyPct?: number;
  customPm10ControlEfficiencyPct?: number;
  customPm25FactorKg?: number;
  customPm10FactorKg?: number;
}

export interface ParticulateCalculationResult {
  factorId: string;
  matchedProcess: string;
  source: string;
  quantity: number;
  unit: string;
  controlTechnology: ControlTechnologyKey;
  controlTechnologyName: string;
  pm25FactorKg: number;
  pm10FactorKg: number;
  pm25ControlEfficiencyPct: number;
  pm10ControlEfficiencyPct: number;
  uncontrolledPm25Kg: number;
  uncontrolledPm10Kg: number;
  pm25Kg: number;
  pm10Kg: number;
  pm25Formula: string;
  pm10Formula: string;
  estimationMethod: string;
}

export interface StackMassInput {
  stackPmMgNm3: number;
  flowNm3PerHr: number;
  operatingHours: number;
  pm25Fraction?: number;
  pm10Fraction?: number;
  stackLimitMgNm3?: number;
}

export interface StackMassResult {
  stackPmMgNm3: number;
  flowNm3PerHr: number;
  operatingHours: number;
  totalPmKg: number;
  pm10Kg: number;
  pm25Kg: number;
  stackLimitMgNm3: number;
  complianceStatus: ComplianceStatus;
  ratioToLimitPct: number;
}

export interface AmbientPollutantEvaluation {
  valueUgM3: number | null;
  pcdLimitUgM3: number;
  whoGuidelineUgM3: number;
  ratioToPcdPct: number | null;
  status: ComplianceStatus | 'unknown';
}

export interface AmbientComplianceResult {
  period: '24h' | 'annual';
  authority: string;
  pm25: AmbientPollutantEvaluation;
  pm10: AmbientPollutantEvaluation;
  overallStatus: ComplianceStatus | 'unknown';
}

/**
 * Thailand Clean Air Management Act (พ.ร.บ. บริหารจัดการเพื่ออากาศสะอาด) reference thresholds:
 * - PCD National Ambient Air Quality Standards (24h PM2.5 = 37.5 µg/m³, annual = 15 µg/m³;
 *   24h PM10 = 120 µg/m³, annual = 50 µg/m³)
 * - WHO Global Air Quality Guidelines (2021) for benchmark comparison
 * - DIW / MNRE B.E. 2566 stationary stack PM limits (50–90 mg/Nm³)
 * - Integrated PRTR facility reporting mandate
 */
export const THAILAND_CLEAN_AIR_STANDARDS = {
  actName: 'Thailand Clean Air Management Act (พ.ร.บ. บริหารจัดการเพื่ออากาศสะอาด)',
  prtrLinked: true,
  ambient: {
    pm25_24h_ug_m3: 37.5,
    pm25_annual_ug_m3: 15,
    pm10_24h_ug_m3: 120,
    pm10_annual_ug_m3: 50,
    authority: 'Pollution Control Department (PCD Thailand)',
  },
  whoGuidelines: {
    pm25_24h_ug_m3: 15,
    pm25_annual_ug_m3: 5,
    pm10_24h_ug_m3: 45,
    pm10_annual_ug_m3: 15,
    authority: 'WHO Global Air Quality Guidelines (2021)',
  },
  stack: {
    biomassBoilerPmMgNm3: 90,
    generalIndustrialPmMgNm3: 50,
    authority: 'DIW / MNRE B.E. 2566',
  },
};

export const CONTROL_TECHNOLOGIES: Record<ControlTechnologyKey, ControlTechnologySpec> = {
  none: {
    id: 'none',
    name: 'Uncontrolled (No Abatement)',
    pm10EfficiencyPct: 0,
    pm25EfficiencyPct: 0,
    description: 'No dedicated particulate abatement hardware installed',
  },
  cyclone: {
    id: 'cyclone',
    name: 'Cyclone / Multi-cyclone',
    pm10EfficiencyPct: 75,
    pm25EfficiencyPct: 25,
    description: 'Centrifugal coarse fly-ash collector; moderate PM10 capture, low fine PM2.5 capture',
  },
  wet_scrubber: {
    id: 'wet_scrubber',
    name: 'Wet Scrubber (Venturi / Spray)',
    pm10EfficiencyPct: 95,
    pm25EfficiencyPct: 85,
    description: 'High-energy liquid scrubbing for boiler flue gas and hot industrial exhaust',
  },
  esp: {
    id: 'esp',
    name: 'Electrostatic Precipitator (ESP)',
    pm10EfficiencyPct: 98,
    pm25EfficiencyPct: 94,
    description: 'High-voltage electrostatic particulate precipitation for power, cement, and sugar boilers',
  },
  baghouse: {
    id: 'baghouse',
    name: 'Fabric Filter (Baghouse)',
    pm10EfficiencyPct: 99.5,
    pm25EfficiencyPct: 98.5,
    description: 'Best available filtration media achieving >98% capture down to submicron PM2.5',
  },
};

/**
 * Uncontrolled particulate emission factors derived from US EPA AP-42 and EMEP/EEA Guidebook.
 */
export const PARTICULATE_EMISSION_FACTORS: ParticulateEmissionFactor[] = [
  // Stationary Combustion
  {
    id: 'bagasse_boiler',
    processName: 'Bagasse-Fired Boiler (Sugar Mill CHP)',
    activityType: 'stationary_combustion',
    keywords: ['bagasse', 'sugarcane_fuel', 'chp', 'biomass_boiler'],
    unit: 'tonne',
    pm10FactorKg: 7.8,
    pm25FactorKg: 4.2,
    source: 'US EPA AP-42 Ch. 9.10.1 / Ch. 1.8',
    defaultControl: 'wet_scrubber',
  },
  {
    id: 'biomass_wood_boiler',
    processName: 'Wood / Biomass Industrial Boiler',
    activityType: 'stationary_combustion',
    keywords: ['biomass', 'wood', 'pellet', 'rice_husk', 'palm_shell', 'bark'],
    unit: 'tonne',
    pm10FactorKg: 5.5,
    pm25FactorKg: 3.8,
    source: 'US EPA AP-42 Ch. 1.6 / EMEP 1.A.2',
    defaultControl: 'cyclone',
  },
  {
    id: 'coal_boiler',
    processName: 'Coal Industrial Boiler (Uncontrolled)',
    activityType: 'stationary_combustion',
    keywords: ['coal', 'lignite', 'anthracite', 'bituminous'],
    unit: 'tonne',
    pm10FactorKg: 23.0,
    pm25FactorKg: 6.0,
    source: 'US EPA AP-42 Ch. 1.1',
    defaultControl: 'esp',
  },
  {
    id: 'diesel_generator',
    processName: 'Stationary Diesel Engine / Generator',
    activityType: 'stationary_combustion',
    keywords: ['diesel', 'gasoil', 'generator'],
    unit: 'liters',
    pm10FactorKg: 0.0025,
    pm25FactorKg: 0.0024,
    source: 'US EPA AP-42 Ch. 3.3 / 3.4',
    defaultControl: 'none',
  },
  {
    id: 'heavy_fuel_oil_boiler',
    processName: 'Heavy Fuel Oil (Bunker / No. 6) Boiler',
    activityType: 'stationary_combustion',
    keywords: ['heavy_fuel', 'bunker', 'hfo'],
    unit: 'liters',
    pm10FactorKg: 0.0018,
    pm25FactorKg: 0.0013,
    source: 'US EPA AP-42 Ch. 1.3',
    defaultControl: 'none',
  },
  {
    id: 'fuel_oil_boiler',
    processName: 'Distillate Fuel Oil Boiler',
    activityType: 'stationary_combustion',
    keywords: ['fuel_oil', 'oil'],
    unit: 'liters',
    pm10FactorKg: 0.0012,
    pm25FactorKg: 0.00085,
    source: 'US EPA AP-42 Ch. 1.3',
    defaultControl: 'none',
  },
  {
    id: 'natural_gas_boiler',
    processName: 'Natural Gas Boiler / Turbine',
    activityType: 'stationary_combustion',
    keywords: ['natural_gas', 'gas', 'lng', 'cng'],
    unit: 'm3',
    pm10FactorKg: 0.0000076,
    pm25FactorKg: 0.0000076,
    source: 'US EPA AP-42 Ch. 1.4',
    defaultControl: 'none',
  },
  {
    id: 'lpg_boiler',
    processName: 'LPG Industrial Burner',
    activityType: 'stationary_combustion',
    keywords: ['lpg', 'propane', 'butane'],
    unit: 'kg',
    pm10FactorKg: 0.00015,
    pm25FactorKg: 0.00015,
    source: 'US EPA AP-42 Ch. 1.5',
    defaultControl: 'none',
  },
  // Mobile Combustion
  {
    id: 'mobile_diesel_fuel',
    processName: 'Heavy Diesel Fleet / Cane Haulage (Fuel)',
    activityType: 'mobile_combustion',
    keywords: ['diesel', 'fleet', 'truck', 'haulage'],
    unit: 'liters',
    pm10FactorKg: 0.0022,
    pm25FactorKg: 0.0021,
    source: 'EMEP/EEA 1.A.3.b / DEFRA',
    defaultControl: 'none',
  },
  {
    id: 'mobile_petrol_fuel',
    processName: 'Petrol / Gasoline Vehicles (Fuel)',
    activityType: 'mobile_combustion',
    keywords: ['petrol', 'gasoline'],
    unit: 'liters',
    pm10FactorKg: 0.00008,
    pm25FactorKg: 0.000075,
    source: 'EMEP/EEA 1.A.3.b',
    defaultControl: 'none',
  },
  {
    id: 'truck_heavy_km',
    processName: 'Heavy-Duty Diesel Truck (Distance + Tyre/Brake Wear)',
    activityType: 'mobile_combustion',
    keywords: ['truck', 'hgv', 'articulated', 'freight', 'transport'],
    unit: 'km',
    pm10FactorKg: 0.00038,
    pm25FactorKg: 0.00035,
    source: 'EMEP/EEA Road Transport 1.A.3.b',
    defaultControl: 'none',
  },
  {
    id: 'car_km',
    processName: 'Light Passenger / Commercial Fleet (Distance)',
    activityType: 'mobile_combustion',
    keywords: ['car', 'van', 'commut', 'vehicle'],
    unit: 'km',
    pm10FactorKg: 0.00006,
    pm25FactorKg: 0.000045,
    source: 'EMEP/EEA Road Transport 1.A.3.b',
    defaultControl: 'none',
  },
  // Industrial Process Emissions
  {
    id: 'cement_clinker_kiln',
    processName: 'Cement Clinker Rotary Kiln',
    activityType: 'process_emissions',
    keywords: ['clinker', 'kiln'],
    unit: 'tonne',
    pm10FactorKg: 65.0,
    pm25FactorKg: 28.0,
    source: 'US EPA AP-42 Ch. 11.6 / EMEP 2.A.1',
    defaultControl: 'baghouse',
  },
  {
    id: 'cement_production',
    processName: 'Portland Cement Finishing & Milling',
    activityType: 'process_emissions',
    keywords: ['cement'],
    unit: 'tonne',
    pm10FactorKg: 42.0,
    pm25FactorKg: 18.0,
    source: 'US EPA AP-42 Ch. 11.6',
    defaultControl: 'baghouse',
  },
  {
    id: 'steel_eaf',
    processName: 'Electric Arc Furnace (EAF) Steelmaking',
    activityType: 'process_emissions',
    keywords: ['eaf', 'electric_arc', 'steel'],
    unit: 'tonne',
    pm10FactorKg: 18.0,
    pm25FactorKg: 12.5,
    source: 'US EPA AP-42 Ch. 12.5 / EMEP 2.C.1',
    defaultControl: 'baghouse',
  },
  {
    id: 'steel_bof',
    processName: 'Basic Oxygen Furnace (BOF) Iron & Steel',
    activityType: 'process_emissions',
    keywords: ['bof', 'basic_oxygen', 'pig_iron', 'blast'],
    unit: 'tonne',
    pm10FactorKg: 22.0,
    pm25FactorKg: 15.0,
    source: 'US EPA AP-42 Ch. 12.5',
    defaultControl: 'esp',
  },
  {
    id: 'sugar_milling',
    processName: 'Sugar Cane Crushing, Drying & Refining Process',
    activityType: 'process_emissions',
    keywords: ['sugar', 'cane', 'mill', 'refining'],
    unit: 'tonne',
    pm10FactorKg: 1.4,
    pm25FactorKg: 0.65,
    source: 'US EPA AP-42 Ch. 9.10.1',
    defaultControl: 'wet_scrubber',
  },
  {
    id: 'lime_calcination',
    processName: 'Lime & Limestone Calcination',
    activityType: 'process_emissions',
    keywords: ['lime', 'limestone', 'calcination'],
    unit: 'tonne',
    pm10FactorKg: 12.0,
    pm25FactorKg: 4.2,
    source: 'US EPA AP-42 Ch. 11.17',
    defaultControl: 'baghouse',
  },
  {
    id: 'crushing_quarrying',
    processName: 'Aggregate Crushing, Screening & Quarrying',
    activityType: 'process_emissions',
    keywords: ['crush', 'quarry', 'stone', 'gravel', 'aggregate'],
    unit: 'tonne',
    pm10FactorKg: 0.35,
    pm25FactorKg: 0.055,
    source: 'US EPA AP-42 Ch. 11.19.2',
    defaultControl: 'wet_scrubber',
  },
  {
    id: 'material_handling',
    processName: 'Bulk Solid Conveying, Stockpiling & Bagging',
    activityType: 'process_emissions',
    keywords: ['convey', 'stockpile', 'handling', 'dry', 'grain', 'dust', 'milling'],
    unit: 'tonne',
    pm10FactorKg: 0.12,
    pm25FactorKg: 0.02,
    source: 'US EPA AP-42 Ch. 13.2.4',
    defaultControl: 'baghouse',
  },
  // Agricultural Residue Open Burning (Thailand Clean Air Act Priority)
  {
    id: 'sugarcane_open_burning',
    processName: 'Sugarcane Field Open Burning (Pre/Post Harvest)',
    activityType: 'open_burning',
    keywords: ['sugarcane', 'cane_burn', 'open_burn', 'stubble', 'burn'],
    unit: 'tonne',
    pm10FactorKg: 8.5,
    pm25FactorKg: 7.2,
    source: 'US EPA AP-42 Ch. 2.5 / EMEP 3.F / Thai PCD',
    defaultControl: 'none',
  },
  {
    id: 'crop_residue_open_burning',
    processName: 'Rice Straw / Maize Agricultural Open Burning',
    activityType: 'agricultural_burning',
    keywords: ['straw', 'maize', 'corn', 'rice', 'crop', 'residue'],
    unit: 'tonne',
    pm10FactorKg: 8.0,
    pm25FactorKg: 6.5,
    source: 'EMEP/EEA 3.F / IPCC',
    defaultControl: 'none',
  },
];

function normalizeUnitName(rawUnit: string): string {
  const lower = (rawUnit || '').trim().toLowerCase();
  if (lower === 'l' || lower === 'liter' || lower === 'liters' || lower === 'litre' || lower === 'litres') {
    return 'liters';
  }
  if (lower === 't' || lower === 'ton' || lower === 'tons' || lower === 'tonne' || lower === 'tonnes' || lower === 'mg') {
    return 'tonne';
  }
  if (lower === 'cubic_meter' || lower === 'nm3' || lower === 'm3') {
    return 'm3';
  }
  if (lower === 'kgs' || lower === 'kg') {
    return 'kg';
  }
  if (lower === 'km' || lower === 'kilometer' || lower === 'kilometers') {
    return 'km';
  }
  return lower;
}

function getMassScaleMultiplier(fromUnit: string, toUnit: string): number {
  if (fromUnit === toUnit) return 1;
  if (fromUnit === 'tonne' && toUnit === 'kg') return 0.001;
  if (fromUnit === 'kg' && toUnit === 'tonne') return 1000;
  return 1;
}

export function resolveControlTechnology(raw?: string): ControlTechnologySpec {
  const normalized = (raw || 'none').trim().toLowerCase() as ControlTechnologyKey;
  return CONTROL_TECHNOLOGIES[normalized] || CONTROL_TECHNOLOGIES.none;
}

function clampEfficiency(pct: number): number {
  if (!Number.isFinite(pct) || pct < 0) return 0;
  if (pct > 99.9) return 99.9;
  return pct;
}

/** Score every factor by activity type, name/description keywords and unit; first best wins. */
function findBestFactor(
  normalizedType: string,
  haystack: string,
  normalizedUnit: string
): { factor: ParticulateEmissionFactor | null; score: number } {
  let factor: ParticulateEmissionFactor | null = null;
  let best = 0;
  for (const candidate of PARTICULATE_EMISSION_FACTORS) {
    const score =
      (candidate.activityType === normalizedType ? 10 : 0) +
      (candidate.keywords.some((kw) => haystack.includes(kw)) ? 20 : 0) +
      (normalizeUnitName(candidate.unit) === normalizedUnit ? 5 : 0);
    if (score > best) {
      best = score;
      factor = candidate;
    }
  }
  return { factor, score: best };
}

/**
 * Look up baseline uncontrolled PM2.5 & PM10 emission factors for an activity or process.
 */
export function lookupParticulateFactors(
  activityType: string,
  unit: string,
  nameOrDescription?: string,
  factorId?: string
): {
  factorId: string;
  matchedProcess: string;
  pm25FactorKg: number;
  pm10FactorKg: number;
  unit: string;
  source: string;
  matched: boolean;
} {
  if (factorId) {
    const direct = PARTICULATE_EMISSION_FACTORS.find((f) => f.id === factorId);
    if (direct) {
      const requestedUnit = normalizeUnitName(unit || direct.unit);
      const scale = getMassScaleMultiplier(direct.unit, requestedUnit);
      return {
        factorId: direct.id,
        matchedProcess: direct.processName,
        pm25FactorKg: roundTo(direct.pm25FactorKg * scale, 10),
        pm10FactorKg: roundTo(direct.pm10FactorKg * scale, 10),
        unit: unit || direct.unit,
        source: direct.source,
        matched: true,
      };
    }
  }

  const normalizedType = (activityType || '').toLowerCase();
  const normalizedUnit = normalizeUnitName(unit);
  const haystack = `${normalizedType} ${(nameOrDescription || '').toLowerCase()}`;

  // Indirect Scope 2 energy purchases and pure refrigerant leakages have 0 direct stack PM
  if (
    normalizedType.startsWith('purchased_') ||
    normalizedType === 'fugitive_emissions' ||
    normalizedType === 'business_travel' ||
    normalizedType === 'employee_commuting'
  ) {
    return {
      factorId: 'zero_direct_pm',
      matchedProcess: 'No Direct Facility Particulate Emission (Indirect / Gas Only)',
      pm25FactorKg: 0,
      pm10FactorKg: 0,
      unit: unit || 'unit',
      source: 'Thailand Clean Air Act Inventory Scope',
      matched: false,
    };
  }

  // Score factors by activity type, keyword matches in name/description, and unit match
  const { factor: bestFactor, score: bestScore } = findBestFactor(normalizedType, haystack, normalizedUnit);

  if (bestFactor && bestScore >= 10) {
    const scale = getMassScaleMultiplier(normalizeUnitName(bestFactor.unit), normalizedUnit);
    return {
      factorId: bestFactor.id,
      matchedProcess: bestFactor.processName,
      pm25FactorKg: roundTo(bestFactor.pm25FactorKg * scale, 10),
      pm10FactorKg: roundTo(bestFactor.pm10FactorKg * scale, 10),
      unit: unit || bestFactor.unit,
      source: bestFactor.source,
      matched: true,
    };
  }

  // Conservative default for unmatched direct industrial combustion / transport
  const fallbackProcess =
    normalizedType === 'upstream_transport' || normalizedType === 'downstream_transport'
      ? PARTICULATE_EMISSION_FACTORS.find((f) => f.id === 'truck_heavy_km')!
      : PARTICULATE_EMISSION_FACTORS.find((f) => f.id === 'material_handling')!;

  const fallbackScale = getMassScaleMultiplier(normalizeUnitName(fallbackProcess.unit), normalizedUnit);
  return {
    factorId: fallbackProcess.id,
    matchedProcess: fallbackProcess.processName,
    pm25FactorKg: roundTo(fallbackProcess.pm25FactorKg * fallbackScale, 10),
    pm10FactorKg: roundTo(fallbackProcess.pm10FactorKg * fallbackScale, 10),
    unit: unit || fallbackProcess.unit,
    source: fallbackProcess.source,
    matched: false,
  };
}

/**
 * Calculate controlled and uncontrolled PM2.5 / PM10 mass emissions using:
 * E_PM = ActivityQuantity * EF_uncontrolled * (1 - controlEfficiency / 100)
 */
export function calculateActivityParticulates(
  input: ParticulateCalculationInput
): ParticulateCalculationResult {
  const safeQuantity = Number.isFinite(input.quantity) && input.quantity > 0 ? input.quantity : 0;
  const factorLookup = lookupParticulateFactors(
    input.activityType,
    input.unit,
    input.nameOrDescription,
    input.factorId
  );

  const pm25FactorKg =
    input.customPm25FactorKg !== undefined && Number.isFinite(input.customPm25FactorKg)
      ? Math.max(0, input.customPm25FactorKg)
      : factorLookup.pm25FactorKg;
  const pm10FactorKg =
    input.customPm10FactorKg !== undefined && Number.isFinite(input.customPm10FactorKg)
      ? Math.max(0, input.customPm10FactorKg)
      : factorLookup.pm10FactorKg;

  const control = resolveControlTechnology(input.controlTechnology);
  const pm25Eff = clampEfficiency(
    input.customPm25ControlEfficiencyPct ?? control.pm25EfficiencyPct
  );
  const pm10Eff = clampEfficiency(
    input.customPm10ControlEfficiencyPct ?? control.pm10EfficiencyPct
  );

  const uncontrolledPm25Kg = roundTo(safeQuantity * pm25FactorKg, 6);
  const uncontrolledPm10Kg = roundTo(safeQuantity * pm10FactorKg, 6);
  const pm25Kg = roundTo(uncontrolledPm25Kg * (1 - pm25Eff / 100), 6);
  const pm10Kg = roundTo(uncontrolledPm10Kg * (1 - pm10Eff / 100), 6);

  return {
    factorId: factorLookup.factorId,
    matchedProcess: factorLookup.matchedProcess,
    source: factorLookup.source,
    quantity: safeQuantity,
    unit: input.unit || factorLookup.unit,
    controlTechnology: control.id,
    controlTechnologyName: control.name,
    pm25FactorKg,
    pm10FactorKg,
    pm25ControlEfficiencyPct: pm25Eff,
    pm10ControlEfficiencyPct: pm10Eff,
    uncontrolledPm25Kg,
    uncontrolledPm10Kg,
    pm25Kg,
    pm10Kg,
    pm25Formula: `${safeQuantity} × ${pm25FactorKg} × (1 - ${pm25Eff}/100) = ${pm25Kg} kg PM2.5`,
    pm10Formula: `${safeQuantity} × ${pm10FactorKg} × (1 - ${pm10Eff}/100) = ${pm10Kg} kg PM10`,
    estimationMethod: input.factorId ? 'ap42_selected' : 'activity_lookup',
  };
}

/**
 * Convert stack concentration measurements (mg/Nm³) and exhaust volumetric flow (Nm³/hr)
 * into mass particulate emissions (kg) and check DIW / MNRE B.E. 2566 stack limit compliance.
 */
export function calculateStackMassEmissions(input: StackMassInput): StackMassResult {
  const stackPmMgNm3 = Math.max(0, Number.isFinite(input.stackPmMgNm3) ? input.stackPmMgNm3 : 0);
  const flowNm3PerHr = Math.max(0, Number.isFinite(input.flowNm3PerHr) ? input.flowNm3PerHr : 0);
  const operatingHours = Math.max(0, Number.isFinite(input.operatingHours) ? input.operatingHours : 0);
  const pm25Fraction = Math.min(1, Math.max(0, input.pm25Fraction ?? 0.6));
  const pm10Fraction = Math.min(1, Math.max(pm25Fraction, input.pm10Fraction ?? 0.85));
  const stackLimitMgNm3 =
    input.stackLimitMgNm3 && input.stackLimitMgNm3 > 0
      ? input.stackLimitMgNm3
      : THAILAND_CLEAN_AIR_STANDARDS.stack.biomassBoilerPmMgNm3;

  // 1 kg = 1,000,000 mg
  const totalPmKg = roundTo((stackPmMgNm3 * flowNm3PerHr * operatingHours) / 1_000_000, 6);
  const pm10Kg = roundTo(totalPmKg * pm10Fraction, 6);
  const pm25Kg = roundTo(totalPmKg * pm25Fraction, 6);
  const ratioToLimitPct = roundTo((stackPmMgNm3 / stackLimitMgNm3) * 100, 1);

  let complianceStatus: ComplianceStatus = 'compliant';
  if (stackPmMgNm3 > stackLimitMgNm3) {
    complianceStatus = 'exceeded';
  } else if (stackPmMgNm3 >= stackLimitMgNm3 * 0.8) {
    complianceStatus = 'warning';
  }

  return {
    stackPmMgNm3,
    flowNm3PerHr,
    operatingHours,
    totalPmKg,
    pm10Kg,
    pm25Kg,
    stackLimitMgNm3,
    complianceStatus,
    ratioToLimitPct,
  };
}

function evaluateSinglePollutant(
  valueUgM3: number | null | undefined,
  pcdLimitUgM3: number,
  whoGuidelineUgM3: number
): AmbientPollutantEvaluation {
  if (valueUgM3 === null || valueUgM3 === undefined || !Number.isFinite(valueUgM3)) {
    return {
      valueUgM3: null,
      pcdLimitUgM3,
      whoGuidelineUgM3,
      ratioToPcdPct: null,
      status: 'unknown',
    };
  }
  const safeVal = Math.max(0, valueUgM3);
  const ratio = roundTo((safeVal / pcdLimitUgM3) * 100, 1);
  let status: ComplianceStatus = 'compliant';
  if (safeVal > pcdLimitUgM3) {
    status = 'exceeded';
  } else if (safeVal >= pcdLimitUgM3 * 0.8) {
    status = 'warning';
  }
  return {
    valueUgM3: roundTo(safeVal, 2),
    pcdLimitUgM3,
    whoGuidelineUgM3,
    ratioToPcdPct: ratio,
    status,
  };
}

/**
 * Evaluate average ambient dust concentrations (µg/m³) against Thailand PCD & WHO limits.
 */
export function evaluateAmbientCompliance(
  pm25UgM3: number | null | undefined,
  pm10UgM3: number | null | undefined,
  period: '24h' | 'annual' = '24h'
): AmbientComplianceResult {
  const pm25Limit =
    period === 'annual'
      ? THAILAND_CLEAN_AIR_STANDARDS.ambient.pm25_annual_ug_m3
      : THAILAND_CLEAN_AIR_STANDARDS.ambient.pm25_24h_ug_m3;
  const pm10Limit =
    period === 'annual'
      ? THAILAND_CLEAN_AIR_STANDARDS.ambient.pm10_annual_ug_m3
      : THAILAND_CLEAN_AIR_STANDARDS.ambient.pm10_24h_ug_m3;
  const whoPm25 =
    period === 'annual'
      ? THAILAND_CLEAN_AIR_STANDARDS.whoGuidelines.pm25_annual_ug_m3
      : THAILAND_CLEAN_AIR_STANDARDS.whoGuidelines.pm25_24h_ug_m3;
  const whoPm10 =
    period === 'annual'
      ? THAILAND_CLEAN_AIR_STANDARDS.whoGuidelines.pm10_annual_ug_m3
      : THAILAND_CLEAN_AIR_STANDARDS.whoGuidelines.pm10_24h_ug_m3;

  const pm25 = evaluateSinglePollutant(pm25UgM3, pm25Limit, whoPm25);
  const pm10 = evaluateSinglePollutant(pm10UgM3, pm10Limit, whoPm10);

  let overallStatus: ComplianceStatus | 'unknown' = 'unknown';
  if (pm25.status === 'exceeded' || pm10.status === 'exceeded') {
    overallStatus = 'exceeded';
  } else if (pm25.status === 'warning' || pm10.status === 'warning') {
    overallStatus = 'warning';
  } else if (pm25.status === 'compliant' || pm10.status === 'compliant') {
    overallStatus = 'compliant';
  }

  return {
    period,
    authority: THAILAND_CLEAN_AIR_STANDARDS.ambient.authority,
    pm25,
    pm10,
    overallStatus,
  };
}
