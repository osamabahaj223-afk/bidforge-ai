-- 0022: Commercial model (PostgreSQL).
-- One versioned record per save of a bid's manpower costing and payment terms. Figures are computed
-- on the server with decimal.js from these inputs; nothing computed is stored, so a reader always gets
-- the same result from the same version. The latest version's id is part of the commercial document's
-- content hash, so a change withdraws commercial approvals.

CREATE TABLE IF NOT EXISTS bid_commercial_models (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  model_json TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  changed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bid_id, version)
);
CREATE INDEX IF NOT EXISTS idx_bid_commercial_models_bid ON bid_commercial_models(tenant_id, bid_id, version);

ALTER TABLE bid_commercial_models ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_bid_commercial_models ON bid_commercial_models;
CREATE POLICY tenant_isolation_bid_commercial_models ON bid_commercial_models
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON bid_commercial_models TO bidforge_app;
  END IF;
END $$;
