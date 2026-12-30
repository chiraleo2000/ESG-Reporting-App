import { Router } from 'express';
import { authenticate, authorizeProjectMember } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import {
  validate,
  agentAnalyzeSchema,
  agentChatSchema,
  agentReportSchema,
  agentToolInvokeSchema,
  agentTrendsSchema,
} from '../middleware/validation';
import * as agentController from '../controllers/agentController';

const router = Router();

router.use(authenticate);

router.get('/status', asyncHandler(agentController.status));
router.get('/tools', asyncHandler(agentController.listTools));

router.post(
  '/chat',
  validate(agentChatSchema),
  (req, res, next) => {
    if (req.body?.projectId) {
      return authorizeProjectMember('viewer', 'projectId')(req, res, next);
    }
    next();
  },
  asyncHandler(agentController.chat)
);

router.post(
  '/trends',
  validate(agentTrendsSchema),
  authorizeProjectMember('viewer', 'projectId'),
  asyncHandler(agentController.trends)
);

router.post(
  '/analyze',
  validate(agentAnalyzeSchema),
  authorizeProjectMember('viewer', 'projectId'),
  asyncHandler(agentController.analyze)
);

router.post(
  '/reports/generate',
  validate(agentReportSchema),
  authorizeProjectMember('viewer', 'projectId'),
  asyncHandler(agentController.generateReport)
);

router.post(
  '/tools/:name',
  validate(agentToolInvokeSchema),
  authorizeProjectMember('viewer', 'projectId'),
  asyncHandler(agentController.invokeTool)
);

export default router;
