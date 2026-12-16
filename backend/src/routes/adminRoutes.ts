import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate, authorize } from '../middleware/auth';
import * as admin from '../controllers/adminController';

/**
 * Administration API — owner/admin only (JWT maps the legacy `admin` role to `owner`).
 * Mounted at /api/v1/admin.
 */
const router = Router();

router.use(authenticate);
router.use(authorize('owner'));

router.get('/overview', asyncHandler(admin.getOverview));
router.get('/health', asyncHandler(admin.getHealth));
router.get('/app-info', admin.getAppInfo);

// Settings sections: theme (org default), database, llm, cache, security
router.get('/settings', asyncHandler(admin.getAllSettings));
router.get('/settings/:section', asyncHandler(admin.getSettingsSection));
router.put('/settings/:section', asyncHandler(admin.updateSettingsSection));

router.get('/database', asyncHandler(admin.getDatabase));
router.post('/database/test', asyncHandler(admin.testDatabase));

router.post('/llm/test', asyncHandler(admin.testLlm));

router.get('/cache', asyncHandler(admin.getCache));
router.post('/cache/clear', asyncHandler(admin.clearCache));

router.get('/security', asyncHandler(admin.getSecurity));
router.get('/audit-logs', asyncHandler(admin.listAudit));

router.get('/users', asyncHandler(admin.listUsers));
router.post('/users', asyncHandler(admin.inviteUser));
router.patch('/users/:id', asyncHandler(admin.updateUser));
router.post('/users/:id/reset-password', asyncHandler(admin.resetUserPassword));

export default router;
