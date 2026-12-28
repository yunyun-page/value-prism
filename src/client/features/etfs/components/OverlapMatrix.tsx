import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Grid3X3 } from 'lucide-react';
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
import type { OverlapResponse } from '../etf.types';

interface OverlapMatrixProps {
  overlap: OverlapResponse;
  overlapMode: 'weight' | 'count';
  onOverlapModeChange: (mode: 'weight' | 'count') => void;
  selectedPair: { a: string; b: string };
  onSelectedPairChange: (pair: { a: string; b: string }) => void;
}

export function OverlapMatrix({
  overlap,
  overlapMode,
  onOverlapModeChange,
  selectedPair,
  onSelectedPairChange,
}: OverlapMatrixProps) {
  const { t } = useI18n();
  const headingId = useId();

  // Roving tabIndex state: tracks [rowIndex, colIndex] of the focused cell
  const [rovingIdx, setRovingIdx] = useState<[number, number]>([0, 0]);
  const cellRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

  const tickers = overlap.etfTickers;
  const n = tickers.length;

  const focusCell = (ri: number, ci: number) => {
    const clamped: [number, number] = [
      Math.max(0, Math.min(n - 1, ri)),
      Math.max(0, Math.min(n - 1, ci)),
    ];
    setRovingIdx(clamped);
    const key = `${tickers[clamped[0]]}-${tickers[clamped[1]]}`;
    cellRefs.current.get(key)?.focus();
  };

  const handleCellKeyDown = (e: React.KeyboardEvent, ri: number, ci: number) => {
    switch (e.key) {
      case 'ArrowRight': e.preventDefault(); focusCell(ri, ci + 1); break;
      case 'ArrowLeft':  e.preventDefault(); focusCell(ri, ci - 1); break;
      case 'ArrowDown':  e.preventDefault(); focusCell(ri + 1, ci); break;
      case 'ArrowUp':    e.preventDefault(); focusCell(ri - 1, ci); break;
    }
  };

  return (
    <section className="vp-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Grid3X3 className="w-4 h-4" style={{ color: 'var(--accent-blue)' }} aria-hidden="true" />
            <h2 id={headingId} className="font-display text-base font-bold" style={{ color: 'var(--ink-primary)' }}>
              {t('etfs.overlapTitle')}
            </h2>
          </div>
          <p className="text-xs mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            {t('etfs.overlapSubtitle')}
          </p>
        </div>

        <div
          className="inline-flex rounded-full border p-1 text-xs"
          style={{ borderColor: 'var(--border-default)', background: 'var(--bg-surface-subtle)' }}
        >
          {(
            [
              ['weight', t('etfs.weightOverlap')],
              ['count', t('etfs.countOverlap')],
            ] as const
          ).map(([modeKey, label]) => (
            <button
              key={modeKey}
              type="button"
              aria-pressed={overlapMode === modeKey}
              onClick={() => onOverlapModeChange(modeKey)}
              className="px-3 py-1 rounded-full font-semibold cursor-pointer transition-colors min-h-[32px] sm:min-h-0"
              style={{
                background: overlapMode === modeKey ? 'var(--brand-cobalt)' : 'transparent',
                color: overlapMode === modeKey ? '#FFFFFF' : 'var(--ink-muted)',
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <DataTable aria-labelledby={headingId} className="w-full text-center border-collapse text-xs">
        <DataTableHead>
          <DataTableRow>
            <DataTableColumnHeader className="py-2 px-2 text-left font-mono-num" style={{ color: 'var(--ink-muted)' }}>
              ETF
            </DataTableColumnHeader>
            {tickers.map((col) => (
              <DataTableColumnHeader key={col} className="py-2 px-2 font-mono-num font-bold" style={{ color: 'var(--ink-primary)' }}>
                {col}
              </DataTableColumnHeader>
            ))}
          </DataTableRow>
        </DataTableHead>
        <DataTableBody>
          {tickers.map((rowTicker, ri) => (
            <DataTableRow key={rowTicker}>
              <DataTableRowHeader className="py-1.5 px-2 text-left font-mono-num font-bold" style={{ color: 'var(--ink-primary)' }}>
                {rowTicker}
              </DataTableRowHeader>
              {tickers.map((colTicker, ci) => {
                const cell = overlap.matrix[rowTicker]?.[colTicker];
                const pct = cell
                  ? overlapMode === 'weight'
                    ? cell.weightOverlapPct
                    : cell.countOverlapPct
                  : 0;
                const isSelf = rowTicker === colTicker;
                const isSelected = selectedPair.a === rowTicker && selectedPair.b === colTicker;
                const bg = isSelf
                  ? 'var(--bg-surface-subtle)'
                  : pct >= 50
                    ? 'var(--accent-blue-soft)'
                    : pct >= 20
                      ? 'var(--positive-soft)'
                      : 'transparent';
                const ink = isSelf
                  ? 'var(--ink-muted)'
                  : pct >= 50
                    ? 'var(--accent-blue)'
                    : pct >= 20
                      ? 'var(--positive-ink)'
                      : 'var(--ink-secondary)';

                const overlapModeLabel =
                  overlapMode === 'weight' ? t('etfs.weightOverlapLabel') : t('etfs.countOverlapLabel');

                const isRoving = rovingIdx[0] === ri && rovingIdx[1] === ci;
                const cellKey = `${rowTicker}-${colTicker}`;

                return (
                  <DataTableCell key={colTicker} className="p-1">
                    <button
                      ref={(el) => { cellRefs.current.set(cellKey, el); }}
                      type="button"
                      tabIndex={isRoving ? 0 : -1}
                      aria-pressed={isSelected}
                      aria-label={t('etfs.overlapCellLabel', {
                        row: rowTicker,
                        col: colTicker,
                        mode: overlapModeLabel,
                        pct: pct.toFixed(1),
                      })}
                      onClick={() => {
                        setRovingIdx([ri, ci]);
                        onSelectedPairChange({ a: rowTicker, b: colTicker });
                      }}
                      onKeyDown={(e) => handleCellKeyDown(e, ri, ci)}
                      className={`w-full py-2 px-1.5 rounded-md font-mono-num cursor-pointer transition-opacity hover:opacity-85 ${
                        isSelected ? 'border-2 font-bold underline decoration-2 underline-offset-2' : 'border font-semibold'
                      }`}
                      style={{
                        background: bg,
                        borderColor: isSelected ? 'var(--accent-blue)' : 'var(--border-subtle)',
                        color: ink,
                        boxShadow: isSelected ? '0 0 0 1px var(--accent-blue)' : undefined,
                      }}
                    >
                      {pct.toFixed(1)}%
                    </button>
                  </DataTableCell>
                );
              })}
            </DataTableRow>
          ))}
        </DataTableBody>
      </DataTable>

      {/* Drilldown for Selected Pair */}
      {(() => {
        const pair = overlap.matrix[selectedPair.a]?.[selectedPair.b];
        if (!pair) return null;
        return (
          <div
            className="rounded-lg border p-3.5 space-y-2.5"
            style={{ background: 'var(--bg-surface-subtle)', borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold" style={{ color: 'var(--ink-primary)' }}>
                <span className="font-mono-num" style={{ color: 'var(--accent-blue)' }}>
                  {pair.etfA} ∩ {pair.etfB}
                </span>{' '}
                — {t('etfs.sharedHoldings')} ({pair.sharedCount})
              </span>
              <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                {t('etfs.weightOverlapLabel')} {pair.weightOverlapPct.toFixed(1)}% · {t('etfs.countOverlapLabel')} {pair.countOverlapPct.toFixed(1)}%
              </span>
            </div>
            {pair.sharedHoldings.length === 0 ? (
              <div className="text-xs" style={{ color: 'var(--ink-muted)' }}>
                {t('etfs.noSharedPrefix')} {pair.etfA} ∩ {pair.etfB}.
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {pair.sharedHoldings.slice(0, 50).map((h) => (
                  <Link
                    key={h.securityId}
                    to={`/stocks/${h.shareClassFigi}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs hover:underline"
                    style={{
                      background: 'var(--bg-surface)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--ink-primary)',
                    }}
                  >
                    <span className="font-mono-num font-bold" style={{ color: 'var(--accent-blue)' }}>
                      {h.primaryTicker}
                    </span>
                    <span className="truncate max-w-[140px]">{h.name}</span>
                    <span className="font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      {h.weightA.toFixed(1)}% / {h.weightB.toFixed(1)}%
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        );
      })()}
    </section>
  );
}
