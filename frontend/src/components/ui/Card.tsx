import React from 'react';
import { clsx } from 'clsx';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  variant?: 'default' | 'grass' | 'bordered' | 'glass';
  padding?: 'none' | 'sm' | 'md' | 'lg';
  hover?: boolean;
  onClick?: () => void;
  /** Accessible name for the whole-card action when onClick is set. */
  ariaLabel?: string;
}

export const Card: React.FC<CardProps> = ({
  children,
  className,
  variant = 'default',
  padding = 'md',
  hover = false,
  onClick,
  ariaLabel,
}) => {
  const baseStyles = 'rounded-xl transition-all duration-200';

  const variants = {
    default: 'bg-white dark:bg-earth-900 shadow-card border border-earth-200 dark:border-earth-800',
    grass: 'bg-gradient-to-br from-teal-50/60 via-white to-sky-50/40 border border-earth-200 shadow-card dark:from-earth-900 dark:via-earth-900 dark:to-earth-800 dark:border-earth-700',
    bordered: 'bg-white dark:bg-earth-900 border border-earth-300 dark:border-earth-700',
    glass: 'bg-white/85 dark:bg-earth-900/85 backdrop-blur-md border border-earth-200/80 dark:border-earth-700/60',
  };

  const paddings = {
    none: '',
    sm: 'p-4',
    md: 'p-5',
    lg: 'p-6',
  };

  const hoverStyles = hover ? 'hover:shadow-card-hover hover:border-teal-300 dark:hover:border-teal-700 cursor-pointer' : '';
  const combinedClass = clsx(baseStyles, variants[variant], paddings[padding], hoverStyles, className);

  if (onClick) {
    // A whole-card action must not wrap other interactive controls (nested interactive
    // elements are invalid and unusable with assistive tech), so the action is an overlay
    // button and nested controls sit above it.
    return (
      <div className={clsx('relative', combinedClass)}>
        <button
          type="button"
          onClick={onClick}
          aria-label={ariaLabel ?? 'Open'}
          className="absolute inset-0 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500"
        />
        <div className="pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
          {children}
        </div>
      </div>
    );
  }

  return <div className={combinedClass}>{children}</div>;
};

// Card Header
interface CardHeaderProps {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
}

export const CardHeader: React.FC<CardHeaderProps> = ({
  title,
  subtitle,
  eyebrow,
  action,
  icon,
  className,
}) => {
  return (
    <div className={clsx('flex items-start justify-between gap-4 mb-4', className)}>
      <div className="flex items-center gap-3 min-w-0">
        {icon && (
          <div className="w-9 h-9 rounded-lg bg-earth-100 dark:bg-earth-800 border border-earth-200 dark:border-earth-700 flex items-center justify-center text-teal-600 dark:text-teal-400 shrink-0">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          {eyebrow && (
            <p className="text-[11px] font-mono uppercase tracking-wider text-earth-500 dark:text-earth-400 mb-0.5">
              {eyebrow}
            </p>
          )}
          <h3 className="text-base font-semibold text-earth-900 dark:text-earth-100 truncate">{title}</h3>
          {subtitle && (
            <p className="text-xs text-earth-500 dark:text-earth-400 mt-0.5">{subtitle}</p>
          )}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

// Stat Card with Scientific Monospace Telemetry
interface StatCardProps {
  title: string;
  value: string | number;
  unit?: string;
  subvalue?: string;
  accentColor?: 'teal' | 'sky' | 'amber' | 'slate';
  change?: number;
  changeLabel?: string;
  icon?: React.ReactNode;
  trend?: 'up' | 'down' | 'neutral';
  className?: string;
}

export const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  unit,
  subvalue,
  accentColor = 'slate',
  change,
  changeLabel,
  icon,
  trend,
  className,
}) => {
  const trendColors = {
    up: 'text-emerald-700 bg-emerald-50 border border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800',
    down: 'text-red-700 bg-red-50 border border-red-200 dark:text-red-300 dark:bg-red-950/40 dark:border-red-800',
    neutral: 'text-earth-600 bg-earth-100 border border-earth-200 dark:text-earth-300 dark:bg-earth-800 dark:border-earth-700',
  };

  const topAccentBar = {
    teal: 'bg-teal-600',
    sky: 'bg-sky-600',
    amber: 'bg-amber-500',
    slate: 'bg-earth-800 dark:bg-earth-400',
  };

  const iconAccent = {
    teal: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
    sky: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800',
    amber: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
    slate: 'bg-earth-100 text-earth-700 border-earth-200 dark:bg-earth-800 dark:text-earth-300 dark:border-earth-700',
  };

  return (
    <Card className={clsx('relative overflow-hidden', className)}>
      <div className={clsx('absolute inset-x-0 top-0 h-[3px]', topAccentBar[accentColor])} />

      <div className="pt-0.5">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-earth-500 dark:text-earth-400">
            {title}
          </span>
          {icon && (
            <div className={clsx('w-8 h-8 rounded-lg border flex items-center justify-center shrink-0', iconAccent[accentColor])}>
              {icon}
            </div>
          )}
        </div>

        <div className="flex items-baseline gap-1.5 mb-2">
          <span className="text-2xl lg:text-[1.75rem] font-bold font-mono tabular-nums tracking-tight text-earth-900 dark:text-earth-100">
            {value}
          </span>
          {unit && (
            <span className="text-xs font-mono font-medium text-earth-500 dark:text-earth-400">
              {unit}
            </span>
          )}
        </div>

        {(subvalue || change !== undefined || changeLabel) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-earth-100 dark:border-earth-800">
            {subvalue ? (
              <span className="text-xs font-mono tabular-nums text-earth-500 dark:text-earth-400">
                {subvalue}
              </span>
            ) : (
              <span />
            )}
            {(change !== undefined || changeLabel) && (
              <div className="flex items-center gap-1.5">
                {change !== undefined && (
                  <span className={clsx(
                    'px-1.5 py-0.5 rounded text-[11px] font-mono font-medium',
                    trendColors[trend || (change >= 0 ? 'up' : 'down')]
                  )}>
                    {change >= 0 ? '+' : ''}{change}%
                  </span>
                )}
                {changeLabel && (
                  <span className="text-xs text-earth-500 dark:text-earth-400">{changeLabel}</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
};
