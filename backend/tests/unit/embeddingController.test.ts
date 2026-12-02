/**
 * EmbeddingController Unit Tests
 * Covers: searchDocuments, storeDocument, findSimilarActivities,
 * suggestEmissionFactors, embedActivity, embedEmissionFactor,
 * storeConversation, getConversationHistory, getEmbeddingStats, cleanupCache
 *
 * Request-body validation lives in middleware/validation.ts (see the schema
 * tests at the bottom); controllers throw and let the central error handler
 * build the error envelope.
 */

// Mock the database pool
jest.mock('../../src/config/database', () => ({
  pool: { query: jest.fn(), connect: jest.fn() },
  db: { query: jest.fn() },
}));

// Mock EmbeddingService
const mockEmbeddingService = {
  initialize: jest.fn().mockResolvedValue(undefined),
  searchDocuments: jest.fn().mockResolvedValue([{ id: 'doc-1', content: 'test', score: 0.9 }]),
  storeDocument: jest.fn().mockResolvedValue('doc-1'),
  findSimilarActivities: jest.fn().mockResolvedValue([{ id: 'act-1', score: 0.85 }]),
  suggestEmissionFactors: jest.fn().mockResolvedValue([{ id: 'ef-1', score: 0.92 }]),
  storeActivityEmbedding: jest.fn().mockResolvedValue(undefined),
  storeEmissionFactorEmbedding: jest.fn().mockResolvedValue(undefined),
  storeConversation: jest.fn().mockResolvedValue('conv-1'),
  getConversationHistory: jest.fn().mockResolvedValue([{ role: 'user', content: 'test' }]),
  getStats: jest.fn().mockResolvedValue({ totalDocuments: 10, totalEmbeddings: 50 }),
  cleanupCache: jest.fn().mockResolvedValue(5),
};

jest.mock('../../src/services/embeddingService', () => ({
  EmbeddingService: jest.fn().mockImplementation(() => mockEmbeddingService),
}));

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
} from '../../src/controllers/embeddingController';
import { UnauthorizedError } from '../../src/middleware/errorHandler';
import {
  embeddingSearchSchema,
  storeDocumentSchema,
  similarActivitiesSchema,
  suggestEmissionFactorsSchema,
  embedActivitySchema,
  embedEmissionFactorSchema,
  storeConversationSchema,
} from '../../src/middleware/validation';

function mockRequest(overrides: any = {}): any {
  return {
    params: {},
    query: {},
    body: {},
    user: { id: 'user-1' },
    ...overrides,
  };
}

function mockResponse(): any {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('Embedding Controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ==========================================================================
  // searchDocuments
  // ==========================================================================
  describe('searchDocuments', () => {
    it('should search documents by query', async () => {
      const req = mockRequest({ body: { query: 'emission factors for steel' } });
      const res = mockResponse();

      await searchDocuments(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        data: expect.objectContaining({
          query: 'emission factors for steel',
          count: 1,
        }),
      });
    });

    it('should apply default threshold and limit', async () => {
      const req = mockRequest({ body: { query: 'steel' } });

      await searchDocuments(req, mockResponse());

      expect(mockEmbeddingService.searchDocuments).toHaveBeenCalledWith('steel', expect.objectContaining({
        threshold: 0.7,
        limit: 10,
      }));
    });

    it('should propagate service errors to the central error handler', async () => {
      mockEmbeddingService.searchDocuments.mockRejectedValueOnce(new Error('Search error'));
      const req = mockRequest({ body: { query: 'test' } });

      await expect(searchDocuments(req, mockResponse())).rejects.toThrow('Search error');
    });
  });

  // ==========================================================================
  // storeDocument
  // ==========================================================================
  describe('storeDocument', () => {
    it('should store a document and answer 201 with the common envelope', async () => {
      const req = mockRequest({
        body: { content: 'Test content', sourceType: 'report', title: 'Test Doc' },
      });
      const res = mockResponse();

      await storeDocument(req, res);

      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        data: { id: 'doc-1' },
        message: 'Document stored and embedded successfully',
      });
    });
  });

  // ==========================================================================
  // findSimilarActivities
  // ==========================================================================
  describe('findSimilarActivities', () => {
    it('should find similar activities', async () => {
      const req = mockRequest({ body: { query: 'diesel combustion', limit: 5 } });
      const res = mockResponse();

      await findSimilarActivities(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.objectContaining({ count: 1 }),
      }));
    });
  });

  // ==========================================================================
  // suggestEmissionFactors
  // ==========================================================================
  describe('suggestEmissionFactors', () => {
    it('should suggest emission factors', async () => {
      const req = mockRequest({ body: { description: 'natural gas heating', limit: 3 } });
      const res = mockResponse();

      await suggestEmissionFactors(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.objectContaining({ count: 1 }),
      }));
    });
  });

  // ==========================================================================
  // embedActivity
  // ==========================================================================
  describe('embedActivity', () => {
    it('should embed an activity', async () => {
      const req = mockRequest({ body: { activityId: 'a-1', searchableContent: 'diesel gen' } });
      const res = mockResponse();

      await embedActivity(req, res);

      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: 'Activity embedded successfully',
      });
    });
  });

  // ==========================================================================
  // embedEmissionFactor
  // ==========================================================================
  describe('embedEmissionFactor', () => {
    it('should embed an emission factor', async () => {
      const req = mockRequest({ body: { emissionFactorId: 'ef-1', searchableContent: 'diesel 2.68' } });
      const res = mockResponse();

      await embedEmissionFactor(req, res);

      expect(res.json).toHaveBeenCalledWith({
        success: true,
        message: 'Emission factor embedded successfully',
      });
    });
  });

  // ==========================================================================
  // storeConversation
  // ==========================================================================
  describe('storeConversation', () => {
    it('should store a conversation message', async () => {
      const req = mockRequest({
        body: { sessionId: 's-1', role: 'user', content: 'Hello' },
        user: { id: 'user-1' },
      });
      const res = mockResponse();

      await storeConversation(req, res);

      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({ success: true, data: { id: 'conv-1' } });
    });

    it('should throw UnauthorizedError when user not authenticated', async () => {
      const req = mockRequest({ body: { sessionId: 's-1', role: 'user', content: 'Hello' }, user: undefined });

      await expect(storeConversation(req, mockResponse())).rejects.toBeInstanceOf(UnauthorizedError);
    });
  });

  // ==========================================================================
  // getConversationHistory
  // ==========================================================================
  describe('getConversationHistory', () => {
    it('should return conversation history', async () => {
      const req = mockRequest({ params: { sessionId: 's-1' }, query: { limit: '20' } });
      const res = mockResponse();

      await getConversationHistory(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.objectContaining({ sessionId: 's-1', count: 1 }),
      }));
    });
  });

  // ==========================================================================
  // getEmbeddingStats
  // ==========================================================================
  describe('getEmbeddingStats', () => {
    it('should return embedding statistics', async () => {
      const res = mockResponse();

      await getEmbeddingStats(mockRequest(), res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.objectContaining({ totalDocuments: 10 }),
      }));
    });
  });

  // ==========================================================================
  // cleanupCache
  // ==========================================================================
  describe('cleanupCache', () => {
    it('should cleanup expired cache entries', async () => {
      const res = mockResponse();

      await cleanupCache(mockRequest(), res);

      expect(res.json).toHaveBeenCalledWith({
        success: true,
        data: { deletedCount: 5 },
        message: 'Cleaned up 5 expired cache entries',
      });
    });
  });
});

// ============================================================================
// Request validation (applied by routes/embeddingRoutes.ts)
// ============================================================================
describe('Embedding request schemas', () => {
  it.each([
    ['search', embeddingSearchSchema, {}],
    ['store document (no content)', storeDocumentSchema, { sourceType: 'report' }],
    ['store document (no sourceType)', storeDocumentSchema, { content: 'x' }],
    ['similar activities', similarActivitiesSchema, {}],
    ['suggest emission factors', suggestEmissionFactorsSchema, {}],
    ['embed activity', embedActivitySchema, { activityId: 'a-1' }],
    ['embed emission factor', embedEmissionFactorSchema, {}],
    ['store conversation', storeConversationSchema, { sessionId: 's-1' }],
  ])('rejects an incomplete %s body', (_label, schema, body) => {
    expect(schema.safeParse(body).success).toBe(false);
  });

  it('accepts a complete store document body', () => {
    const result = storeDocumentSchema.safeParse({ content: 'Test', sourceType: 'report', tags: ['a'] });
    expect(result.success).toBe(true);
  });

  it('reports which field is missing', () => {
    const result = embeddingSearchSchema.safeParse({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(['query']);
      expect(result.error.issues[0].message).toBe('Query is required');
    }
  });
});
