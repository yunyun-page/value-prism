import type {
  AnchorEtfXRayMetrics,
  HoldingWeightProjection,
  OverlapSecurityProjection,
  XRaySecurityProjection,
} from '@/shared/analytics';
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
  NormalizedReturnPoint,
  PortfolioEquityPoint,
  PulseTreemapSecurity,
  Range52W,
  RebalancingDiff,
  RegulatoryFiling,
  SavedScreen,
  Security,
  SmaPoint,
  StoredPortfolioPosition,
  SyncRunRecord,
  SyncStoreEvidence,
  ThesisStatus,
  ValueTrapReport,
} from '@/shared/types';
import type { ListingRef } from '../lib/listings';
import type {
  FilingFacets,
  FilingQuery,
  NewsClusterQuery,
  ScreenerQuery,
  ScreenerRow,
  SearchHit,
} from './queries';

/**
 * Domain repository ports (Track C1). Routes and services depend on the narrow
 * port they actually need instead of the monolithic repository class, and the
 * combined `RepositoryPort` keeps `ValuePrismRepository` structurally honest.
 */

export interface SecuritiesRepositoryPort {
  init(): Promise<void>;
  getAnchorEtfs(): Promise<AnchorEtf[]>;
  getAnchorEtfByTicker(ticker: string): Promise<AnchorEtf | null>;
  getAllSecurities(): Promise<Security[]>;
  getSecurityByIdentifier(identifier: string): Promise<Security | null>;
  getSecuritiesByIdentifiers(identifiers: string[]): Promise<Security[]>;
  getSecuritiesByIds(securityIds: string[]): Promise<Security[]>;
  getSecuritiesBySector(gicsSector: string): Promise<Security[]>;
  getAllListings(): Promise<ExchangeListing[]>;
  getListingsForSecurity(securityId: string): Promise<ExchangeListing[]>;
  getListingsForSecurities(securityIds: string[]): Promise<ExchangeListing[]>;
  getAllPrimaryListingRefs(): Promise<ListingRef[]>;
  getPrimaryListingsForEtfs(etfTickers: string[]): Promise<ListingRef[]>;
  getBarsAndMarkers(
    figi: string,
    listingIdParam?: string,
    range?: '1M' | '3M' | '6M' | '1Y',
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
  } | null>;
  getCompareBundle(figis: string[], range?: '1M' | '3M' | '6M' | '1Y'): Promise<CompareSecurityItem[]>;
  getScreenerRows(query: ScreenerQuery, fxRates?: Record<string, number>): Promise<ScreenerRow[]>;
  queryScreenerSql(
    query: ScreenerQuery,
    fxRates?: Record<string, number>,
  ): Promise<{ rows: ScreenerRow[]; totalCount: number }>;
  searchSecurities(query: string, limit?: number): Promise<SearchHit[]>;
  auditAllowlistCompliance(): Promise<{
    totalSecurities: number;
    nonAllowlistedCount: number;
    countriesCovered: number;
    ftsIndexedCount: number;
  }>;
}

export interface HoldingsRepositoryPort {
  init(): Promise<void>;
  getAllHoldings(): Promise<EtfHoldingSnapshot[]>;
  getHoldingsForSecurity(securityId: string): Promise<EtfHoldingSnapshot[]>;
  getHoldingsForEtf(etfTicker: string, limit?: number): Promise<EtfHoldingSnapshot[]>;
  getAnchorEtfAnalytics(): Promise<AnchorEtfXRayMetrics[]>;
  getAllHoldingWeights(): Promise<HoldingWeightProjection[]>;
  getAllOverlapSecurities(): Promise<OverlapSecurityProjection[]>;
  getHoldingsWeightsForEtfs(etfTickers: string[]): Promise<HoldingWeightProjection[]>;
  getXRaySecuritiesForEtfs(etfTickers: string[]): Promise<XRaySecurityProjection[]>;
  getAnchorEtfRibbon(): Promise<
    Array<Pick<AnchorEtf, 'ticker' | 'name' | 'priceUsd' | 'dayChangePct' | 'weightedPe'>>
  >;
  getEtfSectorBreakdown(): Promise<Record<string, Array<{ sector: string; weightPct: number }>>>;
  getEtfHoldingsCounts(): Promise<Record<string, number>>;
  getConsensusSecurities(minOverlap?: number): Promise<Security[]>;
  getHoldingsForSecurities(securityIds: string[]): Promise<EtfHoldingSnapshot[]>;
  getRebalancingDiffs(etfTicker?: string): Promise<RebalancingDiff[]>;
  getRebalancingDiffsForSecurity(securityId: string): Promise<RebalancingDiff[]>;
}

export interface NewsRepositoryPort {
  getNewsClusters(filterOrSecurityId?: string | NewsClusterQuery): Promise<NewsEventCluster[]>;
  countNewsClusters(filterOrSecurityId?: string | NewsClusterQuery): Promise<number>;
}

export interface FilingsRepositoryPort {
  getFilings(filterOrSecurityId?: string | FilingQuery, limitArg?: number): Promise<RegulatoryFiling[]>;
  countFilings(filterOrSecurityId?: string | FilingQuery): Promise<number>;
  getFilingFacets(query?: FilingQuery): Promise<FilingFacets>;
}

export interface ResearchRepositoryPort {
  getValueTrapReports(): Promise<Map<string, ValueTrapReport>>;
  getValueTrapReportsForSecurities(securityIds: string[]): Promise<Map<string, ValueTrapReport>>;
  getValueTrapReport(securityId: string): Promise<ValueTrapReport | null>;
  getThesisStatusMap(securityIds?: string[]): Promise<Map<string, ThesisStatus>>;
  getPulseTreemapSecurities(): Promise<PulseTreemapSecurity[]>;
  getGlobalBriefing(): Promise<DailyBriefing>;
}

export interface UsersRepositoryPort {
  upsertUser(user: {
    id: string;
    email: string;
    displayName: string;
    tier: 'free' | 'pro';
  }): Promise<void>;
  getWatchlistFigis(userId: string): Promise<string[]>;
  addWatchlistItem(userId: string, figi: string): Promise<boolean>;
  removeWatchlistItem(userId: string, figi: string): Promise<void>;
  getSavedScreens(userId: string): Promise<SavedScreen[]>;
  setSavedScreens(userId: string, screens: SavedScreen[]): Promise<SavedScreen[]>;
  getPortfolioPositions(userId: string): Promise<StoredPortfolioPosition[]>;
  replacePortfolioPositions(
    userId: string,
    positions: Array<Omit<StoredPortfolioPosition, 'id' | 'createdAt'>>,
  ): Promise<StoredPortfolioPosition[]>;
  getPortfolioEquityCurve(
    positions: Array<{ securityId: string; shares: number }>,
  ): Promise<PortfolioEquityPoint[]>;
  getWatchlistAlerts(userId: string): Promise<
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
  >;
  addWatchlistAlert(input: {
    id: string;
    userId: string;
    shareClassFigi: string;
    alertType: 'price_above' | 'price_below';
    threshold: number;
    currency?: string;
  }): Promise<boolean>;
  removeWatchlistAlert(alertId: string, userId: string): Promise<boolean>;
}

export interface SyncRepositoryPort {
  init(): Promise<void>;
  getSyncEvidence(): Promise<SyncStoreEvidence>;
  getRecentSyncRuns(limit?: number): Promise<SyncRunRecord[]>;
}

/** Batch-pipeline-only writes implemented by `BatchValuePrismRepository`. */
export interface BatchRepositoryPort {
  rebuildSearchIndex(): Promise<number>;
  recalculateSecurityOverlapAndStyleTags(): Promise<number>;
  upsertUniverseHoldingsSnapshot(params: {
    etfTicker: string;
    asOfDate: string;
    newSecurities: Security[];
    newListings: ExchangeListing[];
    holdings: EtfHoldingSnapshot[];
    diffs: RebalancingDiff[];
    deferDerivedRebuilds?: boolean;
  }): Promise<{ holdingsUpserted: number; diffsInserted: number }>;
  upsertFxRates(rates: FxRate[]): Promise<number>;
  updateListingQuotes(
    updates: Array<{ mic: string; ticker: string; price: number; dayChangePct: number; updatedAt: string }>,
  ): Promise<number>;
  replaceDailyBarsForListing(listingId: string, bars: DailyBar[]): Promise<number>;
  upsertDailyBars(bars: DailyBar[]): Promise<number>;
  persistDailyBarsBatch(bars: DailyBar[], replaceListingIds?: string[]): Promise<number>;
  updateAnchorEtfQuotes(
    updates: Array<{ ticker: string; priceUsd: number; dayChangePct: number; lastSyncedAt: string }>,
  ): Promise<number>;
  upsertNewsClusters(clusters: Array<NewsEventCluster & { embedding?: number[] }>): Promise<number>;
  upsertRegulatoryFilings(filings: RegulatoryFiling[]): Promise<number>;
  upsertValueTrapReport(report: ValueTrapReport): Promise<void>;
  upsertDailyBriefing(briefing: DailyBriefing): Promise<void>;
  recordSyncRun(run: SyncRunRecord): Promise<void>;
}

/** Combined port implemented by `ValuePrismRepository` (compile-time completeness check). */
export interface RepositoryPort
  extends SecuritiesRepositoryPort,
    HoldingsRepositoryPort,
    NewsRepositoryPort,
    FilingsRepositoryPort,
    ResearchRepositoryPort,
    UsersRepositoryPort,
    SyncRepositoryPort {}

/** Domain-scoped repository bundle consumed by route handlers and services. */
export interface RepositoryPorts {
  readonly securities: SecuritiesRepositoryPort;
  readonly holdings: HoldingsRepositoryPort;
  readonly news: NewsRepositoryPort;
  readonly filings: FilingsRepositoryPort;
  readonly research: ResearchRepositoryPort;
  readonly users: UsersRepositoryPort;
  readonly sync: SyncRepositoryPort;
}
