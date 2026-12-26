import { Hono, type Context } from 'hono';
import { buildSecurityHeaders } from '@/shared/securityHeaders';
import { InMemoryCacheStore } from './lib/cache';
import { logStructured } from './lib/logger';
import { isProductionEnvironment, ProductionSecretError } from './lib/auth';
import type { Env } from './env';
import { createHttpCacheMiddleware } from './middleware/cache';
import { createCsrfProtectionMiddleware } from './middleware/csrf';
import { registerSystemRoutes } from './routes/system';
import { registerEtfRoutes } from './routes/etfs';
import { registerSecurityRoutes } from './routes/securities';
import { registerScreenerRoutes } from './routes/screener';
import { registerWireRoutes } from './routes/wire';
import { registerAccountRoutes } from './routes/account';
import { registerSyncRoutes } from './routes/sync';

export type { Env };

/** Applies the shared security-header policy to a response's header set. */
function applySecurityHeaders(c: Context<{ Bindings: Env }>, target?: Headers): void {
  const headers = buildSecurityHeaders({ production: isProductionEnvironment(c.env) });
  const destination = target ?? c.res.headers;
  for (const [name, value] of Object.entries(headers)) {
    destination.set(name, value);
  }
}

// Known client-side routes (keep in sync with src/client/App.tsx). The worker runs first for
// every path (`run_worker_first: ["/*"]`) so it can turn unknown SPA fallbacks into real 404s
// with `X-Robots-Tag: noindex` (Benchmark Track A2) instead of the 200 soft-404 the static
// assets SPA fallback would otherwise return.
const KNOWN_SPA_ROUTE_PATTERNS: RegExp[] = [
  /^\/$/,
  /^\/(?:screener|compare|etfs|wire|sync)\/?$/,
  /^\/stocks\/[^/]+\/?$/,
  /^\/etfs\/[^/]+\/?$/,
  /^\/index\.html$/,
];

export function isKnownSpaRoute(pathname: string): boolean {
  return KNOWN_SPA_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname));
}

function isUnknownSpaFallback(response: Response, pathname: string): boolean {
  if (isKnownSpaRoute(pathname) || response.status !== 200) return false;
  return (response.headers.get('content-type') ?? '').toLowerCase().includes('text/html');
}

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  // Security headers on worker-generated responses. Static asset responses are served by the
  // ASSETS binding and get the identical policy from public/_headers - both derive from
  // src/shared/securityHeaders.ts. The worker runs first for all paths (`/*`) to detect
  // unknown SPA fallbacks, then delegates non-API requests to ASSETS untouched.
  app.use('/api/*', async (c, next) => {
    await next();
    applySecurityHeaders(c);
  });

  // Stateless CSRF protection (Sec-Fetch-Site, Origin/Referer, and JSON Content-Type checks)
  // for all non-safe /api/* requests.
  app.use('/api/*', createCsrfProtectionMiddleware());

  // Multi-tier cache for public read endpoints (see middleware/cache.ts).
  const l1HttpCache = new InMemoryCacheStore();
  app.use('/api/*', createHttpCacheMiddleware(l1HttpCache));

  // JSON 404 for unknown API routes. Non-API paths are delegated to Workers Static Assets in
  // the default export below, where unknown SPA fallbacks are rewritten to 404 + noindex.
  app.notFound((c) => {
    const res = c.json({ error: 'Route not found', code: 'NOT_FOUND', path: c.req.path }, 404);
    applySecurityHeaders(c, res.headers);
    return res;
  });

  // Last-resort error boundary: never leak exception messages (they may embed provider errors,
  // secrets, or SQL) to clients; log a redacted structured event instead.
  app.onError((error, c) => {
    if (error instanceof ProductionSecretError) {
      const res = c.json({ error: error.message, code: 'SESSION_SECRET_REQUIRED' }, 503);
      applySecurityHeaders(c, res.headers);
      return res;
    }
    logStructured('error', 'api_unhandled_error', {
      method: c.req.method,
      path: c.req.path,
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
    const res = c.json({ error: 'Internal server error', code: 'INTERNAL_ERROR' }, 500);
    applySecurityHeaders(c, res.headers);
    return res;
  });

  // Domain route modules. Registration order is load-bearing where paths could shadow
  // (etfs static segments before /api/etfs/:ticker - enforced inside routes/etfs.ts).
  registerSystemRoutes(app);
  registerEtfRoutes(app);
  registerSecurityRoutes(app);
  registerScreenerRoutes(app);
  registerWireRoutes(app);
  registerAccountRoutes(app);
  registerSyncRoutes(app);

  return app;
}

const app = createApp();

// NOTE: no POST /api/jobs/* trigger endpoints exist. The daily pipeline runs in GitHub
// Actions (scripts/run-sync-direct.ts via sync-daily.yml / sync-ishares-csv.yml)
// and writes D1/KV directly from the runner, which avoids Worker free-tier
// subrequest/CPU limits and keeps provider secrets off this Worker entirely.
// Track C2: a lightweight scheduled heartbeat keeps a write-path aliveness signal on KV so
// operators can distinguish "Actions stalled" from "Worker edge down" without any trigger.
export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return app.fetch(request, env, ctx);
    }
    if (!env.ASSETS) {
      return new Response('Not found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' },
      });
    }
    const response = await env.ASSETS.fetch(request);
    if (!isUnknownSpaFallback(response, url.pathname)) {
      return response;
    }
    // Unknown non-API path: the asset layer answered with the SPA shell (index.html, HTTP 200).
    // Surface a real 404 status + noindex header so crawlers never index the soft-404 shell.
    const headers = new Headers(response.headers);
    headers.set('X-Robots-Tag', 'noindex');
    return new Response(response.body, { status: 404, statusText: 'Not Found', headers });
  },
  async scheduled(_controller: unknown, env: Env): Promise<void> {
    try {
      const kv = env.VALUE_PRISM_KV;
      if (kv) {
        await kv.put('sync:worker:heartbeat', new Date().toISOString(), { expirationTtl: 86400 });
      }
    } catch {
      // Best-effort aliveness beacon; never fail the scheduled tick.
    }
  },
};
