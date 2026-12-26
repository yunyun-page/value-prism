-- Track B1: Watchlist price alerts (MVP storage + CRUD surface).
-- Delivery (email/push) runs in the GitHub Actions batch with provider secrets; this table
-- is the user-owned trigger store the Worker reads and the batch evaluates impersonally.
CREATE TABLE IF NOT EXISTS watchlist_alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  share_class_figi TEXT NOT NULL,
  alert_type TEXT NOT NULL CHECK (alert_type IN ('price_above', 'price_below')),
  threshold REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  last_triggered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_watchlist_alerts_user ON watchlist_alerts(user_id);
CREATE INDEX IF NOT EXISTS idx_watchlist_alerts_security ON watchlist_alerts(share_class_figi);
