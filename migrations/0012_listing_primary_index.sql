-- Value Prism D1 Migration 0012: Primary Listing Lookup Covering Index
--
-- Covers the correlated primary-listing subquery used by /api/pulse so SQLite
-- resolves each security's top listing from one index probe without a temp sort.

CREATE INDEX IF NOT EXISTS idx_listings_security_primary
  ON exchange_listings(security_id, is_primary DESC);
