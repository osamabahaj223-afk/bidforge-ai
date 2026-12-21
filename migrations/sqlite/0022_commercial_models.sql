-- 0022: Commercial model (SQLite). See the PostgreSQL file for notes.
CREATE TABLE IF NOT EXISTS bid_commercial_models (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  model_json TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  changed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (bid_id, version)
);
CREATE INDEX IF NOT EXISTS idx_bid_commercial_models_bid ON bid_commercial_models(tenant_id, bid_id, version);
