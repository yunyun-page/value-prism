import { WireParamsSchema } from '../schemas';
import { portsOf, type ApiApp } from './helpers';

export function registerWireRoutes(app: ApiApp): void {
  app.get('/api/wire', async (c) => {
    const parsed = WireParamsSchema.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json({ error: 'Invalid wire query parameters', issues: parsed.error.issues }, 400);
    }
    const p = parsed.data;
    const { news: newsPort, filings: filingsPort } = portsOf(c);
    const newsQuery = {
      catalystType: p.catalystType,
      country: p.country,
      sentiment: p.sentiment,
      q: p.q,
      limit: p.limit,
    };
    const filingQuery = {
      regime: p.regime,
      catalystType: p.catalystType,
      country: p.country,
      q: p.q,
      limit: p.limit,
    };

    const [news, newsTotal, filings, filingsTotal, facets] = await Promise.all([
      newsPort.getNewsClusters(newsQuery),
      newsPort.countNewsClusters(newsQuery),
      filingsPort.getFilings(filingQuery),
      filingsPort.countFilings(filingQuery),
      filingsPort.getFilingFacets(filingQuery),
    ]);

    return c.json({
      news,
      filings,
      newsTotal,
      filingsTotal,
      facets,
    });
  });
}
