import React from 'react';
import { clsx } from 'clsx';

interface SkeletonProps {
  className?: string;
  /** Pixel or CSS width, e.g. 120 or "40%". */
  width?: number | string;
  height?: number | string;
}

/** A single shimmering placeholder block (decorative, hidden from assistive tech). */
export const Skeleton: React.FC<SkeletonProps> = ({ className, width, height }) => (
  <div aria-hidden="true" className={clsx('skeleton h-4 w-full', className)} style={{ width, height }} />
);

interface SkeletonGroupProps {
  /** Accessible description announced while content loads. */
  label?: string;
  className?: string;
}

const Group: React.FC<React.PropsWithChildren<SkeletonGroupProps>> = ({
  label = 'Loading',
  className,
  children,
}) => (
  <div role="status" aria-live="polite" aria-busy="true" className={className}>
    <span className="sr-only">{label}…</span>
    {children}
  </div>
);

export const SkeletonText: React.FC<SkeletonGroupProps & { lines?: number }> = ({
  lines = 3,
  label,
  className,
}) => (
  <Group label={label} className={clsx('space-y-2.5', className)}>
    {Array.from({ length: lines }, (_, index) => (
      <Skeleton key={index} className={index === lines - 1 ? 'w-2/3' : undefined} />
    ))}
  </Group>
);

export const SkeletonCard: React.FC<SkeletonGroupProps> = ({ label, className }) => (
  <Group
    label={label}
    className={clsx(
      'rounded-xl border border-earth-200 bg-white p-5 shadow-card dark:border-earth-800 dark:bg-earth-900',
      className
    )}
  >
    <Skeleton className="mb-4 h-5 w-1/3" />
    <div className="space-y-2.5">
      <Skeleton />
      <Skeleton />
      <Skeleton className="w-2/3" />
    </div>
  </Group>
);

export const SkeletonTable: React.FC<SkeletonGroupProps & { rows?: number; columns?: number }> = ({
  rows = 5,
  columns = 4,
  label,
  className,
}) => (
  <Group label={label} className={clsx('space-y-3', className)}>
    <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {Array.from({ length: columns }, (_, c) => (
        <Skeleton key={c} className="h-3 w-1/2" />
      ))}
    </div>
    {Array.from({ length: rows }, (_, r) => (
      <div
        key={r}
        className="grid gap-4"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: columns }, (_, c) => (
          <Skeleton key={c} className="h-5" />
        ))}
      </div>
    ))}
  </Group>
);

/** Full-page placeholder used as the lazy-route Suspense fallback. */
export const PageSkeleton: React.FC = () => (
  <Group label="Loading page" className="space-y-6 p-4 md:p-6">
    <div className="space-y-2">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="h-4 w-80 max-w-full" />
    </div>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }, (_, i) => (
        <div
          key={i}
          className="space-y-3 rounded-xl border border-earth-200 bg-white p-5 dark:border-earth-800 dark:bg-earth-900"
        >
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-7 w-2/3" />
        </div>
      ))}
    </div>
    <SkeletonCard />
  </Group>
);
