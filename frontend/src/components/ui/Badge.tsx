import React from 'react';
import { clsx } from 'clsx';
import { getScopeMeta } from '@/lib/carbonFormat';

type BadgeVariant = 'default' | 'grass' | 'success' | 'warning' | 'error' | 'info';

interface BadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  size?: 'sm' | 'md';
  dot?: boolean;
  removable?: boolean;
  onRemove?: () => void;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'default',
  size = 'md',
  dot = false,
  removable = false,
  onRemove,
  className,
}) => {
  const variants = {
    default: 'bg-earth-100 text-earth-700 border border-earth-200 dark:bg-earth-800 dark:text-earth-300 dark:border-earth-700',
    grass: 'bg-teal-50 text-teal-700 border border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
    success: 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
    warning: 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    error: 'bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800',
    info: 'bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
  };

  const sizes = {
    sm: 'px-2 py-0.5 text-[11px]',
    md: 'px-2.5 py-0.5 text-xs',
  };

  const dotColors = {
    default: 'bg-earth-500',
    grass: 'bg-teal-600 dark:bg-teal-400',
    success: 'bg-emerald-600 dark:bg-emerald-400',
    warning: 'bg-amber-600 dark:bg-amber-400',
    error: 'bg-red-600 dark:bg-red-400',
    info: 'bg-sky-600 dark:bg-sky-400',
  };

  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-md font-medium',
        variants[variant],
        sizes[size],
        className
      )}
    >
      {dot && (
        <span className={clsx('w-1.5 h-1.5 rounded-full', dotColors[variant])} />
      )}
      {children}
      {removable && (
        <button
          type="button"
          aria-label="Remove"
          onClick={onRemove}
          className="ml-0.5 -mr-1 p-0.5 rounded hover:bg-black/10 transition-colors"
        >
          <svg className="w-3 h-3" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path
              d="M3 3l6 6m0-6l-6 6"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </button>
      )}
    </span>
  );
};

// Status Badge with accounting/verification coverage
interface StatusBadgeProps {
  status: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className }) => {
  const configs: Record<string, { label: string; variant: BadgeVariant; dot: boolean }> = {
    active: { label: 'Active', variant: 'success', dot: true },
    draft: { label: 'Draft', variant: 'default', dot: true },
    archived: { label: 'Archived', variant: 'default', dot: false },
    pending: { label: 'Pending', variant: 'warning', dot: true },
    approved: { label: 'Approved', variant: 'success', dot: true },
    submitted: { label: 'Submitted', variant: 'info', dot: true },
    calculated: { label: 'Calculated', variant: 'grass', dot: true },
    verified: { label: 'Verified', variant: 'success', dot: true },
    completed: { label: 'Completed', variant: 'success', dot: true },
    generating: { label: 'Generating', variant: 'info', dot: true },
    error: { label: 'Error', variant: 'error', dot: true },
    failed: { label: 'Failed', variant: 'error', dot: true },
  };

  const normalized = (status || '').toLowerCase();
  const config = configs[normalized] || { label: status || 'Unknown', variant: 'default' as const, dot: false };

  return (
    <Badge variant={config.variant} dot={config.dot} className={className}>
      {config.label}
    </Badge>
  );
};

// Unified GHG Protocol Scope Badge
interface ScopeBadgeProps {
  scope: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const ScopeBadge: React.FC<ScopeBadgeProps> = ({ scope, size = 'md', className }) => {
  const meta = getScopeMeta(scope);

  const sizes = {
    sm: 'px-1.5 py-0.5 text-[10px]',
    md: 'px-2 py-0.5 text-xs',
    lg: 'px-2.5 py-1 text-xs',
  };

  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 rounded-md border font-mono font-semibold',
        meta.bgClass,
        meta.textClass,
        meta.borderClass,
        sizes[size],
        className
      )}
    >
      <span className={clsx('w-1.5 h-1.5 rounded-full', meta.dotClass)} />
      {meta.label}
    </span>
  );
};

const QUALITY_STYLES: Record<string, string> = {
  high: 'text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30',
  medium: 'text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30',
  low: 'text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30',
};

const DEFAULT_QUALITY_STYLE =
  'text-earth-600 dark:text-earth-300 border-earth-200 dark:border-earth-700 bg-earth-100/70 dark:bg-earth-800';

const QUALITY_CODES: Record<string, string> = {
  high: 'DQI:H',
  medium: 'DQI:M',
  low: 'DQI:L',
};

// Scientific Tier & Data Quality Indicator (DQI) Badge
interface TierBadgeProps {
  tier?: string;
  quality?: string | number | null;
  className?: string;
}

/**
 * The API stores the data-quality score as a 1 (best) to 5 (worst) number; older callers pass
 * 'high' | 'medium' | 'low'. Accept both and normalise to the label.
 */
export function normalizeQuality(quality: string | number | null | undefined): string {
  if (quality === null || quality === undefined || quality === '') return '';
  const numeric = Number(quality);
  if (Number.isFinite(numeric)) {
    if (numeric <= 2) return 'high';
    if (numeric === 3) return 'medium';
    return 'low';
  }
  return String(quality).toLowerCase();
}

export const TierBadge: React.FC<TierBadgeProps> = ({ tier, quality, className }) => {
  const tierLabel = tier ? tier.replace(/^tier/i, 'T') : 'T1';
  const qualityNormalized = normalizeQuality(quality);
  const qualityStyle = QUALITY_STYLES[qualityNormalized] || DEFAULT_QUALITY_STYLE;
  const qualityCode = QUALITY_CODES[qualityNormalized] || null;

  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-mono font-medium uppercase',
        qualityStyle,
        className
      )}
    >
      <span>{tierLabel}</span>
      {qualityCode && <span className="opacity-80">· {qualityCode}</span>}
    </span>
  );
};
