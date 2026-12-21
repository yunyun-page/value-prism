-- Value Prism D1 Migration 0006: Composite & Descending Hot-Query Indexes
--
-- Eliminates full table scans and temporary B-tree sorts across the five hot
-- D1 tables (news_source_articles, news_event_clusters, rebalancing_diffs,
-- regulatory_filings, securities) while preserving all existing indexes.

CREATE INDEX IF NOT EXISTS idx_news_source_articles_cluster
  ON news_source_articles(cluster_id);

CREATE INDEX IF NOT EXISTS idx_news_clusters_updated
  ON news_event_clusters(last_updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_news_clusters_security_updated
  ON news_event_clusters(primary_security_id, last_updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_rebalancing_diffs_detected
  ON rebalancing_diffs(detected_date DESC);

CREATE INDEX IF NOT EXISTS idx_rebalancing_diffs_etf_detected
  ON rebalancing_diffs(etf_ticker, detected_date DESC);

CREATE INDEX IF NOT EXISTS idx_rebalancing_diffs_security_detected
  ON rebalancing_diffs(security_id, detected_date DESC);

CREATE INDEX IF NOT EXISTS idx_filings_filed_at
  ON regulatory_filings(filed_at DESC);

CREATE INDEX IF NOT EXISTS idx_filings_security_filed_at
  ON regulatory_filings(security_id, filed_at DESC);

CREATE INDEX IF NOT EXISTS idx_filings_regime_filed_at
  ON regulatory_filings(regime, filed_at DESC);

CREATE INDEX IF NOT EXISTS idx_securities_market_cap
  ON securities(market_cap_usd_billions DESC);

CREATE INDEX IF NOT EXISTS idx_securities_sector_market_cap
  ON securities(gics_sector, market_cap_usd_billions DESC);
