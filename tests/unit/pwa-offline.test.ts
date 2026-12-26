import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy } from '@/shared/securityHeaders';

const root = process.cwd();

describe('PWA manifest and offline shell (Tracks B7/C3)', () => {
  it('ships a valid manifest linked from index.html with 192/512 icons', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.resolve(root, 'public/manifest.webmanifest'), 'utf8'),
    ) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      icons: Array<{ src: string; sizes: string; type: string }>;
    };
    expect(manifest.short_name).toBe('Value Prism');
    expect(manifest.start_url).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((icon) => icon.sizes === '192x192' && icon.type === 'image/png')).toBe(true);
    expect(manifest.icons.some((icon) => icon.sizes === '512x512' && icon.type === 'image/png')).toBe(true);
    for (const icon of manifest.icons) {
      expect(fs.existsSync(path.resolve(root, 'public', icon.src.replace(/^\//, ''))), icon.src).toBe(true);
    }

    const html = fs.readFileSync(path.resolve(root, 'index.html'), 'utf8');
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain('apple-touch-icon');
  });

  it('ships a same-origin service worker with shell precache, navigation fallback, and immutable asset caching', () => {
    const sw = fs.readFileSync(path.resolve(root, 'public/sw.js'), 'utf8');
    expect(sw).toContain("const SHELL_CACHE = 'vp-shell-v1'");
    expect(sw).toContain("request.mode === 'navigate'");
    expect(sw).toContain("cache.match('/index.html')");
    expect(sw).toContain("url.pathname.startsWith('/assets/')");
    expect(sw).toContain("url.pathname.startsWith('/api/')");
    expect(sw).toContain('self.skipWaiting()');
    expect(sw).toContain('self.clients.claim()');

    const main = fs.readFileSync(path.resolve(root, 'src/client/main.tsx'), 'utf8');
    expect(main).toContain("navigator.serviceWorker.register('/sw.js')");
    expect(main).toContain('import.meta.env.PROD');

    const headers = fs.readFileSync(path.resolve(root, 'public/_headers'), 'utf8');
    expect(headers).toContain('/sw.js\n  Cache-Control: no-cache');
    expect(headers).toContain('Service-Worker-Allowed: /');
    expect(headers).toContain('/manifest.webmanifest');
  });

  it('allows same-origin service workers in the shared CSP in both dev and production', () => {
    expect(buildContentSecurityPolicy({ production: true })).toContain("worker-src 'self'");
    expect(buildContentSecurityPolicy({ production: false })).toContain("worker-src 'self'");
    const headers = fs.readFileSync(path.resolve(root, 'public/_headers'), 'utf8');
    expect(headers).toContain("worker-src 'self'");
  });
});
