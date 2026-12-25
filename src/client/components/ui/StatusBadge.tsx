import type { ComponentType, CSSProperties } from 'react';
import { AlertCircle, Minus, TrendingDown, TrendingUp, type LucideProps } from 'lucide-react';
import type { FundamentalImpact } from '@/shared/types';

export type StatusBadgeTone = FundamentalImpact;
export type StatusBadgeSize = 'sm' | 'xs';

interface ToneConfig {
  icon: ComponentType<LucideProps>;
  style: CSSProperties;
}

const TONE_CONFIG: Record<StatusBadgeTone, ToneConfig> = {
  positive: {
    icon: TrendingUp,
    style: {
      background: 'var(--positive-soft)',
      borderColor: 'var(--positive)',
      color: 'var(--positive-ink)',
    },
  },
  negative: {
    icon: TrendingDown,
    style: {
      background: 'var(--negative-soft)',
      borderColor: 'var(--negative)',
      color: 'var(--negative-ink)',
    },
  },
  mixed: {
    icon: AlertCircle,
    style: {
      background: 'var(--warning-soft)',
      borderColor: 'var(--warning)',
      color: 'var(--warning-ink)',
    },
  },
  neutral: {
    icon: Minus,
    style: {
      background: 'var(--bg-surface-subtle)',
      borderColor: 'var(--border-strong)',
      color: 'var(--ink-secondary)',
    },
  },
};

export interface StatusBadgeProps {
  tone: StatusBadgeTone;
  /** Visible badge label text. */
  label: string;
  /** Optional localized screen-reader context appended inside an sr-only span (WCAG 2.2 G14/G182). */
  srLabel?: string;
  /** Optional Lucide icon override; defaults to the semantic tone icon. */
  icon?: ComponentType<LucideProps>;
  /** Optional className for the decorative icon. */
  iconClassName?: string;
  /** Visual density: 'sm' for catalyst pills, 'xs' for compact inline metric badges. */
  size?: StatusBadgeSize;
  className?: string;
  style?: CSSProperties;
}

/**
 * Accessible status badge that pairs semantic theme tokens with a mandatory
 * non-color Lucide icon (`aria-hidden="true"`) and visible or `sr-only` text
 * per WCAG 2.2 SC 1.4.1 (Use of Color — techniques G14 and G182).
 */
export function StatusBadge({
  tone,
  label,
  srLabel,
  icon,
  iconClassName,
  size = 'sm',
  className,
  style,
}: StatusBadgeProps) {
  const config = TONE_CONFIG[tone];
  const Icon = icon ?? config.icon;
  const sizeClass =
    size === 'xs'
      ? 'inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap'
      : 'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap';
  const resolvedIconClass = iconClassName ?? (size === 'xs' ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0');

  return (
    <span
      data-status-tone={tone}
      className={className ? `${sizeClass} ${className}` : sizeClass}
      style={style ? { ...config.style, ...style } : config.style}
    >
      <Icon className={resolvedIconClass} aria-hidden="true" />
      <span>{label}</span>
      {srLabel ? <span className="sr-only"> ({srLabel})</span> : null}
    </span>
  );
}
