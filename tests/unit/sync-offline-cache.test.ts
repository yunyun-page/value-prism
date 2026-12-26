import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createSyncHealthController,
  readCachedSyncHealth,
  SYNC_HEALTH_CACHE_KEY,
  writeCachedSyncHealth,
} from '@/client/features/sync/useSyncHealth';
import type { SyncHealthReport } from '@/shared/types';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    },
  };
}

const sampleReport = {
  overallStatus: 'healthy',
  generatedAt: '2026-12-26T00:00:00Z',
  sources: [{ id: 'fx', group: 'market', label: 'FX', status: 'ok', lastSyncedAt: '2026-12-26T00:00:00Z' }],
} as unknown as SyncHealthReport;

describe('sync health offline cache (Track C3)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('round-trips the latest report through storage and tolerates malformed payloads', () => {
    const { storage, map } = createMemoryStorage();
    expect(readCachedSyncHealth(storage)).toBeNull();

    writeCachedSyncHealth(sampleReport, storage);
    expect(map.has(SYNC_HEALTH_CACHE_KEY)).toBe(true);
    expect(readCachedSyncHealth(storage)).toEqual(sampleReport);

    map.set(SYNC_HEALTH_CACHE_KEY, '{bad json');
    expect(readCachedSyncHealth(storage)).toBeNull();
    map.set(SYNC_HEALTH_CACHE_KEY, JSON.stringify({ report: { sources: 'nope' } }));
    expect(readCachedSyncHealth(storage)).toBeNull();
  });

  it('persists successful /api/sync/health reads for later offline fallback', async () => {
    const { storage } = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => sampleReport,
      }) as unknown as Response),
    );

    let latest: SyncHealthReport | null = null;
    const controller = createSyncHealthController({
      doc: { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} },
      callbacks: {
        onData: (report) => {
          latest = report;
        },
        onError: () => {},
        onLoading: () => {},
        onRefreshing: () => {},
        onNowTick: () => {},
      },
    });
    await controller.load();
    controller.stop();

    expect(latest).toEqual(sampleReport);
    expect(readCachedSyncHealth(storage)).toEqual(sampleReport);
  });

  it('serves the cached snapshot when the network fetch fails', async () => {
    const { storage } = createMemoryStorage();
    writeCachedSyncHealth(sampleReport, storage);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));

    let latest: SyncHealthReport | null = null;
    let errorMessage: string | null = 'unset';
    const controller = createSyncHealthController({
      doc: { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} },
      callbacks: {
        onData: (report) => {
          latest = report;
        },
        onError: (message) => {
          errorMessage = message;
        },
        onLoading: () => {},
        onRefreshing: () => {},
        onNowTick: () => {},
      },
    });
    await controller.load();
    controller.stop();

    expect(latest).toEqual(sampleReport);
    expect(errorMessage).toBeNull();
  });

  it('reports the fetch error when offline and no cached snapshot exists', async () => {
    const { storage } = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));

    let errorMessage: string | null = null;
    const controller = createSyncHealthController({
      doc: { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} },
      callbacks: {
        onData: () => {},
        onError: (message) => {
          errorMessage = message;
        },
        onLoading: () => {},
        onRefreshing: () => {},
        onNowTick: () => {},
      },
    });
    await controller.load();
    controller.stop();

    expect(errorMessage).toBe('Failed to fetch');
  });
});
