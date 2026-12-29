import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableColumnHeader,
  DataTableHead,
  DataTableRow,
  DataTableRowHeader,
} from '@/client/components/DataTable';
import { SortableColumnHeader, type SortDirection } from '@/client/components/ui/SortableColumnHeader';
import { StatusAnnouncer } from '@/client/components/ui/StatusAnnouncer';
import { isTranslationKey, useI18n, type TranslationKey } from '@/client/lib/i18n';
import { ThesisBadge } from '@/client/components/thesis/ThesisBadge';
import { formatCurrencyValue, formatMultiple, formatPct } from '@/shared/currency';
import type { ScreenerRow } from '@/worker/db/repository';
import { PAGE_SIZE } from '../screener.constants';

const SORT_COLUMN_LABEL_KEYS: Record<string, TranslationKey> = {
  dayChangePct: 'pulse.metric1d',
  fwdPe: 'pulse.metricFwdPe',
  fcfYieldPct: 'screener.colFcfYld',
  shareholderYieldPct: 'screener.colShYield',
  piotroskiFScore: 'pulse.metricFScore',
};

interface ScreenerTableProps {
  rows: ScreenerRow[];
  totalCount: number;
  page: number;
  onPageChange: (next: number) => void;
  currency: 'NATIVE' | 'USD';
  loading: boolean;
  error: string | null;
  sortBy: string;
  sortDir: SortDirection;
  onSort: (col: string) => void;
  watchlistFigis: Set<string>;
  onToggleWatchlist: (figi: string) => void;
  compareFigis: string[];
  onToggleCompareFigi: (figi: string) => void;
}

export function ScreenerTable({
  rows,
  totalCount,
  page,
  onPageChange,
  currency,
  loading,
  error,
  sortBy,
  sortDir,
  onSort,
  watchlistFigis,
  onToggleWatchlist,
  compareFigis,
  onToggleCompareFigi,
}: ScreenerTableProps) {
  const { t } = useI18n();
  const limitHintId = useId();
  const compareLimitReached = compareFigis.length >= 4;
  const prevSortRef = useRef({ sortBy, sortDir });
  const [sortAnnouncement, setSortAnnouncement] = useState('');

  useEffect(() => {
    const prev = prevSortRef.current;
    if (prev.sortBy !== sortBy || prev.sortDir !== sortDir) {
      prevSortRef.current = { sortBy, sortDir };
      const colKey = SORT_COLUMN_LABEL_KEYS[sortBy];
      const columnLabel = colKey ? t(colKey) : sortBy === 'pbRatio' ? t('screener.colPb') : sortBy;
      const directionLabel = sortDir === 'asc' ? t('screener.sortAsc') : t('screener.sortDesc');
      setSortAnnouncement(t('screener.sortedBy', { column: columnLabel, direction: directionLabel }));
    }
  }, [sortBy, sortDir, t]);

  return (
    <section aria-busy={loading} className="vp-card rounded-2xl overflow-hidden">
      {compareLimitReached && (
        <span id={limitHintId} className="sr-only">
          {t('screener.compareLimitReached')}
        </span>
      )}
      <div className="vp-halftone-cyan px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs" style={{ borderColor: 'var(--border-default)', color: 'var(--ink-muted)' }}>
        <StatusAnnouncer as="span">
          {t('screener.showing')} <strong className="font-mono-num" style={{ color: 'var(--ink-primary)' }}>{rows.length}</strong> {t('screener.ofCount')}{' '}
          <strong className="font-mono-num" style={{ color: 'var(--ink-primary)' }}>{totalCount}</strong> {t('screener.developedEquitiesNote')}
        </StatusAnnouncer>
        <StatusAnnouncer visuallyHidden message={sortAnnouncement} />
        <StatusAnnouncer visuallyHidden message={loading ? t('screener.loadingResults') : ''} />
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => onPageChange(Math.max(0, page - 1))}
            className="min-h-[44px] sm:min-h-8 px-2.5 py-1 rounded border font-semibold cursor-pointer disabled:opacity-40"
            style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
          >
            {t('screener.prev')}
          </button>
          <span className="font-mono-num">
            {t('screener.page')} {page + 1} / {Math.max(1, Math.ceil(totalCount / PAGE_SIZE))}
          </span>
          <button
            type="button"
            disabled={(page + 1) * PAGE_SIZE >= totalCount}
            onClick={() => onPageChange(page + 1)}
            className="min-h-[44px] sm:min-h-8 px-2.5 py-1 rounded border font-semibold cursor-pointer disabled:opacity-40"
            style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)', color: 'var(--ink-primary)' }}
          >
            {t('screener.next')}
          </button>
        </div>
      </div>

      <DataTable
        caption={t('screener.title')}
        captionVisuallyHidden
        className="w-full text-left border-collapse text-sm"
      >
        <DataTableHead>
          <DataTableRow
            className="border-b text-xs uppercase tracking-wider"
            style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)', color: 'var(--ink-muted)' }}
          >
            <DataTableColumnHeader className="py-3 px-4 font-semibold">{t('screener.securityVenue')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-3 font-semibold text-right">{t('screener.price')} ({currency})</DataTableColumnHeader>
            <SortableColumnHeader column="dayChangePct" label={t('pulse.metric1d')} activeSortBy={sortBy} activeSortDir={sortDir} onSort={onSort} align="right" />
            <SortableColumnHeader column="fwdPe" label={t('pulse.metricFwdPe')} activeSortBy={sortBy} activeSortDir={sortDir} onSort={onSort} align="right" />
            <SortableColumnHeader column="pbRatio" label={t('screener.colPb')} activeSortBy={sortBy} activeSortDir={sortDir} onSort={onSort} align="right" />
            <SortableColumnHeader column="fcfYieldPct" label={t('screener.colFcfYld')} activeSortBy={sortBy} activeSortDir={sortDir} onSort={onSort} align="right" />
            <SortableColumnHeader column="shareholderYieldPct" label={t('screener.colShYield')} activeSortBy={sortBy} activeSortDir={sortDir} onSort={onSort} align="right" />
            <SortableColumnHeader column="piotroskiFScore" label={t('pulse.metricFScore')} activeSortBy={sortBy} activeSortDir={sortDir} onSort={onSort} align="center" />
            <DataTableColumnHeader className="py-3 px-3 font-semibold">{t('screener.etfOverlap')}</DataTableColumnHeader>
            <DataTableColumnHeader className="py-3 px-4 font-semibold">{t('thesis.aiThesis')}</DataTableColumnHeader>
          </DataTableRow>
        </DataTableHead>
        <DataTableBody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {rows.map((row) => {
            const pos = row.dayChangePct >= 0;
            return (
              <DataTableRow
                key={row.shareClassFigi}
                className="vp-row-hover transition-colors"
                style={{ height: 46 }}
              >
                <DataTableRowHeader className="py-1.5 px-4 font-normal text-left">
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={compareFigis.includes(row.shareClassFigi)}
                      disabled={compareLimitReached && !compareFigis.includes(row.shareClassFigi)}
                      onChange={() => onToggleCompareFigi(row.shareClassFigi)}
                      aria-label={t('screener.selectForComparison', { name: row.name })}
                      aria-describedby={compareLimitReached && !compareFigis.includes(row.shareClassFigi) ? limitHintId : undefined}
                      className="mt-0.5 sm:mt-1.5 rounded cursor-pointer accent-blue-600 w-11 h-11 sm:w-6 sm:h-6"
                      style={{ accentColor: 'var(--ink-primary)' }}
                    />
                    <button
                      type="button"
                      aria-pressed={watchlistFigis.has(row.shareClassFigi)}
                      onClick={() => void onToggleWatchlist(row.shareClassFigi)}
                      className="mt-0.5 p-1 rounded cursor-pointer min-h-[44px] min-w-[44px] sm:min-h-6 sm:min-w-6 inline-flex items-center justify-center"
                      style={{ color: watchlistFigis.has(row.shareClassFigi) ? 'var(--warning)' : 'var(--ink-muted)' }}
                      aria-label={`${t('screener.watchlist')}: ${row.name}`}
                    >
                      <Star
                        className="w-4 h-4"
                        fill={watchlistFigis.has(row.shareClassFigi) ? 'currentColor' : 'none'}
                        aria-hidden="true"
                      />
                    </button>
                    <Link to={`/stocks/${row.shareClassFigi}`} className="group block">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num font-bold text-sm group-hover:underline" style={{ color: 'var(--accent-blue)' }}>
                          {row.primaryListing.localTicker}
                        </span>
                        <span className="text-xs px-1.5 py-0.5 rounded font-mono-num font-semibold" style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-secondary)' }}>
                          {row.countryCode} · {row.primaryListing.mic}
                        </span>
                      </div>
                      <div className="text-xs font-medium mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
                        {row.name}{' '}
                        <span style={{ color: 'var(--ink-muted)' }}>
                          · {(() => {
                            const sectorKey = `sector.${row.gicsSector}`;
                            return isTranslationKey(sectorKey) ? t(sectorKey) : row.gicsSector;
                          })()}
                        </span>
                      </div>
                    </Link>
                  </div>
                </DataTableRowHeader>
                <DataTableCell className="py-1.5 px-3 text-right font-mono-num font-semibold">
                  <div>{formatCurrencyValue(row.displayPrice, row.displayCurrency)}</div>
                  {row.normalizedGbpPrice && currency === 'NATIVE' && (
                    <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      = £{row.normalizedGbpPrice.toFixed(2)}
                    </div>
                  )}
                </DataTableCell>
                <DataTableCell
                  className="py-1.5 px-3 text-right font-mono-num font-semibold"
                  style={{ color: pos ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {formatPct(row.dayChangePct)}
                </DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-right font-mono-num">{formatMultiple(row.fwdPe)}</DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-right font-mono-num">{formatMultiple(row.pbRatio)}</DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-right font-mono-num">{row.fcfYieldPct.toFixed(1)}%</DataTableCell>
                <DataTableCell
                  className="py-1.5 px-3 text-right font-mono-num font-semibold"
                  style={{ color: row.shareholderYieldPct >= 0 ? 'var(--positive)' : 'var(--negative)' }}
                >
                  {row.shareholderYieldPct.toFixed(2)}%
                </DataTableCell>
                <DataTableCell className="py-1.5 px-3 text-center">
                  <span
                    className="inline-block font-mono-num font-bold text-xs px-2 py-1 rounded-md"
                    style={{
                      background: row.piotroskiFScore >= 7 ? 'var(--positive-soft)' : row.piotroskiFScore >= 5 ? 'var(--warning-soft)' : 'var(--negative-soft)',
                      color: row.piotroskiFScore >= 7 ? 'var(--positive-ink)' : row.piotroskiFScore >= 5 ? 'var(--warning-ink)' : 'var(--negative-ink)',
                    }}
                  >
                    {row.piotroskiFScore}/9
                  </span>
                </DataTableCell>
                <DataTableCell className="py-1.5 px-3">
                  <div className="flex flex-wrap gap-1">
                    {row.etfMemberships.slice(0, 4).map((m) => (
                      <span
                        key={m.etfTicker}
                        className="font-mono-num text-[11px] px-1.5 py-0.5 rounded border"
                        style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)', color: 'var(--ink-secondary)' }}
                      >
                        {m.etfTicker}
                      </span>
                    ))}
                  </div>
                </DataTableCell>
                <DataTableCell className="py-1.5 px-4">
                  <ThesisBadge status={row.thesisStatus} />
                </DataTableCell>
              </DataTableRow>
            );
          })}
          {loading && rows.length === 0 &&
            Array.from({ length: PAGE_SIZE }).map((_, idx) => (
              <DataTableRow key={`skeleton-${idx}`} aria-hidden="true" className="animate-pulse" style={{ height: 46 }}>
                <DataTableCell colSpan={10} className="py-1.5 px-3" />
              </DataTableRow>
            ))}
          {!loading && !error && rows.length === 0 && (
            <DataTableRow>
              <DataTableCell colSpan={10} className="py-10 text-center text-sm" style={{ color: 'var(--ink-muted)' }}>
                {t('screener.noMatch')}
              </DataTableCell>
            </DataTableRow>
          )}
        </DataTableBody>
      </DataTable>
    </section>
  );
}
