import { useState } from 'react';
import { Clock } from 'lucide-react';
import { useI18n, type TranslationKey } from '@/client/lib/i18n';
import type { MarketDelayType } from '@/shared/types';
import { formatExchangeLocalTime } from '@/shared/timezone';

interface MarketDelayBadgeProps {
  delayType: MarketDelayType;
  ianaTimezone: string;
  mic: string;
}

const DELAY_LABEL_KEYS: Record<MarketDelayType, TranslationKey> = {
  REALTIME_CBOE: 'market.delay.REALTIME_CBOE',
  DELAYED_15M: 'market.delay.DELAYED_15M',
  EOD: 'market.delay.EOD',
};

export function MarketDelayBadge({ delayType, ianaTimezone, mic }: MarketDelayBadgeProps) {
  const { t } = useI18n();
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
      <span>{t(DELAY_LABEL_KEYS[delayType])}</span>
      <span className="opacity-50">·</span>
      <span className="font-mono-num">{localTime}</span>
    </span>
  );
}
