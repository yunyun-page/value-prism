import type { CSSProperties, ReactNode } from 'react';
import { Check } from 'lucide-react';

export type ToggleChipTone = 'blue' | 'warning' | 'positive';

const ACTIVE_TONE_STYLES: Record<ToggleChipTone, CSSProperties> = {
  blue: {
    background: 'var(--accent-blue-active-soft)',
    borderColor: 'var(--accent-blue-active-border)',
    color: 'var(--accent-blue-ink)',
  },
  warning: {
    background: 'var(--warning-soft)',
    borderColor: 'var(--warning)',
    color: 'var(--warning-ink)',
  },
  positive: {
    background: 'var(--positive-soft)',
    borderColor: 'var(--positive)',
    color: 'var(--positive-ink)',
  },
};

const INACTIVE_STYLE: CSSProperties = {
  background: 'var(--bg-surface-subtle)',
  borderColor: 'var(--border-default)',
  color: 'var(--ink-muted)',
};

export interface ToggleChipProps {
  pressed: boolean;
  onToggle: () => void;
  children: ReactNode;
  tone?: ToggleChipTone;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * Accessible toggle button chip with `aria-pressed`, a visible `Check` icon
 * when active (`aria-hidden="true"`), heavier border weight (`border-2` vs `border`),
 * and theme-aware high-contrast tokens per WCAG 2.2 SC 1.4.1 & 1.4.11 (G182, G205).
 */
export function ToggleChip({
  pressed,
  onToggle,
  children,
  tone = 'blue',
  className,
  ariaLabel,
  disabled = false,
}: ToggleChipProps) {
  const stateClass = pressed
    ? 'border-2 px-2 py-0.5'
    : 'border px-[9px] py-[3px]';
  const baseClass = `inline-flex items-center gap-1 min-h-[44px] sm:min-h-6 rounded text-[11px] font-mono-num font-semibold cursor-pointer transition-colors ${stateClass}`;

  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onToggle}
      data-toggle-tone={tone}
      className={className ? `${baseClass} ${className}` : baseClass}
      style={pressed ? ACTIVE_TONE_STYLES[tone] : INACTIVE_STYLE}
    >
      {pressed ? <Check className="w-3 h-3 shrink-0" strokeWidth={2.75} aria-hidden="true" /> : null}
      <span>{children}</span>
    </button>
  );
}
