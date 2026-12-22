import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it, vi } from 'vitest';
import { createApp, type Env } from '@/worker/index';
import { ensureDatabaseReady } from '@/worker/db/bootstrap';
import { ValuePrismRepository } from '@/worker/db/repository';
import { SEED_SECURITIES, SEED_VALUE_TRAP_REPORTS } from '@/worker/db/seedData';

const EXPECTED_PULSE_KEYS = [
  'countryCode',
  'dayChangePct',
  'etfOverlapCount',
  'fwdPe',
  'gicsSector',
  'marketCapUsdBillions',
  'name',
  'piotroskiFScore',
  'primaryListing',
  'region',
  'shareClassFigi',
  'shareholderYieldPct',
];

const BASELINE_TREEMAP_BYTES = 55_684;

function createSqliteD1Spy() {
  const sqlite = new DatabaseSync(':memory:');
  const queries: string[] = [];

  const makeStmt = (sql: string, params: unknown[] = []) => ({
    bind: (...args: unknown[]) => makeStmt(sql, args),
    run: async () => {
      queries.push(sql);
      sqlite.prepare(sql).run(...(params as SQLInputValue[]));
      return { success: true, meta: {} };
    },
    all: async () => {
      queries.push(sql);
      return {
        results: sqlite.prepare(sql).all(...(params as SQLInputValue[])),
        success: true,
        meta: {},
      };
    },
    first: async (col?: string) => {
      queries.push(sql);
      const row = sqlite.prepare(sql).get(...(params as SQLInputValue[])) as Record<string, unknown> | undefined;
      if (!row) return null;
      return col ? (row[col] ?? null) : row;
    },
  });

  const db = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async (stmts: Array<{ run: () => Promise<unknown> }>) => {
      const results = [];
      for (const s of stmts) results.push(await s.run());
      return results;
    },
    exec: async (sql: string) => {
      queries.push(sql);
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { db, sqlite, queries };
}

describe('Lean Pulse SQL projection & scalar thesis_status lookup', () => {
  it('GET /api/pulse returns 45 lean 12-field items, cuts payload by >=70%, and skips holdings/reports tables', async () => {
    const { db, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    queries.length = 0;

    const app = createApp();
    const res = await app.request('/api/pulse', undefined, { DB: db } as Env);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      etfs: unknown[];
      compliance: { disclaimer: string; universeNotice: string };
      treemapSecurities: Array<Record<string, unknown>>;
    };

    expect(body.etfs).toHaveLength(7);
    expect(body.compliance.disclaimer).toBeTruthy();
    expect(body.compliance.universeNotice).toBeTruthy();
    expect(body.treemapSecurities).toHaveLength(45);

    for (const item of body.treemapSecurities) {
      expect(Object.keys(item).sort()).toEqual(EXPECTED_PULSE_KEYS);
      expect(Object.keys(item.primaryListing as Record<string, unknown>)).toEqual(['localTicker']);
    }

    // Verify descending marketCapUsdBillions ordering
    for (let i = 1; i < body.treemapSecurities.length; i += 1) {
      expect(Number(body.treemapSecurities[i - 1].marketCapUsdBillions)).toBeGreaterThanOrEqual(
        Number(body.treemapSecurities[i].marketCapUsdBillions),
      );
    }

    // Verify serialized byte reduction >= 70% from 55,684 B baseline
    const treemapBytes = Buffer.byteLength(JSON.stringify(body.treemapSecurities), 'utf8');
    const reductionRatio = (BASELINE_TREEMAP_BYTES - treemapBytes) / BASELINE_TREEMAP_BYTES;
    expect(reductionRatio).toBeGreaterThanOrEqual(0.7);

    // Verify SQL queries never touch etf_holding_snapshots or value_trap_reports
    expect(queries.some((q) => /etf_holding_snapshots/i.test(q))).toBe(false);
    expect(queries.some((q) => /value_trap_reports/i.test(q))).toBe(false);
    expect(queries.some((q) => /report_json/i.test(q))).toBe(false);

    // Verify securities + exchange_listings are loaded via a single joined query
    const secOrListingQueries = queries.filter((q) => /\bsecurities\b|\bexchange_listings\b/i.test(q));
    expect(secOrListingQueries).toHaveLength(1);
    expect(secOrListingQueries[0]).toMatch(/FROM\s+securities/i);
    expect(secOrListingQueries[0]).toMatch(/JOIN[\s\S]*exchange_listings/i);
  });

  it('in-memory seed fallback for GET /api/pulse matches D1 projection shape and ordering', async () => {
    const app = createApp();
    const res = await app.request('/api/pulse');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { treemapSecurities: Array<Record<string, unknown>> };
    expect(body.treemapSecurities).toHaveLength(45);
    for (const item of body.treemapSecurities) {
      expect(Object.keys(item).sort()).toEqual(EXPECTED_PULSE_KEYS);
      expect(Object.keys(item.primaryListing as Record<string, unknown>)).toEqual(['localTicker']);
    }
  });

  it('getPulseTreemapSecurities applies primary-listing fallback and omits securities with no listing', async () => {
    const { db, sqlite } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    const repo = new ValuePrismRepository(db);

    // Insert 3 synthetic securities with high market caps so they sort to the top:
    // 1) primary marked on second listing
    // 2) no primary marked -> first listing wins
    // 3) zero listings -> omitted
    const insertSec = sqlite.prepare(
      `INSERT INTO securities (
        id, share_class_figi, isin, name, country_code, region, gics_sector, gics_industry,
        etf_overlap_count, value_style_tags_json, piotroski_f_score, piotroski_signals_json,
        fwd_pe, pb_ratio, ev_to_cfo, fcf_yield_pct, dividend_yield_pct, buyback_yield_pct,
        shareholder_yield_pct, market_cap_usd_billions, day_change_pct, updated_at
      ) VALUES (?, ?, ?, ?, 'US', 'North America', 'Energy', 'Integrated', 3, '[]', 7, '{}', 10, 1.5, 8, 6, 3, 2, 5, ?, 1.2, '2026-12-01')`,
    );
    insertSec.run('sec-test-primary', 'BBG_TEST_PRIMARY', 'US0000000001', 'Test Primary Co', 9000);
    insertSec.run('sec-test-fallback', 'BBG_TEST_FALLBACK', 'US0000000002', 'Test Fallback Co', 8500);
    insertSec.run('sec-test-nolist', 'BBG_TEST_NOLIST', 'US0000000003', 'Test No Listing Co', 8000);

    const insertLst = sqlite.prepare(
      `INSERT INTO exchange_listings (
        id, security_id, mic, exchange_name, local_ticker, currency, iana_timezone,
        is_primary, delay_type, last_price, day_change_pct
      ) VALUES (?, ?, ?, 'NYSE', ?, 'USD', 'America/New_York', ?, 'EOD', 100, 1.0)`,
    );
    // Non-primary inserted first, primary inserted second -> primary must win
    insertLst.run('lst-t1', 'sec-test-primary', 'XLON', 'SEC_NONPRIM', 0);
    insertLst.run('lst-t2', 'sec-test-primary', 'XNYS', 'SEC_PRIM', 1);
    // Both non-primary -> first inserted must win
    insertLst.run('lst-t3', 'sec-test-fallback', 'XNYS', 'FB_FIRST', 0);
    insertLst.run('lst-t4', 'sec-test-fallback', 'XNAS', 'FB_SECOND', 0);

    const rows = await repo.getPulseTreemapSecurities();
    const byFigi = new Map(rows.map((r) => [r.shareClassFigi, r]));

    expect(byFigi.get('BBG_TEST_PRIMARY')?.primaryListing.localTicker).toBe('SEC_PRIM');
    expect(byFigi.get('BBG_TEST_FALLBACK')?.primaryListing.localTicker).toBe('FB_FIRST');
    expect(byFigi.has('BBG_TEST_NOLIST')).toBe(false);
    expect(rows[0].shareClassFigi).toBe('BBG_TEST_PRIMARY');
    expect(rows[1].shareClassFigi).toBe('BBG_TEST_FALLBACK');
  });

  it('getThesisStatusMap queries scalar thesis_status with 500-ID chunking and zero JSON.parse calls', async () => {
    // 1) In-memory seed fallback
    const seedRepo = new ValuePrismRepository(undefined);
    const allSeed = await seedRepo.getThesisStatusMap();
    expect(allSeed.size).toBe(SEED_VALUE_TRAP_REPORTS.length);
    const firstSeed = SEED_VALUE_TRAP_REPORTS[0];
    expect(allSeed.get(firstSeed.securityId)).toBe(firstSeed.thesisStatus);

    const filteredSeed = await seedRepo.getThesisStatusMap([firstSeed.securityId, 'non-existent-id']);
    expect(filteredSeed.size).toBe(1);
    expect(filteredSeed.get(firstSeed.securityId)).toBe(firstSeed.thesisStatus);
    expect((await seedRepo.getThesisStatusMap([])).size).toBe(0);

    // 2) D1 path
    const { db, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    const repo = new ValuePrismRepository(db);
    queries.length = 0;

    const parseSpy = vi.spyOn(JSON, 'parse');
    try {
      const empty = await repo.getThesisStatusMap([]);
      expect(empty.size).toBe(0);
      expect(queries).toHaveLength(0);

      const allD1 = await repo.getThesisStatusMap();
      expect(allD1.size).toBe(SEED_VALUE_TRAP_REPORTS.length);
      expect(queries).toHaveLength(1);
      expect(queries[0]).toMatch(/SELECT\s+security_id,\s*thesis_status\s+FROM\s+value_trap_reports/i);
      expect(queries[0]).not.toMatch(/report_json/i);

      // Chunking test: 1,005 IDs -> 3 IN queries (500, 500, 5)
      queries.length = 0;
      const manyIds = Array.from({ length: 1005 }, (_, i) => (i === 0 ? firstSeed.securityId : `missing-${i}`));
      const chunked = await repo.getThesisStatusMap(manyIds);
      expect(chunked.get(firstSeed.securityId)).toBe(firstSeed.thesisStatus);
      expect(queries).toHaveLength(3);
      for (const q of queries) {
        expect(q).toMatch(/SELECT\s+security_id,\s*thesis_status\s+FROM\s+value_trap_reports\s+WHERE\s+security_id\s+IN/i);
        expect(q).not.toMatch(/report_json/i);
      }
      expect(parseSpy).not.toHaveBeenCalled();
    } finally {
      parseSpy.mockRestore();
    }
  });

  it('GET /api/etfs/:ticker reads scalar thesis_status without report_json or JSON.parse on reports and defaults missing to intact', async () => {
    const { db, sqlite, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    // Delete one IWVL holding's value_trap_reports row to verify 'intact' fallback
    const holdingRow = sqlite
      .prepare("SELECT security_id FROM etf_holding_snapshots WHERE etf_ticker = 'IWVL' LIMIT 1")
      .get() as { security_id: string };
    sqlite.prepare('DELETE FROM value_trap_reports WHERE security_id = ?').run(holdingRow.security_id);

    queries.length = 0;
    const parseSpy = vi.spyOn(JSON, 'parse');
    const app = createApp();
    let res: Response;
    try {
      res = await app.request('/api/etfs/IWVL', undefined, { DB: db } as Env);
    } finally {
      // Ensure no report_json blob (which always has "bullCaseSummary") was ever parsed
      const parsedReportBlobs = parseSpy.mock.calls.filter(
        ([arg]) => typeof arg === 'string' && arg.includes('bullCaseSummary'),
      );
      parseSpy.mockRestore();
      expect(parsedReportBlobs).toHaveLength(0);
    }

    expect(res.status).toBe(200);
    expect(queries.some((q) => /report_json/i.test(q))).toBe(false);
    expect(queries.some((q) => /SELECT\s+security_id,\s*thesis_status\s+FROM\s+value_trap_reports/i.test(q))).toBe(true);

    const body = (await res.json()) as {
      holdings: Array<{ id: string; thesisStatus: string }>;
    };
    const deletedHolding = body.holdings.find((h) => h.id === holdingRow.security_id);
    expect(deletedHolding?.thesisStatus).toBe('intact');
  });

  it('GET /api/stocks/:figi returns full valueTrapReport for requested security and uses scalar thesis_status for peers', async () => {
    const { db, sqlite, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);

    const shellSec = SEED_SECURITIES.find((s) => s.shareClassFigi === 'BBG001S5V8V9')!;
    const peerWithoutReport = SEED_SECURITIES.find(
      (s) => s.gicsSector === shellSec.gicsSector && s.id !== shellSec.id,
    )!;
    sqlite.prepare('DELETE FROM value_trap_reports WHERE security_id = ?').run(peerWithoutReport.id);

    queries.length = 0;
    const parseSpy = vi.spyOn(JSON, 'parse');
    const app = createApp();
    let res: Response;
    try {
      res = await app.request('/api/stocks/BBG001S5V8V9', undefined, { DB: db } as Env);
    } finally {
      const parsedReportBlobs = parseSpy.mock.calls.filter(
        ([arg]) => typeof arg === 'string' && arg.includes('bullCaseSummary'),
      );
      parseSpy.mockRestore();
      // Exactly 1 report_json parsed: the requested security's own full ValueTrapReport
      expect(parsedReportBlobs).toHaveLength(1);
    }

    expect(res.status).toBe(200);
    const reportJsonQueries = queries.filter((q) => /report_json/i.test(q));
    expect(reportJsonQueries).toHaveLength(1);
    expect(queries.some((q) => /SELECT\s+security_id,\s*thesis_status\s+FROM\s+value_trap_reports/i.test(q))).toBe(true);

    const body = (await res.json()) as {
      valueTrapReport: { securityId: string; thesisStatus: string; bullCaseSummary: string } | null;
      peers: Array<{ id: string; thesisStatus: string }>;
    };
    expect(body.valueTrapReport).not.toBeNull();
    expect(body.valueTrapReport?.securityId).toBe(shellSec.id);
    expect(body.valueTrapReport?.thesisStatus).toBe('strengthening');
    expect(body.valueTrapReport?.bullCaseSummary.length).toBeGreaterThan(10);

    // Peer with deleted report defaults to 'intact'; Shell peer matches report status
    const missingPeer = body.peers.find((p) => p.id === peerWithoutReport.id);
    expect(missingPeer?.thesisStatus).toBe('intact');
    const shellPeer = body.peers.find((p) => p.id === shellSec.id);
    expect(shellPeer?.thesisStatus).toBe('strengthening');
  });

  it('getScreenerRows uses scalar thesis_status instead of selecting report_json', async () => {
    const { db, queries } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    queries.length = 0;

    const repo = new ValuePrismRepository(db);
    const rows = await repo.getScreenerRows({ currency: 'USD' });
    expect(rows).toHaveLength(45);
    expect(queries.some((q) => /report_json/i.test(q))).toBe(false);
    expect(queries.some((q) => /SELECT\s+security_id,\s*thesis_status\s+FROM\s+value_trap_reports/i.test(q))).toBe(true);
  });
});
