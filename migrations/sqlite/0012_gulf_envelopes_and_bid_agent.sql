-- 0012: Gulf envelopes and the bid agent (SQLite).
-- The submission profile gains the tender country and the facts needed to check the technical and
-- commercial envelopes outside Saudi Arabia. The bid agent keeps one row per run and one per step;
-- the agent only proposes, and each step records who accepted or skipped it.
-- Dates are ISO calendar dates (YYYY-MM-DD); money is a decimal string (decimal.js).

ALTER TABLE bid_submission_profiles ADD COLUMN country_code TEXT NOT NULL DEFAULT 'SA'
  CHECK (country_code IN ('SA', 'AE', 'AE-DU', 'QA', 'KW', 'OM', 'BH'));
ALTER TABLE bid_submission_profiles ADD COLUMN offer_value TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN estimated_value TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN bid_bond_pct TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN bid_bond_amount TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN bid_bond_valid_until TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN offer_validity_days INTEGER;
ALTER TABLE bid_submission_profiles ADD COLUMN two_envelopes INTEGER;

CREATE TABLE IF NOT EXISTS bid_agent_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'cancelled')),
  current_step INTEGER NOT NULL DEFAULT 0,
  started_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bid_agent_runs_bid ON bid_agent_runs(tenant_id, bid_id, created_at);

CREATE TABLE IF NOT EXISTS bid_agent_steps (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES bid_agent_runs(id) ON DELETE CASCADE,
  step_key TEXT NOT NULL,
  step_index INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'accepted', 'skipped')),
  output_json TEXT NOT NULL DEFAULT '{}',
  model_provider TEXT NOT NULL DEFAULT 'deterministic',
  note TEXT NOT NULL DEFAULT '',
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (run_id, step_key)
);

CREATE INDEX IF NOT EXISTS idx_bid_agent_steps_run ON bid_agent_steps(tenant_id, run_id, step_index);
