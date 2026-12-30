import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { ValidationError } from './errorHandler';
import { checkPasswordPolicy } from '../config/runtimeSettings';

/**
 * Validation middleware factory
 * Creates middleware that validates request body, params, or query against a Zod schema
 */
export const validate = (
  schema: z.ZodType,
  source: 'body' | 'params' | 'query' = 'body'
) => {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = req[source];
      const result = schema.safeParse(data);

      if (!result.success) {
        const errors = result.error.issues.map((err) => ({
          field: err.path.join('.'),
          message: err.message,
        }));
        throw new ValidationError('Validation failed', errors);
      }

      // Express 5 defines req.query as a getter with no setter. Assignment throws,
      // and the getter re-parses the URL on every read, so mutating the object
      // it returns is discarded. Handlers therefore keep string query values and
      // apply their own defaults (`page = 1`, `limit = 20` or `50`) via Number().
      if (source === 'body') {
        req.body = result.data;
      } else if (source === 'params') {
        Object.assign(req.params, result.data);
      }
      next();
    } catch (error) {
      next(error);
    }
  };
};

// ============================================================================
// COMMON VALIDATION SCHEMAS
// ============================================================================

// Pagination schema
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

// UUID validation
export const uuidSchema = z.uuid('Invalid UUID format');

// Date validation
export const dateSchema = z.string().refine((val) => !Number.isNaN(Date.parse(val)), {
  message: 'Invalid date format',
});

// Year validation (1990 to current year + 10)
export const yearSchema = z.coerce
  .number()
  .int()
  .min(1990, 'Year must be 1990 or later')
  .max(new Date().getFullYear() + 10, 'Year too far in the future');

// Country code validation (ISO 3166-1 alpha-2)
export const countryCodeSchema = z
  .string()
  .length(2)
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Invalid country code');

// Email validation
export const emailSchema = z.email('Invalid email format');

// ============================================================================
// PROJECT VALIDATION SCHEMAS
// ============================================================================

const reportingStandardEnum = z.enum([
  'eu_cbam', 'uk_cbam', 'china_carbon_market', 'k_esg', 'maff_esg', 'thai_esg'
]);

// Base fields carry NO defaults: Zod applies defaults even inside `.partial()`,
// which would silently overwrite stored values on a partial update.
const projectBaseSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(1000).optional().nullable(),
  company: z.string().max(255).optional().nullable(),
  industry: z.string().max(100).optional().nullable(),
  country: z.string().max(100).optional().nullable(),
  region: z.string().max(100).optional().nullable(),
  reportingStandards: z.array(reportingStandardEnum),
  baselineYear: yearSchema,
  reportingYear: yearSchema,
  settings: z.record(z.string(), z.any()).optional(),
});

export const createProjectSchema = projectBaseSchema
  .extend({ reportingStandards: z.array(reportingStandardEnum).default([]) })
  .refine((data) => data.baselineYear <= data.reportingYear, {
    message: 'Baseline year must be less than or equal to reporting year',
    path: ['baselineYear'],
  });

export const updateProjectSchema = projectBaseSchema.partial();

// ============================================================================
// ACTIVITY VALIDATION SCHEMAS
// ============================================================================

export const createActivitySchema = z.object({
  projectId: uuidSchema.optional(), // Optional when in URL params
  name: z.string().min(1).max(255),
  description: z.string().max(1000).optional().nullable(),
  scope: z.enum(['scope1', 'scope2', 'scope3']),
  scope3Category: z.string().max(100).optional().nullable(),
  activityType: z.string().min(1).max(100),
  quantity: z.coerce.number().positive(),
  unit: z.string().min(1).max(50),
  source: z.string().max(255).optional().nullable(),
  tierLevel: z.enum(['tier1', 'tier2', 'tier3']).default('tier1'),
  tierDirection: z.enum(['upstream', 'downstream', 'both']).default('both'),
  dataSource: z.string().max(255).optional().nullable(),
  dataQualityScore: z.coerce.number().min(1).max(5).optional().nullable(),
  controlTechnology: z.string().max(50).optional().nullable(),
  pm25Kg: z.coerce.number().nonnegative().optional().nullable(),
  pm10Kg: z.coerce.number().nonnegative().optional().nullable(),
  pmEstimationMethod: z.string().max(50).optional().nullable(),
  metadata: z.record(z.string(), z.any()).optional().nullable(),
});

export const updateActivitySchema = createActivitySchema.partial().omit({ projectId: true });

export const activityFilterSchema = z.object({
  scope: z.enum(['scope1', 'scope2', 'scope3']).optional(),
  status: z.enum(['pending', 'calculated', 'error']).optional(),
  search: z.string().optional(),
  category: z.string().optional(),
  tier: z.enum(['tier1', 'tier2', 'tier3']).optional(),
  direction: z.enum(['upstream', 'downstream', 'both']).optional(),
});

// ============================================================================
// CALCULATION VALIDATION SCHEMAS
// ============================================================================

export const calculateCFPSchema = z.object({
  projectId: uuidSchema,
  productId: z.string().optional(),
  productionQuantity: z.coerce.number().positive().optional(),
  productionUnit: z.string().optional(),
});

export const calculateCFOSchema = z.object({
  projectId: uuidSchema,
  organizationId: z.string().optional(),
});

export const calculatePrecursorsSchema = z.object({
  projectId: uuidSchema,
  goods: z.array(z.object({
    material: z.enum(['cement', 'iron_steel', 'aluminium', 'fertilizers', 'hydrogen', 'electricity']),
    productionRoute: z.string(),
    quantity: z.coerce.number().positive(),
  })).min(1),
});

// ============================================================================
// REPORT VALIDATION SCHEMAS
// ============================================================================

export const batchReportSchema = z.object({
  projectId: uuidSchema,
  // Same standards a project can use (case-insensitive, so legacy upper-case ids keep working).
  standards: z.array(
    z.preprocess((value) => (typeof value === 'string' ? value.toLowerCase() : value), reportingStandardEnum)
  ).min(1),
  formats: z.array(z.enum(['pdf', 'xlsx'])).min(1),
  includeAuditTrail: z.boolean().default(false),
  signatureRequired: z.boolean().default(false),
});

// ============================================================================
// EMISSION FACTOR VALIDATION SCHEMAS
// ============================================================================

export const serpAPILookupSchema = z.object({
  material: z.string().min(1),
  category: z.string().min(1),
  tier: z.enum(['tier1', 'tier2', 'tier2_plus']).optional(),
  region: z.string().optional(),
  country: countryCodeSchema.optional(),
});

export const gridEFOverrideSchema = z.object({
  projectId: uuidSchema,
  country: countryCodeSchema,
  factor: z.coerce.number().positive().max(10),
  year: yearSchema.optional(),
  source: z.string().max(255).optional(),
  justification: z.string().max(2000).optional(),
  renewablePercentage: z.coerce.number().min(0).max(100).optional(),
  fossilPercentage: z.coerce.number().min(0).max(100).optional(),
  nuclearPercentage: z.coerce.number().min(0).max(100).optional(),
}).refine((data) => {
  if (data.renewablePercentage !== undefined && 
      data.fossilPercentage !== undefined && 
      data.nuclearPercentage !== undefined) {
    const total = data.renewablePercentage + data.fossilPercentage + data.nuclearPercentage;
    return Math.abs(total - 100) < 0.01; // Allow small floating point error
  }
  return true;
}, {
  message: 'Renewable, fossil, and nuclear percentages must sum to 100',
});

export const precursorFactorOverrideSchema = z.object({
  projectId: uuidSchema,
  materialType: z.enum(['cement', 'iron_steel', 'aluminium', 'fertilizers', 'hydrogen', 'electricity']),
  productionRoute: z.string().min(1),
  factor: z.coerce.number().positive().max(100),
  year: yearSchema.optional(),
  source: z.string().max(255).optional(),
  justification: z.string().max(2000).optional(),
});

// ============================================================================
// SIGNATURE VALIDATION SCHEMAS
// ============================================================================

export const signReportSchema = z.object({
  reportId: uuidSchema,
  signerName: z.string().min(1).max(255),
  signerTitle: z.string().min(1).max(255),
  signerOrganization: z.string().min(1).max(255),
});

// ============================================================================
// AUTH VALIDATION SCHEMAS
// ============================================================================

/**
 * Password policy. Rules come from the administrator-managed policy
 * (Settings > Administration > Security); the defaults are min 10 chars,
 * upper, lower, digit and special character.
 */
export const passwordPolicySchema = z
  .string()
  .max(100)
  .superRefine((value, ctx) => {
    for (const message of checkPasswordPolicy(value)) {
      ctx.addIssue({ code: 'custom', message });
    }
  });

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordPolicySchema,
  name: z.string().min(1).max(255),
  company: z.string().max(255).optional(),
  // Client-supplied role is ignored server-side; kept optional for backwards-compat clients
  role: z.enum(['owner', 'director', 'auditor', 'editor', 'viewer', 'operator']).optional(),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
});

export const mfaVerifySchema = z.object({
  mfaToken: z.string().min(1),
  code: z.string().min(6).max(12),
});

export const mfaConfirmSchema = z.object({
  code: z.string().length(6),
});

export const mfaDisableSchema = z.object({
  password: z.string().min(1),
  code: z.string().min(6).max(12),
});

export const projectMemberSchema = z.object({
  email: emailSchema,
  role: z.enum(['director', 'auditor', 'editor', 'viewer']).default('viewer'),
});

export const updateProjectMemberSchema = z.object({
  role: z.enum(['director', 'auditor', 'editor', 'viewer']),
});

export const dataSourceFilterSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  type: z.enum(['rest_api', 'ssh_sftp', 'file_upload']).optional(),
  enabled: z.coerce.boolean().optional(),
  search: z.string().optional(),
  status: z.enum(['pending', 'success', 'error', 'running']).optional(),
});

// ============================================================================
// EMBEDDING VALIDATION SCHEMAS
// ============================================================================

const requiredText = (label: string) => z.string({ error: `${label} is required` }).min(1, `${label} is required`);

export const embeddingSearchSchema = z.object({
  query: requiredText('Query'),
  threshold: z.coerce.number().min(0).max(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  projectId: z.string().optional(),
  sourceType: z.string().optional(),
});

export const storeDocumentSchema = z.object({
  projectId: z.string().optional(),
  sourceType: requiredText('Source type'),
  sourceId: z.string().optional(),
  sourceUrl: z.string().optional(),
  title: z.string().optional(),
  content: requiredText('Content'),
  metadata: z.record(z.string(), z.any()).optional(),
  tags: z.array(z.string()).optional(),
  language: z.string().optional(),
});

export const similarActivitiesSchema = z.object({
  query: requiredText('Query'),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const suggestEmissionFactorsSchema = z.object({
  description: requiredText('Description'),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const embedActivitySchema = z.object({
  activityId: requiredText('Activity ID'),
  searchableContent: requiredText('Searchable content'),
});

export const embedEmissionFactorSchema = z.object({
  emissionFactorId: requiredText('Emission factor ID'),
  searchableContent: requiredText('Searchable content'),
});

export const storeConversationSchema = z.object({
  sessionId: requiredText('Session ID'),
  role: requiredText('Role'),
  content: requiredText('Content'),
  projectId: z.string().optional(),
  modelName: z.string().optional(),
  modelProvider: z.string().optional(),
  promptTokens: z.coerce.number().int().nonnegative().optional(),
  completionTokens: z.coerce.number().int().nonnegative().optional(),
  responseTimeMs: z.coerce.number().int().nonnegative().optional(),
});

const agentHistoryTurn = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string().min(1).max(8000),
});

/** Seed data uses UUID-shaped ids that are not RFC version/variant compliant. */
const projectIdSchema = z
  .string()
  .regex(
    /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
    'Invalid project ID'
  );

export const agentChatSchema = z.object({
  message: z.string().trim().min(1).max(8000),
  projectId: projectIdSchema.optional(),
  sessionId: uuidSchema.optional(),
  history: z.array(agentHistoryTurn).max(20).optional(),
});

export const agentTrendsSchema = z.object({
  projectId: projectIdSchema,
  question: z.string().max(4000).optional(),
});

export const agentAnalyzeSchema = z.object({
  projectId: projectIdSchema,
  question: z.string().max(4000).optional(),
});

export const agentReportSchema = z.object({
  projectId: projectIdSchema,
  tone: z.enum(['executive', 'auditor', 'operations', 'technical']).optional(),
  language: z.string().max(80).optional(),
  wording: z.string().max(2000).optional(),
  format: z.enum(['markdown', 'text', 'json', 'csv', 'pdf', 'excel']).optional(),
});

export const agentToolInvokeSchema = z.object({
  projectId: projectIdSchema,
});
