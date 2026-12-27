import type { CacheStore } from '../src/worker/lib/cache';

export interface BulkKvEntry {
  key: string;
  value: string;
  expirationTtl?: number;
}

export interface SyncBatchCacheOptions {
  putBulk?: (entries: BulkKvEntry[]) => Promise<void>;
  flushIntervalMs?: number;
  bulkChunkSize?: number;
  maxDirtyKeys?: number;
}

export interface SyncBatchCacheStats {
  cacheHits: number;
  innerGets: number;
  flushedEntries: number;
  writeRequests: number;
}

export interface SyncBatchCacheStore extends CacheStore {
  flush(): Promise<void>;
  stats(): SyncBatchCacheStats;
}

const DEFAULT_COUNTER_TTL_SECONDS = 86400 * 35;
const WRITE_FALLBACK_CONCURRENCY = 8;

/**
 * Batch-run overlay over CacheStore (REST KV on GitHub Actions runners).
 * - Read-through memoizes values for the process lifetime (one REST GET per unique key).
 * - Writes/increments update an in-memory overlay immediately and coalesce repeated writes
 *   per key into a single flush (Cloudflare KV bulk PUT when putBulk is supplied).
 * - Counter increments are serialized so concurrent first-touch increments never lose counts.
 */
export function createSyncBatchCacheStore(
  inner: CacheStore,
  options: SyncBatchCacheOptions = {},
): SyncBatchCacheStore {
  const flushIntervalMs = options.flushIntervalMs ?? 3_000;
  const bulkChunkSize = Math.max(1, options.bulkChunkSize ?? 1_000);
  const maxDirtyKeys = Math.max(1, options.maxDirtyKeys ?? 500);

  const values = new Map<string, string | null>();
  const pendingGets = new Map<string, Promise<string | null>>();
  const dirty = new Map<string, BulkKvEntry>();
  const statsValue: SyncBatchCacheStats = {
    cacheHits: 0,
    innerGets: 0,
    flushedEntries: 0,
    writeRequests: 0,
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  let flushChain: Promise<void> = Promise.resolve();
  let incrementChain: Promise<void> = Promise.resolve();

  const scheduleFlush = () => {
    if (timer !== null || dirty.size === 0) return;
    timer = setTimeout(() => {
      timer = null;
      void store.flush().catch(() => {
        // Retry on next timer/flush() call; failed entries are restored to dirty.
      });
    }, flushIntervalMs);
    const withUnref = timer as { unref?: () => void };
    if (typeof withUnref.unref === 'function') withUnref.unref();
  };

  const writeBatch = async (batch: BulkKvEntry[]): Promise<void> => {
    if (options.putBulk) {
      statsValue.writeRequests += 1;
      await options.putBulk(batch);
      return;
    }
    let nextIndex = 0;
    const workerCount = Math.min(WRITE_FALLBACK_CONCURRENCY, batch.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (nextIndex < batch.length) {
        const entry = batch[nextIndex];
        nextIndex += 1;
        await inner.put(entry.key, entry.value, entry.expirationTtl);
      }
    });
    statsValue.writeRequests += 1;
    await Promise.all(workers);
  };

  const store: SyncBatchCacheStore = {
    async get(key: string): Promise<string | null> {
      if (values.has(key)) {
        statsValue.cacheHits += 1;
        return values.get(key) ?? null;
      }
      const existingLoad = pendingGets.get(key);
      if (existingLoad) {
        statsValue.cacheHits += 1;
        return existingLoad;
      }

      const load = inner
        .get(key)
        .then((loaded) => {
          if (!values.has(key)) values.set(key, loaded);
          return values.get(key) ?? null;
        })
        .finally(() => {
          pendingGets.delete(key);
        });
      pendingGets.set(key, load);
      statsValue.innerGets += 1;
      return load;
    },

    async put(key: string, value: string, ttlSeconds?: number): Promise<void> {
      const expirationTtl =
        ttlSeconds !== undefined && Number.isFinite(ttlSeconds) ? Math.max(60, Math.floor(ttlSeconds)) : undefined;
      values.set(key, value);
      dirty.set(key, { key, value, ...(expirationTtl !== undefined ? { expirationTtl } : {}) });
      if (dirty.size >= maxDirtyKeys) {
        await store.flush();
      } else {
        scheduleFlush();
      }
    },

    async increment(key: string, ttlSeconds = DEFAULT_COUNTER_TTL_SECONDS): Promise<number> {
      const result = incrementChain.then(async () => {
        const raw = await store.get(key);
        const next = (raw ? Number.parseInt(raw, 10) || 0 : 0) + 1;
        await store.put(key, String(next), ttlSeconds);
        return next;
      });
      incrementChain = result.then(
        () => undefined,
        () => undefined,
      );
      return result;
    },

    async deleteByPrefix(prefix: string): Promise<void> {
      for (const key of Array.from(values.keys())) {
        if (key.startsWith(prefix)) values.delete(key);
      }
      for (const key of Array.from(dirty.keys())) {
        if (key.startsWith(prefix)) dirty.delete(key);
      }
      await inner.deleteByPrefix(prefix);
    },

    async flush(): Promise<void> {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      const run = flushChain.then(async () => {
        if (dirty.size === 0) return;
        const snapshot = Array.from(dirty.entries());
        for (const [key] of snapshot) dirty.delete(key);

        const failed: Array<[string, BulkKvEntry]> = [];
        try {
          for (let offset = 0; offset < snapshot.length; offset += bulkChunkSize) {
            const batchEntries = snapshot.slice(offset, offset + bulkChunkSize).map(([, entry]) => entry);
            try {
              await writeBatch(batchEntries);
              statsValue.flushedEntries += batchEntries.length;
            } catch (err) {
              for (const entry of batchEntries) failed.push([entry.key, entry]);
              throw err;
            }
          }
        } catch (err) {
          for (const [key, entry] of failed) {
            if (!dirty.has(key)) dirty.set(key, entry);
          }
          scheduleFlush();
          throw err;
        }
      });
      flushChain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },

    stats(): SyncBatchCacheStats {
      return { ...statsValue };
    },
  };

  return store;
}
