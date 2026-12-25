import { useEffect, useState } from 'react';
import { fetchJson } from '@/client/lib/api';
import { cachedFetchJson, isAbortError, peekCachedJson } from '@/client/lib/apiCache';
import type { ScreenerRow } from '@/worker/db/repository';
import { buildScreenerParams } from './screener.params';
import type { ScreenerFilterValues } from './screener.types';

/**
 * Screener data fetching backed by committed `queryValues`:
 * validates numeric filters, checks synchronous cache hits via `peekCachedJson`
 * for standard queries, bypasses `apiCache` in Watchlist mode, and aborts
 * superseded in-flight requests via `AbortController`.
 */
export function useScreenerResults(args: {
  queryValues: ScreenerFilterValues;
  watchlistOnly: boolean;
  page: number;
}) {
  const { queryValues, watchlistOnly, page } = args;
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [rows, setRows] = useState<ScreenerRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const invalidNumeric = [
      queryValues.maxFwdPe,
      queryValues.maxPb,
      queryValues.minFcfYield,
      queryValues.minShareholderYield,
    ].some(
      (v) => v.trim() !== '' && !Number.isFinite(Number(v)),
    );
    if (invalidNumeric) {
      setError('Enter valid numeric values for the quantitative filters.');
      setLoading(false);
      return;
    }
    setError(null);

    const params = buildScreenerParams(queryValues, {
      omitDefaults: false,
      watchlistOnly,
      page,
    });

    const url = `/api/screener?${params.toString()}`;
    const cached = !watchlistOnly ? peekCachedJson<{ rows?: ScreenerRow[]; totalCount?: number }>(url) : null;
    if (cached) {
      setRows(cached.rows ?? []);
      setTotalCount(cached.totalCount ?? (cached.rows?.length ?? 0));
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    const req = watchlistOnly
      ? fetchJson<{ rows?: ScreenerRow[]; totalCount?: number }>(url, { signal: controller.signal })
      : cachedFetchJson<{ rows?: ScreenerRow[]; totalCount?: number }>(url, { signal: controller.signal });
    req
      .then((data) => {
        if (controller.signal.aborted) return;
        setRows(data.rows ?? []);
        setTotalCount(data.totalCount ?? (data.rows?.length ?? 0));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setError(err instanceof Error ? err.message : 'Failed to load screener results.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [queryValues, page, watchlistOnly, retryCount]);

  const retry = () => setRetryCount((c) => c + 1);

  return { rows, totalCount, loading, error, retry };
}
