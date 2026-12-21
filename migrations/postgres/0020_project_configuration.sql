-- 0020: Project configuration and parties (PostgreSQL).
-- bid_configurations keeps every saved version of a bid's project setup (jurisdictions, industries,
-- contract types, pricing models, procurement methods, delivery models, payment structures, duration,
-- languages, instructions) as validated JSON, with who changed it and why.
-- bid_parties lists the organisations taking part in one bid, each with its roles in this bid and its
-- relationship to the bidder. A related-party relationship stays 'unconfirmed' until a person states it.
-- The output language columns on bids feed the document content hash, so changing the language of an
-- approved document invalidates its approvals. NULL (no configuration) leaves existing hashes as they are.

CREATE TABLE IF NOT EXISTS bid_configurations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  config_json TEXT NOT NULL,
  changed_sections_json TEXT NOT NULL DEFAULT '[]',
  change_note TEXT NOT NULL DEFAULT '',
  changed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bid_id, version)
);
CREATE INDEX IF NOT EXISTS idx_bid_configurations_bid ON bid_configurations(tenant_id, bid_id, version);

ALTER TABLE bids ADD COLUMN IF NOT EXISTS configuration_version INTEGER;
ALTER TABLE bids ADD COLUMN IF NOT EXISTS technical_output_language TEXT
  CHECK (technical_output_language IS NULL OR technical_output_language IN ('en', 'ar', 'bilingual'));
ALTER TABLE bids ADD COLUMN IF NOT EXISTS commercial_output_language TEXT
  CHECK (commercial_output_language IS NULL OR commercial_output_language IN ('en', 'ar', 'bilingual'));

CREATE TABLE IF NOT EXISTS bid_parties (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  company_profile_id TEXT REFERENCES company_profiles(id) ON DELETE SET NULL,
  roles_json TEXT NOT NULL DEFAULT '[]',
  custom_roles_json TEXT NOT NULL DEFAULT '[]',
  relationship TEXT,
  custom_relationship TEXT,
  relationship_status TEXT NOT NULL DEFAULT 'unconfirmed'
    CHECK (relationship_status IN ('unconfirmed', 'stated', 'evidenced')),
  evidence_note TEXT NOT NULL DEFAULT '',
  credential_basis TEXT NOT NULL DEFAULT '',
  responsibilities TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_bid_parties_bid ON bid_parties(tenant_id, bid_id, sort_order);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['bid_configurations', 'bid_parties']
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
    GRANT SELECT, INSERT, UPDATE, DELETE ON bid_configurations, bid_parties TO bidforge_app;
  END IF;
END $$;
