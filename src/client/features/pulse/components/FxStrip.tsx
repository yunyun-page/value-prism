import { ArrowRightLeft } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { FX_DISPLAY_CURRENCIES } from '../pulse.constants';
import type { PulseResponse } from '../pulse.types';

interface FxStripProps {
  fx: NonNullable<PulseResponse['fx']>;
}

/**
 * Compact ECB FX segment inside the unified Pulse Command Status Bar.
 */
export function FxStrip({ fx }: FxStripProps) {
  const { t } = useI18n();

  return (
    <section
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0 pt-2 border-t lg:pt-0 lg:border-t-0 lg:border-l lg:pl-4"
      style={{ borderColor: 'var(--border-default)' }}
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider min-w-0 max-w-full" style={{ color: 'var(--ink-secondary)' }}>
        <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
        <span>{t('pulse.fxStrip')}</span>
        <span className="font-mono-num font-normal text-[11px]" style={{ color: 'var(--ink-muted)' }}>
          ({fx.asOfDate})
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-num">
        {FX_DISPLAY_CURRENCIES.map((ccy) => {
          const rate = fx.rates[ccy];
          if (!rate) return null;
          return (
            <span
              key={ccy}
              className="px-2.5 py-0.5 rounded-full border whitespace-nowrap"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
            >
              <span style={{ color: 'var(--ink-muted)' }}>USD/{ccy} </span>
              <strong>{rate >= 50 ? rate.toFixed(1) : rate.toFixed(3)}</strong>
            </span>
          );
        })}
      </div>
    </section>
  );
}
