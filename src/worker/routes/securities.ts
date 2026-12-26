import { computeFactorPercentiles, medianOfPositive } from '@/shared/analytics';
import { PUBLISHER_EXCLUSION_DISCLAIMER } from '@/shared/compliance';
import { fetchEcbFxRates } from '../services/fx/frankfurter';
import { buildPrimaryListingMap } from '../lib/listings';
import { BarsParamsSchema, CompareParamsSchema, SearchParamsSchema } from '../schemas';
import { cacheOf, portsOf, type ApiApp } from './helpers';

export function registerSecurityRoutes(app: ApiApp): void {
  app.get('/api/compare', async (c) => {
    const parsed = CompareParamsSchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'Invalid compare query parameters', issues: parsed.error.issues }, 400);
    }
    const figis = Array.from(
      new Set(
        parsed.data.figis
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    if (figis.length < 2 || figis.length > 4) {
      return c.json({ error: 'Provide between 2 and 4 unique security FIGIs to compare' }, 400);
    }

    const { securities } = portsOf(c);
    const items = await securities.getCompareBundle(figis, parsed.data.range);
    if (items.length !== figis.length || items.length < 2) {
      return c.json({ error: 'One or more requested developed-market securities were not found' }, 404);
    }
    return c.json({
      range: parsed.data.range,
      items,
      compliance: {
        disclaimer: PUBLISHER_EXCLUSION_DISCLAIMER,
      },
    });
  });

  app.get('/api/search', async (c) => {
    const parsed = SearchParamsSchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'Invalid search parameters', issues: parsed.error.issues }, 400);
    }
    const { securities } = portsOf(c);
    const [hits, etfs] = await Promise.all([
      securities.searchSecurities(parsed.data.q, parsed.data.limit),
      securities.getAnchorEtfs(),
    ]);
    const needle = parsed.data.q.trim().toLowerCase();
    const etfHits = (
      needle
        ? etfs.filter((e) =>
            `${e.ticker} ${e.name} ${e.issuer} ${e.indexName} ${e.regionScope}`.toLowerCase().includes(needle),
          )
        : etfs.slice(0, 3)
    ).map((e) => ({
      ticker: e.ticker,
      name: e.name,
      issuer: e.issuer,
      strategyType: e.strategyType,
      weightedPe: e.weightedPe,
    }));

    return c.json({
      query: parsed.data.q,
      count: hits.length,
      engine: c.env?.DB ? 'd1-fts5' : 'in-memory',
      hits,
      etfHits,
    });
  });

  app.get('/api/stocks/:figi', async (c) => {
    const figi = c.req.param('figi');
    const { securities: securitiesPort, holdings, research, news, filings } = portsOf(c);
    const cache = cacheOf(c);
    const security = await securitiesPort.getSecurityByIdentifier(figi);
    if (!security) {
      return c.json({ error: `Security not found in developed value universe: ${figi}` }, 404);
    }

    const [secListings, secHoldings, valueTrapReport, secNews, secFilings, fx, sectorSecurities] =
      await Promise.all([
        securitiesPort.getListingsForSecurity(security.id),
        holdings.getHoldingsForSecurity(security.id),
        research.getValueTrapReport(security.id),
        news.getNewsClusters(security.id),
        filings.getFilings(security.id),
        fetchEcbFxRates(cache),
        securitiesPort.getSecuritiesBySector(security.gicsSector),
      ]);
    const securities = [...sectorSecurities].sort(
      (a, b) => b.marketCapUsdBillions - a.marketCapUsdBillions,
    );
    // Percentile fallback sample is only needed when the sector cohort is too small.
    const allUniverse = securities.length >= 4 ? securities : await securitiesPort.getAllSecurities();
    const peerIds = securities.map((p) => p.id);
    const [listings, thesisStatuses] = await Promise.all([
      securitiesPort.getListingsForSecurities(peerIds),
      research.getThesisStatusMap(peerIds),
    ]);

    const primaryBySec = buildPrimaryListingMap(listings);

    const sectorPeers = securities.map((p) => {
      const primary = primaryBySec.get(p.id);
      return {
        ...p,
        primaryTicker: primary?.localTicker ?? '',
        primaryMic: primary?.mic ?? '',
        thesisStatus: thesisStatuses.get(p.id) ?? 'intact',
      };
    });

    const sectorMedians = {
      fwdPe: medianOfPositive(sectorPeers.map((p) => p.fwdPe)),
      pbRatio: medianOfPositive(sectorPeers.map((p) => p.pbRatio)),
      evToCfo: medianOfPositive(sectorPeers.map((p) => p.evToCfo)),
      fcfYieldPct: medianOfPositive(sectorPeers.map((p) => p.fcfYieldPct)),
      shareholderYieldPct: medianOfPositive(sectorPeers.map((p) => p.shareholderYieldPct)),
    };

    const factorPercentiles = computeFactorPercentiles(security, securities, allUniverse);

    return c.json({
      security,
      listings: secListings,
      etfHoldings: secHoldings,
      valueTrapReport,
      sectorMedians,
      factorPercentiles,
      peers: sectorPeers,
      news: secNews,
      filings: secFilings,
      fx,
    });
  });

  app.get('/api/stocks/:figi/bars', async (c) => {
    const figi = c.req.param('figi');
    const parsed = BarsParamsSchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'Invalid bars query parameters', issues: parsed.error.issues }, 400);
    }
    const { securities } = portsOf(c);
    const result = await securities.getBarsAndMarkers(
      figi,
      parsed.data.listingId,
      parsed.data.range,
      parsed.data.benchmarkEtf,
      parsed.data.before,
    );
    if (!result) {
      return c.json({ error: `Bars not found for ${figi}` }, 404);
    }
    return c.json(result);
  });
}
