import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    storage: {
      get length() {
        return map.size;
      },
      key: (index: number) => [...map.keys()][index] ?? null,
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
      clear: () => map.clear(),
    } as unknown as Storage,
  };
}

describe('apiCache localStorage persistence (Track C3)', () => {
  let memory: ReturnType<typeof createMemoryStorage>;

  beforeEach(() => {
    vi.resetModules();
    memory = createMemoryStorage();
    vi.stubGlobal('localStorage', memory.storage);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('persists successful cached GET payloads and hydrates them after a reload without refetching', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ value: 42 }),
    }) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    const firstLoad = await import('@/client/lib/apiCache');
    await expect(firstLoad.cachedFetchJson<{ value: number }>('/api/persisted')).resolves.toEqual({
      value: 42,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(memory.map.has('vp-api-cache:/api/persisted')).toBe(true);

    // Simulate a full page reload: fresh module instance, same localStorage.
    vi.resetModules();
    const reloaded = await import('@/client/lib/apiCache');
    expect(reloaded.peekCachedJson<{ value: number }>('/api/persisted')).toEqual({ value: 42 });
    await expect(reloaded.cachedFetchJson<{ value: number }>('/api/persisted')).resolves.toEqual({
      value: 42,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ignores expired persisted entries and drops them from storage', async () => {
    memory.map.set(
      'vp-api-cache:/api/stale',
      JSON.stringify({ value: { stale: true }, expiresAt: Date.now() - 1_000 }),
    );
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ fresh: true }),
    }) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    const cache = await import('@/client/lib/apiCache');
    expect(cache.peekCachedJson('/api/stale')).toBeNull();
    expect(memory.map.has('vp-api-cache:/api/stale')).toBe(false);
    await expect(cache.cachedFetchJson('/api/stale')).resolves.toEqual({ fresh: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('invalidates matching persisted entries by prefix and clears all entries without a prefix', async () => {
    memory.map.set('vp-api-cache:/api/a', JSON.stringify({ value: { a: 1 }, expiresAt: Date.now() + 60_000 }));
    memory.map.set('vp-api-cache:/api/b', JSON.stringify({ value: { b: 2 }, expiresAt: Date.now() + 60_000 }));
    memory.map.set('vp-api-cache-index', JSON.stringify(['/api/a', '/api/b']));

    const cache = await import('@/client/lib/apiCache');
    cache.invalidateApiCache('/api/a');
    expect(memory.map.has('vp-api-cache:/api/a')).toBe(false);
    expect(memory.map.has('vp-api-cache:/api/b')).toBe(true);
    expect(JSON.parse(memory.map.get('vp-api-cache-index') ?? '[]')).toEqual(['/api/b']);

    cache.invalidateApiCache();
    expect(memory.map.has('vp-api-cache:/api/b')).toBe(false);
    expect(memory.map.has('vp-api-cache-index')).toBe(false);
  });

  it('evicts the oldest persisted entries beyond the configured cap', async () => {
    let call = 0;
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ n: (call += 1) }),
    }) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    const cache = await import('@/client/lib/apiCache');
    for (let i = 0; i < 45; i += 1) {
      await cache.cachedFetchJson(`/api/item-${i}`, { ttlMs: 60_000 });
    }
    const persistedKeys = [...memory.map.keys()].filter((k) => k.startsWith('vp-api-cache:/api/item-'));
    expect(persistedKeys).toHaveLength(40);
    expect(memory.map.has('vp-api-cache:/api/item-0')).toBe(false);
    expect(memory.map.has('vp-api-cache:/api/item-44')).toBe(true);
  });

  it('silently degrades when localStorage writes throw (quota exceeded)', async () => {
    const throwingStorage = {
      get length() {
        return 0;
      },
      key: () => null,
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
      clear: () => {},
    } as unknown as Storage;
    vi.stubGlobal('localStorage', throwingStorage);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true }),
    }) as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    const cache = await import('@/client/lib/apiCache');
    await expect(cache.cachedFetchJson('/api/quota')).resolves.toEqual({ ok: true });
    expect(cache.peekCachedJson('/api/quota')).toEqual({ ok: true });
  });
});
