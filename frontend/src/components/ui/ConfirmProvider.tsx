import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { ConfirmModal } from './Modal';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'info';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

/**
 * Promise-based replacement for window.confirm():
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: 'Delete report?', message: '…', variant: 'danger' }))) return;
 */
export const useConfirm = (): ConfirmFn => {
  const confirm = useContext(ConfirmContext);
  // Outside a provider (e.g. an isolated component test) fall back to the native dialog.
  return confirm ?? nativeConfirm;
};

const nativeConfirm: ConfirmFn = async ({ title, message }) =>
  typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`);

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((next) => {
    // A second request while one is open cancels the first.
    resolver.current?.(false);
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  }, []);

  const value = useMemo(() => confirm, [confirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <ConfirmModal
        isOpen={options !== null}
        onClose={() => settle(false)}
        onConfirm={() => settle(true)}
        title={options?.title ?? ''}
        message={options?.message ?? ''}
        confirmText={options?.confirmText ?? 'Confirm'}
        cancelText={options?.cancelText}
        variant={options?.variant ?? 'info'}
      />
    </ConfirmContext.Provider>
  );
};
