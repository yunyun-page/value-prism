import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import type { Env } from '@/worker/env';
import {
  createCsrfProtectionMiddleware,
  isJsonContentType,
  requiresJsonBody,
} from '@/worker/middleware/csrf';

describe('CSRF middleware helpers', () => {
  it('accepts application/json with or without charset parameters', () => {
    expect(isJsonContentType('application/json')).toBe(true);
    expect(isJsonContentType('application/json; charset=utf-8')).toBe(true);
    expect(isJsonContentType('Application/JSON; Charset=UTF-8')).toBe(true);
    expect(isJsonContentType('text/plain')).toBe(false);
    expect(isJsonContentType('text/plain; charset=utf-8')).toBe(false);
    expect(isJsonContentType('application/x-www-form-urlencoded')).toBe(false);
    expect(isJsonContentType('multipart/form-data; boundary=abc')).toBe(false);
    expect(isJsonContentType('')).toBe(false);
  });

  it('marks JSON-body mutation routes as requiring application/json', () => {
    expect(requiresJsonBody('POST', '/api/auth/session')).toBe(true);
    expect(requiresJsonBody('post', '/api/etfs/xray')).toBe(true);
    expect(requiresJsonBody('DELETE', '/api/auth/session')).toBe(false);
    expect(requiresJsonBody('POST', '/api/watchlist/BBG001S5V8V9')).toBe(false);
    expect(requiresJsonBody('DELETE', '/api/watchlist/BBG001S5V8V9')).toBe(false);
  });
});

describe('createCsrfProtectionMiddleware', () => {
  const buildTestApp = (allowedOrigins?: string[]) => {
    const app = new Hono<{ Bindings: Env }>();
    app.use('/api/*', createCsrfProtectionMiddleware(allowedOrigins ? { allowedOrigins } : undefined));
    app.get('/api/ping', (c) => c.json({ ok: true }));
    app.on('HEAD', '/api/ping', (c) => c.body(null, 200));
    app.options('/api/ping', (c) => c.body(null, 204));
    app.put('/api/resource', (c) => c.json({ updated: true }));
    app.patch('/api/resource', (c) => c.json({ patched: true }));
    app.post('/api/auth/session', (c) => c.json({ ok: true }));
    return app;
  };

  it('allows GET, HEAD, and OPTIONS even with cross-site fetch metadata headers', async () => {
    const app = buildTestApp();
    for (const method of ['GET', 'HEAD', 'OPTIONS'] as const) {
      const res = await app.fetch(
        new Request('https://valueprism.yunyun.page/api/ping', {
          method,
          headers: {
            Origin: 'https://cross-site.example',
            'Sec-Fetch-Site': 'cross-site',
          },
        }),
      );
      expect(res.status, method).toBeLessThan(400);
    }
  });

  it('blocks PUT and PATCH requests with cross-site or same-site Sec-Fetch-Site', async () => {
    const app = buildTestApp();
    for (const method of ['PUT', 'PATCH'] as const) {
      for (const site of ['cross-site', 'same-site', 'unexpected']) {
        const res = await app.fetch(
          new Request('https://valueprism.yunyun.page/api/resource', {
            method,
            headers: {
              'Sec-Fetch-Site': site,
              Origin: 'https://valueprism.yunyun.page',
              'Content-Type': 'application/json',
            },
          }),
        );
        expect(res.status, `${method} ${site}`).toBe(403);
      }
    }
  });

  it('allows Sec-Fetch-Site: none with matching Origin', async () => {
    const app = buildTestApp();
    const res = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/resource', {
        method: 'PUT',
        headers: {
          'Sec-Fetch-Site': 'none',
          Origin: 'https://valueprism.yunyun.page',
          'Content-Type': 'application/json',
        },
      }),
    );
    expect(res.status).toBe(200);
  });

  it('rejects Origin: null, empty Origin, and malformed Referer when Origin is absent', async () => {
    const app = buildTestApp();

    const nullOrigin = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/resource', {
        method: 'PUT',
        headers: { Origin: 'null' },
      }),
    );
    expect(nullOrigin.status).toBe(403);

    const emptyOrigin = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/resource', {
        method: 'PUT',
        headers: { Origin: '' },
      }),
    );
    expect(emptyOrigin.status).toBe(403);

    const badReferer = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/resource', {
        method: 'PUT',
        headers: { Referer: 'not-a-valid-url' },
      }),
    );
    expect(badReferer.status).toBe(403);

    const crossReferer = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/resource', {
        method: 'PUT',
        headers: { Referer: 'https://sibling.yunyun.page/app' },
      }),
    );
    expect(crossReferer.status).toBe(403);

    const sameReferer = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/resource', {
        method: 'PUT',
        headers: { Referer: 'https://valueprism.yunyun.page/screener' },
      }),
    );
    expect(sameReferer.status).toBe(200);
  });

  it('supports optional configured allowedOrigins', async () => {
    const app = buildTestApp(['https://trusted.yunyun.page']);
    const allowed = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/resource', {
        method: 'PATCH',
        headers: { Origin: 'https://trusted.yunyun.page' },
      }),
    );
    expect(allowed.status).toBe(200);

    const denied = await app.fetch(
      new Request('https://valueprism.yunyun.page/api/resource', {
        method: 'PATCH',
        headers: { Origin: 'https://untrusted.yunyun.page' },
      }),
    );
    expect(denied.status).toBe(403);
  });
});
