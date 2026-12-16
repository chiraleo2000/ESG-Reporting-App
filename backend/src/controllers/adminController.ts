import { Request, Response } from 'express';
import { buildPagination, sendCreated, sendSuccess } from '../utils/response';
import { logSecurityEvent } from '../services/auditService';
import * as admin from '../services/adminService';
import * as settings from '../services/settingsService';
import {
  auditQuerySchema,
  cacheClearSchema,
  idParamSchema,
  inviteUserSchema,
  llmTestSchema,
  parseOrThrow,
  sectionParamSchema,
  themePreferenceSchema,
  updateUserAccessSchema,
  userListQuerySchema,
} from '../middleware/adminValidation';

function audit(
  req: Request,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown>
): Promise<string> {
  return logSecurityEvent({
    userId: req.user?.id ?? null,
    action,
    entityType,
    entityId,
    details,
    ipAddress: req.ip,
    userAgent: req.get('user-agent') ?? undefined,
  });
}

// ---------------------------------------------------------------------------
// Overview / health / app info
// ---------------------------------------------------------------------------

export async function getOverview(_req: Request, res: Response): Promise<void> {
  const [health, security] = await Promise.all([admin.getSystemHealth(), admin.getSecurityOverview()]);
  sendSuccess(res, { app: admin.getAppInfo(), health, security });
}

export async function getHealth(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, await admin.getSystemHealth());
}

export function getAppInfo(_req: Request, res: Response): void {
  sendSuccess(res, admin.getAppInfo());
}

// ---------------------------------------------------------------------------
// Settings sections
// ---------------------------------------------------------------------------

export async function getAllSettings(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, await settings.getAllSections());
}

export async function getSettingsSection(req: Request, res: Response): Promise<void> {
  const { section } = parseOrThrow(sectionParamSchema, req.params);
  sendSuccess(res, await settings.getSection(section));
}

export async function updateSettingsSection(req: Request, res: Response): Promise<void> {
  const { section } = parseOrThrow(sectionParamSchema, req.params);
  const patch = parseOrThrow(settings.partialSectionSchema(section), req.body) as Record<string, unknown>;
  const result = await settings.updateSection(section, patch, req.user!.id);
  await audit(req, 'UPDATE', 'system_settings', section, { changed: result.changed });
  sendSuccess(res, result.settings, {
    message: result.changed.length > 0 ? 'Settings saved' : 'No changes to save',
    meta: { changed: result.changed },
  });
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

export async function getDatabase(_req: Request, res: Response): Promise<void> {
  const [status, options] = await Promise.all([admin.getDatabaseStatus(), settings.getSection('database')]);
  sendSuccess(res, { ...status, options });
}

export async function testDatabase(req: Request, res: Response): Promise<void> {
  const result = await admin.testDatabaseConnection();
  await audit(req, 'TEST', 'database_connection', null, { ok: result.ok, latencyMs: result.latencyMs });
  sendSuccess(res, result);
}

// ---------------------------------------------------------------------------
// LLM
// ---------------------------------------------------------------------------

export async function testLlm(req: Request, res: Response): Promise<void> {
  const input = parseOrThrow(llmTestSchema, req.body ?? {});
  const result = await admin.testLlmConnection(input);
  await audit(req, 'TEST', 'llm_connection', null, { provider: result.provider, ok: result.ok });
  sendSuccess(res, result);
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

export async function getCache(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, await admin.getCacheStats());
}

export async function clearCache(req: Request, res: Response): Promise<void> {
  const { scope } = parseOrThrow(cacheClearSchema, req.body);
  const result = await admin.clearCache(scope);
  await audit(req, 'DELETE', 'cache', scope, { deleted: result.deleted });
  sendSuccess(res, result, { message: `Cleared ${result.deleted} cached ${result.deleted === 1 ? 'entry' : 'entries'}` });
}

// ---------------------------------------------------------------------------
// Security + audit
// ---------------------------------------------------------------------------

export async function getSecurity(_req: Request, res: Response): Promise<void> {
  const [overview, editable] = await Promise.all([admin.getSecurityOverview(), settings.getSection('security')]);
  sendSuccess(res, { ...overview, settings: editable });
}

export async function listAudit(req: Request, res: Response): Promise<void> {
  const query = parseOrThrow(auditQuerySchema, req.query);
  const { rows, total } = await admin.listAuditLogs(query);
  sendSuccess(res, rows, { pagination: buildPagination(query.page, query.limit, total) });
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export async function listUsers(req: Request, res: Response): Promise<void> {
  const query = parseOrThrow(userListQuerySchema, req.query);
  const { rows, total } = await admin.listUsers(query);
  sendSuccess(res, rows, { pagination: buildPagination(query.page, query.limit, total) });
}

export async function inviteUser(req: Request, res: Response): Promise<void> {
  const input = parseOrThrow(inviteUserSchema, req.body);
  const { user, temporaryPassword } = await admin.inviteUser(input);
  await audit(req, 'CREATE', 'user', (user as { id: string }).id, { email: input.email, role: input.role, via: 'admin_invite' });
  sendCreated(
    res,
    { user, temporaryPassword },
    { message: 'User created. Share the temporary password securely; it is shown only once.' }
  );
}

export async function updateUser(req: Request, res: Response): Promise<void> {
  const { id } = parseOrThrow(idParamSchema, req.params);
  const patch = parseOrThrow(updateUserAccessSchema, req.body);
  const { user, changes } = await admin.updateUserAccess(req.user!.id, id, patch);
  if (Object.keys(changes).length > 0) {
    await audit(req, 'UPDATE', 'user', id, { changes, via: 'admin' });
  }
  sendSuccess(res, user, { message: Object.keys(changes).length > 0 ? 'User updated' : 'No changes' });
}

export async function resetUserPassword(req: Request, res: Response): Promise<void> {
  const { id } = parseOrThrow(idParamSchema, req.params);
  const { temporaryPassword } = await admin.resetUserPassword(id);
  await audit(req, 'UPDATE', 'user', id, { action: 'admin_password_reset' });
  sendSuccess(res, { temporaryPassword }, { message: 'Password reset. The temporary password is shown only once.' });
}

// ---------------------------------------------------------------------------
// Theme (any authenticated user: own preference; admins: organisation default via settings)
// ---------------------------------------------------------------------------

export async function getMyTheme(req: Request, res: Response): Promise<void> {
  sendSuccess(res, await settings.getEffectiveTheme(req.user!.id));
}

export async function updateMyTheme(req: Request, res: Response): Promise<void> {
  const patch = parseOrThrow(themePreferenceSchema, req.body);
  sendSuccess(res, await settings.setUserTheme(req.user!.id, patch), { message: 'Appearance saved' });
}

export async function resetMyTheme(req: Request, res: Response): Promise<void> {
  sendSuccess(res, await settings.resetUserTheme(req.user!.id), { message: 'Appearance reset to the organisation default' });
}
