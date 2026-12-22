import { useState } from 'react';
import { useAuth } from '@/client/lib/auth';
import { ErrorState } from '@/client/components/AsyncState';
import { exportScreenerCsv } from './exportCsv';
import { useScreenerFilters } from './useScreenerFilters';
import { useScreenerResults } from './useScreenerResults';
import { ScreenerCompareBar } from './components/ScreenerCompareBar';
import { ScreenerFilterBar } from './components/ScreenerFilterBar';
import { ScreenerTable } from './components/ScreenerTable';
import { ScreenerToolbar } from './components/ScreenerToolbar';

/**
 * Screener feature composition root. Filter state lives in useScreenerFilters,
 * data fetching in useScreenerResults, and rendering in the section components;
 * this file only wires them together (plus compare-selection state).
 */
export function ScreenerPage() {
  const { watchlistFigis, toggleWatchlist } = useAuth();
  const controls = useScreenerFilters();
  const { rows, totalCount, loading, error, retry } = useScreenerResults({
    filterValues: controls.values,
    debouncedQ: controls.debouncedQ,
    watchlistOnly: controls.watchlistOnly,
    page: controls.page,
  });
  const [compareFigis, setCompareFigis] = useState<string[]>([]);

  const toggleCompareFigi = (figi: string) => {
    setCompareFigis((prev) => {
      if (prev.includes(figi)) return prev.filter((f) => f !== figi);
      if (prev.length >= 4) return prev;
      return [...prev, figi];
    });
  };

  return (
    <div className="space-y-5">
      <ScreenerToolbar
        currency={controls.currency}
        onCurrencyChange={controls.setCurrency}
        watchlistOnly={controls.watchlistOnly}
        onWatchlistOnlyChange={controls.setWatchlistOnly}
        watchlistCount={watchlistFigis.size}
        onReset={controls.resetAll}
        onExport={() => exportScreenerCsv(rows, controls.currency)}
      />

      <ScreenerFilterBar controls={controls} error={error} />

      {error && <ErrorState compact message={error} onRetry={retry} />}

      <ScreenerTable
        rows={rows}
        totalCount={totalCount}
        page={controls.page}
        onPageChange={controls.setPage}
        currency={controls.currency}
        loading={loading}
        error={error}
        sortBy={controls.sortBy}
        sortDir={controls.sortDir}
        onSort={controls.handleSort}
        watchlistFigis={watchlistFigis}
        onToggleWatchlist={toggleWatchlist}
        compareFigis={compareFigis}
        onToggleCompareFigi={toggleCompareFigi}
      />

      <ScreenerCompareBar compareFigis={compareFigis} onClear={() => setCompareFigis([])} />
    </div>
  );
}
