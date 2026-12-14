-- 0012: Gulf envelopes and the bid agent (PostgreSQL).
-- The submission profile gains the tender country and the facts needed to check the technical and
-- commercial envelopes outside Saudi Arabia. The bid agent keeps one row per run and one per step;
-- the agent only proposes, and each step records who accepted or skipped it.
-- Dates are ISO calendar dates (YYYY-MM-DD) kept as TEXT; money is a decimal string (decimal.js).

ALTER TABLE bid_submission_profiles ADD COLUMN IF NOT EXISTS country_code TEXT NOT NULL DEFAULT 'SA';
ALTER TABLE bid_submission_profiles DROP CONSTRAINT IF EXISTS bid_submission_profiles_country_code_check;
ALTER TABLE bid_submission_profiles ADD CONSTRAINT bid_submission_profiles_country_code_check
  CHECK (country_code IN ('SA', 'AE', 'AE-DU', 'QA', 'KW', 'OM', 'BH'));
ALTER TABLE bid_submission_profiles ADD COLUMN IF NOT EXISTS offer_value TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN IF NOT EXISTS estimated_value TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN IF NOT EXISTS bid_bond_pct TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN IF NOT EXISTS bid_bond_amount TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN IF NOT EXISTS bid_bond_valid_until TEXT;
ALTER TABLE bid_submission_profiles ADD COLUMN IF NOT EXISTS offer_validity_days INTEGER;
ALTER TABLE bid_submission_profiles ADD COLUMN IF NOT EXISTS two_envelopes BOOLEAN;

CREATE TABLE IF NOT EXISTS bid_agent_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed', 'cancelled')),
  current_step INTEGER NOT NULL DEFAULT 0,
  started_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (run_id, step_key)
);

CREATE INDEX IF NOT EXISTS idx_bid_agent_steps_run ON bid_agent_steps(tenant_id, run_id, step_index);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['bid_agent_runs', 'bid_agent_steps']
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
    GRANT SELECT, INSERT, UPDATE, DELETE ON bid_agent_runs, bid_agent_steps TO bidforge_app;
  END IF;
END $$;
