export type UserTier = 'free' | 'pro';

export interface SessionUser {
  userId: string;
  email: string;
  displayName: string;
  tier: UserTier;
  exp: number;
}

export const SESSION_COOKIE_NAME = 'vp_session';
const DEFAULT_DEV_SECRET = 'value-prism-local-dev-session-secret';

/** True when the worker is running with `ENVIRONMENT=production` (deployed edge). */
export function isProductionEnvironment(env: { ENVIRONMENT?: string } | undefined): boolean {
  return env?.ENVIRONMENT === 'production';
}

/** Fail-closed guard error: production must never fall back to the local development secret. */
export class ProductionSecretError extends Error {
  constructor(
    message = 'SESSION_SECRET must be configured in production; refusing to use the local development fallback secret.',
  ) {
    super(message);
    this.name = 'ProductionSecretError';
  }
}

/**
 * Resolves the HMAC session secret. Outside production it falls back to the local dev secret
 * so `npm run dev` works without setup; in production a missing `SESSION_SECRET` throws
 * (fail-closed) instead of silently signing forgeable sessions.
 */
export function resolveSessionSecret(
  env: { SESSION_SECRET?: string; ENVIRONMENT?: string } | undefined,
): string {
  const secret = env?.SESSION_SECRET?.trim();
  if (secret) return secret;
  if (isProductionEnvironment(env)) {
    throw new ProductionSecretError();
  }
  return DEFAULT_DEV_SECRET;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function hmacSha256(payload: string, secret: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return new Uint8Array(sig);
}

export async function signSessionToken(
  user: Omit<SessionUser, 'exp'>,
  secret: string = DEFAULT_DEV_SECRET,
  ttlSeconds = 86400 * 7,
): Promise<string> {
  const payloadObj: SessionUser = {
    ...user,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encodedPayload = toBase64Url(new TextEncoder().encode(JSON.stringify(payloadObj)));
  const sigBytes = await hmacSha256(encodedPayload, secret || DEFAULT_DEV_SECRET);
  return `${encodedPayload}.${toBase64Url(sigBytes)}`;
}

export async function verifySessionToken(
  token: string | undefined,
  secret: string = DEFAULT_DEV_SECRET,
): Promise<SessionUser | null> {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  try {
    const expectedSig = await hmacSha256(encodedPayload, secret || DEFAULT_DEV_SECRET);
    const expectedEncodedSig = toBase64Url(expectedSig);
    if (encodedSig.length !== expectedEncodedSig.length) return null;

    let diff = 0;
    for (let i = 0; i < expectedEncodedSig.length; i += 1) {
      diff |= expectedEncodedSig.charCodeAt(i) ^ encodedSig.charCodeAt(i);
    }
    if (diff !== 0) return null;

    const json = new TextDecoder().decode(fromBase64Url(encodedPayload));
    const parsed = JSON.parse(json) as SessionUser;
    if (!parsed.userId || !parsed.tier || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Deterministic, collision-resistant user id derived from the normalized
 * email: `usr-<first 32 hex chars of SHA-256(email)>`.
 *
 * Replaces the previous `usr-${tier}-${email-with-non-alphanumerics-stripped[:16]}`
 * scheme, which (a) collided for distinct emails sharing a 16-char alnum prefix
 * (e.g. alexandre.1@gmail.com vs alexandre.2@gmail.com both became
 * `alexandre1gmailc`, letting one user's session act on the other's watchlist)
 * and (b) embedded the tier, so a free→pro upgrade silently forked the account
 * and orphaned its watchlist. Tier is intentionally NOT part of the id.
 *
 * Note: ids issued under the old scheme are not migrated; affected demo
 * accounts simply get a fresh row (and fresh watchlist) on next sign-in.
 */
export async function deriveUserId(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `usr-${hex.slice(0, 32)}`;
}

export function extractSessionCookie(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k === SESSION_COOKIE_NAME) {
      try {
        return decodeURIComponent(rest.join('='));
      } catch {
        continue;
      }
    }
  }
  return undefined;
}
