import React from 'react';
import { clsx } from 'clsx';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface ErrorStateProps {
  title?: string;
  message?: string;
  /** Request/trace id to quote when contacting support. */
  requestId?: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

/** Friendly, recoverable error panel with an optional retry action. */
export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Something went wrong',
  message = 'We could not load this. Check your connection and try again.',
  requestId,
  onRetry,
  retryLabel = 'Try again',
  className,
}) => (
  <div
    role="alert"
    className={clsx(
      'flex flex-col items-center justify-center rounded-xl border border-error-500/30 bg-red-50/60 px-6 py-10 text-center dark:border-red-900/60 dark:bg-red-950/20',
      className
    )}
  >
    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300">
      <AlertTriangle className="h-6 w-6" aria-hidden="true" />
    </div>
    <h2 className="text-base font-semibold text-earth-900 dark:text-earth-100">{title}</h2>
    <p className="mt-1 max-w-md text-sm text-earth-600 dark:text-earth-300">{message}</p>
    {requestId && (
      <p className="mt-2 font-mono text-xs text-earth-500 dark:text-earth-400">Reference: {requestId}</p>
    )}
    {onRetry && (
      <Button
        variant="outline"
        size="sm"
        className="mt-5"
        icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
        onClick={onRetry}
      >
        {retryLabel}
      </Button>
    )}
  </div>
);

interface BoundaryProps {
  children: React.ReactNode;
  /** Changing this value resets the boundary (e.g. the current pathname). */
  resetKey?: string;
}

interface BoundaryState {
  error: Error | null;
}

/** Catches render errors in a route so one broken page never blanks the whole app. */
export class ErrorBoundary extends React.Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidUpdate(previous: BoundaryProps) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <ErrorState
        title="This page hit a problem"
        message="The rest of the app is still working. You can retry, or pick another section from the menu."
        onRetry={() => this.setState({ error: null })}
      />
    );
  }
}
