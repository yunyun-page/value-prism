/**
 * Central security-header policy, shared by two enforcement points:
 *  1. The Hono worker middleware in `src/worker/index.ts` — applies to worker-generated
 *     responses (`/api/*` and the 404 noindex rewrite for unknown SPA paths).
 *  2. `public/_headers` — applies to Workers Static Asset responses (the SPA document and
 *     hashed `/assets/*` bundles) fetched through the `ASSETS` binding. Cloudflare does NOT
 *     apply `_headers` to worker-generated responses, and the worker passes asset responses
 *     through unchanged, hence the dual enforcement.
 *
 * `tests/unit/static-audit.test.ts` asserts parity between this module and `public/_headers`
 * so the two can never silently drift apart.
 */

const BASE_SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/**
 * SHA-256 (base64) of the exact inline theme-bootstrap `<script>` text in `index.html`.
 * CSP `script-src` allows only this inline script in production; editing that script
 * requires regenerating this hash (the static audit test fails with the expected hash on drift).
 */
export const INLINE_THEME_SCRIPT_SHA256 = 'sha256-ZdfDsiqvUmg8zJyNixYBJKqPYdArT3biX++jX5vQNDg=';

/**
 * Origin of the yunyun.page service hub. It is referenced only by the dual-logo header
 * brand in `AppShell.tsx`: the tiny hub mark (`logo-mark.svg` on dark themes,
 * `favicon.svg` on light themes) loads as an `<img>` from this origin, so `img-src`
 * allows exactly this origin — no hub scripts, fetches, or sibling-subdomain
 * (`*.yunyun.page`) images. The only other third-party origins permitted by the
 * production CSP are the Cloudflare Web Analytics beacon origins (Track A4).
 */
export const YUNYUN_HUB_ORIGIN = 'https://yunyun.page';

export function buildContentSecurityPolicy(options: { production: boolean }): string {
  const scriptSrc = options.production
    ? `'self' '${INLINE_THEME_SCRIPT_SHA256}' https://static.cloudflareinsights.com`
    : // Vite dev server injects inline HMR/React-preamble scripts and a ws:// socket.
      "'self' 'unsafe-inline' 'unsafe-eval'";
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    // Same-origin service worker for the offline shell (Track C3); worker scripts never load cross-origin.
    "worker-src 'self'",
    // React inline style attributes need style-src-attr. The TradingView attribution logo
    // (layout.attributionLogo, required by the Lightweight Charts licence) injects a <style>
    // element at runtime, which style-src-elem governs, so style elements need 'unsafe-inline';
    // stylesheets stay scoped to 'self' and Google Fonts.
    "style-src-elem 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "style-src-attr 'unsafe-inline'",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: ${YUNYUN_HUB_ORIGIN}`,
    // Cloudflare Web Analytics beacon (Track A4): the remote script origin is allowlisted so
    // static.cloudflareinsights.com/beacon.min.js loads; its outbound telemetry connects to the
    // Cloudflare insights endpoints below. Verified against the live production document
    // (2026-12-26): no inline Web Analytics snippet is injected, and the only edge-injected
    // inline script is Cloudflare's per-request bot-management precursor
    // (`window.__CF$cv$params`), which is dynamic and therefore cannot be hashed — it stays
    // intentionally blocked by the strict CSP rather than weakening script-src.
    "connect-src 'self' https://static.cloudflareinsights.com https://cloudflareinsights.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function buildSecurityHeaders(options: { production: boolean }): Record<string, string> {
  return {
    ...BASE_SECURITY_HEADERS,
    // HSTS only in production: the deployed edge is HTTPS-only, while local dev runs over
    // plain HTTP where an HSTS header would be ignored at best and harmful at worst.
    ...(options.production
      ? { 'Strict-Transport-Security': 'max-age=15552000; includeSubDomains' }
      : {}),
    'Content-Security-Policy': buildContentSecurityPolicy({ production: options.production }),
  };
}
