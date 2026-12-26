interface CacheEntry {
  value: unknown;
  expiresAt: number;
}

interface InFlightEntry {
  promise: Promise<unknown>;
  controller: AbortController;
  subscribers: number;
}

export interface CachedFetchOptions {
  ttlMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 100;

/**
 * Track C3: localStorage persistence for cached GET payloads so a reload or
 * offline visit can still render the last known public data. Memory remains the
 * hot tier; persistence is best-effort and silently degrades when storage is
 * unavailable, full, or contains malformed JSON.
 */
const PERSIST_PREFIX = 'vp-api-cache:';
const PERSIST_INDEX_KEY = 'vp-api-cache-index';
const PERSIST_MAX_ENTRIES = 40;
const PERSIST_MAX_ENTRY_CHARS = 100_000;

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, InFlightEntry>();

function getPersistentStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readPersistIndex(storage: Storage): string[] {
  try {
    const raw = storage.getItem(PERSIST_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function writePersistIndex(storage: Storage, urls: string[]): void {
  try {
    storage.setItem(PERSIST_INDEX_KEY, JSON.stringify(urls.slice(0, PERSIST_MAX_ENTRIES)));
  } catch {
    // ignore quota errors
  }
}

function removePersisted(storage: Storage, url: string): void {
  try {
    storage.removeItem(PERSIST_PREFIX + url);
  } catch {
    // ignore storage errors
  }
}

function persistEntry(url: string, entry: CacheEntry): void {
  const storage = getPersistentStorage();
  if (!storage) return;
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length > PERSIST_MAX_ENTRY_CHARS) return;
    storage.setItem(PERSIST_PREFIX + url, serialized);
    const index = readPersistIndex(storage).filter((item) => item !== url);
    index.unshift(url);
    for (const evicted of index.slice(PERSIST_MAX_ENTRIES)) {
      removePersisted(storage, evicted);
    }
    writePersistIndex(storage, index.slice(0, PERSIST_MAX_ENTRIES));
  } catch {
    // Quota exceeded or storage blocked — drop persistence for this entry.
  }
}

function readPersistedEntry(url: string): CacheEntry | null {
  const storage = getPersistentStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(PERSIST_PREFIX + url);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CacheEntry> | null;
    if (
      !parsed ||
      typeof parsed.expiresAt !== 'number' ||
      typeof parsed.value !== 'object' ||
      parsed.value === null
    ) {
      removePersisted(storage, url);
      return null;
    }
    if (Date.now() >= parsed.expiresAt) {
      removePersisted(storage, url);
      return null;
    }
    return { value: parsed.value, expiresAt: parsed.expiresAt };
  } catch {
    removePersisted(storage, url);
    return null;
  }
}

function rememberInMemory(url: string, entry: CacheEntry): void {
  if (responseCache.size >= MAX_CACHE_ENTRIES && !responseCache.has(url)) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) {
      responseCache.delete(oldestKey);
    }
  }
  responseCache.set(url, entry);
}

function createAbortError(reason?: unknown): Error {
  if (isAbortError(reason)) {
    return reason as Error;
  }
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

export function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'AbortError'
  );
}

export function peekCachedJson<T>(url: string): T | null {
  const entry = responseCache.get(url);
  if (entry) {
    if (Date.now() >= entry.expiresAt) {
      responseCache.delete(url);
    } else {
      return entry.value as T;
    }
  }
  const persisted = readPersistedEntry(url);
  if (!persisted) return null;
  rememberInMemory(url, persisted);
  return persisted.value as T;
}

export function cachedFetchJson<T>(
  url: string,
  ttlMsOrOptions: number | CachedFetchOptions = DEFAULT_TTL_MS,
  signalArg?: AbortSignal,
): Promise<T> {
  const ttlMs =
    typeof ttlMsOrOptions === 'number'
      ? ttlMsOrOptions
      : (ttlMsOrOptions.ttlMs ?? DEFAULT_TTL_MS);
  const signal =
    typeof ttlMsOrOptions === 'number'
      ? signalArg
      : (ttlMsOrOptions.signal ?? signalArg);

  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal.reason));
  }

  const cached = peekCachedJson<T>(url);
  if (cached !== null) {
    return Promise.resolve(cached);
  }

  let entry = inFlightRequests.get(url);
  if (!entry) {
    const controller = new AbortController();
    const created: InFlightEntry = {
      promise: Promise.resolve(undefined),
      controller,
      subscribers: 0,
    };
    created.promise = fetch(url, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} for ${url}`);
        }
        const data = (await res.json()) as T;
        if (controller.signal.aborted) {
          throw createAbortError(controller.signal.reason);
        }
        const nextEntry: CacheEntry = { value: data, expiresAt: Date.now() + ttlMs };
        rememberInMemory(url, nextEntry);
        persistEntry(url, nextEntry);
        return data;
      })
      .finally(() => {
        if (inFlightRequests.get(url) === created) {
          inFlightRequests.delete(url);
        }
      });

    inFlightRequests.set(url, created);
    entry = created;
  }

  const activeEntry = entry;
  activeEntry.subscribers += 1;

  return new Promise<T>((resolve, reject) => {
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      activeEntry.subscribers -= 1;
      if (activeEntry.subscribers <= 0) {
        if (inFlightRequests.get(url) === activeEntry) {
          inFlightRequests.delete(url);
        }
        activeEntry.controller.abort();
      }
      reject(createAbortError(signal?.reason));
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    activeEntry.promise.then(
      (data) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        activeEntry.subscribers -= 1;
        resolve(data as T);
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        activeEntry.subscribers -= 1;
        reject(err);
      },
    );
  });
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    responseCache.clear();
  } else {
    for (const key of responseCache.keys()) {
      if (key.startsWith(prefix)) {
        responseCache.delete(key);
      }
    }
  }

  const storage = getPersistentStorage();
  if (!storage) return;
  try {
    if (!prefix) {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(PERSIST_PREFIX)) keys.push(key);
      }
      for (const key of keys) storage.removeItem(key);
      storage.removeItem(PERSIST_INDEX_KEY);
      return;
    }
    const index = readPersistIndex(storage);
    const remaining: string[] = [];
    for (const url of index) {
      if (url.startsWith(prefix)) {
        removePersisted(storage, url);
      } else {
        remaining.push(url);
      }
    }
    writePersistIndex(storage, remaining);
  } catch {
    // ignore storage errors
  }
}
