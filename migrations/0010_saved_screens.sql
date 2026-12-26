-- Value Prism D1 Migration 0010: Saved Screener Screens per user (Track B6)
--
-- Users store up to 20 named screener screens as a JSON array (id, name, slug,
-- filters, createdAt). The shareable URL slug is the canonical screener query
-- string, so /screener?<slug> reproduces a saved screen without server lookup.
ALTER TABLE users ADD COLUMN saved_screens_json TEXT NOT NULL DEFAULT '[]';
