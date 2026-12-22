import { describe, expect, it, vi } from 'vitest';
import { InMemoryCacheStore, KvCacheStore } from '@/worker/lib/cache';
import { invalidateHttpCaches, isCacheableReadPath } from '@/worker/middleware/cache';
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
