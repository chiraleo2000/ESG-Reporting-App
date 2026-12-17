import { NextFunction, Request, Response, Router } from 'express';
import { db } from '../config/database';
import { redisClient as redis } from '../config/redis';
import { asyncHandler, ForbiddenError, NotFoundError } from '../middleware/errorHandler';
import {
  authenticate,
  authorizeProjectMember,
  authorizeEntityProjectMember,
  requireMfaCompleted,
  getProjectMembership,
  roleAtLeast,
} from '../middleware/auth';
import { validate, batchReportSchema, paginationSchema } from '../middleware/validation';
import * as reportController from '../controllers/reportController';

const router = Router();

router.use(authenticate);

router.post(
  '/generate',
  authorizeProjectMember('editor', 'projectId'),
  asyncHandler(reportController.generateReport)
);

/**
 * Batches are addressed by id only; resolve the owning project (Redis status first, then the
 * generated reports) and require project membership so batch ids cannot be used cross-tenant.
 */
const authorizeBatchProject = async (req: Request, _res: Response, next: NextFunction) => {
  try {
    const batchId = (req.params as Record<string, string>).batchId;
    let projectId: string | undefined;
    const cached = await redis.get(`batch:${batchId}`);
    if (cached) {
      try {
        projectId = JSON.parse(cached).projectId;
      } catch {
        projectId = undefined;
      }
    }
    projectId ??= (
      await db.queryOne<{ project_id: string }>('SELECT project_id FROM reports WHERE batch_id = $1 LIMIT 1', [batchId])
    )?.project_id;
    if (!projectId) return next(new NotFoundError('Batch not found'));

    const membership = await getProjectMembership(projectId, req.user!.userId || req.user!.id);
    if (!membership || !roleAtLeast(membership.role, 'viewer')) {
      return next(new ForbiddenError('Not authorized to access this batch'));
    }
    req.projectRole = membership.role;
    req.projectId = projectId;
    next();
  } catch (error) {
    next(error);
  }
};

router.post(
  '/batch-generate',
  validate(batchReportSchema),
  authorizeProjectMember('editor', 'projectId'),
  asyncHandler(reportController.batchGenerateReports)
);

router.get(
  '/batch/:batchId/status',
  authorizeBatchProject,
  asyncHandler(reportController.getBatchStatus)
);

router.get(
  '/batch/:batchId/manifest',
  authorizeBatchProject,
  asyncHandler(reportController.getBatchManifest)
);

router.get(
  '/project/:projectId',
  authorizeProjectMember('viewer', 'projectId'),
  validate(paginationSchema, 'query'),
  asyncHandler(reportController.getProjectReports)
);

router.get(
  '/:id',
  authorizeEntityProjectMember('reports', 'id', 'viewer'),
  asyncHandler(reportController.getReport)
);

router.get(
  '/:id/download',
  authorizeEntityProjectMember('reports', 'id', 'viewer'),
  requireMfaCompleted,
  asyncHandler(reportController.downloadReport)
);

router.delete(
  '/:id',
  authorizeEntityProjectMember('reports', 'id', 'editor'),
  asyncHandler(reportController.deleteReport)
);

export default router;
