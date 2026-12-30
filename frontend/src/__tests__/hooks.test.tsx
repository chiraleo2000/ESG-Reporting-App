import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjects, type UseProjectsResult } from '@/lib/hooks/useProjects';
import { useActivities, type UseActivitiesResult } from '@/lib/hooks/useActivities';
import { useCalculations, type UseCalculationsResult } from '@/lib/hooks/useCalculations';
import { useReports, type UseReportsResult } from '@/lib/hooks/useReports';
import { projectsApi, activitiesApi, calculationsApi, reportsApi } from '@/lib/api';

function flushPromises() {
  return act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('Frontend data hooks (useProjects, useActivities, useCalculations, useReports)', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('exercises useProjects CRUD and error branches', async () => {
    const projectItem = {
      id: 'p-1',
      name: 'Refinery',
      description: null,
      industry: 'energy',
      complianceFrameworks: ['CBAM'],
      reportingPeriodStart: null,
      reportingPeriodEnd: null,
      settings: {},
      status: 'active',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    };
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({ success: true, data: [projectItem] } as never);
    vi.spyOn(projectsApi, 'create').mockResolvedValue({ success: true, data: { id: 'p-new' } } as never);
    vi.spyOn(projectsApi, 'update').mockResolvedValue({ success: true } as never);
    vi.spyOn(projectsApi, 'delete').mockResolvedValue({ success: true } as never);
    vi.spyOn(projectsApi, 'getById').mockResolvedValue({ success: true, data: projectItem } as never);

    let hook!: UseProjectsResult;
    const Harness = () => {
      hook = useProjects();
      return null;
    };
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(<Harness />));
    await flushPromises();

    expect(hook.projects).toHaveLength(1);
    let createdId: string | null = null;
    await act(async () => { createdId = await hook.createProject({ name: 'New' }); });
    expect(createdId).toBe('p-new');
    let ok = false;
    await act(async () => { ok = await hook.updateProject('p-1', { name: 'Upd' }); });
    expect(ok).toBe(true);
    await act(async () => { ok = await hook.deleteProject('p-1'); });
    expect(ok).toBe(true);
    let fetchedProject: Awaited<ReturnType<UseProjectsResult['getProject']>> = null;
    await act(async () => { fetchedProject = await hook.getProject('p-1'); });
    expect(fetchedProject).toMatchObject({ name: 'Refinery' });

    vi.spyOn(projectsApi, 'getAll').mockRejectedValueOnce(new Error('network down'));
    await act(async () => {
      await hook.refetch();
    });
    expect(hook.error).toBe('network down');

    vi.spyOn(projectsApi, 'create').mockResolvedValueOnce({ success: false, error: 'bad create' } as never);
    await act(async () => { createdId = await hook.createProject({ name: 'Bad' }); });
    expect(createdId).toBeNull();
    vi.spyOn(projectsApi, 'update').mockRejectedValueOnce(new Error('bad update'));
    await act(async () => { ok = await hook.updateProject('p-1', {}); });
    expect(ok).toBe(false);
    vi.spyOn(projectsApi, 'delete').mockResolvedValueOnce({ success: false, error: 'bad del' } as never);
    await act(async () => { ok = await hook.deleteProject('p-1'); });
    expect(ok).toBe(false);
    vi.spyOn(projectsApi, 'getById').mockRejectedValueOnce(new Error('missing'));
    await act(async () => { fetchedProject = await hook.getProject('missing'); });
    expect(fetchedProject).toBeNull();

    act(() => root.unmount());
    el.remove();
  });

  it('exercises useActivities null projectId, fetch, CRUD, and error branches', async () => {
    const actItem = {
      id: 'a-1',
      projectId: 'p-1',
      name: 'Natural Gas',
      description: null,
      scope: 'scope1' as const,
      scope3Category: null,
      activityType: 'stationary_combustion',
      quantity: 120,
      unit: 'm3',
      source: null,
      tierLevel: 'tier1',
      tierDirection: 'upstream',
      dataSource: null,
      dataQualityScore: 0.9,
      calculationStatus: 'calculated' as const,
      totalEmissionsKgCo2e: 240,
      emissionFactorUsed: '2.0',
      metadata: {},
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    };
    vi.spyOn(activitiesApi, 'getByProject').mockResolvedValue({
      success: true,
      data: [actItem],
      pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
    } as never);
    vi.spyOn(activitiesApi, 'createForProject').mockResolvedValue({ success: true } as never);
    vi.spyOn(activitiesApi, 'update').mockResolvedValue({ success: true } as never);
    vi.spyOn(activitiesApi, 'delete').mockResolvedValue({ success: true } as never);

    let hook!: UseActivitiesResult;
    const Harness: React.FC<{ pid: string | null }> = ({ pid }) => {
      hook = useActivities(pid, { scope: 'scope1' });
      return null;
    };
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);

    act(() => root.render(<Harness pid={null} />));
    await flushPromises();
    expect(hook.activities).toEqual([]);
    let ok = false;
    await act(async () => { ok = await hook.createActivity({ name: 'X' }); });
    expect(ok).toBe(false);

    act(() => root.render(<Harness pid="p-1" />));
    await flushPromises();
    expect(hook.activities).toHaveLength(1);
    await act(async () => { ok = await hook.createActivity({ name: 'Fuel' }); });
    expect(ok).toBe(true);
    await act(async () => { ok = await hook.updateActivity('a-1', { quantity: 150 }); });
    expect(ok).toBe(true);
    await act(async () => { ok = await hook.deleteActivity('a-1'); });
    expect(ok).toBe(true);

    vi.spyOn(activitiesApi, 'getByProject').mockResolvedValueOnce({ success: false, error: 'act err' } as never);
    await act(async () => {
      await hook.refetch();
    });
    expect(hook.error).toBe('act err');

    vi.spyOn(activitiesApi, 'createForProject').mockRejectedValueOnce(new Error('c fail'));
    await act(async () => { ok = await hook.createActivity({ name: 'Y' }); });
    expect(ok).toBe(false);
    vi.spyOn(activitiesApi, 'update').mockRejectedValueOnce(new Error('u fail'));
    await act(async () => { ok = await hook.updateActivity('a-1', {}); });
    expect(ok).toBe(false);
    vi.spyOn(activitiesApi, 'delete').mockRejectedValueOnce(new Error('d fail'));
    await act(async () => { ok = await hook.deleteActivity('a-1'); });
    expect(ok).toBe(false);

    act(() => root.unmount());
    el.remove();
  });

  it('exercises useCalculations totals, batch/single calc, CFP/CFO, and failure paths', async () => {
    const totals = {
      scope1: 100,
      scope2: 50,
      scope3: 25,
      scope3Categories: {},
      total: 175,
      totalTonnesCO2e: 0.175,
      activityCount: 3,
      pendingActivities: 0,
    };
    vi.spyOn(calculationsApi, 'getTotals').mockResolvedValue({ success: true, data: totals } as never);
    vi.spyOn(calculationsApi, 'calculateAll').mockResolvedValue({ success: true } as never);
    vi.spyOn(calculationsApi, 'calculateActivity').mockResolvedValue({ success: true } as never);
    vi.spyOn(calculationsApi, 'calculateCFP').mockResolvedValue({ success: true, data: { cfpTotal: 42 } } as never);
    vi.spyOn(calculationsApi, 'calculateCFO').mockResolvedValue({ success: true, data: { cfoTotal: 175 } } as never);

    let hook!: UseCalculationsResult;
    const Harness = () => {
      hook = useCalculations();
      return null;
    };
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(<Harness />));

    await act(async () => {
      await hook.fetchTotals('p-1');
    });
    expect(hook.totals?.total).toBe(175);
    let ok = false;
    await act(async () => { ok = await hook.calculateAll('p-1'); });
    expect(ok).toBe(true);
    await act(async () => { ok = await hook.calculateActivity('p-1', 'a-1'); });
    expect(ok).toBe(true);
    let cfp: unknown = null;
    await act(async () => { cfp = await hook.calculateCFP('p-1', {}); });
    expect(cfp).toEqual({ cfpTotal: 42 });
    let cfo: unknown = null;
    await act(async () => { cfo = await hook.calculateCFO('p-1', {}); });
    expect(cfo).toEqual({ cfoTotal: 175 });

    vi.spyOn(calculationsApi, 'calculateAll').mockResolvedValueOnce({ success: false, error: 'calc fail' } as never);
    await act(async () => { ok = await hook.calculateAll('p-1'); });
    expect(ok).toBe(false);
    vi.spyOn(calculationsApi, 'calculateActivity').mockRejectedValueOnce(new Error('single fail'));
    await act(async () => { ok = await hook.calculateActivity('p-1', 'a-1'); });
    expect(ok).toBe(false);
    vi.spyOn(calculationsApi, 'calculateCFP').mockRejectedValueOnce(new Error('cfp fail'));
    await act(async () => { cfp = await hook.calculateCFP('p-1'); });
    expect(cfp).toBeNull();
    vi.spyOn(calculationsApi, 'calculateCFO').mockResolvedValueOnce({ success: false } as never);
    await act(async () => { cfo = await hook.calculateCFO('p-1'); });
    expect(cfo).toBeNull();

    act(() => root.unmount());
    el.remove();
  });

  it('exercises useReports fetch, generate, download, delete, and failure paths', async () => {
    const rep = {
      id: 'rep-1',
      projectId: 'p-1',
      batchId: null,
      standard: 'cbam',
      title: 'CBAM Q4',
      reportingPeriodStart: '2026-01-01',
      reportingPeriodEnd: '2026-12-31',
      generatedAt: '2026-11-29',
      generatedBy: 'u-1',
      status: 'completed' as const,
      version: 1,
      verificationStatus: 'verified',
      signatureCount: 1,
      filePath: null,
      fileSize: 1024,
      metadata: {},
      createdAt: '2026-11-29',
    };
    vi.spyOn(reportsApi, 'getByProject').mockResolvedValue({ success: true, data: [rep] } as never);
    vi.spyOn(reportsApi, 'generate').mockResolvedValue({ success: true, data: rep } as never);
    vi.spyOn(reportsApi, 'download').mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['pdf-content']),
    } as never);
    vi.spyOn(reportsApi, 'delete').mockResolvedValue({ success: true } as never);
    if (!window.URL.createObjectURL) {
      window.URL.createObjectURL = vi.fn(() => 'blob:mock');
    } else {
      vi.spyOn(window.URL, 'createObjectURL').mockReturnValue('blob:mock');
    }
    if (!window.URL.revokeObjectURL) {
      window.URL.revokeObjectURL = vi.fn();
    } else {
      vi.spyOn(window.URL, 'revokeObjectURL').mockImplementation(() => {});
    }

    let hook!: UseReportsResult;
    const Harness = () => {
      hook = useReports('p-1');
      return null;
    };
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(<Harness />));
    await flushPromises();

    expect(hook.reports).toHaveLength(1);
    let generated: Awaited<ReturnType<UseReportsResult['generateReport']>> = null;
    await act(async () => {
      generated = await hook.generateReport({ projectId: 'p-1', type: 'cbam', format: 'pdf' });
    });
    expect(generated).toMatchObject({ id: 'rep-1' });

    await act(async () => {
      await hook.downloadReport('rep-1', 'pdf');
    });
    let deleted = false;
    await act(async () => {
      deleted = await hook.deleteReport('rep-1');
    });
    expect(deleted).toBe(true);
    expect(hook.reports).toHaveLength(0);

    vi.spyOn(reportsApi, 'download').mockResolvedValueOnce({ ok: false } as never);
    await act(async () => {
      await hook.downloadReport('rep-1', 'csv');
    });
    expect(hook.error).toBe('Failed to download report');

    vi.spyOn(reportsApi, 'delete').mockRejectedValueOnce(new Error('del err'));
    await act(async () => { deleted = await hook.deleteReport('rep-1'); });
    expect(deleted).toBe(false);

    act(() => root.unmount());
    el.remove();
  });
});
