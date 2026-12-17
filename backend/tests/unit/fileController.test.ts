/**
 * FileController Unit Tests
 * Covers: uploadFile, getFiles, downloadFile, deleteFile, parseExcelActivities,
 * importExcelActivities, exportActivitiesToExcel, getActivityTemplate,
 * getProjectFiles, getFile, downloadTemplate, reparseFile
 */

jest.mock('../../src/config/database', () => ({
  db: {
    query: jest.fn(),
    queryOne: jest.fn(),
    transaction: jest.fn(),
  },
}));

jest.mock('../../src/middleware/auth', () => ({
  ...jest.requireActual('../../src/middleware/auth'),
  getProjectMembership: jest.fn(),
}));

jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

jest.mock('../../src/utils/helpers', () => ({
  generateId: jest.fn().mockReturnValue('test-file-id'),
}));

jest.mock('fs', () => ({
  existsSync: jest.fn().mockReturnValue(true),
  mkdirSync: jest.fn(),
  renameSync: jest.fn(),
  unlinkSync: jest.fn(),
  readFileSync: jest.fn().mockReturnValue('{"test": true}'),
}));

jest.mock('xlsx', () => ({
  readFile: jest.fn().mockReturnValue({
    SheetNames: ['Sheet1'],
    Sheets: { Sheet1: {} },
  }),
  utils: {
    sheet_to_json: jest.fn().mockReturnValue([
      { Name: 'Test Activity', Scope: 'scope1', Quantity: 100, Unit: 'kWh', 'Activity Type': 'purchased_electricity' },
    ]),
    book_new: jest.fn().mockReturnValue({}),
    json_to_sheet: jest.fn().mockReturnValue({ '!cols': [] }),
    book_append_sheet: jest.fn(),
  },
  write: jest.fn().mockReturnValue(Buffer.from('test')),
}));

import { db } from '../../src/config/database';
import { getProjectMembership } from '../../src/middleware/auth';
import * as fs from 'fs';
import {
  uploadFile,
  getFiles,
  downloadFile,
  deleteFile,
  parseExcelActivities,
  importExcelActivities,
  exportActivitiesToExcel,
  getActivityTemplate,
  getProjectFiles,
  getFile,
  downloadTemplate,
  reparseFile,
} from '../../src/controllers/fileController';

const mockDb = db as jest.Mocked<typeof db>;

function mockRequest(overrides: any = {}): any {
  return {
    params: {},
    query: {},
    body: {},
    user: { id: 'user-1', userId: 'user-1', role: 'owner' },
    file: undefined,
    ...overrides,
  };
}

function mockResponse(): any {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.send = jest.fn().mockReturnValue(res);
  res.setHeader = jest.fn().mockReturnValue(res);
  res.download = jest.fn().mockReturnValue(res);
  return res;
}

describe('File Controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockDb.query as jest.Mock).mockReset();
    (mockDb.queryOne as jest.Mock).mockReset();
    (getProjectMembership as jest.Mock).mockReset().mockResolvedValue({ role: 'editor' });
    (fs.existsSync as jest.Mock).mockReturnValue(true);
  });

  // ==========================================================================
  // uploadFile
  // ==========================================================================
  describe('uploadFile', () => {
    it('should upload a file successfully', async () => {
      (mockDb.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // insert
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // audit

      const req = mockRequest({
        params: { projectId: 'p-1' },
        file: { originalname: 'data.xlsx', path: '/tmp/data.xlsx', mimetype: 'application/xlsx', size: 1024 },
      });
      const res = mockResponse();

      await uploadFile(req, res);

      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.objectContaining({ originalName: 'data.xlsx' }),
      }));
    });

    it('stores the columns defined by the files table (file_path, file_type, file_size)', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
      const req = mockRequest({
        body: { projectId: 'p-1' },
        file: { originalname: 'data.XLSX', path: '/tmp/data.xlsx', mimetype: 'application/xlsx', size: 2048 },
      });

      await uploadFile(req, mockResponse());

      const [sql, params] = (mockDb.query as jest.Mock).mock.calls[0];
      expect(sql).toContain('INSERT INTO files');
      expect(sql).toContain('file_path');
      expect(sql).toContain('file_type');
      expect(sql).toContain('file_size');
      expect(sql).not.toMatch(/\bsize,/);
      expect(params).toEqual(expect.arrayContaining(['excel', 2048, 'user-1']));
    });

    it('rejects uploads by non-members and removes the temporary file', async () => {
      (getProjectMembership as jest.Mock).mockResolvedValue(null);
      const req = mockRequest({
        body: { projectId: 'p-2' },
        file: { originalname: 'data.xlsx', path: '/tmp/data.xlsx', mimetype: 'application/xlsx', size: 10 },
      });

      await expect(uploadFile(req, mockResponse())).rejects.toThrow(/not authorized/i);
      expect(fs.unlinkSync).toHaveBeenCalledWith('/tmp/data.xlsx');
      expect(mockDb.query).not.toHaveBeenCalled();
    });

    it('rejects uploads by viewers and auditors', async () => {
      (getProjectMembership as jest.Mock).mockResolvedValue({ role: 'viewer' });
      const req = mockRequest({
        body: { projectId: 'p-1' },
        file: { originalname: 'data.xlsx', path: '/tmp/data.xlsx', mimetype: 'application/xlsx', size: 10 },
      });

      await expect(uploadFile(req, mockResponse())).rejects.toThrow(/not authorized/i);
    });

    it('requires a project id', async () => {
      const req = mockRequest({
        file: { originalname: 'data.xlsx', path: '/tmp/data.xlsx', mimetype: 'application/xlsx', size: 10 },
      });

      await expect(uploadFile(req, mockResponse())).rejects.toThrow(/Project ID is required/i);
      expect(fs.unlinkSync).toHaveBeenCalledWith('/tmp/data.xlsx');
    });

    it('should throw BadRequestError when no file provided', async () => {
      const req = mockRequest({ params: { projectId: 'p-1' } });
      const res = mockResponse();

      await expect(uploadFile(req, res)).rejects.toThrow(/No file provided/i);
    });
  });

  // ==========================================================================
  // getFiles
  // ==========================================================================
  describe('getFiles', () => {
    it('should return all files for a project', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({
        rows: [{
          id: 'f-1', original_name: 'data.xlsx', mime_type: 'application/xlsx',
          file_size: 1024, uploaded_by_name: 'Test User', created_at: new Date(),
        }],
        rowCount: 1,
      });

      const req = mockRequest({ params: { projectId: 'p-1' } });
      const res = mockResponse();

      await getFiles(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.arrayContaining([expect.objectContaining({ originalName: 'data.xlsx' })]),
      }));
    });
  });

  // ==========================================================================
  // downloadFile
  // ==========================================================================
  describe('downloadFile', () => {
    it('should download a file', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({
        rows: [{ id: 'f-1', stored_name: 'stored.xlsx', original_name: 'data.xlsx', project_id: 'p-1' }],
        rowCount: 1,
      });

      const req = mockRequest({ params: { projectId: 'p-1', fileId: 'f-1' } });
      const res = mockResponse();

      await downloadFile(req, res);

      expect(res.download).toHaveBeenCalled();
    });

    it('should throw NotFoundError for missing file record', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
      const req = mockRequest({ params: { projectId: 'p-1', fileId: 'f-999' } });
      const res = mockResponse();

      await expect(downloadFile(req, res)).rejects.toThrow(/not found/i);
    });

    it('should throw NotFoundError when file missing on disk', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({
        rows: [{ project_id: 'p-1', stored_name: 'gone.xlsx', original_name: 'data.xlsx' }],
        rowCount: 1,
      });
      (fs.existsSync as jest.Mock).mockReturnValue(false);

      const req = mockRequest({ params: { projectId: 'p-1', fileId: 'f-1' } });
      const res = mockResponse();

      await expect(downloadFile(req, res)).rejects.toThrow(/not found on disk/i);
    });
  });

  // ==========================================================================
  // deleteFile
  // ==========================================================================
  describe('deleteFile', () => {
    it('should delete a file', async () => {
      (mockDb.query as jest.Mock)
        .mockResolvedValueOnce({
          rows: [{ id: 'f-1', project_id: 'p-1', stored_name: 'stored.xlsx', original_name: 'data.xlsx' }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // audit

      const req = mockRequest({ params: { projectId: 'p-1', fileId: 'f-1' } });
      const res = mockResponse();

      await deleteFile(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true, message: 'File deleted successfully',
      }));
      expect(fs.unlinkSync).toHaveBeenCalled();
    });

    it('should throw NotFoundError', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
      const req = mockRequest({ params: { projectId: 'p-1', fileId: 'none' } });
      const res = mockResponse();

      await expect(deleteFile(req, res)).rejects.toThrow(/not found/i);
    });
  });

  // ==========================================================================
  // parseExcelActivities
  // ==========================================================================
  describe('parseExcelActivities', () => {
    it('should parse Excel file and return activities', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({
        rows: [{ id: 'f-1', stored_name: 'data.xlsx', project_id: 'p-1' }],
        rowCount: 1,
      });

      const req = mockRequest({ params: { projectId: 'p-1', fileId: 'f-1' } });
      const res = mockResponse();

      await parseExcelActivities(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          summary: expect.objectContaining({ total: 1, valid: 1 }),
        }),
      }));
    });

    it('should throw NotFoundError for missing file', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
      const req = mockRequest({ params: { projectId: 'p-1', fileId: 'none' } });
      const res = mockResponse();

      await expect(parseExcelActivities(req, res)).rejects.toThrow(/not found/i);
    });
  });

  // ==========================================================================
  // importExcelActivities
  // ==========================================================================
  describe('importExcelActivities', () => {
    it('should import activities from parsed data', async () => {
      const mockClient = {
        query: jest.fn().mockResolvedValue({ rows: [{ id: 'a-1', name: 'Activity' }], rowCount: 1 }),
      };
      (mockDb.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockClient));
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 }); // audit
      (mockDb.queryOne as jest.Mock).mockResolvedValue({ reporting_year: 2025 });

      const req = mockRequest({
        params: { projectId: 'p-1' },
        body: {
          activities: [{ name: 'Test', scope: 'scope1', activityType: 'stationary_combustion', quantity: 100, unit: 'kWh' }],
        },
      });
      const res = mockResponse();

      await importExcelActivities(req, res);

      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('inserts every NOT NULL activities column (activity_data, activity_unit, year, created_by)', async () => {
      const mockClient = {
        query: jest.fn().mockResolvedValue({ rows: [{ id: 'a-1', name: 'Activity' }], rowCount: 1 }),
      };
      (mockDb.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockClient));
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
      (mockDb.queryOne as jest.Mock).mockResolvedValue({ reporting_year: 2025 });

      const req = mockRequest({
        params: { projectId: 'p-1' },
        body: {
          activities: [
            { name: 'A', scope: 'scope1', activityType: 'fuel', quantity: 5, unit: 'l', dataQualityScore: 'high' },
            { name: 'B', scope: 'scope1', activityType: 'fuel', quantity: 6, unit: 'l', dataQualityScore: '4', year: 2023 },
          ],
        },
      });

      await importExcelActivities(req, mockResponse());

      const inserts = mockClient.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO activities'));
      expect(inserts).toHaveLength(2);
      const [sql, first] = inserts[0];
      expect(sql).toContain('activity_data');
      expect(sql).toContain('activity_unit');
      expect(sql).toContain('created_by');
      expect(first).toEqual(expect.arrayContaining([5, 'l', 1, 2025, 'user-1'])); // high -> 1, default year
      expect(inserts[1][1]).toEqual(expect.arrayContaining([4, 2023])); // numeric score kept, row year wins
    });

    it('rolls back to a savepoint so one bad row does not abort the others', async () => {
      const mockClient = {
        query: jest.fn().mockImplementation(async (sql: string, params?: any[]) => {
          if (String(sql).includes('INSERT INTO activities') && params?.[2] === 'Bad') throw new Error('invalid input');
          return { rows: [{ id: 'a-1', name: 'ok' }], rowCount: 1 };
        }),
      };
      (mockDb.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockClient));
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 1 });
      (mockDb.queryOne as jest.Mock).mockResolvedValue({ reporting_year: 2025 });

      const req = mockRequest({
        params: { projectId: 'p-1' },
        body: {
          activities: [
            { name: 'Bad', scope: 'scope1', activityType: 'fuel', quantity: 1, unit: 'l' },
            { name: 'Good', scope: 'scope1', activityType: 'fuel', quantity: 1, unit: 'l' },
          ],
        },
      });
      const res = mockResponse();

      await importExcelActivities(req, res);

      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK TO SAVEPOINT import_row');
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ imported: 1, errors: [expect.objectContaining({ name: 'Bad' })] }),
      }));
    });

    it('refuses to import a file into a different project than the one it belongs to', async () => {
      (mockDb.queryOne as jest.Mock).mockResolvedValue({ project_id: 'p-owned' });
      const req = mockRequest({
        params: { id: 'file-1' },
        body: { projectId: 'p-other', mappings: { Name: 'Name' } },
      });

      await expect(importExcelActivities(req, mockResponse())).rejects.toThrow(/not found/i);
      expect(mockDb.transaction).not.toHaveBeenCalled();
    });

    it('should import activities by remapping a stored workbook', async () => {
      const mockClient = {
        query: jest.fn().mockResolvedValue({ rows: [{ id: 'a-1', name: 'Activity' }], rowCount: 1 }),
      };
      (mockDb.transaction as jest.Mock).mockImplementation(async (cb) => cb(mockClient));
      (mockDb.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [{ id: 'file-1', project_id: 'p-1', stored_name: 'book.xlsx' }] })
        .mockResolvedValue({ rows: [], rowCount: 1 });
      (mockDb.queryOne as jest.Mock)
        .mockResolvedValueOnce({ project_id: 'p-1' }) // file ownership
        .mockResolvedValueOnce({ reporting_year: 2025 }); // project default year
      (fs.existsSync as jest.Mock).mockReturnValue(true);

      const req = mockRequest({
        params: { id: 'file-1' },
        body: {
          activities: [],
          mappings: {
            Name: 'Name',
            Scope: 'Scope',
            Quantity: 'Quantity',
            Unit: 'Unit',
            'Activity Type': 'Activity Type',
          },
        },
      });
      const res = mockResponse();

      await importExcelActivities(req, res);

      expect(res.status).toHaveBeenCalledWith(201);
    });

    it('should reject a missing workbook when mappings are provided', async () => {
      (mockDb.queryOne as jest.Mock).mockResolvedValueOnce(null);
      const req = mockRequest({
        params: { id: 'missing' },
        body: { activities: [], mappings: { Name: 'Name' } },
      });

      await expect(importExcelActivities(req, mockResponse())).rejects.toThrow(/not found/i);
    });

    it('should reject empty activities array', async () => {
      const req = mockRequest({ params: { projectId: 'p-1' }, body: { activities: [] } });
      const res = mockResponse();

      await expect(importExcelActivities(req, res)).rejects.toThrow(/required/i);
    });
  });

  // ==========================================================================
  // exportActivitiesToExcel
  // ==========================================================================
  describe('exportActivitiesToExcel', () => {
    it('should export activities as Excel', async () => {
      (mockDb.query as jest.Mock)
        .mockResolvedValueOnce({
          rows: [{
            name: 'Act1', description: '', scope: 'scope1', scope3_category: null,
            activity_type: 'fuel', quantity: 100, unit: 'l', source: 'test',
            tier_level: 'tier1', tier_direction: 'both', calculation_status: 'calculated',
            total_emissions_kg_co2e: 268, emission_factor_used: 2.68, data_source: 'invoice',
            data_quality_score: 1, created_at: new Date(), updated_at: new Date(),
          }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{ name: 'Test Project' }], rowCount: 1 });

      const req = mockRequest({ params: { projectId: 'p-1' }, query: {} });
      const res = mockResponse();

      await exportActivitiesToExcel(req, res);

      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', expect.stringContaining('spreadsheetml'));
      expect(res.send).toHaveBeenCalled();
    });

    it('should filter by scope', async () => {
      (mockDb.query as jest.Mock)
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [{ name: 'Test' }], rowCount: 1 });

      const req = mockRequest({ params: { projectId: 'p-1' }, query: { scope: 'scope1' } });
      const res = mockResponse();

      await exportActivitiesToExcel(req, res);

      expect(mockDb.query).toHaveBeenCalledWith(
        expect.stringContaining('AND scope = $2'),
        expect.arrayContaining(['p-1', 'scope1'])
      );
    });
  });

  // ==========================================================================
  // getActivityTemplate
  // ==========================================================================
  describe('getActivityTemplate', () => {
    it('should return an Excel template', async () => {
      const req = mockRequest();
      const res = mockResponse();

      await getActivityTemplate(req, res);

      expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', expect.stringContaining('template'));
      expect(res.send).toHaveBeenCalled();
    });
  });

  // ==========================================================================
  // getProjectFiles
  // ==========================================================================
  describe('getProjectFiles', () => {
    it('should return project files with parse status', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({
        rows: [{
          id: 'f-1', original_name: 'data.xlsx', stored_name: 'stored.xlsx',
          mime_type: 'application/xlsx', file_size: '1024', uploaded_by_name: 'User',
          is_processed: true, processing_result: { rows: [] }, created_at: new Date(),
        }],
        rowCount: 1,
      });

      const req = mockRequest({ params: { projectId: 'p-1' } });
      const res = mockResponse();

      await getProjectFiles(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.arrayContaining([expect.objectContaining({ parseStatus: 'success' })]),
      }));
    });
  });

  // ==========================================================================
  // getFile
  // ==========================================================================
  describe('getFile', () => {
    it('should return single file info', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({
        rows: [{
          id: 'f-1', project_id: 'p-1', project_name: 'Test Project',
          original_name: 'data.xlsx', stored_name: 'stored.xlsx',
          mime_type: 'application/xlsx', file_size: '1024', uploaded_by_name: 'User',
          is_processed: true, processing_result: { rows: [{ a: 1 }] },
          created_at: new Date(), updated_at: new Date(),
        }],
        rowCount: 1,
      });

      const req = mockRequest({ params: { id: 'f-1' } });
      const res = mockResponse();

      await getFile(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true,
        data: expect.objectContaining({ projectName: 'Test Project' }),
      }));
    });

    it('should throw NotFoundError', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
      const req = mockRequest({ params: { id: 'none' } });
      const res = mockResponse();

      await expect(getFile(req, res)).rejects.toThrow(/not found/i);
    });
  });

  // ==========================================================================
  // downloadTemplate
  // ==========================================================================
  describe('downloadTemplate', () => {
    it('should download xlsx template', async () => {
      const req = mockRequest({ params: { format: 'xlsx' } });
      const res = mockResponse();

      await downloadTemplate(req, res);

      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', expect.stringContaining('spreadsheetml'));
      expect(res.send).toHaveBeenCalled();
    });

    it('should download csv template', async () => {
      const req = mockRequest({ params: { format: 'csv' } });
      const res = mockResponse();

      await downloadTemplate(req, res);

      expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/csv');
      expect(res.send).toHaveBeenCalled();
    });

    it('should download json template', async () => {
      const req = mockRequest({ params: { format: 'json' } });
      const res = mockResponse();

      await downloadTemplate(req, res);

      expect(res.json).toHaveBeenCalled();
    });

    it('should reject invalid format', async () => {
      const req = mockRequest({ params: { format: 'pdf' } });
      const res = mockResponse();

      await expect(downloadTemplate(req, res)).rejects.toThrow(/Invalid format/i);
    });
  });

  // ==========================================================================
  // reparseFile
  // ==========================================================================
  describe('reparseFile', () => {
    it('should re-parse an xlsx file successfully', async () => {
      (mockDb.query as jest.Mock)
        .mockResolvedValueOnce({
          rows: [{ id: 'f-1', project_id: 'p-1', stored_name: 'data.xlsx', original_name: 'data.xlsx' }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // update
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // audit

      const req = mockRequest({ params: { id: 'f-1' } });
      const res = mockResponse();

      await reparseFile(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        success: true, message: 'File re-parsed successfully',
      }));
    });

    it('should re-parse a json file', async () => {
      (mockDb.query as jest.Mock)
        .mockResolvedValueOnce({
          rows: [{ id: 'f-1', project_id: 'p-1', stored_name: 'data.json', original_name: 'data.json' }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });

      const req = mockRequest({ params: { id: 'f-1' } });
      const res = mockResponse();

      await reparseFile(req, res);

      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });

    it('should throw NotFoundError for missing file record', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({ rows: [], rowCount: 0 });
      const req = mockRequest({ params: { id: 'none' } });
      const res = mockResponse();

      await expect(reparseFile(req, res)).rejects.toThrow(/not found/i);
    });

    it('should throw NotFoundError when file missing from disk', async () => {
      (mockDb.query as jest.Mock).mockResolvedValue({
        rows: [{ id: 'f-1', project_id: 'p-1', stored_name: 'gone.xlsx', original_name: 'gone.xlsx' }],
        rowCount: 1,
      });
      (fs.existsSync as jest.Mock).mockReturnValue(false);

      const req = mockRequest({ params: { id: 'f-1' } });
      const res = mockResponse();

      await expect(reparseFile(req, res)).rejects.toThrow(/not found/i);
    });
  });
});
