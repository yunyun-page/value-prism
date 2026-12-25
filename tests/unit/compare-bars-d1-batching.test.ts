import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { DEFAULT_COMPARE_FIGIS } from '@/client/features/compare/compare.constants';
import { ensureBarsForListings, ensureDatabaseReady } from '@/worker/db/bootstrap';
import { ValuePrismRepository } from '@/worker/db/repository';
import { SEED_LISTINGS, SEED_SECURITIES } from '@/worker/db/seedData';
import { createApp, type Env } from '@/worker/index';

interface RecordedQuery {
  sql: string;
  params: unknown[];
  wave: number;
  rowsRead: number;
}

/**
 * Instrumented SQLite-backed D1 harness that tracks:
 * - Total SQL queries executed
 * - Bound parameters per query
 * - Rows read per query
 * - Sequential round-trip waves via a shared-tick barrier (queries started in the
 *   same microtask turn share one wave; queries started after an earlier wave resolves
 *   open the next wave).
 */
function createInstrumentedSqliteD1(sqlite: DatabaseSync) {
  const queries: RecordedQuery[] = [];
  let waves = 0;
  let pendingFlush: Array<() => void> = [];
  let flushScheduled = false;

  const scheduleWave = (): Promise<number> => {
    if (!flushScheduled) {
      flushScheduled = true;
      waves += 1;
      setImmediate(() => {
        flushScheduled = false;
        const callbacks = pendingFlush;
        pendingFlush = [];
        for (const cb of callbacks) cb();
      });
    }
    const waveId = waves;
    return new Promise<number>((resolve) => {
      pendingFlush.push(() => resolve(waveId));
    });
  };

  const makeStmt = (sql: string, params: unknown[] = []): D1PreparedStatement =>
    ({
      bind: (...args: unknown[]) => makeStmt(sql, args),
      first: async <T = Record<string, unknown>>(col?: string): Promise<T | null> => {
        const wave = await scheduleWave();
        const row = sqlite.prepare(sql).get(...(params as SQLInputValue[])) as
          | Record<string, unknown>
          | undefined;
        queries.push({ sql, params, wave, rowsRead: row ? 1 : 0 });
        if (!row) return null;
        return (col ? (row[col] ?? null) : row) as T;
      },
      all: async <T = Record<string, unknown>>() => {
        const wave = await scheduleWave();
        const results = sqlite.prepare(sql).all(...(params as SQLInputValue[])) as T[];
        queries.push({ sql, params, wave, rowsRead: results.length });
        return { results, success: true, meta: {} } as unknown as D1Result<T>;
      },
      run: async () => {
        const wave = await scheduleWave();
        sqlite.prepare(sql).run(...(params as SQLInputValue[]));
        queries.push({ sql, params, wave, rowsRead: 0 });
        return { results: [], success: true, meta: {} } as unknown as D1Result;
      },
    }) as unknown as D1PreparedStatement;

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: Array<{ run: () => Promise<unknown> }>) => {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
  } as unknown as D1Database;

  return {
    db,
    queries,
    getWaves: () => waves,
    resetMetrics: () => {
      queries.length = 0;
      waves = 0;
    },
  };
}

/**
 * Seeds a fresh in-memory SQLite database including daily_bars for all requested
 * listing IDs, then returns a fresh D1 wrapper whose WeakMap caches are cold
 * (simulating a cold Worker isolate reading persisted D1 data).
 */
async function createPrePopulatedColdIsolate(sqlite: DatabaseSync) {
  const bootstrapHarness = createInstrumentedSqliteD1(sqlite);
  await ensureDatabaseReady(bootstrapHarness.db);
  await ensureBarsForListings(
    bootstrapHarness.db,
    SEED_LISTINGS.map((l) => l.id),
  );

  // Create a brand-new D1 wrapper object so dbReadyPromises & verifiedBarListings WeakMaps are cold
  const coldHarness = createInstrumentedSqliteD1(sqlite);
  // Pre-warm ensureDatabaseReady once (separate from endpoint queries, matching steady-state isolate init)
  await ensureDatabaseReady(coldHarness.db);
  coldHarness.resetMetrics();
  return coldHarness;
}

describe('Batched D1 queries & parallelized benchmark fetches', () => {
  it('getCompareBundle (4 FIGIs) stays within 6 queries / 4 waves cold and 5 queries / 3 waves warm', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const harness = await createPrePopulatedColdIsolate(sqlite);
    const repo = new ValuePrismRepository(harness.db);

    const fourFigis = SEED_SECURITIES.slice(0, 4).map((s) => s.shareClassFigi);

    // Cold isolate (verifiedBarListings empty, daily_bars persisted in D1)
    const coldItems = await repo.getCompareBundle(fourFigis, '6M');
    expect(coldItems).toHaveLength(4);
    expect(coldItems.map((i) => i.security.shareClassFigi)).toEqual(fourFigis);
    expect(harness.queries.length).toBeLessThanOrEqual(6);
    expect(harness.getWaves()).toBeLessThanOrEqual(4);

    // Warm isolate (verifiedBarListings populated)
    harness.resetMetrics();
    const warmItems = await repo.getCompareBundle(fourFigis, '6M');
    expect(warmItems).toEqual(coldItems);
    expect(harness.queries.length).toBeLessThanOrEqual(5);
    expect(harness.getWaves()).toBeLessThanOrEqual(3);
  });

  it('getCompareBundle (3-FIGI default) stays within 5 queries / 3 waves warm', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const harness = await createPrePopulatedColdIsolate(sqlite);
    const repo = new ValuePrismRepository(harness.db);

    // Prime verifiedBarListings
    await repo.getCompareBundle([...DEFAULT_COMPARE_FIGIS], '6M');
    harness.resetMetrics();

    const warmItems = await repo.getCompareBundle([...DEFAULT_COMPARE_FIGIS], '6M');
    expect(warmItems).toHaveLength(3);
    expect(warmItems.map((i) => i.security.shareClassFigi)).toEqual([...DEFAULT_COMPARE_FIGIS]);
    expect(harness.queries.length).toBeLessThanOrEqual(5);
    expect(harness.getWaves()).toBeLessThanOrEqual(3);
  });

  it('getBarsAndMarkers with benchmarkEtf=IWVL stays within 9 queries / 4 waves cold and 8 queries / 3 waves warm', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const harness = await createPrePopulatedColdIsolate(sqlite);
    const repo = new ValuePrismRepository(harness.db);

    const targetFigi = SEED_SECURITIES[0].shareClassFigi;

    // Cold isolate
    const coldResult = await repo.getBarsAndMarkers(targetFigi, undefined, '6M', 'IWVL');
    expect(coldResult).not.toBeNull();
    expect(coldResult!.benchmarkSeries?.etfTicker).toBe('IWVL');
    expect(coldResult!.benchmarkSeries?.points.length).toBeGreaterThan(0);
    expect(harness.queries.length).toBeLessThanOrEqual(9);
    expect(harness.getWaves()).toBeLessThanOrEqual(4);

    // Verify ETF holdings query read at most 12 rows from SQL
    const holdingsQueries = harness.queries.filter((q) => /FROM etf_holding_snapshots/i.test(q.sql));
    expect(holdingsQueries).toHaveLength(1);
    expect(holdingsQueries[0].sql).toMatch(/LIMIT \?/i);
    expect(holdingsQueries[0].rowsRead).toBeLessThanOrEqual(12);

    // Warm isolate
    harness.resetMetrics();
    const warmResult = await repo.getBarsAndMarkers(targetFigi, undefined, '6M', 'IWVL');
    expect(warmResult).toEqual(coldResult);
    expect(harness.queries.length).toBeLessThanOrEqual(8);
    expect(harness.getWaves()).toBeLessThanOrEqual(3);
  });

  it('getHoldingsForEtf enforces SQL LIMIT only for positive integer limits and preserves full list when omitted', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const harness = await createPrePopulatedColdIsolate(sqlite);
    const repo = new ValuePrismRepository(harness.db);
    const memRepo = new ValuePrismRepository();

    const limitedD1 = await repo.getHoldingsForEtf('IWVL', 12);
    expect(limitedD1).toHaveLength(12);
    expect(harness.queries[0].sql).toMatch(/LIMIT \?/i);
    expect(harness.queries[0].rowsRead).toBe(12);

    const limitedMem = await memRepo.getHoldingsForEtf('IWVL', 12);
    expect(limitedMem).toEqual(limitedD1);

    harness.resetMetrics();
    const allD1 = await repo.getHoldingsForEtf('IWVL');
    expect(allD1).toHaveLength(33);
    expect(harness.queries[0].sql).not.toMatch(/LIMIT/i);
    expect(harness.queries[0].rowsRead).toBe(33);

    const allMem = await memRepo.getHoldingsForEtf('IWVL');
    expect(allMem).toEqual(allD1);

    // Non-positive or non-integer limits are ignored
    expect(await repo.getHoldingsForEtf('IWVL', 0)).toHaveLength(33);
    expect(await repo.getHoldingsForEtf('IWVL', -5)).toHaveLength(33);
    expect(await repo.getHoldingsForEtf('IWVL', 2.5)).toHaveLength(33);
    expect(await memRepo.getHoldingsForEtf('IWVL', 0)).toHaveLength(33);
  });

  it('getSecuritiesByIdentifiers preserves input order, matches FIGI or id, skips missing, and chunks at 50', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const harness = await createPrePopulatedColdIsolate(sqlite);
    const repo = new ValuePrismRepository(harness.db);
    const memRepo = new ValuePrismRepository();

    const [s0, s1, s2] = SEED_SECURITIES;
    const mixedInput = [s2.id, 'UNKNOWN_FIGI', s0.shareClassFigi, s1.shareClassFigi];

    const d1Result = await repo.getSecuritiesByIdentifiers(mixedInput);
    expect(d1Result.map((s) => s.id)).toEqual([s2.id, s0.id, s1.id]);

    const memResult = await memRepo.getSecuritiesByIdentifiers(mixedInput);
    expect(memResult).toEqual(d1Result);

    // Verify chunking at 50 identifiers keeps every statement <= 100 bound params
    harness.resetMetrics();
    const manyIdentifiers = Array.from({ length: 65 }, (_, i) => `MISSING_${i}`);
    const emptyResult = await repo.getSecuritiesByIdentifiers(manyIdentifiers);
    expect(emptyResult).toEqual([]);
    expect(harness.queries).toHaveLength(2);
    for (const q of harness.queries) {
      expect(q.params.length).toBeLessThanOrEqual(100);
    }
  });

  it('produces identical D1 and in-memory outputs across 1M, 3M, 6M, and 1Y ranges and preserves 404 handling', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const harness = await createPrePopulatedColdIsolate(sqlite);
    const d1Repo = new ValuePrismRepository(harness.db);
    const memRepo = new ValuePrismRepository();

    const figis = [
      SEED_SECURITIES[3].shareClassFigi,
      SEED_SECURITIES[0].shareClassFigi,
      SEED_SECURITIES[2].shareClassFigi,
      SEED_SECURITIES[1].shareClassFigi,
    ];
    const ranges = ['1M', '3M', '6M', '1Y'] as const;

    for (const range of ranges) {
      const d1Compare = await d1Repo.getCompareBundle(figis, range);
      const memCompare = await memRepo.getCompareBundle(figis, range);
      expect(d1Compare).toEqual(memCompare);
      expect(d1Compare.map((item) => item.security.shareClassFigi)).toEqual(figis);

      // Verify etfHoldings sorted descending by weightPct
      for (const item of d1Compare) {
        for (let i = 1; i < item.etfHoldings.length; i += 1) {
          expect(item.etfHoldings[i - 1].weightPct).toBeGreaterThanOrEqual(
            item.etfHoldings[i].weightPct,
          );
        }
      }

      const d1Bars = await d1Repo.getBarsAndMarkers(figis[1], undefined, range, 'IWVL');
      const memBars = await memRepo.getBarsAndMarkers(figis[1], undefined, range, 'IWVL');
      expect(d1Bars).toEqual(memBars);
      expect(d1Bars?.sma20.length).toBeGreaterThan(0);
      expect(d1Bars?.sma50.length).toBeGreaterThan(0);
      expect(d1Bars?.range52w.high).toBeGreaterThanOrEqual(d1Bars?.range52w.low ?? 0);
    }

    // 404 handling through HTTP routes for unknown FIGIs
    const app = createApp();
    const barsNotFound = await app.request(
      '/api/stocks/UNKNOWN_FIGI/bars?benchmarkEtf=IWVL',
      undefined,
      { DB: harness.db } as Env,
    );
    expect(barsNotFound.status).toBe(404);

    const compareNotFound = await app.request(
      '/api/compare?figis=UNKNOWN_1,UNKNOWN_2',
      undefined,
      { DB: harness.db } as Env,
    );
    expect(compareNotFound.status).toBe(404);
  });

  it('ensureBarsForListings seeds missing listings from scratch and skips verified listings on repeat calls', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const harness = createInstrumentedSqliteD1(sqlite);
    await ensureDatabaseReady(harness.db);
    harness.resetMetrics();

    const targetIds = SEED_LISTINGS.slice(0, 3).map((l) => l.id);
    await ensureBarsForListings(harness.db, targetIds);
    // 1 grouped COUNT query + inserts via batch
    expect(harness.queries[0].sql).toMatch(/GROUP BY listing_id/i);
    expect(harness.queries.length).toBeGreaterThan(1);

    // Second call for the same IDs must be a 0-query no-op
    harness.resetMetrics();
    await ensureBarsForListings(harness.db, targetIds);
    expect(harness.queries).toHaveLength(0);
  });
});
