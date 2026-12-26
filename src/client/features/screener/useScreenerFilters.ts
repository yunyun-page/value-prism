import { useCallback, useEffect, useMemo, useState, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { RegionGroup, SavedScreen, ValueStyleTag } from '@/shared/types';
import { buildScreenerParams } from './screener.params';
import type { ScreenerFilterValues, ScreenerPreset } from './screener.types';

const FILTER_DEBOUNCE_MS = 300;

interface DebouncedScreenerInputs {
  q: string;
  maxFwdPe: string;
  maxPb: string;
  minFcfYield: string;
  minShareholderYield: string;
}

function areDebouncedInputsEqual(a: DebouncedScreenerInputs, b: DebouncedScreenerInputs): boolean {
  return (
    a.q === b.q &&
    a.maxFwdPe === b.maxFwdPe &&
    a.maxPb === b.maxPb &&
    a.minFcfYield === b.minFcfYield &&
    a.minShareholderYield === b.minShareholderYield
  );
}

/**
 * All screener filter state, URL synchronization, and filter-mutating actions.
 * Keeps text and numeric inputs responsive as immediate draft strings while
 * debouncing committed `queryValues` by 300ms (with immediate commits for
 * discrete actions, presets, and reset).
 */
export function useScreenerFilters() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [watchlistOnly, setWatchlistOnly] = useState(false);

  const [selectedCountries, setSelectedCountries] = useState<string[]>(() => {
    const initial = searchParams.get('countries');
    return initial ? initial.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : [];
  });
  const [selectedRegions, setSelectedRegions] = useState<RegionGroup[]>(() => {
    const initial = searchParams.get('regions');
    return initial ? (initial.split(',').map((s) => s.trim()).filter(Boolean) as RegionGroup[]) : [];
  });
  const [selectedSectors, setSelectedSectors] = useState<string[]>(() => {
    const initial = searchParams.get('sectors');
    return initial ? initial.split(',').map((s) => s.trim()).filter(Boolean) : [];
  });
  const [selectedEtfs, setSelectedEtfs] = useState<string[]>(() => {
    const initial = searchParams.get('etfs');
    return initial ? initial.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) : [];
  });

  const urlEtfsParam = searchParams.get('etfs');
  useEffect(() => {
    if (urlEtfsParam !== null) {
      const parsed = urlEtfsParam.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      setSelectedEtfs((prev) =>
        prev.length === parsed.length && prev.every((item, idx) => item === parsed[idx]) ? prev : parsed,
      );
    }
  }, [urlEtfsParam]);
  const [selectedStyles, setSelectedStyles] = useState<ValueStyleTag[]>(() => {
    const initial = searchParams.get('styles');
    return initial ? (initial.split(',').map((s) => s.trim()).filter(Boolean) as ValueStyleTag[]) : [];
  });
  const [minFScore, setMinFScore] = useState<number>(() => Number(searchParams.get('minFScore') ?? 0) || 0);
  const [minOverlap, setMinOverlap] = useState<number>(() => Number(searchParams.get('minOverlap') ?? 0) || 0);
  const [maxFwdPe, setMaxFwdPe] = useState<string>(() => searchParams.get('maxFwdPe') ?? '');
  const [maxPb, setMaxPb] = useState<string>(() => searchParams.get('maxPb') ?? '');
  const [minFcfYield, setMinFcfYield] = useState<string>(() => searchParams.get('minFcfYield') ?? '');
  const [minShareholderYield, setMinShareholderYield] = useState<string>(() => searchParams.get('minShareholderYield') ?? '');
  const [thesisStatus, setThesisStatus] = useState<string>(() => searchParams.get('thesisStatus') ?? '');
  const [currency, setCurrency] = useState<'NATIVE' | 'USD'>(() =>
    searchParams.get('currency') === 'USD' ? 'USD' : 'NATIVE',
  );
  const [sortBy, setSortBy] = useState<string>(() => searchParams.get('sortBy') ?? 'marketCapUsdBillions');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(() =>
    searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc',
  );
  const [q, setQ] = useState(() => searchParams.get('q') ?? '');

  const [committedInputs, setCommittedInputs] = useState<DebouncedScreenerInputs>(() => ({
    q: (searchParams.get('q') ?? '').trim(),
    maxFwdPe: searchParams.get('maxFwdPe') ?? '',
    maxPb: searchParams.get('maxPb') ?? '',
    minFcfYield: searchParams.get('minFcfYield') ?? '',
    minShareholderYield: searchParams.get('minShareholderYield') ?? '',
  }));

  useEffect(() => {
    const nextCommitted: DebouncedScreenerInputs = {
      q: q.trim(),
      maxFwdPe,
      maxPb,
      minFcfYield,
      minShareholderYield,
    };
    const timer = setTimeout(() => {
      setCommittedInputs((prev) => (areDebouncedInputsEqual(prev, nextCommitted) ? prev : nextCommitted));
    }, FILTER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [q, maxFwdPe, maxPb, minFcfYield, minShareholderYield]);

  const draftValues = useMemo<ScreenerFilterValues>(
    () => ({
      countries: selectedCountries,
      regions: selectedRegions,
      sectors: selectedSectors,
      etfs: selectedEtfs,
      styles: selectedStyles,
      minFScore,
      minOverlap,
      maxFwdPe,
      maxPb,
      minFcfYield,
      minShareholderYield,
      thesisStatus,
      currency,
      sortBy,
      sortDir,
      q,
    }),
    [
      selectedCountries,
      selectedRegions,
      selectedSectors,
      selectedEtfs,
      selectedStyles,
      minFScore,
      minOverlap,
      maxFwdPe,
      maxPb,
      minFcfYield,
      minShareholderYield,
      thesisStatus,
      currency,
      sortBy,
      sortDir,
      q,
    ],
  );

  const queryValues = useMemo<ScreenerFilterValues>(
    () => ({
      countries: selectedCountries,
      regions: selectedRegions,
      sectors: selectedSectors,
      etfs: selectedEtfs,
      styles: selectedStyles,
      minFScore,
      minOverlap,
      maxFwdPe: committedInputs.maxFwdPe,
      maxPb: committedInputs.maxPb,
      minFcfYield: committedInputs.minFcfYield,
      minShareholderYield: committedInputs.minShareholderYield,
      thesisStatus,
      currency,
      sortBy,
      sortDir,
      q: committedInputs.q,
    }),
    [
      selectedCountries,
      selectedRegions,
      selectedSectors,
      selectedEtfs,
      selectedStyles,
      minFScore,
      minOverlap,
      committedInputs,
      thesisStatus,
      currency,
      sortBy,
      sortDir,
    ],
  );

  // Derive page against committed (queryValues, watchlistOnly) so page resets
  // synchronously to 0 on the exact render a filter commits, preventing a stale
  // offset>0 request before resetting to offset=0.
  const [pagination, setPagination] = useState<{
    page: number;
    forQuery: ScreenerFilterValues;
    forWatchlistOnly: boolean;
  }>(() => ({ page: 0, forQuery: queryValues, forWatchlistOnly: watchlistOnly }));

  const page =
    pagination.forQuery === queryValues && pagination.forWatchlistOnly === watchlistOnly
      ? pagination.page
      : 0;

  const setPage = useCallback(
    (next: SetStateAction<number>) => {
      setPagination((prev) => {
        const currentPage =
          prev.forQuery === queryValues && prev.forWatchlistOnly === watchlistOnly ? prev.page : 0;
        const resolved = typeof next === 'function' ? next(currentPage) : next;
        return { page: resolved, forQuery: queryValues, forWatchlistOnly: watchlistOnly };
      });
    },
    [queryValues, watchlistOnly],
  );

  // Sync only non-default committed filters into the URL so links like /screener?etfs=IWVL stay clean and shareable.
  useEffect(() => {
    const nextUrl = buildScreenerParams(queryValues, { omitDefaults: true });
    if (nextUrl.toString() !== searchParams.toString()) {
      setSearchParams(nextUrl, { replace: true });
    }
  }, [queryValues, searchParams, setSearchParams]);

  const toggleItem = <T extends string>(list: T[], item: T, setter: (next: T[]) => void) => {
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const resetAll = () => {
    setSelectedCountries([]);
    setSelectedRegions([]);
    setSelectedSectors([]);
    setSelectedEtfs([]);
    setSelectedStyles([]);
    setMinFScore(0);
    setMinOverlap(0);
    setMaxFwdPe('');
    setMaxPb('');
    setMinFcfYield('');
    setMinShareholderYield('');
    setThesisStatus('');
    setQ('');
    const cleared: DebouncedScreenerInputs = {
      q: '',
      maxFwdPe: '',
      maxPb: '',
      minFcfYield: '',
      minShareholderYield: '',
    };
    setCommittedInputs((prev) => (areDebouncedInputsEqual(prev, cleared) ? prev : cleared));
    setWatchlistOnly(false);
  };

  const applyPreset = (preset: ScreenerPreset) => {
    const nextMaxFwdPe = preset.apply.maxFwdPe ?? '';
    const nextMaxPb = preset.apply.maxPb ?? '';
    const nextMinShareholderYield = preset.apply.minShareholderYield ?? '';
    setSelectedCountries(preset.apply.countries ?? []);
    setSelectedRegions([]);
    setSelectedSectors([]);
    setSelectedEtfs(preset.apply.etfs ?? []);
    setSelectedStyles([]);
    setMinFScore(preset.apply.minFScore ?? 0);
    setMinOverlap(preset.apply.minOverlap ?? 0);
    setMaxFwdPe(nextMaxFwdPe);
    setMaxPb(nextMaxPb);
    setMinFcfYield('');
    setMinShareholderYield(nextMinShareholderYield);
    setThesisStatus('');
    setQ('');
    const nextCommitted: DebouncedScreenerInputs = {
      q: '',
      maxFwdPe: nextMaxFwdPe,
      maxPb: nextMaxPb,
      minFcfYield: '',
      minShareholderYield: nextMinShareholderYield,
    };
    setCommittedInputs((prev) => (areDebouncedInputsEqual(prev, nextCommitted) ? prev : nextCommitted));
    setWatchlistOnly(false);
  };

  /** Track B6: applies a persisted screener screen (full filter snapshot). */
  const applySavedScreen = useCallback((screen: SavedScreen) => {
    const f = screen.filters;
    setSelectedCountries([...f.countries]);
    setSelectedRegions([...f.regions]);
    setSelectedSectors([...f.sectors]);
    setSelectedEtfs([...f.etfs]);
    setSelectedStyles([...f.styles]);
    setMinFScore(f.minFScore);
    setMinOverlap(f.minOverlap);
    setMaxFwdPe(f.maxFwdPe);
    setMaxPb(f.maxPb);
    setMinFcfYield(f.minFcfYield);
    setMinShareholderYield(f.minShareholderYield);
    setThesisStatus(f.thesisStatus);
    setCurrency(f.currency);
    setSortBy(f.sortBy);
    setSortDir(f.sortDir);
    setQ(f.q);
    setCommittedInputs({
      q: f.q.trim(),
      maxFwdPe: f.maxFwdPe,
      maxPb: f.maxPb,
      minFcfYield: f.minFcfYield,
      minShareholderYield: f.minShareholderYield,
    });
    setWatchlistOnly(false);
  }, []);

  return {
    values: draftValues,
    queryValues,
    watchlistOnly,
    setWatchlistOnly,
    page,
    setPage,
    selectedCountries,
    setSelectedCountries,
    selectedRegions,
    setSelectedRegions,
    selectedSectors,
    setSelectedSectors,
    selectedEtfs,
    setSelectedEtfs,
    selectedStyles,
    setSelectedStyles,
    minFScore,
    setMinFScore,
    minOverlap,
    setMinOverlap,
    maxFwdPe,
    setMaxFwdPe,
    maxPb,
    setMaxPb,
    minFcfYield,
    setMinFcfYield,
    minShareholderYield,
    setMinShareholderYield,
    thesisStatus,
    setThesisStatus,
    currency,
    setCurrency,
    sortBy,
    sortDir,
    q,
    setQ,
    toggleItem,
    handleSort,
    resetAll,
    applyPreset,
    applySavedScreen,
  };
}

export type ScreenerFilterControls = ReturnType<typeof useScreenerFilters>;
