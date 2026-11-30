jest.mock('../../src/config/database', () => ({
  db: { query: jest.fn() },
}));

jest.mock('../../src/utils/helpers', () => ({
  generateId: jest.fn().mockReturnValue('pm-mock-id'),
  roundTo: jest.fn((n: number, d: number) => Number(n.toFixed(d))),
}));

import { Request, Response } from 'express';
import { db } from '../../src/config/database';
import {
  getParticulateStandards,
  estimateParticulates,
  getProjectParticulateSummary,
  calculateProjectParticulates,
  listMeasurements,
  createMeasurement,
  importMeasurements,
  deleteMeasurement,
} from '../../src/controllers/particulateController';

const mockDb = db as jest.Mocked<typeof db>;

function mockRes(): Partial<Response> {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

describe('particulateController unit tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (mockDb.query as jest.Mock).mockReset();
  });

  it('returns Thailand Clean Air Act standards, controls, and factors', async () => {
    const res = mockRes();
    await getParticulateStandards({} as Request, res as Response);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        data: expect.objectContaining({
          standards: expect.objectContaining({ prtrLinked: true }),
          controlTechnologies: expect.any(Array),
          emissionFactors: expect.any(Array),
        }),
      })
    );
  });

  it('estimates process, stack, and ambient modes cleanly', async () => {
    const res1 = mockRes();
    await estimateParticulates(
      { body: { mode: 'process', factorId: 'bagasse_boiler', quantity: 100, unit: 'tonne', controlTechnology: 'wet_scrubber' } } as Request,
      res1 as Response
    );
    expect((res1.json as jest.Mock).mock.calls[0][0].data.pm25Kg).toBe(63);

    const res2 = mockRes();
    await estimateParticulates(
      { body: { mode: 'stack', stackPmMgNm3: 50, flowNm3PerHr: 10000, operatingHours: 100 } } as Request,
      res2 as Response
    );
    expect((res2.json as jest.Mock).mock.calls[0][0].data.totalPmKg).toBe(50);

    const res3 = mockRes();
    await estimateParticulates(
      { body: { mode: 'ambient', period: '24h', pm25UgM3: 45, pm10UgM3: 90 } } as Request,
      res3 as Response
    );
    expect((res3.json as jest.Mock).mock.calls[0][0].data.overallStatus).toBe('exceeded');

    await expect(
      estimateParticulates({ body: { mode: 'process', quantity: -10 } } as Request, mockRes() as Response)
    ).rejects.toThrow('quantity must be a non-negative number');
  });

  it('computes project summary blending stored PM values, on-the-fly fallback, and measurements', async () => {
    (mockDb.query as jest.Mock)
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'a-1',
            name: 'Stored Boiler',
            activity_type: 'stationary_combustion',
            quantity: '100',
            unit: 'tonne',
            pm25_kg: '50',
            pm10_kg: '80',
            control_technology: 'baghouse',
          },
          {
            id: 'a-2',
            name: 'Bagasse CHP Boiler',
            description: 'bagasse',
            activity_type: 'stationary_combustion',
            quantity: '10',
            unit: 'tonne',
            pm25_kg: null,
            pm10_kg: null,
            control_technology: 'none',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'm-1',
            project_id: 'p-1',
            station_name: 'Perimeter',
            measurement_type: 'ambient_24h',
            pm25_ug_m3: '25',
            pm10_ug_m3: '70',
            pm25_kg_estimated: '5',
            pm10_kg_estimated: '10',
          },
        ],
      });

    const res = mockRes();
    await getProjectParticulateSummary(
      { params: { projectId: 'p-1' } } as unknown as Request,
      res as Response
    );
    const payload = (res.json as jest.Mock).mock.calls[0][0].data;
    expect(payload.activityCount).toBe(2);
    expect(payload.calculatedActivityCount).toBe(1);
    expect(payload.totalPm25Kg).toBeCloseTo(97, 1);
    expect(payload.ambientAverage.pm25UgM3).toBe(25);
    expect(payload.ambientAverage.compliance.overallStatus).toBe('compliant');
  });

  it('calculates and persists PM for all activities and manages measurements CRUD & CSV import', async () => {
    (mockDb.query as jest.Mock)
      .mockResolvedValueOnce({
        rows: [
          { id: 'a-1', name: 'Bagasse Boiler', description: 'bagasse', activity_type: 'stationary_combustion', quantity: '100', unit: 'tonne', control_technology: 'wet_scrubber' },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    const calcRes = mockRes();
    await calculateProjectParticulates(
      { params: { projectId: 'p-1' }, body: {} } as unknown as Request,
      calcRes as Response
    );
    expect((calcRes.json as jest.Mock).mock.calls[0][0].data.updatedCount).toBe(1);

    (mockDb.query as jest.Mock).mockResolvedValueOnce({
      rows: [{ id: 'm-1', project_id: 'p-1', station_name: 'Stack 1', measurement_type: 'stack_cems', stack_pm_mg_nm3: '40', stack_flow_nm3_hr: '10000', operating_hours: '10', pm25_kg_estimated: '2.4', pm10_kg_estimated: '3.4' }],
    });
    const listRes = mockRes();
    await listMeasurements({ params: { projectId: 'p-1' } } as unknown as Request, listRes as Response);
    expect((listRes.json as jest.Mock).mock.calls[0][0].data).toHaveLength(1);

    (mockDb.query as jest.Mock).mockResolvedValueOnce({
      rows: [{ id: 'pm-mock-id', project_id: 'p-1', station_name: 'Stack 1', measurement_type: 'stack_cems', pm25_kg_estimated: '2.4', pm10_kg_estimated: '3.4' }],
    });
    const createRes = mockRes();
    await createMeasurement(
      {
        params: { projectId: 'p-1' },
        user: { id: 'u-1' },
        body: { stationName: 'Stack 1', measurementType: 'stack_cems', stackPmMgNm3: 40, stackFlowNm3Hr: 10000, operatingHours: 10 },
      } as unknown as Request,
      createRes as Response
    );
    expect(createRes.status).toHaveBeenCalledWith(201);

    (mockDb.query as jest.Mock).mockResolvedValueOnce({
      rows: [{ id: 'pm-mock-id', project_id: 'p-1', station_name: 'North', measurement_type: 'ambient_24h', pm25_ug_m3: '22', pm10_ug_m3: '55' }],
    });
    const impRes = mockRes();
    await importMeasurements(
      {
        params: { projectId: 'p-1' },
        user: { id: 'u-1' },
        body: { measurements: [{ stationName: 'North', pm25UgM3: 22, pm10UgM3: 55 }] },
      } as unknown as Request,
      impRes as Response
    );
    expect((impRes.json as jest.Mock).mock.calls[0][0].data.importedCount).toBe(1);

    (mockDb.query as jest.Mock).mockResolvedValueOnce({ rows: [{ id: 'm-1' }] });
    const delRes = mockRes();
    await deleteMeasurement(
      { params: { projectId: 'p-1', measurementId: 'm-1' } } as unknown as Request,
      delRes as Response
    );
    expect((delRes.json as jest.Mock).mock.calls[0][0].success).toBe(true);

    (mockDb.query as jest.Mock).mockResolvedValueOnce({ rows: [] });
    await expect(
      deleteMeasurement({ params: { projectId: 'p-1', measurementId: 'missing' } } as unknown as Request, mockRes() as Response)
    ).rejects.toThrow('Particulate measurement not found');
  });
});
