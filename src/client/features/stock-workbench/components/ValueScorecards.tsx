import { CheckCircle2, Star, XCircle } from 'lucide-react';
import { StatusIcon } from '@/client/components/StatusIcon';
import { StatusBadge } from '@/client/components/ui/StatusBadge';
import { useI18n } from '@/client/lib/i18n';
import { formatMultiple } from '@/shared/currency';
import { PIOTROSKI_SIGNAL_ROWS } from '@/shared/piotroski';
import type { Security } from '@/shared/types';
import type { StockDetailResponse } from '../stock.types';

interface ValueScorecardsProps {
  security: Security;
  sectorMedians: StockDetailResponse['sectorMedians'];
}

export function ValueScorecards({ security, sectorMedians }: ValueScorecardsProps) {
  const { t } = useI18n();

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <section className="vp-card rounded-2xl p-5 space-y-3">
        <h2 className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('stock.msci')}
        </h2>
        <div className="space-y-2.5 text-sm">
          {[
            { key: 'fwdPe', label: t('scorecard.fwdPe'), val: formatMultiple(security.fwdPe), med: formatMultiple(sectorMedians.fwdPe), better: security.fwdPe <= sectorMedians.fwdPe },
            { key: 'pb', label: t('scorecard.pb'), val: formatMultiple(security.pbRatio), med: formatMultiple(sectorMedians.pbRatio), better: security.pbRatio <= sectorMedians.pbRatio },
            {
              key: 'evToCfo',
              label: t('scorecard.evToCfo'),
              val: security.evToCfo > 0 ? formatMultiple(security.evToCfo) : t('scorecard.evToCfoNaGics40'),
              med: sectorMedians.evToCfo > 0 ? formatMultiple(sectorMedians.evToCfo) : t('scorecard.excluded'),
              better: security.evToCfo > 0 && security.evToCfo <= sectorMedians.evToCfo,
            },
            { key: 'fcfYield', label: t('scorecard.fcfYield'), val: `${security.fcfYieldPct.toFixed(1)}%`, med: `${sectorMedians.fcfYieldPct.toFixed(1)}%`, better: security.fcfYieldPct >= sectorMedians.fcfYieldPct },
            { key: 'totalShYield', label: t('scorecard.totalShYield'), val: `${security.shareholderYieldPct.toFixed(2)}%`, med: `${sectorMedians.shareholderYieldPct.toFixed(2)}%`, better: security.shareholderYieldPct >= sectorMedians.shareholderYieldPct },
          ].map((m) => (
            <div
              key={m.key}
              className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2 px-3 rounded-lg"
              style={{ background: 'var(--bg-surface-subtle)' }}
            >
              <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                {m.label}
              </span>
              <div className="inline-flex flex-wrap items-center justify-end gap-1.5 text-right font-mono-num">
                <span className="font-bold" style={{ color: m.better ? 'var(--positive)' : 'var(--ink-primary)' }}>
                  {m.val}
                </span>
                {m.better && (
                  <StatusBadge
                    tone="positive"
                    size="xs"
                    icon={Star}
                    iconClassName="w-2.5 h-2.5 fill-current shrink-0"
                    label={t('scorecard.beat')}
                    srLabel={t('scorecard.beatsSectorMedian', { metric: m.label })}
                    className="uppercase tracking-wide font-sans"
                  />
                )}
                <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {t('scorecard.medianPrefix')} {m.med}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="vp-card rounded-2xl p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('stock.piotroski')}
          </h2>
          <span
            className="font-mono-num text-sm font-bold px-2.5 py-0.5 rounded-md"
            style={{
              background: security.piotroskiFScore >= 7 ? 'var(--positive-soft)' : 'var(--warning-soft)',
              color: security.piotroskiFScore >= 7 ? 'var(--positive-ink)' : 'var(--warning-ink)',
            }}
          >
            {security.piotroskiFScore} / 9
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {PIOTROSKI_SIGNAL_ROWS.map((item) => {
            const pass = security.piotroskiSignals[item.key];
            return (
              <div
                key={item.key}
                className="flex items-center justify-between px-3 py-2 rounded-lg border text-xs"
                style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}
              >
                <span className="font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  {t(`piotroski.signal.${item.key}`)}
                </span>
                {pass ? (
                  <StatusIcon icon={CheckCircle2} label={t('piotroski.pass')} className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />
                ) : (
                  <StatusIcon icon={XCircle} label={t('piotroski.fail')} className="w-4 h-4 shrink-0" style={{ color: 'var(--negative)' }} />
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
