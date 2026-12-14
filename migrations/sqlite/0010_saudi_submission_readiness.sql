-- 0010: Saudi tender pre-submission readiness (SQLite).
-- One profile per bid (tender facts that decide which documents apply) and one row per checklist item.
-- Dates are ISO calendar dates (YYYY-MM-DD); money is a decimal string, computed with decimal.js.

CREATE TABLE IF NOT EXISTS bid_submission_profiles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  sector TEXT NOT NULL DEFAULT 'government' CHECK (sector IN ('government', 'private')),
  regime TEXT NOT NULL DEFAULT 'gtpl_1440' CHECK (regime IN ('gtpl_1440', 'gtpl_1448')),
  announcement_date TEXT,
  opening_date TEXT,
  offer_value_sar TEXT,
  initial_guarantee_pct TEXT NOT NULL DEFAULT '1',
  is_local_sme INTEGER NOT NULL DEFAULT 0,
  is_foreign_licensed INTEGER NOT NULL DEFAULT 0,
  requires_classification INTEGER NOT NULL DEFAULT 0,
  is_contracting_works INTEGER NOT NULL DEFAULT 0,
  is_engineering_services INTEGER NOT NULL DEFAULT 0,
  local_content_required INTEGER NOT NULL DEFAULT 0,
  includes_supply_items INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, bid_id)
);

CREATE TABLE IF NOT EXISTS bid_submission_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  item_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'ready', 'not_applicable')),
  reference_no TEXT NOT NULL DEFAULT '',
  issue_date TEXT,
  expiry_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, bid_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_submission_items_bid ON bid_submission_items(tenant_id, bid_id);
