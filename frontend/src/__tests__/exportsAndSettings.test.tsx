import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { csvEscape, toCsv, downloadCsv, downloadJson } from '@/lib/download';
import { DataExport } from '@/pages/DataExport';
import { Settings } from '@/pages/Settings';
import { ToastProvider } from '@/components/ui/Toast';
import { Calculations } from '@/pages/Calculations';
import { useAppStore } from '@/store/appStore';
import {
  activitiesApi,
  auditLogsApi,
  authApi,
  calculationsApi,
  emissionFactorsApi,
  projectsApi,
} from '@/lib/api';

function mount(node: React.ReactNode) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const buttonByText = (container: HTMLElement, text: string) =>
  Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes(text)) as HTMLButtonElement;

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

let store: Record<string, string>;
let createObjectURL: ReturnType<typeof vi.fn>;
let clicked: string[];

beforeEach(() => {
  store = {};
  (window.localStorage.getItem as ReturnType<typeof vi.fn>).mockImplementation((k: string) => store[k] ?? null);
  (window.localStorage.setItem as ReturnType<typeof vi.fn>).mockImplementation((k: string, v: string) => {
    store[k] = v;
  });
  (window.localStorage.removeItem as ReturnType<typeof vi.fn>).mockImplementation((k: string) => {
    delete store[k];
  });
  createObjectURL = vi.fn(() => 'blob:mock');
  Object.defineProperty(globalThis.URL, 'createObjectURL', { value: createObjectURL, configurable: true });
  Object.defineProperty(globalThis.URL, 'revokeObjectURL', { value: vi.fn(), configurable: true });
  clicked = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this.download);
  });
  vi.spyOn(projectsApi, 'getAll').mockResolvedValue({
    success: true,
    data: [{ id: 'p-1', name: 'Refinery A' }] as never,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('download helpers', () => {
  it('quotes fields and neutralises spreadsheet formulas', () => {
    expect(csvEscape('plain')).toBe('plain');
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvEscape('@cmd')).toBe("'@cmd");
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
    expect(csvEscape(-5)).toBe('-5');
    expect(toCsv([['a', 1], ['b', true]])).toBe('a,1\r\nb,true');
  });

  it('creates a downloadable file for csv and json', () => {
    downloadCsv('x.csv', [['a']]);
    downloadJson('x.json', { a: 1 });
    expect(clicked).toEqual(['x.csv', 'x.json']);
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });
});

describe('DataExport', () => {
  it('exports emission factors, records history and persists it', async () => {
    const getAll = vi.spyOn(emissionFactorsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [{ id: 'f1', name: 'Grid', factor: 0.45 }] as never,
    });
    const { container, unmount } = mount(<DataExport />);
    await flush();

    expect(container.textContent).toContain('No exports yet');
    act(() => buttonByText(container, 'Emission Factors').click());
    await act(async () => buttonByText(container, 'Export Selected Data').click());
    await flush();

    expect(getAll).toHaveBeenCalled();
    expect(clicked.some((name) => name.startsWith('emission-factors-'))).toBe(true);
    expect(container.textContent).toContain('Download started');
    expect(container.textContent).not.toContain('No exports yet');
    expect(JSON.parse(store['esg.exportHistory'])).toHaveLength(1);

    act(() => buttonByText(container, 'Clear history').click());
    expect(container.textContent).toContain('No exports yet');
    expect(JSON.parse(store['esg.exportHistory'])).toHaveLength(0);
    unmount();
  });

  it('requires a project for project-scoped exports', async () => {
    const audit = vi.spyOn(auditLogsApi, 'getAll');
    const { container, unmount } = mount(<DataExport />);
    await flush();

    act(() => buttonByText(container, 'Audit Logs').click());
    await act(async () => buttonByText(container, 'Export Selected Data').click());

    expect(container.textContent).toContain('Choose one project');
    expect(audit).not.toHaveBeenCalled();
    unmount();
  });

  it('exports activities as json and shows API errors without recording history', async () => {
    const getByProject = vi
      .spyOn(activitiesApi, 'getByProject')
      .mockResolvedValueOnce({ success: false, error: 'Boom' } as never)
      .mockResolvedValueOnce({ success: true, data: [{ id: 'a1' }] as never });
    const { container, unmount } = mount(<DataExport />);
    await flush();

    const selects = container.querySelectorAll('select');
    act(() => {
      const projectSelect = selects[0] as HTMLSelectElement;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(projectSelect, 'p-1');
      projectSelect.dispatchEvent(new Event('change', { bubbles: true }));
      const formatSelect = selects[1] as HTMLSelectElement;
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(formatSelect, 'json');
      formatSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    act(() => buttonByText(container, 'Activities Data').click());

    await act(async () => buttonByText(container, 'Export Selected Data').click());
    await flush();
    expect(container.textContent).toContain('Boom');
    expect(container.textContent).toContain('No exports yet');

    await act(async () => buttonByText(container, 'Export Selected Data').click());
    await flush();
    expect(getByProject).toHaveBeenCalledTimes(2);
    expect(clicked.some((name) => name.startsWith('activities-') && name.endsWith('.json'))).toBe(true);
    unmount();
  });
});

describe('Settings profile and data tabs', () => {
  beforeEach(() => {
    useAppStore.setState({
      user: { id: 'u1', email: 'jo@example.com', name: 'Jo Bloggs', role: 'owner', organization: 'Acme' },
      isAuthenticated: true,
    } as never);
  });

  it('saves the profile through the API and updates the store', async () => {
    const update = vi.spyOn(authApi, 'updateProfile').mockResolvedValue({ success: true } as never);
    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/settings/profile']}>
        <ToastProvider><Settings /></ToastProvider>
      </MemoryRouter>
    );
    await flush();

    const first = Array.from(container.querySelectorAll('input')).find((i) => i.value === 'Jo') as HTMLInputElement;
    setInputValue(first, 'Joanne');
    await act(async () => buttonByText(container, 'Save Changes').click());
    await flush();

    expect(update).toHaveBeenCalledWith({ name: 'Joanne Bloggs', company: 'Acme' });
    expect(useAppStore.getState().user?.name).toBe('Joanne Bloggs');
    expect(container.textContent).toContain('Profile saved');
    unmount();
  });

  it('shows the server error when the profile cannot be saved', async () => {
    vi.spyOn(authApi, 'updateProfile').mockResolvedValue({ success: false, error: 'name cannot be empty' } as never);
    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/settings/profile']}>
        <ToastProvider><Settings /></ToastProvider>
      </MemoryRouter>
    );
    await flush();
    await act(async () => buttonByText(container, 'Save Changes').click());
    await flush();
    expect(container.textContent).toContain('name cannot be empty');
    expect(useAppStore.getState().user?.name).toBe('Jo Bloggs');
    unmount();
  });

  it('persists notification and regional preferences on this device', async () => {
    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/settings/notifications']}>
        <ToastProvider><Settings /></ToastProvider>
      </MemoryRouter>
    );
    await flush();
    const boxes = container.querySelectorAll('input[type="checkbox"]');
    act(() => (boxes[0] as HTMLInputElement).click());
    act(() => buttonByText(container, 'Save Changes').click());
    const saved = JSON.parse(store['esg.preferences']);
    expect(saved.notifications.report_complete.email).toBe(false);
    expect(container.textContent).toContain('Preferences saved on this device');
    unmount();
  });

  it('exports projects from the data tab', async () => {
    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/settings/data']}>
        <ToastProvider><Settings /></ToastProvider>
      </MemoryRouter>
    );
    await flush();
    await act(async () => buttonByText(container, 'Export projects as CSV').click());
    await flush();
    expect(clicked).toContain('projects.csv');
    expect(container.textContent).toContain('Exported 1 project');
    unmount();
  });

  it('clears locally stored data after confirmation', async () => {
    store['esg.exportHistory'] = '[1]';
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/settings/data']}>
        <ToastProvider><Settings /></ToastProvider>
      </MemoryRouter>
    );
    await flush();
    await act(async () => buttonByText(container, 'Clear local data').click());
    await flush();
    expect(store['esg.exportHistory']).toBeUndefined();
    expect(container.textContent).toContain('Local data cleared');
    unmount();
  });
});

describe('Calculations batch run', () => {
  it('runs the real batch endpoint for the selected project', async () => {
    vi.spyOn(activitiesApi, 'getByProject').mockResolvedValue({ success: true, data: [] as never });
    vi.spyOn(calculationsApi, 'getHistory').mockResolvedValue({ success: true, data: {} as never });
    const calculateAll = vi
      .spyOn(calculationsApi, 'calculateAll')
      .mockResolvedValueOnce({ success: false, error: 'Calc failed' } as never)
      .mockResolvedValueOnce({ success: true } as never);

    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/calculations/batch']}>
        <Calculations />
      </MemoryRouter>
    );
    await flush();
    await flush();

    const select = container.querySelector('select') as HTMLSelectElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'p-1');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => buttonByText(container, 'Start Batch Calculation').click());
    await flush();
    expect(calculateAll).toHaveBeenCalledWith('p-1');
    expect(container.textContent).toContain('Calc failed');

    await act(async () => buttonByText(container, 'Start Batch Calculation').click());
    await flush();
    expect(container.textContent).toContain('Batch calculation completed');
    unmount();
  });
});
