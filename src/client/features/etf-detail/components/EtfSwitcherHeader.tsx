import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';
import type { AnchorEtf } from '@/shared/types';

interface EtfSwitcherHeaderProps {
  activeTicker: string;
  peerEtfs: AnchorEtf[];
}

export function EtfSwitcherHeader({ activeTicker, peerEtfs }: EtfSwitcherHeaderProps) {
  const { t } = useI18n();

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link
        to="/etfs"
        className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline"
        style={{ color: 'var(--accent-blue)' }}
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        {t('etfDetail.allAnchors')}
      </Link>

      <nav aria-label={t('etfDetail.peerNavLabel')} className="flex flex-wrap gap-1.5">
        {peerEtfs.map((p) => {
          const active = p.ticker === activeTicker;
          return (
            <Link
              key={p.ticker}
              to={`/etfs/${p.ticker}`}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex items-center justify-center px-3 py-1 min-h-[32px] rounded-full text-xs font-mono-num font-bold transition-colors ${
                active ? 'border-2 underline decoration-2 underline-offset-2' : 'border'
              }`}
              style={{
                background: active ? 'var(--brand-cobalt)' : 'var(--bg-surface)',
                borderColor: active ? 'var(--brand-cobalt)' : 'var(--border-default)',
                color: active ? '#FFFFFF' : 'var(--ink-secondary)',
              }}
            >
              {p.ticker}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
