export interface CacheStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, ttlSeconds?: number): Promise<void>;
  increment(key: string, ttlSeconds?: number): Promise<number>;
  /** Deletes every entry whose key starts with `prefix` (used to purge HTTP response caches). */
  deleteByPrefix(prefix: string): Promise<void>;
}

const KV_DELETE_FALLBACK_CONCURRENCY = 8;

type KvNamespaceWithBulkDelete = KVNamespace & {
  deleteBulk?: (keys: string[]) => Promise<void>;
};

async function deleteKeysWithConcurrencyLimit(
  kv: KVNamespace,
  keys: string[],
  maxConcurrency: number,
): Promise<void> {
  const workerCount = Math.min(maxConcurrency, keys.length);
  let nextIndex = 0;
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < keys.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      await kv.delete(keys[currentIndex]);
    }
  });
  await Promise.all(workers);
}

export class KvCacheStore implements CacheStore {
  constructor(private readonly kv: KVNamespace) {}

  async get(key: string): Promise<string | null> {
    return this.kv.get(key);
  }

  async put(key: string, value: string, ttlSeconds?: number): Promise<void> {
    await this.kv.put(key, value, ttlSeconds ? { expirationTtl: Math.max(60, ttlSeconds) } : undefined);
  }

  async increment(key: string, ttlSeconds = 86400 * 35): Promise<number> {
    const raw = await this.kv.get(key);
    const next = (raw ? Number.parseInt(raw, 10) || 0 : 0) + 1;
    await this.kv.put(key, String(next), { expirationTtl: Math.max(60, ttlSeconds) });
    return next;
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    const bulkKv = this.kv as KvNamespaceWithBulkDelete;
    const hasBulkDelete = typeof bulkKv.deleteBulk === 'function';
    let cursor: string | undefined;
    do {
      const page = await this.kv.list({ prefix, cursor });
      if (page.keys.length > 0) {
        const names = page.keys.map((k) => k.name);
        if (hasBulkDelete) {
          await bulkKv.deleteBulk!(names);
        } else {
          await deleteKeysWithConcurrencyLimit(this.kv, names, KV_DELETE_FALLBACK_CONCURRENCY);
        }
      }
      cursor = page.list_complete ? undefined : page.cursor;
    } while (cursor);
  }
}

export class InMemoryCacheStore implements CacheStore {
  private readonly store = new Map<string, { value: string; expiresAt?: number }>();

  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  async put(key: string, value: string, ttlSeconds?: number): Promise<void> {
    this.store.set(key, {
      value,
      expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : undefined,
    });
  }

  async increment(key: string, ttlSeconds?: number): Promise<number> {
    const raw = await this.get(key);
    const next = (raw ? Number.parseInt(raw, 10) || 0 : 0) + 1;
    await this.put(key, String(next), ttlSeconds);
    return next;
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    for (const key of [...this.store.keys()]) {
      if (key.startsWith(prefix)) this.store.delete(key);
    }
  }

  clear(): void {
    this.store.clear();
  }
}

export function createCacheStore(kv?: KVNamespace): CacheStore {
  return kv ? new KvCacheStore(kv) : new InMemoryCacheStore();
}
