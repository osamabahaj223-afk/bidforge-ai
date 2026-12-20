-- 0015: Workspace AI provider key and the agent activity log (SQLite).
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
  last_test_at TEXT,
  last_test_ok INTEGER,
  last_test_note TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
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
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (run_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_bid_pipeline_activity_run ON bid_pipeline_activity(tenant_id, run_id, seq);
