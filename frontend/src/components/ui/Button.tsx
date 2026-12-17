import React from 'react';
import { clsx } from 'clsx';
import { Loader2 } from 'lucide-react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  iconPosition = 'left',
  fullWidth = false,
  className,
  disabled,
  ...props
}) => {
  const baseStyles = `
    inline-flex items-center justify-center gap-2 font-medium rounded-lg
    transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-offset-1
    disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]
  `;

  const variants = {
    primary: 'bg-teal-600 text-white hover:bg-teal-700 focus:ring-teal-500 shadow-sm dark:bg-teal-600 dark:hover:bg-teal-500',
    secondary: 'bg-earth-100 text-earth-800 hover:bg-earth-200 focus:ring-earth-400 dark:bg-earth-800 dark:text-earth-200 dark:hover:bg-earth-700',
    outline: 'border border-earth-300 bg-white text-earth-700 hover:bg-earth-50 hover:border-earth-400 focus:ring-teal-500 dark:border-earth-700 dark:bg-earth-900 dark:text-earth-200 dark:hover:bg-earth-800',
    ghost: 'text-earth-600 hover:bg-earth-100 hover:text-earth-900 focus:ring-earth-400 dark:text-earth-400 dark:hover:bg-earth-800 dark:hover:text-earth-100',
    danger: 'bg-error-500 text-white hover:bg-error-600 focus:ring-error-500',
  };

  const sizes = {
    sm: 'px-3 py-1.5 text-xs md:text-sm',
    md: 'px-4 py-2 text-sm',
    lg: 'px-5 py-2.5 text-base',
  };

  return (
    <button
      className={clsx(
        baseStyles,
        variants[variant],
        sizes[size],
        fullWidth && 'w-full',
        className
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : (
        icon && iconPosition === 'left' && <span className="flex-shrink-0">{icon}</span>
      )}
      {children}
      {!loading && icon && iconPosition === 'right' && (
        <span className="flex-shrink-0">{icon}</span>
      )}
    </button>
  );
};

// Icon Button
interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: React.ReactNode;
  variant?: 'default' | 'primary' | 'ghost' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  tooltip?: string;
}

export const IconButton: React.FC<IconButtonProps> = ({
  icon,
  variant = 'default',
  size = 'md',
  tooltip,
  className,
  ...props
}) => {
  const baseStyles = 'rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-offset-1';

  const variants = {
    default: 'hover:bg-earth-100 dark:hover:bg-earth-800 text-earth-500 hover:text-earth-900 dark:text-earth-400 dark:hover:text-earth-100 focus:ring-teal-400',
    primary: 'bg-teal-600 text-white hover:bg-teal-700 focus:ring-teal-500',
    ghost: 'text-earth-500 hover:text-earth-800 dark:text-earth-400 dark:hover:text-earth-200 focus:ring-earth-400',
    outline: 'border border-earth-300 bg-white text-earth-700 hover:bg-earth-50 dark:border-earth-700 dark:bg-earth-900 dark:text-earth-200 dark:hover:bg-earth-800 focus:ring-teal-400',
  };

  const sizes = {
    sm: 'p-1.5',
    md: 'p-2',
    lg: 'p-2.5',
  };

  const iconSizes = {
    sm: 'w-4 h-4',
    md: 'w-5 h-5',
    lg: 'w-6 h-6',
  };

  return (
    <button
      className={clsx(baseStyles, variants[variant], sizes[size], className)}
      title={tooltip}
      aria-label={props['aria-label'] ?? tooltip}
      {...props}
    >
      <span className={iconSizes[size]} aria-hidden="true">{icon}</span>
    </button>
  );
};
