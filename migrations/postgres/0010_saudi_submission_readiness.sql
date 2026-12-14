-- 0010: Saudi tender pre-submission readiness (PostgreSQL).
-- One profile per bid (tender facts that decide which documents apply) and one row per checklist item.
-- Dates are ISO calendar dates (YYYY-MM-DD) kept as TEXT so both databases return the same shape;
-- money is a decimal string, computed with decimal.js.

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
  is_local_sme BOOLEAN NOT NULL DEFAULT FALSE,
  is_foreign_licensed BOOLEAN NOT NULL DEFAULT FALSE,
  requires_classification BOOLEAN NOT NULL DEFAULT FALSE,
  is_contracting_works BOOLEAN NOT NULL DEFAULT FALSE,
  is_engineering_services BOOLEAN NOT NULL DEFAULT FALSE,
  local_content_required BOOLEAN NOT NULL DEFAULT FALSE,
  includes_supply_items BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, bid_id, item_key)
);

CREATE INDEX IF NOT EXISTS idx_submission_items_bid ON bid_submission_items(tenant_id, bid_id);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['bid_submission_profiles', 'bid_submission_items']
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
    GRANT SELECT, INSERT, UPDATE, DELETE ON bid_submission_profiles, bid_submission_items TO bidforge_app;
  END IF;
END $$;
