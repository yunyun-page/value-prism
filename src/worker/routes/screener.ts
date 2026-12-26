import type { RegionGroup, ThesisStatus, ValueStyleTag } from '@/shared/types';
import { fetchEcbFxRates } from '../services/fx/frankfurter';
import { getAuthenticatedUser } from '../lib/requestAuth';
import { parseCsvFilterTokens, ScreenerParamsSchema } from '../schemas';
import { cacheOf, portsOf, type ApiApp } from './helpers';

function parseUniqueFilterList(
  raw: string | undefined,
  normalize?: (value: string) => string,
): string[] | undefined {
  if (!raw) return undefined;
  const tokens = parseCsvFilterTokens(raw);
  const unique = Array.from(new Set(normalize ? tokens.map(normalize) : tokens));
  return unique.length > 0 ? unique : undefined;
}

export function registerScreenerRoutes(app: ApiApp): void {
  app.get('/api/screener', async (c) => {
    const parsed = ScreenerParamsSchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'Invalid screener query parameters', issues: parsed.error.issues }, 400);
    }
    const p = parsed.data;
    const { users, securities } = portsOf(c);
    const cache = cacheOf(c);
    const fx = await fetchEcbFxRates(cache);

    let watchlistFigis: string[] | undefined;
    if (p.watchlistOnly) {
      const user = await getAuthenticatedUser(c);
      watchlistFigis = user ? await users.getWatchlistFigis(user.userId) : [];
    }

    const { rows: pagedRows, totalCount } = await securities.queryScreenerSql(
      {
        countries: parseUniqueFilterList(p.countries, (s) => s.toUpperCase()),
        sectors: parseUniqueFilterList(p.sectors),
        regions: parseUniqueFilterList(p.regions) as RegionGroup[] | undefined,
        etfs: parseUniqueFilterList(p.etfs, (s) => s.toUpperCase()),
        styles: parseUniqueFilterList(p.styles) as ValueStyleTag[] | undefined,
        minOverlap: p.minOverlap,
        minFScore: p.minFScore,
        maxFwdPe: p.maxFwdPe,
        maxPb: p.maxPb,
        minFcfYield: p.minFcfYield,
        minShareholderYield: p.minShareholderYield,
        thesisStatus: p.thesisStatus as ThesisStatus | undefined,
        currency: p.currency,
        sortBy: p.sortBy,
        sortDir: p.sortDir,
        q: p.q,
        watchlistOnly: p.watchlistOnly,
        watchlistFigis,
        limit: p.limit,
        offset: p.offset,
      },
      fx.rates,
    );

    return c.json({
      count: pagedRows.length,
      totalCount,
      limit: p.limit,
      offset: p.offset,
      currency: p.currency,
      fx,
      rows: pagedRows,
    });
  });
}
