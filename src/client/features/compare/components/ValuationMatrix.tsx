import { useId } from 'react';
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
import { useI18n } from '@/client/lib/i18n';
import { useTheme } from '@/client/lib/theme';
import { getCompareSeriesColors } from '@/client/components/charts/CompareReturnChart';
import type { CompareSecurityItem } from '@/shared/types';
import { buildValuationRows } from '../valuation';

interface ValuationMatrixProps {
  items: CompareSecurityItem[];
  range: '1M' | '3M' | '6M' | '1Y';
}

export function ValuationMatrix({ items, range }: ValuationMatrixProps) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const seriesColors = getCompareSeriesColors(theme);
  const headingId = useId();
  const valuationRows = buildValuationRows(items, range, t);

  return (
    <section
      className="vp-card rounded-2xl overflow-hidden"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <h2 id={headingId} className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('compare.valuationMatrix')}
        </h2>
      </div>
      <DataTable aria-labelledby={headingId} className="w-full text-left border-collapse text-sm">
        <DataTableHead>
          <DataTableRow
            className="border-b text-xs uppercase tracking-wider"
            style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)', color: 'var(--ink-muted)' }}
          >
            <DataTableColumnHeader className="py-3 px-4 font-semibold">{t('compare.colMetric')}</DataTableColumnHeader>
            {items.map((it, idx) => (
              <DataTableColumnHeader key={it.security.shareClassFigi} className="py-3 px-4 font-semibold text-right">
                <Link to={`/stocks/${it.security.shareClassFigi}`} className="inline-flex items-center gap-1.5 hover:underline">
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ background: seriesColors[idx % seriesColors.length] }}
                    aria-hidden="true"
                  />
                  <span className="font-mono-num" style={{ color: 'var(--ink-primary)' }}>
                    {it.primaryListing.localTicker}
                  </span>
                  <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    ({it.security.countryCode})
                  </span>
                </Link>
              </DataTableColumnHeader>
            ))}
          </DataTableRow>
        </DataTableHead>
        <DataTableBody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
          {valuationRows.map((row) => (
            <DataTableRow key={row.label}>
              <DataTableRowHeader className="py-2.5 px-4 text-left text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                {row.label}
              </DataTableRowHeader>
              {row.values.map((val, idx) => {
                const isBest = row.best === idx;
                return (
                  <DataTableCell
                    key={`${row.label}-${items[idx]?.security.shareClassFigi ?? idx}`}
                    className="py-2.5 px-4 text-right font-mono-num text-xs"
                    style={{
                      fontWeight: isBest ? 700 : 500,
                      color: isBest ? 'var(--positive)' : 'var(--ink-primary)',
                      background: isBest ? 'var(--positive-soft)' : 'transparent',
                    }}
                  >
                    <span className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                      <span>{val}</span>
                      {isBest && (
                        <span
                          className="inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[10px] font-sans font-semibold uppercase tracking-wide"
                          style={{ borderColor: 'var(--positive)', color: 'var(--positive-ink)' }}
                        >
                          <Star className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                          <span>{t('compare.best')}</span>
                          <span className="sr-only">{t('compare.bestValueSr', { metric: row.label })}</span>
                        </span>
                      )}
                    </span>
                  </DataTableCell>
                );
              })}
            </DataTableRow>
          ))}
        </DataTableBody>
      </DataTable>
    </section>
  );
}
