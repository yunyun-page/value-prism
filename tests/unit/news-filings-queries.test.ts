import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { createApp, type Env } from '@/worker/index';
import { ensureDatabaseReady } from '@/worker/db/bootstrap';
import { escapeLikePattern, ValuePrismRepository } from '@/worker/db/repository';

interface RecordedQuery {
  sql: string;
  params: unknown[];
}

function createRecordingMockD1(handlers: {
  all?: (sql: string, params: unknown[]) => Record<string, unknown>[];
  first?: (sql: string, params: unknown[]) => Record<string, unknown> | null;
}) {
  const queries: RecordedQuery[] = [];

  const makeStmt = (sql: string, params: unknown[] = []) => ({
    bind: (...bound: unknown[]) => makeStmt(sql, bound),
    all: async <T = Record<string, unknown>>() => {
      queries.push({ sql, params });
      const results = (handlers.all?.(sql, params) ?? []) as T[];
      return { results, success: true, meta: {} };
    },
    first: async <T = Record<string, unknown>>(col?: string) => {
      queries.push({ sql, params });
      // Fast-path readiness check inside ensureDatabaseReady
      if (sql.includes('AS sec_cnt') && sql.includes('AS fts_cnt')) {
        return { sec_cnt: 100, fts_cnt: 100, fil_cnt: 100, fil_fts_cnt: 100 } as T;
      }
      const row = handlers.first?.(sql, params) ?? null;
      if (!row) return null;
      return (col ? row[col] : row) as T;
    },
    run: async () => {
      queries.push({ sql, params });
      return { success: true, meta: {} };
    },
  });

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async () => [],
  } as unknown as NonNullable<Env['DB']>;

  return { db, queries };
}

function makeClusterRow(id: string) {
  return {
    id,
    primary_security_id: 'sec-shel',
    primary_ticker: 'SHEL',
    security_name: 'Shell plc',
    share_class_figi: 'BBG001S5V8V9',
    country_code: 'GB',
    english_headline: `Headline ${id}`,
    catalyst_type: 'buyback',
    sentiment_score: 0.7,
    fundamental_impact: 'positive',
    value_factor_affected: 'shareholder_yield',
    ai_summary_bullets_json: '["Bullet 1"]',
    ai_provenance_json:
      '{"isAiGenerated":true,"modelId":"gemini-3.5-flash-lite","generatedAt":"2026-12-20T00:00:00Z","sourceUrls":["https://example.com"],"regulation":"EU_AI_ACT_ART_50"}',
    first_seen_at: '2026-12-20T00:00:00Z',
    last_updated_at: '2026-12-20T01:00:00Z',
  };
}

function makeSqliteD1(sqlite: DatabaseSync): NonNullable<Env['DB']> {
  const makeStmt = (sql: string, bound: unknown[] = []) => ({
    bind: (...args: unknown[]) => makeStmt(sql, args),
    all: async <T = Record<string, unknown>>() => {
      const results = sqlite.prepare(sql).all(...(bound as never[])) as T[];
      return { results, success: true, meta: {} };
    },
    first: async <T = Record<string, unknown>>(col?: string) => {
      const row = sqlite.prepare(sql).get(...(bound as never[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      return (col ? row[col] : row) as T;
    },
    run: async () => {
      sqlite.prepare(sql).run(...(bound as never[]));
      return { success: true, meta: {} };
    },
  });

  return {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: Array<{ run: () => Promise<unknown> }>) => {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
  } as unknown as NonNullable<Env['DB']>;
}

describe('News & Filings SQL Query Pushdown, Projection, and Bounds', () => {
  it('escapes %, _, and \\ wildcards for SQL LIKE queries', () => {
    expect(escapeLikePattern('100% net_margin\\q4')).toBe('100\\% net\\_margin\\\\q4');
  });

  it('projects 15 explicit non-embedding columns and pushes all filters + LIMIT into getNewsClusters', async () => {
    const { db, queries } = createRecordingMockD1({
      all: (sql) => {
        if (sql.includes('FROM news_event_clusters')) return [makeClusterRow('c-1')];
        if (sql.includes('FROM news_source_articles')) {
          return [
            {
              id: 'a-1',
              cluster_id: 'c-1',
              title: 'Article 1',
              short_snippet: 'Snippet',
              canonical_url: 'https://example.com/1',
              source_domain: 'example.com',
              language: 'en',
              published_at: '2026-12-20T00:00:00Z',
            },
          ];
        }
        return [];
      },
    });
    const repo = new ValuePrismRepository(db);

    const clusters = await repo.getNewsClusters({
      securityId: 'sec-shel',
      catalystType: 'buyback',
      country: 'gb',
      sentiment: 'positive',
      q: '100% _buy\\back',
      limit: 25,
    });

    expect(clusters).toHaveLength(1);
    expect(clusters[0].sources).toHaveLength(1);

    const clusterQuery = queries.find((q) => q.sql.includes('FROM news_event_clusters'));
    expect(clusterQuery).toBeDefined();
    expect(clusterQuery!.sql).not.toMatch(/SELECT\s+\*/i);
    expect(clusterQuery!.sql).not.toContain('embedding_json');
    const selectedCols = clusterQuery!.sql
      .slice(clusterQuery!.sql.indexOf('SELECT ') + 7, clusterQuery!.sql.indexOf(' FROM '))
      .split(',')
      .map((s) => s.trim());
    expect(selectedCols).toHaveLength(15);
    expect(clusterQuery!.sql).toContain('WHERE primary_security_id = ?');
    expect(clusterQuery!.sql).toContain('catalyst_type = ?');
    expect(clusterQuery!.sql).toContain('country_code = ?');
    expect(clusterQuery!.sql).toContain('fundamental_impact = ?');
    expect(clusterQuery!.sql).toContain("LOWER(english_headline || ' ' || security_name || ' ' || primary_ticker) LIKE ? ESCAPE '\\'");
    expect(clusterQuery!.sql).toContain('ORDER BY last_updated_at DESC LIMIT ?');
    expect(clusterQuery!.params).toEqual(['sec-shel', 'buyback', 'GB', 'positive', '%100\\% \\_buy\\\\back%', 25]);

    const articleQueries = queries.filter((q) => q.sql.includes('FROM news_source_articles'));
    expect(articleQueries).toHaveLength(1);
    expect(articleQueries[0].sql).not.toMatch(/SELECT\s+\*/i);
    expect(articleQueries[0].sql).toContain('WHERE cluster_id IN (?)');
    expect(articleQueries[0].params).toEqual(['c-1']);
  });

  it('skips news_source_articles query when 0 clusters match, uses 1 query for 200 clusters, and parallel chunks for >500', async () => {
    // Case 1: 0 clusters -> 0 article queries
    const emptyMock = createRecordingMockD1({ all: () => [] });
    const emptyRepo = new ValuePrismRepository(emptyMock.db);
    expect(await emptyRepo.getNewsClusters({ limit: 200 })).toEqual([]);
    expect(emptyMock.queries.filter((q) => q.sql.includes('news_source_articles'))).toHaveLength(0);

    // Case 2: 200 clusters (default Wire page size) -> single IN (...) query
    const page200Rows = Array.from({ length: 200 }, (_, i) => makeClusterRow(`c-${i}`));
    const mock200 = createRecordingMockD1({
      all: (sql) => (sql.includes('FROM news_event_clusters') ? page200Rows : []),
    });
    await new ValuePrismRepository(mock200.db).getNewsClusters({ limit: 200 });
    const artQueries200 = mock200.queries.filter((q) => q.sql.includes('news_source_articles'));
    expect(artQueries200).toHaveLength(1);
    expect(artQueries200[0].params).toHaveLength(200);

    // Case 3: 650 clusters -> 2 bounded chunks (500 + 150)
    const page650Rows = Array.from({ length: 650 }, (_, i) => makeClusterRow(`c-${i}`));
    const mock650 = createRecordingMockD1({
      all: (sql) => (sql.includes('FROM news_event_clusters') ? page650Rows : []),
    });
    await new ValuePrismRepository(mock650.db).getNewsClusters({ limit: 1000 });
    const artQueries650 = mock650.queries.filter((q) => q.sql.includes('news_source_articles'));
    expect(artQueries650).toHaveLength(2);
    expect(artQueries650[0].params).toHaveLength(500);
    expect(artQueries650[1].params).toHaveLength(150);
  });

  it('pushes all filters, explicit columns, and LIMIT into getFilings and matching COUNT(*) into countFilings/countNewsClusters', async () => {
    const { db, queries } = createRecordingMockD1({
      all: () => [],
      first: () => ({ cnt: 42 }),
    });
    const repo = new ValuePrismRepository(db);

    await repo.getFilings({
      securityId: 'sec-7203',
      regime: 'JP_EDINET',
      catalystType: 'earnings',
      country: 'jp',
      q: 'FY_2026%report',
      limit: 15,
    });
    const countF = await repo.countFilings({
      regime: 'JP_EDINET',
      country: 'jp',
      q: 'FY_2026%report',
    });
    const countN = await repo.countNewsClusters({
      catalystType: 'buyback',
      country: 'gb',
      sentiment: 'positive',
    });

    expect(countF).toBe(42);
    expect(countN).toBe(42);

    const filingsQuery = queries.find((q) => q.sql.includes('FROM regulatory_filings') && !q.sql.includes('COUNT(*)'));
    expect(filingsQuery).toBeDefined();
    expect(filingsQuery!.sql).not.toMatch(/SELECT\s+\*/i);
    expect(filingsQuery!.sql).toContain('WHERE security_id = ?');
    expect(filingsQuery!.sql).toContain('regime = ?');
    expect(filingsQuery!.sql).toContain('catalyst_tag = ?');
    expect(filingsQuery!.sql).toContain('country_code = ?');
    expect(filingsQuery!.sql).toContain('id IN (SELECT filing_id FROM regulatory_filings_fts WHERE regulatory_filings_fts MATCH ?)');
    expect(filingsQuery!.sql).toContain('ORDER BY filed_at DESC LIMIT ?');
    expect(filingsQuery!.params).toEqual(['sec-7203', 'JP_EDINET', 'earnings', 'JP', '"FY"* AND "2026"* AND "report"*', 15]);

    const filingsCountQuery = queries.find((q) => q.sql.includes('COUNT(*) AS cnt FROM regulatory_filings'));
    expect(filingsCountQuery).toBeDefined();
    expect(filingsCountQuery!.sql).not.toContain('LIMIT');
    expect(filingsCountQuery!.params).toEqual(['JP_EDINET', 'JP', '"FY"* AND "2026"* AND "report"*']);

    const newsCountQuery = queries.find((q) => q.sql.includes('COUNT(*) AS cnt FROM news_event_clusters'));
    expect(newsCountQuery).toBeDefined();
    expect(newsCountQuery!.sql).not.toContain('LIMIT');
    expect(newsCountQuery!.params).toEqual(['buyback', 'GB', 'positive']);
  });

  it('GET /api/wire and GET /api/pulse emit bounded SQL with no SELECT * or embedding_json', async () => {
    const { db, queries } = createRecordingMockD1({
      all: (sql) => {
        if (sql.includes('FROM news_event_clusters')) return [makeClusterRow('c-wire-1')];
        return [];
      },
      first: (sql) => {
        if (sql.includes('COUNT(*) AS cnt')) return { cnt: 17 };
        return null;
      },
    });
    const app = createApp();

    const wireRes = await app.request(
      '/api/wire?catalystType=buyback&country=gb&regime=UK_RNS&sentiment=positive&q=Shell&limit=10',
      undefined,
      { DB: db } as Env,
    );
    expect(wireRes.status).toBe(200);
    const wireBody = (await wireRes.json()) as { news: unknown[]; newsTotal: number; filingsTotal: number };
    expect(wireBody.news).toHaveLength(1);
    expect(wireBody.newsTotal).toBe(17);
    expect(wireBody.filingsTotal).toBe(17);

    const wireNewsSql = queries.find((q) => q.sql.includes('FROM news_event_clusters') && !q.sql.includes('COUNT(*)'));
    const wireFilingsSql = queries.find((q) => q.sql.includes('FROM regulatory_filings') && !q.sql.includes('COUNT(*)'));
    expect(wireNewsSql?.sql).toContain('LIMIT ?');
    expect(wireNewsSql?.sql).not.toContain('embedding_json');
    expect(wireNewsSql?.sql).not.toMatch(/SELECT\s+\*/i);
    expect(wireFilingsSql?.sql).toContain('LIMIT ?');
    expect(wireFilingsSql?.sql).not.toMatch(/SELECT\s+\*/i);

    queries.length = 0;
    const pulseRes = await app.request('/api/pulse', undefined, { DB: db } as Env);
    expect(pulseRes.status).toBe(200);
    const pulseNewsSql = queries.find((q) => q.sql.includes('FROM news_event_clusters'));
    const pulseFilingsSql = queries.find((q) => q.sql.includes('FROM regulatory_filings'));
    expect(pulseNewsSql).toBeDefined();
    expect(pulseNewsSql!.sql).toContain('ORDER BY last_updated_at DESC LIMIT ?');
    expect(pulseNewsSql!.sql).not.toContain('embedding_json');
    expect(pulseNewsSql!.sql).not.toMatch(/SELECT\s+\*/i);
    expect(Number(pulseNewsSql!.params[0])).toBeGreaterThan(0);
    expect(pulseFilingsSql).toBeDefined();
    expect(pulseFilingsSql!.sql).toContain('ORDER BY filed_at DESC LIMIT ?');
    expect(pulseFilingsSql!.params).toEqual([6]);
  });

  it('maintains exact filter, sort, limit, count, and LIKE wildcard escaping parity between SQLite and in-memory seed', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const d1 = makeSqliteD1(sqlite);
    await ensureDatabaseReady(d1);

    const d1Repo = new ValuePrismRepository(d1);
    const memRepo = new ValuePrismRepository(undefined);

    const cases = [
      {},
      { limit: 2 },
      { country: 'jp' },
      { catalystType: 'buyback', sentiment: 'positive' as const },
      { q: 'shell', limit: 5 },
      { q: '   ' },
    ];

    for (const q of cases) {
      const [d1News, memNews, d1NewsCount, memNewsCount] = await Promise.all([
        d1Repo.getNewsClusters(q),
        memRepo.getNewsClusters(q),
        d1Repo.countNewsClusters(q),
        memRepo.countNewsClusters(q),
      ]);
      expect(d1News.map((n) => n.id)).toEqual(memNews.map((n) => n.id));
      expect(d1NewsCount).toBe(memNewsCount);
    }

    const filingCases = [
      {},
      { limit: 2 },
      { regime: 'JP_EDINET' as const },
      { country: 'gb', q: 'rns' },
      { q: '8-k' },
    ];
    for (const q of filingCases) {
      const [d1Filings, memFilings, d1Count, memCount] = await Promise.all([
        d1Repo.getFilings(q),
        memRepo.getFilings(q),
        d1Repo.countFilings(q),
        memRepo.countFilings(q),
      ]);
      expect(d1Filings.map((f) => f.id)).toEqual(memFilings.map((f) => f.id));
      expect(d1Count).toBe(memCount);
    }

    // Track B4: facet counts (regime / catalyst / country) stay in parity too.
    for (const q of [{}, { regime: 'JP_EDINET' as const }, { q: 'buyback' }]) {
      expect(await d1Repo.getFilingFacets(q)).toEqual(await memRepo.getFilingFacets(q));
    }

    // Verify literal LIKE wildcard characters (%, _, \) do not over-match in SQLite
    sqlite
      .prepare(
        `INSERT INTO news_event_clusters
         (id, primary_security_id, primary_ticker, security_name, share_class_figi, country_code,
          english_headline, catalyst_type, sentiment_score, fundamental_impact, value_factor_affected,
          ai_summary_bullets_json, ai_provenance_json, embedding_json, first_seen_at, last_updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'news-wildcard-test',
        'sec-shel',
        'SHEL',
        'Shell plc',
        'BBG001S5V8V9',
        'GB',
        'Margin rose 100% in Q4_final\\rev2',
        'earnings',
        0.8,
        'positive',
        'fcf_yield',
        '["Literal wildcard check"]',
        '{"isAiGenerated":true,"modelId":"gemini-3.5-flash-lite","generatedAt":"2026-12-20T00:00:00Z","sourceUrls":["https://example.com"],"regulation":"EU_AI_ACT_ART_50"}',
        '[0.1,0.2]',
        '2026-12-20T00:00:00Z',
        '2026-12-21T00:00:00Z',
      );

    expect((await d1Repo.getNewsClusters({ q: '100%' })).map((n) => n.id)).toEqual(['news-wildcard-test']);
    expect((await d1Repo.getNewsClusters({ q: 'q4_final\\rev2' })).map((n) => n.id)).toEqual(['news-wildcard-test']);
    expect(await d1Repo.getNewsClusters({ q: 'q4Xfinal\\rev2' })).toEqual([]);
    expect(await d1Repo.getNewsClusters({ q: '%%%' })).toEqual([]);
  });
});
