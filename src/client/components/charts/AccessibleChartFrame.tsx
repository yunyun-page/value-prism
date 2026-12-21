import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp, Table2 } from 'lucide-react';
import { useI18n } from '@/client/lib/i18n';

export type ChartRange = '1M' | '3M' | '6M' | '1Y';
export const CHART_RANGES: readonly ChartRange[] = ['1M', '3M', '6M', '1Y'];

export interface ChartTableColumn {
  key: string;
  header: string;
  align?: 'left' | 'right';
}

export interface ChartTableRow {
  key: string;
  cells: Record<string, ReactNode>;
}

export interface AccessibleChartFrameProps {
  /** Accessible landmark name for the outer <figure role="region">. */
  ariaLabel: string;
  /** Concise text summary rendered in <figcaption> (WCAG G95). */
  summary: string;
  /** Screen-reader caption for the collapsible semantic data <table>. */
  tableCaption: string;
  /** Active timeframe range. */
  range: ChartRange;
  /** Callback when a timeframe button is activated. */
  onRangeChange: (range: ChartRange) => void;
  /** Left-side header content (chart title, mode toggles, ticker badges, etc.). */
  headerLeft: ReactNode;
  /** Optional second header row (e.g., OHLCV crosshair legend & marker key). */
  headerSubrow?: ReactNode;
  /** Semantic table column definitions for the active timeframe. */
  columns: ChartTableColumn[];
  /** Formatted table rows for the active timeframe. */
  rows: ChartTableRow[];
  /** Optional initial expanded state (defaults to false to keep chart density compact). */
  defaultExpanded?: boolean;
  /** Chart canvas host element (must NOT have role="img" around focusable attribution links). */
  children: ReactNode;
}

/**
 * Shared accessible chart frame for TradingView Lightweight Charts v5 wrappers:
 * - Semantic <figure role="region" aria-label={...}> landmark (ARIA11, SC 4.1.2)
 * - Short summary in <figcaption> referencing the adjacent collapsible data table (G95, G74, G92, SC 1.1.1)
 * - Standardized 1M/3M/6M/1Y timeframe buttons with aria-pressed (G108)
 * - Keyboard-operable toggle (aria-expanded + aria-controls) revealing a semantic <table> (G202, SC 2.1.1)
 */
export function AccessibleChartFrame({
  ariaLabel,
  summary,
  tableCaption,
  range,
  onRangeChange,
  headerLeft,
  headerSubrow,
  columns,
  rows,
  defaultExpanded = false,
  children,
}: AccessibleChartFrameProps) {
  const { t } = useI18n();
  const [isTableOpen, setIsTableOpen] = useState(defaultExpanded);
  const tablePanelId = useId();
  const captionId = useId();

  return (
    <figure
      role="region"
      aria-label={ariaLabel}
      className="m-0 rounded-xl border overflow-hidden"
      style={{
        background: 'var(--bg-surface)',
        borderColor: 'var(--border-default)',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      <div
        className="px-4 py-3 border-b space-y-2"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">{headerLeft}</div>

          <div
            role="group"
            aria-label={t('chart.rangeSelector')}
            className="inline-flex rounded-lg border p-0.5 shrink-0"
            style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface-subtle)' }}
          >
            {CHART_RANGES.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={range === r}
                onClick={() => onRangeChange(r)}
                className="px-2.5 py-1 rounded-md text-xs font-mono-num font-semibold cursor-pointer transition-colors"
                style={{
                  background: range === r ? 'var(--bg-surface)' : 'transparent',
                  color: range === r ? 'var(--accent-blue)' : 'var(--ink-muted)',
                }}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {headerSubrow}
      </div>

      {/* Chart host: rendered without role="img" so TradingView's focusable attribution link stays valid */}
      {children}

      {/* Short summary (<figcaption>) + reference & toggle for adjacent long-description data table */}
      <div
        className="px-4 py-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
        style={{
          borderColor: 'var(--border-subtle)',
          background: 'var(--bg-surface-subtle)',
          color: 'var(--ink-secondary)',
        }}
      >
        <figcaption id={captionId} className="min-w-0 flex-1 leading-snug">
          <span>{summary}</span>
          <span className="sr-only"> {t('chart.tableReference')}</span>
        </figcaption>

        <button
          type="button"
          aria-expanded={isTableOpen}
          aria-controls={tablePanelId}
          onClick={() => setIsTableOpen((open) => !open)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold cursor-pointer shrink-0 transition-colors"
          style={{
            background: isTableOpen ? 'var(--accent-blue-soft)' : 'var(--bg-surface)',
            borderColor: isTableOpen ? 'var(--accent-blue-border)' : 'var(--border-default)',
            color: isTableOpen ? 'var(--accent-blue)' : 'var(--ink-primary)',
          }}
        >
          <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {isTableOpen ? t('chart.hideDataTable') : t('chart.showDataTable')}
            {rows.length > 0 ? ` (${rows.length})` : ''}
          </span>
          {isTableOpen ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {isTableOpen && (
        <div
          id={tablePanelId}
          tabIndex={0}
          aria-describedby={captionId}
          className="overflow-x-auto max-h-72 overflow-y-auto border-t"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
        >
          {rows.length === 0 ? (
            <p className="px-4 py-3 text-xs m-0" style={{ color: 'var(--ink-muted)' }}>
              {t('chart.noData')}
            </p>
          ) : (
            <table className="w-full border-collapse text-xs">
              <caption className="sr-only">{tableCaption}</caption>
              <thead
                className="sticky top-0 z-10"
                style={{ background: 'var(--bg-surface-subtle)', color: 'var(--ink-secondary)' }}
              >
                <tr className="border-b" style={{ borderColor: 'var(--border-default)' }}>
                  {columns.map((col) => (
                    <th
                      key={col.key}
                      scope="col"
                      className={`px-3 py-2 font-semibold whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {col.header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.key}
                    className="border-b vp-row-hover"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--ink-primary)' }}
                  >
                    {columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-3 py-1.5 whitespace-nowrap ${
                          col.align === 'right' ? 'text-right font-mono-num' : 'text-left'
                        }`}
                      >
                        {row.cells[col.key] ?? '—'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </figure>
  );
}
