import { z } from 'zod';
import { ValidationError } from './errorHandler';
import { SETTINGS_SECTIONS, themeSchema } from '../services/settingsService';
import { ASSIGNABLE_ROLES, CACHE_SCOPES } from '../services/adminService';

/** Parse with a Zod schema and raise the standard 422 validation error on failure. */
export function parseOrThrow<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ValidationError(
      'Validation failed',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }
  return result.data;
}

export const sectionParamSchema = z.object({ section: z.enum(SETTINGS_SECTIONS) });

export const idParamSchema = z.object({ id: z.uuid('Invalid user id') });

export const themePreferenceSchema = themeSchema.partial().strict();

export const userListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  role: z.enum([...ASSIGNABLE_ROLES, 'admin']).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().max(100).optional(),
  entityType: z.string().trim().max(100).optional(),
  search: z.string().trim().max(100).optional(),
});

export const inviteUserSchema = z.object({
  email: z.string().trim().toLowerCase().max(255).regex(z.regexes.email, 'Enter a valid email address'),
  name: z.string().trim().min(1, 'Name is required').max(255),
  role: z.enum(ASSIGNABLE_ROLES),
  company: z.string().trim().max(255).optional(),
});

export const updateUserAccessSchema = z
  .object({
    role: z.enum(ASSIGNABLE_ROLES).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.role !== undefined || value.isActive !== undefined, {
    message: 'Provide a role or isActive',
  });

export const cacheClearSchema = z.object({
  scope: z.enum(['all', ...(Object.keys(CACHE_SCOPES) as [keyof typeof CACHE_SCOPES])]),
});

export const llmTestSchema = z
  .object({
    provider: z.enum(['none', 'openai', 'azure', 'ollama', 'custom']).optional(),
    baseUrl: z.string().max(500).optional(),
    apiKey: z.string().max(500).nullable().optional(),
  })
  .strict();

export { ACCENT_PRESETS } from '../services/settingsService';
