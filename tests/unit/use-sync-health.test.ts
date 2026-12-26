import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AUTO_REFRESH_MS,
  TICK_MS,
  createSyncHealthController,
  isDocumentVisible,
  type VisibilityDocument,
} from '@/client/features/sync/useSyncHealth';
import type { SyncHealthReport } from '@/shared/types';

function makeReport(checkedAt: string): SyncHealthReport {
  return {
    overallStatus: 'operational',
    checkedAt,
    environment: 'test',
    cronSchedule: '0 6 * * 1-5',
    storage: { database: 'd1', cache: 'kv' },
    summary: {
      total: 0,
      operational: 0,
      fallback: 0,
      stale: 0,
      error: 0,
      skipped: 0,
      notConfigured: 0,
      notApplicable: 0,
      unknown: 0,
    },
    marketDataQuota: { dailyUsed: 0, dailyCap: 700, minuteUsed: 0, minuteCap: 7, restrictedExchanges: [] },
    sources: [],
    latestRun: null,
    recentRuns: [],
  };
}

function createFakeDocument(initialState: DocumentVisibilityState = 'visible') {
  let state: DocumentVisibilityState = initialState;
  const listeners = new Set<() => void>();

  const doc: VisibilityDocument = {
    get visibilityState() {
      return state;
    },
    addEventListener(type, listener) {
      if (type === 'visibilitychange') listeners.add(listener);
    },
    removeEventListener(type, listener) {
      if (type === 'visibilitychange') listeners.delete(listener);
    },
  };

  const setVisibility = (next: DocumentVisibilityState) => {
    state = next;
    for (const listener of [...listeners]) {
      listener();
    }
  };

  return {
    doc,
    setVisibility,
    listenerCount: () => listeners.size,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

describe('useSyncHealth visibility polling and abort controller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-24T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('treats missing document or non-hidden visibilityState as visible', () => {
    expect(isDocumentVisible(undefined)).toBe(true);
    expect(isDocumentVisible({ visibilityState: 'visible' })).toBe(true);
    expect(isDocumentVisible({ visibilityState: 'hidden' })).toBe(false);
  });

  it('pauses both polling and nowTick intervals while hidden and resumes cleanly on return', async () => {
    const fakeDoc = createFakeDocument('visible');
    const reports: SyncHealthReport[] = [];
    const errors: Array<string | null> = [];
    const ticks: number[] = [];
    let callCount = 0;

    const fetcher = vi.fn(async (_signal: AbortSignal) => {
      callCount += 1;
      return makeReport(`2026-12-24T12:0${callCount}:00.000Z`);
    });

    const controller = createSyncHealthController({
      fetcher,
      doc: fakeDoc.doc,
      callbacks: {
        onData: (r) => reports.push(r),
        onError: (e) => errors.push(e),
        onLoading: vi.fn(),
        onRefreshing: vi.fn(),
        onNowTick: (t) => ticks.push(t),
      },
    });

    controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(reports).toHaveLength(1);
    expect(errors).toEqual([null]);

    // While visible, 30s tick fires twice and 60s poll fires once over 60s.
    await vi.advanceTimersByTimeAsync(AUTO_REFRESH_MS);
    expect(ticks).toHaveLength(2);
    expect(fetcher).toHaveBeenCalledTimes(2);

    // Hide the tab: zero polls and zero nowTick updates over 10 minutes.
    fakeDoc.setVisibility('hidden');
    ticks.length = 0;
    await vi.advanceTimersByTimeAsync(10 * AUTO_REFRESH_MS);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(ticks).toHaveLength(0);

    // Return to the tab after > AUTO_REFRESH_MS: immediate nowTick sync and stale refresh.
    const returnTime = Date.now();
    fakeDoc.setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);
    expect(ticks).toEqual([returnTime]);
    expect(fetcher).toHaveBeenCalledTimes(3);

    // Timers are running again after returning.
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(ticks).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(TICK_MS);
    expect(fetcher).toHaveBeenCalledTimes(4);

    controller.stop();
    expect(fakeDoc.listenerCount()).toBe(0);
  });

  it('syncs nowTick without triggering an extra fetch when returning within AUTO_REFRESH_MS', async () => {
    const fakeDoc = createFakeDocument('visible');
    const ticks: number[] = [];
    const fetcher = vi.fn(async () => makeReport('2026-12-24T12:00:00.000Z'));

    const controller = createSyncHealthController({
      fetcher,
      doc: fakeDoc.doc,
      callbacks: {
        onData: vi.fn(),
        onError: vi.fn(),
        onLoading: vi.fn(),
        onRefreshing: vi.fn(),
        onNowTick: (t) => ticks.push(t),
      },
    });

    controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Hide after 10s, return after another 20s (total 30s < 60s).
    await vi.advanceTimersByTimeAsync(10_000);
    fakeDoc.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(ticks).toHaveLength(0);

    const returnTime = Date.now();
    fakeDoc.setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);

    expect(ticks).toEqual([returnTime]);
    expect(fetcher).toHaveBeenCalledTimes(1);

    controller.stop();
  });

  it('defers initial fetch when mounted in a hidden tab and loads immediately when visible', async () => {
    const fakeDoc = createFakeDocument('hidden');
    const loadingStates: boolean[] = [];
    const reports: SyncHealthReport[] = [];
    const ticks: number[] = [];
    const fetcher = vi.fn(async () => makeReport('2026-12-24T12:05:00.000Z'));

    const controller = createSyncHealthController({
      fetcher,
      doc: fakeDoc.doc,
      callbacks: {
        onData: (r) => reports.push(r),
        onError: vi.fn(),
        onLoading: (l) => loadingStates.push(l),
        onRefreshing: vi.fn(),
        onNowTick: (t) => ticks.push(t),
      },
    });

    controller.start();
    await vi.advanceTimersByTimeAsync(5 * AUTO_REFRESH_MS);

    expect(fetcher).toHaveBeenCalledTimes(0);
    expect(ticks).toHaveLength(0);
    expect(reports).toHaveLength(0);

    const returnTime = Date.now();
    fakeDoc.setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);

    expect(ticks).toEqual([returnTime]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(reports).toHaveLength(1);
    expect(loadingStates).toEqual([false]);

    controller.stop();
  });

  it('refreshes immediately on tab return if the prior fetch failed or was aborted', async () => {
    const fakeDoc = createFakeDocument('visible');
    const errors: Array<string | null> = [];
    const reports: SyncHealthReport[] = [];
    let attempt = 0;

    const fetcher = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('network down');
      return makeReport('2026-12-24T12:00:05.000Z');
    });

    const controller = createSyncHealthController({
      fetcher,
      doc: fakeDoc.doc,
      callbacks: {
        onData: (r) => reports.push(r),
        onError: (e) => errors.push(e),
        onLoading: vi.fn(),
        onRefreshing: vi.fn(),
        onNowTick: vi.fn(),
      },
    });

    controller.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(errors).toEqual(['network down']);

    // Rapidly hide and return within 5s (< AUTO_REFRESH_MS).
    fakeDoc.setVisibility('hidden');
    await vi.advanceTimersByTimeAsync(5_000);
    fakeDoc.setVisibility('visible');
    await vi.advanceTimersByTimeAsync(0);

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(reports).toHaveLength(1);
    expect(errors).toEqual(['network down', null]);

    controller.stop();
  });

  it('aborts the previous request on overlapping loads and ignores stale AbortError/responses', async () => {
    const fakeDoc = createFakeDocument('visible');
    const signals: AbortSignal[] = [];
    const deferreds = [createDeferred<SyncHealthReport>(), createDeferred<SyncHealthReport>()];
    const reports: SyncHealthReport[] = [];
    const errors: Array<string | null> = [];
    const refreshingStates: boolean[] = [];

    let idx = 0;
    const fetcher = vi.fn((signal: AbortSignal) => {
      signals.push(signal);
      const deferred = deferreds[idx++];
      signal.addEventListener('abort', () => {
        deferred.reject(createAbortError());
      });
      return deferred.promise;
    });

    const controller = createSyncHealthController({
      fetcher,
      doc: fakeDoc.doc,
      callbacks: {
        onData: (r) => reports.push(r),
        onError: (e) => errors.push(e),
        onLoading: vi.fn(),
        onRefreshing: (r) => refreshingStates.push(r),
        onNowTick: vi.fn(),
      },
    });

    const firstLoad = controller.load();
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(false);

    // Trigger an overlapping load before the first resolves.
    const secondLoad = controller.load();
    expect(signals).toHaveLength(2);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    await firstLoad;
    // Aborted first load must not emit an error or clear refreshing while second is active.
    expect(errors).toEqual([]);
    expect(refreshingStates).toEqual([true, true]);

    const secondReport = makeReport('2026-12-24T12:01:00.000Z');
    deferreds[1].resolve(secondReport);
    await secondLoad;

    expect(reports).toEqual([secondReport]);
    expect(errors).toEqual([null]);
    expect(refreshingStates).toEqual([true, true, false]);

    controller.stop();
  });

  it('aborts an in-flight request on stop/unmount and suppresses post-unmount state updates', async () => {
    const fakeDoc = createFakeDocument('visible');
    const deferred = createDeferred<SyncHealthReport>();
    let capturedSignal: AbortSignal | null = null;
    const onData = vi.fn();
    const onError = vi.fn();
    const onLoading = vi.fn();
    const onRefreshing = vi.fn();

    const fetcher = vi.fn((signal: AbortSignal) => {
      capturedSignal = signal;
      return deferred.promise;
    });

    const controller = createSyncHealthController({
      fetcher,
      doc: fakeDoc.doc,
      callbacks: {
        onData,
        onError,
        onLoading,
        onRefreshing,
        onNowTick: vi.fn(),
      },
    });

    controller.start();
    expect(capturedSignal).not.toBeNull();
    expect(capturedSignal!.aborted).toBe(false);
    expect(onRefreshing).toHaveBeenCalledTimes(1);
    expect(onRefreshing).toHaveBeenLastCalledWith(true);

    // Unmount while the request is still pending.
    controller.stop();
    expect(capturedSignal!.aborted).toBe(true);
    expect(fakeDoc.listenerCount()).toBe(0);

    // Even if the underlying promise later resolves, no state setters are called.
    deferred.resolve(makeReport('2026-12-24T12:00:00.000Z'));
    await vi.advanceTimersByTimeAsync(0);

    expect(onData).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(onLoading).not.toHaveBeenCalled();
    expect(onRefreshing).toHaveBeenCalledTimes(1);
  });
});
