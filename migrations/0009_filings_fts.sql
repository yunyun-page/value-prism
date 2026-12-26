-- Value Prism D1 Migration 0009: Regulatory Filings FTS5 Full-Text Search (Track B4)
--
-- Mirrors the securities_fts pattern: a standalone FTS5 table keyed by filing_id
-- (UNINDEXED) so Wire search can use MATCH instead of LIKE scans across titles,
-- summaries, tickers, issuers, regimes, and document codes. Kept in sync by
-- repository.upsertRegulatoryFilings and rebuilt by bootstrap on seed.

CREATE VIRTUAL TABLE IF NOT EXISTS regulatory_filings_fts USING fts5(
  filing_id UNINDEXED,
  title,
  ai_summary,
  primary_ticker,
  security_name,
  country_code,
  regime,
  doc_code,
  catalyst_tag,
  tokenize='unicode61'
);

DELETE FROM regulatory_filings_fts;

INSERT INTO regulatory_filings_fts (
  filing_id, title, ai_summary, primary_ticker, security_name,
  country_code, regime, doc_code, catalyst_tag
)
SELECT
  id, title, ai_summary, primary_ticker, security_name,
  country_code, regime, doc_code, catalyst_tag
FROM regulatory_filings;
