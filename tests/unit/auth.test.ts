import type { Context } from 'hono';
import { describe, expect, it } from 'vitest';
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
});
