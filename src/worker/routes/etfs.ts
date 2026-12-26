import { computePairwiseEtfOverlap, computePortfolioXRay } from '@/shared/analytics';
import { UNIVERSE_ATTRIBUTION_NOTICE, PUBLISHER_EXCLUSION_DISCLAIMER } from '@/shared/compliance';
import { buildPrimaryListingMap, buildPrimaryTickerMap } from '../lib/listings';
import { PortfolioXRayBodySchema } from '../schemas';
import { portsOf, type ApiApp } from './helpers';

// Registration order matters: static segments (/api/etfs/overlap, POST /api/etfs/xray)
// must be registered before the /api/etfs/:ticker param route so Hono does not shadow them.
export function registerEtfRoutes(app: ApiApp): void {
  app.get('/api/anchor-etfs', async (c) => {
    const { holdings } = portsOf(c);
    const etfs = await holdings.getAnchorEtfRibbon();
    return c.json({ etfs, universeNotice: UNIVERSE_ATTRIBUTION_NOTICE });
  });

  app.get('/api/etfs', async (c) => {
    const { holdings, securities } = portsOf(c);
    const [etfs, sectorBreakdownByEtfRaw, consensusSecurities, holdingsCounts, diffs] = await Promise.all([
      securities.getAnchorEtfs(),
      holdings.getEtfSectorBreakdown(),
      holdings.getConsensusSecurities(3),
      holdings.getEtfHoldingsCounts(),
      holdings.getRebalancingDiffs(),
    ]);

    const sectorBreakdownByEtf: Record<string, Array<{ sector: string; weightPct: number }>> = {};
    for (const etf of etfs) {
      sectorBreakdownByEtf[etf.ticker] = sectorBreakdownByEtfRaw[etf.ticker] ?? [];
    }

    const consensusIds = consensusSecurities.map((s) => s.id);
    const [consensusListings, consensusHoldingsRows] = await Promise.all([
      securities.getListingsForSecurities(consensusIds),
      holdings.getHoldingsForSecurities(consensusIds),
    ]);
    const primaryListingMap = buildPrimaryTickerMap(consensusListings);
    const holdingsBySecurity = new Map<string, Array<{ etfTicker: string; weightPct: number }>>();
    for (const h of consensusHoldingsRows) {
      const rows = holdingsBySecurity.get(h.securityId) ?? [];
      rows.push({ etfTicker: h.etfTicker, weightPct: h.weightPct });
      holdingsBySecurity.set(h.securityId, rows);
    }

    const consensusHoldings = consensusSecurities.map((s) => ({
      ...s,
      primaryTicker: primaryListingMap.get(s.id) ?? '',
      etfWeights: (holdingsBySecurity.get(s.id) ?? []).sort((a, b) => b.weightPct - a.weightPct),
    }));

    const etfsWithCounts = etfs.map((etf) => ({
      ...etf,
      indexedHoldingsCount: holdingsCounts[etf.ticker] ?? 0,
    }));

    return c.json({
      etfs: etfsWithCounts,
      sectorBreakdownByEtf,
      consensusHoldings,
      rebalancingDiffs: diffs,
      universeNotice: UNIVERSE_ATTRIBUTION_NOTICE,
    });
  });

  app.get('/api/etfs/overlap', async (c) => {
    const { holdings, securities } = portsOf(c);
    const [etfs, holdingWeights, overlapSecurities, listings] = await Promise.all([
      holdings.getAnchorEtfAnalytics(),
      holdings.getAllHoldingWeights(),
      holdings.getAllOverlapSecurities(),
      securities.getAllPrimaryListingRefs(),
    ]);
    const primaryTickerBySecId = buildPrimaryTickerMap(listings);
    const overlap = computePairwiseEtfOverlap(etfs, holdingWeights, overlapSecurities, primaryTickerBySecId);
    return c.json({
      ...overlap,
      universeNotice: UNIVERSE_ATTRIBUTION_NOTICE,
    });
  });

  app.post('/api/etfs/xray', async (c) => {
    const raw = await c.req.json().catch(() => ({}));
    const parsed = PortfolioXRayBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: 'Invalid Portfolio X-Ray allocations', issues: parsed.error.issues }, 400);
    }
    const positiveSum = parsed.data.allocations.reduce((acc, a) => acc + (a.weightPct > 0 ? a.weightPct : 0), 0);
    if (positiveSum <= 0) {
      return c.json({ error: 'At least one ETF must have a positive allocation weight' }, 400);
    }

    const requestedTickers = [
      ...new Set(
        parsed.data.allocations
          .filter((a) => a.weightPct > 0)
          .map((a) => a.ticker.trim().toUpperCase())
          .filter(Boolean),
      ),
    ];

    const { holdings, securities } = portsOf(c);
    const [etfs, holdingWeights, xraySecurities, listings] = await Promise.all([
      holdings.getAnchorEtfAnalytics(),
      holdings.getHoldingsWeightsForEtfs(requestedTickers),
      holdings.getXRaySecuritiesForEtfs(requestedTickers),
      securities.getPrimaryListingsForEtfs(requestedTickers),
    ]);
    const primaryTickerBySecId = buildPrimaryTickerMap(listings);
    const result = computePortfolioXRay(
      parsed.data.allocations,
      etfs,
      holdingWeights,
      xraySecurities,
      primaryTickerBySecId,
    );
    if (result.normalizedAllocations.length === 0) {
      return c.json({ error: 'No recognized Anchor ETF tickers in allocations' }, 400);
    }
    return c.json({
      ...result,
      compliance: {
        disclaimer: PUBLISHER_EXCLUSION_DISCLAIMER,
        universeNotice: UNIVERSE_ATTRIBUTION_NOTICE,
      },
    });
  });

  app.get('/api/etfs/:ticker', async (c) => {
    const ticker = c.req.param('ticker').trim().toUpperCase();
    const { securities, holdings, research } = portsOf(c);
    const etf = await securities.getAnchorEtfByTicker(ticker);
    if (!etf) {
      return c.json({ error: `Anchor ETF not found: ${ticker}` }, 404);
    }

    const [peerEtfs, holdingsRows, diffs] = await Promise.all([
      securities.getAnchorEtfs(),
      holdings.getHoldingsForEtf(ticker),
      holdings.getRebalancingDiffs(ticker),
    ]);
    const securityIds = [...new Set(holdingsRows.map((h) => h.securityId))];
    const [secRows, listings, thesisStatuses] = await Promise.all([
      securities.getSecuritiesByIds(securityIds),
      securities.getListingsForSecurities(securityIds),
      research.getThesisStatusMap(securityIds),
    ]);

    const secMap = new Map(secRows.map((s) => [s.id, s]));
    const primaryBySec = buildPrimaryListingMap(listings);

    // Repository returns this ETF's holdings pre-sorted by weight (descending).
    const etfHoldingsRaw = holdingsRows;

    const sectorTotals = new Map<string, number>();
    const countryTotals = new Map<string, { region: string; count: number; weight: number }>();
    let totalWeight = 0;

    const enrichedHoldings = etfHoldingsRaw
      .map((h) => {
        const sec = secMap.get(h.securityId);
        const primary = primaryBySec.get(h.securityId);
        if (!sec || !primary) return null;

        totalWeight += h.weightPct;
        sectorTotals.set(sec.gicsSector, (sectorTotals.get(sec.gicsSector) ?? 0) + h.weightPct);
        const cEntry = countryTotals.get(sec.countryCode) ?? { region: sec.region, count: 0, weight: 0 };
        cEntry.count += 1;
        cEntry.weight += h.weightPct;
        countryTotals.set(sec.countryCode, cEntry);

        return {
          ...sec,
          primaryListing: primary,
          thesisStatus: thesisStatuses.get(sec.id) ?? 'intact',
          weightPct: h.weightPct,
          marketValueUsdMillions: h.marketValueUsdMillions,
          sharesHeld: h.sharesHeld,
          asOfDate: h.asOfDate,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const sectorBreakdown = Array.from(sectorTotals.entries())
      .map(([sector, w]) => ({
        sector,
        weightPct: totalWeight > 0 ? Number(((w / totalWeight) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.weightPct - a.weightPct);

    const countryBreakdown = Array.from(countryTotals.entries())
      .map(([countryCode, info]) => ({
        countryCode,
        region: info.region,
        count: info.count,
        weightPct: totalWeight > 0 ? Number(((info.weight / totalWeight) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.weightPct - a.weightPct);

    const etfDiffs = diffs;

    return c.json({
      etf: { ...etf, indexedHoldingsCount: enrichedHoldings.length },
      sectorBreakdown,
      countryBreakdown,
      holdings: enrichedHoldings,
      rebalancingDiffs: etfDiffs,
      peerEtfs,
      universeNotice: UNIVERSE_ATTRIBUTION_NOTICE,
    });
  });
}
