import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/client/lib/auth';
import { fetchJson } from '@/client/lib/api';
import { ErrorState } from '@/client/components/AsyncState';
import type { SavedScreen } from '@/shared/types';
import { exportScreenerCsv } from './exportCsv';
import { buildScreenerParams } from './screener.params';
import { useScreenerFilters } from './useScreenerFilters';
import { useScreenerResults } from './useScreenerResults';
import { SavedScreensBar } from './components/SavedScreensBar';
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
  const { authenticated, watchlistFigis, toggleWatchlist } = useAuth();
  const controls = useScreenerFilters();
  const { rows, totalCount, loading, error, retry } = useScreenerResults({
    queryValues: controls.queryValues,
    watchlistOnly: controls.watchlistOnly,
    page: controls.page,
  });
  const [compareFigis, setCompareFigis] = useState<string[]>([]);
  const [savedScreens, setSavedScreens] = useState<SavedScreen[]>([]);

  useEffect(() => {
    if (!authenticated) {
      setSavedScreens([]);
      return;
    }
    let cancelled = false;
    fetchJson<{ screens: SavedScreen[] }>('/api/screener/screens')
      .then((res) => {
        if (!cancelled) setSavedScreens(res.screens ?? []);
      })
      .catch(() => {
        // Saved screens are an enhancement; ignore load failures for guests/offline.
      });
    return () => {
      cancelled = true;
    };
  }, [authenticated]);

  const persistScreens = useCallback(async (next: SavedScreen[]) => {
    const res = await fetchJson<{ screens: SavedScreen[] }>('/api/screener/screens', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ screens: next }),
    });
    setSavedScreens(res.screens ?? next);
  }, []);

  const saveCurrentScreen = useCallback(
    async (name: string) => {
      const screen: SavedScreen = {
        id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `screen-${Date.now()}`,
        name,
        slug: buildScreenerParams(controls.queryValues, { omitDefaults: true }).toString(),
        filters: controls.queryValues,
        createdAt: new Date().toISOString(),
      };
      await persistScreens([screen, ...savedScreens].slice(0, 20));
    },
    [controls.queryValues, persistScreens, savedScreens],
  );

  const deleteSavedScreen = useCallback(
    async (id: string) => {
      await persistScreens(savedScreens.filter((screen) => screen.id !== id));
    },
    [persistScreens, savedScreens],
  );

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

      <SavedScreensBar
        authenticated={authenticated}
        screens={savedScreens}
        onSave={saveCurrentScreen}
        onApply={controls.applySavedScreen}
        onDelete={deleteSavedScreen}
      />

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
