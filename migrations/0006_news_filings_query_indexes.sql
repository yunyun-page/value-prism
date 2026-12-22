-- Value Prism D1 Migration 0006: News & Filings Query Indexes
--
-- Supports bounded ORDER BY ... LIMIT queries on news_event_clusters and
-- regulatory_filings, plus indexed IN (...) lookups on news_source_articles.

CREATE INDEX IF NOT EXISTS idx_news_articles_cluster
  ON news_source_articles(cluster_id);

CREATE INDEX IF NOT EXISTS idx_news_clusters_updated
  ON news_event_clusters(last_updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_filings_filed_at
  ON regulatory_filings(filed_at DESC);
