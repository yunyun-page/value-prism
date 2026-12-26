import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchJson } from '@/client/lib/api';
import { useI18n } from '@/client/lib/i18n';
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
 * Quick-search (Ctrl/Cmd+K) state and behavior:
 * 120ms debounced /api/search fetch with AbortController, Ctrl/Cmd+K toggle,
 * flat ETF-first index navigation, and focus restoration strictly on modal
 * dismissal (never on route navigation or when Escape is pressed while closed).
 */
export function useQuickSearch() {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRows, setSearchRows] = useState<QuickSearchRow[]>([]);
  const [searchEtfHits, setSearchEtfHits] = useState<SearchEtfHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const shouldRestoreFocusRef = useRef(true);
  const searchOpenRef = useRef(searchOpen);

  useEffect(() => {
    searchOpenRef.current = searchOpen;
  }, [searchOpen]);

  const openSearch = useCallback(() => {
    const active = document.activeElement;
    previousFocusRef.current = active instanceof HTMLElement ? active : null;
    setSearchOpen(true);
  }, []);

  const closeSearch = useCallback(() => {
    shouldRestoreFocusRef.current = true;
    setSearchOpen(false);
    setSearchQuery('');
    setSearchLoading(false);
  }, []);

  const closeForNavigation = useCallback(() => {
    shouldRestoreFocusRef.current = false;
    setSearchOpen(false);
    setSearchQuery('');
    setSearchLoading(false);
  }, []);

  const handleAfterClose = useCallback(() => {
    const restore = shouldRestoreFocusRef.current;
    shouldRestoreFocusRef.current = true;
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    if (!restore) {
      // Native dialog.close() automatically restores focus to the element active
      // before showModal(). Blur it on route navigation so focus is not pulled
      // back to the header search trigger.
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active === searchTriggerRef.current || active === prev)
      ) {
        active.blur();
      }
      return;
    }
    if (prev && prev.isConnected && prev !== document.body && prev !== document.documentElement) {
      prev.focus();
    } else {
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
          setSearchLoading(false);
        })
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          setSearchRows([]);
          setSearchEtfHits([]);
          setSearchError(err instanceof Error ? err.message : t('search.error.failed'));
          setSearchLoading(false);
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [searchOpen, searchQuery, t]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (searchOpenRef.current) {
          closeSearch();
        } else {
          openSearch();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openSearch, closeSearch]);

  const filteredSearch = searchRows;
  const totalSearchItems = searchEtfHits.length + filteredSearch.length;

  const navigateSearchItem = useCallback(
    (index: number) => {
      if (index < searchEtfHits.length) {
        const etfHit = searchEtfHits[index];
        if (!etfHit) return;
        closeForNavigation();
        navigate(`/etfs/${etfHit.ticker}`);
        return;
      }
      const secHit = filteredSearch[index - searchEtfHits.length];
      if (!secHit) return;
      closeForNavigation();
      navigate(`/stocks/${secHit.shareClassFigi}`);
    },
    [searchEtfHits, filteredSearch, closeForNavigation, navigate],
  );

  return {
    searchOpen,
    openSearch,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    searchRows,
    searchEtfHits,
    searchLoading,
    searchError,
    searchTriggerRef,
    closeSearch,
    handleAfterClose,
    filteredSearch,
    totalSearchItems,
    navigateSearchItem,
  };
}

export type QuickSearchControls = ReturnType<typeof useQuickSearch>;
