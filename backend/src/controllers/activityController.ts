import { Request, Response } from 'express';
import { db } from '../config/database';
import { redisClient as redis } from '../config/redis';
import { generateId } from '../utils/helpers';
import { BadRequestError, NotFoundError } from '../middleware/errorHandler';
import { logger } from '../utils/logger';
import type { AuditAction } from '../types';

// Audit log helper
async function logAudit(
  userId: string,
  action: AuditAction,
  entityType: string,
  entityId: string | null,
  details: object,
  projectId: string
): Promise<void> {
  try {
    await db.query(
      `INSERT INTO audit_logs (id, user_id, project_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [generateId(), userId, projectId, action, entityType, entityId, JSON.stringify(details)]
    );
  } catch (error) {
    logger.error('Failed to create audit log:', error);
  }
}

/**
 * Create a new activity
 */
export async function createActivity(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);
  const userId = req.user!.id;
  const {
    name,
    description,
    scope,
    scope3Category,
    activityType,
    quantity,
    unit,
    source,
    tierLevel,
    tierDirection,
    dataSource,
    dataQualityScore,
    controlTechnology,
    pm25Kg,
    pm10Kg,
    metadata,
    year,
  } = req.body;

  const activityId = generateId();

  // Validate scope3Category if scope is scope3
  if (scope === 'scope3' && !scope3Category) {
    throw new BadRequestError('scope3Category is required for Scope 3 activities');
  }

  const result = await db.query(
    `INSERT INTO activities (
      id, project_id, name, description, scope, scope3_category,
      activity_type, activity_data, activity_unit, quantity, unit, source, tier_level, tier_direction,
      data_source, data_quality_score, control_technology, pm25_kg, pm10_kg, metadata, year, created_by
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
    RETURNING *`,
    [
      activityId,
      projectId,
      name,
      description || null,
      scope,
      scope3Category || null,
      activityType,
      quantity || 0,
      unit || 'unit',
      quantity,
      unit,
      source || null,
      tierLevel || 'tier1',
      tierDirection || 'both',
      dataSource || null,
      dataQualityScore || null,
      controlTechnology || 'none',
      pm25Kg ?? null,
      pm10Kg ?? null,
      metadata ? JSON.stringify(metadata) : null,
      year || new Date().getFullYear(),
      userId,
    ]
  );

  await logAudit(userId, 'CREATE', 'activity', activityId, { name, scope, activityType }, projectId);

  // Clear project cache
  await redis.del(redis.keys.projectActivities(projectId));

  const activity = result.rows[0];

  res.status(201).json({
    success: true,
    data: formatActivity(activity),
  });
}

/**
 * Get all activities for a project
 */
export async function getActivities(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);
  const { page = 1, limit = 50, scope, status, search, category, tier, direction } = req.query;
  const offset = (Number(page) - 1) * Number(limit);

  let whereClause = 'WHERE project_id = $1';
  const params: any[] = [projectId];
  let paramIndex = 2;

  if (scope) {
    whereClause += ` AND scope = $${paramIndex}`;
    params.push(scope);
    paramIndex++;
  }

  if (status) {
    whereClause += ` AND calculation_status = $${paramIndex}`;
    params.push(status);
    paramIndex++;
  }

  if (typeof search === 'string' && search.length > 0) {
    whereClause += ` AND (name ILIKE $${paramIndex} OR description ILIKE $${paramIndex})`;
    params.push(`%${search}%`);
    paramIndex++;
  }

  if (typeof category === 'string' && category.length > 0) {
    whereClause += ` AND (scope3_category = $${paramIndex} OR activity_type ILIKE $${paramIndex})`;
    params.push(category);
    paramIndex++;
  }

  if (tier) {
    whereClause += ` AND tier_level = $${paramIndex}`;
    params.push(tier);
    paramIndex++;
  }

  if (direction) {
    whereClause += ` AND tier_direction = $${paramIndex}`;
    params.push(direction);
    paramIndex++;
  }

  // Get total count
  const countResult = await db.query(
    `SELECT COUNT(*) FROM activities ${whereClause}`,
    params
  );
  const total = Number.parseInt(countResult.rows[0].count, 10);

  // Get activities
  params.push(Number(limit), offset);
  const result = await db.query(
    `SELECT * FROM activities ${whereClause}
     ORDER BY created_at DESC
     LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
    params
  );

  res.json({
    success: true,
    data: result.rows.map(formatActivity),
    pagination: {
      page: Number(page),
      limit: Number(limit),
      total,
      totalPages: Math.ceil(total / Number(limit)),
    },
  });
}

/**
 * Get a single activity
 */
export async function getActivity(req: Request, res: Response): Promise<void> {
  const activityId = (req.params as Record<string, string>).id || (req.params as Record<string, string>).activityId;
  const projectId = req.projectId || (req.params as Record<string, string>).projectId;

  const result = await db.query(
    projectId
      ? `SELECT * FROM activities WHERE id = $1 AND project_id = $2`
      : `SELECT * FROM activities WHERE id = $1`,
    projectId ? [activityId, projectId] : [activityId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('Activity not found');
  }

  const precursors = await db.query(
    `SELECT * FROM precursor_calculations WHERE activity_id = $1`,
    [activityId]
  );

  res.json({
    success: true,
    data: {
      ...formatActivity(result.rows[0]),
      precursors: precursors.rows,
    },
  });
}

/**
 * Update an activity
 */
export async function updateActivity(req: Request, res: Response): Promise<void> {
  const activityId = (req.params as Record<string, string>).id || (req.params as Record<string, string>).activityId;
  const projectId = req.projectId || (req.params as Record<string, string>).projectId;
  const userId = req.user!.id;
  const updates = req.body;

  // Build dynamic update query
  const updateFields: string[] = [];
  const params: any[] = [];
  let paramIndex = 1;

  const fieldMapping: Record<string, string> = {
    name: 'name',
    description: 'description',
    scope: 'scope',
    scope3Category: 'scope3_category',
    activityType: 'activity_type',
    quantity: 'quantity',
    unit: 'unit',
    source: 'source',
    tierLevel: 'tier_level',
    tierDirection: 'tier_direction',
    dataSource: 'data_source',
    dataQualityScore: 'data_quality_score',
    controlTechnology: 'control_technology',
    pm25Kg: 'pm25_kg',
    pm10Kg: 'pm10_kg',
    pmEstimationMethod: 'pm_estimation_method',
    metadata: 'metadata',
  };

  for (const [key, dbField] of Object.entries(fieldMapping)) {
    if (updates[key] !== undefined) {
      updateFields.push(`${dbField} = $${paramIndex}`);
      params.push(key === 'metadata' ? JSON.stringify(updates[key]) : updates[key]);
      paramIndex++;
    }
  }

  if (updateFields.length === 0) {
    throw new BadRequestError('No valid fields to update');
  }

  // Reset calculation status if quantity or unit changed
  if (updates.quantity !== undefined || updates.unit !== undefined) {
    updateFields.push(
      `calculation_status = 'pending'`,
      `total_emissions_kg_co2e = NULL`,
      `emission_factor_used = NULL`
    );
  }

  updateFields.push(`updated_at = NOW()`);

  let result;
  if (projectId) {
    params.push(activityId, projectId);
    result = await db.query(
      `UPDATE activities SET ${updateFields.join(', ')}
       WHERE id = $${paramIndex} AND project_id = $${paramIndex + 1}
       RETURNING *`,
      params
    );
  } else {
    params.push(activityId);
    result = await db.query(
      `UPDATE activities SET ${updateFields.join(', ')}
       WHERE id = $${paramIndex}
       RETURNING *`,
      params
    );
  }

  if (result.rows.length === 0) {
    throw new NotFoundError('Activity not found');
  }

  const resolvedProjectId = projectId || result.rows[0].project_id;
  await logAudit(userId, 'UPDATE', 'activity', activityId, updates, resolvedProjectId);
  await redis.del(redis.keys.projectActivities(resolvedProjectId));

  res.json({
    success: true,
    data: formatActivity(result.rows[0]),
  });
}

/**
 * Delete an activity
 */
export async function deleteActivity(req: Request, res: Response): Promise<void> {
  const activityId = (req.params as Record<string, string>).id || (req.params as Record<string, string>).activityId;
  const projectId = req.projectId || (req.params as Record<string, string>).projectId;
  const userId = req.user!.id;

  const result = await db.query(
    projectId
      ? `DELETE FROM activities WHERE id = $1 AND project_id = $2 RETURNING id, name, project_id`
      : `DELETE FROM activities WHERE id = $1 RETURNING id, name, project_id`,
    projectId ? [activityId, projectId] : [activityId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('Activity not found');
  }

  const resolvedProjectId = result.rows[0].project_id;
  await logAudit(userId, 'DELETE', 'activity', activityId, { name: result.rows[0].name }, resolvedProjectId);
  await redis.del(redis.keys.projectActivities(resolvedProjectId));

  res.json({
    success: true,
    message: 'Activity deleted successfully',
  });
}

/**
 * Bulk create activities
 */
export async function bulkCreateActivities(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);
  const userId = req.user!.id;
  const { activities } = req.body;

  if (!Array.isArray(activities) || activities.length === 0) {
    throw new BadRequestError('Activities array is required');
  }

  const createdActivities: any[] = [];
  const errors: any[] = [];

  await db.transaction(async (client) => {
    await Promise.all(
      activities.map(async (activity, i) => {
        try {
          const activityId = generateId();
          const result = await client.query(
            `INSERT INTO activities (
              id, project_id, name, description, scope, scope3_category,
              activity_type, activity_data, activity_unit, quantity, unit, source, tier_level, tier_direction,
              data_source, data_quality_score, control_technology, pm25_kg, pm10_kg, year, created_by
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
            RETURNING *`,
            [
              activityId,
              projectId,
              activity.name,
              activity.description || null,
              activity.scope,
              activity.scope3Category || null,
              activity.activityType,
              activity.quantity || 0,
              activity.unit || 'unit',
              activity.quantity,
              activity.unit,
              activity.source || null,
              activity.tierLevel || 'tier1',
              activity.tierDirection || 'both',
              activity.dataSource || null,
              activity.dataQualityScore || null,
              activity.controlTechnology || 'none',
              activity.pm25Kg ?? null,
              activity.pm10Kg ?? null,
              activity.year || new Date().getFullYear(),
              userId,
            ]
          );
          createdActivities.push(formatActivity(result.rows[0]));
        } catch (error: any) {
          errors.push({ index: i, activity: activity.name, error: error.message });
        }
      })
    );
  });

  if (createdActivities.length > 0) {
    await logAudit(userId, 'BULK_CREATE', 'activity', null, { count: createdActivities.length }, projectId);
    await redis.del(redis.keys.projectActivities(projectId));
  }

  res.status(201).json({
    success: true,
    data: {
      created: createdActivities,
      errors,
      summary: {
        total: activities.length,
        created: createdActivities.length,
        failed: errors.length,
      },
    },
  });
}

/**
 * Bulk delete activities
 */
export async function bulkDeleteActivities(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);
  const userId = req.user!.id;
  const { activityIds } = req.body;

  if (!Array.isArray(activityIds) || activityIds.length === 0) {
    throw new BadRequestError('Activity IDs array is required');
  }

  const result = await db.query(
    `DELETE FROM activities 
     WHERE project_id = $1 AND id = ANY($2)
     RETURNING id`,
    [projectId, activityIds]
  );

  await logAudit(userId, 'BULK_DELETE', 'activity', null, { count: result.rows.length }, projectId);
  await redis.del(redis.keys.projectActivities(projectId));

  res.json({
    success: true,
    data: {
      deleted: result.rows.length,
      requested: activityIds.length,
    },
  });
}

/**
 * Get activities by scope
 */
export async function getActivitiesByScope(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);
  const { scope } = req.query;

  if (!scope) {
    throw new BadRequestError('Scope parameter is required');
  }

  const result = await db.query(
    `SELECT * FROM activities 
     WHERE project_id = $1 AND scope = $2
     ORDER BY created_at DESC`,
    [projectId, scope]
  );

  res.json({
    success: true,
    data: result.rows.map(formatActivity),
  });
}

/**
 * Get activities by Scope 3 category
 */
export async function getActivitiesByCategory(req: Request, res: Response): Promise<void> {
  const { projectId, category } = (req.params as Record<string, string>);

  const result = await db.query(
    `SELECT * FROM activities 
     WHERE project_id = $1 AND scope = 'scope3' AND scope3_category = $2
     ORDER BY created_at DESC`,
    [projectId, category]
  );

  res.json({
    success: true,
    data: result.rows.map(formatActivity),
  });
}

/**
 * Get activity summary for a project
 */
export async function getActivitySummary(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);

  // Summary by scope
  const scopeSummary = await db.query(
    `SELECT 
       scope,
       COUNT(*) as total_count,
       COUNT(CASE WHEN calculation_status = 'calculated' THEN 1 END) as calculated_count,
       COUNT(CASE WHEN calculation_status = 'pending' THEN 1 END) as pending_count,
       COUNT(CASE WHEN calculation_status = 'error' THEN 1 END) as error_count,
       SUM(total_emissions_kg_co2e) as total_emissions
     FROM activities
     WHERE project_id = $1
     GROUP BY scope`,
    [projectId]
  );

  // Summary by Scope 3 category
  const categorySummary = await db.query(
    `SELECT 
       scope3_category,
       COUNT(*) as total_count,
       SUM(total_emissions_kg_co2e) as total_emissions
     FROM activities
     WHERE project_id = $1 AND scope = 'scope3'
     GROUP BY scope3_category`,
    [projectId]
  );

  // Tier distribution
  const tierDistribution = await db.query(
    `SELECT 
       tier_level,
       tier_direction,
       COUNT(*) as count
     FROM activities
     WHERE project_id = $1
     GROUP BY tier_level, tier_direction`,
    [projectId]
  );

  res.json({
    success: true,
    data: {
      byScope: scopeSummary.rows.map((row) => ({
        scope: row.scope,
        totalCount: Number.parseInt(row.total_count, 10),
        calculatedCount: Number.parseInt(row.calculated_count, 10),
        pendingCount: Number.parseInt(row.pending_count, 10),
        errorCount: Number.parseInt(row.error_count, 10),
        totalEmissions: Number.parseFloat(row.total_emissions) || 0,
      })),
      byCategory: categorySummary.rows.map((row) => ({
        category: row.scope3_category,
        totalCount: Number.parseInt(row.total_count, 10),
        totalEmissions: Number.parseFloat(row.total_emissions) || 0,
      })),
      tierDistribution: tierDistribution.rows.map((row) => ({
        tierLevel: row.tier_level,
        tierDirection: row.tier_direction,
        count: Number.parseInt(row.count, 10),
      })),
    },
  });
}

/**
 * Create activity for a specific project (project ID from URL param)
 */
export async function createActivityForProject(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);
  const userId = req.user!.id;
  const {
    name,
    description,
    scope,
    scope3Category,
    activityType,
    quantity,
    unit,
    source,
    tierLevel,
    tierDirection,
    dataSource,
    dataQualityScore,
    metadata,
    year,
  } = req.body;

  // Verify project exists
  const projectCheck = await db.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (projectCheck.rows.length === 0) {
    throw new NotFoundError('Project not found');
  }

  const activityId = generateId();

  // Validate scope3Category if scope is scope3
  if (scope === 'scope3' && !scope3Category) {
    throw new BadRequestError('scope3Category is required for Scope 3 activities');
  }

  const result = await db.query(
    `INSERT INTO activities (
      id, project_id, name, description, scope, scope3_category,
      activity_type, activity_data, activity_unit, quantity, unit, source, tier_level, tier_direction,
      data_source, data_quality_score, metadata, year, created_by
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
    RETURNING *`,
    [
      activityId,
      projectId,
      name,
      description || null,
      scope,
      scope3Category || null,
      activityType,
      quantity || 0,
      unit || 'unit',
      quantity,
      unit,
      source || null,
      tierLevel || 'tier1',
      tierDirection || 'both',
      dataSource || null,
      dataQualityScore || null,
      metadata ? JSON.stringify(metadata) : null,
      year || new Date().getFullYear(),
      userId,
    ]
  );

  await logAudit(userId, 'CREATE', 'activity', activityId, { name, scope, activityType }, projectId);

  // Clear project cache
  await redis.del(redis.keys.projectActivities(projectId));

  const activity = result.rows[0];

  res.status(201).json({
    success: true,
    data: formatActivity(activity),
  });
}

/**
 * Export activities to CSV
 */
export async function exportActivities(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);
  const { format = 'csv' } = req.query;

  // Get all activities for the project
  const result = await db.query(
    `SELECT a.*, 
            COALESCE(ef.source, a.emission_factor_source) as ef_source, 
            COALESCE(ef.factor_value, a.emission_factor) as ef_factor
     FROM activities a
     LEFT JOIN emission_factors ef ON a.emission_factor_used = ef.id
     WHERE a.project_id = $1
     ORDER BY a.scope, a.scope3_category, a.activity_type, a.created_at`,
    [projectId]
  );

  const activities = result.rows;

  if (format === 'csv') {
    // Generate CSV content
    const headers = [
      'ID',
      'Name',
      'Description',
      'Scope',
      'Scope 3 Category',
      'Activity Type',
      'Quantity',
      'Unit',
      'Source',
      'Tier Level',
      'Tier Direction',
      'Calculation Status',
      'Total Emissions (kg CO2e)',
      'Emission Factor Source',
      'Emission Factor Value',
      'Data Source',
      'Data Quality Score',
      'Created At',
      'Updated At'
    ];

    const csvRows = [headers.join(',')];
    
    const escapeCsv = (val?: string | null) => `"${(val || '').replaceAll('"', '""')}"`;

    for (const activity of activities) {
      const row = [
        activity.id,
        escapeCsv(activity.name),
        escapeCsv(activity.description),
        activity.scope,
        activity.scope3_category || '',
        activity.activity_type,
        activity.quantity,
        activity.unit,
        escapeCsv(activity.source),
        activity.tier_level,
        activity.tier_direction,
        activity.calculation_status,
        activity.total_emissions_kg_co2e || '',
        activity.ef_source || '',
        activity.ef_factor || '',
        escapeCsv(activity.data_source),
        activity.data_quality_score || '',
        activity.created_at,
        activity.updated_at
      ];
      csvRows.push(row.join(','));
    }

    const csvContent = csvRows.join('\n');
    
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=activities-${projectId}.csv`);
    res.send(csvContent);
  } else {
    // Return JSON format
    res.json({
      success: true,
      data: activities.map(formatActivity),
      exportedAt: new Date().toISOString(),
      total: activities.length
    });
  }
}

// Helper function to format activity response
function formatActivity(row: any): any {
  return {
    id: row.id,
    projectId: row.project_id,
    name: row.name,
    description: row.description,
    scope: row.scope,
    scope3Category: row.scope3_category,
    activityType: row.activity_type,
    quantity: Number.parseFloat(row.quantity),
    unit: row.unit,
    source: row.source,
    tierLevel: row.tier_level,
    tierDirection: row.tier_direction,
    dataSource: row.data_source,
    dataQualityScore: row.data_quality_score,
    calculationStatus: row.calculation_status,
    totalEmissionsKgCo2e: row.total_emissions_kg_co2e ? Number.parseFloat(row.total_emissions_kg_co2e) : null,
    pm25Kg: row.pm25_kg !== null && row.pm25_kg !== undefined ? Number.parseFloat(row.pm25_kg) : null,
    pm10Kg: row.pm10_kg !== null && row.pm10_kg !== undefined ? Number.parseFloat(row.pm10_kg) : null,
    pm25EmissionFactor: row.pm25_emission_factor !== null && row.pm25_emission_factor !== undefined ? Number.parseFloat(row.pm25_emission_factor) : null,
    pm10EmissionFactor: row.pm10_emission_factor !== null && row.pm10_emission_factor !== undefined ? Number.parseFloat(row.pm10_emission_factor) : null,
    controlTechnology: row.control_technology || 'none',
    pm25ControlEfficiency: row.pm25_control_efficiency !== null && row.pm25_control_efficiency !== undefined ? Number.parseFloat(row.pm25_control_efficiency) : 0,
    pm10ControlEfficiency: row.pm10_control_efficiency !== null && row.pm10_control_efficiency !== undefined ? Number.parseFloat(row.pm10_control_efficiency) : 0,
    pmEstimationMethod: row.pm_estimation_method || null,
    emissionFactorUsed: row.emission_factor_used,
    metadata: row.metadata,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
