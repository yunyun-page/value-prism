-- Track C5: rebalancing_diffs.security_id was created without a foreign key and without
-- an index (0001 gap). Rebuild the table in place so rows always reference an indexed
-- security, cascading deletes keep the diff ledger consistent, and lookups stay indexed.
ALTER TABLE rebalancing_diffs RENAME TO rebalancing_diffs_old;

CREATE TABLE rebalancing_diffs (
  id TEXT PRIMARY KEY, etf_ticker TEXT NOT NULL, security_id TEXT NOT NULL,
  security_name TEXT NOT NULL, share_class_figi TEXT NOT NULL, primary_ticker TEXT NOT NULL,
  detected_date TEXT NOT NULL, change_type TEXT NOT NULL, previous_weight_pct REAL NOT NULL,
  new_weight_pct REAL NOT NULL, weight_delta_pct REAL NOT NULL, event_cycle TEXT NOT NULL,
  FOREIGN KEY (security_id) REFERENCES securities(id) ON DELETE CASCADE
);

INSERT INTO rebalancing_diffs (id, etf_ticker, security_id, security_name, share_class_figi, primary_ticker, detected_date, change_type, previous_weight_pct, new_weight_pct, weight_delta_pct, event_cycle)
SELECT id, etf_ticker, security_id, security_name, share_class_figi, primary_ticker, detected_date, change_type, previous_weight_pct, new_weight_pct, weight_delta_pct, event_cycle FROM rebalancing_diffs_old;

DROP TABLE rebalancing_diffs_old;

CREATE INDEX IF NOT EXISTS idx_rebalancing_security ON rebalancing_diffs(security_id);
