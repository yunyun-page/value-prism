import { useId } from 'react';
import { Link } from 'react-router-dom';
import { Award, Check, GitCompareArrows, Layers, Star } from 'lucide-react';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { MarketDelayBadge } from '@/client/components/compliance/MarketDelayBadge';
import { formatCurrencyValue, formatPct, normalizeLondonPence } from '@/shared/currency';
import type { EtfHoldingSnapshot, ExchangeListing, Range52W, Security } from '@/shared/types';

interface StockHeaderProps {
  security: Security;
  listings: ExchangeListing[];
  etfHoldings: EtfHoldingSnapshot[];
  activeListing: ExchangeListing;
  range52w: Range52W | null;
  watchlisted: boolean;
  onToggleWatchlist: (figi: string) => void;
  onSelectListing: (listingId: string) => void;
}

export function StockHeader({
  security,
  listings,
  etfHoldings,
  activeListing,
  range52w,
  watchlisted,
  onToggleWatchlist,
  onSelectListing,
}: StockHeaderProps) {
  const { t } = useI18n();
  const venuesLabelId = useId();
  const gbpNorm = normalizeLondonPence(activeListing.lastPrice, activeListing.currency);
  const pos = activeListing.dayChangePct >= 0;
  const position52wPct = range52w ? Math.min(100, Math.max(0, range52w.positionPct)) : 0;

  return (
    <section className="vp-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded" style={{ background: 'var(--accent-blue-soft)', color: 'var(--accent-blue)' }}>
              {security.shareClassFigi}
            </span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded" style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-secondary)' }}>
              {security.countryCode} · {(() => {
                const key = `sector.${security.gicsSector}`;
                return isTranslationKey(key) ? t(key) : security.gicsSector;
              })()}
            </span>
            {security.etfOverlapCount >= 3 && (
              <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full" style={{ background: 'var(--positive-soft)', color: 'var(--positive-ink)' }}>
                <Award className="w-3.5 h-3.5" aria-hidden="true" />
                {t('stock.consensusBadge')} ({t('stock.etfOverlapSuffix', { count: security.etfOverlapCount })})
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-extrabold min-w-0" style={{ color: 'var(--ink-primary)' }}>
              {security.name}
            </h1>
            <button
              type="button"
              aria-pressed={watchlisted}
              onClick={() => void onToggleWatchlist(security.shareClassFigi)}
              className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-8 px-3 py-1 rounded-full border text-xs font-semibold cursor-pointer transition-colors"
              style={{
                background: watchlisted ? 'var(--warning-soft)' : 'var(--bg-surface-subtle)',
                borderColor: watchlisted ? 'var(--warning)' : 'var(--border-subtle)',
                color: watchlisted ? 'var(--warning-ink)' : 'var(--ink-secondary)',
              }}
            >
              <Star className="w-3.5 h-3.5" fill={watchlisted ? 'currentColor' : 'none'} aria-hidden="true" />
              {watchlisted ? t('stock.watched') : t('stock.watch')}
            </button>
            <Link
              to={`/compare?figis=${encodeURIComponent(security.shareClassFigi)}`}
              className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-8 px-3 py-1 rounded-full border text-xs font-semibold hover:opacity-85"
              style={{
                background: 'var(--accent-blue-soft)',
                borderColor: 'var(--accent-blue-border)',
                color: 'var(--accent-blue-ink)',
              }}
            >
              <GitCompareArrows className="w-3.5 h-3.5" aria-hidden="true" />
              {t('stock.compareBtn')}
            </Link>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--ink-muted)' }}>
            ISIN <span className="font-mono-num">{security.isin}</span> · {security.gicsIndustry} · {t('stock.marketCap')}{' '}
            <span className="font-mono-num font-semibold">${security.marketCapUsdBillions.toFixed(1)}B</span>
          </p>
        </div>

        <div className="text-left md:text-right shrink-0">
          <div className="font-mono-num text-3xl font-bold" style={{ color: 'var(--ink-primary)' }}>
            {formatCurrencyValue(activeListing.lastPrice, activeListing.currency)}
          </div>
          <div className="flex items-center justify-start md:justify-end gap-2 mt-1">
            <span
              className="font-mono-num text-sm font-bold"
              style={{ color: pos ? 'var(--positive)' : 'var(--negative)' }}
            >
              {formatPct(activeListing.dayChangePct)}
            </span>
            {gbpNorm.wasPence && (
              <span className="font-mono-num text-xs" style={{ color: 'var(--ink-muted)' }}>
                {t('stock.gbpNormalized', { price: gbpNorm.price.toFixed(2) })}
              </span>
            )}
          </div>
          <div className="mt-2">
            <MarketDelayBadge
              delayType={activeListing.delayType}
              ianaTimezone={activeListing.ianaTimezone}
              mic={activeListing.mic}
            />
          </div>
        </div>
      </div>

      {/* Multi-Exchange Listing Switcher + ETF Membership Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        <div role="group" aria-labelledby={venuesLabelId} className="flex flex-wrap items-center gap-1.5">
          <span id={venuesLabelId} className="text-xs font-semibold mr-1" style={{ color: 'var(--ink-muted)' }}>
            {t('stock.venues')}
          </span>
          {listings.map((l) => {
            const isActive = l.id === activeListing.id;
            return (
              <button
                key={l.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onSelectListing(l.id)}
                className={`inline-flex items-center gap-1 min-h-[44px] sm:min-h-8 px-2.5 py-1 rounded-md text-xs font-mono-num cursor-pointer ${
                  isActive ? 'border-2 font-bold' : 'border font-semibold'
                }`}
                style={{
                  background: isActive ? 'var(--accent-blue-soft)' : 'var(--bg-surface-subtle)',
                  borderColor: isActive ? 'var(--accent-blue)' : 'var(--border-subtle)',
                  color: isActive ? 'var(--accent-blue)' : 'var(--ink-secondary)',
                }}
              >
                {isActive && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                {l.localTicker} ({l.mic} · {l.currency}){l.isPrimary ? ' ★' : ''}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {etfHoldings.map((h) => (
            <Link
              key={h.id}
              to={`/etfs/${h.etfTicker}`}
              className="inline-flex items-center gap-1 min-h-[44px] sm:min-h-7 px-2 py-0.5 rounded text-xs font-mono-num border hover:opacity-80"
              style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
            >
              <Layers className="w-3 h-3" aria-hidden="true" />
              {h.etfTicker} {h.weightPct.toFixed(2)}%
            </Link>
          ))}
        </div>
      </div>
      {/* 52W (1Y) Trading Range + Shareholder Yield Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
        {range52w && range52w.high > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                {t('stock.range52w')}
              </span>
              <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                {formatCurrencyValue(range52w.low, activeListing.currency)} — {formatCurrencyValue(range52w.high, activeListing.currency)}
              </span>
            </div>
            <div className="relative h-2 rounded-full" style={{ background: 'var(--bg-surface-subtle)' }}>
              <div
                className="h-full rounded-full"
                style={{ width: `${position52wPct}%`, background: 'var(--accent-blue)' }}
              />
              <span
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2"
                style={{
                  left: `${position52wPct}%`,
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--accent-blue)',
                }}
              />
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold" style={{ color: 'var(--ink-secondary)' }}>
              {t('stock.yieldBreakdown')}
            </span>
            <span className="font-mono-num font-bold" style={{ color: 'var(--positive)' }}>
              {security.shareholderYieldPct.toFixed(2)}%
            </span>
          </div>
          <div className="h-2 rounded-full overflow-hidden flex" style={{ background: 'var(--bg-surface-subtle)' }}>
            {security.shareholderYieldPct > 0 && (
              <>
                <div
                  className="h-full"
                  style={{
                    width: `${(security.dividendYieldPct / security.shareholderYieldPct) * 100}%`,
                    background: 'var(--accent-blue)',
                  }}
                  title={t('stock.dividendYieldTitle', { pct: security.dividendYieldPct.toFixed(2) })}
                />
                <div
                  className="h-full"
                  style={{
                    width: `${(security.buybackYieldPct / security.shareholderYieldPct) * 100}%`,
                    background: 'var(--positive)',
                  }}
                  title={t('stock.buybackYieldTitle', { pct: security.buybackYieldPct.toFixed(2) })}
                />
              </>
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono-num" style={{ color: 'var(--ink-muted)' }}>
            <span>{t('stock.dividend')} {security.dividendYieldPct.toFixed(2)}%</span>
            <span>{t('stock.buyback')} {security.buybackYieldPct.toFixed(2)}%</span>
          </div>
        </div>
      </div>
    </section>
  );
}
