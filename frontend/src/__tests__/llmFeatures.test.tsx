import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AIAssistant } from '@/pages/AIAssistant';
import { Analytics } from '@/pages/Analytics';
import { Reports } from '@/pages/Reports';
import { ToastProvider } from '@/components/ui/Toast';
import { ConfirmProvider } from '@/components/ui/ConfirmProvider';
import { useAppStore } from '@/store/appStore';
import { agentApi, calculationsApi, goalsApi, projectsApi, reportsApi } from '@/lib/api';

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

const project = {
  id: 'p-1',
  name: 'Biomass Mill',
  baselineYear: 2023,
  reportingYear: 2026,
  status: 'active' as const,
  standards: ['CBAM'],
  createdAt: '',
  updatedAt: '',
};

const fallbackAnswer = {
  content: 'Non-LLM summary for Biomass Mill. Official calculated total: 12 kgCO2e',
  metrics: {
    totalEmissionsKg: 12,
    calculatedCount: 2,
    pendingCount: 0,
    activityCount: 2,
    byScope: [],
    byCategory: [],
    byYear: [],
    byMonth: [],
  },
  meta: {
    llmUsed: false,
    source: 'fallback' as const,
    provider: null,
    model: null,
    advisory: true as const,
    signed: false as const,
    submitted: false as const,
    reason: 'No LLM provider is configured. Showing a non-LLM summary from project data.',
  },
};

describe('LLM UI states', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    useAppStore.setState({
      user: { id: 'u-1', name: 'Engineer', email: 'eng@esg.local', role: 'owner' },
      token: 'tok-1',
      refreshToken: 'ref-1',
      isAuthenticated: true,
      projects: [project],
      currentProject: project,
    });
    vi.spyOn(agentApi, 'status').mockResolvedValue({
      success: true,
      data: { configured: false, provider: 'none', model: null, source: 'none' },
    });
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({ success: true, data: [project] } as never);
  });

  it('shows the unconfigured provider banner and a non-LLM chat fallback', async () => {
    vi.spyOn(agentApi, 'chat').mockResolvedValue({ success: true, data: fallbackAnswer });
    const { container, unmount } = mount(
      <MemoryRouter>
        <AIAssistant />
      </MemoryRouter>
    );
    await flushPromises();
    expect(container.textContent).toContain('No LLM provider is configured');

    const suggestion = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Summarize emissions trends')
    );
    await act(async () => suggestion?.click());
    const send = container.querySelector('button[aria-label="Send message"]') as HTMLButtonElement;
    await act(async () => {
      send.click();
    });
    await flushPromises();
    expect(agentApi.chat).toHaveBeenCalled();
    expect(container.textContent).toContain('Non-LLM');
    expect(container.textContent).toContain('Official calculated total');
    unmount();
  });

  it('shows a chat error when the backend call fails', async () => {
    vi.spyOn(agentApi, 'status').mockResolvedValue({
      success: true,
      data: { configured: true, provider: 'openai', model: 'gpt-4o-mini', source: 'database' },
    });
    vi.spyOn(agentApi, 'chat').mockResolvedValue({ success: false, error: 'The assistant could not answer.' });
    const { container, unmount } = mount(
      <MemoryRouter>
        <AIAssistant />
      </MemoryRouter>
    );
    await flushPromises();
    const suggestion = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('EU CBAM')
    );
    await act(async () => suggestion?.click());
    await act(async () => {
      (container.querySelector('button[aria-label="Send message"]') as HTMLButtonElement).click();
    });
    await flushPromises();
    expect(container.textContent).toContain('The assistant could not answer.');
    unmount();
  });

  it('runs analytics trend analysis and labels fallback output', async () => {
    vi.spyOn(calculationsApi, 'getTotals').mockResolvedValue({
      success: true,
      data: { scope1: 0, scope2: 0, scope3: 0, total: 0, activityCount: 0 },
    } as never);
    vi.spyOn(goalsApi, 'getAll').mockResolvedValue({ success: true, data: { goals: [] } } as never);
    vi.spyOn(agentApi, 'trends').mockResolvedValue({ success: true, data: fallbackAnswer });

    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/analytics']}>
        <Analytics />
      </MemoryRouter>
    );
    await flushPromises();
    await flushPromises();

    const insights = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('AI Insights'));
    await act(async () => insights?.click());
    const projectSelect = container.querySelector('select[aria-label="Project"]') as HTMLSelectElement;
    await act(async () => {
      projectSelect.value = 'p-1';
      projectSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flushPromises();
    const analyze = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Analyze trends'));
    await act(async () => analyze?.click());
    await flushPromises();
    expect(container.textContent).toContain('Non-LLM summary');
    unmount();
  });

  it('opens grounded analysis on the AI Insights route', async () => {
    vi.spyOn(calculationsApi, 'getTotals').mockResolvedValue({
      success: true,
      data: { scope1: 0, scope2: 0, scope3: 0, total: 0, activityCount: 0 },
    } as never);
    vi.spyOn(goalsApi, 'getAll').mockResolvedValue({ success: true, data: { goals: [] } } as never);

    const { container, unmount } = mount(
      <MemoryRouter initialEntries={['/analytics/ai']}>
        <Analytics />
      </MemoryRouter>
    );
    await flushPromises();
    await flushPromises();
    expect(container.textContent).toContain('Grounded trend and data analysis');
    unmount();
  });

  it('generates a custom narrative from the reports page', async () => {
    vi.spyOn(reportsApi, 'getByProject').mockResolvedValue({ success: true, data: [] } as never);
    vi.spyOn(agentApi, 'generateReport').mockResolvedValue({
      success: true,
      data: {
        ...fallbackAnswer,
        content: 'Executive narrative using official totals.',
        formatted: { content: 'Executive narrative using official totals.', mimeType: 'text/markdown', encoding: 'utf8', filename: 'mill.md' },
      },
    });

    const { container, unmount } = mount(
      <ToastProvider>
        <ConfirmProvider>
          <MemoryRouter>
            <Reports />
          </MemoryRouter>
        </ConfirmProvider>
      </ToastProvider>
    );
    await flushPromises();
    await flushPromises();

    const projectSelect = Array.from(container.querySelectorAll('select')).find((el) =>
      el.previousElementSibling?.textContent?.includes('Project') || el.parentElement?.textContent?.includes('Select project')
    ) as HTMLSelectElement | undefined;
    const selects = Array.from(container.querySelectorAll('select')) as HTMLSelectElement[];
    const narrativeProject = selects.find((el) => Array.from(el.options).some((o) => o.text === 'Select project...'));
    expect(narrativeProject || projectSelect).toBeTruthy();
    await act(async () => {
      const target = narrativeProject || projectSelect!;
      target.value = 'p-1';
      target.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const generate = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Generate narrative'));
    await act(async () => generate?.click());
    await flushPromises();
    expect(container.textContent).toContain('Executive narrative using official totals.');
    unmount();
  });
});
