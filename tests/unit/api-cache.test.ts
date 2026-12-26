import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cachedFetchJson,
  invalidateApiCache,
  isAbortError,
  peekCachedJson,
} from '@/client/lib/apiCache';

interface DeferredFetch {
  url: string;
  signal: AbortSignal | undefined;
  resolveJson: (payload: unknown, ok?: boolean, status?: number) => void;
  reject: (err: unknown) => void;
}

function createAbortableFetchMock() {
  const calls: DeferredFetch[] = [];

  const mockFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const signal = init?.signal ?? undefined;

    return new Promise<Response>((resolve, reject) => {
      if (signal?.aborted) {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
        return;
      }

      const onAbort = () => {
        reject(new DOMException('The operation was aborted.', 'AbortError'));
      };
      signal?.addEventListener('abort', onAbort, { once: true });

      calls.push({
        url,
        signal,
        resolveJson: (payload: unknown, ok = true, status = 200) => {
          signal?.removeEventListener('abort', onAbort);
          resolve({
            ok,
            status,
            json: async () => payload,
          } as Response);
        },
        reject: (err: unknown) => {
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        },
      });
    });
  });

  vi.stubGlobal('fetch', mockFetch);
  return { mockFetch, calls };
}

describe('apiCache ref-counted abortable cachedFetchJson', () => {
  beforeEach(() => {
    invalidateApiCache();
  });

  afterEach(() => {
    invalidateApiCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('preserves backwards compatibility with cachedFetchJson(url) and cachedFetchJson(url, ttlMs)', async () => {
    const { mockFetch, calls } = createAbortableFetchMock();

    const p1 = cachedFetchJson<{ ok: boolean }>('/api/test-compat');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    calls[0].resolveJson({ ok: true });

    await expect(p1).resolves.toEqual({ ok: true });
    expect(peekCachedJson<{ ok: boolean }>('/api/test-compat')).toEqual({ ok: true });

    // Cached hit does not trigger another fetch
    const p2 = cachedFetchJson<{ ok: boolean }>('/api/test-compat', 5_000);
    await expect(p2).resolves.toEqual({ ok: true });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('rejects immediately with AbortError when passed a pre-aborted signal without calling fetch', async () => {
    const { mockFetch } = createAbortableFetchMock();
    const controller = new AbortController();
    controller.abort();

    await expect(
      cachedFetchJson('/api/pre-aborted', { signal: controller.signal }),
    ).rejects.toSatisfy((err: unknown) => isAbortError(err));

    expect(mockFetch).not.toHaveBeenCalled();
    expect(peekCachedJson('/api/pre-aborted')).toBeNull();
  });

  it('aborts the underlying fetch and skips responseCache when the sole subscriber aborts', async () => {
    const { calls } = createAbortableFetchMock();
    const controller = new AbortController();

    const promise = cachedFetchJson<{ value: number }>('/api/sole-abort', {
      signal: controller.signal,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].signal?.aborted).toBe(false);

    controller.abort();

    await expect(promise).rejects.toSatisfy((err: unknown) => isAbortError(err));
    expect(calls[0].signal?.aborted).toBe(true);
    expect(peekCachedJson('/api/sole-abort')).toBeNull();
  });

  it('keeps the underlying fetch alive for a second subscriber when the first subscriber aborts', async () => {
    const { mockFetch, calls } = createAbortableFetchMock();
    const c1 = new AbortController();
    const c2 = new AbortController();

    const p1 = cachedFetchJson<{ rows: string[] }>('/api/shared-url', { signal: c1.signal });
    const p2 = cachedFetchJson<{ rows: string[] }>('/api/shared-url', { signal: c2.signal });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(1);

    // First subscriber aborts -> only p1 rejects; underlying fetch stays active
    c1.abort();
    await expect(p1).rejects.toSatisfy((err: unknown) => isAbortError(err));
    expect(calls[0].signal?.aborted).toBe(false);

    // Underlying fetch completes -> second subscriber resolves and cache populates
    calls[0].resolveJson({ rows: ['AAPL'] });
    await expect(p2).resolves.toEqual({ rows: ['AAPL'] });
    expect(peekCachedJson<{ rows: string[] }>('/api/shared-url')).toEqual({ rows: ['AAPL'] });
  });

  it('keeps the underlying fetch alive for a signal-less subscriber (e.g. useApiResource) when an abortable subscriber aborts', async () => {
    const { mockFetch, calls } = createAbortableFetchMock();
    const c1 = new AbortController();

    const p1 = cachedFetchJson<{ id: number }>('/api/shared-resource', { signal: c1.signal });
    const p2 = cachedFetchJson<{ id: number }>('/api/shared-resource');

    expect(mockFetch).toHaveBeenCalledTimes(1);

    c1.abort();
    await expect(p1).rejects.toSatisfy((err: unknown) => isAbortError(err));
    expect(calls[0].signal?.aborted).toBe(false);

    calls[0].resolveJson({ id: 42 });
    await expect(p2).resolves.toEqual({ id: 42 });
  });

  it('aborts the underlying fetch once all concurrent subscribers abort and allows immediate re-fetch', async () => {
    const { mockFetch, calls } = createAbortableFetchMock();
    const c1 = new AbortController();
    const c2 = new AbortController();

    const p1 = cachedFetchJson<{ n: number }>('/api/all-abort', { signal: c1.signal });
    const p2 = cachedFetchJson<{ n: number }>('/api/all-abort', { signal: c2.signal });

    c1.abort();
    await expect(p1).rejects.toSatisfy((err: unknown) => isAbortError(err));
    expect(calls[0].signal?.aborted).toBe(false);

    c2.abort();
    await expect(p2).rejects.toSatisfy((err: unknown) => isAbortError(err));
    expect(calls[0].signal?.aborted).toBe(true);
    expect(peekCachedJson('/api/all-abort')).toBeNull();

    // Immediately requesting the same URL starts a fresh fetch unaffected by old cleanup
    const p3 = cachedFetchJson<{ n: number }>('/api/all-abort');
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(calls[1].signal?.aborted).toBe(false);

    calls[1].resolveJson({ n: 99 });
    await expect(p3).resolves.toEqual({ n: 99 });
    expect(peekCachedJson<{ n: number }>('/api/all-abort')).toEqual({ n: 99 });
  });

  it('does not populate responseCache if fetch resolves JSON after underlying signal was aborted', async () => {
    const resolveRef: { current: ((val: unknown) => void) | null } = { current: null };
    const mockFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: () =>
        new Promise((resolve) => {
          resolveRef.current = resolve;
        }),
    }) as unknown as Response);
    vi.stubGlobal('fetch', mockFetch);

    const controller = new AbortController();
    const p = cachedFetchJson('/api/late-json', { signal: controller.signal });

    // Let fetch resolve and enter res.json()
    await Promise.resolve();
    controller.abort();
    await expect(p).rejects.toSatisfy((err: unknown) => isAbortError(err));

    // Late JSON resolution must not pollute cache
    resolveRef.current?.({ stale: true });
    await Promise.resolve();
    await Promise.resolve();

    expect(peekCachedJson('/api/late-json')).toBeNull();
  });
});
