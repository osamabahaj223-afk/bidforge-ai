-- 0013: Three-agent bid pipeline and bid workspace details (PostgreSQL).
-- Bids gain the internal reference number, the client department, the tender fee and the contract
-- duration. The pipeline keeps one row per run, one per agent (Tender Analyst, Proposal Writer,
-- Compliance Reviewer) and one per message the agents pass to each other. Agents only propose: each
-- agent row records who ran it, which model wrote its wording, and who accepted or skipped it.
-- Money is a decimal string (decimal.js).

ALTER TABLE bids ADD COLUMN IF NOT EXISTS reference_number TEXT NOT NULL DEFAULT '';
ALTER TABLE bids ADD COLUMN IF NOT EXISTS client_department TEXT NOT NULL DEFAULT '';
ALTER TABLE bids ADD COLUMN IF NOT EXISTS tender_fee TEXT;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS contract_duration TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS bid_pipeline_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'cancelled')),
  started_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  ran_at TIMESTAMPTZ,
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (run_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_bid_pipeline_messages_run ON bid_pipeline_messages(tenant_id, run_id, seq);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['bid_pipeline_runs', 'bid_pipeline_agents', 'bid_pipeline_messages']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I USING (tenant_id = current_setting(''app.current_tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.current_tenant_id'', true))',
      t, t
    );
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON bid_pipeline_runs, bid_pipeline_agents, bid_pipeline_messages TO bidforge_app;
  END IF;
END $$;
