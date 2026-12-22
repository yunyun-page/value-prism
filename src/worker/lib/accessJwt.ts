import type { Env } from '../env';

export const CF_ACCESS_JWT_HEADER = 'cf-access-jwt-assertion';

export interface VerifiedIdentity {
  email: string;
  displayName?: string;
}

export type AccessJwtVerificationResult =
  | { ok: true; identity: VerifiedIdentity }
  | {
      ok: false;
      status: 401 | 503;
      code: 'IDENTITY_REQUIRED' | 'IDENTITY_PROVIDER_NOT_CONFIGURED' | 'INVALID_IDENTITY_ASSERTION';
      error: string;
    };

interface JwtHeader {
  alg?: string;
  kid?: string;
  typ?: string;
}

interface AccessJwtPayload {
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
  email?: string;
  name?: string;
}

interface AccessCertsResponse {
  keys?: Array<JsonWebKey & { kid?: string; alg?: string; kty?: string }>;
}

interface CachedJwks {
  keysByKid: Map<string, JsonWebKey>;
  fetchedAtMs: number;
}

const JWKS_CACHE_TTL_MS = 5 * 60 * 1000;
const CLOCK_SKEW_SECONDS = 60;
const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

const jwksCache = new Map<string, CachedJwks>();

/** Clears the in-memory JWKS cache (useful in tests). */
export function clearAccessJwksCache(): void {
  jwksCache.clear();
}

function decodeBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/** Normalizes a Cloudflare Access team domain to a bare lowercase hostname, rejecting paths/schemes/SSRF inputs. */
export function normalizeTeamDomain(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^https:\/\//i, '').replace(/\/+$/, '');
  if (!trimmed || !VALID_DOMAIN_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/** Validates an optional login redirect URL so only safe same-origin paths or https:// URLs are exposed. */
export function sanitizeSignInUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchJwksForDomain(
  teamDomain: string,
  forceRefresh: boolean,
  fetchFn: typeof fetch = fetch,
): Promise<Map<string, JsonWebKey> | null> {
  const now = Date.now();
  const cached = jwksCache.get(teamDomain);
  if (!forceRefresh && cached && now - cached.fetchedAtMs < JWKS_CACHE_TTL_MS) {
    return cached.keysByKid;
  }

  let res: Response;
  try {
    res = await fetchFn(`https://${teamDomain}/cdn-cgi/access/certs`, {
      headers: { Accept: 'application/json' },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  let body: AccessCertsResponse;
  try {
    body = (await res.json()) as AccessCertsResponse;
  } catch {
    return null;
  }
  if (!Array.isArray(body.keys)) return null;

  const keysByKid = new Map<string, JsonWebKey>();
  for (const key of body.keys) {
    if (key && typeof key.kid === 'string' && key.kid.length > 0 && key.kty === 'RSA') {
      keysByKid.set(key.kid, key);
    }
  }
  jwksCache.set(teamDomain, { keysByKid, fetchedAtMs: now });
  return keysByKid;
}

/**
 * Cryptographically verifies a Cloudflare Access `Cf-Access-Jwt-Assertion` RS256 JWT
 * against the configured team JWKS (`CF_ACCESS_TEAM_DOMAIN`) and audience (`CF_ACCESS_AUD`).
 *
 * Fail-closed: missing assertion, unconfigured IdP, malformed JWT, wrong issuer/audience,
 * expired token, unknown key, or invalid signature all return `{ ok: false, ... }`.
 */
export async function verifyCloudflareAccessJwt(
  assertion: string | undefined,
  env: Pick<Env, 'CF_ACCESS_TEAM_DOMAIN' | 'CF_ACCESS_AUD'> | undefined,
  options?: { fetchFn?: typeof fetch; nowSeconds?: number },
): Promise<AccessJwtVerificationResult> {
  const token = assertion?.trim();
  if (!token) {
    return {
      ok: false,
      status: 401,
      code: 'IDENTITY_REQUIRED',
      error: 'Verified identity assertion is required to create a session in production.',
    };
  }

  const teamDomain = normalizeTeamDomain(env?.CF_ACCESS_TEAM_DOMAIN);
  const expectedAud = env?.CF_ACCESS_AUD?.trim();
  if (!teamDomain || !expectedAud) {
    return {
      ok: false,
      status: 503,
      code: 'IDENTITY_PROVIDER_NOT_CONFIGURED',
      error: 'Production identity provider (CF_ACCESS_TEAM_DOMAIN / CF_ACCESS_AUD) is not configured.',
    };
  }

  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Malformed identity assertion.',
    };
  }

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  let header: JwtHeader;
  let payload: AccessJwtPayload;
  let signatureBytes: Uint8Array;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedHeader))) as JwtHeader;
    payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedPayload))) as AccessJwtPayload;
    signatureBytes = decodeBase64Url(encodedSig);
  } catch {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Unable to decode identity assertion.',
    };
  }

  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Unsupported identity assertion algorithm or missing key id.',
    };
  }

  const expectedIssuer = `https://${teamDomain}`;
  if (typeof payload.iss !== 'string' || payload.iss.replace(/\/+$/, '') !== expectedIssuer) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Identity assertion issuer mismatch.',
    };
  }

  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === 'string'
      ? [payload.aud]
      : [];
  if (!audList.includes(expectedAud)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Identity assertion audience mismatch.',
    };
  }

  const nowSeconds = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSeconds) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Identity assertion has expired.',
    };
  }
  if (
    payload.nbf !== undefined &&
    (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf > nowSeconds + CLOCK_SKEW_SECONDS)
  ) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Identity assertion is not yet valid.',
    };
  }

  const rawEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!rawEmail || !SIMPLE_EMAIL_RE.test(rawEmail)) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Identity assertion does not contain a verified email claim.',
    };
  }

  const fetchFn = options?.fetchFn ?? fetch;
  let keys = await fetchJwksForDomain(teamDomain, false, fetchFn);
  let jwk = keys?.get(header.kid);
  if (!jwk) {
    keys = await fetchJwksForDomain(teamDomain, true, fetchFn);
    jwk = keys?.get(header.kid);
  }
  if (!jwk) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Identity assertion signing key not recognized.',
    };
  }

  let valid: boolean;
  try {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    const signingInput = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`);
    valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signatureBytes as BufferSource,
      signingInput,
    );
  } catch {
    valid = false;
  }

  if (!valid) {
    return {
      ok: false,
      status: 401,
      code: 'INVALID_IDENTITY_ASSERTION',
      error: 'Identity assertion signature verification failed.',
    };
  }

  const displayName =
    typeof payload.name === 'string' && payload.name.trim().length > 0
      ? payload.name.trim().slice(0, 60)
      : undefined;

  return {
    ok: true,
    identity: {
      email: rawEmail,
      displayName,
    },
  };
}
