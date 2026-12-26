import { describe, expect, it } from 'vitest';
import {
  computeFactorPercentiles,
  computePairwiseEtfOverlap,
  computePortfolioXRay,
  computeRange52W,
  computeSmaSeries,
  medianOfPositive,
  normalizeBarsToPctReturn,
} from '@/shared/analytics';
import {
  SEED_ANCHOR_ETFS,
  SEED_HOLDINGS,
  SEED_LISTINGS,
  SEED_SECURITIES,
  generateDeterministicBarsForListing,
} from '@/worker/db/seedData';

describe('Value Prism Shared Analytics Utilities', () => {
  const primaryTickerBySecId = new Map<string, string>();
  for (const l of SEED_LISTINGS) {
    if (l.isPrimary || !primaryTickerBySecId.has(l.securityId)) {
      primaryTickerBySecId.set(l.securityId, l.localTicker);
    }
  }

  it('computes symmetric 7x7 ETF pairwise overlap with 100% diagonal and bounded [0, 100] values', () => {
    const { etfTickers, matrix } = computePairwiseEtfOverlap(
      SEED_ANCHOR_ETFS,
      SEED_HOLDINGS,
      SEED_SECURITIES,
      primaryTickerBySecId,
    );

    expect(etfTickers).toHaveLength(7);
    for (const a of etfTickers) {
      expect(matrix[a][a].countOverlapPct).toBe(100);
      expect(matrix[a][a].weightOverlapPct).toBe(100);
      for (const b of etfTickers) {
        const ab = matrix[a][b];
        const ba = matrix[b][a];
        expect(ab.sharedCount).toBe(ba.sharedCount);
        expect(ab.weightOverlapPct).toBeCloseTo(ba.weightOverlapPct, 1);
        expect(ab.weightOverlapPct).toBeGreaterThanOrEqual(0);
        expect(ab.weightOverlapPct).toBeLessThanOrEqual(100);
        expect(ab.countOverlapPct).toBeGreaterThanOrEqual(0);
        expect(ab.countOverlapPct).toBeLessThanOrEqual(100);
        expect(ab.sharedHoldings.length).toBeLessThanOrEqual(50);
      }
    }
  });

  it('caps off-diagonal sharedHoldings at 15 while keeping exact uncapped metrics and mirrored swapped weights', () => {
    const etfA = { ...SEED_ANCHOR_ETFS[0], ticker: 'ETFA' };
    const etfB = { ...SEED_ANCHOR_ETFS[1], ticker: 'ETFB' };
    const etfEmpty = { ...SEED_ANCHOR_ETFS[2], ticker: 'ETFC' };

    const baseSec = SEED_SECURITIES[0];
    const sharedTotal = 25;
    const extraA = 5;
    const extraB = 15;
    const securities = Array.from({ length: sharedTotal + extraA + extraB }, (_, idx) => ({
      ...baseSec,
      id: `sec-${idx}`,
      shareClassFigi: `FIGI-${idx}`,
      name: `Security ${idx}`,
    }));
    const tickerMap = new Map(securities.map((s, idx) => [s.id, `T${idx}`]));

    const holdings = [];
    // 25 shared holdings with distinct weights in ETFA vs ETFB so swapping is verifiable
    for (let i = 0; i < sharedTotal; i += 1) {
      const wA = Number((1 + i * 0.2).toFixed(2)); // 1.0 .. 5.8
      const wB = Number((0.5 + i * 0.1).toFixed(2)); // 0.5 .. 2.9 (strictly smaller than wA)
      holdings.push(
        { id: `etfa-${i}`, etfTicker: 'ETFA', securityId: `sec-${i}`, weightPct: wA, marketValueUsdMillions: 10, sharesHeld: 100, asOfDate: '2026-12-01' },
        { id: `etfb-${i}`, etfTicker: 'ETFB', securityId: `sec-${i}`, weightPct: wB, marketValueUsdMillions: 10, sharesHeld: 100, asOfDate: '2026-12-01' },
      );
    }
    // 5 unique holdings in ETFA (total 30 holdings in ETFA)
    for (let i = 0; i < extraA; i += 1) {
      holdings.push({
        id: `etfa-extra-${i}`,
        etfTicker: 'ETFA',
        securityId: `sec-${sharedTotal + i}`,
        weightPct: 2,
        marketValueUsdMillions: 10,
        sharesHeld: 100,
        asOfDate: '2026-12-01',
      });
    }
    // 15 unique holdings in ETFB (total 40 holdings in ETFB)
    for (let i = 0; i < extraB; i += 1) {
      holdings.push({
        id: `etfb-extra-${i}`,
        etfTicker: 'ETFB',
        securityId: `sec-${sharedTotal + extraA + i}`,
        weightPct: 1,
        marketValueUsdMillions: 10,
        sharesHeld: 100,
        asOfDate: '2026-12-01',
      });
    }

    // Expected exact uncapped metrics:
    // totalA = sum(1 + 0.2*i for i=0..24) + 5*2 = 85 + 10 = 95
    // totalB = sum(0.5 + 0.1*i for i=0..24) + 15*1 = 42.5 + 15 = 57.5
    // minCount = min(30, 40) = 30 -> countOverlapPct = round1(25 / 30 * 100) = 83.3
    const totalA = 95;
    const totalB = 57.5;
    let expectedWeightOverlap = 0;
    for (let i = 0; i < sharedTotal; i += 1) {
      const normA = ((1 + i * 0.2) / totalA) * 100;
      const normB = ((0.5 + i * 0.1) / totalB) * 100;
      expectedWeightOverlap += Math.min(normA, normB);
    }
    const expectedWeightOverlapPct = Number(Math.min(100, expectedWeightOverlap).toFixed(1));

    const { matrix } = computePairwiseEtfOverlap(
      [etfA, etfB, etfEmpty],
      holdings,
      securities,
      tickerMap,
    );

    const ab = matrix.ETFA.ETFB;
    const ba = matrix.ETFB.ETFA;

    // Capped sharedHoldings on both off-diagonal and diagonal cells (cap raised to 50, Track B3)
    expect(ab.sharedHoldings).toHaveLength(25);
    expect(ba.sharedHoldings).toHaveLength(25);
    expect(matrix.ETFA.ETFA.sharedHoldings.length).toBeLessThanOrEqual(50);
    expect(matrix.ETFB.ETFB.sharedHoldings.length).toBeLessThanOrEqual(50);

    // Exact uncapped metrics
    expect(ab.sharedCount).toBe(25);
    expect(ba.sharedCount).toBe(25);
    expect(ab.countOverlapPct).toBe(83.3);
    expect(ba.countOverlapPct).toBe(83.3);
    expect(ab.weightOverlapPct).toBe(expectedWeightOverlapPct);
    expect(ba.weightOverlapPct).toBe(expectedWeightOverlapPct);

    // Top 15 sorted descending by min(weightA, weightB) -> sec-24 down to sec-10
    expect(ab.sharedHoldings[0].securityId).toBe('sec-24');
    expect(ab.sharedHoldings[14].securityId).toBe('sec-10');

    // Mirrored pair has identical security order and swapped weightA/weightB
    expect(ba.etfA).toBe('ETFB');
    expect(ba.etfB).toBe('ETFA');
    for (let k = 0; k < 15; k += 1) {
      expect(ba.sharedHoldings[k].securityId).toBe(ab.sharedHoldings[k].securityId);
      expect(ba.sharedHoldings[k].weightA).toBe(ab.sharedHoldings[k].weightB);
      expect(ba.sharedHoldings[k].weightB).toBe(ab.sharedHoldings[k].weightA);
    }

    // Empty ETF edge case (minCount === 0)
    expect(matrix.ETFA.ETFC.sharedCount).toBe(0);
    expect(matrix.ETFA.ETFC.countOverlapPct).toBe(0);
    expect(matrix.ETFA.ETFC.weightOverlapPct).toBe(0);
    expect(matrix.ETFA.ETFC.sharedHoldings).toEqual([]);
    expect(matrix.ETFC.ETFA.sharedCount).toBe(0);
    expect(matrix.ETFC.ETFA.sharedHoldings).toEqual([]);
  });

  it('computes Portfolio X-Ray with automatic 100% normalization and look-through breakdowns', () => {
    const res = computePortfolioXRay(
      [
        { ticker: 'IWVL', weightPct: 30 },
        { ticker: 'AVDV', weightPct: 20 },
      ],
      SEED_ANCHOR_ETFS,
      SEED_HOLDINGS,
      SEED_SECURITIES,
      primaryTickerBySecId,
    );

    const allocSum = res.normalizedAllocations.reduce((acc, a) => acc + a.weightPct, 0);
    expect(allocSum).toBeCloseTo(100, 1);
    expect(res.weightedTerPct).toBeGreaterThan(0);
    expect(res.weightedPe).toBeGreaterThan(0);
    expect(res.weightedFScore).toBeGreaterThan(0);
    expect(res.uniqueSecuritiesCount).toBeGreaterThan(10);
    expect(res.topHoldings.length).toBeGreaterThan(0);
    expect(res.sectorBreakdown.length).toBeGreaterThan(0);
    expect(res.countryBreakdown.length).toBeGreaterThan(0);
  });

  it('computes SMA, 52W range, and normalized % returns strictly in UTC seconds', () => {
    const listing = SEED_LISTINGS[0];
    const bars = generateDeterministicBarsForListing(listing, 180);

    const sma20 = computeSmaSeries(bars, 20);
    const sma50 = computeSmaSeries(bars, 50);
    expect(sma20).toHaveLength(180 - 20 + 1);
    expect(sma50).toHaveLength(180 - 50 + 1);
    expect(sma20[0].timestampSec).toBeLessThan(9_999_999_999);

    const range = computeRange52W(bars);
    expect(range.high).toBeGreaterThanOrEqual(range.low);
    expect(range.positionPct).toBeGreaterThanOrEqual(0);
    expect(range.positionPct).toBeLessThanOrEqual(100);

    const norm = normalizeBarsToPctReturn(bars);
    expect(norm).toHaveLength(bars.length);
    expect(norm[0].pctReturn).toBe(0);
  });

  it('computes sector medians over strictly-positive values only', () => {
    expect(medianOfPositive([])).toBe(0);
    expect(medianOfPositive([0, -3])).toBe(0);
    expect(medianOfPositive([7])).toBe(7);
    expect(medianOfPositive([9, 1, 5])).toBe(5); // odd count: middle value
    expect(medianOfPositive([10, 2])).toBe(6); // even count: rounded mean of middles
    expect(medianOfPositive([0, 4, -1, 8, 6])).toBe(6); // non-positive values excluded first
    expect(medianOfPositive([1.1, 2.2])).toBe(1.65); // even-count 2dp rounding
  });

  it('computes 5-axis quantitative factor percentiles within [0, 100]', () => {
    const target = SEED_SECURITIES[0];
    const peers = SEED_SECURITIES.filter((s) => s.gicsSector === target.gicsSector);
    const profile = computeFactorPercentiles(target, peers, SEED_SECURITIES);

    for (const score of [
      profile.value,
      profile.cashFlow,
      profile.quality,
      profile.shareholderReturn,
      profile.etfConsensus,
    ]) {
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
    expect(profile.sampleSize).toBeGreaterThan(0);
  });
});
