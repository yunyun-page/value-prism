import type {
  DailyBar,
  DailyBriefing,
  EtfHoldingSnapshot,
  ExchangeListing,
  FxRate,
  NewsEventCluster,
  RebalancingDiff,
  RegulatoryFiling,
  Security,
  SyncRunRecord,
  ValueTrapReport,
} from '@/shared/types';
import { enforceEuDsmSnippet } from '@/shared/compliance';
import { classifyValueStyleTags } from '@/worker/services/universe/etfHoldingsIngestor';
import { rebuildFtsSearchIndex } from './bootstrap';
import type { BatchRepositoryPort } from './ports';
import { ValuePrismRepository } from './repository';
import { loadSeedData, runBatchedStatements } from './utils';

/**
 * Batch-pipeline-only repository writes (Track C1): holdings/universe snapshots,
 * FTS rebuild, quotes/FX/bars persistence, news/filings/AI upserts, and sync run
 * records. Kept out of `ValuePrismRepository` so the Worker bundle never ships
 * code that only the GitHub Actions batch runner (scripts/run-sync-direct.ts) calls.
 */
export class BatchValuePrismRepository extends ValuePrismRepository implements BatchRepositoryPort {
  async rebuildSearchIndex(): Promise<number> {
    if (!this.db) return (await loadSeedData()).SEED_SECURITIES.length;
    await this.init();
    return rebuildFtsSearchIndex(this.db);
  }

  async recalculateSecurityOverlapAndStyleTags(): Promise<number> {
    if (!this.db) return 0;
    await this.init();

    const [{ results: allH }, { results: currentSecs }] = await Promise.all([
      this.db
        .prepare('SELECT DISTINCT security_id, etf_ticker FROM etf_holding_snapshots')
        .all<{ security_id: string; etf_ticker: string }>(),
      this.db
        .prepare('SELECT id, etf_overlap_count, value_style_tags_json FROM securities')
        .all<{ id: string; etf_overlap_count: number; value_style_tags_json: string }>(),
    ]);

    const currentBySecId = new Map(
      currentSecs.map((row) => [
        row.id,
        {
          etfOverlapCount: Number(row.etf_overlap_count),
          valueStyleTagsJson: row.value_style_tags_json,
        },
      ]),
    );

    const etfsBySec = new Map<string, string[]>();
    for (const row of allH) {
      const list = etfsBySec.get(row.security_id) ?? [];
      list.push(row.etf_ticker);
      etfsBySec.set(row.security_id, list);
    }

    const updateStmts: D1PreparedStatement[] = [];
    for (const [secId, tickers] of etfsBySec.entries()) {
      const nextOverlapCount = tickers.length;
      const nextStyleTagsJson = JSON.stringify(classifyValueStyleTags(tickers));
      const current = currentBySecId.get(secId);
      if (
        current &&
        current.etfOverlapCount === nextOverlapCount &&
        current.valueStyleTagsJson === nextStyleTagsJson
      ) {
        continue;
      }
      updateStmts.push(
        this.db
          .prepare('UPDATE securities SET etf_overlap_count = ?, value_style_tags_json = ? WHERE id = ?')
          .bind(nextOverlapCount, nextStyleTagsJson, secId),
      );
    }

    await runBatchedStatements(this.db, updateStmts, 50);
    return updateStmts.length;
  }

  async upsertUniverseHoldingsSnapshot(params: {
    etfTicker: string;
    asOfDate: string;
    newSecurities: Security[];
    newListings: ExchangeListing[];
    holdings: EtfHoldingSnapshot[];
    diffs: RebalancingDiff[];
    deferDerivedRebuilds?: boolean;
  }): Promise<{ holdingsUpserted: number; diffsInserted: number }> {
    if (!this.db) {
      return { holdingsUpserted: params.holdings.length, diffsInserted: params.diffs.length };
    }
    await this.init();

    const deferDerivedRebuilds = params.deferDerivedRebuilds ?? false;
    const stmts: D1PreparedStatement[] = [];
    for (const sec of params.newSecurities) {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR IGNORE INTO securities (id, share_class_figi, isin, name, country_code, region, gics_sector, gics_industry, etf_overlap_count, value_style_tags_json, piotroski_f_score, piotroski_signals_json, fwd_pe, pb_ratio, ev_to_cfo, fcf_yield_pct, dividend_yield_pct, buyback_yield_pct, shareholder_yield_pct, market_cap_usd_billions, day_change_pct, updated_at)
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

    for (const lst of params.newListings) {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR IGNORE INTO exchange_listings (id, security_id, mic, exchange_name, local_ticker, currency, iana_timezone, is_primary, delay_type, last_price, day_change_pct)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            lst.id, lst.securityId, lst.mic, lst.exchangeName, lst.localTicker,
            lst.currency, lst.ianaTimezone, lst.isPrimary ? 1 : 0, lst.delayType,
            lst.lastPrice, lst.dayChangePct,
          ),
      );
    }

    for (const h of params.holdings) {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR REPLACE INTO etf_holding_snapshots (id, etf_ticker, security_id, as_of_date, weight_pct, market_value_usd_millions, shares_held)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(h.id, h.etfTicker, h.securityId, h.asOfDate, h.weightPct, h.marketValueUsdMillions, h.sharesHeld),
      );
    }

    for (const d of params.diffs) {
      stmts.push(
        this.db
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

    await runBatchedStatements(this.db, stmts, 50);

    if (!deferDerivedRebuilds) {
      await this.recalculateSecurityOverlapAndStyleTags();
    }

    await this.db
      .prepare('UPDATE anchor_etfs SET last_synced_at = ? WHERE ticker = ?')
      .bind(new Date().toISOString(), params.etfTicker)
      .run();

    const hasNewSearchableRecords = params.newSecurities.length > 0 || params.newListings.length > 0;
    if (!deferDerivedRebuilds && hasNewSearchableRecords) {
      await rebuildFtsSearchIndex(this.db);
    }
    return { holdingsUpserted: params.holdings.length, diffsInserted: params.diffs.length };
  }

  async upsertFxRates(rates: FxRate[]): Promise<number> {
    if (rates.length === 0) return 0;
    if (!this.db) return rates.length;
    await this.init();
    const stmts = rates.map((fx) =>
      this.db!
        .prepare(
          `INSERT OR REPLACE INTO fx_rates (base_currency, quote_currency, rate, provider, as_of_date)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(fx.baseCurrency, fx.quoteCurrency, fx.rate, fx.provider, fx.asOfDate),
    );
    await this.db.batch(stmts);
    return rates.length;
  }

  async updateListingQuotes(
    updates: Array<{ mic: string; ticker: string; price: number; dayChangePct: number; updatedAt: string }>,
  ): Promise<number> {
    if (updates.length === 0) return 0;
    if (!this.db) return updates.length;
    await this.init();
    const stmts: D1PreparedStatement[] = [];
    for (const u of updates) {
      stmts.push(
        this.db
          .prepare(
            `UPDATE exchange_listings SET last_price = ?, day_change_pct = ? WHERE mic = ? AND local_ticker = ?`,
          )
          .bind(u.price, u.dayChangePct, u.mic, u.ticker),
      );
      stmts.push(
        this.db
          .prepare(
            `UPDATE securities SET day_change_pct = ?, updated_at = ?
             WHERE id IN (SELECT security_id FROM exchange_listings WHERE mic = ? AND local_ticker = ? AND is_primary = 1)`,
          )
          .bind(u.dayChangePct, u.updatedAt, u.mic, u.ticker),
      );
    }
    await runBatchedStatements(this.db, stmts, 50);
    return updates.length;
  }

  async replaceDailyBarsForListing(listingId: string, bars: DailyBar[]): Promise<number> {
    if (bars.length === 0) return 0;
    if (!this.db) return bars.length;
    await this.init();
    await this.db.prepare('DELETE FROM daily_bars WHERE listing_id = ?').bind(listingId).run();
    return this.upsertDailyBars(bars);
  }

  async upsertDailyBars(bars: DailyBar[]): Promise<number> {
    if (bars.length === 0) return 0;
    if (!this.db) return bars.length;
    await this.init();
    const stmts = bars.map((b) =>
      this.db!
        .prepare(
          `INSERT OR REPLACE INTO daily_bars (listing_id, timestamp_sec, open, high, low, close, volume)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(b.listingId, b.timestampSec, b.open, b.high, b.low, b.close, b.volume),
    );
    await runBatchedStatements(this.db, stmts, 50);
    return bars.length;
  }

  async persistDailyBarsBatch(bars: DailyBar[], replaceListingIds: string[] = []): Promise<number> {
    if (bars.length === 0 && replaceListingIds.length === 0) return 0;
    if (!this.db) return bars.length;
    await this.init();
    const uniqueReplaceIds = Array.from(new Set(replaceListingIds));
    const stmts: D1PreparedStatement[] = [
      ...uniqueReplaceIds.map((listingId) =>
        this.db!.prepare('DELETE FROM daily_bars WHERE listing_id = ?').bind(listingId),
      ),
      ...bars.map((b) =>
        this.db!
          .prepare(
            `INSERT OR REPLACE INTO daily_bars (listing_id, timestamp_sec, open, high, low, close, volume)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(b.listingId, b.timestampSec, b.open, b.high, b.low, b.close, b.volume),
      ),
    ];
    await runBatchedStatements(this.db, stmts, 50);
    return bars.length;
  }

  async updateAnchorEtfQuotes(
    updates: Array<{ ticker: string; priceUsd: number; dayChangePct: number; lastSyncedAt: string }>,
  ): Promise<number> {
    if (updates.length === 0) return 0;
    if (!this.db) return updates.length;
    await this.init();
    const stmts = updates.map((u) =>
      this.db!
        .prepare(
          `UPDATE anchor_etfs SET price_usd = ?, day_change_pct = ?, last_synced_at = ? WHERE ticker = ?`,
        )
        .bind(u.priceUsd, u.dayChangePct, u.lastSyncedAt, u.ticker.toUpperCase()),
    );
    await this.db.batch(stmts);
    return updates.length;
  }

  async upsertNewsClusters(clusters: Array<NewsEventCluster & { embedding?: number[] }>): Promise<number> {
    if (clusters.length === 0) return 0;
    // Validate every source article against EU DSM Art. 15 before persistence
    const validated = clusters.map((c) => ({
      ...c,
      sources: c.sources.map((s) => ({
        ...s,
        ...enforceEuDsmSnippet({
          title: s.title,
          shortSnippet: s.shortSnippet,
          canonicalUrl: s.canonicalUrl,
          sourceDomain: s.sourceDomain,
          language: s.language,
          publishedAt: s.publishedAt,
        }),
      })),
    }));

    if (!this.db) return validated.length;
    await this.init();
    const stmts: D1PreparedStatement[] = [];
    for (const cluster of validated) {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR REPLACE INTO news_event_clusters (id, primary_security_id, primary_ticker, security_name, share_class_figi, country_code, english_headline, catalyst_type, sentiment_score, fundamental_impact, value_factor_affected, ai_summary_bullets_json, ai_provenance_json, embedding_json, first_seen_at, last_updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            cluster.id,
            cluster.primarySecurityId,
            cluster.primaryTicker,
            cluster.securityName,
            cluster.shareClassFigi,
            cluster.countryCode,
            cluster.englishHeadline,
            cluster.catalystType,
            cluster.sentimentScore,
            cluster.fundamentalImpact,
            cluster.valueFactorAffected,
            JSON.stringify(cluster.aiSummaryBullets),
            JSON.stringify(cluster.aiProvenance),
            cluster.embedding ? JSON.stringify(cluster.embedding) : null,
            cluster.firstSeenAt,
            cluster.lastUpdatedAt,
          ),
      );
      for (const src of cluster.sources) {
        stmts.push(
          this.db
            .prepare(
              `INSERT OR REPLACE INTO news_source_articles (id, cluster_id, title, short_snippet, canonical_url, source_domain, language, published_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              src.id,
              cluster.id,
              src.title,
              src.shortSnippet,
              src.canonicalUrl,
              src.sourceDomain,
              src.language,
              src.publishedAt,
            ),
        );
      }
    }
    await runBatchedStatements(this.db, stmts, 50);
    return validated.length;
  }

  async upsertRegulatoryFilings(filings: RegulatoryFiling[]): Promise<number> {
    if (filings.length === 0) return 0;
    if (!this.db) return filings.length;
    await this.init();
    const stmts = filings.map((f) =>
      this.db!
        .prepare(
          `INSERT OR REPLACE INTO regulatory_filings (id, security_id, share_class_figi, primary_ticker, security_name, country_code, regime, doc_code, title, filed_at, source_url, catalyst_tag, insider_cluster_count, ai_summary, ai_provenance_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          f.id,
          f.securityId,
          f.shareClassFigi,
          f.primaryTicker,
          f.securityName,
          f.countryCode,
          f.regime,
          f.docCode,
          f.title,
          f.filedAt,
          f.sourceUrl,
          f.catalystTag,
          f.insiderClusterCount ?? null,
          f.aiSummary,
          JSON.stringify(f.aiProvenance),
        ),
    );
    await runBatchedStatements(this.db, stmts, 50);
    // Keep the Track B4 filings FTS index in lockstep with the upserted rows.
    const ftsStmts = filings.flatMap((f) => [
      this.db!.prepare('DELETE FROM regulatory_filings_fts WHERE filing_id = ?').bind(f.id),
      this.db!
        .prepare(
          `INSERT INTO regulatory_filings_fts (filing_id, title, ai_summary, primary_ticker, security_name, country_code, regime, doc_code, catalyst_tag)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          f.id,
          f.title,
          f.aiSummary,
          f.primaryTicker,
          f.securityName,
          f.countryCode,
          f.regime,
          f.docCode,
          f.catalystTag,
        ),
    ]);
    await runBatchedStatements(this.db, ftsStmts, 50);
    return filings.length;
  }

  async upsertValueTrapReport(report: ValueTrapReport): Promise<void> {
    if (!this.db) return;
    await this.init();
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO value_trap_reports (id, security_id, thesis_status, report_json, ai_provenance_json, generated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        report.id,
        report.securityId,
        report.thesisStatus,
        JSON.stringify(report),
        JSON.stringify(report.aiProvenance),
        report.generatedAt,
      )
      .run();
  }

  async upsertDailyBriefing(briefing: DailyBriefing): Promise<void> {
    if (!this.db) return;
    await this.init();
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO daily_briefings (id, scope, title, summary, key_takeaways_json, session_highlights_json, ai_provenance_json, as_of_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        briefing.id,
        briefing.scope,
        briefing.title,
        briefing.summary,
        JSON.stringify(briefing.keyTakeaways),
        JSON.stringify(briefing.sessionHighlights),
        JSON.stringify(briefing.aiProvenance),
        briefing.asOfDate,
      )
      .run();
  }

  async recordSyncRun(run: SyncRunRecord): Promise<void> {
    if (!this.db) return;
    await this.init();
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO sync_runs (id, trigger_source, status, started_at, completed_at, fx_updated, quotes_updated, news_ingested, news_gated_out, news_clusters_upserted, filings_upserted, briefings_updated, reports_refreshed, allowlist_rejected, step_summary_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        run.id,
        run.triggerSource,
        run.status,
        run.startedAt,
        run.completedAt,
        run.fxUpdated,
        run.quotesUpdated,
        run.newsIngested,
        run.newsGatedOut,
        run.newsClustersUpserted,
        run.filingsUpserted,
        run.briefingsUpdated,
        run.reportsRefreshed,
        run.allowlistRejected,
        JSON.stringify(run.stepSummary),
      )
      .run();
  }
}
