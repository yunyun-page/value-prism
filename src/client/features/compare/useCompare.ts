import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchJson } from '@/client/lib/api';
import { useApiResource } from '@/client/lib/useApiResource';
import type { CompareSecurityItem } from '@/shared/types';
import { DEFAULT_COMPARE_FIGIS } from './compare.constants';
import type { SearchRow } from './compare.types';

/**
 * Compare feature state, preserved from the original page component: URL-derived
 * figi/range initialization (with single-figi fallback padding), URL sync effect,
 * debounced (150ms) add-security search with AbortController, and copy-link state.
 */
export function useCompare() {
  const [searchParams, setSearchParams] = useSearchParams();

  const [figis, setFigis] = useState<string[]>(() => {
    const param = searchParams.get('figis');
    if (param) {
      const parsed = Array.from(new Set(param.split(',').map((s) => s.trim()).filter(Boolean))).slice(0, 4);
      if (parsed.length >= 2) return parsed;
      if (parsed.length === 1) {
        const fallback = DEFAULT_COMPARE_FIGIS.find((f) => f !== parsed[0]) ?? DEFAULT_COMPARE_FIGIS[0];
        return [parsed[0], fallback];
      }
    }
    return DEFAULT_COMPARE_FIGIS;
  });

  const [range, setRange] = useState<'1M' | '3M' | '6M' | '1Y'>(() => {
    const r = searchParams.get('range');
    return r === '1M' || r === '3M' || r === '6M' || r === '1Y' ? r : '6M';
  });

  const compareUrl =
    figis.length >= 2 ? `/api/compare?figis=${encodeURIComponent(figis.join(','))}&range=${range}` : null;
  const {
    data: compareData,
    error: compareError,
    loading,
    refetch: refetchCompare,
  } = useApiResource<{ items?: CompareSecurityItem[] }>(compareUrl);
  const items = compareData?.items ?? [];
  const [query, setQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SearchRow[]>([]);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const nextParams = new URLSearchParams();
    nextParams.set('figis', figis.join(','));
    if (range !== '6M') nextParams.set('range', range);
    setSearchParams(nextParams, { replace: true });
  }, [figis, range, setSearchParams]);

  useEffect(() => {
    if (!query.trim()) {
      setSearchHits([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchJson<{ hits?: SearchRow[] }>(`/api/search?q=${encodeURIComponent(query.trim())}&limit=8`, {
        signal: controller.signal,
      })
        .then((d) => setSearchHits((d.hits ?? []).filter((h) => !figis.includes(h.shareClassFigi))))
        .catch((err: unknown) => {
          if (err instanceof Error && err.name === 'AbortError') return;
          setSearchHits([]);
        });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, figis]);

  const addFigi = (figi: string) => {
    if (figis.length >= 4 || figis.includes(figi)) return;
    setFigis((prev) => [...prev, figi]);
    setQuery('');
    setSearchHits([]);
  };

  const removeFigi = (figi: string) => {
    if (figis.length <= 2) return;
    setFigis((prev) => prev.filter((f) => f !== figi));
  };

  const copyShareUrl = () => {
    try {
      void navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  return {
    figis,
    range,
    setRange,
    items,
    compareError,
    loading,
    refetchCompare,
    query,
    setQuery,
    searchHits,
    copied,
    addFigi,
    removeFigi,
    copyShareUrl,
  };
}
