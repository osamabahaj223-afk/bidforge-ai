-- 0017: Several AI provider keys per workspace, and which key each agent uses (SQLite).
-- ai_provider_keys replaces ai_provider_credentials (one key per workspace). Each key has a name the
-- admin chooses, is encrypted with AES-256-GCM by the server (src/server/security/secret-box.ts) and
-- is never returned to a browser: only its last four characters (key_hint) are kept in clear.
-- ai_key_settings holds the main key (used by tender reading, drafting and the assistant, and by all
-- three agents in "shared" mode) and the mode. ai_agent_keys holds each agent's choice in
-- "per_agent" mode: 'main' (same as the main key), 'key' (key_id) or 'rules' (no model).
-- The existing key moves over as the main key, so nothing changes for a workspace until an admin
-- adds more keys. bid_pipeline_agents records the provider and key name each agent used in a run.

CREATE TABLE IF NOT EXISTS ai_provider_keys (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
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
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, name)
);

CREATE INDEX IF NOT EXISTS idx_ai_provider_keys_tenant ON ai_provider_keys(tenant_id, created_at);

CREATE TABLE IF NOT EXISTS ai_key_settings (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'shared' CHECK (mode IN ('shared', 'per_agent')),
  main_key_id TEXT REFERENCES ai_provider_keys(id) ON DELETE SET NULL,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ai_agent_keys (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  agent_key TEXT NOT NULL CHECK (agent_key IN ('tender_analyst', 'proposal_writer', 'compliance_reviewer')),
  choice TEXT NOT NULL DEFAULT 'main' CHECK (choice IN ('main', 'key', 'rules')),
  key_id TEXT REFERENCES ai_provider_keys(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, agent_key)
);

INSERT INTO ai_provider_keys (id, tenant_id, name, provider, model, key_ciphertext, key_hint, last_test_at, last_test_ok, last_test_note, created_by, updated_by, created_at, updated_at)
SELECT id, tenant_id,
  CASE provider WHEN 'openai' THEN 'OpenAI key' WHEN 'anthropic' THEN 'Anthropic Claude key' ELSE 'Google Gemini key' END,
  provider, model, key_ciphertext, key_hint, last_test_at, last_test_ok, last_test_note, created_by, updated_by, created_at, updated_at
FROM ai_provider_credentials;

INSERT INTO ai_key_settings (tenant_id, mode, main_key_id, updated_by, updated_at)
SELECT tenant_id, 'shared', id, updated_by, updated_at FROM ai_provider_credentials;

DROP TABLE IF EXISTS ai_provider_credentials;

ALTER TABLE bid_pipeline_agents ADD COLUMN model_provider TEXT;
ALTER TABLE bid_pipeline_agents ADD COLUMN model_key_name TEXT;
