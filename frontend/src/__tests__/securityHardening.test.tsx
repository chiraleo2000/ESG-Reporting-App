import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';
import { Settings } from '@/pages/Settings';
import { ToastProvider } from '@/components/ui/Toast';
import { ConfirmProvider } from '@/components/ui/ConfirmProvider';
import { useAppStore } from '@/store/appStore';
import { authApi } from '@/lib/api';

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

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const owner = { id: 'u-1', email: 'owner@esg.local', name: 'Owner', role: 'owner', organization: 'BioMill' };
const viewer = { id: 'u-2', email: 'view@esg.local', name: 'Viewer', role: 'viewer' };

describe('frontend security hardening', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    useAppStore.getState().logout();
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue({
      success: true,
      data: { ...owner, company: 'BioMill' },
    } as never);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: true, data: [] }),
      })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    useAppStore.getState().logout();
  });

  it('sends unauthenticated visitors to login and keeps a token-less session out of protected routes', async () => {
    window.history.replaceState({}, '', '/dashboard');
    const anonymous = mount(<App />);
    await flush();
    expect(anonymous.container.textContent).toMatch(/Sign In|Email/i);
    anonymous.unmount();

    useAppStore.setState({
      user: owner,
      token: null,
      isAuthenticated: true,
    });
    window.history.replaceState({}, '', '/projects');
    const forged = mount(<App />);
    await flush();
    expect(forged.container.textContent).toMatch(/Sign In|Email/i);
    expect(useAppStore.getState().isAuthenticated).toBe(false);
    forged.unmount();
  });

  it('redirects authenticated users away from login and blocks non-owners from admin', async () => {
    useAppStore.setState({
      user: owner,
      token: 'tok-owner',
      refreshToken: 'ref-owner',
      isAuthenticated: true,
    });
    window.history.replaceState({}, '', '/login');
    const signedIn = mount(<App />);
    await flush();
    await flush();
    expect(signedIn.container.textContent).not.toMatch(/Create account/i);
    signedIn.unmount();

    useAppStore.setState({
      user: viewer,
      token: 'tok-viewer',
      refreshToken: 'ref-viewer',
      isAuthenticated: true,
    });
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue({
      success: true,
      data: { ...viewer, company: null },
    } as never);
    window.history.replaceState({}, '', '/admin/overview');
    const blocked = mount(<App />);
    await flush();
    await flush();
    expect(blocked.container.textContent).not.toContain('Administration');
    blocked.unmount();
  });

  it('logs out when /auth/me returns 401 and refreshes the stored role on success', async () => {
    useAppStore.setState({
      user: { ...owner, role: 'admin' },
      token: 'stale-token',
      isAuthenticated: true,
    });
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue({
      success: false,
      status: 401,
      error: 'expired',
    } as never);
    window.history.replaceState({}, '', '/dashboard');
    const expired = mount(<App />);
    await flush();
    expect(useAppStore.getState().token).toBeNull();
    expect(expired.container.textContent).toMatch(/Sign In|Email/i);
    expired.unmount();

    useAppStore.setState({
      user: { ...owner, role: 'viewer' },
      token: 'fresh-token',
      isAuthenticated: true,
    });
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue({
      success: true,
      data: { ...owner, company: 'BioMill' },
    } as never);
    window.history.replaceState({}, '', '/dashboard');
    const refreshed = mount(<App />);
    await flush();
    expect(useAppStore.getState().user?.role).toBe('owner');
    refreshed.unmount();
  });

  it('renders only safe otpauth MFA links', async () => {
    useAppStore.setState({
      user: owner,
      token: 'tok-owner',
      isAuthenticated: true,
    });
    vi.spyOn(authApi, 'getCurrentUser').mockResolvedValue({
      success: true,
      data: { ...owner, mfaEnabled: false, mfaRecommended: true },
    } as never);
    const setup = vi.spyOn(authApi, 'setupMfa');

    setup.mockResolvedValueOnce({
      success: true,
      data: { secret: 'SECRET', otpauthUrl: 'javascript:alert(1)' },
    } as never);
    const unsafe = mount(
      <MemoryRouter initialEntries={['/settings/security']}>
        <ToastProvider>
          <ConfirmProvider>
            <Settings />
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>
    );
    await flush();
    const setupButton = Array.from(unsafe.container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Set up authenticator')
    ) as HTMLButtonElement;
    await act(async () => setupButton.click());
    await flush();
    expect(unsafe.container.textContent).toContain('SECRET');
    expect(unsafe.container.textContent).not.toContain('Open otpauth link');
    expect(unsafe.container.querySelector('a[href^="javascript:"]')).toBeNull();
    unsafe.unmount();

    setup.mockResolvedValueOnce({
      success: true,
      data: { secret: 'SECRET2', otpauthUrl: 'otpauth://totp/ESG:owner?secret=SECRET2' },
    } as never);
    const safe = mount(
      <MemoryRouter initialEntries={['/settings/security']}>
        <ToastProvider>
          <ConfirmProvider>
            <Settings />
          </ConfirmProvider>
        </ToastProvider>
      </MemoryRouter>
    );
    await flush();
    const safeButton = Array.from(safe.container.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Set up authenticator')
    ) as HTMLButtonElement;
    await act(async () => safeButton.click());
    await flush();
    const link = safe.container.querySelector('a[href^="otpauth:"]') as HTMLAnchorElement | null;
    expect(link).not.toBeNull();
    expect(link?.getAttribute('rel')).toContain('noopener');
    expect(safe.container.textContent).toContain('Open otpauth link');
    safe.unmount();
  });
});
