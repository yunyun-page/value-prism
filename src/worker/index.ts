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

export function createApp() {
  const app = new Hono<{ Bindings: Env }>();

  // Security headers on worker-generated responses. Static asset responses (SPA document,
  // /assets/*) never reach the worker (`run_worker_first: ["/api/*"]`) and get the identical
  // policy from public/_headers - both derive from src/shared/securityHeaders.ts.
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

  // JSON 404 for unknown API routes (the worker only ever sees /api/*; SPA fallback is handled
  // by Workers Static Assets). Keeps error responses machine-readable for clients and monitors.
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
  fetch: app.fetch,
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
