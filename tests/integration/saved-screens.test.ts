import { describe, expect, it } from 'vitest';
import { createApp } from '@/worker/index';

const sampleFilters = {
  countries: ['JP'],
  regions: [],
  sectors: [],
  etfs: ['IWVL'],
  styles: [],
  minFScore: 7,
  minOverlap: 0,
  maxFwdPe: '11',
  maxPb: '',
  minFcfYield: '',
  minShareholderYield: '',
  thesisStatus: '',
  currency: 'NATIVE',
  sortBy: 'marketCapUsdBillions',
  sortDir: 'desc',
  q: '',
};

describe('Saved screener screens (Track B6)', () => {
  const app = createApp();

  it('returns an unauthenticated empty list and rejects unauthenticated saves', async () => {
    const list = await app.request('/api/screener/screens');
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ authenticated: false, screens: [] });

    const put = await app.request('/api/screener/screens', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ screens: [] }),
    });
    expect(put.status).toBe(401);
  });

  it('saves, lists, replaces and bounds screens per signed-in user', async () => {
    const login = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'screen-user@valueprism.app', displayName: 'Screen User', tier: 'free' }),
    });
    expect(login.status).toBe(200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];

    const screen = {
      id: 'screen-1',
      name: 'Japan Deep Value',
      slug: 'countries=JP&etfs=IWVL&minFScore=7&maxFwdPe=11',
      filters: sampleFilters,
      createdAt: '2026-12-26T00:00:00.000Z',
    };

    const saved = await app.request('/api/screener/screens', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ screens: [screen] }),
    });
    expect(saved.status).toBe(200);
    const savedBody = (await saved.json()) as { saved: boolean; screens: Array<{ id: string; name: string }> };
    expect(savedBody.saved).toBe(true);
    expect(savedBody.screens).toHaveLength(1);
    expect(savedBody.screens[0].name).toBe('Japan Deep Value');

    const list = await app.request('/api/screener/screens', { headers: { cookie } });
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as { authenticated: boolean; screens: Array<{ id: string }> };
    expect(listBody.authenticated).toBe(true);
    expect(listBody.screens.map((s) => s.id)).toEqual(['screen-1']);

    const bad = await app.request('/api/screener/screens', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ screens: [{ ...screen, name: '' }] }),
    });
    expect(bad.status).toBe(400);

    const tooMany = Array.from({ length: 21 }, (_, idx) => ({ ...screen, id: `screen-${idx}`, name: `Screen ${idx}` }));
    const capped = await app.request('/api/screener/screens', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ screens: tooMany }),
    });
    expect(capped.status).toBe(400);

    const cleared = await app.request('/api/screener/screens', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ screens: [] }),
    });
    expect(cleared.status).toBe(200);
    const clearedBody = (await cleared.json()) as { screens: unknown[] };
    expect(clearedBody.screens).toEqual([]);
  });
});
