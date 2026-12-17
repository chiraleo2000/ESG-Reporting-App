import type { ReactNode } from 'react';

interface FormMessageProps {
  /** true = success/confirmation (announced politely), false = error (announced assertively). */
  ok: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Inline result message for a form action. Success uses <output> (implicit role "status",
 * live region); errors use role="alert".
 */
export function FormMessage({ ok, children, className = '' }: Readonly<FormMessageProps>) {
  const classes = `text-sm ${ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'} ${className}`.trim();
  if (ok) return <output className={classes}>{children}</output>;
  return (
    <p role="alert" className={classes}>
      {children}
    </p>
  );
}
