import { useId } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, XCircle } from 'lucide-react';
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableColumnHeader,
  DataTableHead,
  DataTableRow,
  DataTableRowHeader,
} from '@/client/components/DataTable';
import { StatusIcon } from '@/client/components/StatusIcon';
import { useI18n } from '@/client/lib/i18n';
import { PIOTROSKI_SIGNAL_ROWS } from '@/shared/piotroski';
import type { CompareSecurityItem } from '@/shared/types';
import { ANCHOR_ETFS } from '../compare.constants';

interface SignalAndEtfMatricesProps {
  items: CompareSecurityItem[];
}

export function SignalAndEtfMatrices({ items }: SignalAndEtfMatricesProps) {
  const { t } = useI18n();
  const piotroskiHeadingId = useId();
  const etfHeadingId = useId();

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section
        className="lg:col-span-7 vp-card rounded-2xl overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
      >
        <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 id={piotroskiHeadingId} className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('compare.piotroskiMatrix')}
          </h2>
        </div>
        <DataTable aria-labelledby={piotroskiHeadingId} className="w-full text-left border-collapse text-xs">
          <DataTableHead>
            <DataTableRow style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}>
              <DataTableColumnHeader className="py-2.5 px-4 font-semibold">{t('compare.colSignal')}</DataTableColumnHeader>
              {items.map((it) => (
                <DataTableColumnHeader key={it.security.shareClassFigi} className="py-2.5 px-3 font-mono-num text-center font-bold">
                  {it.primaryListing.localTicker} ({it.security.piotroskiFScore}/9)
                </DataTableColumnHeader>
              ))}
            </DataTableRow>
          </DataTableHead>
          <DataTableBody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {PIOTROSKI_SIGNAL_ROWS.map((sig) => (
              <DataTableRow key={sig.key}>
                <DataTableRowHeader className="py-2 px-4 text-left font-medium" style={{ color: 'var(--ink-secondary)' }}>
                  {t(`piotroski.signal.${sig.key}`)}
                </DataTableRowHeader>
                {items.map((it) => {
                  const pass = it.security.piotroskiSignals[sig.key];
                  return (
                    <DataTableCell key={`${sig.key}-${it.security.shareClassFigi}`} className="py-2 px-3 text-center">
                      {pass ? (
                        <StatusIcon icon={CheckCircle2} label={t('piotroski.pass')} className="w-4 h-4 inline" style={{ color: 'var(--positive)' }} />
                      ) : (
                        <StatusIcon icon={XCircle} label={t('piotroski.fail')} className="w-4 h-4 inline" style={{ color: 'var(--negative)' }} />
                      )}
                    </DataTableCell>
                  );
                })}
              </DataTableRow>
            ))}
          </DataTableBody>
        </DataTable>
      </section>

      <section
        className="lg:col-span-5 vp-card rounded-2xl overflow-hidden"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
      >
        <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 id={etfHeadingId} className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
            {t('compare.etfMatrix')}
          </h2>
        </div>
        <DataTable aria-labelledby={etfHeadingId} className="w-full text-left border-collapse text-xs">
          <DataTableHead>
            <DataTableRow style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}>
              <DataTableColumnHeader className="py-2.5 px-4 font-semibold">ETF</DataTableColumnHeader>
              {items.map((it) => (
                <DataTableColumnHeader key={it.security.shareClassFigi} className="py-2.5 px-3 font-mono-num text-right font-bold">
                  {it.primaryListing.localTicker}
                </DataTableColumnHeader>
              ))}
            </DataTableRow>
          </DataTableHead>
          <DataTableBody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {ANCHOR_ETFS.map((etfTicker) => (
              <DataTableRow key={etfTicker}>
                <DataTableRowHeader className="py-2 px-4 text-left font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                  <Link to={`/etfs/${etfTicker}`} className="hover:underline">
                    {etfTicker}
                  </Link>
                </DataTableRowHeader>
                {items.map((it) => {
                  const match = it.etfHoldings.find((h) => h.etfTicker === etfTicker);
                  return (
                    <DataTableCell key={`${etfTicker}-${it.security.shareClassFigi}`} className="py-2 px-3 text-right font-mono-num">
                      {match ? (
                        <span className="font-semibold" style={{ color: 'var(--positive)' }}>
                          {match.weightPct.toFixed(2)}%
                        </span>
                      ) : (
                        <span style={{ color: 'var(--ink-muted)' }}>—</span>
                      )}
                    </DataTableCell>
                  );
                })}
              </DataTableRow>
            ))}
          </DataTableBody>
        </DataTable>
      </section>
    </div>
  );
}
