import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchJson } from '@/client/lib/api';
import type { SyncHealthReport } from '@/shared/types';

export const AUTO_REFRESH_MS = 60_000;
export const TICK_MS = 30_000;
export const SYNC_AUTO_REFRESH_PAUSED_KEY = 'value-prism-sync-auto-refresh-paused';
export const SYNC_HEALTH_CACHE_KEY = 'value-prism-sync-health-cache';

type SyncHealthCacheStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function resolveStorage(storage?: SyncHealthCacheStorage | null): SyncHealthCacheStorage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Reads the last persisted sync-health snapshot used when the network is offline. */
export function readCachedSyncHealth(
  storage?: SyncHealthCacheStorage | null,
): SyncHealthReport | null {
  const target = resolveStorage(storage);
  if (!target) return null;
  try {
    const raw = target.getItem(SYNC_HEALTH_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { report?: Partial<SyncHealthReport> } | null;
    if (!parsed?.report || !Array.isArray(parsed.report.sources)) return null;
    return parsed.report as SyncHealthReport;
  } catch {
    return null;
  }
}

/** Persists the latest sync-health report for offline viewing (best-effort). */
export function writeCachedSyncHealth(
  report: SyncHealthReport,
  storage?: SyncHealthCacheStorage | null,
): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.setItem(SYNC_HEALTH_CACHE_KEY, JSON.stringify({ report, savedAt: Date.now() }));
  } catch {
    // ignore quota/storage errors
  }
}

async function fetchSyncHealthWithOfflineFallback(signal: AbortSignal): Promise<SyncHealthReport> {
  try {
    const report = await fetchJson<SyncHealthReport>('/api/sync/health', { signal });
    writeCachedSyncHealth(report);
    return report;
  } catch (err) {
    if (isAbortError(err)) throw err;
    const cached = readCachedSyncHealth();
    if (cached) return cached;
    throw err;
  }
}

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

export interface VisibilityDocument {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

export interface SyncHealthStateCallbacks {
  onData: (report: SyncHealthReport) => void;
  onError: (message: string | null) => void;
  onLoading: (loading: boolean) => void;
  onRefreshing: (refreshing: boolean) => void;
  onNowTick: (now: number) => void;
}

export interface SyncHealthControllerOptions {
  fetcher?: (signal: AbortSignal) => Promise<SyncHealthReport>;
  doc?: VisibilityDocument;
  now?: () => number;
  autoRefreshMs?: number;
  tickMs?: number;
  initialPaused?: boolean;
  callbacks: SyncHealthStateCallbacks;
}

export interface SyncHealthController {
  load: () => Promise<void>;
  start: () => void;
  stop: () => void;
  setPaused: (paused: boolean) => void;
}

export function isDocumentVisible(doc?: Pick<VisibilityDocument, 'visibilityState'>): boolean {
  return !doc || doc.visibilityState !== 'hidden';
}

function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError';
}

/**
 * Visibility-aware polling, pause/resume control, and AbortController state machine
 * for /api/sync/health. Extracted as a pure controller so unit tests can drive fake
 * timers and visibility transitions deterministically under Vitest's node environment.
 */
export function createSyncHealthController(options: SyncHealthControllerOptions): SyncHealthController {
  const {
    fetcher = fetchSyncHealthWithOfflineFallback,
    doc,
    now = () => Date.now(),
    autoRefreshMs = AUTO_REFRESH_MS,
    tickMs = TICK_MS,
    initialPaused = false,
    callbacks,
  } = options;

  let activeController: AbortController | null = null;
  let lastFetchedAt: number | null = null;
  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  let tickTimer: ReturnType<typeof setInterval> | null = null;
  let paused = initialPaused;

  const stopTimers = () => {
    if (refreshTimer !== null) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    if (tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  };

  const load = async () => {
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    callbacks.onRefreshing(true);
    try {
      const report = await fetcher(controller.signal);
      if (activeController !== controller || controller.signal.aborted) return;
      const fetchedAt = now();
      lastFetchedAt = fetchedAt;
      callbacks.onData(report);
      callbacks.onError(null);
      if (paused) {
        callbacks.onNowTick(fetchedAt);
      }
    } catch (err) {
      if (activeController !== controller || controller.signal.aborted || isAbortError(err)) return;
      callbacks.onError(err instanceof Error ? err.message : 'Failed to load sync health.');
    } finally {
      if (activeController === controller) {
        activeController = null;
        callbacks.onLoading(false);
        callbacks.onRefreshing(false);
      }
    }
  };

  const startTimers = () => {
    stopTimers();
    if (paused) return;
    refreshTimer = setInterval(() => {
      void load();
    }, autoRefreshMs);
    tickTimer = setInterval(() => {
      callbacks.onNowTick(now());
    }, tickMs);
  };

  const handleVisibilityChange = () => {
    if (!isDocumentVisible(doc)) {
      stopTimers();
      return;
    }
    if (paused) return;
    const currentTime = now();
    callbacks.onNowTick(currentTime);
    startTimers();
    if (lastFetchedAt === null || currentTime - lastFetchedAt >= autoRefreshMs) {
      void load();
    }
  };

  const setPaused = (nextPaused: boolean) => {
    paused = nextPaused;
    if (paused) {
      stopTimers();
      return;
    }
    if (isDocumentVisible(doc)) {
      callbacks.onNowTick(now());
      startTimers();
      void load();
    }
  };

  const start = () => {
    doc?.addEventListener('visibilitychange', handleVisibilityChange);
    if (isDocumentVisible(doc)) {
      void load();
      if (!paused) {
        startTimers();
      }
    }
  };

  const stop = () => {
    stopTimers();
    doc?.removeEventListener('visibilitychange', handleVisibilityChange);
    activeController?.abort();
    activeController = null;
  };

  return { load, start, stop, setPaused };
}

/**
 * Sync health loading state machine: AbortController-backed fetches,
 * visibility-gated 60s auto-refresh and 30s relative-time tick,
 * immediate stale refresh on tab return, and user pause/resume control.
 */
export function useSyncHealth() {
  const [data, setData] = useState<SyncHealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [paused, setPaused] = useState<boolean>(() => readPausedPreference());
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const initialPausedRef = useRef(paused);
  const pausedRef = useRef(paused);
  const controllerRef = useRef<SyncHealthController | null>(null);

  useEffect(() => {
    const controller = createSyncHealthController({
      doc: typeof document !== 'undefined' ? document : undefined,
      initialPaused: initialPausedRef.current,
      callbacks: {
        onData: setData,
        onError: setError,
        onLoading: setLoading,
        onRefreshing: setRefreshing,
        onNowTick: setNowTick,
      },
    });
    controllerRef.current = controller;
    controller.start();
    return () => {
      controller.stop();
      if (controllerRef.current === controller) {
        controllerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    };
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const load = useCallback(async () => {
    await controllerRef.current?.load();
  }, []);

  const togglePaused = useCallback(() => {
    // Side effects stay outside the state updater: React StrictMode invokes
    // updater functions twice in dev, which would double-fire controller.setPaused
    // and issue duplicate /api/sync/health loads on resume.
    const next = !pausedRef.current;
    pausedRef.current = next;
    writePausedPreference(next);
    controllerRef.current?.setPaused(next);
    setPaused(next);
  }, []);

  return { data, loading, refreshing, error, nowTick, paused, togglePaused, load, online };
}
