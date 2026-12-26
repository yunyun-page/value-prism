import { useId, type CSSProperties } from 'react';

export interface FilterChipOption<T extends string | number> {
  value: T;
  label: string;
}

export type FilterChipTone = 'blue' | 'positive' | 'ai';

interface FilterChipGroupBaseProps<T extends string | number> {
  label: string;
  options: readonly FilterChipOption<T>[];
  tone?: FilterChipTone;
  variant?: 'compact' | 'segmented';
  className?: string;
  labelClassName?: string;
  groupClassName?: string;
  chipClassName?: string;
}

export type FilterChipGroupProps<T extends string | number> =
  | (FilterChipGroupBaseProps<T> & {
      mode: 'single';
      value: T;
      onChange: (next: T) => void;
    })
  | (FilterChipGroupBaseProps<T> & {
      mode: 'multiple';
      value: readonly T[];
      onChange: (next: T[]) => void;
    });

function getActiveChipStyle(tone: FilterChipTone): CSSProperties {
  if (tone === 'positive') {
    return {
      background: 'var(--positive-soft)',
      borderColor: 'var(--positive)',
      color: 'var(--positive-ink)',
    };
  }
  if (tone === 'ai') {
    return {
      background: 'var(--accent-ai-soft)',
      borderColor: 'var(--accent-ai-border)',
      color: 'var(--accent-ai)',
    };
  }
  return {
    background: 'var(--accent-blue-soft)',
    borderColor: 'var(--accent-blue-border)',
    color: 'var(--accent-blue)',
  };
}

const INACTIVE_CHIP_STYLE: CSSProperties = {
  background: 'var(--bg-surface-subtle)',
  borderColor: 'var(--border-subtle)',
  color: 'var(--ink-secondary)',
};

export function FilterChipGroup<T extends string | number>(props: FilterChipGroupProps<T>) {
  const {
    label,
    options,
    tone = 'blue',
    variant = 'compact',
    className,
    labelClassName,
    groupClassName,
    chipClassName,
  } = props;

  const labelId = useId();

  const resolvedLabelClass =
    labelClassName ??
    (variant === 'segmented'
      ? 'block text-xs font-bold uppercase tracking-wider mb-1.5'
      : 'text-[11px] font-bold uppercase tracking-wider mb-1.5');

  const resolvedGroupClass =
    groupClassName ?? (variant === 'segmented' ? 'flex gap-1.5' : 'flex flex-wrap gap-1.5');

  const defaultChipClass =
    variant === 'segmented'
      ? 'flex-1 min-h-[44px] sm:min-h-0 py-2 rounded-lg border text-xs font-mono-num font-semibold cursor-pointer'
      : 'px-2.5 py-1 min-h-[44px] sm:min-h-0 rounded-md border text-xs font-medium cursor-pointer';

  const resolvedChipClass = chipClassName ? `${defaultChipClass} ${chipClassName}` : defaultChipClass;

  const isPressed = (optionValue: T): boolean =>
    props.mode === 'single' ? props.value === optionValue : props.value.includes(optionValue);

  const handleSelect = (optionValue: T) => {
    if (props.mode === 'single') {
      props.onChange(optionValue);
      return;
    }
    const next = props.value.includes(optionValue)
      ? props.value.filter((item) => item !== optionValue)
      : [...props.value, optionValue];
    props.onChange(next);
  };

  return (
    <div role="group" aria-labelledby={labelId} className={className}>
      <div id={labelId} className={resolvedLabelClass} style={{ color: 'var(--ink-muted)' }}>
        {label}
      </div>
      <div className={resolvedGroupClass}>
        {options.map((option) => {
          const pressed = isPressed(option.value);
          return (
            <button
              key={String(option.value)}
              type="button"
              aria-pressed={pressed}
              onClick={() => handleSelect(option.value)}
              className={resolvedChipClass}
              style={pressed ? getActiveChipStyle(tone) : INACTIVE_CHIP_STYLE}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
