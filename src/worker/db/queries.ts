import type {
  ExchangeListing,
  NewsEventCluster,
  RegulatoryFiling,
  RegionGroup,
  Security,
  ThesisStatus,
  ValueStyleTag,
} from '@/shared/types';
import { escapeLikePattern, loadSeedData } from './utils';

/** Query/result contracts shared by the repository, ports, and route schemas (Track C1). */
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
  sortBy?:
    | 'marketCapUsdBillions'
    | 'fwdPe'
    | 'pbRatio'
    | 'evToCfo'
    | 'fcfYieldPct'
    | 'shareholderYieldPct'
    | 'piotroskiFScore'
    | 'etfOverlapCount'
    | 'dayChangePct';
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

export interface ScreenerRow extends Security {
  primaryListing: ExchangeListing;
  etfMemberships: Array<{ etfTicker: string; weightPct: number }>;
  thesisStatus: ThesisStatus;
  displayPrice: number;
  displayCurrency: string;
  normalizedGbpPrice?: number;
}

export const NEWS_CLUSTER_COLUMNS = [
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

export const NEWS_SOURCE_ARTICLE_COLUMNS = [
  'id',
  'cluster_id',
  'title',
  'short_snippet',
  'canonical_url',
  'source_domain',
  'language',
  'published_at',
].join(', ');

export const REGULATORY_FILING_COLUMNS = [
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

export const SOURCE_ARTICLE_CHUNK_SIZE = 500;

export function normalizeNewsClusterQuery(
  filterOrSecurityId?: string | NewsClusterQuery,
): NewsClusterQuery {
  if (typeof filterOrSecurityId === 'string') {
    return { securityId: filterOrSecurityId };
  }
  return filterOrSecurityId ?? {};
}

export function normalizeFilingQuery(
  filterOrSecurityId?: string | FilingQuery,
  limitArg?: number,
): FilingQuery {
  if (typeof filterOrSecurityId === 'string' || filterOrSecurityId === undefined) {
    return { securityId: filterOrSecurityId, limit: limitArg };
  }
  return { ...filterOrSecurityId, limit: filterOrSecurityId.limit ?? limitArg };
}

export function buildNewsClusterWhereClause(query: NewsClusterQuery): {
  whereSql: string;
  params: unknown[];
} {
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

export function buildFilingWhereClause(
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

export function ftsTokens(value: string): string[] {
  return value.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export async function filterSeedNewsClusters(query: NewsClusterQuery): Promise<NewsEventCluster[]> {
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

export async function filterSeedFilings(query: FilingQuery): Promise<RegulatoryFiling[]> {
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
