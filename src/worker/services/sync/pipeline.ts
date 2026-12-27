import { getRegionForCountry, validateDevelopedEquity } from '@/shared/allowlist';
import { buildAiProvenance } from '@/shared/compliance';
import type {
  DailyBar,
  EtfHoldingSnapshot,
  ExchangeListing,
  FxRate,
  NewsEventCluster,
  RebalancingDiff,
  RegulatoryFiling,
  Security,
  SyncRunRecord,
  SyncStage,
  SyncStageResult,
} from '@/shared/types';
import { BatchValuePrismRepository } from '@/worker/db/batchRepository';
import { createCacheStore, type CacheStore } from '@/worker/lib/cache';
import { logStructured } from '@/worker/lib/logger';
import { fetchEcbFxRates } from '@/worker/services/fx/frankfurter';
import {
  createMarketDataProvider,
  DEFAULT_TWELVE_DATA_DAILY_CAP,
  DEFAULT_TWELVE_DATA_MINUTE_CAP,
  isExchangePlanRestricted,
  loadRestrictedExchanges,
  readMarketDataQuota,
  type MarketDataProvider,
} from '@/worker/services/market-data';
import { fetchMarketauxNews, type MarketauxSanitizedItem } from '@/worker/services/news/marketauxAdapter';
import { fetchJapanEdinetDocuments } from '@/worker/services/filings/japanEdinetAdapter';
import { fetchUniverseSecFilings, SecRateLimiter } from '@/worker/services/filings/secEdgarAdapter';
import {
  classifyValueStyleTags,
  detectRebalancingDiffs,
  fetchEtfHoldingsCsv,
  ISHARES_PUBLIC_CSV_SOURCES,
  parseAndFilterEtfHoldingsCsv,
  type IngestedEtfHolding,
} from '@/worker/services/universe/etfHoldingsIngestor';
import {
  fetchLatestSecNportHoldings,
  normalizeNportIssuerName,
  US_ANCHOR_ETF_NPORT_SPECS,
} from '@/worker/services/universe/secNportAdapter';
import { resolveOpenFigiBatch } from '@/worker/services/universe/openFigiResolver';
import {
  createGeminiClients,
  getGeminiMode,
  isGeminiEnabled,
  withDeadline,
  withGeminiKvBatch,
  type GeminiClients,
} from '@/worker/services/gemini/client';
import { GeminiBatchOrchestrator } from '@/worker/services/gemini/batchWorker';
import { evaluateNewsMateriality } from '@/worker/services/gemini/gate';
import { triageNewsItem } from '@/worker/services/gemini/triage';
import { clusterNewsEvents, embedTexts } from '@/worker/services/gemini/embeddings';
import { analyzeValueTrap } from '@/worker/services/gemini/valueTrapAnalyst';
import { generateDailyRotationBriefing } from '@/worker/services/gemini/briefings';

import { ALL_SYNC_STAGES } from './stages';

export { ALL_SYNC_STAGES };

export interface SyncPipelineEnv {
  DB?: D1Database;
  VALUE_PRISM_KV?: KVNamespace;
  GEMINI_ENABLED?: string;
  GEMINI_API_KEY?: string;
  TWELVE_DATA_API_KEY?: string;
  TWELVE_DATA_DAILY_CAP?: string;
  TWELVE_DATA_MINUTE_CAP?: string;
  EODHD_API_KEY?: string;
  ALLOW_EODHD_ENTERPRISE?: string;
  MARKETAUX_API_KEY?: string;
  OPENFIGI_API_KEY?: string;
  SEC_EDGAR_USER_AGENT?: string;
  EDINET_API_KEY?: string;
  ENABLE_LIVE_ETF_CSV?: string;
  ENVIRONMENT?: string;
}

export const DEFAULT_NEWS_GEMINI_CONCURRENCY = 4;
export const DEFAULT_VALUE_TRAP_CONCURRENCY = 3;

export interface SyncPipelineOptions {
  env: SyncPipelineEnv;
  triggerSource: 'cron' | 'manual_api' | 'github_actions';
  stages?: SyncStage[];
  maxReportsRefresh?: number;
  maxQuoteCredits?: number;
  newsGeminiConcurrency?: number;
  valueTrapConcurrency?: number;
  fetchImpl?: typeof fetch;
  geminiClients?: GeminiClients | null;
  cacheOverride?: CacheStore;
  syntheticNewsBatch?: MarketauxSanitizedItem[];
  syntheticHoldingsCsvByEtf?: Record<string, string>;
  enableLiveEtfCsvFetch?: boolean;
  updateExistingOnly?: boolean;
  /** Optional injected triage Batch API orchestrator (tests); production derives one from env. */
  triageBatchOrchestrator?: GeminiBatchOrchestrator | null;
  triageBatchDeadlineMs?: number;
  triageBatchPollIntervalMs?: number;
}

const FALLBACK_QUOTE_CONCURRENCY = 8;

async function fetchQuotesWithConcurrencyLimit(
  listings: ExchangeListing[],
  provider: MarketDataProvider,
  nowIso: string,
  maxConcurrency: number,
): Promise<Array<{ mic: string; ticker: string; price: number; dayChangePct: number; updatedAt: string }>> {
  const results: Array<{ mic: string; ticker: string; price: number; dayChangePct: number; updatedAt: string } | null> =
    new Array(listings.length).fill(null);
  const workerCount = Math.min(maxConcurrency, listings.length);
  let nextIndex = 0;

  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIndex < listings.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      const listing = listings[currentIndex];
      const quote = await provider.getQuote(listing.mic, listing.localTicker, true);
      if (quote) {
        results[currentIndex] = {
          mic: quote.mic,
          ticker: quote.ticker,
          price: quote.price,
          dayChangePct: quote.dayChangePct,
          updatedAt: nowIso,
        };
      }
    }
  });

  await Promise.all(workers);
  return results.filter((u): u is NonNullable<typeof u> => u !== null);
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(Math.floor(concurrency), items.length));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const workers = Array.from({ length: limit }, async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      results[currentIndex] = await worker(items[currentIndex], currentIndex);
    }
  });

  await Promise.all(workers);
  return results;
}

function mapEdinetDocCodeToCatalyst(docCode: string): RegulatoryFiling['catalystTag'] {
  if (docCode === '220') return 'buyback';
  if (docCode === '350' || docCode === '360') return 'activist_stake';
  if (docCode === '240' || docCode === '270') return 'mna_spinoff';
  return 'earnings_guidance';
}

/**
 * End-to-end 6-stage fault-isolated batch sync orchestrator for Value Prism.
 * Executed by the GitHub Actions direct runner (scripts/run-sync-direct.ts),
 * which injects GitHub-Secret provider keys plus REST-backed D1/KV adapters
 * (scripts/cf-rest.ts) — the Worker HTTP surface no longer triggers batches.
 */
export async function runDailyUniverseSync(options: SyncPipelineOptions): Promise<SyncRunRecord> {
  const startedAt = new Date().toISOString();
  const enabledStages = new Set<SyncStage>(options.stages && options.stages.length > 0 ? options.stages : ALL_SYNC_STAGES);
  const fetchImpl: typeof fetch = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const cache = options.cacheOverride ?? createCacheStore(options.env.VALUE_PRISM_KV);
  const repo = new BatchValuePrismRepository(options.env.DB, options.env);
  const geminiEnabled = isGeminiEnabled(options.env);
  const geminiMode = getGeminiMode(options.env);
  const clients =
    options.geminiClients !== undefined
      ? geminiEnabled
        ? options.geminiClients
        : null
      : createGeminiClients(options.env.GEMINI_API_KEY, geminiEnabled);
  // Track C4: scheduled news triage uses the 50%-discounted Batch API in live mode
  // (when real clients are constructed from env); injected test clients and the
  // kill-switch keep the per-article path. Any batch failure falls back per article.
  const triageBatchOrchestrator =
    options.triageBatchOrchestrator !== undefined
      ? options.triageBatchOrchestrator
      : options.geminiClients === undefined && geminiMode === 'live-api'
        ? new GeminiBatchOrchestrator(geminiEnabled, options.env.GEMINI_API_KEY, fetchImpl)
        : null;

  await repo.init();

  const stepSummary: SyncStageResult[] = [];
  let fxUpdated = 0;
  let quotesUpdated = 0;
  let newsIngested = 0;
  let newsGatedOut = 0;
  let newsClustersUpserted = 0;
  let filingsUpserted = 0;
  let briefingsUpdated = 0;
  let reportsRefreshed = 0;
  let allowlistRejected = 0;

  // Stage 0: Anchor ETF Holdings (SEC EDGAR Form N-PORT for US ETFs + iShares CSV w/ HTML guard)
  if (enabledStages.has('etf_holdings')) {
    const t0 = Date.now();
    try {
      const shouldFetchLiveCsv =
        options.enableLiveEtfCsvFetch ?? options.env.ENABLE_LIVE_ETF_CSV === 'true';
      const updateExistingOnly = options.updateExistingOnly ?? true;
      const csvByEtf: Record<string, string> = { ...(options.syntheticHoldingsCsvByEtf ?? {}) };
      const hasSyntheticCsv = Object.keys(csvByEtf).length > 0;
      const liveErrors: string[] = [];

      const [existingSecs, existingListings, existingHoldings] = await Promise.all([
        repo.getAllSecurities(),
        repo.getAllListings(),
        repo.getAllHoldings(),
      ]);

      const secByIsin = new Map(existingSecs.map((s) => [s.isin.toUpperCase(), s]));
      const secByCountryTicker = new Map<string, Security>();
      const secByCountryNormName = new Map<string, Security>();
      const primaryTickerBySec = new Map<string, string>();
      for (const s of existingSecs) {
        const norm = normalizeNportIssuerName(s.name);
        if (norm) secByCountryNormName.set(`${s.countryCode.toUpperCase()}:${norm}`, s);
      }
      const secById = new Map(existingSecs.map((s) => [s.id, s]));
      const holdingsByEtf = new Map<string, typeof existingHoldings>();
      for (const eh of existingHoldings) {
        const list = holdingsByEtf.get(eh.etfTicker);
        if (list) list.push(eh);
        else holdingsByEtf.set(eh.etfTicker, [eh]);
      }
      for (const l of existingListings) {
        if (l.isPrimary || !primaryTickerBySec.has(l.securityId)) {
          primaryTickerBySec.set(l.securityId, l.localTicker);
        }
        const sec = secById.get(l.securityId);
        if (sec) {
          secByCountryTicker.set(`${sec.countryCode.toUpperCase()}:${l.localTicker.toUpperCase()}`, sec);
        }
      }

      let totalHoldingsUpserted = 0;
      let totalDiffs = 0;
      let skippedUnindexed = 0;
      let anyEtfSynced = false;
      let needsFtsRebuild = false;
      const nportSyncedEtfs: string[] = [];
      const csvSyncedEtfs: string[] = [];

      try {
      // 0A. SEC EDGAR Form N-PORT for 5 US-listed Anchor ETFs (VLUE, EFV, VTV, DFIV, AVDV)
      if (!hasSyntheticCsv && options.env.SEC_EDGAR_USER_AGENT?.includes('@')) {
        const secLimiter = new SecRateLimiter(8);
        const userAgent = options.env.SEC_EDGAR_USER_AGENT;
        const fetchedNports = await mapWithConcurrency(
          US_ANCHOR_ETF_NPORT_SPECS,
          4,
          async (spec) => {
            try {
              const nport = await fetchLatestSecNportHoldings(spec, userAgent, {
                limiter: secLimiter,
                fetchImpl,
                cache,
                timeoutMs: 15_000,
              });
              return { spec, nport, error: null as string | null };
            } catch (err) {
              return { spec, nport: null, error: err instanceof Error ? err.message : 'fetch failed' };
            }
          },
        );
        for (const fetched of fetchedNports) {
          const { spec } = fetched;
          try {
            if (fetched.error) throw new Error(fetched.error);
            const nport = fetched.nport;
            if (!nport || nport.holdings.length === 0) continue;
            allowlistRejected += nport.allowlistRejected;

            const matchedBySecId = new Map<string, { sec: Security; weightPct: number; marketValueUsd: number; sharesHeld: number }>();
            for (const h of nport.holdings) {
              const sec =
                (h.isin ? secByIsin.get(h.isin.toUpperCase()) : undefined) ??
                secByCountryNormName.get(`${h.countryCode.toUpperCase()}:${normalizeNportIssuerName(h.name)}`);
              if (!sec) {
                skippedUnindexed += 1;
                continue;
              }
              const prev = matchedBySecId.get(sec.id);
              if (prev) {
                prev.weightPct = Number((prev.weightPct + h.weightPct).toFixed(4));
                prev.marketValueUsd += h.marketValueUsd;
                prev.sharesHeld += h.sharesHeld;
              } else {
                matchedBySecId.set(sec.id, {
                  sec,
                  weightPct: h.weightPct,
                  marketValueUsd: h.marketValueUsd,
                  sharesHeld: h.sharesHeld,
                });
              }
            }

            if (matchedBySecId.size === 0) continue;

            const snapshots: EtfHoldingSnapshot[] = [];
            const currentAsIngested: IngestedEtfHolding[] = [];
            for (const { sec, weightPct, marketValueUsd, sharesHeld } of matchedBySecId.values()) {
              snapshots.push({
                id: `hold-${spec.ticker.toLowerCase()}-${sec.id}-${nport.repPdDate}`,
                etfTicker: spec.ticker,
                securityId: sec.id,
                asOfDate: nport.repPdDate,
                weightPct: Number(weightPct.toFixed(2)),
                marketValueUsdMillions: Number((marketValueUsd / 1_000_000).toFixed(2)),
                sharesHeld,
              });
              currentAsIngested.push({
                etfTicker: spec.ticker,
                ticker: primaryTickerBySec.get(sec.id) ?? '',
                name: sec.name,
                isin: sec.isin,
                countryCode: sec.countryCode,
                mic: 'XNYS',
                assetClass: 'EQUITY',
                weightPct: Number(weightPct.toFixed(2)),
                marketValueUsd,
                sharesHeld,
              });
            }

            const prevForEtf: IngestedEtfHolding[] = (holdingsByEtf.get(spec.ticker) ?? [])
              .map((eh) => {
                const s = secById.get(eh.securityId);
                return {
                  etfTicker: spec.ticker,
                  ticker: primaryTickerBySec.get(eh.securityId) ?? '',
                  name: s?.name ?? '',
                  isin: s?.isin ?? '',
                  countryCode: s?.countryCode ?? 'US',
                  mic: 'XNYS',
                  assetClass: 'EQUITY',
                  weightPct: eh.weightPct,
                  marketValueUsd: eh.marketValueUsdMillions * 1_000_000,
                  sharesHeld: eh.sharesHeld,
                };
              })
              .filter((x) => Boolean(x.isin));

            const rawDiffs = detectRebalancingDiffs(spec.ticker, prevForEtf, currentAsIngested, 0.5);
            const diffs: RebalancingDiff[] = rawDiffs
              .map((d) => {
                const s = secByIsin.get(d.isin.toUpperCase());
                if (!s) return null;
                return {
                  id: `rebal-${spec.ticker.toLowerCase()}-${s.id}-${nport.repPdDate}`,
                  etfTicker: spec.ticker,
                  securityId: s.id,
                  securityName: s.name,
                  shareClassFigi: s.shareClassFigi,
                  primaryTicker: d.ticker,
                  detectedDate: nport.repPdDate,
                  changeType: d.changeType,
                  previousWeightPct: d.previousWeightPct,
                  newWeightPct: d.newWeightPct,
                  weightDeltaPct: d.weightDeltaPct,
                  eventCycle: `SEC N-PORT (${nport.repPdDate})`,
                };
              })
              .filter((x): x is RebalancingDiff => Boolean(x));

            const up = await repo.upsertUniverseHoldingsSnapshot({
              etfTicker: spec.ticker,
              asOfDate: nport.repPdDate,
              newSecurities: [],
              newListings: [],
              holdings: snapshots,
              diffs,
              deferDerivedRebuilds: true,
            });
            totalHoldingsUpserted += up.holdingsUpserted;
            totalDiffs += up.diffsInserted;
            anyEtfSynced = true;
            nportSyncedEtfs.push(`${spec.ticker}(${nport.repPdDate})`);
          } catch (err) {
            liveErrors.push(`N-PORT ${spec.ticker}: ${err instanceof Error ? err.message : 'fetch failed'}`);
          }
        }
      }

      // 0B. iShares CSV direct path (retained with HTML guard + existing-only fallback)
      if (shouldFetchLiveCsv && !hasSyntheticCsv) {
        const nportCovered = new Set(nportSyncedEtfs.map((s) => s.split('(')[0]));
        const pendingSources = Object.entries(ISHARES_PUBLIC_CSV_SOURCES).filter(
          ([etfTicker]) => !nportCovered.has(etfTicker),
        );
        const fetchedCsvs = await mapWithConcurrency(
          pendingSources,
          3,
          async ([etfTicker, url]) => {
            try {
              return { etfTicker, csv: await fetchEtfHoldingsCsv(url, fetchImpl, 15_000), error: null as string | null };
            } catch (err) {
              return { etfTicker, csv: null, error: err instanceof Error ? err.message : 'fetch failed' };
            }
          },
        );
        for (const item of fetchedCsvs) {
          if (item.csv !== null) csvByEtf[item.etfTicker] = item.csv;
          else if (item.error) liveErrors.push(`${item.etfTicker}: ${item.error}`);
        }
      }

      const etfKeys = Object.keys(csvByEtf);
      const asOfDate = new Date().toISOString().slice(0, 10);

      for (const etfTicker of etfKeys) {
        const { holdings: parsed, audit } = parseAndFilterEtfHoldingsCsv(etfTicker, csvByEtf[etfTicker]);
        allowlistRejected += audit.rejected;
        if (parsed.length === 0) continue;

        const unknownHoldings = updateExistingOnly
          ? []
          : parsed.filter(
              (h) =>
                !secByIsin.has(h.isin.toUpperCase()) &&
                !secByCountryTicker.has(`${h.countryCode.toUpperCase()}:${h.ticker.toUpperCase()}`),
            );
        const figiByIsin = new Map<string, string>();
        if (unknownHoldings.length > 0 && options.env.OPENFIGI_API_KEY) {
          const resolved = await resolveOpenFigiBatch(
            unknownHoldings.map((h) => ({ idType: 'ID_ISIN', idValue: h.isin, micCode: h.mic })),
            { apiKey: options.env.OPENFIGI_API_KEY, fetchImpl },
          );
          for (const ent of resolved.entities) {
            figiByIsin.set(ent.isin.toUpperCase(), ent.shareClassFigi);
          }
        }

        const newSecurities: Security[] = [];
        const newListings: ExchangeListing[] = [];
        const snapshots: EtfHoldingSnapshot[] = [];

        for (const h of parsed) {
          const isinKey = h.isin.toUpperCase();
          let sec =
            secByIsin.get(isinKey) ??
            secByCountryTicker.get(`${h.countryCode.toUpperCase()}:${h.ticker.toUpperCase()}`);
          if (!sec) {
            if (updateExistingOnly) {
              skippedUnindexed += 1;
              continue;
            }
            const secId = `sec-ing-${h.countryCode.toLowerCase()}-${h.ticker.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
            const shareClassFigi = figiByIsin.get(isinKey) ?? `FIGI-${isinKey.slice(0, 12)}`;
            sec = {
              id: secId,
              shareClassFigi,
              isin: isinKey,
              name: h.name,
              countryCode: h.countryCode,
              region: getRegionForCountry(h.countryCode),
              gicsSector: h.gicsSector ?? 'Industrials',
              gicsIndustry: h.gicsSector ?? 'Developed Value Equity',
              etfOverlapCount: 1,
              valueStyleTags: classifyValueStyleTags([etfTicker]),
              piotroskiFScore: 6,
              piotroskiSignals: {
                roaPositive: true,
                cfoPositive: true,
                roaImproving: true,
                accrualQuality: true,
                leverageDecreasing: true,
                liquidityImproving: true,
                noDilution: false,
                grossMarginImproving: false,
                assetTurnoverImproving: false,
              },
              fwdPe: 12.0,
              pbRatio: 1.4,
              evToCfo: 8.0,
              fcfYieldPct: 6.5,
              dividendYieldPct: 3.0,
              buybackYieldPct: 1.5,
              shareholderYieldPct: 4.5,
              marketCapUsdBillions: Math.max(1.5, Number((h.marketValueUsd / 1_000_000_000).toFixed(2)) || 5.0),
              dayChangePct: 0,
              updatedAt: startedAt,
            };
            secByIsin.set(isinKey, sec);
            newSecurities.push(sec);
            newListings.push({
              id: `lst-${secId}-${h.mic.toLowerCase()}`,
              securityId: secId,
              mic: h.mic,
              exchangeName: h.mic,
              localTicker: h.ticker,
              currency: h.currency ?? 'USD',
              ianaTimezone: 'UTC',
              isPrimary: true,
              delayType: 'DELAYED_15M',
              lastPrice: h.price ?? 50,
              dayChangePct: 0,
            });
          }

          snapshots.push({
            id: `hold-${etfTicker.toLowerCase()}-${sec.id}-${asOfDate}`,
            etfTicker,
            securityId: sec.id,
            asOfDate,
            weightPct: h.weightPct,
            marketValueUsdMillions: Number((h.marketValueUsd / 1_000_000).toFixed(2)),
            sharesHeld: h.sharesHeld,
          });
        }

        const prevForEtf: IngestedEtfHolding[] = existingHoldings
          .filter((eh) => eh.etfTicker === etfTicker)
          .map((eh) => {
            const s = existingSecs.find((x) => x.id === eh.securityId);
            return {
              etfTicker,
              ticker: primaryTickerBySec.get(eh.securityId) ?? '',
              name: s?.name ?? '',
              isin: s?.isin ?? '',
              countryCode: s?.countryCode ?? 'US',
              mic: 'XNYS',
              assetClass: 'EQUITY',
              weightPct: eh.weightPct,
              marketValueUsd: eh.marketValueUsdMillions * 1_000_000,
              sharesHeld: eh.sharesHeld,
            };
          })
          .filter((x) => Boolean(x.isin));

        const rawDiffs = detectRebalancingDiffs(etfTicker, prevForEtf, parsed, 0.5);
        const diffs: RebalancingDiff[] = rawDiffs
          .map((d) => {
            const s = secByIsin.get(d.isin.toUpperCase());
            if (!s) return null;
            return {
              id: `rebal-${etfTicker.toLowerCase()}-${s.id}-${asOfDate}`,
              etfTicker,
              securityId: s.id,
              securityName: s.name,
              shareClassFigi: s.shareClassFigi,
              primaryTicker: d.ticker,
              detectedDate: asOfDate,
              changeType: d.changeType,
              previousWeightPct: d.previousWeightPct,
              newWeightPct: d.newWeightPct,
              weightDeltaPct: d.weightDeltaPct,
              eventCycle: `${asOfDate} Holdings Sync`,
            };
          })
          .filter((x): x is RebalancingDiff => Boolean(x));

        const up = await repo.upsertUniverseHoldingsSnapshot({
          etfTicker,
          asOfDate,
          newSecurities,
          newListings,
          holdings: snapshots,
          diffs,
          deferDerivedRebuilds: true,
        });
        totalHoldingsUpserted += up.holdingsUpserted;
        totalDiffs += up.diffsInserted;
        anyEtfSynced = true;
        if (newSecurities.length > 0 || newListings.length > 0) {
          needsFtsRebuild = true;
        }
        csvSyncedEtfs.push(etfTicker);
      }
      } finally {
        if (anyEtfSynced) {
          await repo.recalculateSecurityOverlapAndStyleTags();
          if (needsFtsRebuild) {
            await repo.rebuildSearchIndex();
          }
        }
      }

      if (totalHoldingsUpserted === 0) {
        const ftsCount = await repo.rebuildSearchIndex();
        stepSummary.push({
          stage: 'etf_holdings',
          status: 'fallback',
          count: ftsCount,
          detail:
            liveErrors.length > 0
              ? `Live ETF holdings unavailable (${liveErrors.join('; ')}) — kept ${ftsCount} verified FTS5 securities`
              : `Verified ${ftsCount} developed securities in FTS5 search index (23 markets)`,
          durationMs: Date.now() - t0,
        });
      } else {
        const sources: string[] = [];
        if (nportSyncedEtfs.length > 0) sources.push(`SEC N-PORT [${nportSyncedEtfs.join(', ')}]`);
        if (csvSyncedEtfs.length > 0) sources.push(`CSV [${csvSyncedEtfs.join(', ')}]`);
        stepSummary.push({
          stage: 'etf_holdings',
          status: 'ok',
          count: totalHoldingsUpserted,
          detail: `Ingested ${totalHoldingsUpserted} holdings via ${sources.join(' + ')}, detected ${totalDiffs} diffs${skippedUnindexed > 0 ? ` (${skippedUnindexed} unindexed skipped in existing-only mode)` : ''}${liveErrors.length > 0 ? ` · fallback: ${liveErrors.join('; ')}` : ''}`,
          durationMs: Date.now() - t0,
        });
      }
    } catch (err) {
      stepSummary.push({
        stage: 'etf_holdings',
        status: 'error',
        count: 0,
        detail: err instanceof Error ? err.message : 'ETF holdings ingestion error',
        durationMs: Date.now() - t0,
      });
    }
  }

  // Stage 1: ECB Reference FX Rates (Frankfurter API v2 ?providers=ecb)
  if (enabledStages.has('fx_ecb')) {
    const t0 = Date.now();
    try {
      const fxSnapshot = await fetchEcbFxRates(cache, fetchImpl);
      const fxRows: FxRate[] = Object.entries(fxSnapshot.rates).map(([quoteCurrency, rate]) => ({
        baseCurrency: fxSnapshot.baseCurrency,
        quoteCurrency,
        rate,
        provider: 'ecb',
        asOfDate: fxSnapshot.asOfDate,
      }));
      fxUpdated = await repo.upsertFxRates(fxRows);
      stepSummary.push({
        stage: 'fx_ecb',
        status: 'ok',
        count: fxUpdated,
        detail: `ECB reference rates synced as of ${fxSnapshot.asOfDate}`,
        durationMs: Date.now() - t0,
      });
    } catch (err) {
      stepSummary.push({
        stage: 'fx_ecb',
        status: 'error',
        count: 0,
        detail: err instanceof Error ? err.message : 'FX sync error',
        durationMs: Date.now() - t0,
      });
    }
  }

  // Stage 2: Multi-Exchange Quotes & Daily Bars Refresh (Credit-Safe Chunked Twelve Data / Mock)
  if (enabledStages.has('quotes')) {
    const t0 = Date.now();
    try {
      const [listings, etfs] = await Promise.all([repo.getAllListings(), repo.getAnchorEtfs()]);
      const restrictedExchanges = options.env.TWELVE_DATA_API_KEY
        ? await loadRestrictedExchanges(cache)
        : undefined;
      const provider = createMarketDataProvider(options.env, cache, fetchImpl, restrictedExchanges);
      const nowIso = new Date().toISOString();

      if (provider.fetchDailySeriesAndQuote) {
        const US_MICS = new Set(['XNYS', 'XNAS', 'ARCX', 'BATS']);
        const US_ETFS = new Set(['VLUE', 'VTV', 'EFV', 'DFIV', 'AVDV']);
        const maxCredits = Math.max(1, Math.min(20, options.maxQuoteCredits ?? DEFAULT_TWELVE_DATA_MINUTE_CAP));

        type SyncTarget =
          | { kind: 'etf'; key: string; symbol: string; mic: string; listingId: string }
          | { kind: 'listing'; key: string; symbol: string; mic: string; listingId: string };

        const queue: SyncTarget[] = [
          // Priority 1: US-listed Anchor ETFs (covered on Twelve Data Basic free plan)
          ...etfs
            .filter((e) => US_ETFS.has(e.ticker))
            .map((e) => ({
              kind: 'etf' as const,
              key: `etf:${e.ticker}`,
              symbol: e.ticker,
              mic: 'ARCX',
              listingId: `etf-${e.ticker.toLowerCase()}`,
            })),
          // Priority 2: US equity & ADR listings (XNYS / XNAS / ARCX / BATS)
          ...listings
            .filter((l) => US_MICS.has(l.mic.toUpperCase()))
            .map((l) => ({
              kind: 'listing' as const,
              key: `lst:${l.id}`,
              symbol: l.localTicker,
              mic: l.mic,
              listingId: l.id,
            })),
          // Priority 3: Non-US ETFs & developed listings (automatically skipped if plan-restricted)
          ...etfs
            .filter((e) => !US_ETFS.has(e.ticker))
            .map((e) => ({
              kind: 'etf' as const,
              key: `etf:${e.ticker}`,
              symbol: e.ticker,
              mic: 'XLON',
              listingId: `etf-${e.ticker.toLowerCase()}`,
            })),
          ...listings
            .filter((l) => !US_MICS.has(l.mic.toUpperCase()))
            .map((l) => ({
              kind: 'listing' as const,
              key: `lst:${l.id}`,
              symbol: l.localTicker,
              mic: l.mic,
              listingId: l.id,
            })),
        ];

        const cursorRaw = await cache.get('sync:twelvedata:cursor');
        let cursor = Number.parseInt(cursorRaw ?? '0', 10) || 0;
        if (queue.length > 0) cursor = cursor % queue.length;

        const listingUpdates: Array<{ mic: string; ticker: string; price: number; dayChangePct: number; updatedAt: string }> = [];
        const etfUpdates: Array<{ ticker: string; priceUsd: number; dayChangePct: number; lastSyncedAt: string }> = [];
        const replaceListingIds: string[] = [];
        const barsToUpsert: DailyBar[] = [];
        const backfillKeysToMark: string[] = [];
        let attempted = 0;
        let visited = 0;
        let restrictedSkipped = 0;
        let failedSymbols = 0;

        while (attempted < maxCredits && visited < queue.length) {
          const idx = (cursor + visited) % queue.length;
          const target = queue[idx];
          visited += 1;

          if (await isExchangePlanRestricted(cache, target.mic, restrictedExchanges)) {
            restrictedSkipped += 1;
            continue;
          }

          const backfillKey = `sync:twelvedata:backfilled:${target.key}`;
          const alreadyBackfilled = (await cache.get(backfillKey)) === '1';
          const outputsize = target.kind === 'etf' ? 5 : alreadyBackfilled ? 5 : 180;

          const result = await provider.fetchDailySeriesAndQuote({
            symbol: target.symbol,
            mic: target.mic,
            listingId: target.listingId,
            outputsize,
          });
          attempted += 1;

          if (!result) {
            // Credit cap / rate-limit exhausted (adapter returns null only
            // for quota signals) — stop chunk cleanly. Per-symbol provider
            // errors are reported as fetchFailed below and must not abort
            // the stage: one invalid symbol used to stall the whole queue.
            break;
          }
          if (result.planRestricted) {
            restrictedSkipped += 1;
            continue;
          }
          if (result.fetchFailed) {
            failedSymbols += 1;
            continue;
          }

          if (target.kind === 'etf') {
            etfUpdates.push({
              ticker: target.symbol,
              priceUsd: result.price,
              dayChangePct: result.dayChangePct,
              lastSyncedAt: nowIso,
            });
          } else {
            listingUpdates.push({
              mic: target.mic,
              ticker: target.symbol,
              price: result.price,
              dayChangePct: result.dayChangePct,
              updatedAt: nowIso,
            });
            if (result.bars.length > 0) {
              if (!alreadyBackfilled) {
                replaceListingIds.push(target.listingId);
              }
              barsToUpsert.push(...result.bars);
              backfillKeysToMark.push(backfillKey);
            }
          }
        }

        if (queue.length > 0) {
          await cache.put('sync:twelvedata:cursor', String((cursor + visited) % queue.length), 7 * 86_400);
        }

        const [lstCount, etfCount, barsPersisted] = await Promise.all([
          repo.updateListingQuotes(listingUpdates),
          repo.updateAnchorEtfQuotes(etfUpdates),
          repo.persistDailyBarsBatch(barsToUpsert, replaceListingIds),
        ]);
        quotesUpdated = lstCount + etfCount;

        if (backfillKeysToMark.length > 0) {
          const uniqueBackfillKeys = Array.from(new Set(backfillKeysToMark));
          await Promise.all(uniqueBackfillKeys.map((key) => cache.put(key, '1', 30 * 86_400)));
        }

        const dailyCap = Number(options.env.TWELVE_DATA_DAILY_CAP ?? DEFAULT_TWELVE_DATA_DAILY_CAP);
        const minuteCap = Number(options.env.TWELVE_DATA_MINUTE_CAP ?? DEFAULT_TWELVE_DATA_MINUTE_CAP);
        const quota = await readMarketDataQuota(cache, dailyCap, minuteCap);

        stepSummary.push({
          stage: 'quotes',
          status: quotesUpdated > 0 ? 'ok' : 'fallback',
          count: quotesUpdated,
          detail: `Provider: ${provider.providerName} · ${etfCount} ETFs, ${lstCount} listings, ${barsPersisted} bars · credits ${quota.dailyUsed}/${quota.dailyCap} day${restrictedSkipped > 0 ? ` (${restrictedSkipped} plan-skipped)` : ''}${failedSymbols > 0 ? ` (${failedSymbols} symbol failures)` : ''}`,
          durationMs: Date.now() - t0,
        });
      } else {
        const updates = await fetchQuotesWithConcurrencyLimit(
          listings,
          provider,
          nowIso,
          FALLBACK_QUOTE_CONCURRENCY,
        );

        quotesUpdated = await repo.updateListingQuotes(updates);
        stepSummary.push({
          stage: 'quotes',
          status: provider.providerName === 'deterministic-mock' ? 'fallback' : 'ok',
          count: quotesUpdated,
          detail: `Provider: ${provider.providerName}`,
          durationMs: Date.now() - t0,
        });
      }
    } catch (err) {
      stepSummary.push({
        stage: 'quotes',
        status: 'error',
        count: 0,
        detail: err instanceof Error ? err.message : 'Quotes sync error',
        durationMs: Date.now() - t0,
      });
    }
  }

  // Stage 3: Primary Regulatory Filings (Japan FSA EDINET v2 + US SEC EDGAR)
  if (enabledStages.has('filings')) {
    const t0 = Date.now();
    try {
      const [securities, listings] = await Promise.all([repo.getAllSecurities(), repo.getAllListings()]);
      const secById = new Map(securities.map((s) => [s.id, s]));
      const xtksMap = new Map<string, { sec: (typeof securities)[number]; ticker: string }>();
      const usTickers: string[] = [];
      const primaryListingByUpperTicker = new Map<string, (typeof listings)[number]>();
      for (const l of listings) {
        if (l.isPrimary) {
          const upperTicker = l.localTicker.toUpperCase();
          if (!primaryListingByUpperTicker.has(upperTicker)) {
            primaryListingByUpperTicker.set(upperTicker, l);
          }
        }
        if (l.mic === 'XTKS') {
          const sec = secById.get(l.securityId);
          if (sec) xtksMap.set(l.localTicker, { sec, ticker: l.localTicker });
        }
        if ((l.mic === 'XNYS' || l.mic === 'XNAS') && l.isPrimary) {
          usTickers.push(l.localTicker);
        }
      }

      // Fetch EDINET and SEC EDGAR concurrently; EDINET outages stay fault-isolated
      // while SEC failures surface to the stage-level error handler as before.
      const fetchEdinetFilings = async (): Promise<{ filings: RegulatoryFiling[]; error: string | null; rejected: number }> => {
        const collected: RegulatoryFiling[] = [];
        let rejected = 0;
        if (!options.env.EDINET_API_KEY) return { filings: collected, error: null, rejected };
        try {
          const today = new Date().toISOString().slice(0, 10);
          const docs = await fetchJapanEdinetDocuments(
            today,
            options.env.EDINET_API_KEY,
            new Set(xtksMap.keys()),
            fetchImpl,
          );
          for (const doc of docs) {
            const match = xtksMap.get(doc.xtksTicker);
            if (!match) continue;
            const check = validateDevelopedEquity({
              symbol: match.ticker,
              countryCode: match.sec.countryCode,
              mic: 'XTKS',
              assetClass: 'EQUITY',
            });
            if (!check.allowed) {
              rejected += 1;
              continue;
            }
            collected.push({
              id: `fil-edinet-${doc.docId}`,
              securityId: match.sec.id,
              shareClassFigi: match.sec.shareClassFigi,
              primaryTicker: match.ticker,
              securityName: match.sec.name,
              countryCode: match.sec.countryCode,
              regime: 'JP_EDINET',
              docCode: doc.docCode,
              title: doc.description || `EDINET Filing ${doc.docCode}`,
              filedAt: doc.submittedAt,
              sourceUrl: doc.sourceUrl,
              catalystTag: mapEdinetDocCodeToCatalyst(doc.docCode),
              aiSummary: `Japan FSA EDINET Doc ${doc.docCode} filed by ${doc.filerName}.`,
              aiProvenance: buildAiProvenance('gemini-3.5-flash-lite', [doc.sourceUrl]),
            });
          }
          return { filings: collected, error: null, rejected };
        } catch (err) {
          return { filings: collected, error: err instanceof Error ? err.message : 'EDINET fetch failed', rejected };
        }
      };

      const fetchSecEdgarFilings = async (): Promise<RegulatoryFiling[]> => {
        if (!options.env.SEC_EDGAR_USER_AGENT || !options.env.SEC_EDGAR_USER_AGENT.includes('@')) return [];
        const secFilings = await fetchUniverseSecFilings(
          options.env.SEC_EDGAR_USER_AGENT,
          usTickers,
          new SecRateLimiter(8),
          fetchImpl,
          2,
        );
        const collected: RegulatoryFiling[] = [];
        for (const sf of secFilings) {
          const lst = primaryListingByUpperTicker.get(sf.ticker.toUpperCase());
          const sec = lst ? secById.get(lst.securityId) : undefined;
          if (!sec) continue;
          collected.push({
            id: `fil-sec-${sf.accessionNumber}`,
            securityId: sec.id,
            shareClassFigi: sec.shareClassFigi,
            primaryTicker: sf.ticker,
            securityName: sec.name,
            countryCode: sec.countryCode,
            regime: 'SEC_EDGAR',
            docCode: sf.form,
            title: sf.description,
            filedAt: `${sf.filingDate}T00:00:00.000Z`,
            sourceUrl: sf.sourceUrl,
            catalystTag: sf.form === '4' ? 'insider_cluster' : 'earnings_guidance',
            aiSummary: `US SEC EDGAR Form ${sf.form} filed on ${sf.filingDate}.`,
            aiProvenance: buildAiProvenance('gemini-3.5-flash-lite', [sf.sourceUrl]),
          });
        }
        return collected;
      };

      const [edinetResult, secFilings] = await Promise.all([fetchEdinetFilings(), fetchSecEdgarFilings()]);
      allowlistRejected += edinetResult.rejected;
      const edinetError = edinetResult.error;
      const newFilings: RegulatoryFiling[] = [...edinetResult.filings, ...secFilings];

      if (newFilings.length > 0) {
        filingsUpserted = await repo.upsertRegulatoryFilings(newFilings);
        stepSummary.push({
          stage: 'filings',
          status: 'ok',
          count: filingsUpserted,
          detail: `Upserted ${filingsUpserted} primary regulatory filings${edinetError ? ` (EDINET unavailable: ${edinetError})` : ''}`,
          durationMs: Date.now() - t0,
        });
      } else if (edinetError) {
        stepSummary.push({
          stage: 'filings',
          status: 'error',
          count: 0,
          detail: edinetError,
          durationMs: Date.now() - t0,
        });
      } else {
        stepSummary.push({
          stage: 'filings',
          status: options.env.EDINET_API_KEY ? 'ok' : 'skipped',
          count: 0,
          detail: options.env.EDINET_API_KEY
            ? 'No new EDINET catalyst filings today'
            : 'EDINET_API_KEY not configured; retaining seeded filings',
          durationMs: Date.now() - t0,
        });
      }
    } catch (err) {
      stepSummary.push({
        stage: 'filings',
        status: 'error',
        count: 0,
        detail: err instanceof Error ? err.message : 'Filings sync error',
        durationMs: Date.now() - t0,
      });
    }
  }

  // Stage 4: Global News -> Tier 0 Gate (gemini-decision-1) -> Tier 1 Triage -> Tier 4 Clustering
  if (enabledStages.has('news_gemini')) {
    const t0 = Date.now();
    try {
      const [securities, listings] = await Promise.all([repo.getAllSecurities(), repo.getAllListings()]);
      const byTicker = new Map<string, { sec: (typeof securities)[number]; mic: string; ticker: string }>();
      const primaryTickerBySecId = new Map<string, string>();
      for (const l of listings) {
        const sec = securities.find((s) => s.id === l.securityId);
        if (sec && (l.isPrimary || !byTicker.has(l.localTicker.toUpperCase()))) {
          byTicker.set(l.localTicker.toUpperCase(), { sec, mic: l.mic, ticker: l.localTicker });
        }
        if (sec && (l.isPrimary || !primaryTickerBySecId.has(l.securityId))) {
          primaryTickerBySecId.set(l.securityId, l.localTicker);
        }
      }

      let rawArticles: MarketauxSanitizedItem[] = [];
      if (options.syntheticNewsBatch) {
        rawArticles = options.syntheticNewsBatch;
      } else if (options.env.MARKETAUX_API_KEY) {
        // Free-plan budget: the adapter enforces its per-run request budget
        // (MARKETAUX_RUN_REQUEST_BUDGET) and the 25/day hard cap via KV, so
        // scheduled and manual triggers share one safe allowance. Symbol
        // order prioritizes anchor overlap and size, and the adapter rotates
        // coverage across runs via a KV cursor.
        const prioritizedSymbols = [...securities]
          .sort((a, b) => b.etfOverlapCount - a.etfOverlapCount || b.marketCapUsdBillions - a.marketCapUsdBillions)
          .map((s) => primaryTickerBySecId.get(s.id))
          .filter((t): t is string => Boolean(t));
        rawArticles = await fetchMarketauxNews(options.env.MARKETAUX_API_KEY, prioritizedSymbols, fetchImpl, {
          cache,
        });
      }

      newsIngested = rawArticles.length;

      if (rawArticles.length === 0) {
        stepSummary.push({
          stage: 'news_gemini',
          status: options.env.MARKETAUX_API_KEY ? 'ok' : 'skipped',
          count: 0,
          detail: options.env.MARKETAUX_API_KEY
            ? 'No new Marketaux articles for universe symbols'
            : 'MARKETAUX_API_KEY not configured; retaining seeded news clusters',
          durationMs: Date.now() - t0,
        });
      } else {
        interface TriagedCandidate {
          article: MarketauxSanitizedItem;
          sec: (typeof securities)[number];
          ticker: string;
          triage: Awaited<ReturnType<typeof triageNewsItem>>['triage'];
          provenance: Awaited<ReturnType<typeof triageNewsItem>>['provenance'];
          embedding: number[];
          publishedAtMs: number;
        }

        const triaged: TriagedCandidate[] = [];

        // Skip articles already processed in earlier runs (cluster id embeds
        // the Marketaux uuid) so the gate/triage/embedding quota is not spent
        // re-analyzing the same wire items every day.
        const existingClusterIds = new Set((await repo.getNewsClusters()).map((c) => c.id));
        let duplicatesSkipped = 0;

        interface EligibleNewsArticle {
          article: MarketauxSanitizedItem;
          sec: (typeof securities)[number];
          ticker: string;
        }
        const eligibleArticles: EligibleNewsArticle[] = [];

        for (const article of rawArticles) {
          if (existingClusterIds.has(`news-sync-${article.externalId}`)) {
            duplicatesSkipped += 1;
            continue;
          }
          const matchedSymbol = article.symbols.find((sym) => byTicker.has(sym.toUpperCase()));
          if (!matchedSymbol) {
            allowlistRejected += 1;
            continue;
          }
          const target = byTicker.get(matchedSymbol.toUpperCase())!;
          const allowCheck = validateDevelopedEquity({
            symbol: target.ticker,
            countryCode: target.sec.countryCode,
            mic: target.mic,
            assetClass: 'EQUITY',
          });
          if (!allowCheck.allowed) {
            allowlistRejected += 1;
            continue;
          }
          eligibleArticles.push({ article, sec: target.sec, ticker: target.ticker });
        }

        const newsConcurrency = options.newsGeminiConcurrency ?? DEFAULT_NEWS_GEMINI_CONCURRENCY;
        const buildTriagedCandidate = (
          { article, sec, ticker }: EligibleNewsArticle,
          triage: TriagedCandidate['triage'],
          provenance: TriagedCandidate['provenance'],
        ): TriagedCandidate => {
          return {
            article,
            sec,
            ticker,
            triage,
            provenance,
            embedding: [],
            publishedAtMs: Date.parse(article.publishedAt) || Date.now(),
          };
        };

        let processedCandidates: Array<TriagedCandidate | null>;

        if (triageBatchOrchestrator && eligibleArticles.length > 0) {
          // Track C4: Tier 0 gate first, then submit all passing articles to the
          // discounted Batch API in one job; missing/failed items fall back per article.
          const gateResults = await withGeminiKvBatch(cache, () =>
            mapWithConcurrency(eligibleArticles, newsConcurrency, async (entry) => ({
              entry,
              gate: await evaluateNewsMateriality(
                `${entry.article.title}\n${entry.article.shortSnippet}`,
                clients,
                cache,
              ),
            })),
          );
          const gatedIn = gateResults.filter((r) => r.gate.isFundamentalCatalyst).map((r) => r.entry);
          newsGatedOut += gateResults.length - gatedIn.length;

          const batchOutputs = new Map<string, TriagedCandidate['triage']>();
          let batchModelId = 'gemini-3.5-flash-lite' as const;
          if (gatedIn.length > 0) {
            try {
              const batchRun = await withDeadline(
                withGeminiKvBatch(cache, () =>
                  triageBatchOrchestrator.runTriageBatch(
                    gatedIn.map(({ article }) => ({
                      id: article.externalId,
                      headline: article.title,
                      shortSnippet: article.shortSnippet,
                      language: article.language,
                      canonicalUrl: article.canonicalUrl,
                    })),
                    {
                      cache,
                      deadlineMs: options.triageBatchDeadlineMs,
                      pollIntervalMs: options.triageBatchPollIntervalMs,
                    },
                  ),
                ),
                options.triageBatchDeadlineMs ?? 90_000,
                'Gemini triage batch',
              );
              if (batchRun.status === 'completed') {
                batchModelId = batchRun.modelId;
                for (const [id, output] of batchRun.outputs) {
                  batchOutputs.set(id, output);
                }
              }
            } catch {
              // Deadline or transport failure: fall back to per-article triage below.
            }
          }

          const gatedCandidates = await withGeminiKvBatch(cache, () =>
            mapWithConcurrency(gatedIn, newsConcurrency, async (entry): Promise<TriagedCandidate> => {
              const { article } = entry;
              const batchOutput = batchOutputs.get(article.externalId);
              if (batchOutput) {
                return buildTriagedCandidate(
                  entry,
                  batchOutput,
                  buildAiProvenance(batchModelId, [article.canonicalUrl]),
                );
              }
              const { triage, provenance } = await triageNewsItem(
                {
                  id: article.externalId,
                  headline: article.title,
                  shortSnippet: article.shortSnippet,
                  language: article.language,
                  canonicalUrl: article.canonicalUrl,
                },
                clients,
                cache,
              );
              return buildTriagedCandidate(entry, triage, provenance);
            }),
          );
          processedCandidates = gatedCandidates;
        } else {
          processedCandidates = await withGeminiKvBatch(cache, () =>
            mapWithConcurrency(eligibleArticles, newsConcurrency, async (entry): Promise<TriagedCandidate | null> => {
              const { article } = entry;
              // Tier 0: gemini-decision-1 materiality gate (0 output tokens)
              const gate = await evaluateNewsMateriality(`${article.title}\n${article.shortSnippet}`, clients, cache);
              if (!gate.isFundamentalCatalyst) {
                return null;
              }

              // Tier 1: gemini-3.5-flash-lite structured triage & translation
              const { triage, provenance } = await triageNewsItem(
                {
                  id: article.externalId,
                  headline: article.title,
                  shortSnippet: article.shortSnippet,
                  language: article.language,
                  canonicalUrl: article.canonicalUrl,
                },
                clients,
                cache,
              );
              return buildTriagedCandidate(entry, triage, provenance);
            }),
          );
        }

        const nonNullCandidates = processedCandidates.filter((c): c is TriagedCandidate => c !== null);
        if (nonNullCandidates.length > 0) {
          const embeddings = await withGeminiKvBatch(cache, () =>
            embedTexts(
              nonNullCandidates.map((c) => `${c.triage.englishHeadline} ${c.triage.aiSummaryBullets.join(' ')}`),
              clients,
              cache,
            ),
          );
          nonNullCandidates.forEach((candidate, idx) => {
            candidate.embedding = embeddings[idx];
          });
        }

        for (const candidate of processedCandidates) {
          if (candidate === null) {
            newsGatedOut += 1;
          } else {
            triaged.push(candidate);
          }
        }

        // Deduplicate within 48h rolling window (cosine >= 0.86)
        const grouped = clusterNewsEvents(
          triaged.map((t) => ({
            id: t.article.externalId,
            publishedAtMs: t.publishedAtMs,
            embedding: t.embedding,
          })),
          48,
          0.86,
        );

        const byExtId = new Map(triaged.map((t) => [t.article.externalId, t]));
        const clustersToUpsert: Array<NewsEventCluster & { embedding?: number[] }> = [];

        for (const group of grouped) {
          const rep = byExtId.get(group.representativeId);
          if (!rep) continue;
          const members = group.memberIds
            .map((id) => byExtId.get(id))
            .filter((m): m is TriagedCandidate => Boolean(m));
          const clusterId = `news-sync-${rep.article.externalId}`;
          const sourceUrls = members.map((m) => m.article.canonicalUrl);

          clustersToUpsert.push({
            id: clusterId,
            primarySecurityId: rep.sec.id,
            primaryTicker: rep.ticker,
            securityName: rep.sec.name,
            shareClassFigi: rep.sec.shareClassFigi,
            countryCode: rep.sec.countryCode,
            englishHeadline: rep.triage.englishHeadline,
            catalystType: rep.triage.catalystType,
            sentimentScore: rep.triage.sentimentScore,
            fundamentalImpact: rep.triage.fundamentalImpact,
            valueFactorAffected: rep.triage.valueFactorAffected,
            aiSummaryBullets: rep.triage.aiSummaryBullets,
            // Record the model that actually served the triage (cascade result) rather than a
            // hardcoded model id, while keeping every cluster source in the provenance list.
            aiProvenance: buildAiProvenance(rep.provenance.modelId, sourceUrls),
            firstSeenAt: members[0].article.publishedAt,
            lastUpdatedAt: members[members.length - 1].article.publishedAt,
            embedding: rep.embedding,
            sources: members.map((m, idx) => ({
              id: `src-${clusterId}-${idx}`,
              clusterId,
              title: m.article.title,
              shortSnippet: m.article.shortSnippet,
              canonicalUrl: m.article.canonicalUrl,
              sourceDomain: m.article.sourceDomain,
              language: m.article.language,
              publishedAt: m.article.publishedAt,
            })),
          });
        }

        newsClustersUpserted = await repo.upsertNewsClusters(clustersToUpsert);
        stepSummary.push({
          stage: 'news_gemini',
          status: 'ok',
          count: newsClustersUpserted,
          detail: `Ingested ${newsIngested}, gated out ${newsGatedOut} noise, skipped ${duplicatesSkipped} already-processed, clustered into ${newsClustersUpserted}`,
          durationMs: Date.now() - t0,
        });
      }
    } catch (err) {
      stepSummary.push({
        stage: 'news_gemini',
        status: 'error',
        count: 0,
        detail: err instanceof Error ? err.message : 'News/Gemini triage error',
        durationMs: Date.now() - t0,
      });
    }
  }

  // Stage 5: Priority Value-Trap Report Refresh (gemini-4-hydrogen)
  if (enabledStages.has('value_trap_refresh')) {
    const t0 = Date.now();
    try {
      const limit = options.maxReportsRefresh ?? 3;
      const [securities, filings] = await Promise.all([repo.getAllSecurities(), repo.getFilings()]);
      const prioritized = [...securities]
        .sort((a, b) => a.piotroskiFScore - b.piotroskiFScore || b.etfOverlapCount - a.etfOverlapCount)
        .slice(0, limit);

      const valueTrapConcurrency = options.valueTrapConcurrency ?? DEFAULT_VALUE_TRAP_CONCURRENCY;
      await withGeminiKvBatch(cache, () =>
        mapWithConcurrency(prioritized, valueTrapConcurrency, async (sec) => {
          const urls = filings.filter((f) => f.securityId === sec.id).map((f) => f.sourceUrl);
          const fallbackUrls = urls.length > 0 ? urls : [`https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(sec.name)}`];
          const report = await analyzeValueTrap(sec, fallbackUrls, clients, cache);
          await repo.upsertValueTrapReport(report);
          reportsRefreshed += 1;
        }),
      );

      stepSummary.push({
        stage: 'value_trap_refresh',
        status: clients ? 'ok' : 'fallback',
        count: reportsRefreshed,
        detail: `Refreshed ${reportsRefreshed} priority Value-Trap diagnostics (geminiMode: ${geminiMode})`,
        durationMs: Date.now() - t0,
      });
    } catch (err) {
      stepSummary.push({
        stage: 'value_trap_refresh',
        status: 'error',
        count: 0,
        detail: err instanceof Error ? err.message : 'Value-Trap refresh error',
        durationMs: Date.now() - t0,
      });
    }
  }

  // Stage 6: Daily 7-ETF Global Value Rotation Briefing (gemini-4-hydrogen)
  if (enabledStages.has('daily_briefing')) {
    const t0 = Date.now();
    try {
      const etfs = await repo.getAnchorEtfs();
      const briefing = await withGeminiKvBatch(cache, () => generateDailyRotationBriefing(etfs, clients, cache));
      await repo.upsertDailyBriefing({ ...briefing, id: 'brief-global-rotation' });
      briefingsUpdated = 1;
      stepSummary.push({
        stage: 'daily_briefing',
        status: clients ? 'ok' : 'fallback',
        count: 1,
        detail: `Updated GLOBAL_ROTATION briefing for ${briefing.asOfDate} (geminiMode: ${geminiMode})`,
        durationMs: Date.now() - t0,
      });
    } catch (err) {
      stepSummary.push({
        stage: 'daily_briefing',
        status: 'error',
        count: 0,
        detail: err instanceof Error ? err.message : 'Daily briefing error',
        durationMs: Date.now() - t0,
      });
    }
  }

  const errorCount = stepSummary.filter((s) => s.status === 'error').length;
  const status: SyncRunRecord['status'] =
    errorCount === 0 ? 'completed' : errorCount === stepSummary.length ? 'failed' : 'partial';

  const record: SyncRunRecord = {
    id: `sync-${crypto.randomUUID()}`,
    triggerSource: options.triggerSource,
    status,
    startedAt,
    completedAt: new Date().toISOString(),
    fxUpdated,
    quotesUpdated,
    newsIngested,
    newsGatedOut,
    newsClustersUpserted,
    filingsUpserted,
    briefingsUpdated,
    reportsRefreshed,
    allowlistRejected,
    stepSummary,
  };

  await repo.recordSyncRun(record);
  await cache.put('sync:latest', JSON.stringify(record), 86400);

  logStructured(status === 'failed' ? 'error' : 'info', 'daily_universe_sync_completed', {
    syncId: record.id,
    triggerSource: record.triggerSource,
    status: record.status,
    fxUpdated,
    quotesUpdated,
    newsIngested,
    newsGatedOut,
    newsClustersUpserted,
    filingsUpserted,
    reportsRefreshed,
    briefingsUpdated,
    allowlistRejected,
  });

  return record;
}
