import { Request, Response } from 'express';
import { BadRequestError, NotFoundError, UnauthorizedError } from '../middleware/errorHandler';
import { sendSuccess } from '../utils/response';
import {
  analyzeProjectData,
  analyzeTrends,
  chatWithAgent,
  generateNarrativeReport,
  getAgentStatus,
  invokeReadOnlyTool,
  READ_ONLY_TOOLS,
} from '../services/agentService';

function requireUserId(req: Request): string {
  const userId = req.user?.userId || req.user?.id;
  if (!userId) throw new UnauthorizedError();
  return userId;
}

export async function status(_req: Request, res: Response): Promise<void> {
  sendSuccess(res, await getAgentStatus());
}

export async function chat(req: Request, res: Response): Promise<void> {
  const userId = requireUserId(req);
  const { message, projectId, sessionId, history } = req.body;
  const result = await chatWithAgent({ userId, message, projectId, sessionId, history });
  sendSuccess(res, result);
}

export async function trends(req: Request, res: Response): Promise<void> {
  const userId = requireUserId(req);
  const { projectId, question } = req.body;
  const result = await analyzeTrends({ userId, projectId, question });
  sendSuccess(res, result);
}

export async function analyze(req: Request, res: Response): Promise<void> {
  const userId = requireUserId(req);
  const { projectId, question } = req.body;
  const result = await analyzeProjectData({ userId, projectId, question });
  sendSuccess(res, result);
}

export async function generateReport(req: Request, res: Response): Promise<void> {
  const userId = requireUserId(req);
  const { projectId, tone, language, wording, format } = req.body;
  const result = await generateNarrativeReport({ userId, projectId, tone, language, wording, format });
  sendSuccess(res, result);
}

export function listTools(_req: Request, res: Response): void {
  sendSuccess(res, { tools: READ_ONLY_TOOLS, mcp: 'read-only REST tool surface; full MCP transport remains TBD' });
}

export async function invokeTool(req: Request, res: Response): Promise<void> {
  const name = String(req.params.name || '');
  const projectId = String(req.body?.projectId || '');
  if (!projectId) throw new BadRequestError('projectId is required');
  const result = await invokeReadOnlyTool(name, projectId);
  if (!result) throw new NotFoundError('Unknown tool');
  sendSuccess(res, result);
}
