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
import { isTranslationKey, useI18n } from '@/client/lib/i18n';
import { formatMultiple, formatPct } from '@/shared/currency';
import type { EtfsResponse } from '../etf.types';

interface AnchorEtfTableProps {
  etfs: EtfsResponse['etfs'];
}

export function AnchorEtfTable({ etfs }: AnchorEtfTableProps) {
  const { t } = useI18n();

  return (
    <section className="vp-card rounded-2xl overflow-hidden">
      <DataTable
        caption={t('etfs.title')}
        captionVisuallyHidden
        className="w-full min-w-[840px] text-left border-collapse text-sm"
      >
        <DataTableHead>
          <DataTableRow
            className="border-b text-xs uppercase tracking-wider"
            style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)', color: 'var(--ink-muted)' }}
          >
            <DataTableColumnHeader className="py-3 px-4 font-semibold whitespace-nowrap">{t('etfs.colEtfIssuer')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-3 font-semibold whitespace-nowrap">{t('etfs.colStrategyStyle')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-3 font-semibold whitespace-nowrap">{t('etfs.colMarketScope')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-3 font-semibold text-right whitespace-nowrap">{t('etfDetail.indexedDeclared')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-3 font-semibold text-right whitespace-nowrap">{t('etfs.colTer')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-3 font-semibold text-right whitespace-nowrap">{t('etfs.colAum')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-3 font-semibold text-right whitespace-nowrap">{t('etfs.colPe')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-3 font-semibold text-right whitespace-nowrap">{t('etfs.colPb')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-4 font-semibold text-right whitespace-nowrap">{t('pulse.metric1d')}</DataTableColumnHeader>
          </DataTableRow>
        </DataTableHead>
        <DataTableBody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {etfs.map((etf) => {
            const strategyKey = `strategy.${etf.strategyType}`;
            const strategyLabel = isTranslationKey(strategyKey)
              ? t(strategyKey)
              : etf.strategyType.replace(/_/g, ' ');
            return (
              <DataTableRow key={etf.ticker} style={{ height: 54 }}>
                <DataTableRowHeader className="py-3 px-4 text-left font-normal">
                  <Link to={`/etfs/${etf.ticker}`} className="group block">
                    <span className="font-mono-num font-bold group-hover:underline" style={{ color: 'var(--accent-blue)' }}>
                      {etf.ticker}
                    </span>
                    <div className="text-xs" style={{ color: 'var(--ink-secondary)' }}>
                      {etf.name} · <span style={{ color: 'var(--ink-muted)' }}>{etf.issuer}</span>
                    </div>
                  </Link>
                </DataTableRowHeader>
                <DataTableCell className="py-3 px-3 whitespace-nowrap">
                  <span
                    className="inline-flex items-center whitespace-nowrap text-xs font-semibold px-2.5 py-0.5 rounded-full"
                    style={{
                      background: etf.strategyType === 'sector_relative_value' ? 'var(--accent-blue-soft)' : 'var(--positive-soft)',
                      color: etf.strategyType === 'sector_relative_value' ? 'var(--accent-blue)' : 'var(--positive-ink)',
                    }}
                  >
                    {strategyLabel}
                  </span>
                </DataTableCell>
                <DataTableCell className="py-3 px-3 text-xs whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
                  {etf.regionScope}
                </DataTableCell>
                <DataTableCell className="py-3 px-3 text-right font-mono-num text-xs whitespace-nowrap">
                  <span className="font-bold" style={{ color: 'var(--accent-blue)' }}>{etf.indexedHoldingsCount ?? 0}</span>
                  <span style={{ color: 'var(--ink-muted)' }}> / {etf.holdingsCount}</span>
                </DataTableCell>
                <DataTableCell className="py-3 px-3 text-right font-mono-num whitespace-nowrap">{etf.terPct.toFixed(2)}%</DataTableCell>
                <DataTableCell className="py-3 px-3 text-right font-mono-num whitespace-nowrap">${etf.aumBillionsUsd.toFixed(1)}B</DataTableCell>
                <DataTableCell className="py-3 px-3 text-right font-mono-num whitespace-nowrap">{formatMultiple(etf.weightedPe)}</DataTableCell>
                <DataTableCell className="py-3 px-3 text-right font-mono-num whitespace-nowrap">{formatMultiple(etf.weightedPb)}</DataTableCell>
                <DataTableCell
                  className="py-3 px-4 text-right font-mono-num font-semibold whitespace-nowrap"
                  style={{ color: etf.dayChangePct >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {formatPct(etf.dayChangePct)}
                </DataTableCell>
              </DataTableRow>
            );
          })}
        </DataTableBody>
      </DataTable>
    </section>
  );
}
