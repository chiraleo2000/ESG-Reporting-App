import { NextFunction, Request, Response, Router } from 'express';
import { asyncHandler, NotFoundError, ForbiddenError } from '../middleware/errorHandler';
import { db } from '../config/database';
import {
  authenticate,
  authorizeSignature,
  authorizeProjectMember,
  authorizeEntityProjectMember,
  getProjectMembership,
  roleAtLeast,
  type ProjectRole,
} from '../middleware/auth';
import { validate, signReportSchema } from '../middleware/validation';
import * as signatureController from '../controllers/signatureController';

const router = Router();

// All routes require authentication
router.use(authenticate);

/**
 * Expose the report id from the request body as a route param so the entity-based project
 * membership check (which reads req.params) can protect body-addressed endpoints.
 */
const reportIdFromBody = (req: Request, _res: Response, next: NextFunction) => {
  const reportId = typeof req.body?.reportId === 'string' ? req.body.reportId : '';
  (req.params as Record<string, string>).reportId = reportId;
  next();
};

/**
 * Authorize via the project of the report a signature belongs to (`/:id` is a signature id,
 * which `authorizeEntityProjectMember` cannot resolve because signatures have no project_id).
 */
const authorizeSignatureProject =
  (minRole: ProjectRole) => async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const row = await db.queryOne<{ project_id: string }>(
        `SELECT r.project_id FROM signatures s JOIN reports r ON s.report_id = r.id WHERE s.id = $1`,
        [(req.params as Record<string, string>).id]
      );
      if (!row) return next(new NotFoundError('Signature not found'));
      const membership = await getProjectMembership(row.project_id, req.user!.userId || req.user!.id);
      if (!membership || !roleAtLeast(membership.role, minRole)) {
        return next(new ForbiddenError('Not authorized to access this signature'));
      }
      req.projectRole = membership.role;
      req.projectId = row.project_id;
      next();
    } catch (error) {
      next(error);
    }
  };

// Sign a report (requires signature authorization AND membership of the report's project)
router.post(
  '/sign',
  authorizeSignature,
  validate(signReportSchema),
  reportIdFromBody,
  authorizeEntityProjectMember('reports', 'reportId', 'auditor'),
  asyncHandler(signatureController.signReport)
);

// Verify a signature on a report
router.get(
  '/:reportId/verify',
  authorizeEntityProjectMember('reports', 'reportId', 'viewer'),
  asyncHandler(signatureController.verifySignature)
);

// Get signatures for a project
router.get(
  '/project/:projectId',
  authorizeProjectMember('viewer', 'projectId'),
  asyncHandler(signatureController.getProjectSignatures)
);

// Get signature details
router.get(
  '/:id',
  authorizeSignatureProject('viewer'),
  asyncHandler(signatureController.getSignature)
);

// Revoke a signature (if needed)
router.delete(
  '/:id',
  authorizeSignature,
  authorizeSignatureProject('auditor'),
  asyncHandler(signatureController.revokeSignature)
);

export default router;
