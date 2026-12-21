import { Link } from 'react-router-dom';
import { useI18n } from '@/client/lib/i18n';
import { formatMultiple } from '@/shared/currency';
import type { Security } from '@/shared/types';
import type { StockDetailResponse } from '../stock.types';

interface PeersTableProps {
  security: Security;
  peers: StockDetailResponse['peers'];
}

export function PeersTable({ security, peers }: PeersTableProps) {
  const { t } = useI18n();

  return (
    <section className="vp-card rounded-2xl overflow-hidden">
      <div className="vp-halftone-cyan px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-default)' }}>
        <h2 className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('stock.peers')} — {security.gicsSector}
        </h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}>
              <th className="py-2.5 px-4 font-semibold">Peer</th>
              <th className="py-2.5 px-3 font-semibold">Country</th>
              <th className="py-2.5 px-3 font-semibold text-right">Fwd P/E</th>
              <th className="py-2.5 px-3 font-semibold text-right">P/B</th>
              <th className="py-2.5 px-3 font-semibold text-right">FCF Yield</th>
              <th className="py-2.5 px-3 font-semibold text-right">Sh. Yield</th>
              <th className="py-2.5 px-4 font-semibold text-center">F-Score</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {peers.map((p) => {
              const isCurrent = p.id === security.id;
              return (
                <tr key={p.id} style={{ background: isCurrent ? 'var(--accent-blue-soft)' : 'transparent' }}>
                  <td className="py-2.5 px-4 font-semibold">
                    <Link to={`/stocks/${p.shareClassFigi}`} className="hover:underline" style={{ color: 'var(--accent-blue)' }}>
                      <span className="font-mono-num mr-1.5">{p.primaryTicker}</span>
                      <span style={{ color: 'var(--ink-primary)' }}>{p.name}</span>
                    </Link>
                  </td>
                  <td className="py-2.5 px-3 font-mono-num">{p.countryCode}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num">{formatMultiple(p.fwdPe)}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num">{formatMultiple(p.pbRatio)}</td>
                  <td className="py-2.5 px-3 text-right font-mono-num">{p.fcfYieldPct.toFixed(1)}%</td>
                  <td className="py-2.5 px-3 text-right font-mono-num font-semibold" style={{ color: 'var(--positive)' }}>
                    {p.shareholderYieldPct.toFixed(2)}%
                  </td>
                  <td className="py-2.5 px-4 text-center font-mono-num font-bold">{p.piotroskiFScore}/9</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
