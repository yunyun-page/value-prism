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

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, InFlightEntry>();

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
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    responseCache.delete(url);
    return null;
  }
  return entry.value as T;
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
        if (responseCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = responseCache.keys().next().value;
          if (oldestKey !== undefined) {
            responseCache.delete(oldestKey);
          }
        }
        responseCache.set(url, { value: data, expiresAt: Date.now() + ttlMs });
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
    return;
  }
  for (const key of responseCache.keys()) {
    if (key.startsWith(prefix)) {
      responseCache.delete(key);
    }
  }
}
