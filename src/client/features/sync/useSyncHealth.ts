import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchJson } from '@/client/lib/api';
import type { SyncHealthReport } from '@/shared/types';

export const AUTO_REFRESH_MS = 60_000;
export const TICK_MS = 30_000;
export const SYNC_AUTO_REFRESH_PAUSED_KEY = 'value-prism-sync-auto-refresh-paused';

export function readPausedPreference(storage?: Pick<Storage, 'getItem'> | null): boolean {
  try {
    const target = storage === undefined ? (typeof localStorage !== 'undefined' ? localStorage : null) : storage;
    return target?.getItem(SYNC_AUTO_REFRESH_PAUSED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writePausedPreference(paused: boolean, storage?: Pick<Storage, 'setItem'> | null): void {
  try {
    const target = storage === undefined ? (typeof localStorage !== 'undefined' ? localStorage : null) : storage;
    target?.setItem(SYNC_AUTO_REFRESH_PAUSED_KEY, String(paused));
  } catch {
    // ignore storage errors
  }
}

/**
 * Sync health loading state machine:
 * in-flight guard, 60s auto-refresh, 30s relative-time tick, and user pause/resume control.
 */
export function useSyncHealth() {
  const [data, setData] = useState<SyncHealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [paused, setPaused] = useState<boolean>(() => readPausedPreference());
  const inFlightRef = useRef(false);

  const load = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setRefreshing(true);
    try {
      const report = await fetchJson<SyncHealthReport>('/api/sync/health');
      setData(report);
      setError(null);
      setNowTick(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sync health.');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (paused) return;
    const refreshTimer = setInterval(() => void load(), AUTO_REFRESH_MS);
    const tickTimer = setInterval(() => setNowTick(Date.now()), TICK_MS);
    return () => {
      clearInterval(refreshTimer);
      clearInterval(tickTimer);
    };
  }, [load, paused]);

  const togglePaused = useCallback(() => {
    const next = !paused;
    setPaused(next);
    writePausedPreference(next);
    if (!next) {
      setNowTick(Date.now());
      void load();
    }
  }, [load, paused]);

  return { data, loading, refreshing, error, nowTick, paused, togglePaused, load };
}
