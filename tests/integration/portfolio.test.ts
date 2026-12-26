import { describe, expect, it } from 'vitest';
import { parsePortfolioCsv } from '@/shared/portfolioCsv';
import { createApp } from '@/worker/index';

describe('Portfolio CSV parser (Track B2)', () => {
  it('parses header CSVs, optional cost basis, quoted cells, and reports bad rows', () => {
    const res = parsePortfolioCsv(
      'ticker,shares,cost_basis\nSHEL,120,28.5\n"MU",10,\nbad ticker,5,\nMSFT,-2,1\n',
    );
    expect(res.rows).toEqual([
      { ticker: 'SHEL', shares: 120, costBasis: 28.5 },
      { ticker: 'MU', shares: 10 },
    ]);
    expect(res.errors).toHaveLength(2);
  });

  it('supports headerless rows and alias headers', () => {
    expect(parsePortfolioCsv('VTV,5,100').rows).toEqual([{ ticker: 'VTV', shares: 5, costBasis: 100 }]);
    const alias = parsePortfolioCsv('symbol,qty,avg_cost\nVTV,5,100');
    expect(alias.rows).toEqual([{ ticker: 'VTV', shares: 5, costBasis: 100 }]);
    expect(parsePortfolioCsv('').errors.length).toBeGreaterThan(0);
  });
});

describe('Portfolio Tracker API (Track B2)', () => {
  const app = createApp();

  it('returns an unauthenticated empty portfolio and requires auth for imports', async () => {
    const get = await app.request('/api/portfolio');
    expect(get.status).toBe(200);
    expect(await get.json()).toEqual({
      authenticated: false,
      positions: [],
      virtualAllocations: [],
      equityCurve: [],
    });
    const put = await app.request('/api/portfolio/positions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ positions: [] }),
    });
    expect(put.status).toBe(401);
  });

  it('imports CSV holdings, enriches them, and clears positions', async () => {
    const login = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'portfolio-user@valueprism.app', displayName: 'Portfolio User', tier: 'free' }),
    });
    expect(login.status).toBe(200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];

    const imported = await app.request('/api/portfolio/positions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ csv: 'ticker,shares,cost_basis\nSHEL,120,28.5\nZZZZ,5,1\n' }),
    });
    expect(imported.status).toBe(200);
    const body = (await imported.json()) as {
      saved: boolean;
      positions: Array<{ ticker: string; shares: number; etfMemberships: unknown[] }>;
      virtualAllocations: Array<{ ticker: string; weightPct: number }>;
      equityCurve: Array<{ date: string; valuePct: number }>;
      unrecognized: string[];
    };
    expect(body.saved).toBe(true);
    expect(body.positions.map((p) => p.ticker)).toEqual(['SHEL']);
    expect(body.positions[0].shares).toBe(120);
    expect(body.unrecognized).toEqual(['ZZZZ']);
    expect(body.virtualAllocations.length).toBeGreaterThan(0);
    expect(body.equityCurve.length).toBeGreaterThan(1);
    expect(body.equityCurve[0].valuePct).toBe(100);

    const fetched = await app.request('/api/portfolio', { headers: { cookie } });
    const fetchedBody = (await fetched.json()) as { positions: Array<{ ticker: string }> };
    expect(fetchedBody.positions.map((p) => p.ticker)).toEqual(['SHEL']);

    const badCsv = await app.request('/api/portfolio/positions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ csv: 'foo,bar,baz\nx,y,z' }),
    });
    expect(badCsv.status).toBe(400);

    const cleared = await app.request('/api/portfolio/positions', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ positions: [] }),
    });
    expect(cleared.status).toBe(200);
    const clearedBody = (await cleared.json()) as { positions: unknown[] };
    expect(clearedBody.positions).toEqual([]);
  });
});
