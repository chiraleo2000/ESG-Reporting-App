jest.mock('../../src/config/database', () => ({
  db: {
    query: jest.fn(),
  },
}));

jest.mock('../../src/config/redis', () => ({
  cacheGet: jest.fn().mockResolvedValue(null),
  cacheSet: jest.fn().mockResolvedValue(undefined),
  cacheDel: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../src/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { db } from '../../src/config/database';
import { cacheGet, cacheSet } from '../../src/config/redis';
import { logger } from '../../src/utils/logger';
import {
  logSecurityEvent,
  createAuditLog,
  getAuditLogs,
  getAuditSummary,
  searchAuditLogs,
  exportToCSV,
  getRetentionInfo,
  cleanupOldLogs,
  getEntityAuditTrail,
} from '../../src/services/auditService';

describe('auditService unit tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (cacheGet as jest.Mock).mockResolvedValue(null);
  });

  it('logs security events and handles DB errors gracefully', async () => {
    (db.query as jest.Mock).mockResolvedValueOnce({ rows: [], rowCount: 1 });
    const id = await createAuditLog(
      'p-1',
      'u-1',
      'create',
      'activity',
      'a-1',
      { fuel: 'diesel' },
      { ipAddress: '127.0.0.1', userAgent: 'jest-agent' }
    );
    expect(typeof id).toBe('string');
    expect(id.length).toBeGreaterThan(0);
    expect(db.query).toHaveBeenCalledTimes(1);

    (db.query as jest.Mock).mockRejectedValueOnce(new Error('db write failed'));
    const fallbackId = await logSecurityEvent({
      action: 'login_failed',
      entityType: 'auth',
    });
    expect(typeof fallbackId).toBe('string');
    expect(logger.error).toHaveBeenCalled();
  });

  it('fetches paginated audit logs with all filter parameters', async () => {
    (db.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ total: '2' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'log-1',
            project_id: 'p-1',
            user_id: 'u-1',
            user_name: 'Engineer',
            user_email: 'eng@esg.local',
            action: 'update',
            entity_type: 'activity',
            entity_id: 'a-1',
            details: { note: 'adjusted "meter"' },
            ip_address: '10.0.0.2',
            created_at: '2026-11-29T10:00:00Z',
          },
        ],
      });

    const result = await getAuditLogs('p-1', {
      page: 1,
      limit: 25,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      userId: 'u-1',
      action: 'update',
      entityType: 'activity',
      search: 'meter',
    });

    expect(result.total).toBe(2);
    expect(result.logs).toHaveLength(1);
    const [countSql, countParams] = (db.query as jest.Mock).mock.calls[0];
    expect(countSql).toContain('al.created_at >=');
    expect(countSql).toContain('al.created_at <=');
    expect(countSql).toContain('al.user_id =');
    expect(countSql).toContain('al.action =');
    expect(countSql).toContain('al.entity_type =');
    expect(countSql).toContain('al.details::text ILIKE');
    expect(countParams).toContain('%meter%');
    expect(countParams).toContain(25);
  });

  it('returns cached audit summary on hit and aggregates on cache miss', async () => {
    const cachedSummary = {
      totalLogs: 5,
      actionCounts: { create: 5 },
      entityCounts: { activity: 5 },
      topUsers: [],
      dailyActivity: [],
      period: { start: 'all-time', end: 'now' },
    };
    (cacheGet as jest.Mock).mockResolvedValueOnce(JSON.stringify(cachedSummary));
    const hit = await getAuditSummary('p-1');
    expect(hit.totalLogs).toBe(5);
    expect(db.query).not.toHaveBeenCalled();

    (cacheGet as jest.Mock).mockResolvedValueOnce(null);
    (db.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ action: 'create', count: '4' }] })
      .mockResolvedValueOnce({ rows: [{ entity_type: 'activity', count: '4' }] })
      .mockResolvedValueOnce({ rows: [{ user_id: 'u-1', user_name: 'Eng', action_count: '4' }] })
      .mockResolvedValueOnce({ rows: [{ date: '2026-11-29', count: '4' }] })
      .mockResolvedValueOnce({ rows: [{ total: '4' }] });

    const miss = await getAuditSummary('p-1', '2026-01-01', '2026-12-31');
    expect(miss.totalLogs).toBe(4);
    expect(miss.actionCounts.create).toBe(4);
    expect(miss.entityCounts.activity).toBe(4);
    expect(miss.topUsers[0].actionCount).toBe(4);
    expect(miss.dailyActivity[0].count).toBe(4);
    expect(miss.period).toEqual({ start: '2026-01-01', end: '2026-12-31' });
    expect(cacheSet).toHaveBeenCalled();
  });

  it('searches audit logs, exports CSV safely, and retrieves entity audit trail', async () => {
    (db.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ total: '1' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'l-1',
            project_id: 'p-1',
            user_id: 'u-1',
            action: 'sign',
            entity_type: 'report',
            entity_id: 'r-1',
            details: { note: 'quote "ok"' },
            created_at: '2026-11-29T00:00:00Z',
          },
        ],
      });

    const found = await searchAuditLogs('p-1', 'sign', { page: 1, limit: 10 });
    expect(found.total).toBe(1);
    expect(found.logs[0].action).toBe('sign');

    (db.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ total: '1' }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'l-1',
            project_id: 'p-1',
            user_id: 'u-1',
            action: 'sign',
            entity_type: 'report',
            entity_id: 'r-1',
            details: { note: 'quote "ok"' },
            created_at: '2026-11-29T00:00:00Z',
          },
        ],
      });
    const csv = await exportToCSV('p-1');
    expect(csv).toContain('ID,Timestamp,User ID,User Name,User Email,Action,Entity Type,Entity ID,IP Address,Details');
    expect(csv).toContain('""note""');

    (db.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ total: '1' }] })
      .mockResolvedValueOnce({ rows: [{ id: 'l-1', entity_id: 'r-1' }] });
    const trail = await getEntityAuditTrail('report', 'r-1', { page: 1, limit: 5 });
    expect(trail.total).toBe(1);
    expect(trail.logs).toHaveLength(1);
  });

  it('reports 7-year retention info and cleans up old logs across 0, batched, and error states', async () => {
    const info = getRetentionInfo();
    expect(info.retentionDays).toBe(2555);
    expect(info.retentionYears).toBe(7);

    (db.query as jest.Mock).mockResolvedValueOnce({ rows: [{ count: '0' }] });
    const noopRes = await cleanupOldLogs();
    expect(noopRes.success).toBe(true);
    expect(noopRes.deletedCount).toBe(0);

    (db.query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ count: '3' }] })
      .mockResolvedValueOnce({ rowCount: 3 });
    const cleanRes = await cleanupOldLogs();
    expect(cleanRes.success).toBe(true);
    expect(cleanRes.deletedCount).toBe(3);

    (db.query as jest.Mock).mockRejectedValueOnce(new Error('delete boom'));
    const errRes = await cleanupOldLogs();
    expect(errRes.success).toBe(false);
    expect(errRes.message).toContain('delete boom');
  });
});
