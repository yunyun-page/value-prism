import { SEED_SECURITY_COUNT } from './fxFallback';

let seedDataPromise: Promise<typeof import('./seedData')> | null = null;

function loadSeedData(): Promise<typeof import('./seedData')> {
  if (!seedDataPromise) {
    seedDataPromise = import('./seedData').catch((err) => {
      seedDataPromise = null;
      throw err;
    });
  }
  return seedDataPromise;
}

/** Deterministic seed bars (generateDeterministicBarsForListing) always end on this UTC date. */
export const SEED_BARS_END_DATE_ISO = '2026-12-04';

const INIT_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS anchor_etfs (
    id TEXT PRIMARY KEY, ticker TEXT NOT NULL UNIQUE, name TEXT NOT NULL, issuer TEXT NOT NULL,
    index_name TEXT NOT NULL, region_scope TEXT NOT NULL, ter_pct REAL NOT NULL, rebalance_freq TEXT NOT NULL,
    strategy_type TEXT NOT NULL, aum_billions_usd REAL NOT NULL, holdings_count INTEGER NOT NULL,
    weighted_pe REAL NOT NULL, weighted_pb REAL NOT NULL, price_usd REAL NOT NULL, day_change_pct REAL NOT NULL,
    last_synced_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS securities (
    id TEXT PRIMARY KEY, share_class_figi TEXT NOT NULL UNIQUE, isin TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
    country_code TEXT NOT NULL, region TEXT NOT NULL, gics_sector TEXT NOT NULL, gics_industry TEXT NOT NULL,
    etf_overlap_count INTEGER NOT NULL, value_style_tags_json TEXT NOT NULL, piotroski_f_score INTEGER NOT NULL,
    piotroski_signals_json TEXT NOT NULL, fwd_pe REAL NOT NULL, pb_ratio REAL NOT NULL, ev_to_cfo REAL NOT NULL,
    fcf_yield_pct REAL NOT NULL, dividend_yield_pct REAL NOT NULL, buyback_yield_pct REAL NOT NULL,
    shareholder_yield_pct REAL NOT NULL, market_cap_usd_billions REAL NOT NULL, day_change_pct REAL NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS exchange_listings (
    id TEXT PRIMARY KEY, security_id TEXT NOT NULL, mic TEXT NOT NULL, exchange_name TEXT NOT NULL,
    local_ticker TEXT NOT NULL, currency TEXT NOT NULL, iana_timezone TEXT NOT NULL,
    is_primary INTEGER NOT NULL DEFAULT 0, delay_type TEXT NOT NULL, last_price REAL NOT NULL,
    day_change_pct REAL NOT NULL, UNIQUE (mic, local_ticker)
  )`,
  `CREATE TABLE IF NOT EXISTS etf_holding_snapshots (
    id TEXT PRIMARY KEY, etf_ticker TEXT NOT NULL, security_id TEXT NOT NULL, as_of_date TEXT NOT NULL,
    weight_pct REAL NOT NULL, market_value_usd_millions REAL NOT NULL, shares_held INTEGER NOT NULL,
    UNIQUE (etf_ticker, security_id, as_of_date)
  )`,
  `CREATE TABLE IF NOT EXISTS rebalancing_diffs (
    id TEXT PRIMARY KEY, etf_ticker TEXT NOT NULL, security_id TEXT NOT NULL, security_name TEXT NOT NULL,
    share_class_figi TEXT NOT NULL, primary_ticker TEXT NOT NULL, detected_date TEXT NOT NULL,
    change_type TEXT NOT NULL, previous_weight_pct REAL NOT NULL, new_weight_pct REAL NOT NULL,
    weight_delta_pct REAL NOT NULL, event_cycle TEXT NOT NULL,
    FOREIGN KEY (security_id) REFERENCES securities(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS daily_bars (
    listing_id TEXT NOT NULL, timestamp_sec INTEGER NOT NULL, open REAL NOT NULL, high REAL NOT NULL,
    low REAL NOT NULL, close REAL NOT NULL, volume INTEGER NOT NULL,
    PRIMARY KEY (listing_id, timestamp_sec)
  )`,
  `CREATE TABLE IF NOT EXISTS fx_rates (
    base_currency TEXT NOT NULL, quote_currency TEXT NOT NULL, rate REAL NOT NULL,
    provider TEXT NOT NULL, as_of_date TEXT NOT NULL,
    PRIMARY KEY (base_currency, quote_currency, provider, as_of_date)
  )`,
  `CREATE TABLE IF NOT EXISTS news_event_clusters (
    id TEXT PRIMARY KEY, primary_security_id TEXT NOT NULL, primary_ticker TEXT NOT NULL, security_name TEXT NOT NULL,
    share_class_figi TEXT NOT NULL, country_code TEXT NOT NULL, english_headline TEXT NOT NULL,
    catalyst_type TEXT NOT NULL, sentiment_score REAL NOT NULL, fundamental_impact TEXT NOT NULL,
    value_factor_affected TEXT NOT NULL, ai_summary_bullets_json TEXT NOT NULL, ai_provenance_json TEXT NOT NULL,
    embedding_json TEXT, first_seen_at TEXT NOT NULL, last_updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS news_source_articles (
    id TEXT PRIMARY KEY, cluster_id TEXT NOT NULL, title TEXT NOT NULL, short_snippet TEXT NOT NULL,
    canonical_url TEXT NOT NULL UNIQUE, source_domain TEXT NOT NULL, language TEXT NOT NULL, published_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS regulatory_filings (
    id TEXT PRIMARY KEY, security_id TEXT NOT NULL, share_class_figi TEXT NOT NULL, primary_ticker TEXT NOT NULL,
    security_name TEXT NOT NULL, country_code TEXT NOT NULL, regime TEXT NOT NULL, doc_code TEXT NOT NULL,
    title TEXT NOT NULL, filed_at TEXT NOT NULL, source_url TEXT NOT NULL, catalyst_tag TEXT NOT NULL,
    insider_cluster_count INTEGER, ai_summary TEXT NOT NULL, ai_provenance_json TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS value_trap_reports (
    id TEXT PRIMARY KEY, security_id TEXT NOT NULL UNIQUE, thesis_status TEXT NOT NULL,
    report_json TEXT NOT NULL, ai_provenance_json TEXT NOT NULL, generated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS daily_briefings (
    id TEXT PRIMARY KEY, scope TEXT NOT NULL UNIQUE, title TEXT NOT NULL, summary TEXT NOT NULL,
    key_takeaways_json TEXT NOT NULL, session_highlights_json TEXT NOT NULL,
    ai_provenance_json TEXT NOT NULL, as_of_date TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sync_runs (
    id TEXT PRIMARY KEY, trigger_source TEXT NOT NULL, status TEXT NOT NULL,
    started_at TEXT NOT NULL, completed_at TEXT NOT NULL,
    fx_updated INTEGER NOT NULL DEFAULT 0, quotes_updated INTEGER NOT NULL DEFAULT 0,
    news_ingested INTEGER NOT NULL DEFAULT 0, news_gated_out INTEGER NOT NULL DEFAULT 0,
    news_clusters_upserted INTEGER NOT NULL DEFAULT 0, filings_upserted INTEGER NOT NULL DEFAULT 0,
    briefings_updated INTEGER NOT NULL DEFAULT 0, reports_refreshed INTEGER NOT NULL DEFAULT 0,
    allowlist_rejected INTEGER NOT NULL DEFAULT 0, step_summary_json TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_securities_screener_rank ON securities(etf_overlap_count DESC, piotroski_f_score DESC, market_cap_usd_billions DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_securities_valuation ON securities(fwd_pe ASC, pb_ratio ASC, shareholder_yield_pct DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_holdings_etf_date ON etf_holding_snapshots(etf_ticker, as_of_date DESC, weight_pct DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_listings_ticker ON exchange_listings(local_ticker COLLATE NOCASE)`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS securities_fts USING fts5(
    security_id UNINDEXED, share_class_figi, isin, name, tickers, country_code, gics_sector, gics_industry,
    tokenize='unicode61'
  )`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS regulatory_filings_fts USING fts5(
    filing_id UNINDEXED, title, ai_summary, primary_ticker, security_name,
    country_code, regime, doc_code, catalyst_tag,
    tokenize='unicode61'
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
    tier TEXT NOT NULL CHECK (tier IN ('free', 'pro')), created_at TEXT NOT NULL,
    saved_screens_json TEXT NOT NULL DEFAULT '[]'
  )`,
  `CREATE TABLE IF NOT EXISTS watchlist_items (
    user_id TEXT NOT NULL, security_id TEXT NOT NULL, share_class_figi TEXT NOT NULL,
    created_at TEXT NOT NULL, PRIMARY KEY (user_id, security_id)
  )`,
  `CREATE TABLE IF NOT EXISTS forensic_audits (
    id TEXT PRIMARY KEY, security_id TEXT NOT NULL, model_id TEXT NOT NULL,
    thesis_status TEXT NOT NULL, report_json TEXT NOT NULL, ai_provenance_json TEXT NOT NULL,
    generated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS watchlist_alerts (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, share_class_figi TEXT NOT NULL,
    alert_type TEXT NOT NULL CHECK (alert_type IN ('price_above', 'price_below')),
    threshold REAL NOT NULL, currency TEXT NOT NULL DEFAULT 'USD',
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, last_triggered_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS portfolio_positions (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, security_id TEXT NOT NULL, share_class_figi TEXT NOT NULL,
    ticker TEXT NOT NULL, shares REAL NOT NULL CHECK (shares > 0), cost_basis REAL, created_at TEXT NOT NULL,
    UNIQUE (user_id, share_class_figi),
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (security_id) REFERENCES securities(id)
  )`,
  // Indexes mirroring migrations/0001–0006 exactly. The static audit test
  // (tests/unit/static-audit.test.ts) asserts every migration CREATE TABLE /
  // INDEX name also appears here, so bootstrap-created and migration-created
  // databases can never silently drift apart again.
  `CREATE INDEX IF NOT EXISTS idx_securities_country ON securities(country_code)`,
  `CREATE INDEX IF NOT EXISTS idx_securities_sector ON securities(gics_sector)`,
  `CREATE INDEX IF NOT EXISTS idx_listings_security ON exchange_listings(security_id)`,
  `CREATE INDEX IF NOT EXISTS idx_holdings_etf ON etf_holding_snapshots(etf_ticker)`,
  `CREATE INDEX IF NOT EXISTS idx_holdings_security ON etf_holding_snapshots(security_id)`,
  `CREATE INDEX IF NOT EXISTS idx_news_security ON news_event_clusters(primary_security_id)`,
  `CREATE INDEX IF NOT EXISTS idx_news_catalyst ON news_event_clusters(catalyst_type)`,
  `CREATE INDEX IF NOT EXISTS idx_filings_security ON regulatory_filings(security_id)`,
  `CREATE INDEX IF NOT EXISTS idx_filings_regime ON regulatory_filings(regime)`,
  `CREATE INDEX IF NOT EXISTS idx_sync_runs_started ON sync_runs(started_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_watchlist_user ON watchlist_items(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_forensic_security ON forensic_audits(security_id, generated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_watchlist_alerts_user ON watchlist_alerts(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_watchlist_alerts_security ON watchlist_alerts(share_class_figi)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_briefings_scope ON daily_briefings(scope)`,
  `CREATE INDEX IF NOT EXISTS idx_news_articles_cluster ON news_source_articles(cluster_id)`,
  `CREATE INDEX IF NOT EXISTS idx_news_clusters_updated ON news_event_clusters(last_updated_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_filings_filed_at ON regulatory_filings(filed_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_rebalancing_security ON rebalancing_diffs(security_id)`,
  `CREATE INDEX IF NOT EXISTS idx_portfolio_positions_user ON portfolio_positions(user_id)`,
];

export async function rebuildFtsSearchIndex(db: D1Database): Promise<number> {
  const { results: secRows } = await db
    .prepare('SELECT id, share_class_figi, isin, name, country_code, gics_sector, gics_industry FROM securities')
    .all<Record<string, unknown>>();
  const { results: lstRows } = await db
    .prepare('SELECT security_id, local_ticker, mic FROM exchange_listings')
    .all<Record<string, unknown>>();

  const tickersBySec = new Map<string, string[]>();
  for (const l of lstRows) {
    const sid = String(l.security_id);
    const arr = tickersBySec.get(sid) ?? [];
    arr.push(`${String(l.local_ticker)} ${String(l.mic)}`);
    tickersBySec.set(sid, arr);
  }

  const insertStmts = secRows.map((s) => {
    const sid = String(s.id);
    const tickers = (tickersBySec.get(sid) ?? []).join(' ');
    return db
      .prepare(
        `INSERT INTO securities_fts (security_id, share_class_figi, isin, name, tickers, country_code, gics_sector, gics_industry)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        sid,
        String(s.share_class_figi),
        String(s.isin),
        String(s.name),
        tickers,
        String(s.country_code),
        String(s.gics_sector),
        String(s.gics_industry),
      );
  });

  // Execute DELETE + first batch atomically in a single D1 transaction to prevent concurrent duplicate FTS rows
  const firstChunk = [db.prepare('DELETE FROM securities_fts'), ...insertStmts.slice(0, 50)];
  await db.batch(firstChunk);
  for (let i = 50; i < insertStmts.length; i += 50) {
    await db.batch(insertStmts.slice(i, i + 50));
  }
  return secRows.length;
}

/** Rebuilds the regulatory_filings_fts index from the current regulatory_filings rows. */
export async function rebuildFilingsFtsIndex(db: D1Database): Promise<number> {
  const { results } = await db
    .prepare(
      'SELECT id, title, ai_summary, primary_ticker, security_name, country_code, regime, doc_code, catalyst_tag FROM regulatory_filings',
    )
    .all<Record<string, unknown>>();
  const insertStmts = results.map((r) =>
    db
      .prepare(
        `INSERT INTO regulatory_filings_fts (filing_id, title, ai_summary, primary_ticker, security_name, country_code, regime, doc_code, catalyst_tag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        String(r.id),
        String(r.title),
        String(r.ai_summary),
        String(r.primary_ticker),
        String(r.security_name),
        String(r.country_code),
        String(r.regime),
        String(r.doc_code),
        String(r.catalyst_tag),
      ),
  );
  const firstChunk = [db.prepare('DELETE FROM regulatory_filings_fts'), ...insertStmts.slice(0, 50)];
  await db.batch(firstChunk);
  for (let i = 50; i < insertStmts.length; i += 50) {
    await db.batch(insertStmts.slice(i, i + 50));
  }
  return results.length;
}

const dbReadyPromises = new WeakMap<D1Database, Promise<void>>();
const verifiedBarListings = new WeakMap<D1Database, Set<string>>();

/**
 * Idempotently ensures D1 tables exist and seeds Value Prism reference fixtures if empty.
 * Memoized per D1Database binding per Worker isolate and uses a single fast-path COUNT query
 * so migrated production databases never run 22 DDL statements at request time.
 */
export function ensureDatabaseReady(db: D1Database): Promise<void> {
  const existingPromise = dbReadyPromises.get(db);
  if (existingPromise) {
    return existingPromise;
  }

  const initPromise = runEnsureDatabaseReady(db).catch((err) => {
    dbReadyPromises.delete(db);
    throw err;
  });
  dbReadyPromises.set(db, initPromise);
  return initPromise;
}

async function runEnsureDatabaseReady(db: D1Database): Promise<void> {
  try {
    const counts = await db
      .prepare(
        'SELECT (SELECT COUNT(*) FROM securities) AS sec_cnt, (SELECT COUNT(*) FROM securities_fts) AS fts_cnt, (SELECT COUNT(*) FROM regulatory_filings) AS fil_cnt, (SELECT COUNT(*) FROM regulatory_filings_fts) AS fil_fts_cnt',
      )
      .first<{ sec_cnt: number; fts_cnt: number; fil_cnt: number; fil_fts_cnt: number }>();
    if (counts && counts.sec_cnt >= SEED_SECURITY_COUNT) {
      if (!counts.fts_cnt || counts.fts_cnt < counts.sec_cnt) {
        await rebuildFtsSearchIndex(db);
      }
      if (!counts.fil_fts_cnt || counts.fil_fts_cnt < counts.fil_cnt) {
        await rebuildFilingsFtsIndex(db);
      }
      return;
    }
  } catch {
    // Tables not initialized yet — fall through to DDL + seed
  }

  await db.batch(INIT_STATEMENTS.map((sql) => db.prepare(sql)));

  const existing = await db.prepare('SELECT COUNT(*) as cnt FROM securities').first<{ cnt: number }>();
  const ftsExisting = await db.prepare('SELECT COUNT(*) as cnt FROM securities_fts').first<{ cnt: number }>();
  if (existing && existing.cnt >= SEED_SECURITY_COUNT) {
    if (!ftsExisting || ftsExisting.cnt < existing.cnt) {
      await rebuildFtsSearchIndex(db);
    }
    return;
  }

  const {
    SEED_ANCHOR_ETFS,
    SEED_DAILY_BRIEFINGS,
    SEED_ECB_FX_RATES,
    SEED_FILINGS,
    SEED_HOLDINGS,
    SEED_LISTINGS,
    SEED_NEWS_CLUSTERS,
    SEED_REBALANCING_DIFFS,
    SEED_SECURITIES,
    SEED_VALUE_TRAP_REPORTS,
  } = await loadSeedData();

  const stmts: D1PreparedStatement[] = [];

  for (const etf of SEED_ANCHOR_ETFS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO anchor_etfs (id, ticker, name, issuer, index_name, region_scope, ter_pct, rebalance_freq, strategy_type, aum_billions_usd, holdings_count, weighted_pe, weighted_pb, price_usd, day_change_pct, last_synced_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          etf.id, etf.ticker, etf.name, etf.issuer, etf.indexName, etf.regionScope,
          etf.terPct, etf.rebalanceFreq, etf.strategyType, etf.aumBillionsUsd, etf.holdingsCount,
          etf.weightedPe, etf.weightedPb, etf.priceUsd, etf.dayChangePct, etf.lastSyncedAt,
        ),
    );
  }

  for (const sec of SEED_SECURITIES) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO securities (id, share_class_figi, isin, name, country_code, region, gics_sector, gics_industry, etf_overlap_count, value_style_tags_json, piotroski_f_score, piotroski_signals_json, fwd_pe, pb_ratio, ev_to_cfo, fcf_yield_pct, dividend_yield_pct, buyback_yield_pct, shareholder_yield_pct, market_cap_usd_billions, day_change_pct, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          sec.id, sec.shareClassFigi, sec.isin, sec.name, sec.countryCode, sec.region,
          sec.gicsSector, sec.gicsIndustry, sec.etfOverlapCount, JSON.stringify(sec.valueStyleTags),
          sec.piotroskiFScore, JSON.stringify(sec.piotroskiSignals), sec.fwdPe, sec.pbRatio,
          sec.evToCfo, sec.fcfYieldPct, sec.dividendYieldPct, sec.buybackYieldPct,
          sec.shareholderYieldPct, sec.marketCapUsdBillions, sec.dayChangePct, sec.updatedAt,
        ),
    );
  }

  for (const lst of SEED_LISTINGS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO exchange_listings (id, security_id, mic, exchange_name, local_ticker, currency, iana_timezone, is_primary, delay_type, last_price, day_change_pct)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          lst.id, lst.securityId, lst.mic, lst.exchangeName, lst.localTicker,
          lst.currency, lst.ianaTimezone, lst.isPrimary ? 1 : 0, lst.delayType,
          lst.lastPrice, lst.dayChangePct,
        ),
    );
  }

  for (const h of SEED_HOLDINGS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO etf_holding_snapshots (id, etf_ticker, security_id, as_of_date, weight_pct, market_value_usd_millions, shares_held)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(h.id, h.etfTicker, h.securityId, h.asOfDate, h.weightPct, h.marketValueUsdMillions, h.sharesHeld),
    );
  }

  for (const d of SEED_REBALANCING_DIFFS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO rebalancing_diffs (id, etf_ticker, security_id, security_name, share_class_figi, primary_ticker, detected_date, change_type, previous_weight_pct, new_weight_pct, weight_delta_pct, event_cycle)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          d.id, d.etfTicker, d.securityId, d.securityName, d.shareClassFigi, d.primaryTicker,
          d.detectedDate, d.changeType, d.previousWeightPct, d.newWeightPct, d.weightDeltaPct, d.eventCycle,
        ),
    );
  }

  for (const fx of SEED_ECB_FX_RATES) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO fx_rates (base_currency, quote_currency, rate, provider, as_of_date)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(fx.baseCurrency, fx.quoteCurrency, fx.rate, fx.provider, fx.asOfDate),
    );
  }

  for (const cluster of SEED_NEWS_CLUSTERS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO news_event_clusters (id, primary_security_id, primary_ticker, security_name, share_class_figi, country_code, english_headline, catalyst_type, sentiment_score, fundamental_impact, value_factor_affected, ai_summary_bullets_json, ai_provenance_json, embedding_json, first_seen_at, last_updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          cluster.id, cluster.primarySecurityId, cluster.primaryTicker, cluster.securityName,
          cluster.shareClassFigi, cluster.countryCode, cluster.englishHeadline, cluster.catalystType,
          cluster.sentimentScore, cluster.fundamentalImpact, cluster.valueFactorAffected,
          JSON.stringify(cluster.aiSummaryBullets), JSON.stringify(cluster.aiProvenance),
          null, cluster.firstSeenAt, cluster.lastUpdatedAt,
        ),
    );
    for (const src of cluster.sources) {
      stmts.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO news_source_articles (id, cluster_id, title, short_snippet, canonical_url, source_domain, language, published_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            src.id, src.clusterId, src.title, src.shortSnippet,
            src.canonicalUrl, src.sourceDomain, src.language, src.publishedAt,
          ),
      );
    }
  }

  for (const f of SEED_FILINGS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO regulatory_filings (id, security_id, share_class_figi, primary_ticker, security_name, country_code, regime, doc_code, title, filed_at, source_url, catalyst_tag, insider_cluster_count, ai_summary, ai_provenance_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          f.id, f.securityId, f.shareClassFigi, f.primaryTicker, f.securityName, f.countryCode,
          f.regime, f.docCode, f.title, f.filedAt, f.sourceUrl, f.catalystTag,
          f.insiderClusterCount ?? null, f.aiSummary, JSON.stringify(f.aiProvenance),
        ),
    );
  }

  for (const r of SEED_VALUE_TRAP_REPORTS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO value_trap_reports (id, security_id, thesis_status, report_json, ai_provenance_json, generated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(r.id, r.securityId, r.thesisStatus, JSON.stringify(r), JSON.stringify(r.aiProvenance), r.generatedAt),
    );
  }

  for (const b of SEED_DAILY_BRIEFINGS) {
    stmts.push(
      db
        .prepare(
          `INSERT OR REPLACE INTO daily_briefings (id, scope, title, summary, key_takeaways_json, session_highlights_json, ai_provenance_json, as_of_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          b.id, b.scope, b.title, b.summary,
          JSON.stringify(b.keyTakeaways), JSON.stringify(b.sessionHighlights),
          JSON.stringify(b.aiProvenance), b.asOfDate,
        ),
    );
  }

  // Execute core seed in chunks of 50 statements for D1 batch limits
  const chunkSize = 50;
  for (let i = 0; i < stmts.length; i += chunkSize) {
    await db.batch(stmts.slice(i, i + chunkSize));
  }

  // Remove stale mega-cap AVDV holdings if upgrading from earlier 24-stock seed
  await db
    .prepare("DELETE FROM etf_holding_snapshots WHERE etf_ticker = 'AVDV' AND security_id IN ('sec-8058', 'sec-bas', 'sec-mbg')")
    .run();

  await rebuildFtsSearchIndex(db);
  await rebuildFilingsFtsIndex(db);
}

/**
 * Lazily seeds 180-day deterministic OHLCV bars for a listing on first chart request,
 * keeping initial bootstrap ultra-fast while persisting bars in D1.
 */
export async function ensureBarsForListing(db: D1Database, listingId: string): Promise<void> {
  await ensureBarsForListings(db, [listingId]);
}

export interface EnsureBarsOptions {
  /**
   * When false (production edge), deterministic seed bars are never written to D1:
   * listings without live provider data render "no chart data" instead of synthetic OHLCV.
   * Defaults to true so tests, preview, and local dev keep the deterministic seed path.
   */
  allowSyntheticBars?: boolean;
}

/**
 * Batched version of {@link ensureBarsForListing}: filters out listings already verified
 * in this isolate, checks all remaining listings in one GROUP BY query per 50-ID chunk,
 * seeds only listings with fewer than 100 bars, and caches verified IDs.
 */
export async function ensureBarsForListings(
  db: D1Database,
  listingIds: string[],
  options: EnsureBarsOptions = {},
): Promise<void> {
  if (options.allowSyntheticBars === false) {
    // Production guard (benchmark Track A1): never synthesize market data at request time.
    return;
  }
  let verified = verifiedBarListings.get(db);
  const unverified = Array.from(new Set(listingIds)).filter((id) => !verified?.has(id));
  if (unverified.length === 0) {
    return;
  }

  const chunks: string[][] = [];
  for (let i = 0; i < unverified.length; i += 50) {
    chunks.push(unverified.slice(i, i + 50));
  }

  const chunkResults = await Promise.all(
    chunks.map((chunk) => {
      const placeholders = chunk.map(() => '?').join(',');
      return db
        .prepare(
          `SELECT listing_id, COUNT(*) as cnt FROM daily_bars WHERE listing_id IN (${placeholders}) GROUP BY listing_id`,
        )
        .bind(...chunk)
        .all<{ listing_id: string; cnt: number }>();
    }),
  );

  const counts = new Map<string, number>();
  for (const { results } of chunkResults) {
    for (const row of results) {
      counts.set(String(row.listing_id), Number(row.cnt));
    }
  }

  if (!verified) {
    verified = new Set<string>();
    verifiedBarListings.set(db, verified);
  }

  const missing: string[] = [];
  for (const id of unverified) {
    if ((counts.get(id) ?? 0) >= 100) {
      verified.add(id);
    } else {
      missing.push(id);
    }
  }

  if (missing.length === 0) {
    return;
  }

  const { SEED_LISTINGS, generateDeterministicBarsForListing } = await loadSeedData();
  const seedListingById = new Map(SEED_LISTINGS.map((l) => [l.id, l]));
  const stmts: D1PreparedStatement[] = [];
  const seededIds: string[] = [];

  for (const listingId of missing) {
    const listing = seedListingById.get(listingId);
    if (!listing) continue;
    const bars = generateDeterministicBarsForListing(listing, 180);
    for (const b of bars) {
      stmts.push(
        db
          .prepare(
            `INSERT OR REPLACE INTO daily_bars (listing_id, timestamp_sec, open, high, low, close, volume)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(b.listingId, b.timestampSec, b.open, b.high, b.low, b.close, b.volume),
      );
    }
    seededIds.push(listingId);
  }

  for (let i = 0; i < stmts.length; i += 60) {
    await db.batch(stmts.slice(i, i + 60));
  }

  for (const id of seededIds) {
    verified.add(id);
  }
}
