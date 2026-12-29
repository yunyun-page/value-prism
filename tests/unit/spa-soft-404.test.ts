import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import worker, { isKnownSpaRoute, type Env } from '@/worker/index';

const SPA_HTML = '<!doctype html><html><body><div id="root"></div></body></html>';

function createAssetsEnv(): Env {
  const fetchAsset = async (input: RequestInfo | URL): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(input);
    const pathname = new URL(request.url).pathname;
    if (pathname === '/favicon.svg') {
      return new Response('<svg />', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } });
    }
    if (pathname === '/robots.txt') {
      return new Response('User-agent: *', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }
    // Workers Static Assets `single-page-application` fallback: HTML with HTTP 200 for any
    // non-asset path (including unknown routes).
    return new Response(SPA_HTML, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  };
  return {
    ASSETS: { fetch: fetchAsset } as unknown as Fetcher,
  };
}

const ctx = {
  waitUntil() {},
  passThroughOnException() {},
} as unknown as ExecutionContext;

describe('SPA soft-404 hardening (Track A2)', () => {
  it('recognizes every client route and rejects unknown paths', () => {
    for (const route of [
      '/',
      '/screener',
      '/compare',
      '/stocks/BBG000B9XRY4',
      '/etfs',
      '/etfs/IWVL',
      '/wire',
      '/sync',
      '/index.html',
    ]) {
      expect(isKnownSpaRoute(route), `${route} should be a known SPA route`).toBe(true);
    }
    for (const unknown of ['/does-not-exist', '/stocks', '/stocks/a/b', '/etfs/IWVL/extra', '/admin']) {
      expect(isKnownSpaRoute(unknown), `${unknown} should not be a known SPA route`).toBe(false);
    }
  });

  it('rewrites unknown SPA fallbacks to HTTP 404 with X-Robots-Tag noindex', async () => {
    const res = await worker.fetch(new Request('https://valueprism.yunyun.page/does-not-exist'), createAssetsEnv(), ctx);
    expect(res.status).toBe(404);
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(res.headers.get('Content-Type')).toContain('text/html');
    expect(await res.text()).toContain('<div id="root"></div>');
  });

  it('keeps known SPA routes and static assets untouched', async () => {
    for (const route of ['/', '/screener', '/compare', '/stocks/BBG000B9XRY4', '/etfs', '/etfs/IWVL', '/wire', '/sync']) {
      const res = await worker.fetch(new Request(`https://valueprism.yunyun.page${route}`), createAssetsEnv(), ctx);
      expect(res.status, route).toBe(200);
      expect(res.headers.get('X-Robots-Tag'), route).toBeNull();
    }
    const favicon = await worker.fetch(new Request('https://valueprism.yunyun.page/favicon.svg'), createAssetsEnv(), ctx);
    expect(favicon.status).toBe(200);
    expect(favicon.headers.get('X-Robots-Tag')).toBeNull();
    expect(favicon.headers.get('Content-Type')).toContain('image/svg+xml');

    const robots = await worker.fetch(new Request('https://valueprism.yunyun.page/robots.txt'), createAssetsEnv(), ctx);
    expect(robots.status).toBe(200);
    expect(robots.headers.get('X-Robots-Tag')).toBeNull();
  });

  it('keeps /api/* on the Hono JSON 404 path', async () => {
    const res = await worker.fetch(new Request('https://valueprism.yunyun.page/api/not-a-route'), createAssetsEnv(), ctx);
    expect(res.status).toBe(404);
    expect(res.headers.get('Content-Type')).toContain('application/json');
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('NOT_FOUND');
  });

  it('routes every path through the worker first so unknown routes cannot bypass the 404 rewrite', () => {
    const config = fs.readFileSync(path.resolve(process.cwd(), 'cloudflare.config.ts'), 'utf8');
    expect(config).toMatch(/runWorkerFirst:\s*\[\s*"\/\*"/);
    // The Worker delegates non-API requests to `env.ASSETS`; without the explicit
    // assets binding it is undefined and every non-API path would 404.
    expect(config).toMatch(/ASSETS:\s*bindings\.assets\(\)/);
  });
});
