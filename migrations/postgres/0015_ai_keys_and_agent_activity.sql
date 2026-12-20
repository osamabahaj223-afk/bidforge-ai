-- 0015: Workspace AI provider key and the agent activity log (PostgreSQL).
-- ai_provider_credentials holds at most one key per workspace, encrypted with AES-256-GCM by the
-- server (src/server/security/secret-box.ts). The key itself is never returned to a browser: only
-- its last four characters (key_hint) are kept in clear for an admin to recognise it.
-- bid_pipeline_activity is the step-by-step log of a three-agent run: who did what and when
-- (run started, agent started, tools used, model calls, hand-offs, proposals, people's decisions).
-- Each row stores an English template and its values so the screen can show it in either language.

CREATE TABLE IF NOT EXISTS ai_provider_credentials (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'gemini')),
  model TEXT NOT NULL,
  key_ciphertext TEXT NOT NULL,
  key_hint TEXT NOT NULL DEFAULT '',
  last_test_at TIMESTAMPTZ,
  last_test_ok BOOLEAN,
  last_test_note TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bid_pipeline_activity (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES bid_pipeline_runs(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  actor TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('run', 'start', 'tool', 'model', 'handoff', 'decision', 'review', 'error')),
  text_key TEXT NOT NULL,
  args_json TEXT NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (run_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_bid_pipeline_activity_run ON bid_pipeline_activity(tenant_id, run_id, seq);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_provider_credentials', 'bid_pipeline_activity']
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
    GRANT SELECT, INSERT, UPDATE, DELETE ON ai_provider_credentials, bid_pipeline_activity TO bidforge_app;
  END IF;
END $$;
