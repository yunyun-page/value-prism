import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cachedFetchJson, invalidateApiCache, peekCachedJson } from '@/client/lib/apiCache';
import { PULSE_API_PATH, prefetchInitialRoute } from '@/client/lib/routePrefetch';

describe('routePrefetch', () => {
  beforeEach(() => {
    invalidateApiCache();
  });

  afterEach(() => {
    invalidateApiCache();
    vi.unstubAllGlobals();
  });

  it('prefetches /api/pulse once on "/" and deduplicates with subsequent cachedFetchJson calls', async () => {
    let resolveFetch!: (value: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    prefetchInitialRoute('/');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      PULSE_API_PATH,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    // Simulates usePulse() -> useApiResource('/api/pulse') joining the in-flight request
    const joinedPromise = cachedFetchJson<{ ok: boolean }>(PULSE_API_PATH);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(joinedPromise).resolves.toEqual({ ok: true });
    expect(peekCachedJson<{ ok: boolean }>(PULSE_API_PATH)).toEqual({ ok: true });

    // Subsequent read hits the 60s TTL cache without issuing another network request
    await expect(cachedFetchJson<{ ok: boolean }>(PULSE_API_PATH)).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    '/screener',
    '/compare',
    '/etfs',
    '/etfs/IWVL',
    '/stocks/BBG000B9XRY4',
    '/wire',
    '/sync',
    '/unknown',
  ])('does not prefetch /api/pulse on non-landing route %s', (pathname) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    prefetchInitialRoute(pathname);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('swallows unhandled rejection on startup prefetch error while surfacing failure to joined caller', async () => {
    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      let rejectFetch!: (reason?: unknown) => void;
      const fetchMock = vi.fn(
        () =>
          new Promise<Response>((_resolve, reject) => {
            rejectFetch = reject;
          }),
      );
      vi.stubGlobal('fetch', fetchMock);

      prefetchInitialRoute('/');
      const joinedPromise = cachedFetchJson(PULSE_API_PATH);

      rejectFetch(new Error('network down'));

      await expect(joinedPromise).rejects.toThrow('network down');
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandledRejections).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('allows a clean retry if the startup prefetch rejected before mount', async () => {
    const unhandledRejections: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);

    try {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('Upstream error', { status: 503 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ recovered: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        );
      vi.stubGlobal('fetch', fetchMock);

      prefetchInitialRoute('/');
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(unhandledRejections).toHaveLength(0);
      expect(peekCachedJson(PULSE_API_PATH)).toBeNull();

      await expect(cachedFetchJson<{ recovered: boolean }>(PULSE_API_PATH)).resolves.toEqual({
        recovered: true,
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('statically imports PulsePage in App.tsx while keeping all 7 secondary routes lazy', () => {
    const appSource = fs.readFileSync(
      path.resolve(import.meta.dirname, '../../src/client/App.tsx'),
      'utf8',
    );
    const mainSource = fs.readFileSync(
      path.resolve(import.meta.dirname, '../../src/client/main.tsx'),
      'utf8',
    );

    expect(appSource).toMatch(/import\s*\{\s*PulsePage\s*\}\s*from\s*['"]\.\/features\/pulse\/PulsePage['"]/);
    expect(appSource).not.toMatch(/const\s+PulsePage\s*=\s*lazy\(/);
    expect(appSource).not.toMatch(/import\(['"]\.\/features\/pulse\/PulsePage['"]\)/);

    for (const page of [
      'ScreenerPage',
      'ComparePage',
      'StockWorkbenchPage',
      'EtfsPage',
      'EtfDetailPage',
      'WirePage',
      'SyncStatusPage',
    ]) {
      expect(appSource).toMatch(new RegExp(`const\\s+${page}\\s*=\\s*lazy\\(`));
    }

    const prefetchIdx = mainSource.indexOf('prefetchInitialRoute(window.location.pathname)');
    const createRootIdx = mainSource.indexOf('createRoot(');
    expect(prefetchIdx).toBeGreaterThan(-1);
    expect(createRootIdx).toBeGreaterThan(prefetchIdx);
  });
});
