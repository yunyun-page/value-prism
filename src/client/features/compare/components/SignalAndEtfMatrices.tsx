import { Link } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import { PIOTROSKI_SIGNAL_ROWS } from '@/shared/piotroski';
import type { CompareSecurityItem } from '@/shared/types';
import { ANCHOR_ETFS } from '../compare.constants';

interface SignalAndEtfMatricesProps {
  items: CompareSecurityItem[];
}

export function SignalAndEtfMatrices({ items }: SignalAndEtfMatricesProps) {
  const { t } = useI18n();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section
        className="lg:col-span-7 vp-card rounded-2xl overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
      >
        <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('compare.piotroskiMatrix')}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}>
                <th className="py-2.5 px-4 font-semibold">Signal</th>
                {items.map((it) => (
                  <th key={it.security.shareClassFigi} className="py-2.5 px-3 font-mono-num text-center font-bold">
                    {it.primaryListing.localTicker} ({it.security.piotroskiFScore}/9)
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {PIOTROSKI_SIGNAL_ROWS.map((sig) => (
                <tr key={sig.key}>
                  <td className="py-2 px-4 font-medium" style={{ color: 'var(--ink-secondary)' }}>
                    {sig.label}
                  </td>
                  {items.map((it) => {
                    const pass = it.security.piotroskiSignals[sig.key];
                    return (
                      <td key={`${sig.key}-${it.security.shareClassFigi}`} className="py-2 px-3 text-center">
                        {pass ? (
                          <CheckCircle2 className="w-4 h-4 inline" style={{ color: 'var(--positive)' }} aria-label="Pass" />
                        ) : (
                          <XCircle className="w-4 h-4 inline" style={{ color: 'var(--negative)' }} aria-label="Fail" />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section
        className="lg:col-span-5 vp-card rounded-2xl overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
      >
        <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('compare.etfMatrix')}
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}>
                <th className="py-2.5 px-4 font-semibold">ETF</th>
                {items.map((it) => (
                  <th key={it.security.shareClassFigi} className="py-2.5 px-3 font-mono-num text-right font-bold">
                    {it.primaryListing.localTicker}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {ANCHOR_ETFS.map((etfTicker) => (
                <tr key={etfTicker}>
                  <td className="py-2 px-4 font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                    <Link to={`/etfs/${etfTicker}`} className="hover:underline">
                      {etfTicker}
                    </Link>
                  </td>
                  {items.map((it) => {
                    const match = it.etfHoldings.find((h) => h.etfTicker === etfTicker);
                    return (
                      <td key={`${etfTicker}-${it.security.shareClassFigi}`} className="py-2 px-3 text-right font-mono-num">
                        {match ? (
                          <span className="font-semibold" style={{ color: 'var(--positive)' }}>
                            {match.weightPct.toFixed(2)}%
                          </span>
                        ) : (
                          <span style={{ color: 'var(--ink-muted)' }}>—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
