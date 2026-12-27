import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ensureDatabaseReady } from '@/worker/db/bootstrap';
import { ValuePrismRepository } from '@/worker/db/repository';

function createSqliteD1Spy() {
  const sqlite = new DatabaseSync(':memory:');
  const statements: string[] = [];

  const makeStmt = (sql: string, params: unknown[] = []) => ({
    bind: (...args: unknown[]) => makeStmt(sql, args),
    run: async () => {
      sqlite.prepare(sql).run(...(params as SQLInputValue[]));
      statements.push(sql);
      return { success: true, meta: {} };
    },
    all: async () => {
      const results = sqlite.prepare(sql).all(...(params as SQLInputValue[]));
      statements.push(sql);
      return { results, success: true, meta: {} };
    },
    first: async (col?: string) => {
      const row = sqlite.prepare(sql).get(...(params as SQLInputValue[])) as Record<string, unknown> | undefined;
      statements.push(sql);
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
      sqlite.exec(sql);
      statements.push(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { db, sqlite, statements };
}

describe('Repository hot query shapes and equivalence', () => {
  it('getEtfSectorBreakdown normalizes per ETF in a single D1 round-trip', async () => {
    const { db, sqlite, statements } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    const repo = new ValuePrismRepository(db);

    statements.length = 0;
    const breakdown = await repo.getEtfSectorBreakdown();
    const holdingsQueries = statements.filter(
      (sql) => sql.includes('etf_holding_snapshots') && sql.trim().toUpperCase().startsWith('SELECT'),
    );
    expect(holdingsQueries).toHaveLength(1);
    expect(holdingsQueries[0]).not.toContain('SELECT *');

    const legacy = sqlite
      .prepare(
        `SELECT h.etf_ticker AS ticker, s.gics_sector AS sector,
                SUM(h.weight_pct) AS w, SUM(SUM(h.weight_pct)) OVER (PARTITION BY h.etf_ticker) AS tot
         FROM etf_holding_snapshots h JOIN securities s ON s.id = h.security_id
         GROUP BY h.etf_ticker, s.gics_sector ORDER BY h.etf_ticker, w DESC`,
      )
      .all() as Array<{ ticker: string; sector: string; w: number; tot: number }>;
    expect(legacy.length).toBeGreaterThan(0);
    for (const row of legacy) {
      const expectedPct = row.tot > 0 ? Number(((row.w / row.tot) * 100).toFixed(1)) : 0;
      const found = breakdown[row.ticker]?.find((x) => x.sector === row.sector);
      expect(found?.weightPct).toBe(expectedPct);
    }
    for (const rows of Object.values(breakdown)) {
      for (let i = 1; i < rows.length; i += 1) {
        expect(rows[i - 1].weightPct).toBeGreaterThanOrEqual(rows[i].weightPct);
      }
    }
  });

  it('getPulseTreemapSecurities resolves listings via covering index without window sort', async () => {
    const { db, sqlite, statements } = createSqliteD1Spy();
    await ensureDatabaseReady(db);
    const repo = new ValuePrismRepository(db);

    const planRows = sqlite
      .prepare(
        `EXPLAIN QUERY PLAN
         SELECT s.id
         FROM securities s
         INNER JOIN exchange_listings l ON l.rowid = (
           SELECT l2.rowid
           FROM exchange_listings l2
           WHERE l2.security_id = s.id
           ORDER BY l2.is_primary DESC, l2.rowid ASC
           LIMIT 1
         )`,
      )
      .all() as Array<{ detail: string }>;
    const plan = planRows.map((r) => r.detail).join('\n');
    expect(plan).toContain('COVERING INDEX idx_listings_security_primary');
    expect(plan).not.toContain('TEMP B-TREE FOR ORDER BY');

    statements.length = 0;
    const rows = await repo.getPulseTreemapSecurities();
    const treemapQueries = statements.filter((sql) => sql.includes('FROM securities'));
    expect(treemapQueries).toHaveLength(1);
    expect(treemapQueries[0]).not.toContain('ROW_NUMBER()');

    const legacy = sqlite
      .prepare(
        `SELECT s.id, l.local_ticker
         FROM securities s
         INNER JOIN (
           SELECT security_id, local_ticker, ROW_NUMBER() OVER (
             PARTITION BY security_id ORDER BY is_primary DESC, rowid ASC
           ) AS rn
           FROM exchange_listings
         ) l ON l.security_id = s.id AND l.rn = 1`,
      )
      .all() as Array<{ id: string; local_ticker: string }>;
    expect(rows.length).toBe(legacy.length);
    expect(rows.length).toBeGreaterThan(0);
    const listingByFigi = new Map(rows.map((r) => [r.shareClassFigi, r.primaryListing.localTicker]));
    const figiById = new Map(
      (sqlite.prepare('SELECT id, share_class_figi FROM securities').all() as Array<{ id: string; share_class_figi: string }>).map(
        (s) => [s.id, s.share_class_figi],
      ),
    );
    for (const l of legacy) {
      expect(listingByFigi.get(figiById.get(l.id)!)).toBe(l.local_ticker);
    }
  });
});
