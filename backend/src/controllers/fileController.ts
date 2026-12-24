import { Request, Response } from 'express';
import { db } from '../config/database';
import { generateId } from '../utils/helpers';
import { BadRequestError, ForbiddenError, NotFoundError } from '../middleware/errorHandler';
import { getProjectMembership, roleAtLeast } from '../middleware/auth';
import { logger } from '../utils/logger';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as XLSX from 'xlsx';
import type { AuditAction } from '../types';

const UPLOAD_DIR = process.env.UPLOAD_DIR || './uploads';
const SAFE_PROJECT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ALLOWED_UPLOAD_EXTENSIONS = new Set(['.xlsx', '.xls', '.csv']);

/** Resolve a stored upload without allowing project-id or stored_name path traversal. */
function storedFilePath(projectId: string, storedName: string): string {
  if (!SAFE_PROJECT_ID_RE.test(projectId)) {
    throw new NotFoundError('File not found on disk');
  }
  const safeName = path.basename(String(storedName || ''));
  if (!safeName || safeName === '.' || safeName === '..') {
    throw new NotFoundError('File not found on disk');
  }
  return path.join(UPLOAD_DIR, projectId, safeName);
}

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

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

/** `files.file_type` enum value for an uploaded file's extension. */
const FILE_TYPE_BY_EXTENSION: Record<string, string> = {
  '.xlsx': 'excel',
  '.xls': 'excel',
  '.csv': 'csv',
  '.json': 'document',
  '.pdf': 'pdf',
};

function removeTempFile(filePath: string | undefined): void {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (error) {
    logger.warn('Could not remove temporary upload', { error });
  }
}

/**
 * The files table stores parse results in `is_processed` / `processing_result`
 * (`{ rows }` on success, `{ error }` on failure); the API exposes them as a status.
 */
function describeParseState(row: any): { parseStatus: string; parseError: string | null; parsedData: unknown } {
  if (!row.is_processed) return { parseStatus: 'pending', parseError: null, parsedData: null };
  const result = row.processing_result ?? {};
  if (result.error) return { parseStatus: 'error', parseError: String(result.error), parsedData: null };
  return { parseStatus: 'success', parseError: null, parsedData: result.rows ?? null };
}

/**
 * Upload a file
 */
export async function uploadFile(req: Request, res: Response): Promise<void> {
  const projectId = (req.params as Record<string, string>).projectId || req.body.projectId;
  const userId = req.user!.id;
  const file = req.file;

  if (!file) {
    throw new BadRequestError('No file provided');
  }

  if (!projectId) {
    removeTempFile(file.path);
    throw new BadRequestError('Project ID is required');
  }

  if (!SAFE_PROJECT_ID_RE.test(projectId)) {
    removeTempFile(file.path);
    throw new BadRequestError('Project ID is invalid');
  }

  // multer has already parsed the multipart body, so membership is checked here rather than
  // in route middleware: only project editors and above may attach files to a project.
  const membership = await getProjectMembership(projectId, userId);
  if (!membership || !roleAtLeast(membership.role, 'editor')) {
    removeTempFile(file.path);
    throw new ForbiddenError('Not authorized to upload files to this project');
  }

  const fileId = generateId();
  const fileExtension = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_UPLOAD_EXTENSIONS.has(fileExtension)) {
    removeTempFile(file.path);
    throw new BadRequestError(`Invalid file type. Allowed types: ${[...ALLOWED_UPLOAD_EXTENSIONS].join(', ')}`);
  }
  const storedFileName = `${fileId}${fileExtension}`;
  const filePath = storedFilePath(projectId, storedFileName);

  // Create project upload directory
  const projectUploadDir = path.join(UPLOAD_DIR, projectId);
  if (!fs.existsSync(projectUploadDir)) {
    fs.mkdirSync(projectUploadDir, { recursive: true });
  }

  // Move file to project directory
  fs.renameSync(file.path, filePath);

  // Save file record to database
  await db.query(
    `INSERT INTO files (id, project_id, original_name, stored_name, file_path, file_type, mime_type, file_size, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      fileId,
      projectId,
      file.originalname,
      storedFileName,
      filePath,
      FILE_TYPE_BY_EXTENSION[fileExtension.toLowerCase()] ?? 'document',
      file.mimetype,
      file.size,
      userId,
    ]
  );

  await logAudit(userId, 'UPLOAD', 'file', fileId, { fileName: file.originalname }, projectId);

  res.status(201).json({
    success: true,
    data: {
      id: fileId,
      originalName: file.originalname,
      mimeType: file.mimetype,
      size: file.size,
    },
  });
}

/**
 * Get all files for a project
 */
export async function getFiles(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);

  const result = await db.query(
    `SELECT f.*, u.name as uploaded_by_name
     FROM files f
     LEFT JOIN users u ON f.uploaded_by = u.id
     WHERE f.project_id = $1
     ORDER BY f.created_at DESC`,
    [projectId]
  );

  res.json({
    success: true,
    data: result.rows.map((row) => ({
      id: row.id,
      originalName: row.original_name,
      mimeType: row.mime_type,
      size: Number(row.file_size),
      uploadedBy: row.uploaded_by_name,
      createdAt: row.created_at,
    })),
  });
}

/**
 * Download a file
 */
export async function downloadFile(req: Request, res: Response): Promise<void> {
  const params = req.params as Record<string, string>;
  const fileId = params.fileId || params.id;

  // /files/:id/download is guarded by the entity-project middleware; a project id in the path
  // (legacy nested route) must still match the file's own project.
  const result = await db.query(
    params.projectId
      ? `SELECT * FROM files WHERE id = $1 AND project_id = $2`
      : `SELECT * FROM files WHERE id = $1`,
    params.projectId ? [fileId, params.projectId] : [fileId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('File not found');
  }

  const file = result.rows[0];
  const filePath = storedFilePath(file.project_id, file.stored_name);

  if (!fs.existsSync(filePath)) {
    throw new NotFoundError('File not found on disk');
  }

  res.download(filePath, file.original_name);
}

/**
 * Delete a file
 */
export async function deleteFile(req: Request, res: Response): Promise<void> {
  const params = req.params as Record<string, string>;
  const fileId = params.fileId || params.id;
  const userId = req.user!.id;

  const result = await db.query(
    params.projectId
      ? `DELETE FROM files WHERE id = $1 AND project_id = $2 RETURNING *`
      : `DELETE FROM files WHERE id = $1 RETURNING *`,
    params.projectId ? [fileId, params.projectId] : [fileId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('File not found');
  }

  const file = result.rows[0];
  const projectId: string = file.project_id ?? params.projectId;
  const filePath = storedFilePath(projectId, file.stored_name);

  // Delete file from disk
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }

  await logAudit(userId, 'DELETE', 'file', fileId, { fileName: file.original_name }, projectId);

  res.json({
    success: true,
    message: 'File deleted successfully',
  });
}

/**
 * Parse Excel file and import activities
 */
export async function parseExcelActivities(req: Request, res: Response): Promise<void> {
  const fileId = (req.params as Record<string, string>).fileId || (req.params as Record<string, string>).id;
  const userId = req.user!.id;

  const fileResult = await db.query(
    `SELECT * FROM files WHERE id = $1`,
    [fileId]
  );

  if (fileResult.rows.length === 0) {
    throw new NotFoundError('File not found');
  }

  const file = fileResult.rows[0];
  const projectId = (req.params as Record<string, string>).projectId || file.project_id;
  if ((req.params as Record<string, string>).projectId && file.project_id !== (req.params as Record<string, string>).projectId) {
    throw new NotFoundError('File not found');
  }
  const filePath = storedFilePath(projectId, file.stored_name);

  if (!fs.existsSync(filePath)) {
    throw new NotFoundError('File not found on disk');
  }

  // Read Excel file
  const workbook = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  const data = XLSX.utils.sheet_to_json(worksheet);

  // Parse and validate rows
  const activities: any[] = [];
  const errors: any[] = [];

  for (let i = 0; i < data.length; i++) {
    const row: any = data[i];
    try {
      const activity = parseActivityRow(row, i + 2); // +2 for header row and 1-based index
      activities.push(activity);
    } catch (error: any) {
      errors.push({
        row: i + 2,
        error: error.message,
        data: row,
      });
    }
  }

  const headers = data.length > 0 ? Object.keys(data[0] as object) : [];

  await logAudit(userId, 'UPDATE', 'file', fileId, { action: 'parse', valid: activities.length }, projectId);

  // Return parsed data for preview (not yet saved)
  res.json({
    success: true,
    data: {
      fileId,
      projectId,
      headers,
      rows: data.slice(0, 20),
      parsed: activities,
      errors,
      summary: {
        total: data.length,
        valid: activities.length,
        invalid: errors.length,
      },
    },
  });
}

function remapImportedRow(row: Record<string, unknown>, mappings: Record<string, string>, rowNumber: number) {
  const remapped: Record<string, unknown> = { ...row };
  for (const [target, source] of Object.entries(mappings)) {
    if (source && row[source] !== undefined) remapped[target] = row[source];
  }
  try {
    return parseActivityRow(remapped, rowNumber);
  } catch (error: any) {
    throw new BadRequestError(error.message);
  }
}

async function activitiesFromWorkbook(fileId: string, mappings: Record<string, string>, projectId?: string) {
  const fileResult = await db.query(`SELECT * FROM files WHERE id = $1`, [fileId]);
  if (fileResult.rows.length === 0) throw new NotFoundError('File not found');
  const file = fileResult.rows[0];
  const resolvedProjectId = projectId || file.project_id;
  const filePath = storedFilePath(file.project_id, file.stored_name);
  if (!fs.existsSync(filePath)) throw new NotFoundError('File not found on disk');
  const workbook = XLSX.readFile(filePath);
  const worksheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(worksheet) as Record<string, unknown>[];
  return {
    projectId: resolvedProjectId,
    activities: rows.map((row, index) => remapImportedRow(row, mappings, index + 2)),
  };
}

function activityInsertValues(activity: any, activityId: string, projectId: string, userId: string, defaultYear: number) {
  return [
    activityId,
    projectId,
    activity.name,
    activity.description || null,
    activity.scope,
    activity.scope3Category || null,
    activity.activityType,
    activity.quantity, // activity_data (NOT NULL; mirrors quantity)
    activity.unit, // activity_unit (NOT NULL; mirrors unit)
    activity.quantity,
    activity.unit,
    activity.source || null,
    activity.tierLevel || 'tier1',
    activity.tierDirection || 'both',
    activity.dataSource || 'excel_import',
    normalizeQualityScore(activity.dataQualityScore),
    activity.controlTechnology || 'none',
    activity.pm25Kg ?? null,
    activity.pm10Kg ?? null,
    Number(activity.year) || defaultYear,
    userId,
  ];
}

/** data_quality_score is 1 (best) .. 5; spreadsheets may say high / medium / low instead. */
function normalizeQualityScore(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim().toLowerCase();
  const byLabel: Record<string, number> = { high: 1, medium: 3, low: 5 };
  if (text in byLabel) return byLabel[text];
  const numeric = Number(text);
  return Number.isInteger(numeric) && numeric >= 1 && numeric <= 5 ? numeric : null;
}

async function insertImportedActivities(
  client: { query: (...args: any[]) => Promise<any> },
  activities: any[],
  projectId: string,
  userId: string,
  defaultYear: number
) {
  const createdActivities: any[] = [];
  const errors: any[] = [];
  for (let i = 0; i < activities.length; i++) {
    const activity = activities[i];
    // A failed statement aborts a PostgreSQL transaction; a savepoint per row lets the valid
    // rows still be imported while the bad ones are reported.
    await client.query('SAVEPOINT import_row'); // sequential by design: one savepoint per row
    try {
      const result = await client.query(
        `INSERT INTO activities (
          id, project_id, name, description, scope, scope3_category,
          activity_type, activity_data, activity_unit, quantity, unit, source, tier_level, tier_direction,
          data_source, data_quality_score, control_technology, pm25_kg, pm10_kg, year, created_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
        RETURNING id, name`,
        activityInsertValues(activity, generateId(), projectId, userId, defaultYear)
      );
      await client.query('RELEASE SAVEPOINT import_row');
      createdActivities.push(result.rows[0]);
    } catch (error: any) {
      await client.query('ROLLBACK TO SAVEPOINT import_row');
      errors.push({ index: i, name: activity.name, error: error.message });
    }
  }
  return { createdActivities, errors };
}

/**
 * Import activities from parsed Excel data
 */
export async function importExcelActivities(req: Request, res: Response): Promise<void> {
  const userId = req.user!.id;
  const params = req.params as Record<string, string>;
  const fileId: string | undefined = params.id || params.fileId || req.body.fileId;
  let projectId = params.projectId || req.body.projectId;
  let activities = req.body.activities;

  // A file import can only target the project the file belongs to (route middleware has
  // checked the caller's role on that project, not on whatever projectId the body names).
  if (fileId) {
    const fileRow = await db.queryOne<{ project_id: string }>('SELECT project_id FROM files WHERE id = $1', [fileId]);
    if (!fileRow) throw new NotFoundError('File not found');
    if (projectId && projectId !== fileRow.project_id) throw new NotFoundError('File not found');
    projectId = fileRow.project_id;
  }

  if ((!Array.isArray(activities) || activities.length === 0) && req.body.mappings) {
    const loaded = await activitiesFromWorkbook(fileId as string, req.body.mappings as Record<string, string>, projectId);
    projectId = loaded.projectId;
    activities = loaded.activities;
  }

  if (!projectId) {
    throw new BadRequestError('Project ID is required');
  }

  if (!Array.isArray(activities) || activities.length === 0) {
    throw new BadRequestError('Activities array is required');
  }

  const project = await db.queryOne<{ reporting_year: number }>('SELECT reporting_year FROM projects WHERE id = $1', [projectId]);
  const defaultYear = project?.reporting_year ?? new Date().getFullYear();

  const { createdActivities, errors } = await db.transaction(async (client) => {
    return insertImportedActivities(client, activities, projectId, userId, defaultYear);
  });

  await logAudit(userId, 'IMPORT', 'activity', null, { count: createdActivities.length, source: 'excel' }, projectId);

  res.status(201).json({
    success: true,
    data: {
      imported: createdActivities.length,
      errors,
      summary: {
        total: activities.length,
        imported: createdActivities.length,
        failed: errors.length,
      },
    },
  });
}

/**
 * Export activities to Excel
 */
export async function exportActivitiesToExcel(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);
  const { scope } = req.query;

  let whereClause = 'WHERE project_id = $1';
  const params: any[] = [projectId];

  if (scope) {
    whereClause += ' AND scope = $2';
    params.push(scope);
  }

  const result = await db.query(
    `SELECT * FROM activities ${whereClause} ORDER BY scope, created_at`,
    params
  );

  // Transform data for Excel
  const excelData = result.rows.map((row) => ({
    Name: row.name,
    Description: row.description,
    Scope: row.scope,
    'Scope 3 Category': row.scope3_category,
    'Activity Type': row.activity_type,
    Quantity: row.quantity,
    Unit: row.unit,
    Source: row.source,
    'Tier Level': row.tier_level,
    'Tier Direction': row.tier_direction,
    'Calculation Status': row.calculation_status,
    'Total Emissions (kg CO2e)': row.total_emissions_kg_co2e,
    'Emission Factor Used': row.emission_factor_used,
    'Data Source': row.data_source,
    'Data Quality Score': row.data_quality_score,
    'Created At': row.created_at,
    'Updated At': row.updated_at,
  }));

  // Create workbook and worksheet
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(excelData);

  // Set column widths
  worksheet['!cols'] = [
    { wch: 30 }, // Name
    { wch: 40 }, // Description
    { wch: 10 }, // Scope
    { wch: 30 }, // Scope 3 Category
    { wch: 20 }, // Activity Type
    { wch: 15 }, // Quantity
    { wch: 10 }, // Unit
    { wch: 20 }, // Source
    { wch: 12 }, // Tier Level
    { wch: 15 }, // Tier Direction
    { wch: 18 }, // Calculation Status
    { wch: 25 }, // Total Emissions
    { wch: 20 }, // Emission Factor Used
    { wch: 15 }, // Data Source
    { wch: 18 }, // Data Quality Score
    { wch: 20 }, // Created At
    { wch: 20 }, // Updated At
  ];

  XLSX.utils.book_append_sheet(workbook, worksheet, 'Activities');

  // Write to buffer
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

  // Get project name for filename
  const projectResult = await db.query(
    `SELECT name FROM projects WHERE id = $1`,
    [projectId]
  );
  const projectName = projectResult.rows[0]?.name || 'project';
  const safeProjectName = projectName.replace(/[^a-zA-Z0-9]/g, '_');
  const timestamp = new Date().toISOString().split('T')[0];

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${safeProjectName}_activities_${timestamp}.xlsx"`);
  res.send(buffer);
}

/**
 * Get Excel template for activity import
 */
export function getActivityTemplate(req: Request, res: Response): void {
  // Create template with headers and example data
  const templateData = [
    {
      Name: 'Example: Natural Gas Combustion',
      Description: 'On-site natural gas boiler',
      Scope: 'scope1',
      'Scope 3 Category': '',
      'Activity Type': 'stationary_combustion',
      Quantity: 1000,
      Unit: 'm3',
      Source: 'Utility bills',
      'Tier Level': 'tier1',
      'Tier Direction': 'both',
      'Data Source': 'invoice',
      'Data Quality Score': 'high',
    },
    {
      Name: 'Example: Grid Electricity',
      Description: 'Purchased electricity for facility',
      Scope: 'scope2',
      'Scope 3 Category': '',
      'Activity Type': 'purchased_electricity',
      Quantity: 50000,
      Unit: 'kWh',
      Source: 'Electricity provider',
      'Tier Level': 'tier1',
      'Tier Direction': 'both',
      'Data Source': 'invoice',
      'Data Quality Score': 'high',
    },
    {
      Name: 'Example: Business Travel',
      Description: 'Employee flights',
      Scope: 'scope3',
      'Scope 3 Category': 'business_travel',
      'Activity Type': 'air_travel',
      Quantity: 10000,
      Unit: 'km',
      Source: 'Travel agency reports',
      'Tier Level': 'tier2',
      'Tier Direction': 'upstream',
      'Data Source': 'estimate',
      'Data Quality Score': 'medium',
    },
  ];

  // Create workbook with template
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.json_to_sheet(templateData);

  // Set column widths
  worksheet['!cols'] = [
    { wch: 30 },
    { wch: 40 },
    { wch: 10 },
    { wch: 30 },
    { wch: 25 },
    { wch: 15 },
    { wch: 10 },
    { wch: 25 },
    { wch: 12 },
    { wch: 15 },
    { wch: 15 },
    { wch: 18 },
  ];

  XLSX.utils.book_append_sheet(workbook, worksheet, 'Activities Template');

  // Add instructions sheet
  const instructions = [
    { Field: 'Name', Description: 'Name of the activity (required)', 'Valid Values': 'Any text' },
    { Field: 'Description', Description: 'Detailed description (optional)', 'Valid Values': 'Any text' },
    { Field: 'Scope', Description: 'Emission scope (required)', 'Valid Values': 'scope1, scope2, scope3' },
    { Field: 'Scope 3 Category', Description: 'Category for Scope 3 (required if scope3)', 'Valid Values': 'See Scope 3 Categories sheet' },
    { Field: 'Activity Type', Description: 'Type of activity (required)', 'Valid Values': 'stationary_combustion, mobile_combustion, process_emissions, fugitive_emissions, purchased_electricity, purchased_heat_steam, etc.' },
    { Field: 'Quantity', Description: 'Amount of activity (required)', 'Valid Values': 'Numeric value' },
    { Field: 'Unit', Description: 'Unit of measurement (required)', 'Valid Values': 'kWh, MWh, m3, L, kg, tonnes, km, miles, etc.' },
    { Field: 'Source', Description: 'Data source reference (optional)', 'Valid Values': 'Any text' },
    { Field: 'Tier Level', Description: 'Calculation tier (optional)', 'Valid Values': 'tier1, tier2, tier2plus' },
    { Field: 'Tier Direction', Description: 'Upstream/downstream direction (optional)', 'Valid Values': 'upstream, downstream, both' },
    { Field: 'Data Source', Description: 'Origin of data (optional)', 'Valid Values': 'invoice, estimate, calculation, measured, default' },
    { Field: 'Data Quality Score', Description: 'Quality assessment (optional)', 'Valid Values': 'high, medium, low' },
    { Field: 'Control Technology', Description: 'PM abatement device (optional)', 'Valid Values': 'none, cyclone, wet_scrubber, esp, baghouse' },
    { Field: 'PM2.5 (kg)', Description: 'Override PM2.5 mass emission (optional)', 'Valid Values': 'Non-negative numeric value' },
    { Field: 'PM10 (kg)', Description: 'Override PM10 mass emission (optional)', 'Valid Values': 'Non-negative numeric value' },
  ];

  const instructionsSheet = XLSX.utils.json_to_sheet(instructions);
  instructionsSheet['!cols'] = [{ wch: 20 }, { wch: 50 }, { wch: 60 }];
  XLSX.utils.book_append_sheet(workbook, instructionsSheet, 'Instructions');

  // Add Scope 3 categories sheet
  const scope3Categories = [
    { Category: 'purchased_goods', Direction: 'upstream', Description: 'Category 1 - Purchased goods and services' },
    { Category: 'capital_goods', Direction: 'upstream', Description: 'Category 2 - Capital goods' },
    { Category: 'fuel_energy', Direction: 'upstream', Description: 'Category 3 - Fuel and energy-related activities' },
    { Category: 'upstream_transport', Direction: 'upstream', Description: 'Category 4 - Upstream transportation and distribution' },
    { Category: 'waste', Direction: 'upstream', Description: 'Category 5 - Waste generated in operations' },
    { Category: 'business_travel', Direction: 'upstream', Description: 'Category 6 - Business travel' },
    { Category: 'employee_commuting', Direction: 'upstream', Description: 'Category 7 - Employee commuting' },
    { Category: 'upstream_leased', Direction: 'upstream', Description: 'Category 8 - Upstream leased assets' },
    { Category: 'downstream_transport', Direction: 'downstream', Description: 'Category 9 - Downstream transportation and distribution' },
    { Category: 'processing', Direction: 'downstream', Description: 'Category 10 - Processing of sold products' },
    { Category: 'use_of_products', Direction: 'downstream', Description: 'Category 11 - Use of sold products' },
    { Category: 'end_of_life', Direction: 'downstream', Description: 'Category 12 - End-of-life treatment of sold products' },
    { Category: 'downstream_leased', Direction: 'downstream', Description: 'Category 13 - Downstream leased assets' },
    { Category: 'franchises', Direction: 'downstream', Description: 'Category 14 - Franchises' },
    { Category: 'investments', Direction: 'downstream', Description: 'Category 15 - Investments' },
  ];

  const categoriesSheet = XLSX.utils.json_to_sheet(scope3Categories);
  categoriesSheet['!cols'] = [{ wch: 25 }, { wch: 15 }, { wch: 50 }];
  XLSX.utils.book_append_sheet(workbook, categoriesSheet, 'Scope 3 Categories');

  // Write to buffer
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="activity_import_template.xlsx"');
  res.send(buffer);
}

/** A finite number from a spreadsheet cell, or null when the cell is empty or not numeric. */
function parseOptionalNumber(raw: string | number | null | undefined): number | null {
  if (raw === undefined || raw === '') return null;
  const parsed = Number.parseFloat(String(raw));
  return Number.isFinite(parsed) ? parsed : null;
}

// Helper function to parse activity row from Excel
function parseActivityRow(row: any, rowNumber: number): any {
  const name = row['Name'] || row['name'];
  if (!name) {
    throw new Error(`Row ${rowNumber}: Name is required`);
  }

  const scope = (row['Scope'] || row['scope'] || '').toLowerCase().trim();
  if (!['scope1', 'scope2', 'scope3'].includes(scope)) {
    throw new Error(`Row ${rowNumber}: Invalid scope "${scope}". Must be scope1, scope2, or scope3`);
  }

  const quantity = Number.parseFloat(row['Quantity'] || row['quantity']);
  if (Number.isNaN(quantity) || quantity <= 0) {
    throw new Error(`Row ${rowNumber}: Quantity must be a positive number`);
  }

  const unit = row['Unit'] || row['unit'];
  if (!unit) {
    throw new Error(`Row ${rowNumber}: Unit is required`);
  }

  const activityType = row['Activity Type'] || row['activity_type'] || row['activityType'];
  if (!activityType) {
    throw new Error(`Row ${rowNumber}: Activity Type is required`);
  }

  const scope3Category = row['Scope 3 Category'] || row['scope3_category'] || row['scope3Category'];
  if (scope === 'scope3' && !scope3Category) {
    throw new Error(`Row ${rowNumber}: Scope 3 Category is required for Scope 3 activities`);
  }

  const pm25Raw = row['PM2.5 (kg)'] ?? row['pm25_kg'] ?? row['pm25Kg'];
  const pm10Raw = row['PM10 (kg)'] ?? row['pm10_kg'] ?? row['pm10Kg'];
  const parsedPm25 = parseOptionalNumber(pm25Raw);
  const parsedPm10 = parseOptionalNumber(pm10Raw);

  return {
    name,
    description: row['Description'] || row['description'] || null,
    scope,
    scope3Category: scope === 'scope3' ? scope3Category : null,
    activityType,
    quantity,
    unit,
    source: row['Source'] || row['source'] || null,
    tierLevel: (row['Tier Level'] || row['tier_level'] || row['tierLevel'] || 'tier1').toLowerCase(),
    tierDirection: (row['Tier Direction'] || row['tier_direction'] || row['tierDirection'] || 'both').toLowerCase(),
    dataSource: row['Data Source'] || row['data_source'] || row['dataSource'] || 'excel_import',
    dataQualityScore: row['Data Quality Score'] || row['data_quality_score'] || row['dataQualityScore'] || null,
    controlTechnology: (row['Control Technology'] || row['control_technology'] || row['controlTechnology'] || 'none').toLowerCase(),
    pm25Kg: parsedPm25,
    pm10Kg: parsedPm10,
  };
}

/**
 * Get files for a project (alias for getFiles for route compatibility)
 */
export async function getProjectFiles(req: Request, res: Response): Promise<void> {
  const { projectId } = (req.params as Record<string, string>);

  const result = await db.query(
    `SELECT f.*, u.name as uploaded_by_name
     FROM files f
     LEFT JOIN users u ON f.uploaded_by = u.id
     WHERE f.project_id = $1
     ORDER BY f.created_at DESC`,
    [projectId]
  );

  res.json({
    success: true,
    data: result.rows.map((row) => {
      const { parseStatus, parseError } = describeParseState(row);
      return {
        id: row.id,
        originalName: row.original_name,
        storedName: row.stored_name,
        mimeType: row.mime_type,
        size: Number(row.file_size),
        uploadedBy: row.uploaded_by_name,
        parseStatus,
        parseError,
        createdAt: row.created_at,
      };
    }),
  });
}

/**
 * Get single file info
 */
export async function getFile(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);

  const result = await db.query(
    `SELECT f.*, u.name as uploaded_by_name, p.name as project_name
     FROM files f
     LEFT JOIN users u ON f.uploaded_by = u.id
     LEFT JOIN projects p ON f.project_id = p.id
     WHERE f.id = $1`,
    [id]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('File not found');
  }

  const row = result.rows[0];

  res.json({
    success: true,
    data: {
      id: row.id,
      projectId: row.project_id,
      projectName: row.project_name,
      originalName: row.original_name,
      storedName: row.stored_name,
      mimeType: row.mime_type,
      size: Number(row.file_size),
      uploadedBy: row.uploaded_by_name,
      ...describeParseState(row),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  });
}

/**
 * Download file template
 */
export function downloadTemplate(req: Request, res: Response): void {
  const { format } = (req.params as Record<string, string>);

  const validFormats = ['xlsx', 'csv', 'json'];
  if (!validFormats.includes(format.toLowerCase())) {
    throw new BadRequestError(`Invalid format. Supported formats: ${validFormats.join(', ')}`);
  }

  // Create template based on format
  if (format.toLowerCase() === 'xlsx') {
    // Use existing getActivityTemplate logic
    const templateData = [
      {
        Name: 'Example: Natural Gas Combustion',
        Description: 'On-site natural gas boiler',
        Scope: 'scope1',
        'Scope 3 Category': '',
        'Activity Type': 'stationary_combustion',
        Quantity: 1000,
        Unit: 'm3',
        Source: 'Utility bills',
        'Tier Level': 'tier1',
        'Tier Direction': 'both',
        'Data Source': 'invoice',
        'Data Quality Score': 'high',
      },
    ];

    const workbook = XLSX.utils.book_new();
    const worksheet = XLSX.utils.json_to_sheet(templateData);
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Activities Template');

    const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="activity_template.xlsx"`);
    res.send(buffer);
  } else if (format.toLowerCase() === 'csv') {
    const csvContent = `Name,Description,Scope,Scope 3 Category,Activity Type,Quantity,Unit,Source,Tier Level,Tier Direction,Data Source,Data Quality Score
"Example: Natural Gas Combustion","On-site natural gas boiler",scope1,,stationary_combustion,1000,m3,"Utility bills",tier1,both,invoice,high
"Example: Grid Electricity","Purchased electricity",scope2,,purchased_electricity,50000,kWh,"Electricity provider",tier1,both,invoice,high`;

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="activity_template.csv"`);
    res.send(csvContent);
  } else {
    const jsonTemplate = {
      activities: [
        {
          name: 'Example: Natural Gas Combustion',
          description: 'On-site natural gas boiler',
          scope: 'scope1',
          scope3Category: null,
          activityType: 'stationary_combustion',
          quantity: 1000,
          unit: 'm3',
          source: 'Utility bills',
          tierLevel: 'tier1',
          tierDirection: 'both',
          dataSource: 'invoice',
          dataQualityScore: 'high',
        },
      ],
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="activity_template.json"`);
    res.json(jsonTemplate);
  }
}

/** Parsed contents of a spreadsheet (as row objects) or JSON file; other types yield null. */
function readParsedContent(filePath: string, ext: string): unknown {
  if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
    const workbook = XLSX.readFile(filePath);
    return XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]]);
  }
  if (ext === '.json') return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  return null;
}

/**
 * Re-parse file (if parsing failed initially)
 */
export async function reparseFile(req: Request, res: Response): Promise<void> {
  const { id } = (req.params as Record<string, string>);
  const userId = req.user!.id;

  // Get file info
  const fileResult = await db.query(
    `SELECT * FROM files WHERE id = $1`,
    [id]
  );

  if (fileResult.rows.length === 0) {
    throw new NotFoundError('File not found');
  }

  const file = fileResult.rows[0];
  const filePath = storedFilePath(file.project_id, file.stored_name);

  if (!fs.existsSync(filePath)) {
    throw new NotFoundError('File not found on disk');
  }

  try {
    const parsedData = readParsedContent(filePath, path.extname(file.original_name).toLowerCase());

    // Update file record with parsed data
    await db.query(
      `UPDATE files SET
         is_processed = TRUE,
         processed_at = NOW(),
         processing_result = $1,
         updated_at = NOW()
       WHERE id = $2`,
      [JSON.stringify({ rows: parsedData }), id]
    );

    await logAudit(userId, 'REPARSE', 'file', id, { status: 'success' }, file.project_id);

    res.json({
      success: true,
      message: 'File re-parsed successfully',
      data: {
        id: file.id,
        parseStatus: 'success',
        rowCount: Array.isArray(parsedData) ? parsedData.length : 1,
      },
    });
  } catch (error: any) {
    // Update file record with error
    await db.query(
      `UPDATE files SET
         is_processed = TRUE,
         processed_at = NOW(),
         processing_result = $1,
         updated_at = NOW()
       WHERE id = $2`,
      [JSON.stringify({ error: error.message }), id]
    );

    await logAudit(userId, 'REPARSE', 'file', id, { status: 'error', error: error.message }, file.project_id);

    throw new BadRequestError(`Failed to parse file: ${error.message}`);
  }
}
