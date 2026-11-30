import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AirQualityPM, parseParticulateCsv } from '@/pages/AirQualityPM';
import { particulatesApi } from '@/lib/api';
import { useAppStore } from '@/store/appStore';
import {
  THAILAND_PCD_LIMITS,
  formatDustConcentration,
  formatParticulateMass,
} from '@/lib/carbonFormat';

function mount(node: React.ReactNode) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function flushPromises() {
  return act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('AirQualityPM & Clean Air Act PM2.5 / PM10 accounting', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    useAppStore.setState({
      user: { id: 'u-1', name: 'Engineer', email: 'eng@esg.local', role: 'owner' },
      token: 'tok',
      isAuthenticated: true,
      currentProject: {
        id: 'p-1',
        name: 'Sugar Mill CHP',
        baselineYear: 2023,
        reportingYear: 2026,
        status: 'active',
        standards: ['thai_esg'],
        createdAt: '',
        updatedAt: '',
      },
      projects: [],
    });
  });

  it('formats particulate mass and ambient dust concentration cleanly', () => {
    expect(THAILAND_PCD_LIMITS.pm25_24h).toBe(37.5);
    expect(THAILAND_PCD_LIMITS.pm10_24h).toBe(120);
    expect(formatParticulateMass(1500)).toBe('1.500 t');
    expect(formatParticulateMass(12.345)).toBe('12.345 kg');
    expect(formatParticulateMass(0.005)).toBe('5.00 g');
    expect(formatDustConcentration(28.4)).toBe('28.4 µg/m³');
    expect(formatDustConcentration(null)).toBe('—');
  });

  it('parses ambient average and stack CEMS CSV datasets cleanly', () => {
    const csv = [
      'station_name,measurement_type,pm25_ug_m3,pm10_ug_m3,stack_pm_mg_nm3,stack_flow_nm3_hr,operating_hours,control_technology,data_source',
      'Gate Sensor,ambient_24h,31.2,78.5,,,,,PCD-Sensor',
      'Boiler #1,stack_cems,,,40,25000,720,wet_scrubber,CEMS',
    ].join('\n');
    const rows = parseParticulateCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].stationName).toBe('Gate Sensor');
    expect(rows[0].pm25UgM3).toBe(31.2);
    expect(rows[1].stackPmMgNm3).toBe(40);
    expect(rows[1].controlTechnology).toBe('wet_scrubber');
    expect(parseParticulateCsv('only_header')).toEqual([]);
  });

  it('renders AirQualityPM, estimates process PM, switches tabs, records monitoring entry, and imports CSV', async () => {
    vi.spyOn(particulatesApi, 'getStandards').mockResolvedValue({
      success: true,
      data: {
        emissionFactors: [
          { id: 'bagasse_boiler', processName: 'Bagasse Boiler', activityType: 'stationary_combustion', unit: 'tonne', pm10FactorKg: 7.8, pm25FactorKg: 4.2, source: 'AP-42', defaultControl: 'wet_scrubber' },
        ],
        controlTechnologies: [
          { id: 'wet_scrubber', name: 'Wet Scrubber', pm10EfficiencyPct: 95, pm25EfficiencyPct: 85, description: 'Scrubber' },
        ],
      },
    } as never);
    vi.spyOn(particulatesApi, 'getProjectSummary').mockResolvedValue({
      success: true,
      data: {
        projectId: 'p-1',
        activityCount: 4,
        calculatedActivityCount: 4,
        measurementCount: 1,
        activityPm25Kg: 120,
        activityPm10Kg: 260,
        stackPm25Kg: 24,
        stackPm10Kg: 34,
        totalPm25Kg: 144,
        totalPm10Kg: 294,
        totalPm25Tonnes: 0.144,
        totalPm10Tonnes: 0.294,
        ambientAverage: {
          pm25UgM3: 24.5,
          pm10UgM3: 68.2,
          sampleCount: 1,
          compliance: { overallStatus: 'compliant', pm25: { status: 'compliant', ratioToPcdPct: 65.3 }, pm10: { status: 'compliant', ratioToPcdPct: 56.8 } },
        },
        byActivityType: [],
      },
    } as never);
    vi.spyOn(particulatesApi, 'listMeasurements').mockResolvedValue({
      success: true,
      data: [
        {
          id: 'm-1',
          stationName: 'North Perimeter',
          measurementType: 'ambient_24h',
          pm25UgM3: 24.5,
          pm10UgM3: 68.2,
          stackPmMgNm3: null,
          stackFlowNm3Hr: null,
          operatingHours: null,
          pm25KgEstimated: null,
          pm10KgEstimated: null,
          controlTechnology: 'none',
          dataSource: 'PCD-Sensor',
          periodStart: null,
          periodEnd: null,
          compliance: { overallStatus: 'compliant' },
          createdAt: '2026-11-30T00:00:00Z',
        },
      ],
    } as never);
    vi.spyOn(particulatesApi, 'estimate').mockResolvedValue({
      success: true,
      data: {
        factorId: 'bagasse_boiler',
        matchedProcess: 'Bagasse Boiler',
        source: 'AP-42',
        unit: 'tonne',
        pm25FactorKg: 4.2,
        pm10FactorKg: 7.8,
        pm25ControlEfficiencyPct: 85,
        pm10ControlEfficiencyPct: 95,
        uncontrolledPm25Kg: 4200,
        uncontrolledPm10Kg: 7800,
        pm25Kg: 630,
        pm10Kg: 390,
        pm25Formula: '1000 × 4.2 × (1 - 85/100) = 630 kg PM2.5',
        pm10Formula: '1000 × 7.8 × (1 - 95/100) = 390 kg PM10',
      },
    } as never);
    vi.spyOn(particulatesApi, 'createMeasurement').mockResolvedValue({ success: true, data: {} } as never);
    vi.spyOn(particulatesApi, 'importMeasurements').mockResolvedValue({ success: true, data: { importedCount: 2 } } as never);
    vi.spyOn(particulatesApi, 'calculateProjectAll').mockResolvedValue({ success: true, data: { updatedCount: 4 } } as never);

    const { container, unmount } = mount(
      <MemoryRouter>
        <AirQualityPM />
      </MemoryRouter>
    );
    await flushPromises();
    await flushPromises();

    expect(container.textContent).toContain('Particulate Matter Accounting (PM2.5 & PM10)');
    expect(container.textContent).toContain('144.00 kg');
    expect(container.textContent).toContain('24.5 µg/m³');

    const estBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Estimate PM2.5')
    );
    expect(estBtn).toBeTruthy();
    await act(async () => {
      estBtn!.click();
    });
    await flushPromises();
    expect(container.textContent).toContain('630.00 kg');

    const recalcBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Recalculate Project PM')
    );
    await act(async () => {
      recalcBtn!.click();
    });
    await flushPromises();
    expect(particulatesApi.calculateProjectAll).toHaveBeenCalledWith('p-1');

    const importTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes('Import Dust Averages')
    ) as HTMLElement;
    act(() => importTab.click());
    const importBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Import Measurements')
    );
    await act(async () => {
      importBtn!.click();
    });
    await flushPromises();
    expect(particulatesApi.importMeasurements).toHaveBeenCalledTimes(1);

    unmount();
  });
});
