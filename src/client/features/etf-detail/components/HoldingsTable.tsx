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
import { ThesisBadge } from '@/client/components/thesis/ThesisBadge';
import { formatMultiple } from '@/shared/currency';
import type { EtfDetailResponse } from '../etfDetail.types';

interface HoldingsTableProps {
  ticker: string;
  holdings: EtfDetailResponse['holdings'];
}

export function HoldingsTable({ ticker, holdings }: HoldingsTableProps) {
  const { t } = useI18n();
  const headingId = useId();

  return (
    <section className="vp-card rounded-2xl overflow-hidden">
      <div className="vp-halftone-cyan px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-default)' }}>
        <h2 id={headingId} className="font-display text-sm font-bold">
          {ticker} {t('etfDetail.constituentsWord')} ({holdings.length})
        </h2>
        <span className="text-xs" style={{ color: 'var(--ink-muted)' }}>
          {t('etfDetail.openWorkbenchHint')}
        </span>
      </div>

      <DataTable aria-labelledby={headingId} className="w-full text-left border-collapse text-xs">
        <DataTableHead>
          <DataTableRow
            className="border-b text-[11px] uppercase tracking-wider"
            style={{
              background: 'var(--bg-surface-subtle)',
              borderColor: 'var(--border-default)',
              color: 'var(--ink-muted)',
              height: 36,
            }}
          >
            <DataTableColumnHeader className="py-2 px-4 font-semibold">{t('etfDetail.thSecurity')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2 px-3 font-semibold text-right whitespace-nowrap">{t('etfDetail.thWeight')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2 px-3 font-semibold text-right whitespace-nowrap">{t('pulse.metricFwdPe')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2 px-3 font-semibold text-right whitespace-nowrap">{t('etfDetail.thPb')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2 px-3 font-semibold text-right whitespace-nowrap">{t('etfDetail.thYield')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2 px-3 font-semibold text-center whitespace-nowrap">{t('pulse.metricFScore')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2 px-3 font-semibold text-center whitespace-nowrap">{t('etfDetail.thOverlap')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-2 px-4 font-semibold whitespace-nowrap">{t('thesis.aiThesis')}</DataTableColumnHeader>
          </DataTableRow>
        </DataTableHead>
        <DataTableBody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {holdings.map((h) => {
            return (
              <DataTableRow key={h.id} className="hover:bg-[var(--bg-surface-subtle)] transition-colors" style={{ height: 38 }}>
                <DataTableRowHeader className="py-1.5 px-4 max-w-[340px] text-left font-normal">
                  <Link
                    to={`/stocks/${h.shareClassFigi}`}
                    className="group flex items-center gap-2 whitespace-nowrap overflow-hidden"
                  >
                    <span className="font-mono-num font-bold group-hover:underline shrink-0" style={{ color: 'var(--ink-primary)' }}>
                      {h.primaryListing.localTicker}
                    </span>
                    <span className="truncate" style={{ color: 'var(--ink-secondary)' }}>
                      {h.name}
                    </span>
                    <span
                      className="font-mono-num text-[10px] px-1.5 py-0.5 rounded shrink-0"
                      style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-muted)' }}
                    >
                      {h.countryCode} · {h.primaryListing.mic}
                    </span>
                  </Link>
                </DataTableRowHeader>
                <DataTableCell className="py-1.5 px-3 text-right font-mono-num font-bold whitespace-nowrap" style={{ color: 'var(--ink-primary)' }}>
                  {h.weightPct.toFixed(2)}%
                </DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-right font-mono-num whitespace-nowrap">{formatMultiple(h.fwdPe)}</DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-right font-mono-num whitespace-nowrap">{formatMultiple(h.pbRatio)}</DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-right font-mono-num font-semibold whitespace-nowrap" style={{ color: h.shareholderYieldPct > 0 ? 'var(--positive)' : 'var(--ink-secondary)' }}>
                  {h.shareholderYieldPct > 0 ? '+' : ''}{h.shareholderYieldPct.toFixed(2)}%
                </DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-center font-mono-num font-bold whitespace-nowrap">{h.piotroskiFScore}/9</DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-center font-mono-num whitespace-nowrap">{h.etfOverlapCount}/7</DataTableCell>
                <DataTableCell className="py-1.5 px-4 whitespace-nowrap">
                  <ThesisBadge status={h.thesisStatus} compact />
                </DataTableCell>
              </DataTableRow>
            );
          })}
        </DataTableBody>
      </DataTable>
    </section>
  );
}
