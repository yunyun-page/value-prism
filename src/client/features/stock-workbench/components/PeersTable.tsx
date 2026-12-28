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
import { EmptyState } from '@/client/components/AsyncState';
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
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
  const sectorKey = `sector.${security.gicsSector}`;
  const sectorLabel = isTranslationKey(sectorKey) ? t(sectorKey) : security.gicsSector;

  return (
    <section className="vp-card rounded-2xl overflow-hidden">
      <div className="vp-halftone-cyan px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-default)' }}>
        <h2 id={headingId} className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('stock.peers')} — {sectorLabel}
        </h2>
      </div>
      {peers.length === 0 ? (
        <div className="px-5">
          <EmptyState message={t('common.empty')} compact />
        </div>
      ) : (
      <DataTable aria-labelledby={headingId} className="w-full text-left border-collapse text-xs">
        <DataTableHead>
          <DataTableRow style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}>
            <DataTableColumnHeader className="py-2.5 px-4 font-semibold">{t('peers.colPeer')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold">{t('peers.colCountry')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold text-right">{t('pulse.metricFwdPe')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold text-right">{t('peers.colPb')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold text-right">{t('peers.colFcfYield')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-3 font-semibold text-right">{t('peers.colShYield')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2.5 px-4 font-semibold text-center">{t('pulse.metricFScore')}</DataTableColumnHeader>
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
                        {t('peers.current')}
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
      )}
    </section>
  );
}
