import { Request, Response } from 'express';
import { db } from '../config/database';
import { generateId, roundTo } from '../utils/helpers';
import { BadRequestError, NotFoundError } from '../middleware/errorHandler';
import * as particulateService from '../services/particulateService';

function toNullableFloat(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' || typeof value === 'string' ? Number.parseFloat(String(value)) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function formatMeasurement(row: any) {
  const pm25UgM3 = toNullableFloat(row.pm25_ug_m3);
  const pm10UgM3 = toNullableFloat(row.pm10_ug_m3);
  const period = row.measurement_type === 'ambient_annual' ? 'annual' : '24h';
  const compliance = particulateService.evaluateAmbientCompliance(pm25UgM3, pm10UgM3, period);

  return {
    id: row.id,
    projectId: row.project_id,
    stationName: row.station_name,
    measurementType: row.measurement_type,
    pm25UgM3,
    pm10UgM3,
    stackPmMgNm3: toNullableFloat(row.stack_pm_mg_nm3),
    stackFlowNm3Hr: toNullableFloat(row.stack_flow_nm3_hr),
    operatingHours: toNullableFloat(row.operating_hours),
    pm25KgEstimated: toNullableFloat(row.pm25_kg_estimated),
    pm10KgEstimated: toNullableFloat(row.pm10_kg_estimated),
    controlTechnology: row.control_technology || 'none',
    dataSource: row.data_source || 'manual',
    periodStart: row.period_start,
    periodEnd: row.period_end,
    notes: row.notes,
    compliance,
    createdAt: row.created_at,
  };
}

/**
 * GET /api/v1/particulates/standards
 */
export function getParticulateStandards(_req: Request, res: Response): void {
  res.json({
    success: true,
    data: {
      standards: particulateService.THAILAND_CLEAN_AIR_STANDARDS,
      controlTechnologies: Object.values(particulateService.CONTROL_TECHNOLOGIES),
      emissionFactors: particulateService.PARTICULATE_EMISSION_FACTORS,
    },
  });
}

/**
 * POST /api/v1/particulates/estimate
 * Stateless estimator for process emissions, stack CEMS conversion, or ambient compliance.
 */
export function estimateParticulates(req: Request, res: Response): void {
  const { mode = 'process' } = req.body;

  if (mode === 'stack') {
    const stackPmMgNm3 = Number.parseFloat(String(req.body.stackPmMgNm3 ?? ''));
    const flowNm3PerHr = Number.parseFloat(String(req.body.flowNm3PerHr ?? ''));
    const operatingHours = Number.parseFloat(String(req.body.operatingHours ?? ''));
    if (Number.isNaN(stackPmMgNm3) || Number.isNaN(flowNm3PerHr) || Number.isNaN(operatingHours)) {
      throw new BadRequestError('stackPmMgNm3, flowNm3PerHr, and operatingHours are required for stack mode');
    }
    const result = particulateService.calculateStackMassEmissions({
      stackPmMgNm3,
      flowNm3PerHr,
      operatingHours,
      pm25Fraction: toNullableFloat(req.body.pm25Fraction) ?? undefined,
      pm10Fraction: toNullableFloat(req.body.pm10Fraction) ?? undefined,
      stackLimitMgNm3: toNullableFloat(req.body.stackLimitMgNm3) ?? undefined,
    });
    res.json({ success: true, data: { mode: 'stack', ...result } });
    return;
  }

  if (mode === 'ambient') {
    const period = req.body.period === 'annual' ? 'annual' : '24h';
    const evaluation = particulateService.evaluateAmbientCompliance(
      toNullableFloat(req.body.pm25UgM3),
      toNullableFloat(req.body.pm10UgM3),
      period
    );
    res.json({ success: true, data: { mode: 'ambient', ...evaluation } });
    return;
  }

  const quantity = Number.parseFloat(String(req.body.quantity ?? '0'));
  if (Number.isNaN(quantity) || quantity < 0) {
    throw new BadRequestError('quantity must be a non-negative number');
  }

  const calculation = particulateService.calculateActivityParticulates({
    activityType: String(req.body.activityType || 'stationary_combustion'),
    quantity,
    unit: String(req.body.unit || 'tonne'),
    nameOrDescription: req.body.nameOrDescription ? String(req.body.nameOrDescription) : undefined,
    factorId: req.body.factorId ? String(req.body.factorId) : undefined,
    controlTechnology: req.body.controlTechnology ? String(req.body.controlTechnology) : 'none',
    customPm25ControlEfficiencyPct: toNullableFloat(req.body.customPm25ControlEfficiencyPct) ?? undefined,
    customPm10ControlEfficiencyPct: toNullableFloat(req.body.customPm10ControlEfficiencyPct) ?? undefined,
    customPm25FactorKg: toNullableFloat(req.body.customPm25FactorKg) ?? undefined,
    customPm10FactorKg: toNullableFloat(req.body.customPm10FactorKg) ?? undefined,
  });

  res.json({ success: true, data: { mode: 'process', ...calculation } });
}

function resolveActivityParticulateContribution(row: any): {
  pm25Kg: number;
  pm10Kg: number;
  controlTechnology: string;
  calculated: boolean;
} {
  const storedPm25 = toNullableFloat(row.pm25_kg);
  const storedPm10 = toNullableFloat(row.pm10_kg);
  if (storedPm25 !== null && storedPm10 !== null) {
    return {
      pm25Kg: storedPm25,
      pm10Kg: storedPm10,
      controlTechnology: row.control_technology || 'none',
      calculated: true,
    };
  }

  const est = particulateService.calculateActivityParticulates({
    activityType: row.activity_type || 'stationary_combustion',
    quantity: Number.parseFloat(String(row.quantity ?? '0')) || 0,
    unit: row.unit || 'unit',
    nameOrDescription: `${row.name || ''} ${row.description || ''}`.trim(),
    controlTechnology: row.control_technology || 'none',
    customPm25ControlEfficiencyPct: toNullableFloat(row.pm25_control_efficiency) ?? undefined,
    customPm10ControlEfficiencyPct: toNullableFloat(row.pm10_control_efficiency) ?? undefined,
  });

  return {
    pm25Kg: est.pm25Kg,
    pm10Kg: est.pm10Kg,
    controlTechnology: est.controlTechnology,
    calculated: false,
  };
}

/**
 * GET /api/v1/particulates/project/:projectId/summary
 */
export async function getProjectParticulateSummary(req: Request, res: Response): Promise<void> {
  const { projectId } = req.params as Record<string, string>;

  const [activitiesResult, measurementsResult] = await Promise.all([
    db.query(
      `SELECT id, name, description, scope, activity_type, quantity, unit,
              pm25_kg, pm10_kg, control_technology, pm25_control_efficiency, pm10_control_efficiency
       FROM activities
       WHERE project_id = $1`,
      [projectId]
    ),
    db.query(
      `SELECT * FROM particulate_measurements
       WHERE project_id = $1
       ORDER BY created_at DESC`,
      [projectId]
    ),
  ]);

  let activityPm25Kg = 0;
  let activityPm10Kg = 0;
  let calculatedActivityCount = 0;
  const byActivityTypeMap = new Map<string, { activityType: string; pm25Kg: number; pm10Kg: number; count: number }>();

  for (const row of activitiesResult.rows) {
    const contrib = resolveActivityParticulateContribution(row);
    activityPm25Kg += contrib.pm25Kg;
    activityPm10Kg += contrib.pm10Kg;
    if (contrib.calculated) calculatedActivityCount++;

    const typeKey = row.activity_type || 'other';
    const existing = byActivityTypeMap.get(typeKey) || { activityType: typeKey, pm25Kg: 0, pm10Kg: 0, count: 0 };
    existing.pm25Kg = roundTo(existing.pm25Kg + contrib.pm25Kg, 6);
    existing.pm10Kg = roundTo(existing.pm10Kg + contrib.pm10Kg, 6);
    existing.count += 1;
    byActivityTypeMap.set(typeKey, existing);
  }

  let stackPm25Kg = 0;
  let stackPm10Kg = 0;
  let pm25Sum = 0;
  let pm25Count = 0;
  let pm10Sum = 0;
  let pm10Count = 0;

  for (const m of measurementsResult.rows) {
    stackPm25Kg += toNullableFloat(m.pm25_kg_estimated) || 0;
    stackPm10Kg += toNullableFloat(m.pm10_kg_estimated) || 0;
    const pm25Ug = toNullableFloat(m.pm25_ug_m3);
    const pm10Ug = toNullableFloat(m.pm10_ug_m3);
    if (pm25Ug !== null) {
      pm25Sum += pm25Ug;
      pm25Count++;
    }
    if (pm10Ug !== null) {
      pm10Sum += pm10Ug;
      pm10Count++;
    }
  }

  const avgPm25UgM3 = pm25Count > 0 ? roundTo(pm25Sum / pm25Count, 2) : null;
  const avgPm10UgM3 = pm10Count > 0 ? roundTo(pm10Sum / pm10Count, 2) : null;
  const totalPm25Kg = roundTo(activityPm25Kg + stackPm25Kg, 4);
  const totalPm10Kg = roundTo(activityPm10Kg + stackPm10Kg, 4);

  res.json({
    success: true,
    data: {
      projectId,
      activityCount: activitiesResult.rows.length,
      calculatedActivityCount,
      measurementCount: measurementsResult.rows.length,
      activityPm25Kg: roundTo(activityPm25Kg, 4),
      activityPm10Kg: roundTo(activityPm10Kg, 4),
      stackPm25Kg: roundTo(stackPm25Kg, 4),
      stackPm10Kg: roundTo(stackPm10Kg, 4),
      totalPm25Kg,
      totalPm10Kg,
      totalPm25Tonnes: roundTo(totalPm25Kg / 1000, 6),
      totalPm10Tonnes: roundTo(totalPm10Kg / 1000, 6),
      ambientAverage: {
        pm25UgM3: avgPm25UgM3,
        pm10UgM3: avgPm10UgM3,
        sampleCount: measurementsResult.rows.length,
        compliance: particulateService.evaluateAmbientCompliance(avgPm25UgM3, avgPm10UgM3, '24h'),
      },
      byActivityType: Array.from(byActivityTypeMap.values()),
      standards: particulateService.THAILAND_CLEAN_AIR_STANDARDS,
    },
  });
}

/**
 * POST /api/v1/particulates/project/:projectId/calculate-all
 */
export async function calculateProjectParticulates(req: Request, res: Response): Promise<void> {
  const { projectId } = req.params as Record<string, string>;
  const defaultControl = req.body.controlTechnology ? String(req.body.controlTechnology) : undefined;

  const activitiesResult = await db.query(
    `SELECT id, name, description, activity_type, quantity, unit, control_technology
     FROM activities
     WHERE project_id = $1`,
    [projectId]
  );

  // Each activity row is updated independently, so the writes can run concurrently.
  const updated: Array<{ activityId: string; name: string; pm25Kg: number; pm10Kg: number; controlTechnology: string }> =
    await Promise.all(activitiesResult.rows.map(async (row) => {
    const calc = particulateService.calculateActivityParticulates({
      activityType: row.activity_type,
      quantity: Number.parseFloat(String(row.quantity ?? '0')) || 0,
      unit: row.unit,
      nameOrDescription: `${row.name || ''} ${row.description || ''}`.trim(),
      controlTechnology: defaultControl || row.control_technology || 'none',
    });

    await db.query(
      `UPDATE activities SET
         pm25_kg = $1,
         pm10_kg = $2,
         pm25_emission_factor = $3,
         pm10_emission_factor = $4,
         control_technology = $5,
         pm25_control_efficiency = $6,
         pm10_control_efficiency = $7,
         pm_estimation_method = $8,
         updated_at = NOW()
       WHERE id = $9`,
      [
        calc.pm25Kg,
        calc.pm10Kg,
        calc.pm25FactorKg,
        calc.pm10FactorKg,
        calc.controlTechnology,
        calc.pm25ControlEfficiencyPct,
        calc.pm10ControlEfficiencyPct,
        calc.estimationMethod,
        row.id,
      ]
    );

    return {
      activityId: row.id,
      name: row.name,
      pm25Kg: calc.pm25Kg,
      pm10Kg: calc.pm10Kg,
      controlTechnology: calc.controlTechnology,
    };
  }));

  const totalPm25Kg = updated.reduce((sum, item) => sum + item.pm25Kg, 0);
  const totalPm10Kg = updated.reduce((sum, item) => sum + item.pm10Kg, 0);

  res.json({
    success: true,
    data: {
      updatedCount: updated.length,
      totalPm25Kg: roundTo(totalPm25Kg, 4),
      totalPm10Kg: roundTo(totalPm10Kg, 4),
      activities: updated,
    },
  });
}

/**
 * GET /api/v1/particulates/project/:projectId/measurements
 */
export async function listMeasurements(req: Request, res: Response): Promise<void> {
  const { projectId } = req.params as Record<string, string>;
  const result = await db.query(
    `SELECT * FROM particulate_measurements
     WHERE project_id = $1
     ORDER BY created_at DESC`,
    [projectId]
  );

  res.json({
    success: true,
    data: result.rows.map(formatMeasurement),
  });
}

function buildMeasurementValues(body: any, projectId: string, userId: string | null) {
  const stationName = String(body.stationName || '').trim();
  if (!stationName) {
    throw new BadRequestError('stationName is required');
  }

  const measurementType = String(body.measurementType || 'ambient_24h');
  const pm25UgM3 = toNullableFloat(body.pm25UgM3);
  const pm10UgM3 = toNullableFloat(body.pm10UgM3);
  const stackPmMgNm3 = toNullableFloat(body.stackPmMgNm3);
  const stackFlowNm3Hr = toNullableFloat(body.stackFlowNm3Hr);
  const operatingHours = toNullableFloat(body.operatingHours);

  let pm25KgEstimated = toNullableFloat(body.pm25KgEstimated);
  let pm10KgEstimated = toNullableFloat(body.pm10KgEstimated);

  if (
    pm25KgEstimated === null &&
    pm10KgEstimated === null &&
    stackPmMgNm3 !== null &&
    stackFlowNm3Hr !== null &&
    operatingHours !== null
  ) {
    const stackMass = particulateService.calculateStackMassEmissions({
      stackPmMgNm3,
      flowNm3PerHr: stackFlowNm3Hr,
      operatingHours,
    });
    pm25KgEstimated = stackMass.pm25Kg;
    pm10KgEstimated = stackMass.pm10Kg;
  }

  return [
    generateId(),
    projectId,
    stationName,
    measurementType,
    pm25UgM3,
    pm10UgM3,
    stackPmMgNm3,
    stackFlowNm3Hr,
    operatingHours,
    pm25KgEstimated,
    pm10KgEstimated,
    String(body.controlTechnology || 'none'),
    String(body.dataSource || 'manual'),
    body.periodStart || null,
    body.periodEnd || null,
    body.notes || null,
    userId,
  ];
}

/**
 * POST /api/v1/particulates/project/:projectId/measurements
 */
export async function createMeasurement(req: Request, res: Response): Promise<void> {
  const { projectId } = req.params as Record<string, string>;
  const userId = req.user?.id || null;
  const values = buildMeasurementValues(req.body, projectId, userId);

  const result = await db.query(
    `INSERT INTO particulate_measurements (
      id, project_id, station_name, measurement_type,
      pm25_ug_m3, pm10_ug_m3, stack_pm_mg_nm3, stack_flow_nm3_hr, operating_hours,
      pm25_kg_estimated, pm10_kg_estimated, control_technology, data_source,
      period_start, period_end, notes, created_by
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
    RETURNING *`,
    values
  );

  res.status(201).json({
    success: true,
    data: formatMeasurement(result.rows[0]),
  });
}

/**
 * POST /api/v1/particulates/project/:projectId/measurements/import
 */
export async function importMeasurements(req: Request, res: Response): Promise<void> {
  const { projectId } = req.params as Record<string, string>;
  const userId = req.user?.id || null;
  const { measurements } = req.body;

  if (!Array.isArray(measurements) || measurements.length === 0) {
    throw new BadRequestError('measurements array is required');
  }
  if (measurements.length > 500) {
    throw new BadRequestError('Maximum 500 measurement rows per import batch');
  }

  // Validate/build every row first so a bad row rejects the whole batch before anything is written.
  const rowValues = measurements.map((row) => buildMeasurementValues(row, projectId, userId));
  const inserted: any[] = await Promise.all(rowValues.map(async (values) => {
    const result = await db.query(
      `INSERT INTO particulate_measurements (
        id, project_id, station_name, measurement_type,
        pm25_ug_m3, pm10_ug_m3, stack_pm_mg_nm3, stack_flow_nm3_hr, operating_hours,
        pm25_kg_estimated, pm10_kg_estimated, control_technology, data_source,
        period_start, period_end, notes, created_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      RETURNING *`,
      values
    );
    return formatMeasurement(result.rows[0]);
  }));

  res.status(201).json({
    success: true,
    data: {
      importedCount: inserted.length,
      measurements: inserted,
    },
  });
}

/**
 * DELETE /api/v1/particulates/project/:projectId/measurements/:measurementId
 */
export async function deleteMeasurement(req: Request, res: Response): Promise<void> {
  const { projectId, measurementId } = req.params as Record<string, string>;
  const result = await db.query(
    `DELETE FROM particulate_measurements
     WHERE id = $1 AND project_id = $2
     RETURNING id`,
    [measurementId, projectId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('Particulate measurement not found');
  }

  res.json({
    success: true,
    message: 'Measurement deleted',
  });
}
