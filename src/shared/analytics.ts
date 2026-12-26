import type {
  AnchorEtf,
  DailyBar,
  EtfHoldingSnapshot,
  EtfPairOverlap,
  EtfSharedHolding,
  FactorPercentileProfile,
  NormalizedReturnPoint,
  PortfolioXRayAllocation,
  PortfolioXRayHolding,
  PortfolioXRayResult,
  Range52W,
  RegionGroup,
  Security,
  SmaPoint,
} from './types';

function round2(n: number): number {
  return Number(n.toFixed(2));
}

function round1(n: number): number {
  return Number(n.toFixed(1));
}

// Benchmark Track B3: pair drilldown no longer silently caps at 15 shared holdings; the UI
// lists up to MAX_SHARED_HOLDINGS entries (still bounded to keep payloads sane).
const MAX_SHARED_HOLDINGS = 50;

export type AnchorEtfTickerRef = Pick<AnchorEtf, 'ticker'>;
export type AnchorEtfXRayMetrics = Pick<AnchorEtf, 'ticker' | 'terPct' | 'weightedPe' | 'weightedPb'>;
export type HoldingWeightProjection = Pick<EtfHoldingSnapshot, 'etfTicker' | 'securityId' | 'weightPct'>;
export type OverlapSecurityProjection = Pick<Security, 'id' | 'shareClassFigi' | 'name'>;
export type XRaySecurityProjection = Pick<
  Security,
  | 'id'
  | 'shareClassFigi'
  | 'name'
  | 'countryCode'
  | 'region'
  | 'gicsSector'
  | 'piotroskiFScore'
  | 'shareholderYieldPct'
>;

/**
 * Computes raw and normalized within-ETF weights (summing to 100%) for indexed holdings.
 */
function buildNormalizedEtfWeights(holdings: HoldingWeightProjection[]): {
  rawByEtf: Map<string, Map<string, number>>;
  normalized: Map<string, Map<string, number>>;
} {
  const rawByEtf = new Map<string, Map<string, number>>();
  const sumByEtf = new Map<string, number>();

  for (const h of holdings) {
    const ticker = h.etfTicker.toUpperCase();
    let map = rawByEtf.get(ticker);
    if (!map) {
      map = new Map<string, number>();
      rawByEtf.set(ticker, map);
    }
    const weight = Math.max(0, h.weightPct);
    const nextW = (map.get(h.securityId) ?? 0) + weight;
    map.set(h.securityId, nextW);
    sumByEtf.set(ticker, (sumByEtf.get(ticker) ?? 0) + weight);
  }

  const normalized = new Map<string, Map<string, number>>();
  for (const [ticker, secMap] of rawByEtf.entries()) {
    const total = sumByEtf.get(ticker) ?? 0;
    const normMap = new Map<string, number>();
    if (total > 0) {
      for (const [secId, w] of secMap.entries()) {
        normMap.set(secId, (w / total) * 100);
      }
    }
    normalized.set(ticker, normMap);
  }
  return { rawByEtf, normalized };
}

/**
 * Computes the symmetric N x N pairwise ETF overlap matrix (Count Overlap % and Weight Overlap %).
 */
export function computePairwiseEtfOverlap(
  etfs: AnchorEtfTickerRef[],
  holdings: HoldingWeightProjection[],
  securities: OverlapSecurityProjection[],
  primaryTickerBySecId: Map<string, string>,
): { etfTickers: string[]; matrix: Record<string, Record<string, EtfPairOverlap>> } {
  const etfTickers = etfs.map((e) => e.ticker);
  const secMap = new Map(securities.map((s) => [s.id, s]));
  const { rawByEtf, normalized: normWeights } = buildNormalizedEtfWeights(holdings);

  const matrix: Record<string, Record<string, EtfPairOverlap>> = {};
  for (const ticker of etfTickers) {
    matrix[ticker] = {};
  }

  for (let i = 0; i < etfTickers.length; i += 1) {
    const etfA = etfTickers[i];
    const mapA = normWeights.get(etfA) ?? new Map<string, number>();
    const rawA = rawByEtf.get(etfA) ?? new Map<string, number>();

    for (let j = i; j < etfTickers.length; j += 1) {
      const etfB = etfTickers[j];

      if (i === j) {
        const selfShared: EtfSharedHolding[] = [];
        for (const [secId, wA] of rawA.entries()) {
          const sec = secMap.get(secId);
          if (!sec) continue;
          selfShared.push({
            securityId: secId,
            shareClassFigi: sec.shareClassFigi,
            primaryTicker: primaryTickerBySecId.get(secId) ?? '',
            name: sec.name,
            weightA: round2(wA),
            weightB: round2(wA),
          });
        }
        selfShared.sort((a, b) => b.weightA - a.weightA);
        matrix[etfA][etfB] = {
          etfA,
          etfB,
          sharedCount: mapA.size,
          countOverlapPct: 100,
          weightOverlapPct: 100,
          sharedHoldings: selfShared.slice(0, MAX_SHARED_HOLDINGS),
        };
        continue;
      }

      const mapB = normWeights.get(etfB) ?? new Map<string, number>();
      const rawB = rawByEtf.get(etfB) ?? new Map<string, number>();

      const sharedHoldings: EtfSharedHolding[] = [];
      let weightOverlap = 0;

      for (const [secId, normWA] of mapA.entries()) {
        const normWB = mapB.get(secId);
        if (normWB === undefined) continue;
        weightOverlap += Math.min(normWA, normWB);

        const sec = secMap.get(secId);
        if (!sec) continue;
        sharedHoldings.push({
          securityId: secId,
          shareClassFigi: sec.shareClassFigi,
          primaryTicker: primaryTickerBySecId.get(secId) ?? '',
          name: sec.name,
          weightA: round2(rawA.get(secId) ?? 0),
          weightB: round2(rawB.get(secId) ?? 0),
        });
      }

      sharedHoldings.sort(
        (a, b) => Math.min(b.weightA, b.weightB) - Math.min(a.weightA, a.weightB),
      );

      const sharedCount = sharedHoldings.length;
      const minCount = Math.min(mapA.size, mapB.size);
      const countOverlapPct = minCount > 0 ? round1((sharedCount / minCount) * 100) : 0;
      const weightOverlapPct = round1(Math.min(100, weightOverlap));
      const topSharedHoldings = sharedHoldings.slice(0, MAX_SHARED_HOLDINGS);

      matrix[etfA][etfB] = {
        etfA,
        etfB,
        sharedCount,
        countOverlapPct,
        weightOverlapPct,
        sharedHoldings: topSharedHoldings,
      };

      matrix[etfB][etfA] = {
        etfA: etfB,
        etfB: etfA,
        sharedCount,
        countOverlapPct,
        weightOverlapPct,
        sharedHoldings: topSharedHoldings.map((h) => ({
          ...h,
          weightA: h.weightB,
          weightB: h.weightA,
        })),
      };
    }
  }

  return { etfTickers, matrix };
}

/**
 * Computes look-through Portfolio X-Ray across a user-specified combination of Anchor ETFs.
 * Pure mathematical aggregation (impersonal, no individualized investment advice).
 */
export function computePortfolioXRay(
  allocations: PortfolioXRayAllocation[],
  etfs: AnchorEtfXRayMetrics[],
  holdings: HoldingWeightProjection[],
  securities: XRaySecurityProjection[],
  primaryTickerBySecId: Map<string, string>,
): PortfolioXRayResult {
  const etfMap = new Map(etfs.map((e) => [e.ticker.toUpperCase(), e]));
  const secMap = new Map(securities.map((s) => [s.id, s]));
  const { normalized: normWeights } = buildNormalizedEtfWeights(holdings);

  const validInput = allocations
    .map((a) => ({ ticker: a.ticker.trim().toUpperCase(), weightPct: Math.max(0, a.weightPct) }))
    .filter((a) => a.weightPct > 0 && etfMap.has(a.ticker));

  const totalInput = validInput.reduce((acc, a) => acc + a.weightPct, 0);
  if (totalInput <= 0) {
    return {
      normalizedAllocations: [],
      weightedTerPct: 0,
      weightedPe: 0,
      weightedPb: 0,
      weightedFScore: 0,
      weightedShareholderYieldPct: 0,
      uniqueSecuritiesCount: 0,
      top10ConcentrationPct: 0,
      topHoldings: [],
      sectorBreakdown: [],
      countryBreakdown: [],
    };
  }

  // Merge duplicate tickers if any and normalize to 100%
  const allocByTicker = new Map<string, number>();
  for (const a of validInput) {
    allocByTicker.set(a.ticker, (allocByTicker.get(a.ticker) ?? 0) + (a.weightPct / totalInput) * 100);
  }
  const normalizedAllocations: PortfolioXRayAllocation[] = Array.from(allocByTicker.entries())
    .map(([ticker, weightPct]) => ({ ticker, weightPct: round2(weightPct) }))
    .sort((a, b) => b.weightPct - a.weightPct);

  let weightedTerPct = 0;
  let weightedPe = 0;
  let weightedPb = 0;

  const combinedBySec = new Map<
    string,
    { weightPct: number; contributingEtfs: Array<{ etfTicker: string; contributionPct: number }> }
  >();

  for (const [ticker, allocPct] of allocByTicker.entries()) {
    const etf = etfMap.get(ticker)!;
    const allocFrac = allocPct / 100;
    weightedTerPct += etf.terPct * allocFrac;
    weightedPe += etf.weightedPe * allocFrac;
    weightedPb += etf.weightedPb * allocFrac;

    const etfSecWeights = normWeights.get(ticker);
    if (!etfSecWeights) continue;

    for (const [secId, secNormWeightPct] of etfSecWeights.entries()) {
      const contrib = secNormWeightPct * allocFrac;
      const entry = combinedBySec.get(secId) ?? { weightPct: 0, contributingEtfs: [] };
      entry.weightPct += contrib;
      entry.contributingEtfs.push({ etfTicker: ticker, contributionPct: round2(contrib) });
      combinedBySec.set(secId, entry);
    }
  }

  let weightedFScore = 0;
  let weightedShareholderYieldPct = 0;
  let totalLookThroughWeight = 0;
  const sectorTotals = new Map<string, number>();
  const countryTotals = new Map<string, { region: RegionGroup; weight: number }>();

  const allHoldings: PortfolioXRayHolding[] = [];

  for (const [secId, info] of combinedBySec.entries()) {
    const sec = secMap.get(secId);
    if (!sec) continue;

    totalLookThroughWeight += info.weightPct;
    weightedFScore += sec.piotroskiFScore * info.weightPct;
    weightedShareholderYieldPct += sec.shareholderYieldPct * info.weightPct;

    sectorTotals.set(sec.gicsSector, (sectorTotals.get(sec.gicsSector) ?? 0) + info.weightPct);
    const c = countryTotals.get(sec.countryCode) ?? { region: sec.region, weight: 0 };
    c.weight += info.weightPct;
    countryTotals.set(sec.countryCode, c);

    allHoldings.push({
      securityId: secId,
      shareClassFigi: sec.shareClassFigi,
      primaryTicker: primaryTickerBySecId.get(secId) ?? '',
      name: sec.name,
      countryCode: sec.countryCode,
      gicsSector: sec.gicsSector,
      combinedWeightPct: round2(info.weightPct),
      contributingEtfs: info.contributingEtfs.sort((a, b) => b.contributionPct - a.contributionPct),
    });
  }

  allHoldings.sort((a, b) => b.combinedWeightPct - a.combinedWeightPct);

  const topHoldings = allHoldings.slice(0, 15);
  const top10ConcentrationPct = round1(
    allHoldings.slice(0, 10).reduce((acc, h) => acc + h.combinedWeightPct, 0),
  );

  const sectorBreakdown = Array.from(sectorTotals.entries())
    .map(([sector, w]) => ({
      sector,
      weightPct: totalLookThroughWeight > 0 ? round1((w / totalLookThroughWeight) * 100) : 0,
    }))
    .sort((a, b) => b.weightPct - a.weightPct);

  const countryBreakdown = Array.from(countryTotals.entries())
    .map(([countryCode, info]) => ({
      countryCode,
      region: info.region,
      weightPct: totalLookThroughWeight > 0 ? round1((info.weight / totalLookThroughWeight) * 100) : 0,
    }))
    .sort((a, b) => b.weightPct - a.weightPct);

  return {
    normalizedAllocations,
    weightedTerPct: round2(weightedTerPct),
    weightedPe: round2(weightedPe),
    weightedPb: round2(weightedPb),
    weightedFScore: totalLookThroughWeight > 0 ? round2(weightedFScore / totalLookThroughWeight) : 0,
    weightedShareholderYieldPct:
      totalLookThroughWeight > 0 ? round2(weightedShareholderYieldPct / totalLookThroughWeight) : 0,
    uniqueSecuritiesCount: allHoldings.length,
    top10ConcentrationPct,
    topHoldings,
    sectorBreakdown,
    countryBreakdown,
  };
}

/**
 * Computes Simple Moving Average (SMA) over ascending DailyBars (UTC seconds).
 */
export function computeSmaSeries(bars: DailyBar[], period: number): SmaPoint[] {
  if (period <= 0 || bars.length < period) return [];
  const sorted = [...bars].sort((a, b) => a.timestampSec - b.timestampSec);
  const result: SmaPoint[] = [];
  let rollingSum = 0;

  for (let i = 0; i < sorted.length; i += 1) {
    rollingSum += sorted[i].close;
    if (i >= period) {
      rollingSum -= sorted[i - period].close;
    }
    if (i >= period - 1) {
      result.push({
        timestampSec: sorted[i].timestampSec,
        value: round2(rollingSum / period),
      });
    }
  }
  return result;
}

/**
 * Computes 52-week (full available window) high/low range and current position percentage.
 */
export function computeRange52W(bars: DailyBar[]): Range52W {
  if (bars.length === 0) {
    return { low: 0, high: 0, current: 0, positionPct: 0 };
  }
  const sorted = [...bars].sort((a, b) => a.timestampSec - b.timestampSec);
  let low = Infinity;
  let high = -Infinity;
  for (const b of sorted) {
    if (b.low < low) low = b.low;
    if (b.high > high) high = b.high;
  }
  const current = sorted[sorted.length - 1].close;
  const span = high - low;
  const positionPct = span > 0 ? round1(Math.max(0, Math.min(100, ((current - low) / span) * 100))) : 50;
  return {
    low: round2(low),
    high: round2(high),
    current: round2(current),
    positionPct,
  };
}

/**
 * Normalizes a DailyBar series to cumulative percentage return from the first bar's close.
 */
export function normalizeBarsToPctReturn(bars: DailyBar[]): NormalizedReturnPoint[] {
  if (bars.length === 0) return [];
  const sorted = [...bars].sort((a, b) => a.timestampSec - b.timestampSec);
  const base = sorted[0].close;
  if (base <= 0) return [];

  return sorted.map((b) => ({
    timestampSec: b.timestampSec,
    pctReturn: round2(((b.close - base) / base) * 100),
    close: b.close,
  }));
}

/**
 * Computes a weight-averaged normalized % return benchmark series for an Anchor ETF
 * from its constituent DailyBars across shared timestamps.
 */
export function computeEtfBenchmarkBars(
  etfHoldings: EtfHoldingSnapshot[],
  barsBySecurityId: Map<string, DailyBar[]>,
): NormalizedReturnPoint[] {
  const constituentReturns: Array<{ weight: number; byTs: Map<number, number> }> = [];

  for (const h of etfHoldings) {
    const bars = barsBySecurityId.get(h.securityId);
    if (!bars || bars.length === 0 || h.weightPct <= 0) continue;
    const norm = normalizeBarsToPctReturn(bars);
    if (norm.length === 0) continue;
    constituentReturns.push({
      weight: h.weightPct,
      byTs: new Map(norm.map((p) => [p.timestampSec, p.pctReturn])),
    });
  }

  if (constituentReturns.length === 0) return [];

  // Collect all timestamps present in the largest-weight constituent
  constituentReturns.sort((a, b) => b.weight - a.weight);
  const candidateTs = Array.from(constituentReturns[0].byTs.keys()).sort((a, b) => a - b);

  const points: NormalizedReturnPoint[] = [];
  for (const ts of candidateTs) {
    let wSum = 0;
    let weightedRet = 0;
    for (const c of constituentReturns) {
      const r = c.byTs.get(ts);
      if (r === undefined) continue;
      weightedRet += r * c.weight;
      wSum += c.weight;
    }
    if (wSum > 0) {
      const pct = round2(weightedRet / wSum);
      points.push({
        timestampSec: ts,
        pctReturn: pct,
        close: round2(100 * (1 + pct / 100)),
      });
    }
  }
  return points;
}

/**
 * Median of the strictly-positive values (valuation ratios/yields are only
 * meaningful above zero); 0 when no positive values exist. Even-count results
 * are rounded to 2dp, matching the sector-median semantics previously inlined
 * in the stock-detail API handler.
 */
export function medianOfPositive(nums: number[]): number {
  const valid = nums.filter((n) => n > 0).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 0 ? Number(((valid[mid - 1] + valid[mid]) / 2).toFixed(2)) : valid[mid];
}

function percentileRank(value: number, values: number[], higherIsBetter: boolean): number {
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length <= 1) return 50;
  let betterOrEqual = 0;
  for (const v of valid) {
    if (higherIsBetter ? value >= v : value <= v) {
      betterOrEqual += 1;
    }
  }
  return Math.round((betterOrEqual / valid.length) * 100);
}

/**
 * Computes 5-axis quantitative factor percentiles (0-100, higher = stronger quantitative profile)
 * strictly for impersonal analytical comparison.
 */
export function computeFactorPercentiles(
  target: Security,
  sectorPeers: Security[],
  allSecurities: Security[],
): FactorPercentileProfile {
  const useSector = sectorPeers.length >= 4;
  const sample = useSector ? sectorPeers : allSecurities;

  const peScore = percentileRank(
    target.fwdPe,
    sample.map((s) => s.fwdPe).filter((v) => v > 0),
    false,
  );
  const pbScore = percentileRank(
    target.pbRatio,
    sample.map((s) => s.pbRatio).filter((v) => v > 0),
    false,
  );
  const value = Math.round((peScore + pbScore) / 2);

  const fcfScore = percentileRank(
    target.fcfYieldPct,
    sample.map((s) => s.fcfYieldPct),
    true,
  );
  const evCfoPool = sample.map((s) => s.evToCfo).filter((v) => v > 0);
  const cashFlow =
    target.evToCfo > 0 && evCfoPool.length >= 2
      ? Math.round((fcfScore + percentileRank(target.evToCfo, evCfoPool, false)) / 2)
      : fcfScore;

  const quality = percentileRank(
    target.piotroskiFScore,
    sample.map((s) => s.piotroskiFScore),
    true,
  );
  const shareholderReturn = percentileRank(
    target.shareholderYieldPct,
    sample.map((s) => s.shareholderYieldPct),
    true,
  );
  const etfConsensus = percentileRank(
    target.etfOverlapCount,
    sample.map((s) => s.etfOverlapCount),
    true,
  );

  return {
    value,
    cashFlow,
    quality,
    shareholderReturn,
    etfConsensus,
    scope: useSector ? 'sector' : 'universe',
    sampleSize: sample.length,
  };
}
