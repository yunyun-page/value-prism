import type { MiddlewareHandler } from 'hono';
import type { Env } from '../env';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const ALLOWED_FETCH_SITES = new Set(['same-origin', 'none']);

export interface CsrfProtectionOptions {
  /** Optional additional trusted origins beyond the incoming request URL origin. */
  allowedOrigins?: readonly string[];
}

/**
 * Returns true when a Content-Type header carries the `application/json` media type
 * (allowing optional parameters such as `; charset=utf-8`).
 */
export function isJsonContentType(contentType: string): boolean {
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase();
  return mediaType === 'application/json';
}

/**
 * Mutating endpoints that accept a JSON request body and therefore must reject
 * missing or non-JSON `Content-Type` headers with HTTP 415.
 */
export function requiresJsonBody(method: string, path: string): boolean {
  return method.toUpperCase() === 'POST' && (path === '/api/auth/session' || path === '/api/etfs/xray');
}

function parseOrigin(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.origin === 'null') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Stateless CSRF protection middleware for `/api/*` mutations.
 *
 * - Leaves safe read methods (`GET`, `HEAD`, `OPTIONS`) untouched.
 * - Blocks any non-safe request whose `Sec-Fetch-Site` is present and not `same-origin` or `none`
 *   (stopping both `cross-site` and `same-site` cross-origin subdomain attacks).
 * - Requires exact origin match against the incoming request URL origin (or configured
 *   `allowedOrigins`) when `Origin` is present, falling back to `Referer` origin when `Origin`
 *   is absent.
 * - Enforces `Content-Type: application/json` (allowing charset parameters) on JSON-body
 *   mutations and rejects non-JSON `Content-Type` headers (such as `text/plain` or
 *   `application/x-www-form-urlencoded`) on any mutation with HTTP 415.
 */
export function createCsrfProtectionMiddleware(
  options?: CsrfProtectionOptions,
): MiddlewareHandler<{ Bindings: Env }> {
  const configuredOrigins = new Set(options?.allowedOrigins ?? []);

  return async (c, next) => {
    const method = c.req.method.toUpperCase();
    if (SAFE_METHODS.has(method)) {
      await next();
      return;
    }

    const secFetchSite = c.req.header('sec-fetch-site');
    if (secFetchSite !== undefined) {
      const normalizedSite = secFetchSite.trim().toLowerCase();
      if (!ALLOWED_FETCH_SITES.has(normalizedSite)) {
        return c.json({ error: 'Cross-origin request blocked', code: 'CSRF_FORBIDDEN' }, 403);
      }
    }

    const requestOrigin = new URL(c.req.url).origin;
    const isAllowedOrigin = (candidate: string): boolean =>
      candidate === requestOrigin || configuredOrigins.has(candidate);

    const origin = c.req.header('origin');
    if (origin !== undefined) {
      if (!isAllowedOrigin(origin.trim())) {
        return c.json({ error: 'Cross-origin request blocked', code: 'CSRF_FORBIDDEN' }, 403);
      }
    } else {
      const referer = c.req.header('referer');
      if (referer !== undefined) {
        const refererOrigin = parseOrigin(referer.trim());
        if (!refererOrigin || !isAllowedOrigin(refererOrigin)) {
          return c.json({ error: 'Cross-origin request blocked', code: 'CSRF_FORBIDDEN' }, 403);
        }
      }
    }

    const contentType = c.req.header('content-type');
    if (requiresJsonBody(method, c.req.path)) {
      if (!contentType || !isJsonContentType(contentType)) {
        return c.json(
          { error: 'Content-Type must be application/json', code: 'UNSUPPORTED_MEDIA_TYPE' },
          415,
        );
      }
    } else if (contentType !== undefined && !isJsonContentType(contentType)) {
      return c.json(
        { error: 'Content-Type must be application/json', code: 'UNSUPPORTED_MEDIA_TYPE' },
        415,
      );
    }

    await next();
  };
}
