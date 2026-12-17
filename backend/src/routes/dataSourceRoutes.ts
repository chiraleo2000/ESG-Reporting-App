/**
 * Data Source Routes — authorized by project membership role
 */
import { NextFunction, Request, Response, Router } from 'express';
import { db } from '../config/database';
import {
  authenticate,
  authorizeProjectMember,
  requireMfaCompleted,
  roleAtLeast,
} from '../middleware/auth';
import { asyncHandler, ForbiddenError } from '../middleware/errorHandler';
import { validate, dataSourceFilterSchema } from '../middleware/validation';
import * as dataSourceController from '../controllers/dataSourceController';

const router = Router();

router.use(authenticate);

/**
 * The connection test makes the server open outbound connections to a caller-supplied host
 * (SSRF surface), so it is limited to users who can manage data sources: an editor or higher
 * role in at least one project (or a platform owner).
 */
const requireDataSourceManager = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.userId || req.user!.id;
    if (roleAtLeast(req.user!.role, 'owner')) return next();
    const row = await db.queryOne(
      `SELECT 1 FROM project_members
        WHERE user_id = $1 AND is_active = true AND role IN ('editor', 'director', 'owner', 'admin')
        LIMIT 1`,
      [userId]
    );
    if (!row) return next(new ForbiddenError('Insufficient permissions to test data source connections'));
    next();
  } catch (error) {
    next(error);
  }
};

router.post(
  '/test-connection',
  requireDataSourceManager,
  asyncHandler(dataSourceController.testConnection)
);

router.post(
  '/:projectId',
  authorizeProjectMember('editor', 'projectId'),
  requireMfaCompleted,
  asyncHandler(dataSourceController.createDataSource)
);

router.get(
  '/:projectId',
  authorizeProjectMember('viewer', 'projectId'),
  validate(dataSourceFilterSchema, 'query'),
  asyncHandler(dataSourceController.getDataSources)
);

router.get(
  '/:projectId/:id',
  authorizeProjectMember('viewer', 'projectId'),
  requireMfaCompleted,
  asyncHandler(dataSourceController.getDataSource)
);

router.put(
  '/:projectId/:id',
  authorizeProjectMember('editor', 'projectId'),
  requireMfaCompleted,
  asyncHandler(dataSourceController.updateDataSource)
);

router.delete(
  '/:projectId/:id',
  authorizeProjectMember('director', 'projectId'),
  requireMfaCompleted,
  asyncHandler(dataSourceController.deleteDataSource)
);

router.post(
  '/:projectId/:id/sync',
  authorizeProjectMember('editor', 'projectId'),
  asyncHandler(dataSourceController.triggerSync)
);

export default router;
