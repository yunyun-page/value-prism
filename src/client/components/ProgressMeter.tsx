import type { HTMLAttributes } from 'react';
import { DICTIONARY, formatTranslation, useI18n } from '@/client/lib/i18n';

export interface ProgressMeterProps
  extends Omit<
    HTMLAttributes<HTMLDivElement>,
    'role' | 'aria-label' | 'aria-valuemin' | 'aria-valuemax' | 'aria-valuenow' | 'aria-valuetext'
  > {
  /** Descriptive accessible name for the progress bar. */
  label: string;
  /** Current value. */
  value: number;
  /** Maximum value. */
  max: number;
  /** Minimum value. Defaults to `0`. */
  min?: number;
  /** Optional custom `aria-valuetext`. Defaults to `"{value} of {max} ({pct}%)"`. */
  valueText?: string;
  /** Percentage threshold at or above which the bar switches to warning color. Defaults to `80`. */
  warningThresholdPct?: number;
}

/**
 * Accessible progress bar primitive using `role="progressbar"` with full ARIA
 * range attributes (`aria-valuemin`, `aria-valuemax`, `aria-valuenow`,
 * `aria-valuetext`, `aria-label`).
 */
export function ProgressMeter({
  label,
  value,
  max,
  min = 0,
  valueText,
  warningThresholdPct = 80,
  className,
  style,
  ...rest
}: ProgressMeterProps) {
  const { t } = useI18n();
  const safeMax = Math.max(min, max);
  const clampedValue = safeMax > min ? Math.min(safeMax, Math.max(min, value)) : min;
  const pct = safeMax > min ? Math.round(((clampedValue - min) / (safeMax - min)) * 100) : 0;
  const translatedValueText = t('progress.valueText', { value, max, pct });
  const defaultValueText =
    translatedValueText === 'progress.valueText'
      ? formatTranslation(DICTIONARY.en['progress.valueText'], { value, max, pct })
      : translatedValueText;
  const computedValueText = valueText ?? defaultValueText;

  return (
    <div
      {...rest}
      role="progressbar"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={safeMax}
      aria-valuenow={clampedValue}
      aria-valuetext={computedValueText}
      className={className ? `h-1.5 rounded-full overflow-hidden ${className}` : 'h-1.5 rounded-full overflow-hidden'}
      style={{ background: 'var(--bg-surface-subtle)', ...style }}
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${pct}%`,
          background: pct >= warningThresholdPct ? 'var(--warning)' : 'var(--positive)',
        }}
      />
    </div>
  );
}
