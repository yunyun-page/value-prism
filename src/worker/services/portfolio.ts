import type { ParsedPortfolioRow } from '@/shared/portfolioCsv';
import type {
  PortfolioPosition,
  PortfolioResponse,
  PortfolioXRayAllocation,
  StoredPortfolioPosition,
} from '@/shared/types';
import { buildPrimaryListingMap } from '../lib/listings';
import type { RepositoryPorts } from '../db/repositories';

export interface EnrichedPortfolio {
  positions: PortfolioPosition[];
  virtualAllocations: PortfolioXRayAllocation[];
  equityCurve: PortfolioResponse['equityCurve'];
}

/**
 * Track B2: enriches stored holdings with security metadata, anchor ETF memberships,
 * a virtual look-through ETF allocation (position value distributed by each ETF's
 * holding weight), and a 12-month equity curve.
 */
export async function buildPortfolioResponse(
  ports: Pick<RepositoryPorts, 'securities' | 'holdings' | 'users'>,
  rows: StoredPortfolioPosition[],
): Promise<EnrichedPortfolio> {
  if (rows.length === 0) {
    return { positions: [], virtualAllocations: [], equityCurve: [] };
  }
  const securityIds = Array.from(new Set(rows.map((r) => r.securityId)));
  const [securities, listings, holdings, equityCurve] = await Promise.all([
    ports.securities.getSecuritiesByIds(securityIds),
    ports.securities.getListingsForSecurities(securityIds),
    ports.holdings.getHoldingsForSecurities(securityIds),
    ports.users.getPortfolioEquityCurve(rows.map((r) => ({ securityId: r.securityId, shares: r.shares }))),
  ]);
  const secById = new Map(securities.map((s) => [s.id, s]));
  const primaryBySec = buildPrimaryListingMap(listings);
  const holdingsBySec = new Map<string, Array<{ etfTicker: string; weightPct: number }>>();
  for (const h of holdings) {
    const list = holdingsBySec.get(h.securityId) ?? [];
    list.push({ etfTicker: h.etfTicker, weightPct: h.weightPct });
    holdingsBySec.set(h.securityId, list);
  }

  const positions: PortfolioPosition[] = rows.map((row) => {
    const sec = secById.get(row.securityId);
    return {
      ...row,
      securityName: sec?.name ?? row.ticker,
      countryCode: sec?.countryCode ?? '',
      etfMemberships: (holdingsBySec.get(row.securityId) ?? []).sort((a, b) => b.weightPct - a.weightPct),
    };
  });

  const scores = new Map<string, number>();
  for (const pos of positions) {
    const listing = primaryBySec.get(pos.securityId);
    const price = listing && listing.lastPrice > 0 ? listing.lastPrice : 1;
    const value = pos.shares * price;
    for (const membership of pos.etfMemberships) {
      scores.set(
        membership.etfTicker,
        (scores.get(membership.etfTicker) ?? 0) + value * membership.weightPct,
      );
    }
  }
  const total = Array.from(scores.values()).reduce((acc, value) => acc + value, 0);
  const virtualAllocations: PortfolioXRayAllocation[] =
    total > 0
      ? Array.from(scores.entries())
          .map(([ticker, score]) => ({
            ticker,
            weightPct: Math.round((score / total) * 10000) / 100,
          }))
          .filter((allocation) => allocation.weightPct > 0)
          .sort((a, b) => b.weightPct - a.weightPct)
      : [];

  return { positions, virtualAllocations, equityCurve };
}

export interface ResolvedPortfolioRows {
  resolved: Array<Omit<StoredPortfolioPosition, 'id' | 'createdAt'>>;
  unrecognized: string[];
}

/**
 * Resolves imported tickers to allowlisted universe securities by primary listing
 * ticker, merging duplicate rows by ShareClass FIGI.
 */
export async function resolvePortfolioRows(
  ports: Pick<RepositoryPorts, 'securities'>,
  rows: ParsedPortfolioRow[],
): Promise<ResolvedPortfolioRows> {
  const listingRefs = await ports.securities.getAllPrimaryListingRefs();
  const tickerToSec = new Map<string, string>();
  for (const ref of listingRefs) {
    const ticker = ref.localTicker.toUpperCase();
    if (ref.isPrimary || !tickerToSec.has(ticker)) {
      tickerToSec.set(ticker, ref.securityId);
    }
  }
  const candidateIds = Array.from(
    new Set(
      rows
        .map((row) => tickerToSec.get(row.ticker))
        .filter((value): value is string => Boolean(value)),
    ),
  );
  const securities = await ports.securities.getSecuritiesByIdentifiers(candidateIds);
  const secById = new Map(securities.map((s) => [s.id, s]));

  const byFigi = new Map<string, Omit<StoredPortfolioPosition, 'id' | 'createdAt'>>();
  const unrecognized: string[] = [];
  for (const row of rows) {
    const secId = tickerToSec.get(row.ticker);
    const sec = secId ? secById.get(secId) : undefined;
    if (!sec) {
      unrecognized.push(row.ticker);
      continue;
    }
    const existing = byFigi.get(sec.shareClassFigi);
    if (existing) {
      existing.shares += row.shares;
      if (row.costBasis !== undefined) existing.costBasis = row.costBasis;
    } else {
      byFigi.set(sec.shareClassFigi, {
        securityId: sec.id,
        shareClassFigi: sec.shareClassFigi,
        ticker: row.ticker,
        shares: row.shares,
        ...(row.costBasis !== undefined ? { costBasis: row.costBasis } : {}),
      });
    }
  }
  return { resolved: Array.from(byFigi.values()), unrecognized: Array.from(new Set(unrecognized)) };
}
