import { Router } from 'express';
import {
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
} from '../controllers/embeddingController';
import { authenticate as authMiddleware, authorize } from '../middleware/auth';
import { asyncHandler } from '../middleware/errorHandler';
import {
  validate as validateRequest,
  embeddingSearchSchema,
  storeDocumentSchema,
  similarActivitiesSchema,
  suggestEmissionFactorsSchema,
  embedActivitySchema,
  embedEmissionFactorSchema,
  storeConversationSchema,
} from '../middleware/validation';

const router = Router();

// All routes require authentication
router.use(authMiddleware);

// These endpoints operate across projects (unscoped semantic search, writes to arbitrary
// project/activity ids, conversation lookup by session id only). They are not used by the
// web app, so they are limited to platform owners to avoid cross-tenant data access (IDOR).
router.use(authorize('owner'));

/**
 * @route   POST /api/v1/embeddings/search
 * @desc    Semantic search across documents
 * @access  Private
 */
router.post('/search', validateRequest(embeddingSearchSchema), asyncHandler(searchDocuments));

/**
 * @route   POST /api/v1/embeddings/documents
 * @desc    Store a document with embedding
 * @access  Private
 */
router.post('/documents', validateRequest(storeDocumentSchema), asyncHandler(storeDocument));

/**
 * @route   POST /api/v1/embeddings/activities/similar
 * @desc    Find similar activities using semantic search
 * @access  Private
 */
router.post('/activities/similar', validateRequest(similarActivitiesSchema), asyncHandler(findSimilarActivities));

/**
 * @route   POST /api/v1/embeddings/emission-factors/suggest
 * @desc    Suggest emission factors based on activity description
 * @access  Private
 */
router.post('/emission-factors/suggest', validateRequest(suggestEmissionFactorsSchema), asyncHandler(suggestEmissionFactors));

/**
 * @route   POST /api/v1/embeddings/activities
 * @desc    Create/update activity embedding
 * @access  Private
 */
router.post('/activities', validateRequest(embedActivitySchema), asyncHandler(embedActivity));

/**
 * @route   POST /api/v1/embeddings/emission-factors
 * @desc    Create/update emission factor embedding
 * @access  Private
 */
router.post('/emission-factors', validateRequest(embedEmissionFactorSchema), asyncHandler(embedEmissionFactor));

/**
 * @route   POST /api/v1/embeddings/conversations
 * @desc    Store conversation message
 * @access  Private
 */
router.post('/conversations', validateRequest(storeConversationSchema), asyncHandler(storeConversation));

/**
 * @route   GET /api/v1/embeddings/conversations/:sessionId
 * @desc    Get conversation history for a session
 * @access  Private
 */
router.get('/conversations/:sessionId', asyncHandler(getConversationHistory));

/**
 * @route   GET /api/v1/embeddings/stats
 * @desc    Get embedding statistics
 * @access  Private
 */
router.get('/stats', asyncHandler(getEmbeddingStats));

/**
 * @route   POST /api/v1/embeddings/cache/cleanup
 * @desc    Cleanup expired cache entries
 * @access  Private (Admin / owner)
 */
router.post('/cache/cleanup', authorize('owner'), asyncHandler(cleanupCache));

export default router;
