import { describe, expect, it, vi } from 'vitest';
import { InMemoryCacheStore, KvCacheStore } from '@/worker/lib/cache';
import {
  buildCanonicalCacheKey,
  HTTP_CACHE_KEY_PREFIX,
  invalidateHttpCaches,
  isCacheableReadPath,
  shouldBypassL2Cache,
} from '@/worker/middleware/cache';
import { ScreenerParamsSchema } from '@/worker/schemas';

describe('HTTP cache eligibility (fail-closed for personalized reads)', () => {
  const check = (raw: string) => {
    const url = new URL(raw, 'http://localhost');
    return isCacheableReadPath(url.pathname, url);
  };

  it('caches plain public screener queries', () => {
    expect(check('/api/screener?countries=GB')).toBe(true);
    expect(check('/api/screener')).toBe(true);
  });

  it('never caches any watchlistOnly variant, including "false" which string-coerces to true', () => {
    for (const v of ['true', 'false', '1', '0', 'TRUE', 'banana']) {
      expect(check(`/api/screener?watchlistOnly=${v}`), `watchlistOnly=${v}`).toBe(false);
    }
  });

  it('excludes non-public and mutating paths', () => {
    expect(check('/api/health')).toBe(false);
    expect(check('/api/auth/me')).toBe(false);
    expect(check('/api/watchlist')).toBe(false);
    expect(check('/api/sync/health')).toBe(false);
  });

  it('includes public stock/etf reads', () => {
    expect(check('/api/stocks/BBG001S5V8V9')).toBe(true);
    expect(check('/api/stocks/BBG001S5V8V9/bars?range=6M')).toBe(true);
    expect(check('/api/etfs/IWVL')).toBe(true);
    expect(check('/api/pulse')).toBe(true);
  });
});

describe('Canonical cache key builder', () => {
  const keyOf = (raw: string) => {
    const url = new URL(raw, 'http://localhost');
    return buildCanonicalCacheKey(url.pathname, url);
  };

  it('drops all query parameters for no-query routes', () => {
    for (const path of [
      '/api/pulse',
      '/api/anchor-etfs',
      '/api/etfs',
      '/api/etfs/overlap',
      '/api/etfs/IWVL',
      '/api/stocks/BBG001S5V8V9',
    ]) {
      expect(keyOf(`${path}?utm_source=twitter&cache_test_marker=42&foo=bar`)).toBe(`${HTTP_CACHE_KEY_PREFIX}${path}`);
    }
  });

  it('keeps only schema-allowlisted parameters, sorted alphabetically and trimmed', () => {
    expect(
      keyOf('/api/screener?utm_source=newsletter&sortDir=%20asc%20&countries=GB&cache_test_marker=1&currency=USD'),
    ).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/screener?countries=GB&currency=USD&sortDir=asc`);

    expect(
      keyOf('/api/stocks/BBG001S5V8V9/bars?utm_medium=cpc&range=6M&benchmarkEtf=%20IWVL%20&junk=1'),
    ).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/stocks/BBG001S5V8V9/bars?benchmarkEtf=IWVL&range=6M`);

    expect(
      keyOf('/api/wire?limit=50&utm_campaign=x&regime=JP_EDINET&country=JP'),
    ).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/wire?country=JP&limit=50&regime=JP_EDINET`);

    expect(
      keyOf('/api/compare?range=3M&figis=BBG001S5V8V9,BBG001S5K8S5&extra=ignored'),
    ).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/compare?figis=BBG001S5V8V9%2CBBG001S5K8S5&range=3M`);

    expect(keyOf('/api/search?utm_source=ads&limit=10&q=%20%20')).toBe(
      `${HTTP_CACHE_KEY_PREFIX}/api/search?limit=10`,
    );
  });
});

describe('Free-text L2 KV cache bypass', () => {
  const bypass = (raw: string) => {
    const url = new URL(raw, 'http://localhost');
    return shouldBypassL2Cache(url.pathname, url);
  };

  it('bypasses L2 KV when q is non-empty on /api/search, /api/wire, and /api/screener', () => {
    expect(bypass('/api/search?q=toyota')).toBe(true);
    expect(bypass('/api/wire?q=buyback')).toBe(true);
    expect(bypass('/api/screener?q=shell&countries=GB')).toBe(true);
  });

  it('does not bypass L2 KV when q is absent, empty, whitespace-only, or on other routes', () => {
    expect(bypass('/api/search')).toBe(false);
    expect(bypass('/api/search?q=')).toBe(false);
    expect(bypass('/api/search?q=%20%20')).toBe(false);
    expect(bypass('/api/wire?regime=JP_EDINET')).toBe(false);
    expect(bypass('/api/screener?countries=GB')).toBe(false);
    expect(bypass('/api/pulse?q=anything')).toBe(false);
  });
});

describe('Bounded LRU InMemoryCacheStore', () => {
  it('enforces maxEntries with LRU eviction and refreshes recency on get hits', async () => {
    const store = new InMemoryCacheStore({ maxEntries: 3, maxTotalBytes: 1024 * 1024 });
    await store.put('k1', 'v1');
    await store.put('k2', 'v2');
    await store.put('k3', 'v3');
    expect(store.size).toBe(3);

    // Touch k1 so k2 becomes the least-recently-used key.
    expect(await store.get('k1')).toBe('v1');

    await store.put('k4', 'v4');
    expect(store.size).toBe(3);
    expect(await store.get('k2')).toBeNull();
    expect(await store.get('k1')).toBe('v1');
    expect(await store.get('k3')).toBe('v3');
    expect(await store.get('k4')).toBe('v4');
  });

  it('enforces maxTotalBytes and skips entries exceeding maxEntryBytes', async () => {
    const store = new InMemoryCacheStore({ maxEntries: 10, maxTotalBytes: 2500, maxEntryBytes: 1500 });
    await store.put('a', 'x'.repeat(1000));
    await store.put('b', 'y'.repeat(1000));
    expect(store.size).toBe(2);
    expect(store.byteLength).toBe(2000);

    // Adding a third 1000-byte entry must evict 'a' to stay under 2500 bytes.
    await store.put('c', 'z'.repeat(1000));
    expect(store.size).toBe(2);
    expect(store.byteLength).toBe(2000);
    expect(await store.get('a')).toBeNull();
    expect(await store.get('b')).toBe('y'.repeat(1000));
    expect(await store.get('c')).toBe('z'.repeat(1000));

    // Entry larger than maxEntryBytes is skipped and does not evict valid entries.
    await store.put('huge', 'w'.repeat(2000));
    expect(await store.get('huge')).toBeNull();
    expect(store.size).toBe(2);
    expect(store.byteLength).toBe(2000);
  });

  it('sweeps expired entries during put without requiring those keys to be re-read', async () => {
    vi.useFakeTimers();
    try {
      const store = new InMemoryCacheStore({ maxEntries: 100, maxTotalBytes: 10 * 1024 * 1024 });
      for (let i = 0; i < 50; i += 1) {
        await store.put(`http-cache:/api/pulse?m=${i}`, 'x'.repeat(1024), 0.001);
      }
      expect(store.size).toBe(50);

      vi.advanceTimersByTime(10);
      await store.put('http-cache:/api/pulse', 'fresh', 60);
      expect(store.size).toBe(1);
      expect(store.byteLength).toBe(5);
      expect(await store.get('http-cache:/api/pulse')).toBe('fresh');
    } finally {
      vi.useRealTimers();
    }
  });

  it('updates byteLength accurately on deleteByPrefix and clear', async () => {
    const store = new InMemoryCacheStore();
    await store.put('http-cache:/api/pulse', '12345');
    await store.put('other:key', '123');
    expect(store.byteLength).toBe(8);

    await store.deleteByPrefix('http-cache:');
    expect(store.size).toBe(1);
    expect(store.byteLength).toBe(3);

    store.clear();
    expect(store.size).toBe(0);
    expect(store.byteLength).toBe(0);
  });
});

describe('ScreenerParamsSchema watchlistOnly parsing', () => {
  const parse = (qs: Record<string, string>) => ScreenerParamsSchema.safeParse(qs);

  it('parses "false"/"0" as false instead of Boolean("false") === true', () => {
    expect(parse({ watchlistOnly: 'false' }).success && parse({ watchlistOnly: 'false' }).data?.watchlistOnly).toBe(false);
    const zero = parse({ watchlistOnly: '0' });
    expect(zero.success && zero.data?.watchlistOnly).toBe(false);
  });

  it('parses "true"/"1" (any casing) as true and absence as undefined', () => {
    expect(parse({ watchlistOnly: 'true' }).data?.watchlistOnly).toBe(true);
    expect(parse({ watchlistOnly: 'TRUE' }).data?.watchlistOnly).toBe(true);
    expect(parse({ watchlistOnly: '1' }).data?.watchlistOnly).toBe(true);
    expect(parse({}).data?.watchlistOnly).toBeUndefined();
  });
});

describe('KvCacheStore.deleteByPrefix and invalidateHttpCaches', () => {
  it('bounds fallback delete concurrency to at most 8 when deleteBulk is absent', async () => {
    const page1 = Array.from({ length: 15 }, (_, i) => `http-cache:/page1/${i}`);
    const page2 = Array.from({ length: 10 }, (_, i) => `http-cache:/page2/${i}`);
    const allMatching = [...page1, ...page2];
    const deleted: string[] = [];
    let inFlight = 0;
    let peakInFlight = 0;

    const mockKv = {
      list: vi.fn(async (options?: { prefix?: string; cursor?: string }) => {
        expect(options?.prefix).toBe('http-cache:');
        if (!options?.cursor) {
          return {
            keys: page1.map((name) => ({ name })),
            list_complete: false,
            cursor: 'page-2',
          };
        }
        return {
          keys: page2.map((name) => ({ name })),
          list_complete: true,
          cursor: '',
        };
      }),
      delete: vi.fn(async (key: string) => {
        inFlight += 1;
        peakInFlight = Math.max(peakInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 2));
        deleted.push(key);
        inFlight -= 1;
      }),
    } as unknown as KVNamespace;

    const store = new KvCacheStore(mockKv);
    await store.deleteByPrefix('http-cache:');

    expect(deleted).toHaveLength(allMatching.length);
    expect(new Set(deleted)).toEqual(new Set(allMatching));
    expect(inFlight).toBe(0);
    expect(peakInFlight).toBeGreaterThan(1);
    expect(peakInFlight).toBeLessThanOrEqual(8);
  });

  it('delegates to deleteBulk when available without calling single-key delete', async () => {
    const bulkBatches: string[][] = [];
    const singleDelete = vi.fn(async () => {});
    const mockKv = {
      list: vi.fn(async () => ({
        keys: [{ name: 'http-cache:/a' }, { name: 'http-cache:/b' }],
        list_complete: true,
        cursor: '',
      })),
      delete: singleDelete,
      deleteBulk: vi.fn(async (keys: string[]) => {
        bulkBatches.push(keys);
      }),
    } as unknown as KVNamespace;

    const store = new KvCacheStore(mockKv);
    await store.deleteByPrefix('http-cache:');

    expect(bulkBatches).toEqual([['http-cache:/a', 'http-cache:/b']]);
    expect(singleDelete).not.toHaveBeenCalled();
  });

  it('keeps invalidateHttpCaches best-effort when KV bulk delete throws', async () => {
    const l1 = new InMemoryCacheStore();
    await l1.put('http-cache:/api/pulse', '{"ok":true}', 60);

    const failingKv = {
      list: vi.fn(async () => ({
        keys: [{ name: 'http-cache:/api/pulse' }],
        list_complete: true,
        cursor: '',
      })),
      deleteBulk: vi.fn(async () => {
        throw new Error('KV unavailable');
      }),
    } as unknown as KVNamespace;

    await expect(invalidateHttpCaches(l1, failingKv)).resolves.toBeUndefined();
    await expect(l1.get('http-cache:/api/pulse')).resolves.toBeNull();
  });
});
