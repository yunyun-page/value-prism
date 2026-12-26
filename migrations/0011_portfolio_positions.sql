-- Value Prism D1 Migration 0011: Portfolio Tracker positions (Track B2)
--
-- User-owned holdings imported from a CSV (ticker, shares, optional cost basis).
-- Positions feed the Portfolio Tracker UI, which maps held securities back to
-- anchor ETF memberships for a virtual allocation and 12-month equity curve.
CREATE TABLE IF NOT EXISTS portfolio_positions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  security_id TEXT NOT NULL,
  share_class_figi TEXT NOT NULL,
  ticker TEXT NOT NULL,
  shares REAL NOT NULL CHECK (shares > 0),
  cost_basis REAL,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, share_class_figi),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (security_id) REFERENCES securities(id)
);
CREATE INDEX IF NOT EXISTS idx_portfolio_positions_user ON portfolio_positions(user_id);
