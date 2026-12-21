import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

interface QueryPlanRow {
  id: number;
  parent: number;
  notused: number;
  detail: string;
}

describe('D1 hot-query index plans (migration 0006)', () => {
  let db: DatabaseSync;
  const migrationsDir = path.resolve(process.cwd(), 'migrations');

  beforeAll(() => {
    db = new DatabaseSync(':memory:');
    const migrationFiles = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of migrationFiles) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      db.exec(sql);
    }
  });

  afterAll(() => {
    db.close();
  });

  function explainPlan(sql: string): string[] {
    const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as unknown as QueryPlanRow[];
    return rows.map((row) => String(row.detail));
  }

  function expectIndexedWithoutTempSort(sql: string, expectedIndex: string): void {
    const details = explainPlan(sql);
    const joined = details.join(' | ');
    expect(joined, `Expected plan for "${sql}" to use ${expectedIndex}, got: ${joined}`).toContain(expectedIndex);
    expect(joined, `Expected plan for "${sql}" not to use temp B-tree sort, got: ${joined}`).not.toContain(
      'USE TEMP B-TREE FOR ORDER BY',
    );
  }

  it('applies migration 0006 idempotently when re-run', () => {
    const migration6 = fs.readFileSync(path.join(migrationsDir, '0006_hot_query_indexes.sql'), 'utf8');
    expect(() => db.exec(migration6)).not.toThrow();
  });

  it('uses idx_news_clusters_updated for unfiltered getNewsClusters()', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM news_event_clusters ORDER BY last_updated_at DESC',
      'idx_news_clusters_updated',
    );
  });

  it('uses idx_news_clusters_security_updated for security-filtered getNewsClusters()', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM news_event_clusters WHERE primary_security_id = ? ORDER BY last_updated_at DESC',
      'idx_news_clusters_security_updated',
    );
  });

  it('uses idx_news_source_articles_cluster for getNewsClusters() source article lookup', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM news_source_articles WHERE cluster_id IN (?, ?, ?)',
      'idx_news_source_articles_cluster',
    );
  });

  it('uses idx_rebalancing_diffs_detected for unfiltered getRebalancingDiffs()', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM rebalancing_diffs ORDER BY detected_date DESC',
      'idx_rebalancing_diffs_detected',
    );
  });

  it('uses idx_rebalancing_diffs_etf_detected for ETF-filtered getRebalancingDiffs()', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM rebalancing_diffs WHERE etf_ticker = ? ORDER BY detected_date DESC',
      'idx_rebalancing_diffs_etf_detected',
    );
  });

  it('uses idx_rebalancing_diffs_security_detected for getRebalancingDiffsForSecurity()', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM rebalancing_diffs WHERE security_id = ? ORDER BY detected_date DESC',
      'idx_rebalancing_diffs_security_detected',
    );
  });

  it('uses idx_filings_filed_at for unfiltered getFilings() with and without LIMIT', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM regulatory_filings ORDER BY filed_at DESC',
      'idx_filings_filed_at',
    );
    expectIndexedWithoutTempSort(
      'SELECT * FROM regulatory_filings ORDER BY filed_at DESC LIMIT ?',
      'idx_filings_filed_at',
    );
  });

  it('uses idx_filings_security_filed_at for security-filtered getFilings() with and without LIMIT', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM regulatory_filings WHERE security_id = ? ORDER BY filed_at DESC',
      'idx_filings_security_filed_at',
    );
    expectIndexedWithoutTempSort(
      'SELECT * FROM regulatory_filings WHERE security_id = ? ORDER BY filed_at DESC LIMIT ?',
      'idx_filings_security_filed_at',
    );
  });

  it('uses hot indexes for getSyncEvidence() news MAX and grouped filings MAX', () => {
    expectIndexedWithoutTempSort(
      'SELECT MAX(last_updated_at) AS v FROM news_event_clusters',
      'idx_news_clusters_updated',
    );
    expectIndexedWithoutTempSort(
      'SELECT regime, MAX(filed_at) AS v, COUNT(*) AS c FROM regulatory_filings GROUP BY regime',
      'idx_filings_regime_filed_at',
    );
  });

  it('uses idx_securities_market_cap for default getScreenerRows()', () => {
    expectIndexedWithoutTempSort(
      `SELECT s.*, COALESCE(v.thesis_status, 'intact') as resolved_thesis_status
       FROM securities s
       LEFT JOIN value_trap_reports v ON v.security_id = s.id
       ORDER BY s.market_cap_usd_billions DESC
       LIMIT ? OFFSET ?`,
      'idx_securities_market_cap',
    );
  });

  it('uses idx_securities_sector_market_cap for getSecuritiesBySector()', () => {
    expectIndexedWithoutTempSort(
      'SELECT * FROM securities WHERE gics_sector = ? ORDER BY market_cap_usd_billions DESC',
      'idx_securities_sector_market_cap',
    );
  });
});
