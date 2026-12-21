import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchJson } from '@/client/lib/api';
import type { SearchEtfHit } from '@/shared/types';

export interface QuickSearchRow {
  shareClassFigi: string;
  name: string;
  countryCode: string;
  gicsSector: string;
  primaryTicker: string;
  primaryMic: string;
}

/**
 * Quick-search (Ctrl/Cmd+K) state and behavior, preserved verbatim from AppShell:
 * 120ms debounced /api/search fetch with AbortController, keyboard open/close,
 * and flat ETF-first index navigation. The trigger ref stays exposed so the
 * shell button can receive focus back on close.
 */
export function useQuickSearch() {
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRows, setSearchRows] = useState<QuickSearchRow[]>([]);
  const [searchEtfHits, setSearchEtfHits] = useState<SearchEtfHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [activeSearchIdx, setActiveSearchIdx] = useState(0);
  const searchTriggerRef = useRef<HTMLButtonElement | null>(null);

  const closeSearch = useCallback((restoreFocus = true) => {
    setSearchOpen(false);
    setSearchQuery('');
    setSearchLoading(false);
    if (restoreFocus) {
      searchTriggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const controller = new AbortController();
    setSearchLoading(true);
    const timer = setTimeout(() => {
      fetchJson<{ hits?: QuickSearchRow[]; etfHits?: SearchEtfHit[] }>(
        `/api/search?q=${encodeURIComponent(searchQuery.trim())}&limit=12`,
        { signal: controller.signal },
      )
        .then((data) => {
          setSearchRows(data.hits ?? []);
          setSearchEtfHits(data.etfHits ?? []);
          setSearchError(null);
          setActiveSearchIdx(0);
          setSearchLoading(false);
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          setSearchRows([]);
          setSearchEtfHits([]);
          setSearchError(err instanceof Error ? err.message : 'Search failed.');
          setSearchLoading(false);
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchOpen, searchQuery]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (e.key === 'Escape' && searchOpen) {
        closeSearch(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeSearch, searchOpen]);

  const filteredSearch = searchRows;
  const totalSearchItems = searchEtfHits.length + filteredSearch.length;

  const navigateSearchItem = (index: number) => {
    if (index < searchEtfHits.length) {
      const etfHit = searchEtfHits[index];
      if (!etfHit) return;
      closeSearch(false);
      navigate(`/etfs/${etfHit.ticker}`);
      return;
    }
    const secHit = filteredSearch[index - searchEtfHits.length];
    if (!secHit) return;
    closeSearch(false);
    navigate(`/stocks/${secHit.shareClassFigi}`);
  };

  return {
    searchOpen,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    searchRows,
    searchEtfHits,
    searchLoading,
    searchError,
    activeSearchIdx,
    setActiveSearchIdx,
    searchTriggerRef,
    closeSearch,
    filteredSearch,
    totalSearchItems,
    navigateSearchItem,
  };
}

export type QuickSearchControls = ReturnType<typeof useQuickSearch>;
