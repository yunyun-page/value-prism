import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchJson } from '@/client/lib/api';
import type { SyncHealthReport } from '@/shared/types';

export const AUTO_REFRESH_MS = 60_000;
export const TICK_MS = 30_000;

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
  callbacks: SyncHealthStateCallbacks;
}

export interface SyncHealthController {
  load: () => Promise<void>;
  start: () => void;
  stop: () => void;
}

export function isDocumentVisible(doc?: Pick<VisibilityDocument, 'visibilityState'>): boolean {
  return !doc || doc.visibilityState !== 'hidden';
}

function isAbortError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'name' in err && err.name === 'AbortError';
}

/**
 * Visibility-aware polling and AbortController state machine for /api/sync/health.
 * Extracted as a pure controller so unit tests can drive fake timers and visibility
 * transitions deterministically under Vitest's node environment.
 */
export function createSyncHealthController(options: SyncHealthControllerOptions): SyncHealthController {
  const {
    fetcher = (signal) => fetchJson<SyncHealthReport>('/api/sync/health', { signal }),
    doc,
    now = () => Date.now(),
    autoRefreshMs = AUTO_REFRESH_MS,
    tickMs = TICK_MS,
    callbacks,
  } = options;

  let activeController: AbortController | null = null;
  let lastFetchedAt: number | null = null;
  let refreshTimer: ReturnType<typeof setInterval> | null = null;
  let tickTimer: ReturnType<typeof setInterval> | null = null;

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
      lastFetchedAt = now();
      callbacks.onData(report);
      callbacks.onError(null);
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
    const currentTime = now();
    callbacks.onNowTick(currentTime);
    startTimers();
    if (lastFetchedAt === null || currentTime - lastFetchedAt >= autoRefreshMs) {
      void load();
    }
  };

  const start = () => {
    doc?.addEventListener('visibilitychange', handleVisibilityChange);
    if (isDocumentVisible(doc)) {
      void load();
      startTimers();
    }
  };

  const stop = () => {
    stopTimers();
    doc?.removeEventListener('visibilitychange', handleVisibilityChange);
    activeController?.abort();
    activeController = null;
  };

  return { load, start, stop };
}

/**
 * Sync health loading state machine: AbortController-backed fetches,
 * visibility-gated 60s auto-refresh and 30s relative-time tick, and
 * immediate stale refresh on tab return.
 */
export function useSyncHealth() {
  const [data, setData] = useState<SyncHealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const controllerRef = useRef<SyncHealthController | null>(null);

  useEffect(() => {
    const controller = createSyncHealthController({
      doc: typeof document !== 'undefined' ? document : undefined,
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

  const load = useCallback(async () => {
    await controllerRef.current?.load();
  }, []);

  return { data, loading, refreshing, error, nowTick, load };
}
