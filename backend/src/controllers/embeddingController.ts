import { Request, Response } from 'express';
import { EmbeddingService } from '../services/embeddingService';
import { pool } from '../config/database';
import { UnauthorizedError } from '../middleware/errorHandler';
import { sendCreated, sendSuccess } from '../utils/response';

// Request bodies are validated by the schemas in middleware/validation.ts
// (wired up in routes/embeddingRoutes.ts); controllers throw on failure and
// rely on asyncHandler + the central error handler for the error envelope.

// Initialize embedding service
const embeddingService = new EmbeddingService(pool, {
  openaiApiKey: process.env.OPENAI_API_KEY,
  azureEndpoint: process.env.AZURE_OPENAI_ENDPOINT,
  azureApiKey: process.env.AZURE_OPENAI_API_KEY,
  defaultModel: process.env.EMBEDDING_MODEL || 'openai-ada-002',
});

// Initialize on first request
let initialized = false;

const ensureInitialized = async () => {
  if (!initialized) {
    await embeddingService.initialize();
    initialized = true;
  }
};

/**
 * Search documents using semantic similarity
 */
export const searchDocuments = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const { query, threshold, limit, projectId, sourceType } = req.body;

  const results = await embeddingService.searchDocuments(query, {
    threshold: threshold || 0.7,
    limit: limit || 10,
    projectId,
    sourceType,
  });

  sendSuccess(res, { query, results, count: results.length });
};

/**
 * Store a document with embedding
 */
export const storeDocument = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const { projectId, sourceType, sourceId, sourceUrl, title, content, metadata, tags, language } = req.body;

  const documentId = await embeddingService.storeDocument({
    projectId,
    sourceType,
    sourceId,
    sourceUrl,
    title,
    content,
    metadata,
    tags,
    language,
  });

  sendCreated(res, { id: documentId }, { message: 'Document stored and embedded successfully' });
};

/**
 * Find similar activities
 */
export const findSimilarActivities = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const { query, limit } = req.body;

  const results = await embeddingService.findSimilarActivities(query, limit || 5);

  sendSuccess(res, { query, results, count: results.length });
};

/**
 * Suggest emission factors based on description
 */
export const suggestEmissionFactors = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const { description, limit } = req.body;

  const suggestions = await embeddingService.suggestEmissionFactors(description, limit || 5);

  sendSuccess(res, { description, suggestions, count: suggestions.length });
};

/**
 * Store activity embedding
 */
export const embedActivity = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const { activityId, searchableContent } = req.body;

  await embeddingService.storeActivityEmbedding(activityId, searchableContent);

  sendSuccess(res, undefined, { message: 'Activity embedded successfully' });
};

/**
 * Store emission factor embedding
 */
export const embedEmissionFactor = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const { emissionFactorId, searchableContent } = req.body;

  await embeddingService.storeEmissionFactorEmbedding(emissionFactorId, searchableContent);

  sendSuccess(res, undefined, { message: 'Emission factor embedded successfully' });
};

/**
 * Store conversation message
 */
export const storeConversation = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const { sessionId, role, content, projectId, modelName, modelProvider, promptTokens, completionTokens, responseTimeMs } = req.body;
  const userId = req.user?.id;

  if (!userId) {
    throw new UnauthorizedError('User authentication required');
  }

  const conversationId = await embeddingService.storeConversation(
    userId,
    sessionId,
    role,
    content,
    { projectId, modelName, modelProvider, promptTokens, completionTokens, responseTimeMs }
  );

  sendCreated(res, { id: conversationId });
};

/**
 * Get conversation history
 */
export const getConversationHistory = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const { sessionId } = req.params as Record<string, string>;
  const limit = Number.parseInt(req.query.limit as string, 10) || 50;

  const history = await embeddingService.getConversationHistory(sessionId, limit);

  sendSuccess(res, { sessionId, messages: history, count: history.length });
};

/**
 * Get embedding statistics
 */
export const getEmbeddingStats = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const stats = await embeddingService.getStats();

  sendSuccess(res, stats);
};

/**
 * Cleanup expired cache
 */
export const cleanupCache = async (req: Request, res: Response): Promise<void> => {
  await ensureInitialized();

  const deletedCount = await embeddingService.cleanupCache();

  sendSuccess(res, { deletedCount }, { message: `Cleaned up ${deletedCount} expired cache entries` });
};

export default {
  searchDocuments,
  storeDocument,
  findSimilarActivities,
  suggestEmissionFactors,
  embedActivity,
  embedEmissionFactor,
  storeConversation,
  getConversationHistory,
  getEmbeddingStats,
  cleanupCache,
};
