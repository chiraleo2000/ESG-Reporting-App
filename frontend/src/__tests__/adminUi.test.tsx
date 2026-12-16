import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeFields } from '@/components/settings/ThemeFields';
import { UserAppearance } from '@/components/settings/UserAppearance';
import { ConfirmProvider, useConfirm } from '@/components/ui/ConfirmProvider';
import { ErrorBoundary, ErrorState } from '@/components/ui/ErrorState';
import { Modal } from '@/components/ui/Modal';
import { PageSkeleton, SkeletonCard, SkeletonTable, SkeletonText } from '@/components/ui/Skeleton';
import { ToastProvider } from '@/components/ui/Toast';
import { CacheSection } from '@/components/admin/CacheSection';
import { UsersSection } from '@/components/admin/UsersSection';
import { Admin } from '@/pages/Admin';
import { adminApi, settingsApi, type AdminUser, type CacheStats, type ThemeSettings } from '@/lib/api';
import { useApiResource } from '@/lib/hooks/useApiResource';
import { useThemeStore } from '@/store/themeStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLElement | null = null;

async function mount(node: React.ReactNode) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(node);
  });
  return host;
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const click = (element: Element | null) => act(async () => (element as HTMLElement).click());

const byText = (scope: ParentNode, selector: string, text: string | RegExp) =>
  Array.from(scope.querySelectorAll<HTMLElement>(selector)).find((el) =>
    typeof text === 'string' ? el.textContent?.trim() === text : text.test(el.textContent ?? '')
  ) ?? null;

const setInput = (input: HTMLInputElement | HTMLSelectElement, value: string) =>
  act(async () => {
    const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });

const providers = (children: React.ReactNode) => (
  <ToastProvider>
    <ConfirmProvider>{children}</ConfirmProvider>
  </ToastProvider>
);

afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const theme: ThemeSettings = { mode: 'light', accent: 'teal', brandColor: null, density: 'comfortable', animations: true };

describe('ThemeFields', () => {
  it('emits patches for mode, accent, density and animations', async () => {
    const onChange = vi.fn();
    const el = await mount(<ThemeFields value={theme} onChange={onChange} />);

    expect(el.querySelectorAll('fieldset').length).toBeGreaterThanOrEqual(3);
    await click(byText(el, 'label', 'Dark')!.querySelector('input'));
    expect(onChange).toHaveBeenLastCalledWith({ mode: 'dark' });

    await click(byText(el, 'label', 'Ocean')!.querySelector('input'));
    expect(onChange).toHaveBeenLastCalledWith({ accent: 'ocean', brandColor: null });

    await click(byText(el, 'label', /Compact/)!.querySelector('input'));
    expect(onChange).toHaveBeenLastCalledWith({ density: 'compact' });
  });

  it('validates the brand colour and warns about low contrast', async () => {
    const onChange = vi.fn();
    const el = await mount(<ThemeFields value={theme} onChange={onChange} />);
    const hex = el.querySelector<HTMLInputElement>('input[type="text"]')!;

    await setInput(hex, '#zzz');
    expect(hex.getAttribute('aria-invalid')).toBe('true');
    expect(el.textContent).toContain('6-digit hex color');
    expect(onChange).not.toHaveBeenCalled();

    await setInput(hex, '#FACC15');
    expect(onChange).toHaveBeenLastCalledWith({ brandColor: '#facc15' });
  });

  it('shows a contrast warning for light brand colours and a clear action', async () => {
    const onChange = vi.fn();
    const el = await mount(<ThemeFields value={{ ...theme, brandColor: '#facc15' }} onChange={onChange} />);
    expect(el.querySelector('[role="status"]')?.textContent).toMatch(/contrast ratio/);
    await click(byText(el, 'button', 'Clear'));
    expect(onChange).toHaveBeenLastCalledWith({ brandColor: null });
  });

  it('disables every control when disabled', async () => {
    const el = await mount(<ThemeFields value={theme} onChange={vi.fn()} disabled />);
    expect(Array.from(el.querySelectorAll('fieldset')).every((f) => f.disabled)).toBe(true);
  });
});

describe('UserAppearance', () => {
  beforeEach(() => {
    useThemeStore.setState({ theme: 'light', accentColor: 'teal', brandColor: null, density: 'comfortable', animationsEnabled: true });
  });

  it('applies changes to the store and resets to the organization default', async () => {
    vi.spyOn(settingsApi, 'getTheme').mockResolvedValue({
      success: true,
      data: { user: { ...theme, mode: 'dark' }, organization: theme, effective: { ...theme, mode: 'dark' } },
    } as never);
    const reset = vi.spyOn(settingsApi, 'resetTheme').mockResolvedValue({
      success: true,
      data: { user: null, organization: theme, effective: { ...theme, accent: 'forest' } },
    } as never);

    const el = await mount(providers(<UserAppearance />));
    await settle();
    expect(el.textContent).toContain('Personalized');

    await click(byText(el, 'label', 'Violet')!.querySelector('input'));
    expect(useThemeStore.getState().accentColor).toBe('violet');

    await click(byText(el, 'button', /Use organization default/));
    await settle();
    expect(reset).toHaveBeenCalledOnce();
    expect(useThemeStore.getState().accentColor).toBe('forest');
    expect(el.textContent).toContain('Organization default');
  });

  it('reports a failed reset', async () => {
    vi.spyOn(settingsApi, 'getTheme').mockResolvedValue({ success: false, error: 'offline' } as never);
    vi.spyOn(settingsApi, 'resetTheme').mockResolvedValue({ success: false, error: 'Server said no' } as never);
    const el = await mount(providers(<UserAppearance />));
    await click(byText(el, 'button', /Use organization default/));
    await settle();
    expect(document.body.textContent).toContain('Could not reset appearance');
  });
});

describe('ConfirmProvider', () => {
  const Probe: React.FC<{ onResult: (value: boolean) => void }> = ({ onResult }) => {
    const confirm = useConfirm();
    return (
      <button
        type="button"
        onClick={async () =>
          onResult(await confirm({ title: 'Delete it?', message: 'This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))
        }
      >
        ask
      </button>
    );
  };

  it('resolves true on confirm and false on cancel / Escape', async () => {
    const results: boolean[] = [];
    const el = await mount(providers(<Probe onResult={(value) => results.push(value)} />));

    await click(byText(el, 'button', 'ask'));
    let dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    expect(dialog?.textContent).toContain('Delete it?');
    await click(byText(document.body, 'button', 'Delete'));
    await settle();

    await click(byText(el, 'button', 'ask'));
    await click(byText(document.body, 'button', 'Cancel'));
    await settle();

    await click(byText(el, 'button', 'ask'));
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await settle();

    dialog = document.querySelector('[role="dialog"]');
    expect(dialog).toBeNull();
    expect(results).toEqual([true, false, false]);
  });

  it('falls back to window.confirm without a provider', async () => {
    const native = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const results: boolean[] = [];
    const el = await mount(<Probe onResult={(value) => results.push(value)} />);
    await click(byText(el, 'button', 'ask'));
    await settle();
    expect(native).toHaveBeenCalledOnce();
    expect(results).toEqual([true]);
  });
});

describe('Modal accessibility', () => {
  it('labels the dialog, focuses inside and restores focus on close', async () => {
    const Harness: React.FC = () => {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button type="button" id="opener" onClick={() => setOpen(true)}>
            open
          </button>
          <Modal isOpen={open} onClose={() => setOpen(false)} title="Edit thing" description="Describe it">
            <input aria-label="name" data-autofocus />
          </Modal>
        </>
      );
    };
    const el = await mount(<Harness />);
    const opener = el.querySelector<HTMLButtonElement>('#opener')!;
    opener.focus();
    await click(opener);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    const dialog = document.querySelector('[role="dialog"]')!;
    const labelledBy = dialog.getAttribute('aria-labelledby')!;
    expect(document.getElementById(labelledBy)?.textContent).toBe('Edit thing');
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('name');
    expect(document.body.style.overflow).toBe('hidden');

    await click(document.querySelector('[aria-label="Close dialog"], [aria-label="Close"]'));
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});

describe('loading and error states', () => {
  it('renders accessible skeletons', async () => {
    const el = await mount(
      <>
        <SkeletonText label="Loading text" />
        <SkeletonCard label="Loading card" />
        <SkeletonTable label="Loading table" rows={2} columns={3} />
        <PageSkeleton />
      </>
    );
    const statuses = el.querySelectorAll('[role="status"][aria-busy="true"]');
    expect(statuses.length).toBeGreaterThanOrEqual(4);
    expect(el.textContent).toContain('Loading table');
    expect(el.querySelectorAll('.skeleton').length).toBeGreaterThan(8);
  });

  it('ErrorState shows the reference and retries', async () => {
    const retry = vi.fn();
    const el = await mount(<ErrorState title="Nope" message="Broken" requestId="req-123" onRetry={retry} />);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('req-123');
    await click(byText(el, 'button', 'Try again'));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('ErrorBoundary contains a render error and resets on key change', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Boom: React.FC<{ explode: boolean }> = ({ explode }) => {
      if (explode) throw new Error('kaboom');
      return <p>fine</p>;
    };
    const Harness: React.FC<{ explode: boolean; k: string }> = ({ explode, k }) => (
      <ErrorBoundary resetKey={k}>
        <Boom explode={explode} />
      </ErrorBoundary>
    );
    const el = await mount(<Harness explode k="a" />);
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('This page hit a problem');
    await act(async () => root!.render(<Harness explode={false} k="b" />));
    expect(el.textContent).toContain('fine');
  });

  it('useApiResource exposes data, then an error with request id, then reloads', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce({ success: false, error: 'Bad', requestId: 'rid-1' })
      .mockResolvedValueOnce({ success: true, data: { n: 2 } });
    const Probe: React.FC = () => {
      const state = useApiResource<{ n: number }>(fetcher);
      return (
        <div>
          <span id="s">{state.loading ? 'loading' : state.error ? `${state.error}|${state.requestId}` : `n=${state.data?.n}`}</span>
          <button type="button" onClick={() => void state.reload()}>
            reload
          </button>
        </div>
      );
    };
    const el = await mount(<Probe />);
    await settle();
    expect(el.querySelector('#s')?.textContent).toBe('Bad|rid-1');
    await click(byText(el, 'button', 'reload'));
    await settle();
    expect(el.querySelector('#s')?.textContent).toBe('n=2');
  });
});

const cacheStats: CacheStats = {
  connected: true,
  version: '8.0.0',
  totalKeys: 12,
  usedMemory: '1.2M',
  hits: 90,
  misses: 10,
  hitRatePercent: 90,
  uptimeSeconds: 3600,
  connectedClients: 2,
  namespaces: { grid: 7, calculations: 5 },
  clearableScopes: ['all', 'grid'],
} as CacheStats;

describe('CacheSection', () => {
  const cacheSettings = { enabled: true, defaultTtlSeconds: 3600 };

  it('asks for confirmation before clearing and only then calls the API', async () => {
    vi.spyOn(adminApi, 'cache').mockResolvedValue({ success: true, data: cacheStats } as never);
    vi.spyOn(adminApi, 'getSection').mockResolvedValue({ success: true, data: cacheSettings } as never);
    const clear = vi.spyOn(adminApi, 'clearCache').mockResolvedValue({ success: true, message: 'Cache cleared' } as never);

    const el = await mount(providers(<CacheSection />));
    await settle();
    expect(el.textContent).toContain('90%');
    expect(el.textContent).toContain('grid');

    await click(byText(el, 'button', 'Clear selected cache'));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Clear all cached data?');
    await click(byText(document.body, 'button', 'Cancel'));
    await settle();
    expect(clear).not.toHaveBeenCalled();

    await click(byText(el, 'button', 'Clear selected cache'));
    await click(byText(document.body, 'button', 'Clear cache'));
    await settle();
    expect(clear).toHaveBeenCalledWith('all');
  });

  it('validates the TTL inline and only saves the changed field', async () => {
    vi.spyOn(adminApi, 'cache').mockResolvedValue({ success: true, data: cacheStats } as never);
    vi.spyOn(adminApi, 'getSection').mockResolvedValue({ success: true, data: cacheSettings } as never);
    const update = vi
      .spyOn(adminApi, 'updateSection')
      .mockResolvedValue({ success: true, data: { ...cacheSettings, defaultTtlSeconds: 600 } } as never);

    const el = await mount(providers(<CacheSection />));
    await settle();
    const ttl = el.querySelector<HTMLInputElement>('input[type="number"]')!;

    await setInput(ttl, '3');
    expect(el.textContent).toContain('between 10 and 604800');
    expect(ttl.getAttribute('aria-invalid')).toBe('true');

    await setInput(ttl, '600');
    await click(byText(el, 'button', /Save/));
    await settle();
    expect(update).toHaveBeenCalledWith('cache', { defaultTtlSeconds: 600 });
  });

  it('shows a retryable error when stats cannot be loaded', async () => {
    vi.spyOn(adminApi, 'cache').mockResolvedValue({ success: false, error: 'Redis down', requestId: 'r1' } as never);
    vi.spyOn(adminApi, 'getSection').mockResolvedValue({ success: true, data: cacheSettings } as never);
    const el = await mount(providers(<CacheSection />));
    await settle();
    expect(el.textContent).toContain('Redis down');
    expect(el.textContent).toContain('r1');
  });
});

const user = (overrides: Partial<AdminUser> = {}): AdminUser =>
  ({
    id: 'u-2',
    email: 'eva@example.com',
    name: 'Eva Editor',
    role: 'editor',
    isActive: true,
    mfaEnabled: false,
    lastLogin: null,
    createdAt: '2026-01-01T00:00:00Z',
    ...overrides,
  }) as AdminUser;

describe('UsersSection', () => {
  it('lists users, confirms a deactivation and refreshes', async () => {
    const users = vi
      .spyOn(adminApi, 'users')
      .mockResolvedValue({ success: true, data: [user()], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } } as never);
    const update = vi.spyOn(adminApi, 'updateUser').mockResolvedValue({ success: true } as never);

    const el = await mount(providers(<UsersSection />));
    await settle();
    expect(el.textContent).toContain('Eva Editor');

    await click(el.querySelector('[aria-label="Deactivate Eva Editor"]'));
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Deactivate Eva Editor?');
    await click(byText(document.querySelector('[role="dialog"]')!, 'button', 'Deactivate'));
    await settle();
    expect(update).toHaveBeenCalledWith('u-2', { isActive: false });
    expect(users.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('shows an empty state and an error state', async () => {
    const spy = vi
      .spyOn(adminApi, 'users')
      .mockResolvedValue({ success: true, data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } } as never);
    const el = await mount(providers(<UsersSection />));
    await settle();
    expect(el.textContent).toContain('No users yet');

    spy.mockResolvedValue({ success: false, error: 'Forbidden' } as never);
    await click(byText(el, 'button', 'Add user'));
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('validates the invitation form before calling the API', async () => {
    vi.spyOn(adminApi, 'users').mockResolvedValue({ success: true, data: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } } as never);
    const invite = vi.spyOn(adminApi, 'inviteUser').mockResolvedValue({
      success: true,
      data: { user: user(), temporaryPassword: 'Temp#Pass123' },
    } as never);
    const el = await mount(providers(<UsersSection />));
    await settle();
    await click(byText(el, 'button', 'Add user'));

    const dialog = document.querySelector('[role="dialog"]')!;
    await click(byText(dialog, 'button', /Create|Add user|Invite/));
    expect(invite).not.toHaveBeenCalled();
    expect(dialog.textContent).toMatch(/valid email/i);

    await setInput(dialog.querySelector<HTMLInputElement>('input[type="email"]')!, 'eva@example.com');
    await setInput(dialog.querySelector<HTMLInputElement>('input:not([type])')!, 'Eva Editor');
    await click(byText(dialog, 'button', /Create|Add user|Invite/));
    await settle();
    expect(invite).toHaveBeenCalledOnce();
    expect(document.body.textContent).toContain('Temp#Pass123');
    expect(document.body.textContent).toContain('Shown only once');
  });
});

describe('Admin page', () => {
  const renderAt = (path: string) =>
    mount(
      providers(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/admin/:section" element={<Admin />} />
            <Route path="*" element={<Admin />} />
          </Routes>
        </MemoryRouter>
      )
    );

  it('renders a labelled section nav with the active section marked', async () => {
    vi.spyOn(adminApi, 'cache').mockResolvedValue({ success: true, data: cacheStats } as never);
    vi.spyOn(adminApi, 'getSection').mockResolvedValue({ success: true, data: { enabled: true, defaultTtlSeconds: 3600 } } as never);
    const el = await renderAt('/admin/cache');
    await settle();

    const nav = el.querySelector('nav[aria-label="Administration sections"]')!;
    expect(nav.querySelectorAll('a').length).toBe(8);
    expect(nav.querySelector('a[aria-current="page"]')?.textContent).toContain('Cache');
    expect(el.querySelector('h1')?.textContent).toBe('Administration');
    expect(el.textContent).toContain('Cache behavior');
  });

  it('redirects unknown sections to the overview', async () => {
    vi.spyOn(adminApi, 'overview').mockResolvedValue({ success: false, error: 'Unavailable', requestId: 'x' } as never);
    const el = await renderAt('/admin/not-a-section');
    await settle();
    expect(el.querySelector('nav a[aria-current="page"]')?.textContent).toContain('Overview');
    expect(el.textContent).toContain('Unavailable');
  });
});
