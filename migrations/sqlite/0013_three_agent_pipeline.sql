-- 0013: Three-agent bid pipeline and bid workspace details (SQLite).
-- Bids gain the internal reference number, the client department, the tender fee and the contract
-- duration. The pipeline keeps one row per run, one per agent (Tender Analyst, Proposal Writer,
-- Compliance Reviewer) and one per message the agents pass to each other. Agents only propose: each
-- agent row records who ran it, which model wrote its wording, and who accepted or skipped it.
-- Money is a decimal string (decimal.js).

ALTER TABLE bids ADD COLUMN reference_number TEXT NOT NULL DEFAULT '';
ALTER TABLE bids ADD COLUMN client_department TEXT NOT NULL DEFAULT '';
ALTER TABLE bids ADD COLUMN tender_fee TEXT;
ALTER TABLE bids ADD COLUMN contract_duration TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS bid_pipeline_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'cancelled')),
  started_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bid_pipeline_runs_bid ON bid_pipeline_runs(tenant_id, bid_id, created_at);

CREATE TABLE IF NOT EXISTS bid_pipeline_agents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES bid_pipeline_runs(id) ON DELETE CASCADE,
  agent_key TEXT NOT NULL CHECK (agent_key IN ('tender_analyst', 'proposal_writer', 'compliance_reviewer')),
  position INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'proposed', 'accepted', 'skipped', 'failed')),
  model TEXT NOT NULL DEFAULT 'rules',
  output_json TEXT,
  note TEXT NOT NULL DEFAULT '',
  ran_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  ran_at TEXT,
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (run_id, agent_key)
);

CREATE INDEX IF NOT EXISTS idx_bid_pipeline_agents_run ON bid_pipeline_agents(tenant_id, run_id, position);

CREATE TABLE IF NOT EXISTS bid_pipeline_messages (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES bid_pipeline_runs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  from_speaker TEXT NOT NULL,
  to_speaker TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (run_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_bid_pipeline_messages_run ON bid_pipeline_messages(tenant_id, run_id, seq);
