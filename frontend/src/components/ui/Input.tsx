import React, { forwardRef, useId } from 'react';
import { clsx } from 'clsx';

function getIconPadding(hasIcon: boolean, iconPosition: 'left' | 'right'): string {
  if (!hasIcon) return '';
  return iconPosition === 'left' ? 'pl-10' : 'pr-10';
}

// Input
interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  helperText?: string;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
  variant?: 'default' | 'grass';
}

export const Input = forwardRef<HTMLInputElement, InputProps>(({
  label,
  error,
  hint,
  helperText,
  icon,
  iconPosition = 'left',
  variant = 'default',
  className,
  id,
  ...props
}, ref) => {
  const generatedId = useId();
  const controlId = id || generatedId;

  const baseStyles = `
    w-full px-3.5 py-2.5 rounded-lg border bg-white text-earth-900 text-sm
    placeholder-earth-400 transition-all duration-150
    focus:outline-none focus:ring-2 focus:border-transparent
    dark:bg-earth-900 dark:text-earth-100 dark:placeholder-earth-500
  `;

  const variants = {
    default: 'border-earth-200 focus:ring-teal-500 dark:border-earth-700 dark:focus:ring-teal-400',
    grass: 'border-teal-200 focus:ring-teal-500 bg-teal-50/40 focus:bg-white dark:bg-earth-800/60 dark:border-earth-700',
  };

  const errorStyles = error ? 'border-error-500 focus:ring-error-500' : '';
  const iconPadding = getIconPadding(Boolean(icon), iconPosition);
  const messageId = `${controlId}-message`;
  const describedBy = error || hint || helperText ? messageId : undefined;

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={controlId}
          className="block text-xs font-semibold uppercase tracking-wider text-earth-600 dark:text-earth-400 mb-1.5"
        >
          {label}
        </label>
      )}
      <div className="relative">
        {icon && (
          <div className={clsx(
            'absolute top-1/2 -translate-y-1/2 text-earth-400',
            iconPosition === 'left' ? 'left-3.5' : 'right-3.5'
          )}>
            {icon}
          </div>
        )}
        <input
          id={controlId}
          ref={ref}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={clsx(baseStyles, variants[variant], errorStyles, iconPadding, className)}
          {...props}
        />
      </div>
      {error && (
        <p id={messageId} role="alert" className="mt-1.5 text-xs text-error-600">{error}</p>
      )}
      {hint && !error && (
        <p id={messageId} className="mt-1.5 text-xs text-earth-500">{hint}</p>
      )}
      {helperText && !error && !hint && (
        <p id={messageId} className="mt-1.5 text-xs text-earth-500">{helperText}</p>
      )}
    </div>
  );
});

Input.displayName = 'Input';

// Select
interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'children'> {
  label?: string;
  error?: string;
  options: SelectOption[];
  placeholder?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(({
  label,
  error,
  options,
  placeholder,
  className,
  id,
  ...props
}, ref) => {
  const generatedId = useId();
  const controlId = id || generatedId;

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={controlId}
          className="block text-xs font-semibold uppercase tracking-wider text-earth-600 dark:text-earth-400 mb-1.5"
        >
          {label}
        </label>
      )}
      <select
        id={controlId}
        ref={ref}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${controlId}-error` : undefined}
        className={clsx(
          'select',
          error && 'border-error-500 focus:ring-error-500',
          className
        )}
        {...props}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${controlId}-error`} role="alert" className="mt-1.5 text-xs text-error-600">{error}</p>
      )}
    </div>
  );
});

Select.displayName = 'Select';

// Textarea
interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(({
  label,
  error,
  hint,
  className,
  id,
  ...props
}, ref) => {
  const generatedId = useId();
  const controlId = id || generatedId;

  return (
    <div className="w-full">
      {label && (
        <label
          htmlFor={controlId}
          className="block text-xs font-semibold uppercase tracking-wider text-earth-600 dark:text-earth-400 mb-1.5"
        >
          {label}
        </label>
      )}
      <textarea
        id={controlId}
        ref={ref}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${controlId}-error` : undefined}
        className={clsx(
          'input min-h-[110px] resize-y',
          error && 'border-error-500 focus:ring-error-500',
          className
        )}
        {...props}
      />
      {error && (
        <p id={`${controlId}-error`} role="alert" className="mt-1.5 text-xs text-error-600">{error}</p>
      )}
      {hint && !error && (
        <p className="mt-1.5 text-xs text-earth-500">{hint}</p>
      )}
    </div>
  );
});

Textarea.displayName = 'Textarea';

// Checkbox
interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: string;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(({
  label,
  className,
  ...props
}, ref) => {
  return (
    <label className="flex items-center gap-2.5 cursor-pointer group">
      <div className="relative">
        <input
          ref={ref}
          type="checkbox"
          className={clsx(
            'w-4 h-4 rounded border border-earth-300 text-teal-600',
            'focus:ring-2 focus:ring-teal-500 focus:ring-offset-1',
            'checked:bg-teal-600 checked:border-teal-600',
            'transition-colors cursor-pointer',
            className
          )}
          {...props}
        />
      </div>
      {label && (
        <span className="text-sm text-earth-700 dark:text-earth-300 group-hover:text-earth-900 dark:group-hover:text-earth-100">
          {label}
        </span>
      )}
    </label>
  );
});

Checkbox.displayName = 'Checkbox';

// Toggle/Switch
interface ToggleProps {
  label?: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export const Toggle: React.FC<ToggleProps> = ({
  label,
  description,
  checked,
  onChange,
  disabled = false,
}) => {
  return (
    <label className={clsx(
      'flex items-center justify-between gap-4 cursor-pointer',
      disabled && 'opacity-50 cursor-not-allowed'
    )}>
      <div>
        {label && (
          <span className="text-sm font-medium text-earth-700 dark:text-earth-300">
            {label}
          </span>
        )}
        {description && (
          <p className="text-xs text-earth-500 mt-0.5">{description}</p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => !disabled && onChange(!checked)}
        className={clsx(
          'relative w-10 h-5 rounded-full transition-colors duration-200',
          checked ? 'bg-teal-600' : 'bg-earth-300 dark:bg-earth-600'
        )}
      >
        <span
          className={clsx(
            'absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-200',
            checked && 'translate-x-5'
          )}
        />
      </button>
    </label>
  );
};
