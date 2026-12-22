import type { Context } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearAccessJwksCache,
  normalizeTeamDomain,
  sanitizeSignInUrl,
  verifyCloudflareAccessJwt,
} from '@/worker/lib/accessJwt';
import type { Env } from '@/worker/env';
import { deriveUserId, extractSessionCookie, signSessionToken } from '@/worker/lib/auth';
import { getAuthenticatedUser } from '@/worker/lib/requestAuth';

function makeAuthContext(cookieHeader: string | undefined, env: Env = { ENVIRONMENT: 'development' }) {
  return {
    env,
    req: {
      header: (name: string) => (name.toLowerCase() === 'cookie' ? cookieHeader : undefined),
    },
  } as unknown as Context<{ Bindings: Env }>;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function createTestRsaKeypair(kid = 'test-kid-1') {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  const publicJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as JsonWebKey & { kid?: string };
  publicJwk.kid = kid;
  return { privateKey: pair.privateKey, publicJwk, kid };
}

async function signTestAccessJwt(
  privateKey: CryptoKey,
  header: Record<string, unknown>,
  payload: Record<string, unknown>,
): Promise<string> {
  const enc = new TextEncoder();
  const h = toBase64Url(enc.encode(JSON.stringify(header)));
  const p = toBase64Url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, enc.encode(`${h}.${p}`));
  return `${h}.${p}.${toBase64Url(new Uint8Array(sig))}`;
}

describe('deriveUserId (session account id)', () => {
  it('does not collide for emails sharing a long alphanumeric prefix', async () => {
    // Regression: the old scheme stripped non-alphanumerics and kept 16 chars —
    // both of these became `usr-free-alexandre1gmailc`, so either session could
    // act on the other's watchlist.
    const a = await deriveUserId('alexandre.1@gmail.com');
    const b = await deriveUserId('alexandre.2@gmail.com');
    expect(a).not.toBe(b);
  });

  it('is stable across case/whitespace variants of the same email', async () => {
    const a = await deriveUserId('Analyst@ValuePrism.App');
    const b = await deriveUserId('  analyst@valueprism.app ');
    expect(a).toBe(b);
  });

  it('produces the documented usr-<32 hex> format', async () => {
    const id = await deriveUserId('free.member@valueprism.app');
    expect(id).toMatch(/^usr-[0-9a-f]{32}$/);
  });

  it('is tier-independent so free→pro upgrades keep the same account', async () => {
    // The id derives ONLY from email (tier lives in the signed token / users
    // row), so a tier change can never fork the account or orphan its watchlist.
    const id = await deriveUserId('pro.analyst@valueprism.app');
    expect(id).toBe(await deriveUserId('pro.analyst@valueprism.app'));
    expect(id.startsWith('usr-f')).toBe(false); // not the old usr-<tier>-… shape
  });
});

describe('extractSessionCookie', () => {
  it('returns undefined when cookie header is absent or has no vp_session entry', () => {
    expect(extractSessionCookie(undefined)).toBeUndefined();
    expect(extractSessionCookie('')).toBeUndefined();
    expect(extractSessionCookie('theme=dark; locale=en')).toBeUndefined();
  });

  it('extracts and decodes a valid vp_session cookie', () => {
    expect(extractSessionCookie('foo=bar; vp_session=abc%2Edef%3D1; baz=qux')).toBe('abc.def=1');
  });

  it('returns undefined without throwing on malformed percent-encoded cookies', () => {
    expect(extractSessionCookie('vp_session=%ZZ')).toBeUndefined();
    expect(extractSessionCookie('vp_session=%E0%A4%A')).toBeUndefined();
  });

  it('skips a malformed vp_session entry and extracts a subsequent valid vp_session cookie', () => {
    expect(extractSessionCookie('vp_session=%ZZ; vp_session=valid.token')).toBe('valid.token');
    expect(extractSessionCookie('vp_session=%E0%A4%A; other=1; vp_session=ok%2Etok')).toBe('ok.tok');
  });
});

describe('getAuthenticatedUser', () => {
  it('returns null on malformed percent-encoded vp_session cookies without throwing', async () => {
    await expect(getAuthenticatedUser(makeAuthContext('vp_session=%ZZ'))).resolves.toBeNull();
    await expect(getAuthenticatedUser(makeAuthContext('vp_session=%E0%A4%A'))).resolves.toBeNull();
  });

  it('authenticates a valid vp_session cookie, including when preceded by a malformed sibling cookie', async () => {
    const token = await signSessionToken({
      userId: 'usr-0123456789abcdef0123456789abcdef',
      email: 'analyst@valueprism.app',
      displayName: 'Analyst',
      tier: 'free',
    });

    const direct = await getAuthenticatedUser(makeAuthContext(`vp_session=${encodeURIComponent(token)}`));
    expect(direct?.email).toBe('analyst@valueprism.app');

    const withMalformedPrefix = await getAuthenticatedUser(
      makeAuthContext(`vp_session=%ZZ; vp_session=${encodeURIComponent(token)}`),
    );
    expect(withMalformedPrefix?.email).toBe('analyst@valueprism.app');
  });

  it('rejects expired tokens, tampered signatures, and missing SESSION_SECRET in production', async () => {
    const expired = await signSessionToken(
      {
        userId: 'usr-0123456789abcdef0123456789abcdef',
        email: 'expired@valueprism.app',
        displayName: 'Expired',
        tier: 'free',
      },
      undefined,
      -60,
    );
    await expect(
      getAuthenticatedUser(makeAuthContext(`vp_session=${encodeURIComponent(expired)}`)),
    ).resolves.toBeNull();

    const valid = await signSessionToken({
      userId: 'usr-0123456789abcdef0123456789abcdef',
      email: 'valid@valueprism.app',
      displayName: 'Valid',
      tier: 'free',
    });
    const tampered = `${valid.slice(0, -1)}${valid.endsWith('a') ? 'b' : 'a'}`;
    await expect(
      getAuthenticatedUser(makeAuthContext(`vp_session=${encodeURIComponent(tampered)}`)),
    ).resolves.toBeNull();

    await expect(
      getAuthenticatedUser(
        makeAuthContext(`vp_session=${encodeURIComponent(valid)}`, { ENVIRONMENT: 'production' }),
      ),
    ).resolves.toBeNull();
  });

  it('rejects non-canonical base64url signature encodings with tampered trailing padding bits', async () => {
    vi.useFakeTimers();
    try {
      // Deterministic timestamp where HMAC-SHA256 base64url signature ends in 'Y' (0b011000);
      // changing 'Y' -> 'a' (0b011010) only flips an unused trailing padding bit and decodes
      // to identical raw bytes under permissive base64 decoding.
      vi.setSystemTime((1798515797 - 86400 * 7) * 1000);
      const valid = await signSessionToken({
        userId: 'usr-0123456789abcdef0123456789abcdef',
        email: 'valid@valueprism.app',
        displayName: 'Valid',
        tier: 'free',
      });
      expect(valid.endsWith('Y')).toBe(true);

      const tampered = `${valid.slice(0, -1)}a`;
      await expect(
        getAuthenticatedUser(makeAuthContext(`vp_session=${encodeURIComponent(tampered)}`)),
      ).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('verifyCloudflareAccessJwt (production identity assertion)', () => {
  const teamDomain = 'valueprism.cloudflareaccess.com';
  const aud = 'test-aud-tag-12345';
  const nowSec = Math.floor(Date.now() / 1000);

  beforeEach(() => {
    clearAccessJwksCache();
  });

  it('verifies a valid RS256 Cloudflare Access JWT and returns normalized email + displayName', async () => {
    const { privateKey, publicJwk, kid } = await createTestRsaKeypair('kid-valid');
    const jwt = await signTestAccessJwt(
      privateKey,
      { alg: 'RS256', kid, typ: 'JWT' },
      {
        iss: `https://${teamDomain}`,
        aud: [aud],
        exp: nowSec + 300,
        nbf: nowSec - 10,
        email: '  Lead@ValuePrism.App ',
        name: 'Lead Analyst',
      },
    );
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    const result = await verifyCloudflareAccessJwt(
      jwt,
      { CF_ACCESS_TEAM_DOMAIN: teamDomain, CF_ACCESS_AUD: aud },
      { fetchFn: mockFetch, nowSeconds: nowSec },
    );
    expect(result).toEqual({
      ok: true,
      identity: { email: 'lead@valueprism.app', displayName: 'Lead Analyst' },
    });
  });

  it('fails closed when assertion is missing or IdP is unconfigured', async () => {
    const missing = await verifyCloudflareAccessJwt(undefined, {
      CF_ACCESS_TEAM_DOMAIN: teamDomain,
      CF_ACCESS_AUD: aud,
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.status).toBe(401);
      expect(missing.code).toBe('IDENTITY_REQUIRED');
    }

    const unconfigured = await verifyCloudflareAccessJwt('a.b.c', {});
    expect(unconfigured.ok).toBe(false);
    if (!unconfigured.ok) {
      expect(unconfigured.status).toBe(503);
      expect(unconfigured.code).toBe('IDENTITY_PROVIDER_NOT_CONFIGURED');
    }
  });

  it('rejects expired, wrong-aud, wrong-iss, alg=none, and tampered JWTs', async () => {
    const { privateKey, publicJwk, kid } = await createTestRsaKeypair('kid-check');
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ keys: [publicJwk] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    const env = { CF_ACCESS_TEAM_DOMAIN: teamDomain, CF_ACCESS_AUD: aud };

    const expiredJwt = await signTestAccessJwt(
      privateKey,
      { alg: 'RS256', kid },
      { iss: `https://${teamDomain}`, aud: [aud], exp: nowSec - 5, email: 'u@example.com' },
    );
    expect((await verifyCloudflareAccessJwt(expiredJwt, env, { fetchFn: mockFetch, nowSeconds: nowSec })).ok).toBe(false);

    const wrongAudJwt = await signTestAccessJwt(
      privateKey,
      { alg: 'RS256', kid },
      { iss: `https://${teamDomain}`, aud: ['other-aud'], exp: nowSec + 300, email: 'u@example.com' },
    );
    expect((await verifyCloudflareAccessJwt(wrongAudJwt, env, { fetchFn: mockFetch, nowSeconds: nowSec })).ok).toBe(false);

    const wrongIssJwt = await signTestAccessJwt(
      privateKey,
      { alg: 'RS256', kid },
      { iss: 'https://evil.cloudflareaccess.com', aud: [aud], exp: nowSec + 300, email: 'u@example.com' },
    );
    expect((await verifyCloudflareAccessJwt(wrongIssJwt, env, { fetchFn: mockFetch, nowSeconds: nowSec })).ok).toBe(false);

    const validJwt = await signTestAccessJwt(
      privateKey,
      { alg: 'RS256', kid },
      { iss: `https://${teamDomain}`, aud: [aud], exp: nowSec + 300, email: 'u@example.com' },
    );
    const [h, , sig] = validJwt.split('.');
    const tamperedPayload = toBase64Url(
      new TextEncoder().encode(
        JSON.stringify({ iss: `https://${teamDomain}`, aud: [aud], exp: nowSec + 300, email: 'victim@example.com' }),
      ),
    );
    expect(
      (await verifyCloudflareAccessJwt(`${h}.${tamperedPayload}.${sig}`, env, { fetchFn: mockFetch, nowSeconds: nowSec }))
        .ok,
    ).toBe(false);

    const algNoneHeader = toBase64Url(new TextEncoder().encode(JSON.stringify({ alg: 'none', kid })));
    expect(
      (await verifyCloudflareAccessJwt(`${algNoneHeader}.${tamperedPayload}.sig`, env, { fetchFn: mockFetch, nowSeconds: nowSec }))
        .ok,
    ).toBe(false);
  });

  it('normalizes team domains safely and rejects unsafe sign-in URLs', () => {
    expect(normalizeTeamDomain('https://MyTeam.CloudflareAccess.com/')).toBe('myteam.cloudflareaccess.com');
    expect(normalizeTeamDomain('team.cloudflareaccess.com/evil')).toBeNull();
    expect(normalizeTeamDomain('http://team.cloudflareaccess.com')).toBeNull();

    expect(sanitizeSignInUrl('/cdn-cgi/access/login')).toBe('/cdn-cgi/access/login');
    expect(sanitizeSignInUrl('https://team.cloudflareaccess.com/login')).toBe('https://team.cloudflareaccess.com/login');
    expect(sanitizeSignInUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeSignInUrl('//evil.example.com/phish')).toBeNull();
    expect(sanitizeSignInUrl('http://insecure.example.com')).toBeNull();
  });
});