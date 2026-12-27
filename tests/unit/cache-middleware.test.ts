import { Hono, type ExecutionContext } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { createApp, type Env } from '@/worker/index';
import { InMemoryCacheStore, KvCacheStore } from '@/worker/lib/cache';
import {
  buildCanonicalCacheKey,
  createHttpCacheMiddleware,
  HTTP_CACHE_KEY_PREFIX,
  HTTP_CACHE_TTL_SECONDS,
  invalidateHttpCaches,
  isCacheableReadPath,
  PUBLIC_CACHE_CONTROL,
  shouldBypassL2Cache,
} from '@/worker/middleware/cache';
import {
  BarsParamsSchema,
  CompareParamsSchema,
  ScreenerParamsSchema,
  WireParamsSchema,
} from '@/worker/schemas';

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

  it('normalizes path parameter casing for case-insensitive /api/etfs/:ticker routes while preserving /api/etfs/overlap', () => {
    expect(keyOf('/api/etfs/iwvl')).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/etfs/IWVL`);
    expect(keyOf('/api/etfs/IwVl?utm_source=x')).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/etfs/IWVL`);
    expect(keyOf('/api/etfs/IWVL')).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/etfs/IWVL`);
    expect(keyOf('/api/etfs/overlap')).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/etfs/overlap`);
    expect(keyOf('/api/stocks/BBG001S5V8V9')).toBe(`${HTTP_CACHE_KEY_PREFIX}/api/stocks/BBG001S5V8V9`);
  });
});

describe('Explicit L2 KV cache allowlist (shouldBypassL2Cache)', () => {
  const bypass = (raw: string) => {
    const url = new URL(raw, 'http://localhost');
    return shouldBypassL2Cache(url.pathname, url);
  };

  it('allows L2 KV for parameterless public routes even with unknown tracking params', () => {
    for (const raw of [
      '/api/pulse',
      '/api/pulse?q=anything&utm_source=x',
      '/api/anchor-etfs',
      '/api/etfs',
      '/api/etfs/overlap',
      '/api/etfs/IWVL',
      '/api/etfs/iwvl?foo=bar',
      '/api/stocks/BBG001S5V8V9',
    ]) {
      expect(bypass(raw), raw).toBe(false);
    }
  });

  it('allows L2 KV for default and bounded-enum query views', () => {
    for (const raw of [
      '/api/screener',
      '/api/screener?currency=USD',
      '/api/screener?currency=NATIVE&sortBy=fwdPe&sortDir=asc',
      '/api/screener?sortDir=%20asc%20&utm_source=ads',
      '/api/wire',
      '/api/wire?regime=JP_EDINET',
      '/api/wire?sentiment=positive',
      '/api/wire?regime=UK_RNS&sentiment=negative',
      '/api/stocks/BBG001S5V8V9/bars',
      '/api/stocks/BBG001S5V8V9/bars?range=6M',
      '/api/stocks/BBG001S5V8V9/bars?range=1Y&utm_medium=cpc',
      '/api/search',
      '/api/search?q=',
      '/api/search?q=%20%20',
    ]) {
      expect(bypass(raw), raw).toBe(false);
    }
  });

  it('bypasses L2 KV for all high-cardinality and non-allowlisted query parameters across routes', () => {
    for (const raw of [
      // /api/screener high-cardinality / filtered params
      '/api/screener?q=shell',
      '/api/screener?q=shell&countries=GB',
      '/api/screener?countries=GB',
      '/api/screener?countries=CANARY_1',
      '/api/screener?sectors=Energy',
      '/api/screener?regions=Western%20Europe',
      '/api/screener?etfs=IWVL',
      '/api/screener?styles=deep_absolute_value',
      '/api/screener?minOverlap=3',
      '/api/screener?minFScore=6',
      '/api/screener?maxFwdPe=12.34561',
      '/api/screener?maxPb=1.5',
      '/api/screener?minFcfYield=5',
      '/api/screener?minShareholderYield=4',
      '/api/screener?thesisStatus=strengthening',
      '/api/screener?offset=90001',
      '/api/screener?limit=50',
      '/api/screener?sortDir=INVALID',
      // /api/wire high-cardinality / filtered params
      '/api/wire?q=buyback',
      '/api/wire?country=JP',
      '/api/wire?country=CANARY_1',
      '/api/wire?catalystType=buyback',
      '/api/wire?catalystType=CANARY_2',
      '/api/wire?limit=50',
      '/api/wire?regime=INVALID',
      // /api/search high-cardinality params
      '/api/search?q=toyota',
      '/api/search?limit=12',
      // /api/stocks/:figi/bars high-cardinality params
      '/api/stocks/BBG001S5V8V9/bars?listingId=CANARY_1',
      '/api/stocks/BBG001S5V8V9/bars?benchmarkEtf=IWVL',
      '/api/stocks/BBG001S5V8V9/bars?benchmarkEtf=CANARY_2',
      '/api/stocks/BBG001S5V8V9/bars?range=6M&listingId=lst-1',
      '/api/stocks/BBG001S5V8V9/bars?range=INVALID',
      // /api/compare always bypasses L2
      '/api/compare?figis=BBG001S5V8V9,BBG001S5K8S5',
      '/api/compare?figis=BBG001S5V8V9,BBG001S5K8S5,CANARY_1&range=6M',
      // Unknown routes fail-closed (bypass L2)
      '/api/unknown',
    ]) {
      expect(bypass(raw), raw).toBe(true);
    }
  });
});

describe('Query parameter schema tightening', () => {
  it('validates developed-market ISO codes for screener countries and wire country (case-insensitive)', () => {
    expect(ScreenerParamsSchema.safeParse({ countries: 'GB,jp, US' }).success).toBe(true);
    expect(ScreenerParamsSchema.safeParse({ countries: 'CANARY_1' }).success).toBe(false);
    expect(ScreenerParamsSchema.safeParse({ countries: 'GB,ZZ' }).success).toBe(false);

    expect(WireParamsSchema.safeParse({ country: 'gb' }).success).toBe(true);
    expect(WireParamsSchema.safeParse({ country: 'JP' }).success).toBe(true);
    expect(WireParamsSchema.safeParse({ country: 'CANARY_1' }).success).toBe(false);
  });

  it('constrains wire catalystType to known CatalystType values and caps string lengths', () => {
    expect(WireParamsSchema.safeParse({ catalystType: 'buyback' }).success).toBe(true);
    expect(WireParamsSchema.safeParse({ catalystType: 'CANARY_2' }).success).toBe(false);
    expect(BarsParamsSchema.safeParse({ listingId: 'x'.repeat(65) }).success).toBe(false);
    expect(CompareParamsSchema.safeParse({ figis: 'A'.repeat(161) }).success).toBe(false);
  });
});

describe('L2 KV write protection against high-cardinality probes (createApp().fetch)', () => {
  function createSpyKv() {
    const store = new Map<string, string>();
    const puts: string[] = [];
    const kv = {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      put: vi.fn(async (key: string, value: string) => {
        puts.push(key);
        store.set(key, value);
      }),
      delete: vi.fn(async (key: string) => {
        store.delete(key);
      }),
      list: vi.fn(async ({ prefix }: { prefix?: string }) => ({
        keys: [...store.keys()].filter((k) => !prefix || k.startsWith(prefix)).map((name) => ({ name })),
        list_complete: true,
        cursor: '',
      })),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;
    return { kv, store, puts };
  }

  it('triggers 0 http-cache:* KV writes across all high-cardinality non-q probes while preserving L1 caching', async () => {
    const { kv, puts } = createSpyKv();
    const env = { VALUE_PRISM_KV: kv } as Env;
    const app = createApp();

    const probes = [
      '/api/screener?countries=CANARY_1',
      '/api/screener?maxFwdPe=12.34561',
      '/api/screener?offset=90001',
      '/api/wire?country=CANARY_1',
      '/api/wire?catalystType=CANARY_2',
      '/api/stocks/BBG001S5V8V9/bars?listingId=CANARY_1',
      '/api/stocks/BBG001S5V8V9/bars?benchmarkEtf=CANARY_2',
      '/api/compare?figis=BBG001S5V8V9,BBG001S5K8S5,CANARY_1',
      '/api/screener?countries=GB&sectors=Energy',
      '/api/wire?country=JP&limit=25',
      '/api/compare?figis=BBG001S5V8V9,BBG001S5K8S5&range=3M',
    ];

    for (const path of probes) {
      const res = await app.fetch(new Request(`http://localhost${path}`), env);
      expect([200, 400, 404]).toContain(res.status);
    }

    const httpCachePuts = puts.filter((k) => k.startsWith(HTTP_CACHE_KEY_PREFIX));
    expect(httpCachePuts).toEqual([]);

    // Unknown FIGI in /api/compare is rejected with 404.
    const badCompare = await app.fetch(
      new Request('http://localhost/api/compare?figis=BBG001S5V8V9,BBG001S5K8S5,CANARY_1'),
      env,
    );
    expect(badCompare.status).toBe(404);

    // Valid filtered query still hits L1 LRU without writing to L2 KV.
    const l1Hit = await app.fetch(new Request('http://localhost/api/screener?maxFwdPe=12.34561'), env);
    expect(l1Hit.status).toBe(200);
    expect(l1Hit.headers.get('x-cache')).toBe('HIT');
    expect(puts.filter((k) => k.startsWith(HTTP_CACHE_KEY_PREFIX))).toEqual([]);
  });

  it('continues to write and hit L2 KV for default parameterless and bounded-enum views', async () => {
    const { kv, puts } = createSpyKv();
    const env = { VALUE_PRISM_KV: kv } as Env;
    const warmApp = createApp();

    const defaultViews = [
      '/api/pulse',
      '/api/screener',
      '/api/wire?regime=JP_EDINET',
      '/api/stocks/BBG001S5V8V9/bars?range=6M',
      '/api/etfs/iwvl',
    ];

    for (const path of defaultViews) {
      const res = await warmApp.fetch(new Request(`http://localhost${path}`), env);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('x-cache'), path).toBe('MISS');
    }

    const httpCachePuts = puts.filter((k) => k.startsWith(HTTP_CACHE_KEY_PREFIX));
    expect(httpCachePuts).toEqual([
      `${HTTP_CACHE_KEY_PREFIX}/api/pulse`,
      `${HTTP_CACHE_KEY_PREFIX}/api/screener`,
      `${HTTP_CACHE_KEY_PREFIX}/api/wire?regime=JP_EDINET`,
      `${HTTP_CACHE_KEY_PREFIX}/api/stocks/BBG001S5V8V9/bars?range=6M`,
      `${HTTP_CACHE_KEY_PREFIX}/api/etfs/IWVL`,
    ]);

    // A fresh isolate (empty L1) serves all default views + uppercase ETF variant from L2 KV.
    const coldApp = createApp();
    for (const path of [...defaultViews, '/api/etfs/IWVL']) {
      const res = await coldApp.fetch(new Request(`http://localhost${path}`), env);
      expect(res.status, path).toBe(200);
      expect(res.headers.get('x-cache'), path).toBe('HIT');
    }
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
        await new Promise<void>((resolve) => queueMicrotask(resolve));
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

describe('createHttpCacheMiddleware L2 KV write offloading', () => {
  function createMockExecutionContext() {
    const pending: Promise<unknown>[] = [];
    const waitUntil = vi.fn((promise: Promise<unknown>) => {
      pending.push(promise);
    });
    const executionCtx: ExecutionContext = {
      waitUntil,
      passThroughOnException: vi.fn(),
      props: {},
    };
    return { executionCtx, waitUntil, pending };
  }

  it('schedules delayed KV writes via executionCtx.waitUntil without blocking the response and keeps L1 warm', async () => {
    const l1 = new InMemoryCacheStore();
    const app = new Hono<{ Bindings: Env }>();
    app.use('/api/*', createHttpCacheMiddleware(l1));
    app.get('/api/pulse', (c) => c.json({ ok: true, source: 'origin' }));

    const kvStore = new Map<string, string>();
    let resolveKvPut!: () => void;
    let kvPutResolved = false;

    const fakeKv = {
      get: vi.fn(async (key: string) => kvStore.get(key) ?? null),
      put: vi.fn(async (key: string, value: string) => {
        await new Promise<void>((resolve) => {
          resolveKvPut = () => {
            kvStore.set(key, value);
            kvPutResolved = true;
            resolve();
          };
        });
      }),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;

    const { executionCtx, waitUntil, pending } = createMockExecutionContext();
    const env = { VALUE_PRISM_KV: fakeKv } as Env;

    const res = await app.fetch(new Request('http://localhost/api/pulse'), env, executionCtx);

    // Response must return before the deferred KV put resolves (fails if kvCache.put is awaited inline).
    expect(kvPutResolved).toBe(false);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-cache')).toBe('MISS');
    expect(res.headers.get('cache-control')).toBe(PUBLIC_CACHE_CONTROL);
    expect(await res.json()).toEqual({ ok: true, source: 'origin' });
    expect(waitUntil).toHaveBeenCalledTimes(1);
    expect(fakeKv.put).toHaveBeenCalledWith(
      `${HTTP_CACHE_KEY_PREFIX}/api/pulse`,
      JSON.stringify({ ok: true, source: 'origin' }),
      { expirationTtl: HTTP_CACHE_TTL_SECONDS },
    );

    // L1 cache is already warm for immediate follow-up hits in the same isolate.
    const hitRes = await app.fetch(new Request('http://localhost/api/pulse'), env, executionCtx);
    expect(hitRes.status).toBe(200);
    expect(hitRes.headers.get('x-cache')).toBe('HIT');
    expect(hitRes.headers.get('cache-control')).toBe(PUBLIC_CACHE_CONTROL);

    // Once the background KV write completes, the KV store holds the cached entry.
    resolveKvPut();
    await Promise.all(pending);
    expect(kvPutResolved).toBe(true);
    expect(kvStore.get(`${HTTP_CACHE_KEY_PREFIX}/api/pulse`)).toBe(JSON.stringify({ ok: true, source: 'origin' }));
  });

  it('preserves X-Cache and Cache-Control headers and avoids unhandled rejections when background KV put rejects', async () => {
    const l1 = new InMemoryCacheStore();
    const app = new Hono<{ Bindings: Env }>();
    app.use('/api/*', createHttpCacheMiddleware(l1));
    app.get('/api/pulse', (c) => c.json({ ok: true }));

    let rejectKvPut!: (err: Error) => void;
    const fakeKv = {
      get: vi.fn(async () => null),
      put: vi.fn(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectKvPut = reject;
          }),
      ),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;

    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    vi.useFakeTimers();
    try {
      const { executionCtx, waitUntil, pending } = createMockExecutionContext();
      const res = await app.fetch(
        new Request('http://localhost/api/pulse'),
        { VALUE_PRISM_KV: fakeKv } as Env,
        executionCtx,
      );

      expect(res.status).toBe(200);
      expect(res.headers.get('x-cache')).toBe('MISS');
      expect(res.headers.get('cache-control')).toBe(PUBLIC_CACHE_CONTROL);
      expect(await res.json()).toEqual({ ok: true });
      expect(waitUntil).toHaveBeenCalledTimes(1);

      rejectKvPut(new Error('KV write failed'));
      await expect(Promise.all(pending)).resolves.toEqual([undefined]);
      await vi.advanceTimersByTimeAsync(50);
      expect(unhandled).toEqual([]);
    } finally {
      vi.useRealTimers();
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('falls back to awaiting KV put inline when ExecutionContext is omitted and still preserves headers on failure', async () => {
    const l1 = new InMemoryCacheStore();
    const app = new Hono<{ Bindings: Env }>();
    app.use('/api/*', createHttpCacheMiddleware(l1));
    app.get('/api/pulse', (c) => c.json({ ok: true }));
    app.get('/api/anchor-etfs', (c) => c.json({ etfs: ['IWVL'] }));

    const kvStore = new Map<string, string>();
    const okKv = {
      get: vi.fn(async (key: string) => kvStore.get(key) ?? null),
      put: vi.fn(async (key: string, value: string) => {
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        kvStore.set(key, value);
      }),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;

    // No ExecutionContext passed -> inline await guarantees kvStore is populated immediately.
    const okRes = await app.request('/api/pulse', undefined, { VALUE_PRISM_KV: okKv } as Env);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('x-cache')).toBe('MISS');
    expect(okRes.headers.get('cache-control')).toBe(PUBLIC_CACHE_CONTROL);
    expect(kvStore.get(`${HTTP_CACHE_KEY_PREFIX}/api/pulse`)).toBe(JSON.stringify({ ok: true }));

    // Failing inline KV put still returns 200 with both cache headers intact.
    const failingKv = {
      get: vi.fn(async () => null),
      put: vi.fn(async () => {
        throw new Error('KV unavailable');
      }),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;

    const failRes = await app.request('/api/anchor-etfs', undefined, { VALUE_PRISM_KV: failingKv } as Env);
    expect(failRes.status).toBe(200);
    expect(failRes.headers.get('x-cache')).toBe('MISS');
    expect(failRes.headers.get('cache-control')).toBe(PUBLIC_CACHE_CONTROL);
    expect(await failRes.json()).toEqual({ etfs: ['IWVL'] });
  });

  it('does not call waitUntil when L2 is bypassed for free-text queries', async () => {
    const l1 = new InMemoryCacheStore();
    const app = new Hono<{ Bindings: Env }>();
    app.use('/api/*', createHttpCacheMiddleware(l1));
    app.get('/api/search', (c) => c.json({ items: [] }));

    const fakeKv = {
      get: vi.fn(async () => null),
      put: vi.fn(async () => {}),
    } as unknown as NonNullable<Env['VALUE_PRISM_KV']>;

    const { executionCtx, waitUntil } = createMockExecutionContext();
    const res = await app.fetch(
      new Request('http://localhost/api/search?q=toyota'),
      { VALUE_PRISM_KV: fakeKv } as Env,
      executionCtx,
    );

    expect(res.status).toBe(200);
    expect(res.headers.get('x-cache')).toBe('MISS');
    expect(res.headers.get('cache-control')).toBe(PUBLIC_CACHE_CONTROL);
    expect(waitUntil).not.toHaveBeenCalled();
    expect(fakeKv.put).not.toHaveBeenCalled();
  });
});
