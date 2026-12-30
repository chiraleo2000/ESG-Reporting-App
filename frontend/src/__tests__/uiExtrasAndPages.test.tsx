import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from '@/components/ui/Toast';
import { Modal, ModalFooter, ConfirmModal } from '@/components/ui/Modal';
import {
  EmptyState,
  EmptyProjects,
  EmptyActivities,
  EmptyReports,
  EmptyCalculations,
  EmptyTeam,
} from '@/components/ui/EmptyState';
import { FileUpload } from '@/components/ui/FileUpload';
import { Sidebar } from '@/components/layout/Sidebar';
import { HelpGuide } from '@/pages/HelpGuide';
import { AIAssistant } from '@/pages/AIAssistant';
import { SecurityAlerts } from '@/pages/SecurityAlerts';
import { Signatures } from '@/pages/Signatures';
import { DataImport } from '@/pages/DataImport';
import { Projects } from '@/pages/Projects';
import { Settings } from '@/pages/Settings';
import { Login } from '@/pages/Login';
import App from '@/App';
import { useAppStore } from '@/store/appStore';
import { useThemeStore } from '@/store/themeStore';
import {
  agentApi,
  authApi,
  calculationsApi,
  filesApi,
  healthCheck,
  projectsApi,
  reportsApi,
  securityApi,
  signaturesApi,
} from '@/lib/api';
import * as apiModule from '@/lib/api';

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

describe('Extra UI components & previously uncovered pages', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
    useThemeStore.setState({ theme: 'light', sidebarCollapsed: false });
    useAppStore.setState({
      user: { id: 'u-1', name: 'Engineer', email: 'eng@esg.local', role: 'owner', organization: 'BioMill' },
      token: 'tok-1',
      refreshToken: 'ref-1',
      isAuthenticated: true,
      projects: [{ id: 'p-1', name: 'Biomass Mill', baselineYear: 2023, reportingYear: 2026, status: 'active', standards: ['CBAM'], createdAt: '', updatedAt: '' }],
      currentProject: { id: 'p-1', name: 'Biomass Mill', baselineYear: 2023, reportingYear: 2026, status: 'active', standards: ['CBAM'], createdAt: '', updatedAt: '' },
    });
  });

  it('exercises ToastProvider, addToast, dismiss button, and outside-provider error', () => {
    let addFn!: ReturnType<typeof useToast>['addToast'];
    const Trigger = () => {
      const { addToast } = useToast();
      addFn = addToast;
      return null;
    };
    const { container, unmount } = mount(
      <ToastProvider>
        <Trigger />
      </ToastProvider>
    );

    act(() => {
      addFn({ type: 'success', title: 'Saved activity', description: 'Row persisted', duration: 0 });
      addFn({ type: 'error', title: 'Validation issue', duration: 0 });
      addFn({ type: 'warning', title: 'Check GWP', duration: 0 });
      addFn({ type: 'info', title: 'Sync ready', duration: 0 });
    });
    expect(container.textContent).toContain('Saved activity');
    expect(container.textContent).toContain('Validation issue');

    const closeBtns = container.querySelectorAll('button');
    expect(closeBtns.length).toBeGreaterThan(0);
    act(() => closeBtns[0].click());
    expect(container.textContent).not.toContain('Saved activity');
    unmount();

    const BadProbe = () => {
      useToast();
      return null;
    };
    expect(() => mount(<BadProbe />)).toThrow('useToast must be used within a ToastProvider');
  });

  it('exercises Modal, ModalFooter, ConfirmModal, and EmptyState variants', () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();
    const { container, unmount } = mount(
      <div>
        <Modal isOpen title="Inspect" description="Details" onClose={onClose}>
          <p>Modal content</p>
          <ModalFooter>
            <button type="button" onClick={onClose}>Done</button>
          </ModalFooter>
        </Modal>
        <ConfirmModal isOpen title="Delete?" message="Permanent action" onClose={onClose} onConfirm={onConfirm} variant="danger" />
        <EmptyProjects onAdd={onConfirm} />
        <EmptyActivities onAdd={onConfirm} />
        <EmptyReports onGenerate={onConfirm} />
        <EmptyCalculations onCalculate={onConfirm} />
        <EmptyTeam onInvite={onConfirm} />
        <EmptyState title="Minimal" variant="minimal" />
      </div>
    );

    expect(container.textContent).toContain('Modal content');
    expect(container.textContent).toContain('Permanent action');
    expect(container.textContent).toContain('No projects yet');

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(onClose).toHaveBeenCalled();
    unmount();
  });

  it('exercises FileUpload selection and HelpGuide rendering', () => {
    const onUpload = vi.fn();
    const { container, unmount } = mount(
      <MemoryRouter>
        <FileUpload onUpload={onUpload} maxSize={1} />
        <HelpGuide />
        <Sidebar />
      </MemoryRouter>
    );

    expect(container.textContent).toContain('Drag and drop files here');
    expect(container.textContent).toContain('Help');

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const bigFile = new File([new Uint8Array(2 * 1024 * 1024)], 'huge.csv', { type: 'text/csv' });
    Object.defineProperty(input, 'files', { value: [bigFile], configurable: true });
    act(() => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.textContent).toContain('huge.csv');
    unmount();
  });

  it('exercises AIAssistant, SecurityAlerts, Signatures, DataImport, Projects, Settings, Login, and App', async () => {
    vi.spyOn(apiModule, 'healthCheck').mockResolvedValue(true);
    vi.spyOn(agentApi, 'status').mockResolvedValue({
      success: true,
      data: { configured: false, provider: 'none', model: null, source: 'none' },
    });
    vi.spyOn(securityApi, 'getSummary').mockResolvedValue({
      success: true,
      data: { total: 2, unresolved: 1, bySeverity: { high: 1 }, recentLast24h: 1 },
    } as never);
    vi.spyOn(securityApi, 'getAlerts').mockResolvedValue({
      success: true,
      data: [
        {
          id: 'al-1',
          alertType: 'bruteforce',
          severity: 'high',
          title: 'Repeated failures',
          description: 'Multiple bad logins',
          resolved: false,
          createdAt: '2026-11-29T10:00:00Z',
        },
      ],
    } as never);
    vi.spyOn(securityApi, 'resolveAlert').mockResolvedValue({ success: true } as never);
    vi.spyOn(signaturesApi, 'getByProject').mockResolvedValue({
      success: true,
      data: [{ id: 'sig-1', reportId: 'r-1', standard: 'cbam', signatureType: 'approval', signer: { name: 'Auditor', email: 'aud@esg.local' }, createdAt: '2026-11-29' }],
    } as never);
    vi.spyOn(reportsApi, 'getByProject').mockResolvedValue({
      success: true,
      data: [{ id: 'r-1', title: 'CBAM Report', standard: 'cbam' }],
    } as never);
    vi.spyOn(filesApi, 'listByProject').mockResolvedValue({ success: true, data: [] } as never);
    vi.spyOn(projectsApi, 'getAll').mockResolvedValue({
      success: true,
      data: [
        {
          id: 'p-1',
          name: 'Sugar Plant',
          description: 'Bagasse CHP',
          organization: 'BioMill',
          industry: 'manufacturing',
          country: 'TH',
          baselineYear: 2023,
          reportingYear: 2026,
          status: 'active',
          standards: ['CBAM'],
          createdAt: '2026-01-01',
          updatedAt: '2026-11-29',
        },
      ],
    } as never);
    vi.spyOn(calculationsApi, 'getTotals').mockResolvedValue({
      success: true,
      data: { scope1: 1200, scope2: 300, scope3: 100, total: 1600, activityCount: 5 },
    } as never);
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue({
      success: true,
      data: { user: { id: 'u-1', name: 'Engineer', email: 'eng@esg.local', role: 'owner', mfaEnabled: false } },
    } as never);
    vi.spyOn(projectsApi, 'getMembers').mockResolvedValue({
      success: true,
      data: [{ userId: 'u-1', name: 'Engineer', email: 'eng@esg.local', role: 'owner' }],
    } as never);

    const { container, unmount } = mount(
      <ToastProvider>
        <MemoryRouter>
          <AIAssistant />
          <SecurityAlerts />
          <Signatures />
          <DataImport />
          <Projects />
          <Settings />
        </MemoryRouter>
      </ToastProvider>
    );
    await flushPromises();
    await flushPromises();

    expect(container.textContent).toContain('Repeated failures');
    expect(container.textContent).toContain('Sugar Plant');

    const resolveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Resolve')
    );
    if (resolveBtn) {
      await act(async () => {
        resolveBtn.click();
      });
    }
    unmount();

    const loginMount = mount(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );
    await flushPromises();
    expect(loginMount.container.textContent).toContain('Sign In');
    const signInBtn = Array.from(loginMount.container.querySelectorAll('button')).find((b) =>
      b.getAttribute('type') === 'submit'
    );
    if (signInBtn) {
      act(() => signInBtn.click());
      expect(loginMount.container.textContent).toContain('Email is required');
    }
    loginMount.unmount();

    const appMount = mount(<App />);
    await flushPromises();
    await flushPromises();
    await flushPromises();
    expect(appMount.container.innerHTML.length).toBeGreaterThan(0);
    appMount.unmount();
  }, 15000);
});
