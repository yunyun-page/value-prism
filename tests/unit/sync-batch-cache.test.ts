import { describe, expect, it, vi } from 'vitest';
import { InMemoryCacheStore } from '@/worker/lib/cache';
import { createSyncBatchCacheStore, type BulkKvEntry } from '../../scripts/sync-batch-cache';

describe('Sync batch cache store (KV overlay + coalesced bulk writes)', () => {
  it('deduplicates concurrent and repeated reads into a single inner get', async () => {
    const inner = new InMemoryCacheStore();
    await inner.put('gemini:pacing:gemini-3.5-flash-lite', '12345');
    const getSpy = vi.spyOn(inner, 'get');
    const cache = createSyncBatchCacheStore(inner, { flushIntervalMs: 60_000 });

    const [a, b, c] = await Promise.all([
      cache.get('gemini:pacing:gemini-3.5-flash-lite'),
      cache.get('gemini:pacing:gemini-3.5-flash-lite'),
      cache.get('gemini:pacing:gemini-3.5-flash-lite'),
    ]);
    expect(a).toBe('12345');
    expect(b).toBe('12345');
    expect(c).toBe('12345');
    await cache.get('gemini:pacing:gemini-3.5-flash-lite');
    expect(getSpy).toHaveBeenCalledTimes(1);

    await cache.flush();
    await cache.get('missing:key');
    await cache.get('missing:key');
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(cache.stats().innerGets).toBe(2);
    expect(cache.stats().cacheHits).toBeGreaterThanOrEqual(4);
  });

  it('coalesces repeated puts and serialized increments into one bulk write per key on flush', async () => {
    const inner = new InMemoryCacheStore();
    await inner.put('quota:marketaux:day', '4');
    const putSpy = vi.spyOn(inner, 'put');
    const bulkCalls: BulkKvEntry[][] = [];
    const putBulk = vi.fn(async (entries: BulkKvEntry[]) => {
      bulkCalls.push(entries);
      for (const e of entries) await inner.put(e.key, e.value, e.expirationTtl);
    });

    const cache = createSyncBatchCacheStore(inner, { putBulk, flushIntervalMs: 60_000 });
    expect(await cache.increment('quota:marketaux:day', 100)).toBe(5);
    expect(await cache.increment('quota:marketaux:day', 100)).toBe(6);
    expect(await cache.increment('quota:marketaux:day', 100)).toBe(7);
    await cache.put('cursor:marketaux', '12', 30); // clamped to minimum 60s TTL
    expect(await cache.get('cursor:marketaux')).toBe('12'); // read-your-writes before flush

    expect(bulkCalls).toHaveLength(0);
    await cache.flush();
    expect(putBulk).toHaveBeenCalledTimes(1);
    expect(bulkCalls[0]).toHaveLength(2);
    const counterEntry = bulkCalls[0].find((e) => e.key === 'quota:marketaux:day');
    expect(counterEntry).toEqual({ key: 'quota:marketaux:day', value: '7', expirationTtl: 100 });
    const cursorEntry = bulkCalls[0].find((e) => e.key === 'cursor:marketaux');
    expect(cursorEntry).toEqual({ key: 'cursor:marketaux', value: '12', expirationTtl: 60 });
    expect(await inner.get('quota:marketaux:day')).toBe('7');
    expect(putSpy).toHaveBeenCalledTimes(2); // only the two writes inside our putBulk stub

    // Second flush with no new writes is a no-op
    await cache.flush();
    expect(putBulk).toHaveBeenCalledTimes(1);
  });

  it('does not overwrite a newer put with an older in-flight get or re-add it after failed flush', async () => {
    const inner = new InMemoryCacheStore();
    let resolveGet: ((v: string | null) => void) | undefined;
    const getSpy = vi.fn(() => new Promise<string | null>((resolve) => { resolveGet = resolve; }));
    const innerMock = Object.assign(Object.create(Object.getPrototypeOf(inner)), inner, {
      get: getSpy,
      put: inner.put.bind(inner),
      increment: inner.increment.bind(inner),
      deleteByPrefix: inner.deleteByPrefix.bind(inner),
    });
    const cache = createSyncBatchCacheStore(innerMock, { flushIntervalMs: 60_000, putBulk: vi.fn(async () => {}) });

    const pendingGet = cache.get('k');
    await cache.put('k', 'fresh-value');
    resolveGet!('stale-value');
    expect(await pendingGet).toBe('fresh-value');

    // Failing bulk write restores dirty entries without clobbering newer puts
    let shouldFailBulk = true;
    const flakyInner = new InMemoryCacheStore();
    const failingPutBulk = vi.fn(async (entries: BulkKvEntry[]) => {
      if (shouldFailBulk) throw new Error('KV 503');
      for (const e of entries) await flakyInner.put(e.key, e.value, e.expirationTtl);
    });
    const flaky = createSyncBatchCacheStore(flakyInner, {
      flushIntervalMs: 60_000,
      putBulk: failingPutBulk,
    });
    await flaky.put('k', 'v1');
    const failingFlush = flaky.flush();
    const rejectionCheck = expect(failingFlush).rejects.toThrow('KV 503');
    await flaky.put('k', 'v2');
    await rejectionCheck;
    shouldFailBulk = false;
    await flaky.put('k', 'v3');
    await flaky.flush();
    expect(await flakyInner.get('k')).toBe('v3');
  });

  it('falls back to bounded inner.put when putBulk is not provided and deleteByPrefix purges overlay keys', async () => {
    const inner = new InMemoryCacheStore();
    const cache = createSyncBatchCacheStore(inner, { flushIntervalMs: 60_000, bulkChunkSize: 2 });
    await cache.put('http-cache:/a', '1');
    await cache.put('http-cache:/b', '2');
    await cache.put('gemini:keep', '3');
    await cache.deleteByPrefix('http-cache:');
    await cache.flush();

    expect(await inner.get('http-cache:/a')).toBeNull();
    expect(await inner.get('http-cache:/b')).toBeNull();
    expect(await inner.get('gemini:keep')).toBe('3');
  });
});
