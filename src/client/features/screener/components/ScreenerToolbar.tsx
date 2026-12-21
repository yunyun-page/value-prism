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
        <h1 className="text-xl font-bold" style={{ color: 'var(--ink-primary)' }}>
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
          className="inline-flex rounded-lg border p-0.5 text-xs"
          style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface-subtle)' }}
        >
          {(['NATIVE', 'USD'] as const).map((ccy) => (
            <button
              key={ccy}
              type="button"
              aria-pressed={currency === ccy}
              onClick={() => onCurrencyChange(ccy)}
              className="px-3 py-1.5 rounded-md font-semibold cursor-pointer"
              style={{
                background: currency === ccy ? 'var(--bg-surface)' : 'transparent',
                color: currency === ccy ? 'var(--accent-blue)' : 'var(--ink-muted)',
              }}
            >
              {ccy === 'NATIVE' ? t('screener.nativeCurrency') : 'USD (ECB FX)'}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-pressed={watchlistOnly}
          onClick={() => onWatchlistOnlyChange(!watchlistOnly)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer"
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
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer"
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
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer"
          style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', color: 'var(--ink-secondary)' }}
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          {t('screener.reset')}
        </button>

        <button
          type="button"
          onClick={onExport}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
          style={{ background: 'var(--accent-blue)' }}
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          {t('screener.export')}
        </button>
      </div>
    </div>
  );
}
