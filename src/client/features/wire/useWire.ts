import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchJson } from '@/client/lib/api';
import { peekCachedJson } from '@/client/lib/apiCache';
import { useI18n } from '@/client/lib/i18n';
import type { FilingRegime } from '@/shared/types';
import type { SyncStatusResponse, WireResponse } from './wire.types';

/**
 * Wire feature state, preserved verbatim from the original page: cached initial
 * paint, request-id race guard, 300ms debounce, and read-only sync-status load
 * (batches run in GitHub Actions; there is no browser sync trigger).
 */
export function useWire() {
  const { t } = useI18n();
  const [data, setData] = useState<WireResponse>(
    () => peekCachedJson<WireResponse>('/api/wire?') ?? { news: [], filings: [] },
  );
  // Facets are always present on fresh responses; keep the cached shape compatible.
  const [syncStatus, setSyncStatus] = useState<SyncStatusResponse | null>(null);
  const [regime, setRegime] = useState<'' | FilingRegime>('');
  const [catalystType, setCatalystType] = useState('');
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [wireLoading, setWireLoading] = useState(() => peekCachedJson<WireResponse>('/api/wire?') === null);
  const [wireError, setWireError] = useState<string | null>(null);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const wireRequestRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(timer);
  }, [q]);

  const loadWire = useCallback(() => {
    const params = new URLSearchParams();
    if (regime) params.set('regime', regime);
    if (catalystType) params.set('catalystType', catalystType);
    if (debouncedQ) params.set('q', debouncedQ);

    const requestId = ++wireRequestRef.current;
    setWireLoading(true);
    fetchJson<WireResponse>(`/api/wire?${params.toString()}`)
      .then((d) => {
        if (wireRequestRef.current !== requestId) return;
        setData(d);
        setWireError(null);
      })
      .catch((err: unknown) => {
        if (wireRequestRef.current !== requestId) return;
        setWireError(err instanceof Error ? err.message : t('wire.error.loadWire'));
      })
      .finally(() => {
        if (wireRequestRef.current === requestId) setWireLoading(false);
      });
  }, [regime, catalystType, debouncedQ, t]);

  const loadSyncStatus = useCallback(() => {
    fetchJson<SyncStatusResponse>('/api/sync/status')
      .then((d) => {
        setSyncStatus(d);
        setSyncMessage(null);
      })
      .catch((err: unknown) => {
        setSyncMessage(err instanceof Error ? err.message : t('wire.error.loadSyncStatus'));
      });
  }, [t]);

  useEffect(() => {
    loadWire();
  }, [loadWire]);

  useEffect(() => {
    loadSyncStatus();
  }, [loadSyncStatus]);

  return {
    data,
    syncStatus,
    regime,
    setRegime,
    catalystType,
    setCatalystType,
    q,
    setQ,
    wireLoading,
    wireError,
    syncMessage,
    loadWire,
    loadSyncStatus,
  };
}
