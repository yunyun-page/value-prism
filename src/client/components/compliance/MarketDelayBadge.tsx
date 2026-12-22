import { useState } from 'react';
import { Clock } from 'lucide-react';
import type { MarketDelayType } from '@/shared/types';
import { formatExchangeLocalTime } from '@/shared/timezone';

interface MarketDelayBadgeProps {
  delayType: MarketDelayType;
  ianaTimezone: string;
  mic: string;
}

const DELAY_LABELS: Record<MarketDelayType, string> = {
  REALTIME_CBOE: 'Real-Time Cboe',
  DELAYED_15M: '15m Delayed',
  EOD: 'EOD Close',
};

export function MarketDelayBadge({ delayType, ianaTimezone, mic }: MarketDelayBadgeProps) {
  // Snapshot the clock once per mount so render stays pure for the React Compiler lint rules.
  const [nowSec] = useState(() => Math.floor(Date.now() / 1000));
  const { localTime } = formatExchangeLocalTime(nowSec, ianaTimezone);

  return (
    <span
      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border"
      style={{
        background: 'var(--bg-surface-subtle)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--ink-secondary)',
      }}
    >
      <Clock className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ink-muted)' }} aria-hidden="true" />
      <span className="font-mono-num font-semibold">{mic}</span>
      <span className="opacity-50">·</span>
      <span>{DELAY_LABELS[delayType]}</span>
      <span className="opacity-50">·</span>
      <span className="font-mono-num">{localTime}</span>
    </span>
  );
}
