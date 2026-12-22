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

export const DEFAULT_L1_MAX_ENTRIES = 100;
export const DEFAULT_L1_MAX_TOTAL_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_L1_MAX_ENTRY_BYTES = 1 * 1024 * 1024; // 1 MB

export interface InMemoryCacheStoreOptions {
  maxEntries?: number;
  maxTotalBytes?: number;
  maxEntryBytes?: number;
}

interface InMemoryCacheEntry {
  value: string;
  bytes: number;
  expiresAt?: number;
}

const utf8Encoder = new TextEncoder();

export class InMemoryCacheStore implements CacheStore {
  private readonly store = new Map<string, InMemoryCacheEntry>();
  private readonly maxEntries: number;
  private readonly maxTotalBytes: number;
  private readonly maxEntryBytes: number;
  private totalBytes = 0;

  constructor(options: InMemoryCacheStoreOptions = {}) {
    this.maxEntries = options.maxEntries ?? DEFAULT_L1_MAX_ENTRIES;
    this.maxTotalBytes = options.maxTotalBytes ?? DEFAULT_L1_MAX_TOTAL_BYTES;
    this.maxEntryBytes = options.maxEntryBytes ?? DEFAULT_L1_MAX_ENTRY_BYTES;
  }

  get size(): number {
    return this.store.size;
  }

  get byteLength(): number {
    return this.totalBytes;
  }

  private deleteEntry(key: string): void {
    const existing = this.store.get(key);
    if (!existing) return;
    this.store.delete(key);
    this.totalBytes -= existing.bytes;
  }

  private sweepExpired(now: number): void {
    for (const [key, entry] of this.store.entries()) {
      if (entry.expiresAt !== undefined && now > entry.expiresAt) {
        this.store.delete(key);
        this.totalBytes -= entry.bytes;
      }
    }
  }

  async get(key: string): Promise<string | null> {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== undefined && Date.now() > entry.expiresAt) {
      this.deleteEntry(key);
      return null;
    }
    // Refresh LRU recency by moving the entry to the end of the Map.
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  async put(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const now = Date.now();
    this.sweepExpired(now);
    this.deleteEntry(key);

    const bytes = utf8Encoder.encode(value).byteLength;
    if (this.maxEntries <= 0 || this.maxTotalBytes <= 0 || bytes > this.maxEntryBytes || bytes > this.maxTotalBytes) {
      return;
    }

    while (this.store.size >= this.maxEntries || this.totalBytes + bytes > this.maxTotalBytes) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.deleteEntry(oldestKey);
    }

    this.store.set(key, {
      value,
      bytes,
      expiresAt: ttlSeconds ? now + ttlSeconds * 1000 : undefined,
    });
    this.totalBytes += bytes;
  }

  async increment(key: string, ttlSeconds?: number): Promise<number> {
    const raw = await this.get(key);
    const next = (raw ? Number.parseInt(raw, 10) || 0 : 0) + 1;
    await this.put(key, String(next), ttlSeconds);
    return next;
  }

  async deleteByPrefix(prefix: string): Promise<void> {
    for (const key of [...this.store.keys()]) {
      if (key.startsWith(prefix)) this.deleteEntry(key);
    }
  }

  clear(): void {
    this.store.clear();
    this.totalBytes = 0;
  }
}

export function createCacheStore(kv?: KVNamespace): CacheStore {
  return kv ? new KvCacheStore(kv) : new InMemoryCacheStore();
}
