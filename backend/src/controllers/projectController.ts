import { Request, Response } from 'express';
import { db } from '../config/database';
import { redisClient as redis } from '../config/redis';
import { generateId } from '../utils/helpers';
import { BadRequestError, NotFoundError, ForbiddenError } from '../middleware/errorHandler';
import { logger } from '../utils/logger';
import type { AuditAction } from '../types';
import { buildPagination } from '../utils/response';
import { qs } from '../utils/query';

// Audit log helper
async function logAudit(
  userId: string,
  action: AuditAction,
  entityType: string,
  entityId: string | null,
  details: object,
  projectId?: string
): Promise<void> {
  try {
    await db.query(
      `INSERT INTO audit_logs (id, user_id, project_id, action, entity_type, entity_id, details)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [generateId(), userId, projectId || null, action, entityType, entityId, JSON.stringify(details)]
    );
  } catch (error) {
    logger.error('Failed to create audit log:', error);
  }
}

/**
 * Create a new project
 */
export async function createProject(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const {
    name,
    description,
    company,
    industry,
    country,
    region,
    reportingStandards,
    baselineYear,
    reportingYear,
    settings,
  } = req.body;

  const projectId = generateId();

  const result = await db.query(
    `INSERT INTO projects (
      id, name, description, organization, industry, country, region,
      baseline_year, reporting_year, standards, settings, created_by, status
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::report_standard[], $11, $12, 'active')
    RETURNING *`,
    [
      projectId,
      name,
      description || null,
      company || null,
      industry || null,
      country || null,
      region || null,
      baselineYear,
      reportingYear,
      reportingStandards || [],
      settings ? JSON.stringify(settings) : '{}',
      userId,
    ]
  );

  // Add owner as project member
  await db.query(
    `INSERT INTO project_members (id, project_id, user_id, role)
     VALUES ($1, $2, $3, $4)`,
    [generateId(), projectId, userId, 'owner']
  );

  // Audit log
  await logAudit(userId, 'CREATE', 'project', projectId, { name, company }, projectId);

  // Clear project cache
  await redis.del(redis.keys.userProjects(userId));

  const project = result.rows[0];

  res.status(201).json({
    success: true,
    data: {
      id: project.id,
      name: project.name,
      description: project.description,
      organization: project.organization,
      industry: project.industry,
      country: project.country,
      region: project.region,
      standards: project.standards,
      baselineYear: project.baseline_year,
      reportingYear: project.reporting_year,
      status: project.status,
      settings: project.settings,
      createdAt: project.created_at,
      updatedAt: project.updated_at,
    },
  });
}

/**
 * Get all projects for the current user
 */
export async function getProjects(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const { page = 1, limit = 20, status } = req.query;
  const search = qs(req.query.search);
  const offset = (Number(page) - 1) * Number(limit);

  let whereClause = `WHERE pm.user_id = $1`;
  const params: any[] = [userId];
  let paramIndex = 2;

  if (status) {
    whereClause += ` AND p.status = $${paramIndex}`;
    params.push(status);
    paramIndex++;
  }

  if (search) {
    whereClause += ` AND (p.name ILIKE $${paramIndex} OR p.company ILIKE $${paramIndex})`;
    params.push(`%${search}%`);
    paramIndex++;
  }

  // Get total count
  const countResult = await db.query(
    `SELECT COUNT(*) FROM projects p
     JOIN project_members pm ON p.id = pm.project_id
     ${whereClause}`,
    params
  );
  const total = Number.parseInt(countResult.rows[0].count, 10);

  // Get projects
  params.push(Number(limit), offset);
  const result = await db.query(
    `SELECT p.*, pm.role as user_role
     FROM projects p
     JOIN project_members pm ON p.id = pm.project_id
     ${whereClause}
     ORDER BY p.updated_at DESC
     LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
    params
  );

  const projects = result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    company: row.company,
    facilityName: row.facility_name,
    facilityLocation: row.facility_location,
    industry: row.industry,
    reportingStandards: row.reporting_standards,
    defaultStandard: row.default_standard,
    baselineYear: row.baseline_year,
    reportingYear: row.reporting_year,
    status: row.status,
    userRole: row.user_role,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  res.json({
    success: true,
    data: projects,
    pagination: buildPagination(Number(page), Number(limit), total),
  });
}

/**
 * Get a single project by ID
 */
export async function getProject(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);

  const projectResult = await db.query(
    `SELECT * FROM projects WHERE id = $1 AND status != 'archived'`,
    [id]
  );
  if (projectResult.rows.length === 0) {
    throw new NotFoundError('Project not found');
  }
  const project = projectResult.rows[0];

  // Get project members
  const membersResult = await db.query(
    `SELECT u.id, u.email, u.name, pm.role
     FROM project_members pm
     JOIN users u ON pm.user_id = u.id
     WHERE pm.project_id = $1 AND pm.is_active = true`,
    [id]
  );

  // Get activity summary
  const activitySummary = await db.query(
    `SELECT 
       scope,
       COUNT(*) as count,
       SUM(CASE WHEN calculation_status = 'calculated' THEN 1 ELSE 0 END) as calculated_count
     FROM activities
     WHERE project_id = $1
     GROUP BY scope`,
    [id]
  );

  res.json({
    success: true,
    data: {
      id: project.id,
      name: project.name,
      description: project.description,
      company: project.company,
      facilityName: project.facility_name,
      facilityLocation: project.facility_location,
      industry: project.industry,
      reportingStandards: project.reporting_standards,
      defaultStandard: project.default_standard,
      baselineYear: project.baseline_year,
      reportingYear: project.reporting_year,
      status: project.status,
      createdAt: project.created_at,
      updatedAt: project.updated_at,
      members: membersResult.rows,
      activitySummary: activitySummary.rows.reduce(
        (acc, row) => ({
          ...acc,
          [row.scope]: { total: Number.parseInt(row.count, 10), calculated: Number.parseInt(row.calculated_count, 10) },
        }),
        {}
      ),
    },
  });
}

/**
 * Update a project
 */
export async function updateProject(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);
  const userId = req.user!.id;
  const {
    name,
    description,
    company,
    facilityName,
    facilityLocation,
    industry,
    reportingStandards,
    defaultStandard,
    baselineYear,
    reportingYear,
    status,
  } = req.body;

  const result = await db.query(
    `UPDATE projects SET
       name = COALESCE($1, name),
       description = COALESCE($2, description),
       company = COALESCE($3, company),
       facility_name = COALESCE($4, facility_name),
       facility_location = COALESCE($5, facility_location),
       industry = COALESCE($6, industry),
       reporting_standards = COALESCE($7::report_standard[], reporting_standards),
       standards = COALESCE($7::report_standard[], standards),
       default_standard = COALESCE($8, default_standard),
       baseline_year = COALESCE($9, baseline_year),
       reporting_year = COALESCE($10, reporting_year),
       status = COALESCE($11, status),
       updated_at = NOW()
     WHERE id = $12
     RETURNING *`,
    [
      name,
      description,
      company,
      facilityName,
      facilityLocation,
      industry,
      // Pass the JS array straight through: node-postgres serialises it as a Postgres array
      reportingStandards ?? null,
      defaultStandard,
      baselineYear,
      reportingYear,
      status,
      id,
    ]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('Project not found');
  }

  await logAudit(userId, 'UPDATE', 'project', id, req.body, id);

  // Clear caches
  await redis.del(redis.keys.project(id));
  await redis.del(redis.keys.userProjects(userId));

  const project = result.rows[0];

  res.json({
    success: true,
    data: {
      id: project.id,
      name: project.name,
      description: project.description,
      company: project.company,
      facilityName: project.facility_name,
      facilityLocation: project.facility_location,
      industry: project.industry,
      reportingStandards: project.reporting_standards,
      defaultStandard: project.default_standard,
      baselineYear: project.baseline_year,
      reportingYear: project.reporting_year,
      status: project.status,
      createdAt: project.created_at,
      updatedAt: project.updated_at,
    },
  });
}

/**
 * Delete a project
 */
export async function deleteProject(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);
  const userId = req.user!.id;

  // Check if user is owner
  const memberCheck = await db.query(
    `SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2`,
    [id, userId]
  );

  if (memberCheck.rows.length === 0 || memberCheck.rows[0].role !== 'owner') {
    throw new ForbiddenError('Only project owner can delete a project');
  }

  // Soft delete - set status to archived
  await db.query(
    `UPDATE projects SET status = 'archived', updated_at = NOW() WHERE id = $1`,
    [id]
  );

  await logAudit(userId, 'DELETE', 'project', id, {}, id);

  // Clear caches
  await redis.del(redis.keys.project(id));
  await redis.del(redis.keys.userProjects(userId));

  res.json({
    success: true,
    message: 'Project deleted successfully',
  });
}

/**
 * List project members
 */
export async function getProjectMembers(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);

  const membersResult = await db.query(
    `SELECT u.id, u.email, u.name, pm.role, pm.invited_at, pm.accepted_at, pm.is_active
     FROM project_members pm
     JOIN users u ON pm.user_id = u.id
     WHERE pm.project_id = $1 AND pm.is_active = true
     ORDER BY
       CASE pm.role
         WHEN 'owner' THEN 1 WHEN 'admin' THEN 1 WHEN 'director' THEN 2
         WHEN 'editor' THEN 3 WHEN 'auditor' THEN 4 ELSE 5
       END,
       u.name`,
    [id]
  );

  res.json({
    success: true,
    data: membersResult.rows.map((row) => ({
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      invitedAt: row.invited_at,
      acceptedAt: row.accepted_at,
    })),
  });
}

/**
 * Add a member to a project
 */
export async function addProjectMember(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);
  const { email, role } = req.body;
  const userId = req.user!.id;
  const memberRole = role || 'viewer';

  if (memberRole === 'owner' || memberRole === 'admin') {
    throw new BadRequestError('Cannot invite as owner; transfer ownership separately');
  }

  const userResult = await db.query(
    `SELECT id, email, name FROM users WHERE email = $1 AND is_active = true`,
    [email]
  );

  if (userResult.rows.length === 0) {
    throw new NotFoundError('User not found with this email');
  }

  const newMember = userResult.rows[0];

  const existingMember = await db.query(
    `SELECT id, is_active FROM project_members WHERE project_id = $1 AND user_id = $2`,
    [id, newMember.id]
  );

  if (existingMember.rows.length > 0 && existingMember.rows[0].is_active) {
    throw new BadRequestError('User is already a member of this project');
  }

  if (existingMember.rows.length > 0) {
    await db.query(
      `UPDATE project_members SET role = $1, is_active = true, invited_by = $2, invited_at = NOW(), updated_at = NOW()
       WHERE project_id = $3 AND user_id = $4`,
      [memberRole, userId, id, newMember.id]
    );
  } else {
    await db.query(
      `INSERT INTO project_members (id, project_id, user_id, role, invited_by, accepted_at, is_active)
       VALUES ($1, $2, $3, $4, $5, NOW(), true)`,
      [generateId(), id, newMember.id, memberRole, userId]
    );
  }

  await logAudit(userId, 'member.invite' as AuditAction, 'project', id, { memberId: newMember.id, role: memberRole }, id);

  res.status(201).json({
    success: true,
    data: {
      id: newMember.id,
      email: newMember.email,
      name: newMember.name,
      role: memberRole,
    },
  });
}

/**
 * Update a project member's role
 */
export async function updateProjectMember(req: Request, res: Response): Promise<void> {
  const { id, memberId } = (req.params as Record<string, string>);
  const { role } = req.body;
  const userId = req.user!.id;

  if (role === 'owner' || role === 'admin') {
    throw new BadRequestError('Cannot promote to owner via this endpoint');
  }

  const existingMember = await db.query(
    `SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2 AND is_active = true`,
    [id, memberId]
  );

  if (existingMember.rows.length === 0) {
    throw new NotFoundError('Member not found');
  }

  if (existingMember.rows[0].role === 'owner' || existingMember.rows[0].role === 'admin') {
    throw new BadRequestError('Cannot change owner role');
  }

  await db.query(
    `UPDATE project_members SET role = $1, updated_at = NOW() WHERE project_id = $2 AND user_id = $3`,
    [role, id, memberId]
  );

  await logAudit(userId, 'UPDATE_MEMBER', 'project', id, { memberId, role }, id);

  res.json({
    success: true,
    message: 'Member role updated successfully',
  });
}

/**
 * Remove a member from a project
 */
export async function removeProjectMember(req: Request, res: Response): Promise<void> {
  const { id, memberId } = (req.params as Record<string, string>);
  const userId = req.user!.id;

  const existingMember = await db.query(
    `SELECT role FROM project_members WHERE project_id = $1 AND user_id = $2 AND is_active = true`,
    [id, memberId]
  );

  if (existingMember.rows.length === 0) {
    throw new NotFoundError('Member not found');
  }

  if (existingMember.rows[0].role === 'owner' || existingMember.rows[0].role === 'admin') {
    const ownerCount = await db.query(
      `SELECT COUNT(*)::int AS count FROM project_members
       WHERE project_id = $1 AND is_active = true AND role IN ('owner', 'admin')`,
      [id]
    );
    if (ownerCount.rows[0].count <= 1) {
      throw new BadRequestError('Cannot remove the last project owner');
    }
  }

  await db.query(
    `UPDATE project_members SET is_active = false, updated_at = NOW()
     WHERE project_id = $1 AND user_id = $2`,
    [id, memberId]
  );

  await logAudit(userId, 'REMOVE_MEMBER', 'project', id, { memberId }, id);

  res.json({
    success: true,
    message: 'Member removed successfully',
  });
}

/**
 * Get project summary/dashboard data
 */
export async function getProjectSummary(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);

  // Get emissions summary by scope
  const emissionsByScope = await db.query(
    `SELECT 
       scope,
       SUM(total_emissions_kg_co2e) as total_emissions,
       COUNT(*) as activity_count
     FROM activities
     WHERE project_id = $1 AND calculation_status = 'calculated'
     GROUP BY scope`,
    [id]
  );

  // Get emissions by category (for Scope 3)
  const emissionsByCategory = await db.query(
    `SELECT 
       scope3_category,
       SUM(total_emissions_kg_co2e) as total_emissions,
       COUNT(*) as activity_count
     FROM activities
     WHERE project_id = $1 AND scope = 'scope3' AND calculation_status = 'calculated'
     GROUP BY scope3_category`,
    [id]
  );

  // Get CFP/CFO totals
  const cfpCfoTotals = await db.query(
    `SELECT 
       'CFP' as type,
       SUM(cfp_total) as total
     FROM cfp_results WHERE project_id = $1
     UNION ALL
     SELECT 
       'CFO' as type,
       SUM(cfo_total) as total
     FROM cfo_results WHERE project_id = $1`,
    [id]
  );

  // Get report status
  const reportStatus = await db.query(
    `SELECT 
       standard,
       status,
       COUNT(*) as count
     FROM reports
     WHERE project_id = $1
     GROUP BY standard, status`,
    [id]
  );

  res.json({
    success: true,
    data: {
      emissionsByScope: emissionsByScope.rows.reduce(
        (acc, row) => ({
          ...acc,
          [row.scope]: {
            totalEmissions: Number.parseFloat(row.total_emissions) || 0,
            activityCount: Number.parseInt(row.activity_count, 10),
          },
        }),
        {}
      ),
      emissionsByCategory: emissionsByCategory.rows.map((row) => ({
        category: row.scope3_category,
        totalEmissions: Number.parseFloat(row.total_emissions) || 0,
        activityCount: Number.parseInt(row.activity_count, 10),
      })),
      cfpCfoTotals: cfpCfoTotals.rows.reduce(
        (acc, row) => ({
          ...acc,
          [row.type.toLowerCase()]: Number.parseFloat(row.total) || 0,
        }),
        { cfp: 0, cfo: 0 }
      ),
      reportStatus: reportStatus.rows,
    },
  });
}

/**
 * Clone a project
 */
export async function cloneProject(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);
  const { name, reportingYear } = req.body;
  const userId = req.user!.id;

  const project = (req as any).project;
  const newProjectId = generateId();

  // Create new project
  await db.query(
    `INSERT INTO projects (
      id, name, description, company, facility_name, facility_location,
      industry, reporting_standards, default_standard, baseline_year, 
      reporting_year, created_by
    )
    SELECT $1, $2, description, company, facility_name, facility_location,
           industry, reporting_standards, default_standard, baseline_year,
           $3, $4
    FROM projects WHERE id = $5`,
    [newProjectId, name || `${project.name} (Copy)`, reportingYear || project.reporting_year + 1, userId, id]
  );

  // Add owner as member
  await db.query(
    `INSERT INTO project_members (id, project_id, user_id, role)
     VALUES ($1, $2, $3, $4)`,
    [generateId(), newProjectId, userId, 'owner']
  );

  // Clone activities if requested
  if (req.body.cloneActivities) {
    await db.query(
      `INSERT INTO activities (
        id, project_id, name, description, scope, scope3_category,
        activity_type, quantity, unit, source, tier_level, tier_direction,
        data_source, data_quality_score
      )
      SELECT 
        gen_random_uuid()::text, $1, name, description, scope, scope3_category,
        activity_type, quantity, unit, source, tier_level, tier_direction,
        data_source, data_quality_score
      FROM activities WHERE project_id = $2`,
      [newProjectId, id]
    );
  }

  await logAudit(userId, 'CLONE', 'project', newProjectId, { sourceProjectId: id }, newProjectId);

  res.status(201).json({
    success: true,
    data: {
      id: newProjectId,
      message: 'Project cloned successfully',
    },
  });
}

/**
 * Get project comparison (baseline vs reporting year)
 */
export async function getProjectComparison(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);

  // Get project details
  const projectResult = await db.query(
    `SELECT baseline_year, reporting_year FROM projects WHERE id = $1`,
    [id]
  );

  if (projectResult.rows.length === 0) {
    throw new NotFoundError('Project not found');
  }

  const project = projectResult.rows[0];

  // Get CFO results for both years
  const cfoResults = await db.query(
    `SELECT * FROM cfo_results 
     WHERE project_id = $1 AND reporting_year IN ($2, $3)
     ORDER BY reporting_year`,
    [id, project.baseline_year, project.reporting_year]
  );

  const baselineCFO = cfoResults.rows.find((r) => r.reporting_year === project.baseline_year);
  const reportingCFO = cfoResults.rows.find((r) => r.reporting_year === project.reporting_year);

  // Calculate comparison metrics
  let comparison = null;
  if (baselineCFO && reportingCFO) {
    const baselineTotal = Number.parseFloat(baselineCFO.cfo_total);
    const reportingTotal = Number.parseFloat(reportingCFO.cfo_total);
    const absoluteChange = reportingTotal - baselineTotal;
    const percentageChange = baselineTotal > 0 ? (absoluteChange / baselineTotal) * 100 : 0;
    let direction: 'increase' | 'decrease' | 'unchanged' = 'unchanged';
    if (absoluteChange > 0) direction = 'increase';
    else if (absoluteChange < 0) direction = 'decrease';

    comparison = {
      baselineYear: project.baseline_year,
      reportingYear: project.reporting_year,
      baseline: {
        total: baselineTotal,
        scope1: Number.parseFloat(baselineCFO.scope1_emissions),
        scope2: Number.parseFloat(baselineCFO.scope2_location_emissions),
        scope3: Number.parseFloat(baselineCFO.scope3_upstream_emissions) + Number.parseFloat(baselineCFO.scope3_downstream_emissions),
      },
      reporting: {
        total: reportingTotal,
        scope1: Number.parseFloat(reportingCFO.scope1_emissions),
        scope2: Number.parseFloat(reportingCFO.scope2_location_emissions),
        scope3: Number.parseFloat(reportingCFO.scope3_upstream_emissions) + Number.parseFloat(reportingCFO.scope3_downstream_emissions),
      },
      change: {
        absolute: absoluteChange,
        percentage: percentageChange,
        direction,
      },
    };
  }

  res.json({
    success: true,
    data: {
      comparison,
      hasBaselineData: !!baselineCFO,
      hasReportingData: !!reportingCFO,
    },
  });
}

/**
 * Get project calculation history
 */
export async function getCalculationHistory(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);
  const { page = 1, limit = 20 } = req.query;
  const offset = (Number(page) - 1) * Number(limit);

  // Get CFP history
  const cfpResult = await db.query(
    `SELECT id, product_name, cfp_total, cfp_per_unit, created_at
     FROM cfp_results
     WHERE project_id = $1
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [id, Number(limit), offset]
  );

  // Get CFO history
  const cfoResult = await db.query(
    `SELECT id, organization_name, reporting_year, cfo_total, created_at
     FROM cfo_results
     WHERE project_id = $1
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [id, Number(limit), offset]
  );

  // Get activity calculation history from audit logs
  const auditResult = await db.query(
    `SELECT id, action, entity_type, entity_id, details, created_at
     FROM audit_logs
     WHERE project_id = $1 
       AND action IN ('CALCULATE', 'BULK_CALCULATE', 'CALCULATE_CFP', 'CALCULATE_CFO')
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    [id, Number(limit), offset]
  );

  // Get total count
  const countResult = await db.query(
    `SELECT 
       (SELECT COUNT(*) FROM cfp_results WHERE project_id = $1) as cfp_count,
       (SELECT COUNT(*) FROM cfo_results WHERE project_id = $1) as cfo_count`,
    [id]
  );

  res.json({
    success: true,
    data: {
      cfpHistory: cfpResult.rows.map((row) => ({
        id: row.id,
        productName: row.product_name,
        cfpTotal: Number.parseFloat(row.cfp_total),
        cfpPerUnit: Number.parseFloat(row.cfp_per_unit),
        createdAt: row.created_at,
      })),
      cfoHistory: cfoResult.rows.map((row) => ({
        id: row.id,
        organizationName: row.organization_name,
        reportingYear: row.reporting_year,
        cfoTotal: Number.parseFloat(row.cfo_total),
        createdAt: row.created_at,
      })),
      auditHistory: auditResult.rows.map((row) => ({
        id: row.id,
        action: row.action,
        entityType: row.entity_type,
        entityId: row.entity_id,
        details: row.details,
        createdAt: row.created_at,
      })),
    },
    pagination: {
      page: Number(page),
      limit: Number(limit),
      cfpTotal: Number.parseInt(countResult.rows[0].cfp_count, 10),
      cfoTotal: Number.parseInt(countResult.rows[0].cfo_count, 10),
    },
  });
}

/**
 * Get project reports
 */
export async function getProjectReports(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);
  const { page = 1, limit = 20, standard, status } = req.query;
  const offset = (Number(page) - 1) * Number(limit);

  let whereClause = 'WHERE project_id = $1';
  const params: any[] = [id];
  let paramIndex = 2;

  if (standard) {
    whereClause += ` AND standard = $${paramIndex}`;
    params.push(standard);
    paramIndex++;
  }

  if (status) {
    whereClause += ` AND status = $${paramIndex}`;
    params.push(status);
    paramIndex++;
  }

  // Get total count
  const countResult = await db.query(
    `SELECT COUNT(*) FROM reports ${whereClause}`,
    params
  );
  const total = Number.parseInt(countResult.rows[0].count, 10);

  // Get reports
  params.push(Number(limit), offset);
  const result = await db.query(
    `SELECT r.*, u.name as generated_by_name
     FROM reports r
     LEFT JOIN users u ON r.generated_by = u.id
     ${whereClause}
     ORDER BY r.created_at DESC
     LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
    params
  );

  res.json({
    success: true,
    data: result.rows.map((row) => ({
      id: row.id,
      standard: row.standard,
      format: row.format,
      status: row.status,
      validationWarnings: row.validation_warnings,
      validationErrors: row.validation_errors,
      generatedBy: row.generated_by_name,
      signedAt: row.signed_at,
      signedBy: row.signed_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    pagination: buildPagination(Number(page), Number(limit), total),
  });
}
