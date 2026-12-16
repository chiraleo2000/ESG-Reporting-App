import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate } from '../middleware/auth';
import * as admin from '../controllers/adminController';

/**
 * Per-user settings (any authenticated user). Mounted at /api/v1/settings.
 * Organisation-wide settings live under /api/v1/admin/settings (owner/admin only).
 */
const router = Router();

router.use(authenticate);

router.get('/theme', asyncHandler(admin.getMyTheme));
router.put('/theme', asyncHandler(admin.updateMyTheme));
router.delete('/theme', asyncHandler(admin.resetMyTheme));

export default router;
