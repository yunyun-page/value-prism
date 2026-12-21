import { Link } from 'react-router-dom';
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
  const valuationRows = buildValuationRows(items, range);

  return (
    <section
      className="vp-card rounded-2xl overflow-hidden"
      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-default)', boxShadow: 'var(--shadow-card)' }}
    >
      <div className="px-5 py-3.5 border-b" style={{ borderColor: 'var(--border-subtle)' }}>
        <h2 className="font-display text-sm font-bold" style={{ color: 'var(--ink-primary)' }}>
          {t('compare.valuationMatrix')}
        </h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead>
            <tr
              className="border-b text-xs uppercase tracking-wider"
              style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-default)', color: 'var(--ink-muted)' }}
            >
              <th className="py-3 px-4 font-semibold">Metric</th>
              {items.map((it, idx) => (
                <th key={it.security.shareClassFigi} className="py-3 px-4 font-semibold text-right">
                  <Link to={`/stocks/${it.security.shareClassFigi}`} className="inline-flex items-center gap-1.5 hover:underline">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ background: seriesColors[idx % seriesColors.length] }}
                    />
                    <span className="font-mono-num" style={{ color: 'var(--ink-primary)' }}>
                      {it.primaryListing.localTicker}
                    </span>
                    <span className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      ({it.security.countryCode})
                    </span>
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {valuationRows.map((row) => (
              <tr key={row.label}>
                <td className="py-2.5 px-4 text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
                  {row.label}
                </td>
                {row.values.map((val, idx) => (
                  <td
                    key={`${row.label}-${items[idx]?.security.shareClassFigi ?? idx}`}
                    className="py-2.5 px-4 text-right font-mono-num text-xs"
                    style={{
                      fontWeight: row.best === idx ? 700 : 500,
                      color: row.best === idx ? 'var(--positive)' : 'var(--ink-primary)',
                      background: row.best === idx ? 'var(--positive-soft)' : 'transparent',
                    }}
                  >
                    {val}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
