import { Router } from 'express';
import { asyncHandler } from '../middleware/errorHandler';
import { authenticate, authorizeProjectMember } from '../middleware/auth';
import * as particulateController from '../controllers/particulateController';

const router = Router();

router.use(authenticate);

router.get('/standards', asyncHandler(particulateController.getParticulateStandards));
router.post('/estimate', asyncHandler(particulateController.estimateParticulates));

router.get(
  '/project/:projectId/summary',
  authorizeProjectMember('viewer', 'projectId'),
  asyncHandler(particulateController.getProjectParticulateSummary)
);

router.post(
  '/project/:projectId/calculate-all',
  authorizeProjectMember('editor', 'projectId'),
  asyncHandler(particulateController.calculateProjectParticulates)
);

router.get(
  '/project/:projectId/measurements',
  authorizeProjectMember('viewer', 'projectId'),
  asyncHandler(particulateController.listMeasurements)
);

router.post(
  '/project/:projectId/measurements',
  authorizeProjectMember('editor', 'projectId'),
  asyncHandler(particulateController.createMeasurement)
);

router.post(
  '/project/:projectId/measurements/import',
  authorizeProjectMember('editor', 'projectId'),
  asyncHandler(particulateController.importMeasurements)
);

router.delete(
  '/project/:projectId/measurements/:measurementId',
  authorizeProjectMember('editor', 'projectId'),
  asyncHandler(particulateController.deleteMeasurement)
);

export default router;
