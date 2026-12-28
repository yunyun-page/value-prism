import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, RotateCcw, Star } from 'lucide-react';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { useI18n } from '@/client/lib/i18n';

interface ScreenerToolbarProps {
  currency: 'NATIVE' | 'USD';
  onCurrencyChange: (currency: 'NATIVE' | 'USD') => void;
  watchlistOnly: boolean;
  onWatchlistOnlyChange: (next: boolean) => void;
  watchlistCount: number;
  onReset: () => void;
  onExport: () => void;
}

export function ScreenerToolbar({
  currency,
  onCurrencyChange,
  watchlistOnly,
  onWatchlistOnlyChange,
  watchlistCount,
  onReset,
  onExport,
}: ScreenerToolbarProps) {
  const { t } = useI18n();
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyFilterLink = () => {
    try {
      void navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-2xl font-extrabold" style={{ color: 'var(--ink-primary)' }}>
          {t('screener.title')}
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--ink-muted)' }}>
          {t('screener.subtitle')}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {/* Native vs USD Toggle */}
        <div
          role="group"
          aria-label={t('screener.currencyGroupLabel')}
          className="inline-flex rounded-full border p-1 text-xs"
          style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface-subtle)' }}
        >
          {(['NATIVE', 'USD'] as const).map((ccy) => (
            <button
              key={ccy}
              type="button"
              aria-pressed={currency === ccy}
              onClick={() => onCurrencyChange(ccy)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-8 px-3.5 py-1.5 rounded-full font-semibold cursor-pointer transition-colors"
              style={{
                background: currency === ccy ? 'var(--accent-blue-solid)' : 'transparent',
                color: currency === ccy ? 'var(--on-accent-blue)' : 'var(--ink-muted)',
              }}
            >
              {currency === ccy && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
              {ccy === 'NATIVE' ? t('screener.nativeCurrency') : t('screener.currencyUsdEcb')}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-pressed={watchlistOnly}
          onClick={() => onWatchlistOnlyChange(!watchlistOnly)}
          className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-9 px-3.5 py-2 rounded-full border text-xs font-semibold cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
          style={{
            background: watchlistOnly ? 'var(--warning-soft)' : 'var(--bg-surface)',
            borderColor: watchlistOnly ? 'var(--warning)' : 'var(--border-default)',
            color: watchlistOnly ? 'var(--warning-ink)' : 'var(--ink-secondary)',
          }}
        >
          <Star className="w-3.5 h-3.5" fill={watchlistOnly ? 'currentColor' : 'none'} aria-hidden="true" />
          {t('screener.watchlist')} ({watchlistCount})
        </button>

        <button
          type="button"
          onClick={copyFilterLink}
          className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-9 px-3.5 py-2 rounded-full border text-xs font-semibold cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
        >
          {copiedLink ? (
            <Check className="w-3.5 h-3.5" style={{ color: 'var(--positive)' }} aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          {copiedLink ? t('compare.copied') : t('screener.copyLink')}
        </button>
        <StatusAnnouncer visuallyHidden message={copiedLink ? t('compare.copied') : ''} />

        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-9 px-3.5 py-2 rounded-full border text-xs font-semibold cursor-pointer transition-colors hover:border-[var(--brand-cyan)]"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          {t('screener.reset')}
        </button>

        <button
          type="button"
          onClick={onExport}
          className="vp-btn-primary inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-9 px-4 py-2 rounded-full text-xs font-semibold cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          {t('screener.export')}
        </button>
      </div>
    </div>
  );
}
