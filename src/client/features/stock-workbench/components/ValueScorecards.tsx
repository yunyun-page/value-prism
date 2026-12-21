import { CheckCircle2, XCircle } from 'lucide-react';
import { StatusIcon } from '@/client/components/StatusIcon';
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
      <section
        className="rounded-xl border p-4 space-y-3"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
      >
        <h2 className="text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('stock.msci')}
        </h2>
        <div className="space-y-2.5 text-sm">
          {[
            { label: 'Forward P/E', val: formatMultiple(security.fwdPe), med: formatMultiple(sectorMedians.fwdPe), better: security.fwdPe <= sectorMedians.fwdPe },
            { label: 'Price / Book (P/B)', val: formatMultiple(security.pbRatio), med: formatMultiple(sectorMedians.pbRatio), better: security.pbRatio <= sectorMedians.pbRatio },
            {
              label: 'EV / Operating Cash Flow',
              val: security.evToCfo > 0 ? formatMultiple(security.evToCfo) : 'N/A (GICS 40)',
              med: sectorMedians.evToCfo > 0 ? formatMultiple(sectorMedians.evToCfo) : 'Excluded',
              better: security.evToCfo > 0 && security.evToCfo <= sectorMedians.evToCfo,
            },
            { label: 'Free Cash Flow Yield', val: `${security.fcfYieldPct.toFixed(1)}%`, med: `${sectorMedians.fcfYieldPct.toFixed(1)}%`, better: security.fcfYieldPct >= sectorMedians.fcfYieldPct },
            { label: 'Total Shareholder Yield', val: `${security.shareholderYieldPct.toFixed(2)}%`, med: `${sectorMedians.shareholderYieldPct.toFixed(2)}%`, better: security.shareholderYieldPct >= sectorMedians.shareholderYieldPct },
          ].map((m) => (
            <div
              key={m.label}
              className="flex items-center justify-between py-2 px-3 rounded-lg"
              style={{ background: 'var(--bg-surface-subtle)' }}
            >
              <span className="text-xs font-medium" style={{ color: 'var(--ink-secondary)' }}>
                {m.label}
              </span>
              <div className="text-right font-mono-num">
                <span className="font-bold mr-2" style={{ color: m.better ? 'var(--positive)' : 'var(--ink-primary)' }}>
                  {m.val}
                </span>
                <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  med {m.med}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section
        className="rounded-xl border p-4 space-y-3"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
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
                  {item.label}
                </span>
                {pass ? (
                  <StatusIcon icon={CheckCircle2} label="Pass" className="w-4 h-4 shrink-0" style={{ color: 'var(--positive)' }} />
                ) : (
                  <StatusIcon icon={XCircle} label="Fail" className="w-4 h-4 shrink-0" style={{ color: 'var(--negative)' }} />
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
