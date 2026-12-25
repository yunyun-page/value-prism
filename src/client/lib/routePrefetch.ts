import { cachedFetchJson } from './apiCache';

export const PULSE_API_PATH = '/api/pulse';

/**
 * Starts the public `/api/pulse` read during client boot when landing on `/`.
 * Reuses `cachedFetchJson` in-flight deduplication and 60s TTL cache so
 * `usePulse` / `useApiResource('/api/pulse')` joins the startup request
 * without issuing a duplicate fetch. Errors are silenced here so they never
 * trigger unhandled rejections and instead surface through `usePulse` and
 * `ErrorState`.
 */
export function prefetchInitialRoute(pathname: string): void {
  if (pathname === '/') {
    void cachedFetchJson(PULSE_API_PATH).catch(() => {});
  }
}
