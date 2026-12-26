import {
  computeEtfBenchmarkBars,
  computeRange52W,
  computeSmaSeries,
  normalizeBarsToPctReturn,
  type AnchorEtfXRayMetrics,
  type HoldingWeightProjection,
  type OverlapSecurityProjection,
  type XRaySecurityProjection,
} from '@/shared/analytics';
import { validateDevelopedEquity } from '@/shared/allowlist';
import { enforceEuDsmSnippet } from '@/shared/compliance';
import { convertCurrency, normalizeLondonPence } from '@/shared/currency';
import type {
  AnchorEtf,
  ChartEventMarker,
  CompareSecurityItem,
  DailyBar,
  DailyBriefing,
  EtfHoldingSnapshot,
  ExchangeListing,
  FxRate,
  NewsEventCluster,
  NewsSourceArticle,
  NormalizedReturnPoint,
  PulseTreemapSecurity,
  Range52W,
  RebalancingDiff,
  RegionGroup,
  RegulatoryFiling,
  SavedScreen,
  Security,
  StoredPortfolioPosition,
  PortfolioEquityPoint,
  SmaPoint,
  SyncRunRecord,
  SyncStageResult,
  SyncStoreEvidence,
  ThesisStatus,
  ValueStyleTag,
  ValueTrapReport,
} from '@/shared/types';
import { buildPrimaryListingMap, buildPrimaryTickerMap, type ListingRef } from '../lib/listings';
import { MAX_SCREENER_FILTER_TOKENS } from '../schemas';
import { ensureBarsForListings, ensureDatabaseReady, rebuildFtsSearchIndex, SEED_BARS_END_DATE_ISO } from './bootstrap';
import { classifyValueStyleTags } from '@/worker/services/universe/etfHoldingsIngestor';
import { SEED_AS_OF_DATE, SEED_ECB_FX_RATES, SEED_ECB_RATE_MAP } from './fxFallback';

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

export interface ScreenerQuery {
  countries?: string[];
  sectors?: string[];
  regions?: RegionGroup[];
  etfs?: string[];
  styles?: ValueStyleTag[];
  minOverlap?: number;
  minFScore?: number;
  maxFwdPe?: number;
  maxPb?: number;
  minFcfYield?: number;
  minShareholderYield?: number;
  thesisStatus?: ThesisStatus;
  currency?: 'NATIVE' | 'USD';
  sortBy?: 'marketCapUsdBillions' | 'fwdPe' | 'pbRatio' | 'evToCfo' | 'fcfYieldPct' | 'shareholderYieldPct' | 'piotroskiFScore' | 'etfOverlapCount' | 'dayChangePct';
  sortDir?: 'asc' | 'desc';
  q?: string;
  watchlistOnly?: boolean;
  watchlistFigis?: string[];
  limit?: number;
  offset?: number;
}

export interface NewsClusterQuery {
  securityId?: string;
  catalystType?: string;
  country?: string;
  sentiment?: NewsEventCluster['fundamentalImpact'];
  q?: string;
  limit?: number;
}

export interface FilingQuery {
  securityId?: string;
  regime?: RegulatoryFiling['regime'];
  catalystType?: string;
  country?: string;
  q?: string;
  limit?: number;
}

export interface FilingFacets {
  regimes: Record<string, number>;
  catalystTypes: Record<string, number>;
  countries: Record<string, number>;
}

const NEWS_CLUSTER_COLUMNS = [
  'id',
  'primary_security_id',
  'primary_ticker',
  'security_name',
  'share_class_figi',
  'country_code',
  'english_headline',
  'catalyst_type',
  'sentiment_score',
  'fundamental_impact',
  'value_factor_affected',
  'ai_summary_bullets_json',
  'ai_provenance_json',
  'first_seen_at',
  'last_updated_at',
].join(', ');

const NEWS_SOURCE_ARTICLE_COLUMNS = [
  'id',
  'cluster_id',
  'title',
  'short_snippet',
  'canonical_url',
  'source_domain',
  'language',
  'published_at',
].join(', ');

const REGULATORY_FILING_COLUMNS = [
  'id',
  'security_id',
  'share_class_figi',
  'primary_ticker',
  'security_name',
  'country_code',
  'regime',
  'doc_code',
  'title',
  'filed_at',
  'source_url',
  'catalyst_tag',
  'insider_cluster_count',
  'ai_summary',
  'ai_provenance_json',
].join(', ');

const SOURCE_ARTICLE_CHUNK_SIZE = 500;
const D1_MAX_BIND_PARAMS = 100;
const MAX_SCREENER_WHERE_BINDINGS = D1_MAX_BIND_PARAMS - 2; // Reserve 2 slots for LIMIT ? OFFSET ?

export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

function normalizeNewsClusterQuery(filterOrSecurityId?: string | NewsClusterQuery): NewsClusterQuery {
  if (typeof filterOrSecurityId === 'string') {
    return { securityId: filterOrSecurityId };
  }
  return filterOrSecurityId ?? {};
}

function normalizeFilingQuery(filterOrSecurityId?: string | FilingQuery, limitArg?: number): FilingQuery {
  if (typeof filterOrSecurityId === 'string' || filterOrSecurityId === undefined) {
    return { securityId: filterOrSecurityId, limit: limitArg };
  }
  return { ...filterOrSecurityId, limit: filterOrSecurityId.limit ?? limitArg };
}

function buildNewsClusterWhereClause(query: NewsClusterQuery): { whereSql: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (query.securityId) {
    clauses.push('primary_security_id = ?');
    params.push(query.securityId);
  }
  if (query.catalystType) {
    clauses.push('catalyst_type = ?');
    params.push(query.catalystType);
  }
  const country = query.country?.trim();
  if (country) {
    clauses.push('country_code = ?');
    params.push(country.toUpperCase());
  }
  if (query.sentiment) {
    clauses.push('fundamental_impact = ?');
    params.push(query.sentiment);
  }
  const needle = query.q?.trim();
  if (needle) {
    clauses.push("LOWER(english_headline || ' ' || security_name || ' ' || primary_ticker) LIKE ? ESCAPE '\\'");
    params.push(`%${escapeLikePattern(needle.toLowerCase())}%`);
  }
  return {
    whereSql: clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

function buildFilingWhereClause(
  query: FilingQuery,
  omit?: 'regime' | 'catalystType' | 'country',
): { whereSql: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (query.securityId) {
    clauses.push('security_id = ?');
    params.push(query.securityId);
  }
  if (query.regime && omit !== 'regime') {
    clauses.push('regime = ?');
    params.push(query.regime);
  }
  if (query.catalystType && omit !== 'catalystType') {
    clauses.push('catalyst_tag = ?');
    params.push(query.catalystType);
  }
  const country = query.country?.trim();
  if (country && omit !== 'country') {
    clauses.push('country_code = ?');
    params.push(country.toUpperCase());
  }
  const needle = query.q?.trim();
  if (needle) {
    const tokens = needle.split(/[^a-zA-Z0-9]+/).filter(Boolean);
    if (tokens.length > 0) {
      // Track B4: FTS5 MATCH over regulatory_filings_fts (title/summary/ticker/
      // issuer/country/regime/docCode/catalyst) instead of a LIKE table scan.
      const ftsExpr = tokens.map((tok) => `"${tok}"*`).join(' AND ');
      clauses.push('id IN (SELECT filing_id FROM regulatory_filings_fts WHERE regulatory_filings_fts MATCH ?)');
      params.push(ftsExpr);
    } else {
      clauses.push("LOWER(title || ' ' || security_name || ' ' || primary_ticker || ' ' || doc_code) LIKE ? ESCAPE '\\'");
      params.push(`%${escapeLikePattern(needle.toLowerCase())}%`);
    }
  }
  return {
    whereSql: clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

async function filterSeedNewsClusters(query: NewsClusterQuery): Promise<NewsEventCluster[]> {
  const { SEED_NEWS_CLUSTERS } = await loadSeedData();
  const country = query.country?.trim().toUpperCase();
  const needle = query.q?.trim().toLowerCase();
  return SEED_NEWS_CLUSTERS.filter((n) => {
    if (query.securityId && n.primarySecurityId !== query.securityId) return false;
    if (query.catalystType && n.catalystType !== query.catalystType) return false;
    if (country && n.countryCode !== country) return false;
    if (query.sentiment && n.fundamentalImpact !== query.sentiment) return false;
    if (needle && !`${n.englishHeadline} ${n.securityName} ${n.primaryTicker}`.toLowerCase().includes(needle)) {
      return false;
    }
    return true;
  }).sort((a, b) => b.lastUpdatedAt.localeCompare(a.lastUpdatedAt));
}

function ftsTokens(value: string): string[] {
  return value.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

async function filterSeedFilings(query: FilingQuery): Promise<RegulatoryFiling[]> {
  const { SEED_FILINGS } = await loadSeedData();
  const country = query.country?.trim().toUpperCase();
  const needle = query.q?.trim();
  // Mirror the SQLite FTS5 prefix-match semantics (every token must prefix-match
  // a token in the indexed filing columns) so seed and D1 results stay identical.
  const tokens = needle ? ftsTokens(needle) : [];
  return SEED_FILINGS.filter((f) => {
    if (query.securityId && f.securityId !== query.securityId) return false;
    if (query.regime && f.regime !== query.regime) return false;
    if (query.catalystType && f.catalystTag !== query.catalystType) return false;
    if (country && f.countryCode !== country) return false;
    if (tokens.length > 0) {
      const haystack = ftsTokens(
        `${f.title} ${f.aiSummary} ${f.primaryTicker} ${f.securityName} ${f.countryCode} ${f.regime} ${f.docCode} ${f.catalystTag}`,
      );
      if (!tokens.every((tok) => haystack.some((h) => h.startsWith(tok)))) return false;
    } else if (needle) {
      const rawHay = `${f.title} ${f.primaryTicker} ${f.securityName} ${f.docCode}`.toLowerCase();
      if (!rawHay.includes(needle.toLowerCase())) return false;
    }
    return true;
  }).sort((a, b) => b.filedAt.localeCompare(a.filedAt));
}

export interface SearchHit {
  securityId: string;
  shareClassFigi: string;
  isin: string;
  name: string;
  countryCode: string;
  gicsSector: string;
  primaryTicker: string;
  primaryMic: string;
  etfOverlapCount: number;
  piotroskiFScore: number;
}

export type { PulseTreemapSecurity };

interface SearchSecurityRow {
  id: string;
  share_class_figi: string;
  isin: string;
  name: string;
  country_code: string;
  gics_sector: string;
  etf_overlap_count: number;
  piotroski_f_score: number;
}

interface SearchListing {
  securityId: string;
  localTicker: string;
  mic: string;
  isPrimary: boolean;
}

const SEARCH_SECURITY_COLUMNS =
  'id, share_class_figi, isin, name, country_code, gics_sector, etf_overlap_count, piotroski_f_score';

const SEARCH_SECURITY_COLUMNS_ALIASED =
  's.id, s.share_class_figi, s.isin, s.name, s.country_code, s.gics_sector, s.etf_overlap_count, s.piotroski_f_score';

export interface ScreenerRow extends Security {
  primaryListing: ExchangeListing;
  etfMemberships: Array<{ etfTicker: string; weightPct: number }>;
  thesisStatus: ThesisStatus;
  displayPrice: number;
  displayCurrency: string;
  normalizedGbpPrice?: number;
}

/**
 * Seed-mode (no D1) watchlist fallback. A repository instance is created per request, so the store
 * must live at module level — previously the no-DB path silently discarded adds (`return []`) and
 * watchlists appeared empty in local/dev runs without D1. Production always uses D1 watchlist_items.
 */
const IN_MEMORY_WATCHLISTS = new Map<string, string[]>();
const IN_MEMORY_SAVED_SCREENS = new Map<string, SavedScreen[]>();
const IN_MEMORY_PORTFOLIOS = new Map<string, StoredPortfolioPosition[]>();
const IN_MEMORY_ALERTS = new Map<
  string,
  Array<{
    id: string;
    shareClassFigi: string;
    alertType: 'price_above' | 'price_below';
    threshold: number;
    currency: string;
    active: number;
    createdAt: string;
    lastTriggeredAt: string | null;
  }>
>();

export class ValuePrismRepository {
  constructor(
    private readonly db?: D1Database,
    private readonly env?: { ENVIRONMENT?: string },
  ) {}

  async init(): Promise<void> {
    if (this.db) {
      await ensureDatabaseReady(this.db);
    }
  }

  private mapAnchorEtfRow(r: Record<string, unknown>): AnchorEtf {
    return {
      id: String(r.id),
      ticker: String(r.ticker),
      name: String(r.name),
      issuer: String(r.issuer),
      indexName: String(r.index_name),
      regionScope: String(r.region_scope),
      terPct: Number(r.ter_pct),
      rebalanceFreq: String(r.rebalance_freq),
      strategyType: String(r.strategy_type) as ValueStyleTag,
      aumBillionsUsd: Number(r.aum_billions_usd),
      holdingsCount: Number(r.holdings_count),
      weightedPe: Number(r.weighted_pe),
      weightedPb: Number(r.weighted_pb),
      priceUsd: Number(r.price_usd),
      dayChangePct: Number(r.day_change_pct),
      lastSyncedAt: String(r.last_synced_at),
    };
  }

  private mapSecurityRow(r: Record<string, unknown>): Security {
    return {
      id: String(r.id),
      shareClassFigi: String(r.share_class_figi),
      isin: String(r.isin),
      name: String(r.name),
      countryCode: String(r.country_code),
      region: String(r.region) as Security['region'],
      gicsSector: String(r.gics_sector),
      gicsIndustry: String(r.gics_industry),
      etfOverlapCount: Number(r.etf_overlap_count),
      valueStyleTags: JSON.parse(String(r.value_style_tags_json)) as ValueStyleTag[],
      piotroskiFScore: Number(r.piotroski_f_score),
      piotroskiSignals: JSON.parse(String(r.piotroski_signals_json)) as Security['piotroskiSignals'],
      fwdPe: Number(r.fwd_pe),
      pbRatio: Number(r.pb_ratio),
      evToCfo: Number(r.ev_to_cfo),
      fcfYieldPct: Number(r.fcf_yield_pct),
      dividendYieldPct: Number(r.dividend_yield_pct),
      buybackYieldPct: Number(r.buyback_yield_pct),
      shareholderYieldPct: Number(r.shareholder_yield_pct),
      marketCapUsdBillions: Number(r.market_cap_usd_billions),
      dayChangePct: Number(r.day_change_pct),
      updatedAt: String(r.updated_at),
    };
  }

  private mapListingRow(r: Record<string, unknown>): ExchangeListing {
    return {
      id: String(r.id),
      securityId: String(r.security_id),
      mic: String(r.mic),
      exchangeName: String(r.exchange_name),
      localTicker: String(r.local_ticker),
      currency: String(r.currency),
      ianaTimezone: String(r.iana_timezone),
      isPrimary: Number(r.is_primary) === 1,
      delayType: String(r.delay_type) as ExchangeListing['delayType'],
      lastPrice: Number(r.last_price),
      dayChangePct: Number(r.day_change_pct),
    };
  }

  private mapHoldingRow(r: Record<string, unknown>): EtfHoldingSnapshot {
    return {
      id: String(r.id),
      etfTicker: String(r.etf_ticker),
      securityId: String(r.security_id),
      asOfDate: String(r.as_of_date),
      weightPct: Number(r.weight_pct),
      marketValueUsdMillions: Number(r.market_value_usd_millions),
      sharesHeld: Number(r.shares_held),
    };
  }

  private mapDiffRow(r: Record<string, unknown>): RebalancingDiff {
    return {
      id: String(r.id),
      etfTicker: String(r.etf_ticker),
      securityId: String(r.security_id),
      securityName: String(r.security_name),
      shareClassFigi: String(r.share_class_figi),
      primaryTicker: String(r.primary_ticker),
      detectedDate: String(r.detected_date),
      changeType: String(r.change_type) as RebalancingDiff['changeType'],
      previousWeightPct: Number(r.previous_weight_pct),
      newWeightPct: Number(r.new_weight_pct),
      weightDeltaPct: Number(r.weight_delta_pct),
      eventCycle: String(r.event_cycle),
    };
  }

  async getAnchorEtfs(): Promise<AnchorEtf[]> {
    if (!this.db) return (await loadSeedData()).SEED_ANCHOR_ETFS;
    await this.init();
    const { results } = await this.db.prepare('SELECT * FROM anchor_etfs ORDER BY aum_billions_usd DESC').all<Record<string, unknown>>();
    return results.map((r) => this.mapAnchorEtfRow(r));
  }

  async getAnchorEtfByTicker(ticker: string): Promise<AnchorEtf | null> {
    const normalized = ticker.trim().toUpperCase();
    if (!this.db) return (await loadSeedData()).SEED_ANCHOR_ETFS.find((e) => e.ticker.toUpperCase() === normalized) ?? null;
    await this.init();
    const row = await this.db.prepare('SELECT * FROM anchor_etfs WHERE ticker = ? LIMIT 1').bind(normalized).first<Record<string, unknown>>();
    return row ? this.mapAnchorEtfRow(row) : null;
  }

  async getAllSecurities(): Promise<Security[]> {
    if (!this.db) return (await loadSeedData()).SEED_SECURITIES;
    await this.init();
    const { results } = await this.db.prepare('SELECT * FROM securities ORDER BY market_cap_usd_billions DESC').all<Record<string, unknown>>();
    return results.map((r) => this.mapSecurityRow(r));
  }

  /** Single-security lookup by internal id or ShareClass FIGI (indexed unique columns). */
  async getSecurityByIdentifier(identifier: string): Promise<Security | null> {
    if (!this.db) return (await loadSeedData()).SEED_SECURITIES.find((s) => s.shareClassFigi === identifier || s.id === identifier) ?? null;
    await this.init();
    const row = await this.db
      .prepare('SELECT * FROM securities WHERE share_class_figi = ? OR id = ? LIMIT 1')
      .bind(identifier, identifier)
      .first<Record<string, unknown>>();
    return row ? this.mapSecurityRow(row) : null;
  }

  /**
   * Batch lookup by ShareClass FIGI or internal security ID, chunked at 50 identifiers
   * (<= 100 bound parameters per D1 statement). Returns matched securities in caller input
   * order while skipping missing records.
   */
  async getSecuritiesByIdentifiers(identifiers: string[]): Promise<Security[]> {
    if (identifiers.length === 0) return [];
    if (!this.db) {
      const { SEED_SECURITIES } = await loadSeedData();
      const byFigi = new Map(SEED_SECURITIES.map((s) => [s.shareClassFigi, s]));
      const byId = new Map(SEED_SECURITIES.map((s) => [s.id, s]));
      const matched: Security[] = [];
      for (const identifier of identifiers) {
        const sec = byFigi.get(identifier) ?? byId.get(identifier);
        if (sec) matched.push(sec);
      }
      return matched;
    }

    await this.init();
    const uniqueIdentifiers = Array.from(new Set(identifiers));
    const chunks: string[][] = [];
    for (let i = 0; i < uniqueIdentifiers.length; i += 50) {
      chunks.push(uniqueIdentifiers.slice(i, i + 50));
    }

    const db = this.db;
    const chunkResults = await Promise.all(
      chunks.map((chunk) => {
        const placeholders = chunk.map(() => '?').join(',');
        return db
          .prepare(
            `SELECT * FROM securities WHERE share_class_figi IN (${placeholders}) OR id IN (${placeholders})`,
          )
          .bind(...chunk, ...chunk)
          .all<Record<string, unknown>>();
      }),
    );

    const byFigi = new Map<string, Security>();
    const byId = new Map<string, Security>();
    for (const { results } of chunkResults) {
      for (const r of results) {
        const sec = this.mapSecurityRow(r);
        byFigi.set(sec.shareClassFigi, sec);
        byId.set(sec.id, sec);
      }
    }

    const matched: Security[] = [];
    for (const identifier of identifiers) {
      const sec = byFigi.get(identifier) ?? byId.get(identifier);
      if (sec) matched.push(sec);
    }
    return matched;
  }

  /** Batch lookup by internal security IDs, chunked to stay under SQLite bound-parameter limits. */
  async getSecuritiesByIds(securityIds: string[]): Promise<Security[]> {
    if (securityIds.length === 0) return [];
    if (!this.db) {
      const { SEED_SECURITIES } = await loadSeedData();
      const wanted = new Set(securityIds);
      return SEED_SECURITIES.filter((s) => wanted.has(s.id));
    }
    await this.init();
    const found: Security[] = [];
    for (let i = 0; i < securityIds.length; i += 500) {
      const chunk = securityIds.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await this.db
        .prepare(`SELECT * FROM securities WHERE id IN (${placeholders})`)
        .bind(...chunk)
        .all<Record<string, unknown>>();
      found.push(...results.map((r) => this.mapSecurityRow(r)));
    }
    return found;
  }

  /** Sector peer candidates ordered by market cap (uses idx_securities_sector). */
  async getSecuritiesBySector(gicsSector: string): Promise<Security[]> {
    if (!this.db) {
      const { SEED_SECURITIES } = await loadSeedData();
      return SEED_SECURITIES.filter((s) => s.gicsSector === gicsSector).sort(
        (a, b) => b.marketCapUsdBillions - a.marketCapUsdBillions,
      );
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT * FROM securities WHERE gics_sector = ? ORDER BY market_cap_usd_billions DESC')
      .bind(gicsSector)
      .all<Record<string, unknown>>();
    return results.map((r) => this.mapSecurityRow(r));
  }

  async getAllListings(): Promise<ExchangeListing[]> {
    if (!this.db) return (await loadSeedData()).SEED_LISTINGS;
    await this.init();
    const { results } = await this.db.prepare('SELECT * FROM exchange_listings').all<Record<string, unknown>>();
    return results.map((r) => this.mapListingRow(r));
  }

  async getListingsForSecurity(securityId: string): Promise<ExchangeListing[]> {
    if (!this.db) return (await loadSeedData()).SEED_LISTINGS.filter((l) => l.securityId === securityId);
    await this.init();
    const { results } = await this.db
      .prepare('SELECT * FROM exchange_listings WHERE security_id = ?')
      .bind(securityId)
      .all<Record<string, unknown>>();
    return results.map((r) => this.mapListingRow(r));
  }

  /** Batch listing lookup by security IDs, chunked for SQLite parameter limits. */
  async getListingsForSecurities(securityIds: string[]): Promise<ExchangeListing[]> {
    if (securityIds.length === 0) return [];
    if (!this.db) {
      const { SEED_LISTINGS } = await loadSeedData();
      const wanted = new Set(securityIds);
      return SEED_LISTINGS.filter((l) => wanted.has(l.securityId));
    }
    await this.init();
    const found: ExchangeListing[] = [];
    for (let i = 0; i < securityIds.length; i += 500) {
      const chunk = securityIds.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await this.db
        .prepare(`SELECT * FROM exchange_listings WHERE security_id IN (${placeholders})`)
        .bind(...chunk)
        .all<Record<string, unknown>>();
      found.push(...results.map((r) => this.mapListingRow(r)));
    }
    return found;
  }

  async getAllHoldings(): Promise<EtfHoldingSnapshot[]> {
    if (!this.db) return (await loadSeedData()).SEED_HOLDINGS;
    await this.init();
    const { results } = await this.db.prepare('SELECT * FROM etf_holding_snapshots').all<Record<string, unknown>>();
    return results.map((r) => this.mapHoldingRow(r));
  }

  async getHoldingsForSecurity(securityId: string): Promise<EtfHoldingSnapshot[]> {
    if (!this.db) {
      const { SEED_HOLDINGS } = await loadSeedData();
      return SEED_HOLDINGS.filter((h) => h.securityId === securityId).sort((a, b) => b.weightPct - a.weightPct);
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT * FROM etf_holding_snapshots WHERE security_id = ? ORDER BY weight_pct DESC')
      .bind(securityId)
      .all<Record<string, unknown>>();
    return results.map((r) => this.mapHoldingRow(r));
  }

  async getHoldingsForEtf(etfTicker: string, limit?: number): Promise<EtfHoldingSnapshot[]> {
    const normalized = etfTicker.trim().toUpperCase();
    const boundedLimit =
      limit !== undefined && Number.isInteger(limit) && limit > 0 ? limit : undefined;
    if (!this.db) {
      const { SEED_HOLDINGS } = await loadSeedData();
      const sorted = SEED_HOLDINGS.filter((h) => h.etfTicker.toUpperCase() === normalized).sort(
        (a, b) => b.weightPct - a.weightPct || a.securityId.localeCompare(b.securityId),
      );
      return boundedLimit !== undefined ? sorted.slice(0, boundedLimit) : sorted;
    }
    await this.init();
    const sql =
      boundedLimit !== undefined
        ? 'SELECT * FROM etf_holding_snapshots WHERE etf_ticker = ? ORDER BY weight_pct DESC, security_id ASC LIMIT ?'
        : 'SELECT * FROM etf_holding_snapshots WHERE etf_ticker = ? ORDER BY weight_pct DESC, security_id ASC';
    const stmt =
      boundedLimit !== undefined
        ? this.db.prepare(sql).bind(normalized, boundedLimit)
        : this.db.prepare(sql).bind(normalized);
    const { results } = await stmt.all<Record<string, unknown>>();
    return results.map((r) => this.mapHoldingRow(r));
  }

  /** Narrow anchor ETF metrics for overlap and Portfolio X-Ray analytics (avoids SELECT *). */
  async getAnchorEtfAnalytics(): Promise<AnchorEtfXRayMetrics[]> {
    if (!this.db) {
      const { SEED_ANCHOR_ETFS } = await loadSeedData();
      return SEED_ANCHOR_ETFS.map((e) => ({
        ticker: e.ticker,
        terPct: e.terPct,
        weightedPe: e.weightedPe,
        weightedPb: e.weightedPb,
      }));
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT ticker, ter_pct, weighted_pe, weighted_pb FROM anchor_etfs ORDER BY aum_billions_usd DESC')
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      ticker: String(r.ticker),
      terPct: Number(r.ter_pct),
      weightedPe: Number(r.weighted_pe),
      weightedPb: Number(r.weighted_pb),
    }));
  }

  /** Narrow 3-column holding weights across all ETFs for GET /api/etfs/overlap. */
  async getAllHoldingWeights(): Promise<HoldingWeightProjection[]> {
    if (!this.db) {
      const { SEED_HOLDINGS } = await loadSeedData();
      return SEED_HOLDINGS.map((h) => ({
        etfTicker: h.etfTicker,
        securityId: h.securityId,
        weightPct: h.weightPct,
      }));
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT etf_ticker, security_id, weight_pct FROM etf_holding_snapshots')
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      etfTicker: String(r.etf_ticker),
      securityId: String(r.security_id),
      weightPct: Number(r.weight_pct),
    }));
  }

  /** Narrow 3-column scalar security identity projection for GET /api/etfs/overlap (zero JSON.parse). */
  async getAllOverlapSecurities(): Promise<OverlapSecurityProjection[]> {
    if (!this.db) {
      const { SEED_SECURITIES } = await loadSeedData();
      return SEED_SECURITIES.map((s) => ({
        id: s.id,
        shareClassFigi: s.shareClassFigi,
        name: s.name,
      }));
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT id, share_class_figi, name FROM securities')
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      id: String(r.id),
      shareClassFigi: String(r.share_class_figi),
      name: String(r.name),
    }));
  }

  /** Narrow 3-column listing projection for primary ticker lookup on GET /api/etfs/overlap. */
  async getAllPrimaryListingRefs(): Promise<ListingRef[]> {
    if (!this.db) {
      const { SEED_LISTINGS } = await loadSeedData();
      return SEED_LISTINGS.map((l) => ({
        securityId: l.securityId,
        localTicker: l.localTicker,
        isPrimary: l.isPrimary,
      }));
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT security_id, local_ticker, is_primary FROM exchange_listings')
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      securityId: String(r.security_id),
      localTicker: String(r.local_ticker),
      isPrimary: Number(r.is_primary) === 1,
    }));
  }

  /** ETF-scoped 3-column holding weights for POST /api/etfs/xray (uses idx_holdings_etf). */
  async getHoldingsWeightsForEtfs(etfTickers: string[]): Promise<HoldingWeightProjection[]> {
    const normalized = [...new Set(etfTickers.map((t) => t.trim().toUpperCase()).filter(Boolean))];
    if (normalized.length === 0) return [];
    if (!this.db) {
      const wanted = new Set(normalized);
      const { SEED_HOLDINGS } = await loadSeedData();
      return SEED_HOLDINGS.filter((h) => wanted.has(h.etfTicker.toUpperCase())).map((h) => ({
        etfTicker: h.etfTicker,
        securityId: h.securityId,
        weightPct: h.weightPct,
      }));
    }
    await this.init();
    const placeholders = normalized.map(() => '?').join(',');
    const { results } = await this.db
      .prepare(
        `SELECT etf_ticker, security_id, weight_pct FROM etf_holding_snapshots WHERE etf_ticker IN (${placeholders})`,
      )
      .bind(...normalized)
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      etfTicker: String(r.etf_ticker),
      securityId: String(r.security_id),
      weightPct: Number(r.weight_pct),
    }));
  }

  /** ETF-scoped 8-column scalar security projection for POST /api/etfs/xray (zero JSON.parse). */
  async getXRaySecuritiesForEtfs(etfTickers: string[]): Promise<XRaySecurityProjection[]> {
    const normalized = [...new Set(etfTickers.map((t) => t.trim().toUpperCase()).filter(Boolean))];
    if (normalized.length === 0) return [];
    if (!this.db) {
      const wanted = new Set(normalized);
      const { SEED_HOLDINGS, SEED_SECURITIES } = await loadSeedData();
      const heldSecIds = new Set(
        SEED_HOLDINGS.filter((h) => wanted.has(h.etfTicker.toUpperCase())).map((h) => h.securityId),
      );
      return SEED_SECURITIES.filter((s) => heldSecIds.has(s.id)).map((s) => ({
        id: s.id,
        shareClassFigi: s.shareClassFigi,
        name: s.name,
        countryCode: s.countryCode,
        region: s.region,
        gicsSector: s.gicsSector,
        piotroskiFScore: s.piotroskiFScore,
        shareholderYieldPct: s.shareholderYieldPct,
      }));
    }
    await this.init();
    const placeholders = normalized.map(() => '?').join(',');
    const { results } = await this.db
      .prepare(
        `SELECT DISTINCT s.id, s.share_class_figi, s.name, s.country_code, s.region, s.gics_sector, s.piotroski_f_score, s.shareholder_yield_pct
         FROM securities s
         JOIN etf_holding_snapshots h ON h.security_id = s.id
         WHERE h.etf_ticker IN (${placeholders})`,
      )
      .bind(...normalized)
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      id: String(r.id),
      shareClassFigi: String(r.share_class_figi),
      name: String(r.name),
      countryCode: String(r.country_code),
      region: String(r.region) as Security['region'],
      gicsSector: String(r.gics_sector),
      piotroskiFScore: Number(r.piotroski_f_score),
      shareholderYieldPct: Number(r.shareholder_yield_pct),
    }));
  }

  /** ETF-scoped 3-column listing projection for primary ticker lookup on POST /api/etfs/xray. */
  async getPrimaryListingsForEtfs(etfTickers: string[]): Promise<ListingRef[]> {
    const normalized = [...new Set(etfTickers.map((t) => t.trim().toUpperCase()).filter(Boolean))];
    if (normalized.length === 0) return [];
    if (!this.db) {
      const wanted = new Set(normalized);
      const { SEED_HOLDINGS, SEED_LISTINGS } = await loadSeedData();
      const heldSecIds = new Set(
        SEED_HOLDINGS.filter((h) => wanted.has(h.etfTicker.toUpperCase())).map((h) => h.securityId),
      );
      return SEED_LISTINGS.filter((l) => heldSecIds.has(l.securityId)).map((l) => ({
        securityId: l.securityId,
        localTicker: l.localTicker,
        isPrimary: l.isPrimary,
      }));
    }
    await this.init();
    const placeholders = normalized.map(() => '?').join(',');
    const { results } = await this.db
      .prepare(
        `SELECT DISTINCT l.security_id, l.local_ticker, l.is_primary
         FROM exchange_listings l
         JOIN etf_holding_snapshots h ON h.security_id = l.security_id
         WHERE h.etf_ticker IN (${placeholders})`,
      )
      .bind(...normalized)
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      securityId: String(r.security_id),
      localTicker: String(r.local_ticker),
      isPrimary: Number(r.is_primary) === 1,
    }));
  }

  /** Slim ribbon payload for the 7-anchor ticker strip (avoids shipping the full pulse bundle). */
  async getAnchorEtfRibbon(): Promise<
    Array<Pick<AnchorEtf, 'ticker' | 'name' | 'priceUsd' | 'dayChangePct' | 'weightedPe'>>
  > {
    if (!this.db) {
      const { SEED_ANCHOR_ETFS } = await loadSeedData();
      return SEED_ANCHOR_ETFS.map((e) => ({
        ticker: e.ticker,
        name: e.name,
        priceUsd: e.priceUsd,
        dayChangePct: e.dayChangePct,
        weightedPe: e.weightedPe,
      }));
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT ticker, name, price_usd, day_change_pct, weighted_pe FROM anchor_etfs ORDER BY aum_billions_usd DESC')
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      ticker: String(r.ticker),
      name: String(r.name),
      priceUsd: Number(r.price_usd),
      dayChangePct: Number(r.day_change_pct),
      weightedPe: Number(r.weighted_pe),
    }));
  }

  /** Per-ETF GICS sector weights (SQL GROUP BY in D1; identical math over seed rows without a DB). */
  async getEtfSectorBreakdown(): Promise<Record<string, Array<{ sector: string; weightPct: number }>>> {
    if (!this.db) {
      const { SEED_HOLDINGS, SEED_SECURITIES } = await loadSeedData();
      const secMap = new Map(SEED_SECURITIES.map((s) => [s.id, s]));
      const byEtf = new Map<string, Map<string, number>>();
      const totals = new Map<string, number>();
      for (const h of SEED_HOLDINGS) {
        const sec = secMap.get(h.securityId);
        if (!sec) continue;
        const sectors = byEtf.get(h.etfTicker) ?? new Map<string, number>();
        sectors.set(sec.gicsSector, (sectors.get(sec.gicsSector) ?? 0) + h.weightPct);
        byEtf.set(h.etfTicker, sectors);
        totals.set(h.etfTicker, (totals.get(h.etfTicker) ?? 0) + h.weightPct);
      }
      const out: Record<string, Array<{ sector: string; weightPct: number }>> = {};
      for (const [ticker, sectors] of byEtf) {
        const total = totals.get(ticker) ?? 0;
        out[ticker] = Array.from(sectors.entries())
          .map(([sector, w]) => ({
            sector,
            weightPct: total > 0 ? Number(((w / total) * 100).toFixed(1)) : 0,
          }))
          .sort((a, b) => b.weightPct - a.weightPct);
      }
      return out;
    }
    await this.init();
    const [grouped, totals] = await Promise.all([
      this.db
        .prepare(
          `SELECT h.etf_ticker AS etf_ticker, s.gics_sector AS sector, SUM(h.weight_pct) AS weight_sum
           FROM etf_holding_snapshots h
           JOIN securities s ON s.id = h.security_id
           GROUP BY h.etf_ticker, s.gics_sector`,
        )
        .all<Record<string, unknown>>(),
      this.db
        .prepare('SELECT etf_ticker, SUM(weight_pct) AS total_weight FROM etf_holding_snapshots GROUP BY etf_ticker')
        .all<Record<string, unknown>>(),
    ]);
    const totalByEtf = new Map(totals.results.map((r) => [String(r.etf_ticker), Number(r.total_weight)]));
    const out: Record<string, Array<{ sector: string; weightPct: number }>> = {};
    for (const r of grouped.results) {
      const ticker = String(r.etf_ticker);
      const weightSum = Number(r.weight_sum);
      const total = totalByEtf.get(ticker) ?? 0;
      (out[ticker] ??= []).push({
        sector: String(r.sector),
        weightPct: total > 0 ? Number(((weightSum / total) * 100).toFixed(1)) : 0,
      });
    }
    for (const rows of Object.values(out)) rows.sort((a, b) => b.weightPct - a.weightPct);
    return out;
  }

  /** Indexed holdings count per anchor ETF ticker. */
  async getEtfHoldingsCounts(): Promise<Record<string, number>> {
    if (!this.db) {
      const { SEED_HOLDINGS } = await loadSeedData();
      const counts: Record<string, number> = {};
      for (const h of SEED_HOLDINGS) counts[h.etfTicker] = (counts[h.etfTicker] ?? 0) + 1;
      return counts;
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT etf_ticker, COUNT(*) AS cnt FROM etf_holding_snapshots GROUP BY etf_ticker')
      .all<Record<string, unknown>>();
    const counts: Record<string, number> = {};
    for (const r of results) counts[String(r.etf_ticker)] = Number(r.cnt);
    return counts;
  }

  /** Securities held by at least `minOverlap` anchor ETFs, consensus-sorted. */
  async getConsensusSecurities(minOverlap = 3): Promise<Security[]> {
    if (!this.db) {
      const { SEED_SECURITIES } = await loadSeedData();
      return SEED_SECURITIES.filter((s) => s.etfOverlapCount >= minOverlap).sort(
        (a, b) => b.etfOverlapCount - a.etfOverlapCount || b.marketCapUsdBillions - a.marketCapUsdBillions,
      );
    }
    await this.init();
    const { results } = await this.db
      .prepare(
        'SELECT * FROM securities WHERE etf_overlap_count >= ? ORDER BY etf_overlap_count DESC, market_cap_usd_billions DESC',
      )
      .bind(minOverlap)
      .all<Record<string, unknown>>();
    return results.map((r) => this.mapSecurityRow(r));
  }

  /** Batch holdings lookup by security IDs, chunked for SQLite parameter limits. */
  async getHoldingsForSecurities(securityIds: string[]): Promise<EtfHoldingSnapshot[]> {
    if (securityIds.length === 0) return [];
    if (!this.db) {
      const { SEED_HOLDINGS } = await loadSeedData();
      const wanted = new Set(securityIds);
      return SEED_HOLDINGS.filter((h) => wanted.has(h.securityId));
    }
    await this.init();
    const found: EtfHoldingSnapshot[] = [];
    for (let i = 0; i < securityIds.length; i += 500) {
      const chunk = securityIds.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await this.db
        .prepare(`SELECT * FROM etf_holding_snapshots WHERE security_id IN (${placeholders})`)
        .bind(...chunk)
        .all<Record<string, unknown>>();
      found.push(...results.map((r) => this.mapHoldingRow(r)));
    }
    return found;
  }

  async getRebalancingDiffs(etfTicker?: string): Promise<RebalancingDiff[]> {
    const normalized = etfTicker?.trim().toUpperCase();
    if (!this.db) {
      const { SEED_REBALANCING_DIFFS } = await loadSeedData();
      const diffs = normalized ? SEED_REBALANCING_DIFFS.filter((d) => d.etfTicker.toUpperCase() === normalized) : SEED_REBALANCING_DIFFS;
      return [...diffs].sort((a, b) => b.detectedDate.localeCompare(a.detectedDate));
    }
    await this.init();
    const stmt = normalized
      ? this.db.prepare('SELECT * FROM rebalancing_diffs WHERE etf_ticker = ? ORDER BY detected_date DESC').bind(normalized)
      : this.db.prepare('SELECT * FROM rebalancing_diffs ORDER BY detected_date DESC');
    const { results } = await stmt.all<Record<string, unknown>>();
    return results.map((r) => this.mapDiffRow(r));
  }

  async getRebalancingDiffsForSecurity(securityId: string): Promise<RebalancingDiff[]> {
    if (!this.db) {
      const { SEED_REBALANCING_DIFFS } = await loadSeedData();
      return SEED_REBALANCING_DIFFS.filter((d) => d.securityId === securityId).sort((a, b) =>
        b.detectedDate.localeCompare(a.detectedDate),
      );
    }
    await this.init();
    const { results } = await this.db
      .prepare('SELECT * FROM rebalancing_diffs WHERE security_id = ? ORDER BY detected_date DESC')
      .bind(securityId)
      .all<Record<string, unknown>>();
    return results.map((r) => this.mapDiffRow(r));
  }

  async getNewsClusters(filterOrSecurityId?: string | NewsClusterQuery): Promise<NewsEventCluster[]> {
    const query = normalizeNewsClusterQuery(filterOrSecurityId);
    if (!this.db) {
      const filtered = await filterSeedNewsClusters(query);
      return query.limit !== undefined ? filtered.slice(0, query.limit) : filtered;
    }
    await this.init();
    const { whereSql, params } = buildNewsClusterWhereClause(query);
    const limitSql = query.limit !== undefined ? ' LIMIT ?' : '';
    const sql = `SELECT ${NEWS_CLUSTER_COLUMNS} FROM news_event_clusters${whereSql} ORDER BY last_updated_at DESC${limitSql}`;
    const boundParams = query.limit !== undefined ? [...params, query.limit] : params;
    const stmt = boundParams.length > 0 ? this.db.prepare(sql).bind(...boundParams) : this.db.prepare(sql);
    const { results: clusterRows } = await stmt.all<Record<string, unknown>>();

    if (clusterRows.length === 0) {
      return [];
    }

    // Fetch source articles only for the bounded set of returned clusters: a single
    // IN (...) query for default page sizes, or parallel bounded chunks when larger.
    const clusterIds = clusterRows.map((r) => String(r.id));
    const chunks: string[][] = [];
    for (let i = 0; i < clusterIds.length; i += SOURCE_ARTICLE_CHUNK_SIZE) {
      chunks.push(clusterIds.slice(i, i + SOURCE_ARTICLE_CHUNK_SIZE));
    }
    const db = this.db;
    const chunkResults = await Promise.all(
      chunks.map((chunk) => {
        const placeholders = chunk.map(() => '?').join(',');
        return db
          .prepare(`SELECT ${NEWS_SOURCE_ARTICLE_COLUMNS} FROM news_source_articles WHERE cluster_id IN (${placeholders})`)
          .bind(...chunk)
          .all<Record<string, unknown>>();
      }),
    );

    const sourcesByCluster = new Map<string, NewsSourceArticle[]>();
    for (const { results } of chunkResults) {
      for (const s of results) {
        const cid = String(s.cluster_id);
        const list = sourcesByCluster.get(cid) ?? [];
        list.push({
          id: String(s.id),
          clusterId: cid,
          title: String(s.title),
          shortSnippet: String(s.short_snippet),
          canonicalUrl: String(s.canonical_url),
          sourceDomain: String(s.source_domain),
          language: String(s.language),
          publishedAt: String(s.published_at),
        });
        sourcesByCluster.set(cid, list);
      }
    }

    return clusterRows.map((r) => ({
      id: String(r.id),
      primarySecurityId: String(r.primary_security_id),
      primaryTicker: String(r.primary_ticker),
      securityName: String(r.security_name),
      shareClassFigi: String(r.share_class_figi),
      countryCode: String(r.country_code),
      englishHeadline: String(r.english_headline),
      catalystType: String(r.catalyst_type) as NewsEventCluster['catalystType'],
      sentimentScore: Number(r.sentiment_score),
      fundamentalImpact: String(r.fundamental_impact) as NewsEventCluster['fundamentalImpact'],
      valueFactorAffected: String(r.value_factor_affected) as NewsEventCluster['valueFactorAffected'],
      aiSummaryBullets: JSON.parse(String(r.ai_summary_bullets_json)) as string[],
      aiProvenance: JSON.parse(String(r.ai_provenance_json)) as NewsEventCluster['aiProvenance'],
      firstSeenAt: String(r.first_seen_at),
      lastUpdatedAt: String(r.last_updated_at),
      sources: sourcesByCluster.get(String(r.id)) ?? [],
    }));
  }

  async countNewsClusters(filterOrSecurityId?: string | NewsClusterQuery): Promise<number> {
    const query = normalizeNewsClusterQuery(filterOrSecurityId);
    if (!this.db) {
      return (await filterSeedNewsClusters(query)).length;
    }
    await this.init();
    const { whereSql, params } = buildNewsClusterWhereClause(query);
    const sql = `SELECT COUNT(*) AS cnt FROM news_event_clusters${whereSql}`;
    const stmt = params.length > 0 ? this.db.prepare(sql).bind(...params) : this.db.prepare(sql);
    const row = await stmt.first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  }

  async getFilings(filterOrSecurityId?: string | FilingQuery, limitArg?: number): Promise<RegulatoryFiling[]> {
    const query = normalizeFilingQuery(filterOrSecurityId, limitArg);
    if (!this.db) {
      const filtered = await filterSeedFilings(query);
      return query.limit !== undefined ? filtered.slice(0, query.limit) : filtered;
    }
    await this.init();
    const { whereSql, params } = buildFilingWhereClause(query);
    const limitSql = query.limit !== undefined ? ' LIMIT ?' : '';
    const sql = `SELECT ${REGULATORY_FILING_COLUMNS} FROM regulatory_filings${whereSql} ORDER BY filed_at DESC${limitSql}`;
    const boundParams = query.limit !== undefined ? [...params, query.limit] : params;
    const stmt = boundParams.length > 0 ? this.db.prepare(sql).bind(...boundParams) : this.db.prepare(sql);
    const { results } = await stmt.all<Record<string, unknown>>();
    return results.map((r) => ({
      id: String(r.id),
      securityId: String(r.security_id),
      shareClassFigi: String(r.share_class_figi),
      primaryTicker: String(r.primary_ticker),
      securityName: String(r.security_name),
      countryCode: String(r.country_code),
      regime: String(r.regime) as RegulatoryFiling['regime'],
      docCode: String(r.doc_code),
      title: String(r.title),
      filedAt: String(r.filed_at),
      sourceUrl: String(r.source_url),
      catalystTag: String(r.catalyst_tag) as RegulatoryFiling['catalystTag'],
      insiderClusterCount: r.insider_cluster_count !== null && r.insider_cluster_count !== undefined ? Number(r.insider_cluster_count) : undefined,
      aiSummary: String(r.ai_summary),
      aiProvenance: JSON.parse(String(r.ai_provenance_json)) as RegulatoryFiling['aiProvenance'],
    }));
  }

  async countFilings(filterOrSecurityId?: string | FilingQuery): Promise<number> {
    const query = normalizeFilingQuery(filterOrSecurityId);
    if (!this.db) {
      return (await filterSeedFilings(query)).length;
    }
    await this.init();
    const { whereSql, params } = buildFilingWhereClause(query);
    const sql = `SELECT COUNT(*) AS cnt FROM regulatory_filings${whereSql}`;
    const stmt = params.length > 0 ? this.db.prepare(sql).bind(...params) : this.db.prepare(sql);
    const row = await stmt.first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  }

  /**
   * Track B4: filing facet counts (regime / catalyst / country) for the current
   * search/filter context. Each facet applies every active filter except its own
   * dimension so the counts remain useful for switching between facet values.
   */
  async getFilingFacets(query: FilingQuery = {}): Promise<FilingFacets> {
    if (!this.db) {
      const countBy = async (
        pick: (f: RegulatoryFiling) => string,
        omit: 'regime' | 'catalystType' | 'country',
      ) => {
        const scoped = await filterSeedFilings({ ...query, [omit]: undefined });
        const counts: Record<string, number> = {};
        for (const f of scoped) {
          const key = pick(f);
          counts[key] = (counts[key] ?? 0) + 1;
        }
        return counts;
      };
      return {
        regimes: await countBy((f) => f.regime, 'regime'),
        catalystTypes: await countBy((f) => f.catalystTag, 'catalystType'),
        countries: await countBy((f) => f.countryCode, 'country'),
      };
    }
    await this.init();
    const groupCounts = async (column: string, omit: 'regime' | 'catalystType' | 'country') => {
      const { whereSql, params } = buildFilingWhereClause(query, omit);
      const sql = `SELECT ${column} AS value, COUNT(*) AS facet_cnt FROM regulatory_filings${whereSql} GROUP BY ${column}`;
      const stmt = params.length > 0 ? this.db!.prepare(sql).bind(...params) : this.db!.prepare(sql);
      const { results } = await stmt.all<{ value: string; facet_cnt: number }>();
      const counts: Record<string, number> = {};
      for (const row of results) counts[String(row.value)] = Number(row.facet_cnt);
      return counts;
    };
    const [regimes, catalystTypes, countries] = await Promise.all([
      groupCounts('regime', 'regime'),
      groupCounts('catalyst_tag', 'catalystType'),
      groupCounts('country_code', 'country'),
    ]);
    return { regimes, catalystTypes, countries };
  }

  async getValueTrapReports(): Promise<Map<string, ValueTrapReport>> {
    if (!this.db) {
      const { SEED_VALUE_TRAP_REPORTS } = await loadSeedData();
      return new Map(SEED_VALUE_TRAP_REPORTS.map((r) => [r.securityId, r]));
    }
    await this.init();
    const { results } = await this.db.prepare('SELECT security_id, report_json FROM value_trap_reports').all<Record<string, unknown>>();
    const map = new Map<string, ValueTrapReport>();
    for (const r of results) {
      map.set(String(r.security_id), JSON.parse(String(r.report_json)) as ValueTrapReport);
    }
    return map;
  }

  /** Targeted report lookup for a subset of securities (chunked IN queries). */
  async getValueTrapReportsForSecurities(securityIds: string[]): Promise<Map<string, ValueTrapReport>> {
    const map = new Map<string, ValueTrapReport>();
    if (securityIds.length === 0) return map;
    if (!this.db) {
      const { SEED_VALUE_TRAP_REPORTS } = await loadSeedData();
      const wanted = new Set(securityIds);
      for (const report of SEED_VALUE_TRAP_REPORTS) {
        if (wanted.has(report.securityId)) map.set(report.securityId, report);
      }
      return map;
    }
    await this.init();
    for (let i = 0; i < securityIds.length; i += 500) {
      const chunk = securityIds.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await this.db
        .prepare(`SELECT security_id, report_json FROM value_trap_reports WHERE security_id IN (${placeholders})`)
        .bind(...chunk)
        .all<Record<string, unknown>>();
      for (const r of results) {
        map.set(String(r.security_id), JSON.parse(String(r.report_json)) as ValueTrapReport);
      }
    }
    return map;
  }

  async getValueTrapReport(securityId: string): Promise<ValueTrapReport | null> {
    const reports = await this.getValueTrapReportsForSecurities([securityId]);
    return reports.get(securityId) ?? null;
  }

  /**
   * Scalar thesis_status lookup without selecting or JSON-parsing report_json blobs.
   * When securityIds is omitted, returns all stored statuses; when provided, chunks IN clauses at 500 IDs.
   */
  async getThesisStatusMap(securityIds?: string[]): Promise<Map<string, ThesisStatus>> {
    const map = new Map<string, ThesisStatus>();
    if (securityIds !== undefined && securityIds.length === 0) return map;

    if (!this.db) {
      const { SEED_VALUE_TRAP_REPORTS } = await loadSeedData();
      if (securityIds === undefined) {
        for (const report of SEED_VALUE_TRAP_REPORTS) {
          map.set(report.securityId, report.thesisStatus);
        }
        return map;
      }
      const wanted = new Set(securityIds);
      for (const report of SEED_VALUE_TRAP_REPORTS) {
        if (wanted.has(report.securityId)) {
          map.set(report.securityId, report.thesisStatus);
        }
      }
      return map;
    }

    await this.init();
    if (securityIds === undefined) {
      const { results } = await this.db
        .prepare('SELECT security_id, thesis_status FROM value_trap_reports')
        .all<Record<string, unknown>>();
      for (const r of results) {
        map.set(String(r.security_id), String(r.thesis_status) as ThesisStatus);
      }
      return map;
    }

    for (let i = 0; i < securityIds.length; i += 500) {
      const chunk = securityIds.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await this.db
        .prepare(`SELECT security_id, thesis_status FROM value_trap_reports WHERE security_id IN (${placeholders})`)
        .bind(...chunk)
        .all<Record<string, unknown>>();
      for (const r of results) {
        map.set(String(r.security_id), String(r.thesis_status) as ThesisStatus);
      }
    }
    return map;
  }

  /**
   * Lean projection for GET /api/pulse treemap, movers, and KPI leaders.
   * Joins securities with each security's primary listing (is_primary = 1, or first listing)
   * in a single SQL query and omits securities without any listing.
   */
  async getPulseTreemapSecurities(): Promise<PulseTreemapSecurity[]> {
    if (!this.db) {
      const { SEED_LISTINGS, SEED_SECURITIES } = await loadSeedData();
      const primaryTickerBySec = buildPrimaryTickerMap(SEED_LISTINGS);
      const rows: PulseTreemapSecurity[] = [];
      for (const sec of SEED_SECURITIES) {
        const localTicker = primaryTickerBySec.get(sec.id);
        if (!localTicker) continue;
        rows.push({
          shareClassFigi: sec.shareClassFigi,
          name: sec.name,
          countryCode: sec.countryCode,
          region: sec.region,
          gicsSector: sec.gicsSector,
          etfOverlapCount: sec.etfOverlapCount,
          piotroskiFScore: sec.piotroskiFScore,
          fwdPe: sec.fwdPe,
          shareholderYieldPct: sec.shareholderYieldPct,
          marketCapUsdBillions: sec.marketCapUsdBillions,
          dayChangePct: sec.dayChangePct,
          primaryListing: { localTicker },
        });
      }
      rows.sort((a, b) => b.marketCapUsdBillions - a.marketCapUsdBillions);
      return rows;
    }

    await this.init();
    const { results } = await this.db
      .prepare(
        `SELECT
          s.share_class_figi,
          s.name,
          s.country_code,
          s.region,
          s.gics_sector,
          s.etf_overlap_count,
          s.piotroski_f_score,
          s.fwd_pe,
          s.shareholder_yield_pct,
          s.market_cap_usd_billions,
          s.day_change_pct,
          l.local_ticker AS primary_local_ticker
        FROM securities s
        INNER JOIN (
          SELECT
            security_id,
            local_ticker,
            ROW_NUMBER() OVER (
              PARTITION BY security_id
              ORDER BY is_primary DESC, rowid ASC
            ) AS rn
          FROM exchange_listings
        ) l ON l.security_id = s.id AND l.rn = 1
        ORDER BY s.market_cap_usd_billions DESC`,
      )
      .all<Record<string, unknown>>();

    return results.map((r) => ({
      shareClassFigi: String(r.share_class_figi),
      name: String(r.name),
      countryCode: String(r.country_code),
      region: String(r.region) as RegionGroup,
      gicsSector: String(r.gics_sector),
      etfOverlapCount: Number(r.etf_overlap_count),
      piotroskiFScore: Number(r.piotroski_f_score),
      fwdPe: Number(r.fwd_pe),
      shareholderYieldPct: Number(r.shareholder_yield_pct),
      marketCapUsdBillions: Number(r.market_cap_usd_billions),
      dayChangePct: Number(r.day_change_pct),
      primaryListing: {
        localTicker: String(r.primary_local_ticker),
      },
    }));
  }

  async getGlobalBriefing(): Promise<DailyBriefing> {
    if (!this.db) return (await loadSeedData()).SEED_DAILY_BRIEFINGS[0];
    await this.init();
    const row = await this.db.prepare("SELECT * FROM daily_briefings WHERE scope = 'GLOBAL_ROTATION' ORDER BY as_of_date DESC, rowid DESC LIMIT 1").first<Record<string, unknown>>();
    if (!row) return (await loadSeedData()).SEED_DAILY_BRIEFINGS[0];
    return {
      id: String(row.id),
      scope: String(row.scope),
      title: String(row.title),
      summary: String(row.summary),
      keyTakeaways: JSON.parse(String(row.key_takeaways_json)) as string[],
      sessionHighlights: JSON.parse(String(row.session_highlights_json)) as DailyBriefing['sessionHighlights'],
      aiProvenance: JSON.parse(String(row.ai_provenance_json)) as DailyBriefing['aiProvenance'],
      asOfDate: String(row.as_of_date),
    };
  }

  async getScreenerRows(query: ScreenerQuery, fxRates: Record<string, number> = SEED_ECB_RATE_MAP): Promise<ScreenerRow[]> {
    const [securities, listings, holdings, thesisStatuses] = await Promise.all([
      this.getAllSecurities(),
      this.getAllListings(),
      this.getAllHoldings(),
      this.getThesisStatusMap(),
    ]);

    const listingBySec = new Map<string, ExchangeListing>();
    for (const l of listings) {
      if (l.isPrimary || !listingBySec.has(l.securityId)) {
        listingBySec.set(l.securityId, l);
      }
    }

    const holdingsBySec = new Map<string, Array<{ etfTicker: string; weightPct: number }>>();
    for (const h of holdings) {
      const list = holdingsBySec.get(h.securityId) ?? [];
      list.push({ etfTicker: h.etfTicker, weightPct: h.weightPct });
      holdingsBySec.set(h.securityId, list);
    }

    const rows: ScreenerRow[] = [];
    for (const sec of securities) {
      const primary = listingBySec.get(sec.id);
      if (!primary) continue;
      const etfMemberships = holdingsBySec.get(sec.id) ?? [];
      const thesisStatus: ThesisStatus = thesisStatuses.get(sec.id) ?? 'intact';

      if (query.countries && query.countries.length > 0 && !query.countries.includes(sec.countryCode)) continue;
      if (query.sectors && query.sectors.length > 0 && !query.sectors.includes(sec.gicsSector)) continue;
      if (query.regions && query.regions.length > 0 && !query.regions.includes(sec.region)) continue;
      if (query.etfs && query.etfs.length > 0 && !etfMemberships.some((m) => query.etfs!.includes(m.etfTicker))) continue;
      if (query.styles && query.styles.length > 0 && !query.styles.some((s) => sec.valueStyleTags.includes(s))) continue;
      if (query.minOverlap !== undefined && sec.etfOverlapCount < query.minOverlap) continue;
      if (query.minFScore !== undefined && sec.piotroskiFScore < query.minFScore) continue;
      if (query.maxFwdPe !== undefined && sec.fwdPe > query.maxFwdPe) continue;
      if (query.maxPb !== undefined && sec.pbRatio > query.maxPb) continue;
      if (query.minFcfYield !== undefined && sec.fcfYieldPct < query.minFcfYield) continue;
      if (query.minShareholderYield !== undefined && sec.shareholderYieldPct < query.minShareholderYield) continue;
      if (query.thesisStatus && thesisStatus !== query.thesisStatus) continue;
      if (query.watchlistOnly) {
        const wlSet = new Set(query.watchlistFigis ?? []);
        if (!wlSet.has(sec.shareClassFigi)) continue;
      }
      if (query.q && query.q.trim()) {
        const needle = query.q.trim().toLowerCase();
        const hay = `${sec.name} ${primary.localTicker} ${sec.shareClassFigi} ${sec.gicsSector} ${sec.countryCode}`.toLowerCase();
        if (!hay.includes(needle)) continue;
      }

      const gbpNorm = normalizeLondonPence(primary.lastPrice, primary.currency);
      const displayCurrency = query.currency === 'USD' ? 'USD' : primary.currency;
      const displayPrice =
        query.currency === 'USD'
          ? Number(convertCurrency(primary.lastPrice, primary.currency, 'USD', fxRates).toFixed(2))
          : primary.lastPrice;

      rows.push({
        ...sec,
        primaryListing: primary,
        etfMemberships: etfMemberships.sort((a, b) => b.weightPct - a.weightPct),
        thesisStatus,
        displayPrice,
        displayCurrency,
        normalizedGbpPrice: gbpNorm.wasPence ? gbpNorm.price : undefined,
      });
    }

    const sortBy = query.sortBy ?? 'marketCapUsdBillions';
    const dir = query.sortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => (a[sortBy] - b[sortBy]) * dir);
    return rows;
  }

  /**
   * Batched OHLCV loader for multiple listings: verifies/seeds all unverified listings in
   * one grouped check, then fetches daily_bars in 50-ID chunks ordered by (listing_id, timestamp_sec).
   */
  private allowSyntheticBars(): boolean {
    // Benchmark Track A1: the production edge must never synthesize market data at request time.
    return this.env ? this.env.ENVIRONMENT !== 'production' : true;
  }

  private async loadBarsForListings(
    listings: ExchangeListing[],
    allowSyntheticBars: boolean,
  ): Promise<Map<string, DailyBar[]>> {
    const uniqueListings = new Map<string, ExchangeListing>();
    for (const listing of listings) {
      if (!uniqueListings.has(listing.id)) {
        uniqueListings.set(listing.id, listing);
      }
    }
    const barsByListing = new Map<string, DailyBar[]>();
    if (uniqueListings.size === 0) return barsByListing;

    if (this.db) {
      const listingIds = Array.from(uniqueListings.keys());
      await ensureBarsForListings(this.db, listingIds, { allowSyntheticBars });

      for (const id of listingIds) {
        barsByListing.set(id, []);
      }

      const chunks: string[][] = [];
      for (let i = 0; i < listingIds.length; i += 50) {
        chunks.push(listingIds.slice(i, i + 50));
      }

      const db = this.db;
      const chunkResults = await Promise.all(
        chunks.map((chunk) => {
          const placeholders = chunk.map(() => '?').join(',');
          return db
            .prepare(
              `SELECT * FROM daily_bars WHERE listing_id IN (${placeholders}) ORDER BY listing_id ASC, timestamp_sec ASC`,
            )
            .bind(...chunk)
            .all<Record<string, unknown>>();
        }),
      );

      for (const { results } of chunkResults) {
        for (const r of results) {
          const listingId = String(r.listing_id);
          const list = barsByListing.get(listingId) ?? [];
          list.push({
            listingId,
            timestampSec: Number(r.timestamp_sec),
            open: Number(r.open),
            high: Number(r.high),
            low: Number(r.low),
            close: Number(r.close),
            volume: Number(r.volume),
          });
          barsByListing.set(listingId, list);
        }
      }
      return barsByListing;
    }

    if (!allowSyntheticBars) {
      // Production edge without a D1 binding must not fall back to synthetic bars either.
      return barsByListing;
    }

    const { generateDeterministicBarsForListing } = await loadSeedData();
    for (const [id, listing] of uniqueListings) {
      barsByListing.set(id, generateDeterministicBarsForListing(listing, 180));
    }
    return barsByListing;
  }

  async getBarsAndMarkers(
    figi: string,
    listingIdParam?: string,
    range: '1M' | '3M' | '6M' | '1Y' = '6M',
    benchmarkEtf?: string,
    beforeSec?: number,
  ): Promise<{
    listing: ExchangeListing;
    bars: DailyBar[];
    markers: ChartEventMarker[];
    sma20: SmaPoint[];
    sma50: SmaPoint[];
    range52w: Range52W;
    benchmarkSeries: { etfTicker: string; points: NormalizedReturnPoint[] } | null;
    dataStatus: 'live' | 'stale_seed' | 'none';
    hasMore?: boolean;
  } | null> {
    const normalizedBenchmarkEtf = benchmarkEtf?.trim() ? benchmarkEtf.trim().toUpperCase() : undefined;

    // Wave 1: resolve target security and optional top-12 ETF benchmark holdings in parallel
    const [sec, etfHoldings] = await Promise.all([
      this.getSecurityByIdentifier(figi),
      normalizedBenchmarkEtf ? this.getHoldingsForEtf(normalizedBenchmarkEtf, 12) : Promise.resolve([]),
    ]);
    if (!sec) return null;

    // Wave 2: batch all needed listings alongside event metadata queries
    const listingSecurityIds = Array.from(new Set([sec.id, ...etfHoldings.map((h) => h.securityId)]));
    const listingsPromise = this.getListingsForSecurities(listingSecurityIds);
    const filingsPromise = this.getFilings(sec.id);
    const newsPromise = this.getNewsClusters(sec.id);
    const diffsPromise = this.getRebalancingDiffsForSecurity(sec.id);

    let allListings: ExchangeListing[];
    try {
      allListings = await listingsPromise;
    } catch (err) {
      await Promise.allSettled([filingsPromise, newsPromise, diffsPromise]);
      throw err;
    }

    const secListings = allListings.filter((l) => l.securityId === sec.id);
    const primaryBySec = buildPrimaryListingMap(allListings);
    const listing =
      (listingIdParam ? secListings.find((l) => l.id === listingIdParam) : undefined) ??
      primaryBySec.get(sec.id);
    if (!listing) {
      await Promise.allSettled([filingsPromise, newsPromise, diffsPromise]);
      return null;
    }

    const requiredListings = new Map<string, ExchangeListing>();
    requiredListings.set(listing.id, listing);
    for (const h of etfHoldings) {
      const constituentListing = primaryBySec.get(h.securityId);
      if (constituentListing) {
        requiredListings.set(constituentListing.id, constituentListing);
      }
    }

    // Wave 3 (cold: Waves 3-4): load target + constituent bars in one batch while event queries finish
    const [barsByListing, filings, news, diffs] = await Promise.all([
      this.loadBarsForListings(Array.from(requiredListings.values()), this.allowSyntheticBars()),
      filingsPromise,
      newsPromise,
      diffsPromise,
    ]);

    const allBars = barsByListing.get(listing.id) ?? [];
    const limitByRange: Record<string, number> = { '1M': 22, '3M': 65, '6M': 130, '1Y': 180 };
    const sliceLen = limitByRange[range] ?? 130;
    // Track C3: `before` returns the previous page of older bars (ascending) for
    // incremental chart prepend; normal requests keep the fixed range slice.
    const HISTORY_PAGE_SIZE = 120;
    let bars: DailyBar[];
    let hasMore = false;
    if (beforeSec !== undefined) {
      const older = allBars.filter((b) => b.timestampSec < beforeSec);
      hasMore = older.length > HISTORY_PAGE_SIZE;
      bars = older.slice(-HISTORY_PAGE_SIZE);
    } else {
      bars = allBars.slice(-sliceLen);
    }
    const minTs = bars.length > 0 ? bars[0].timestampSec : 0;
    const maxTs = bars.length > 0 ? bars[bars.length - 1].timestampSec : 0;

    // Benchmark Track A1: label bars whose newest candle still sits on the deterministic
    // seed end date (seedData generator hardcodes 2026-12-04) so stale synthetic series
    // are never mistaken for live provider data.
    const lastBarTs = allBars.length > 0 ? allBars[allBars.length - 1].timestampSec : 0;
    const seedEndSec = Math.floor(Date.parse(`${SEED_BARS_END_DATE_ISO}T00:00:00.000Z`) / 1000);
    const dataStatus: 'live' | 'stale_seed' | 'none' =
      allBars.length === 0 ? 'none' : lastBarTs <= seedEndSec ? 'stale_seed' : 'live';

    const sma20 = computeSmaSeries(allBars, 20).filter(
      (p) => p.timestampSec >= minTs && p.timestampSec <= maxTs,
    );
    const sma50 = computeSmaSeries(allBars, 50).filter(
      (p) => p.timestampSec >= minTs && p.timestampSec <= maxTs,
    );
    const range52w = computeRange52W(allBars);

    let benchmarkSeries: { etfTicker: string; points: NormalizedReturnPoint[] } | null = null;
    if (beforeSec === undefined && normalizedBenchmarkEtf && etfHoldings.length > 0) {
      const barsBySec = new Map<string, DailyBar[]>();
      for (const h of etfHoldings) {
        const p = primaryBySec.get(h.securityId);
        if (!p) continue;
        const constituentBars = barsByListing.get(p.id) ?? [];
        barsBySec.set(h.securityId, constituentBars.slice(-sliceLen));
      }
      const points = computeEtfBenchmarkBars(etfHoldings, barsBySec);
      if (points.length > 0) {
        benchmarkSeries = { etfTicker: normalizedBenchmarkEtf, points };
      }
    }

    const barTimes = bars.map((b) => b.timestampSec);

    const snapToNearestBarTime = (isoDate: string): number | null => {
      if (barTimes.length === 0) return null;
      const target = Math.floor(Date.parse(isoDate) / 1000);
      let best = barTimes[barTimes.length - 1];
      let bestDist = Infinity;
      for (const t of barTimes) {
        const d = Math.abs(t - target);
        if (d < bestDist) {
          bestDist = d;
          best = t;
        }
      }
      return best;
    };

    const markers: ChartEventMarker[] = [];

    for (const f of filings.filter((item) => item.securityId === sec.id)) {
      const time = snapToNearestBarTime(f.filedAt);
      if (!time) continue;
      markers.push({
        time,
        position: 'belowBar',
        color: '#1D4ED8',
        shape: 'arrowUp',
        text: `${f.regime.replace('_', ' ')} ${f.docCode}`,
        category: 'filing',
      });
    }

    for (const d of diffs.filter((item) => item.securityId === sec.id)) {
      const time = snapToNearestBarTime(d.detectedDate);
      if (!time) continue;
      markers.push({
        time,
        position: 'aboveBar',
        color: d.weightDeltaPct >= 0 ? '#15803D' : '#B91C1C',
        shape: 'square',
        text: `${d.etfTicker} ${d.changeType === 'ADDED' ? 'Added' : `${d.weightDeltaPct > 0 ? '+' : ''}${d.weightDeltaPct}%`}`,
        category: 'rebalancing',
      });
    }

    for (const n of news.filter((item) => item.primarySecurityId === sec.id)) {
      const time = snapToNearestBarTime(n.firstSeenAt);
      if (!time) continue;
      markers.push({
        time,
        position: n.fundamentalImpact === 'negative' ? 'aboveBar' : 'belowBar',
        color: n.fundamentalImpact === 'negative' ? '#B91C1C' : '#4338CA',
        shape: 'circle',
        text: n.catalystType.replace('_', ' ').toUpperCase(),
        category: n.catalystType === 'buyback' ? 'buyback' : 'catalyst',
      });
    }

    // Deduplicate markers on identical timestamps & sort strictly ascending
    const seen = new Set<string>();
    const uniqueMarkers = markers
      .sort((a, b) => a.time - b.time)
      .filter((m) => {
        const key = `${m.time}-${m.category}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

    return {
      listing,
      bars,
      markers: uniqueMarkers,
      sma20,
      sma50,
      range52w,
      benchmarkSeries,
      dataStatus,
      ...(beforeSec !== undefined ? { hasMore } : {}),
    };
  }

  async getCompareBundle(
    figis: string[],
    range: '1M' | '3M' | '6M' | '1Y' = '6M',
  ): Promise<CompareSecurityItem[]> {
    const limitByRange: Record<string, number> = { '1M': 22, '3M': 65, '6M': 130, '1Y': 180 };
    const sliceLen = limitByRange[range] ?? 130;

    // Wave 1: resolve all requested securities in one batched query preserving input order
    const securities = await this.getSecuritiesByIdentifiers(figis);
    if (securities.length === 0) return [];

    // Wave 2: fetch listings, holdings, and value-trap reports in parallel
    const securityIds = Array.from(new Set(securities.map((s) => s.id)));
    const [allListings, allHoldings, valueTrapReports] = await Promise.all([
      this.getListingsForSecurities(securityIds),
      this.getHoldingsForSecurities(securityIds),
      this.getValueTrapReportsForSecurities(securityIds),
    ]);

    const primaryListingBySec = buildPrimaryListingMap(allListings);
    const holdingsBySec = new Map<string, EtfHoldingSnapshot[]>();
    for (const h of allHoldings) {
      const list = holdingsBySec.get(h.securityId) ?? [];
      list.push(h);
      holdingsBySec.set(h.securityId, list);
    }
    for (const list of holdingsBySec.values()) {
      list.sort((a, b) => b.weightPct - a.weightPct);
    }

    const primaryListings: ExchangeListing[] = [];
    for (const security of securities) {
      const primary = primaryListingBySec.get(security.id);
      if (primary) primaryListings.push(primary);
    }
    if (primaryListings.length === 0) return [];

    // Wave 3 (cold: Waves 3-4): load all primary listing bars in one batched query
    const barsByListing = await this.loadBarsForListings(primaryListings, this.allowSyntheticBars());

    const items: CompareSecurityItem[] = [];
    for (const security of securities) {
      const primaryListing = primaryListingBySec.get(security.id);
      if (!primaryListing) continue;

      const allBars = barsByListing.get(primaryListing.id) ?? [];
      const bars = allBars.slice(-sliceLen);
      const normalizedSeries = normalizeBarsToPctReturn(bars);
      const periodReturnPct =
        normalizedSeries.length > 0 ? normalizedSeries[normalizedSeries.length - 1].pctReturn : 0;
      const range52w = computeRange52W(bars);

      items.push({
        security,
        primaryListing,
        etfHoldings: holdingsBySec.get(security.id) ?? [],
        valueTrapReport: valueTrapReports.get(security.id) ?? null,
        normalizedSeries,
        periodReturnPct,
        rangeHigh: range52w.high,
        rangeLow: range52w.low,
      });
    }
    return items;
  }

  async auditAllowlistCompliance(): Promise<{ totalSecurities: number; nonAllowlistedCount: number; countriesCovered: number; ftsIndexedCount: number }> {
    const micsBySecurity = new Map<string, string[]>();
    let securities: Array<{ id: string; countryCode: string }>;
    let ftsIndexedCount: number;

    if (this.db) {
      await this.init();
      const [secRes, lstRes, ftsRow] = await Promise.all([
        this.db.prepare('SELECT id, country_code FROM securities').all<{ id: string; country_code: string }>(),
        this.db.prepare('SELECT security_id, mic FROM exchange_listings').all<{ security_id: string; mic: string }>(),
        this.db.prepare('SELECT COUNT(*) as cnt FROM securities_fts').first<{ cnt: number }>(),
      ]);
      for (const row of lstRes.results) {
        const securityId = String(row.security_id);
        const mic = String(row.mic);
        const existing = micsBySecurity.get(securityId);
        if (existing) existing.push(mic);
        else micsBySecurity.set(securityId, [mic]);
      }
      securities = secRes.results.map((r) => ({
        id: String(r.id),
        countryCode: String(r.country_code),
      }));
      ftsIndexedCount = ftsRow?.cnt ?? 0;
    } else {
      const { SEED_SECURITIES, SEED_LISTINGS } = await loadSeedData();
      for (const listing of SEED_LISTINGS) {
        const existing = micsBySecurity.get(listing.securityId);
        if (existing) existing.push(listing.mic);
        else micsBySecurity.set(listing.securityId, [listing.mic]);
      }
      securities = SEED_SECURITIES;
      ftsIndexedCount = SEED_SECURITIES.length;
    }

    let nonAllowlistedCount = 0;
    const countries = new Set<string>();
    for (const sec of securities) {
      countries.add(sec.countryCode);
      const mics = micsBySecurity.get(sec.id);
      if (!mics) continue;
      for (const mic of mics) {
        if (!validateDevelopedEquity({ countryCode: sec.countryCode, mic, assetClass: 'EQUITY' }).allowed) {
          nonAllowlistedCount += 1;
        }
      }
    }

    return {
      totalSecurities: securities.length,
      nonAllowlistedCount,
      countriesCovered: countries.size,
      ftsIndexedCount,
    };
  }

  async rebuildSearchIndex(): Promise<number> {
    if (!this.db) return (await loadSeedData()).SEED_SECURITIES.length;
    await this.init();
    return rebuildFtsSearchIndex(this.db);
  }

  private toSearchHit(
    sec: SearchSecurityRow,
    primary?: { localTicker: string; mic: string },
  ): SearchHit {
    return {
      securityId: String(sec.id),
      shareClassFigi: String(sec.share_class_figi),
      isin: String(sec.isin),
      name: String(sec.name),
      countryCode: String(sec.country_code),
      gicsSector: String(sec.gics_sector),
      primaryTicker: primary?.localTicker ?? '',
      primaryMic: primary?.mic ?? '',
      etfOverlapCount: Number(sec.etf_overlap_count),
      piotroskiFScore: Number(sec.piotroski_f_score),
    };
  }

  private async getSearchSecuritiesByIds(securityIds: string[]): Promise<SearchSecurityRow[]> {
    if (!this.db || securityIds.length === 0) return [];
    const found: SearchSecurityRow[] = [];
    for (let i = 0; i < securityIds.length; i += 500) {
      const chunk = securityIds.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await this.db
        .prepare(`SELECT ${SEARCH_SECURITY_COLUMNS} FROM securities WHERE id IN (${placeholders})`)
        .bind(...chunk)
        .all<SearchSecurityRow>();
      found.push(...results);
    }
    return found;
  }

  private async getSearchListingsBySecurityIds(securityIds: string[]): Promise<SearchListing[]> {
    if (!this.db || securityIds.length === 0) return [];
    const found: SearchListing[] = [];
    for (let i = 0; i < securityIds.length; i += 500) {
      const chunk = securityIds.slice(i, i + 500);
      const placeholders = chunk.map(() => '?').join(',');
      const { results } = await this.db
        .prepare(
          `SELECT security_id, local_ticker, mic, is_primary FROM exchange_listings WHERE security_id IN (${placeholders})`,
        )
        .bind(...chunk)
        .all<Record<string, unknown>>();
      for (const r of results) {
        found.push({
          securityId: String(r.security_id),
          localTicker: String(r.local_ticker),
          mic: String(r.mic),
          isPrimary: Number(r.is_primary) === 1,
        });
      }
    }
    return found;
  }

  async searchSecurities(query: string, limit = 12): Promise<SearchHit[]> {
    if (limit <= 0) return [];
    const trimmed = query.trim();

    if (!this.db) {
      const { SEED_LISTINGS, SEED_SECURITIES } = await loadSeedData();
      const primaryBySec = buildPrimaryListingMap(SEED_LISTINGS);
      const mapSeedHit = (s: Security): SearchHit => {
        const p = primaryBySec.get(s.id);
        return {
          securityId: s.id,
          shareClassFigi: s.shareClassFigi,
          isin: s.isin,
          name: s.name,
          countryCode: s.countryCode,
          gicsSector: s.gicsSector,
          primaryTicker: p?.localTicker ?? '',
          primaryMic: p?.mic ?? '',
          etfOverlapCount: s.etfOverlapCount,
          piotroskiFScore: s.piotroskiFScore,
        };
      };

      if (!trimmed) {
        return SEED_SECURITIES.slice(0, limit).map(mapSeedHit);
      }

      const needle = trimmed.toLowerCase();
      return SEED_SECURITIES.filter((s) => {
        const p = primaryBySec.get(s.id);
        const hay = `${s.name} ${s.shareClassFigi} ${s.isin} ${s.countryCode} ${s.gicsSector} ${s.gicsIndustry} ${p?.localTicker ?? ''} ${p?.mic ?? ''}`.toLowerCase();
        return hay.includes(needle);
      })
        .slice(0, limit)
        .map(mapSeedHit);
    }

    await this.init();

    if (!trimmed) {
      const { results: secRows } = await this.db
        .prepare(
          `SELECT ${SEARCH_SECURITY_COLUMNS} FROM securities ORDER BY market_cap_usd_billions DESC LIMIT ?`,
        )
        .bind(limit)
        .all<SearchSecurityRow>();
      if (secRows.length === 0) return [];
      const listings = await this.getSearchListingsBySecurityIds(secRows.map((s) => String(s.id)));
      const primaryBySec = buildPrimaryListingMap(listings);
      return secRows.map((s) => this.toSearchHit(s, primaryBySec.get(String(s.id))));
    }

    const tokens = trimmed.split(/[^a-zA-Z0-9]+/).filter(Boolean);
    if (tokens.length > 0) {
      const ftsExpr = tokens.map((tok) => `"${tok}"*`).join(' AND ');
      const { results: ftsRows } = await this.db
        .prepare('SELECT DISTINCT security_id FROM securities_fts WHERE securities_fts MATCH ? LIMIT ?')
        .bind(ftsExpr, limit)
        .all<{ security_id: string }>();
      if (ftsRows.length === 0) return [];

      const matchedIds = ftsRows.map((r) => String(r.security_id));
      const [secRows, listings] = await Promise.all([
        this.getSearchSecuritiesByIds(matchedIds),
        this.getSearchListingsBySecurityIds(matchedIds),
      ]);
      const secById = new Map(secRows.map((s) => [String(s.id), s]));
      const primaryBySec = buildPrimaryListingMap(listings);

      return matchedIds
        .map((id) => secById.get(id))
        .filter((s): s is SearchSecurityRow => Boolean(s))
        .map((s) => this.toSearchHit(s, primaryBySec.get(String(s.id))));
    }

    const likePattern = `%${escapeLikePattern(trimmed.toLowerCase())}%`;
    const { results: secRows } = await this.db
      .prepare(
        `SELECT ${SEARCH_SECURITY_COLUMNS_ALIASED}
         FROM securities s
         WHERE LOWER(s.name) LIKE ? ESCAPE '\\'
            OR LOWER(s.share_class_figi) LIKE ? ESCAPE '\\'
            OR LOWER(s.isin) LIKE ? ESCAPE '\\'
            OR LOWER(s.country_code) LIKE ? ESCAPE '\\'
            OR LOWER(s.gics_sector) LIKE ? ESCAPE '\\'
            OR LOWER(s.gics_industry) LIKE ? ESCAPE '\\'
            OR EXISTS (
              SELECT 1 FROM exchange_listings l
              WHERE l.security_id = s.id
                AND (LOWER(l.local_ticker) LIKE ? ESCAPE '\\' OR LOWER(l.mic) LIKE ? ESCAPE '\\')
            )
         ORDER BY s.market_cap_usd_billions DESC
         LIMIT ?`,
      )
      .bind(
        likePattern,
        likePattern,
        likePattern,
        likePattern,
        likePattern,
        likePattern,
        likePattern,
        likePattern,
        limit,
      )
      .all<SearchSecurityRow>();
    if (secRows.length === 0) return [];

    const listings = await this.getSearchListingsBySecurityIds(secRows.map((s) => String(s.id)));
    const primaryBySec = buildPrimaryListingMap(listings);
    return secRows.map((s) => this.toSearchHit(s, primaryBySec.get(String(s.id))));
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

    for (let i = 0; i < updateStmts.length; i += 50) {
      await this.db.batch(updateStmts.slice(i, i + 50));
    }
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

    for (let i = 0; i < stmts.length; i += 50) {
      await this.db.batch(stmts.slice(i, i + 50));
    }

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

  /**
   * Native D1 SQL-level screener filtering, FTS5 matching, sorting, and pagination
   * designed to scale cleanly to 1,500+ developed-market equities.
   */
  async queryScreenerSql(
    query: ScreenerQuery,
    fxRates: Record<string, number> = SEED_ECB_RATE_MAP,
  ): Promise<{ rows: ScreenerRow[]; totalCount: number }> {
    const limit = query.limit ?? 100;
    const offset = query.offset ?? 0;

    if (!this.db) {
      const all = await this.getScreenerRows(query, fxRates);
      return { rows: all.slice(offset, offset + limit), totalCount: all.length };
    }

    await this.init();

    const whereClauses: string[] = [];
    const bindings: unknown[] = [];

    const dedupeList = (values?: string[]): string[] =>
      values ? Array.from(new Set(values.map((v) => v.trim()).filter(Boolean))) : [];

    const countries = dedupeList(query.countries);
    const sectors = dedupeList(query.sectors);
    const regions = dedupeList(query.regions);
    const etfs = dedupeList(query.etfs);
    const styles = dedupeList(query.styles);

    const totalFilterTokens =
      countries.length + sectors.length + regions.length + etfs.length + styles.length;
    if (totalFilterTokens > MAX_SCREENER_FILTER_TOKENS) {
      throw new RangeError(
        `Screener filter list token count (${totalFilterTokens}) exceeds maximum allowed (${MAX_SCREENER_FILTER_TOKENS})`,
      );
    }

    if (countries.length > 0) {
      whereClauses.push(`s.country_code IN (${countries.map(() => '?').join(',')})`);
      bindings.push(...countries);
    }
    if (sectors.length > 0) {
      whereClauses.push(`s.gics_sector IN (${sectors.map(() => '?').join(',')})`);
      bindings.push(...sectors);
    }
    if (regions.length > 0) {
      whereClauses.push(`s.region IN (${regions.map(() => '?').join(',')})`);
      bindings.push(...regions);
    }
    if (etfs.length > 0) {
      whereClauses.push(
        `EXISTS (SELECT 1 FROM etf_holding_snapshots h WHERE h.security_id = s.id AND h.etf_ticker IN (${etfs.map(() => '?').join(',')}))`,
      );
      bindings.push(...etfs);
    }
    if (styles.length > 0) {
      const styleConds = styles.map(() => `s.value_style_tags_json LIKE ? ESCAPE '\\'`);
      whereClauses.push(`(${styleConds.join(' OR ')})`);
      for (const st of styles) bindings.push(`%"${escapeLikePattern(st)}"%`);
    }
    if (query.minOverlap !== undefined) {
      whereClauses.push('s.etf_overlap_count >= ?');
      bindings.push(query.minOverlap);
    }
    if (query.minFScore !== undefined) {
      whereClauses.push('s.piotroski_f_score >= ?');
      bindings.push(query.minFScore);
    }
    if (query.maxFwdPe !== undefined) {
      whereClauses.push('s.fwd_pe <= ?');
      bindings.push(query.maxFwdPe);
    }
    if (query.maxPb !== undefined) {
      whereClauses.push('s.pb_ratio <= ?');
      bindings.push(query.maxPb);
    }
    if (query.minFcfYield !== undefined) {
      whereClauses.push('s.fcf_yield_pct >= ?');
      bindings.push(query.minFcfYield);
    }
    if (query.minShareholderYield !== undefined) {
      whereClauses.push('s.shareholder_yield_pct >= ?');
      bindings.push(query.minShareholderYield);
    }
    if (query.thesisStatus) {
      whereClauses.push("COALESCE(v.thesis_status, 'intact') = ?");
      bindings.push(query.thesisStatus);
    }
    if (query.watchlistOnly) {
      const wl = query.watchlistFigis ?? [];
      if (wl.length === 0) return { rows: [], totalCount: 0 };
      whereClauses.push(`s.share_class_figi IN (${wl.map(() => '?').join(',')})`);
      bindings.push(...wl);
    }
    if (query.q && query.q.trim()) {
      const tokens = query.q.trim().split(/[^a-zA-Z0-9]+/).filter(Boolean);
      if (tokens.length > 0) {
        whereClauses.push('s.id IN (SELECT security_id FROM securities_fts WHERE securities_fts MATCH ?)');
        bindings.push(tokens.map((t) => `"${t}"*`).join(' AND '));
      }
    }

    if (bindings.length > MAX_SCREENER_WHERE_BINDINGS) {
      throw new RangeError(
        `Screener query bound parameter count (${bindings.length + 2}) exceeds D1 limit (${D1_MAX_BIND_PARAMS})`,
      );
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const sortColumnMap: Record<NonNullable<ScreenerQuery['sortBy']>, string> = {
      marketCapUsdBillions: 's.market_cap_usd_billions',
      fwdPe: 's.fwd_pe',
      pbRatio: 's.pb_ratio',
      evToCfo: 's.ev_to_cfo',
      fcfYieldPct: 's.fcf_yield_pct',
      shareholderYieldPct: 's.shareholder_yield_pct',
      piotroskiFScore: 's.piotroski_f_score',
      etfOverlapCount: 's.etf_overlap_count',
      dayChangePct: 's.day_change_pct',
    };
    const orderCol = sortColumnMap[query.sortBy ?? 'marketCapUsdBillions'];
    const orderDir = query.sortDir === 'asc' ? 'ASC' : 'DESC';

    const countRow = await this.db
      .prepare(`SELECT COUNT(*) as cnt FROM securities s LEFT JOIN value_trap_reports v ON v.security_id = s.id ${whereSql}`)
      .bind(...bindings)
      .first<{ cnt: number }>();
    const totalCount = countRow?.cnt ?? 0;
    if (totalCount === 0) return { rows: [], totalCount: 0 };

    const { results: secRows } = await this.db
      .prepare(
        `SELECT s.*, COALESCE(v.thesis_status, 'intact') as resolved_thesis_status
         FROM securities s
         LEFT JOIN value_trap_reports v ON v.security_id = s.id
         ${whereSql}
         ORDER BY ${orderCol} ${orderDir}
         LIMIT ? OFFSET ?`,
      )
      .bind(...bindings, limit, offset)
      .all<Record<string, unknown>>();

    const secIds = secRows.map((r) => String(r.id));
    const placeholders = secIds.map(() => '?').join(',');
    const [{ results: lstRows }, { results: holdRows }] = await Promise.all([
      this.db
        .prepare(`SELECT * FROM exchange_listings WHERE security_id IN (${placeholders})`)
        .bind(...secIds)
        .all<Record<string, unknown>>(),
      this.db
        .prepare(`SELECT * FROM etf_holding_snapshots WHERE security_id IN (${placeholders})`)
        .bind(...secIds)
        .all<Record<string, unknown>>(),
    ]);

    const primaryBySec = new Map<string, ExchangeListing>();
    for (const r of lstRows) {
      const lst: ExchangeListing = {
        id: String(r.id),
        securityId: String(r.security_id),
        mic: String(r.mic),
        exchangeName: String(r.exchange_name),
        localTicker: String(r.local_ticker),
        currency: String(r.currency),
        ianaTimezone: String(r.iana_timezone),
        isPrimary: Number(r.is_primary) === 1,
        delayType: String(r.delay_type) as ExchangeListing['delayType'],
        lastPrice: Number(r.last_price),
        dayChangePct: Number(r.day_change_pct),
      };
      if (lst.isPrimary || !primaryBySec.has(lst.securityId)) {
        primaryBySec.set(lst.securityId, lst);
      }
    }

    const holdingsBySec = new Map<string, Array<{ etfTicker: string; weightPct: number }>>();
    for (const r of holdRows) {
      const sid = String(r.security_id);
      const list = holdingsBySec.get(sid) ?? [];
      list.push({ etfTicker: String(r.etf_ticker), weightPct: Number(r.weight_pct) });
      holdingsBySec.set(sid, list);
    }

    const rows: ScreenerRow[] = [];
    for (const r of secRows) {
      const sid = String(r.id);
      const primary = primaryBySec.get(sid);
      if (!primary) continue;
      const gbpNorm = normalizeLondonPence(primary.lastPrice, primary.currency);
      const displayCurrency = query.currency === 'USD' ? 'USD' : primary.currency;
      const displayPrice =
        query.currency === 'USD'
          ? Number(convertCurrency(primary.lastPrice, primary.currency, 'USD', fxRates).toFixed(2))
          : primary.lastPrice;

      rows.push({
        id: sid,
        shareClassFigi: String(r.share_class_figi),
        isin: String(r.isin),
        name: String(r.name),
        countryCode: String(r.country_code),
        region: String(r.region) as Security['region'],
        gicsSector: String(r.gics_sector),
        gicsIndustry: String(r.gics_industry),
        etfOverlapCount: Number(r.etf_overlap_count),
        valueStyleTags: JSON.parse(String(r.value_style_tags_json)) as ValueStyleTag[],
        piotroskiFScore: Number(r.piotroski_f_score),
        piotroskiSignals: JSON.parse(String(r.piotroski_signals_json)) as Security['piotroskiSignals'],
        fwdPe: Number(r.fwd_pe),
        pbRatio: Number(r.pb_ratio),
        evToCfo: Number(r.ev_to_cfo),
        fcfYieldPct: Number(r.fcf_yield_pct),
        dividendYieldPct: Number(r.dividend_yield_pct),
        buybackYieldPct: Number(r.buyback_yield_pct),
        shareholderYieldPct: Number(r.shareholder_yield_pct),
        marketCapUsdBillions: Number(r.market_cap_usd_billions),
        dayChangePct: Number(r.day_change_pct),
        updatedAt: String(r.updated_at),
        primaryListing: primary,
        etfMemberships: (holdingsBySec.get(sid) ?? []).sort((a, b) => b.weightPct - a.weightPct),
        thesisStatus: String(r.resolved_thesis_status) as ThesisStatus,
        displayPrice,
        displayCurrency,
        normalizedGbpPrice: gbpNorm.wasPence ? gbpNorm.price : undefined,
      });
    }

    return { rows, totalCount };
  }

  async upsertUser(user: { id: string; email: string; displayName: string; tier: 'free' | 'pro' }): Promise<void> {
    if (!this.db) return;
    await this.init();
    await this.db
      .prepare(
        `INSERT INTO users (id, email, display_name, tier, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           email = excluded.email,
           display_name = excluded.display_name,
           tier = excluded.tier`,
      )
      .bind(user.id, user.email, user.displayName, user.tier, new Date().toISOString())
      .run();
  }

  async getWatchlistFigis(userId: string): Promise<string[]> {
    if (!this.db) return [...(IN_MEMORY_WATCHLISTS.get(userId) ?? [])];
    await this.init();
    const { results } = await this.db
      .prepare('SELECT share_class_figi FROM watchlist_items WHERE user_id = ? ORDER BY created_at DESC')
      .bind(userId)
      .all<{ share_class_figi: string }>();
    return results.map((r) => r.share_class_figi);
  }

  async addWatchlistItem(userId: string, figi: string): Promise<boolean> {
    const sec = await this.getSecurityByIdentifier(figi);
    if (!sec) return false;
    if (!this.db) {
      const figis = IN_MEMORY_WATCHLISTS.get(userId) ?? [];
      if (!figis.includes(sec.shareClassFigi)) figis.unshift(sec.shareClassFigi);
      IN_MEMORY_WATCHLISTS.set(userId, figis);
      return true;
    }
    await this.init();
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO watchlist_items (user_id, security_id, share_class_figi, created_at)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(userId, sec.id, sec.shareClassFigi, new Date().toISOString())
      .run();
    return true;
  }

  async removeWatchlistItem(userId: string, figi: string): Promise<void> {
    if (!this.db) {
      const figis = IN_MEMORY_WATCHLISTS.get(userId) ?? [];
      IN_MEMORY_WATCHLISTS.set(
        userId,
        figis.filter((f) => f !== figi),
      );
      return;
    }
    await this.init();
    await this.db
      .prepare('DELETE FROM watchlist_items WHERE user_id = ? AND share_class_figi = ?')
      .bind(userId, figi)
      .run();
  }

  /** Track B6: named screener screens saved per signed-in user (max 20 enforced by the route). */
  async getSavedScreens(userId: string): Promise<SavedScreen[]> {
    if (!this.db) return [...(IN_MEMORY_SAVED_SCREENS.get(userId) ?? [])];
    await this.init();
    const row = await this.db
      .prepare('SELECT saved_screens_json FROM users WHERE id = ?')
      .bind(userId)
      .first<{ saved_screens_json: string }>();
    if (!row?.saved_screens_json) return [];
    try {
      const parsed = JSON.parse(row.saved_screens_json) as unknown;
      return Array.isArray(parsed) ? (parsed as SavedScreen[]) : [];
    } catch {
      return [];
    }
  }

  async setSavedScreens(userId: string, screens: SavedScreen[]): Promise<SavedScreen[]> {
    const bounded = screens.slice(0, 20);
    if (!this.db) {
      IN_MEMORY_SAVED_SCREENS.set(userId, bounded);
      return [...bounded];
    }
    await this.init();
    await this.db
      .prepare('UPDATE users SET saved_screens_json = ? WHERE id = ?')
      .bind(JSON.stringify(bounded), userId)
      .run();
    return [...bounded];
  }

  /** Track B2: CSV-imported portfolio holdings owned by the signed-in user. */
  async getPortfolioPositions(userId: string): Promise<StoredPortfolioPosition[]> {
    if (!this.db) return [...(IN_MEMORY_PORTFOLIOS.get(userId) ?? [])];
    await this.init();
    const { results } = await this.db
      .prepare(
        'SELECT id, security_id, share_class_figi, ticker, shares, cost_basis, created_at FROM portfolio_positions WHERE user_id = ? ORDER BY created_at DESC',
      )
      .bind(userId)
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      id: String(r.id),
      securityId: String(r.security_id),
      shareClassFigi: String(r.share_class_figi),
      ticker: String(r.ticker),
      shares: Number(r.shares),
      ...(r.cost_basis !== null && r.cost_basis !== undefined ? { costBasis: Number(r.cost_basis) } : {}),
      createdAt: String(r.created_at),
    }));
  }

  async replacePortfolioPositions(
    userId: string,
    positions: Array<Omit<StoredPortfolioPosition, 'id' | 'createdAt'>>,
  ): Promise<StoredPortfolioPosition[]> {
    const now = new Date().toISOString();
    const stored: StoredPortfolioPosition[] = positions.map((p) => ({
      ...p,
      id: `pos-${crypto.randomUUID()}`,
      createdAt: now,
    }));
    if (!this.db) {
      IN_MEMORY_PORTFOLIOS.set(userId, stored);
      return [...stored];
    }
    await this.init();
    const stmts = [
      this.db.prepare('DELETE FROM portfolio_positions WHERE user_id = ?').bind(userId),
      ...stored.map((p) =>
        this.db!
          .prepare(
            `INSERT INTO portfolio_positions (id, user_id, security_id, share_class_figi, ticker, shares, cost_basis, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            p.id,
            userId,
            p.securityId,
            p.shareClassFigi,
            p.ticker,
            p.shares,
            p.costBasis ?? null,
            p.createdAt,
          ),
      ),
    ];
    for (let i = 0; i < stmts.length; i += 50) {
      await this.db.batch(stmts.slice(i, i + 50));
    }
    return stored;
  }

  /**
   * Track B2: 12-month portfolio equity curve normalized to 100 at the first point.
   * Uses primary-listing daily bars, forward-filling each holding's latest close and
   * downsampling to at most ~60 points for a compact chart payload.
   */
  async getPortfolioEquityCurve(
    positions: Array<{ securityId: string; shares: number }>,
  ): Promise<PortfolioEquityPoint[]> {
    if (positions.length === 0) return [];
    const sharesBySec = new Map<string, number>();
    for (const p of positions) {
      sharesBySec.set(p.securityId, (sharesBySec.get(p.securityId) ?? 0) + p.shares);
    }
    const securityIds = Array.from(sharesBySec.keys());
    const listings = await this.getListingsForSecurities(securityIds);
    const primaryBySec = buildPrimaryListingMap(listings);
    const primaryListings = securityIds
      .map((id) => primaryBySec.get(id))
      .filter((l): l is ExchangeListing => Boolean(l));
    if (primaryListings.length === 0) return [];
    const barsByListing = await this.loadBarsForListings(primaryListings, this.allowSyntheticBars());
    const seriesBySec = new Map<string, Array<{ ts: number; close: number }>>();
    for (const id of securityIds) {
      const listing = primaryBySec.get(id);
      if (!listing) continue;
      seriesBySec.set(
        id,
        (barsByListing.get(listing.id) ?? []).map((b) => ({ ts: b.timestampSec, close: b.close })),
      );
    }
    const dateSet = new Set<number>();
    for (const series of seriesBySec.values()) {
      for (const point of series) dateSet.add(point.ts);
    }
    const allDates = Array.from(dateSet).sort((a, b) => a - b);
    if (allDates.length < 2) return [];
    const maxTs = allDates[allDates.length - 1];
    const minTs = maxTs - 365 * 86400;
    const dates = allDates.filter((ts) => ts >= minTs);

    const seriesInfo = securityIds.map((id) => ({
      shares: sharesBySec.get(id) ?? 0,
      series: seriesBySec.get(id) ?? [],
      idx: 0,
    }));
    const values: Array<{ date: string; value: number }> = [];
    for (const ts of dates) {
      let total = 0;
      for (const info of seriesInfo) {
        if (info.series.length === 0) continue;
        while (info.idx + 1 < info.series.length && info.series[info.idx + 1].ts <= ts) info.idx += 1;
        const current = info.series[info.idx];
        if (current && current.ts <= ts) total += info.shares * current.close;
      }
      if (total > 0) values.push({ date: new Date(ts * 1000).toISOString().slice(0, 10), value: total });
    }
    if (values.length < 2) return [];
    const base = values[0].value;
    const step = Math.max(1, Math.ceil(values.length / 60));
    const sampled = values.filter(
      (_, idx) => idx === 0 || idx === values.length - 1 || idx % step === 0,
    );
    return sampled.map((v) => ({
      date: v.date,
      valuePct: Math.round((v.value / base) * 10000) / 100,
    }));
  }

  /** Track B1: watchlist price alerts owned by the signed-in user. */
  async getWatchlistAlerts(userId: string): Promise<
    Array<{
      id: string;
      shareClassFigi: string;
      alertType: 'price_above' | 'price_below';
      threshold: number;
      currency: string;
      active: number;
      createdAt: string;
      lastTriggeredAt: string | null;
    }>
  > {
    if (!this.db) {
      return [...(IN_MEMORY_ALERTS.get(userId) ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    await this.init();
    const { results } = await this.db
      .prepare(
        'SELECT id, share_class_figi, alert_type, threshold, currency, active, created_at, last_triggered_at FROM watchlist_alerts WHERE user_id = ? ORDER BY created_at DESC',
      )
      .bind(userId)
      .all<Record<string, unknown>>();
    return results.map((r) => ({
      id: String(r.id),
      shareClassFigi: String(r.share_class_figi),
      alertType: String(r.alert_type) as 'price_above' | 'price_below',
      threshold: Number(r.threshold),
      currency: String(r.currency),
      active: Number(r.active),
      createdAt: String(r.created_at),
      lastTriggeredAt: r.last_triggered_at === null || r.last_triggered_at === undefined ? null : String(r.last_triggered_at),
    }));
  }

  async addWatchlistAlert(input: {
    id: string;
    userId: string;
    shareClassFigi: string;
    alertType: 'price_above' | 'price_below';
    threshold: number;
    currency?: string;
  }): Promise<boolean> {
    const sec = await this.getSecurityByIdentifier(input.shareClassFigi);
    if (!sec) return false;
    if (!this.db) {
      const list = IN_MEMORY_ALERTS.get(input.userId) ?? [];
      list.push({
        id: input.id,
        shareClassFigi: sec.shareClassFigi,
        alertType: input.alertType,
        threshold: input.threshold,
        currency: input.currency ?? 'USD',
        active: 1,
        createdAt: new Date().toISOString(),
        lastTriggeredAt: null,
      });
      IN_MEMORY_ALERTS.set(input.userId, list);
      return true;
    }
    await this.init();
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO watchlist_alerts (id, user_id, share_class_figi, alert_type, threshold, currency, active, created_at, last_triggered_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, NULL)`,
      )
      .bind(
        input.id,
        input.userId,
        sec.shareClassFigi,
        input.alertType,
        input.threshold,
        input.currency ?? 'USD',
        new Date().toISOString(),
      )
      .run();
    return true;
  }

  async removeWatchlistAlert(alertId: string, userId: string): Promise<boolean> {
    if (!this.db) {
      const list = IN_MEMORY_ALERTS.get(userId) ?? [];
      const next = list.filter((a) => a.id !== alertId);
      const removed = next.length !== list.length;
      IN_MEMORY_ALERTS.set(userId, next);
      return removed;
    }
    await this.init();
    const res = await this.db
      .prepare('DELETE FROM watchlist_alerts WHERE id = ? AND user_id = ?')
      .bind(alertId, userId)
      .run();
    return (res.meta?.changes ?? 0) > 0;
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
    for (let i = 0; i < stmts.length; i += 50) {
      await this.db.batch(stmts.slice(i, i + 50));
    }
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
    for (let i = 0; i < stmts.length; i += 50) {
      await this.db.batch(stmts.slice(i, i + 50));
    }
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
    for (let i = 0; i < stmts.length; i += 50) {
      await this.db.batch(stmts.slice(i, i + 50));
    }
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
    for (let i = 0; i < stmts.length; i += 50) {
      await this.db.batch(stmts.slice(i, i + 50));
    }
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
    for (let i = 0; i < stmts.length; i += 50) {
      await this.db.batch(stmts.slice(i, i + 50));
    }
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
    for (let i = 0; i < ftsStmts.length; i += 50) {
      await this.db.batch(ftsStmts.slice(i, i + 50));
    }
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

  /**
   * Latest stored-data timestamps and row counts per upstream source, used as
   * evidence by GET /api/sync/health. Returns seed-derived values without a DB.
   */
  async getSyncEvidence(): Promise<SyncStoreEvidence> {
    if (!this.db) {
      const {
        SEED_ANCHOR_ETFS,
        SEED_DAILY_BRIEFINGS,
        SEED_FILINGS,
        SEED_HOLDINGS,
        SEED_LISTINGS,
        SEED_NEWS_CLUSTERS,
        SEED_SECURITIES,
        SEED_VALUE_TRAP_REPORTS,
      } = await loadSeedData();
      const latestFilingAtByRegime: Record<string, string | null> = {};
      const filingCountByRegime: Record<string, number> = {};
      for (const f of SEED_FILINGS) {
        filingCountByRegime[f.regime] = (filingCountByRegime[f.regime] ?? 0) + 1;
        const prev = latestFilingAtByRegime[f.regime];
        if (!prev || f.filedAt.localeCompare(prev) > 0) latestFilingAtByRegime[f.regime] = f.filedAt;
      }
      const maxOf = (values: string[]): string | null =>
        values.reduce<string | null>((acc, v) => (acc === null || v.localeCompare(acc) > 0 ? v : acc), null);
      return {
        fxAsOfDate: SEED_AS_OF_DATE,
        latestFilingAtByRegime,
        filingCountByRegime,
        latestNewsAt: maxOf(SEED_NEWS_CLUSTERS.map((n) => n.lastUpdatedAt)),
        latestHoldingAsOf: maxOf(SEED_HOLDINGS.map((h) => h.asOfDate)),
        latestEtfSyncedAt: maxOf(SEED_ANCHOR_ETFS.map((e) => e.lastSyncedAt)),
        latestSecurityUpdatedAt: maxOf(SEED_SECURITIES.map((s) => s.updatedAt)),
        latestBriefingAsOf: maxOf(SEED_DAILY_BRIEFINGS.map((b) => b.asOfDate)),
        latestValueTrapAt: maxOf(SEED_VALUE_TRAP_REPORTS.map((r) => r.generatedAt)),
        counts: {
          securities: SEED_SECURITIES.length,
          listings: SEED_LISTINGS.length,
          holdings: SEED_HOLDINGS.length,
          filings: SEED_FILINGS.length,
          newsClusters: SEED_NEWS_CLUSTERS.length,
          fxRates: SEED_ECB_FX_RATES.length,
          valueTrapReports: SEED_VALUE_TRAP_REPORTS.length,
        },
      };
    }

    await this.init();
    const db = this.db;
    const toNullableString = (value: unknown): string | null =>
      value === null || value === undefined ? null : String(value);
    const toCount = (value: unknown): number => Number(value) || 0;

    const [
      fxRes,
      newsRes,
      holdingsRes,
      etfsRes,
      securitiesRes,
      briefingsRes,
      valueTrapRes,
      filingsGrouped,
      listingsRes,
    ] = await db.batch<Record<string, unknown>>([
      db.prepare('SELECT MAX(as_of_date) AS v, COUNT(*) AS c FROM fx_rates'),
      db.prepare('SELECT MAX(last_updated_at) AS v, COUNT(*) AS c FROM news_event_clusters'),
      db.prepare('SELECT MAX(as_of_date) AS v, COUNT(*) AS c FROM etf_holding_snapshots'),
      db.prepare('SELECT MAX(last_synced_at) AS v FROM anchor_etfs'),
      db.prepare('SELECT MAX(updated_at) AS v, COUNT(*) AS c FROM securities'),
      db.prepare('SELECT MAX(as_of_date) AS v FROM daily_briefings'),
      db.prepare('SELECT MAX(generated_at) AS v, COUNT(*) AS c FROM value_trap_reports'),
      db.prepare('SELECT regime, MAX(filed_at) AS v, COUNT(*) AS c FROM regulatory_filings GROUP BY regime'),
      db.prepare('SELECT COUNT(*) AS c FROM exchange_listings'),
    ]);

    const fxRow = fxRes?.results?.[0];
    const newsRow = newsRes?.results?.[0];
    const holdingsRow = holdingsRes?.results?.[0];
    const etfsRow = etfsRes?.results?.[0];
    const securitiesRow = securitiesRes?.results?.[0];
    const briefingsRow = briefingsRes?.results?.[0];
    const valueTrapRow = valueTrapRes?.results?.[0];
    const listingsRow = listingsRes?.results?.[0];

    const latestFilingAtByRegime: Record<string, string | null> = {};
    const filingCountByRegime: Record<string, number> = {};
    let filingsCount = 0;
    for (const row of filingsGrouped?.results ?? []) {
      const count = toCount(row.c);
      latestFilingAtByRegime[String(row.regime)] = toNullableString(row.v);
      filingCountByRegime[String(row.regime)] = count;
      filingsCount += count;
    }

    return {
      fxAsOfDate: toNullableString(fxRow?.v),
      latestFilingAtByRegime,
      filingCountByRegime,
      latestNewsAt: toNullableString(newsRow?.v),
      latestHoldingAsOf: toNullableString(holdingsRow?.v),
      latestEtfSyncedAt: toNullableString(etfsRow?.v),
      latestSecurityUpdatedAt: toNullableString(securitiesRow?.v),
      latestBriefingAsOf: toNullableString(briefingsRow?.v),
      latestValueTrapAt: toNullableString(valueTrapRow?.v),
      counts: {
        securities: toCount(securitiesRow?.c),
        listings: toCount(listingsRow?.c),
        holdings: toCount(holdingsRow?.c),
        filings: filingsCount,
        newsClusters: toCount(newsRow?.c),
        fxRates: toCount(fxRow?.c),
        valueTrapReports: toCount(valueTrapRow?.c),
      },
    };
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

  async getRecentSyncRuns(limit = 10): Promise<SyncRunRecord[]> {
    if (!this.db) return [];
    await this.init();
    const { results } = await this.db
      .prepare('SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT ?')
      .bind(limit)
      .all<Record<string, unknown>>();

    return results.map((r) => ({
      id: String(r.id),
      triggerSource: String(r.trigger_source) as SyncRunRecord['triggerSource'],
      status: String(r.status) as SyncRunRecord['status'],
      startedAt: String(r.started_at),
      completedAt: String(r.completed_at),
      fxUpdated: Number(r.fx_updated),
      quotesUpdated: Number(r.quotes_updated),
      newsIngested: Number(r.news_ingested),
      newsGatedOut: Number(r.news_gated_out),
      newsClustersUpserted: Number(r.news_clusters_upserted),
      filingsUpserted: Number(r.filings_upserted),
      briefingsUpdated: Number(r.briefings_updated),
      reportsRefreshed: Number(r.reports_refreshed),
      allowlistRejected: Number(r.allowlist_rejected),
      stepSummary: JSON.parse(String(r.step_summary_json)) as SyncStageResult[],
    }));
  }
}
