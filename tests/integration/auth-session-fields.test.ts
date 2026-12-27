import { describe, expect, it } from 'vitest';
import { createApp } from '@/worker/index';

describe('Demo session sign-in field requirements and auth rate limiting (Track A8)', () => {
  const app = createApp();

  it('rejects an empty body with 400 MISSING_SESSION_FIELDS and never mints a cookie', async () => {
    const res = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe('MISSING_SESSION_FIELDS');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('rejects a partial body (displayName only) without falling back to seeded identities', async () => {
    const res = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'No Email' }),
    });
    expect(res.status).toBe(400);
    expect(res.headers.get('set-cookie')).toBeNull();

    const emailOnly = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'only-email@valueprism.app' }),
    });
    expect(emailOnly.status).toBe(400);
    expect(emailOnly.headers.get('set-cookie')).toBeNull();
  });

  it('still signs in an explicit demo body outside production', async () => {
    const res = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'explicit@valueprism.app', displayName: 'Explicit', tier: 'free' }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain('vp_session=');
  });

  it('rate limits credential endpoints per edge client identifier', async () => {
    const headers = {
      'Content-Type': 'application/json',
      'cf-connecting-ip': '203.0.113.77',
    };
    // The rate-limit bucket check/increment is synchronous, so a concurrent burst
    // of limit+2 requests is deterministic and avoids serial JWT signing latency.
    const responses = await Promise.all(
      Array.from({ length: 32 }, (_, i) =>
        app.request('/api/auth/session', {
          method: 'POST',
          headers,
          body: JSON.stringify({ email: `rate-${i}@valueprism.app`, displayName: `Rate ${i}`, tier: 'free' }),
        }),
      ),
    );
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(30);
    expect(statuses.filter((s) => s === 429)).toHaveLength(2);
  });
});
