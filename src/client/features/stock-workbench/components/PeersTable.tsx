import { useId } from 'react';
import { Link } from 'react-router-dom';
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableColumnHeader,
  DataTableHead,
  DataTableRow,
  DataTableRowHeader,
} from '@/client/components/DataTable';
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
  const headingId = useId();

  return (
    <section
      className="rounded-xl border overflow-hidden"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <h2 id={headingId} className="text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('stock.peers')} — {security.gicsSector}
        </h2>
      </div>
      <DataTable aria-labelledby={headingId} className="w-full text-left border-collapse text-xs">
        <DataTableHead>
          <DataTableRow style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}>
            <DataTableColumnHeader className="py-2.5 px-4 font-semibold">Peer</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold">Country</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold text-right">Fwd P/E</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold text-right">P/B</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold text-right">FCF Yield</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold text-right">Sh. Yield</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-4 font-semibold text-center">F-Score</DataTableColumnHeader>
          </DataTableRow>
        </DataTableHead>
        <DataTableBody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {peers.map((p) => {
            const isCurrent = p.id === security.id;
            return (
              <DataTableRow
                key={p.id}
                aria-current={isCurrent ? 'true' : undefined}
                style={{ background: isCurrent ? 'var(--accent-blue-soft)' : 'transparent' }}
              >
                <DataTableRowHeader className="py-2.5 px-4 text-left font-semibold">
                  <div className="inline-flex items-center gap-2 flex-wrap">
                    <Link to={`/stocks/${p.shareClassFigi}`} className="hover:underline" style={{ color: 'var(--accent-blue)' }}>
                      <span className="font-mono-num mr-1.5">{p.primaryTicker}</span>
                      <span style={{ color: 'var(--ink-primary)' }}>{p.name}</span>
                    </Link>
                    {isCurrent && (
                      <span
                        className="inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide shrink-0"
                        style={{
                          background: 'var(--bg-surface)',
                          borderColor: 'var(--accent-blue)',
                          color: 'var(--accent-blue)',
                        }}
                      >
                        Current
                      </span>
                    )}
                  </div>
                </DataTableRowHeader>
                <DataTableCell className="py-2.5 px-3 font-mono-num">{p.countryCode}</DataTableCell>
                <DataTableCell className="py-2.5 px-3 text-right font-mono-num">{formatMultiple(p.fwdPe)}</DataTableCell>
                <DataTableCell className="py-2.5 px-3 text-right font-mono-num">{formatMultiple(p.pbRatio)}</DataTableCell>
                <DataTableCell className="py-2.5 px-3 text-right font-mono-num">{p.fcfYieldPct.toFixed(1)}%</DataTableCell>
                <DataTableCell className="py-2.5 px-3 text-right font-mono-num font-semibold" style={{ color: 'var(--positive)' }}>
                  {p.shareholderYieldPct.toFixed(2)}%
                </DataTableCell>
                <DataTableCell className="py-2.5 px-4 text-center font-mono-num font-bold">{p.piotroskiFScore}/9</DataTableCell>
              </DataTableRow>
            );
          })}
        </DataTableBody>
      </DataTable>
    </section>
  );
}
