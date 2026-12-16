import React, { useId, useState } from 'react';
import { Check, Monitor, Moon, Sun, TriangleAlert } from 'lucide-react';
import { clsx } from 'clsx';
import { Toggle } from '@/components/ui/Input';
import { contrastRatio } from '@/lib/utils';
import type { ThemeSettings } from '@/lib/api';

export const ACCENT_SWATCHES: Record<ThemeSettings['accent'], { name: string; color: string }> = {
  teal: { name: 'Teal', color: '#0d9488' },
  ocean: { name: 'Ocean', color: '#0369a1' },
  forest: { name: 'Forest', color: '#047857' },
  sunset: { name: 'Sunset', color: '#c2410c' },
  violet: { name: 'Violet', color: '#7c3aed' },
  rose: { name: 'Rose', color: '#e11d48' },
};

const MODES = [
  { value: 'light', name: 'Light', icon: Sun },
  { value: 'dark', name: 'Dark', icon: Moon },
  { value: 'system', name: 'System', icon: Monitor },
] as const;

const DENSITIES = [
  { value: 'compact', name: 'Compact', hint: 'More on screen' },
  { value: 'comfortable', name: 'Comfortable', hint: 'Default' },
  { value: 'spacious', name: 'Spacious', hint: 'Easier to read' },
] as const;

const HEX = /^#[0-9a-fA-F]{6}$/;

interface ThemeFieldsProps {
  value: ThemeSettings;
  onChange: (patch: Partial<ThemeSettings>) => void;
  disabled?: boolean;
}

const optionClass = (selected: boolean) =>
  clsx(
    'relative flex items-center gap-3 rounded-xl border-2 p-3 text-left transition-colors focus-within:ring-2 focus-within:ring-teal-500',
    selected
      ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/30'
      : 'border-earth-200 hover:border-earth-300 dark:border-earth-700 dark:hover:border-earth-600'
  );

/** Radio-card group: real radio inputs (keyboard + screen-reader friendly) styled as cards. */
function RadioGroup<T extends string>({
  legend,
  name,
  options,
  value,
  onChange,
  disabled,
  columns = 3,
}: Readonly<{
  legend: string;
  name: string;
  options: ReadonlyArray<{ value: T; label: string; hint?: string; icon?: React.ReactNode }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  columns?: 2 | 3;
}>) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-2 text-sm font-semibold text-earth-800 dark:text-earth-100">{legend}</legend>
      <div className={clsx('grid gap-3', columns === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2')}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <label key={option.value} className={clsx(optionClass(selected), disabled && 'opacity-60')}>
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={selected}
                onChange={() => onChange(option.value)}
                className="sr-only"
              />
              {option.icon}
              <span className="min-w-0">
                <span className="block text-sm font-medium text-earth-900 dark:text-earth-100">{option.label}</span>
                {option.hint && <span className="block text-xs text-earth-500 dark:text-earth-400">{option.hint}</span>}
              </span>
              {selected && <Check className="ml-auto h-4 w-4 text-teal-600" aria-hidden="true" />}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Mode, accent, brand colour, density and motion controls shared by the user and organisation panels. */
export const ThemeFields: React.FC<ThemeFieldsProps> = ({ value, onChange, disabled }) => {
  const baseId = useId();
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const brand = value.brandColor;
  const hexText = hexDraft ?? brand ?? '';
  const hexInvalid = hexDraft !== null && hexDraft !== '' && !HEX.test(hexDraft);
  const ratio = brand && HEX.test(brand) ? contrastRatio(brand) : null;

  const commitHex = (text: string) => {
    setHexDraft(text);
    if (text === '') {
      onChange({ brandColor: null });
    } else if (HEX.test(text)) {
      onChange({ brandColor: text.toLowerCase() });
    }
  };

  return (
    <div className="space-y-6">
      <RadioGroup
        legend="Color mode"
        name={`${baseId}-mode`}
        value={value.mode}
        disabled={disabled}
        onChange={(mode) => onChange({ mode })}
        options={MODES.map((mode) => ({
          value: mode.value,
          label: mode.name,
          icon: <mode.icon className="h-5 w-5 text-earth-600 dark:text-earth-300" aria-hidden="true" />,
        }))}
      />

      <fieldset disabled={disabled} className="min-w-0">
        <legend className="mb-2 text-sm font-semibold text-earth-800 dark:text-earth-100">Accent color</legend>
        <div className="flex flex-wrap gap-3">
          {(Object.keys(ACCENT_SWATCHES) as Array<ThemeSettings['accent']>).map((key) => {
            const selected = !brand && value.accent === key;
            return (
              <label key={key} className={clsx(optionClass(selected), 'py-2')}>
                <input
                  type="radio"
                  name={`${baseId}-accent`}
                  value={key}
                  checked={selected}
                  onChange={() => {
                    setHexDraft(null);
                    onChange({ accent: key, brandColor: null });
                  }}
                  className="sr-only"
                />
                <span
                  className="h-5 w-5 rounded-full ring-1 ring-black/10"
                  style={{ backgroundColor: ACCENT_SWATCHES[key].color }}
                  aria-hidden="true"
                />
                <span className="text-sm font-medium text-earth-800 dark:text-earth-100">{ACCENT_SWATCHES[key].name}</span>
                {selected && <Check className="h-4 w-4 text-teal-600" aria-hidden="true" />}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div>
        <label htmlFor={`${baseId}-brand-hex`} className="mb-2 block text-sm font-semibold text-earth-800 dark:text-earth-100">
          Brand color <span className="font-normal text-earth-500">(optional, overrides the accent)</span>
        </label>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="color"
            aria-label="Pick brand color"
            disabled={disabled}
            value={brand && HEX.test(brand) ? brand : '#0d9488'}
            onChange={(event) => commitHex(event.target.value)}
            className="h-10 w-12 cursor-pointer rounded-lg border border-earth-300 bg-transparent p-1 dark:border-earth-600"
          />
          <input
            id={`${baseId}-brand-hex`}
            type="text"
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={7}
            disabled={disabled}
            placeholder="#0d9488"
            value={hexText}
            aria-invalid={hexInvalid || undefined}
            aria-describedby={`${baseId}-brand-help`}
            onChange={(event) => commitHex(event.target.value.trim())}
            onBlur={() => setHexDraft(null)}
            className={clsx(
              'w-32 rounded-lg border bg-white px-3 py-2 font-mono text-sm dark:bg-earth-900',
              hexInvalid ? 'border-error-500' : 'border-earth-300 dark:border-earth-700'
            )}
          />
          {brand && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setHexDraft(null);
                onChange({ brandColor: null });
              }}
              className="text-sm font-medium text-teal-700 underline-offset-2 hover:underline dark:text-teal-300"
            >
              Clear
            </button>
          )}
        </div>
        <p id={`${baseId}-brand-help`} className={clsx('mt-1.5 text-xs', hexInvalid ? 'text-error-600' : 'text-earth-500')}>
          {hexInvalid ? 'Enter a 6-digit hex color such as #0d9488.' : 'Used for buttons, links and highlights.'}
        </p>
        {ratio !== null && ratio < 4.5 && (
          <p role="status" className="mt-2 flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            White text on this color has a contrast ratio of {ratio.toFixed(1)}:1, below the 4.5:1 recommended for
            readability. Pick a darker shade.
          </p>
        )}
      </div>

      <RadioGroup
        legend="Density"
        name={`${baseId}-density`}
        value={value.density}
        disabled={disabled}
        onChange={(density) => onChange({ density })}
        options={DENSITIES.map((density) => ({ value: density.value, label: density.name, hint: density.hint }))}
      />

      <Toggle
        label="Animations"
        description="Smooth transitions and motion. Turn off to reduce movement."
        checked={value.animations}
        disabled={disabled}
        onChange={(animations) => onChange({ animations })}
      />
    </div>
  );
};
