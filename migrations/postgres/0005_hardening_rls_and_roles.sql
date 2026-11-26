-- BidForge AI — Production PostgreSQL Migration 0005: Fail-Closed Forced RLS & Least-Privilege Runtime Role
-- Run migrations as migration owner/admin role; execute application queries as least-privilege `bidforge_runtime`.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'bidforge_runtime') THEN
    CREATE ROLE bidforge_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO bidforge_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bidforge_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bidforge_runtime;

-- Enable AND FORCE Row-Level Security (defense against table owner bypass) across EVERY tenant-owned table.
DO $$
DECLARE
  t TEXT;
  tenant_tables TEXT[] := ARRAY[
    'retention_policies',
    'provider_configs',
    'rate_cards',
    'rate_versions',
    'rule_sets',
    'rule_versions',
    'approval_policies',
    'bids',
    'bid_versions',
    'source_files',
    'extracted_requirements',
    'knowledge_assets',
    'asset_versions',
    'bid_disabled_assets',
    'citations',
    'ai_runs',
    'retrieval_events',
    'draft_sections',
    'draft_versions',
    'estimates',
    'findings',
    'approvals',
    'export_artifacts',
    'audit_events',
    'incidents_dsr',
    'company_profiles',
    'brand_assets',
    'company_profile_versions',
    'document_templates',
    'template_versions',
    'bid_branding_snapshots'
  ];
BEGIN
  FOREACH t IN ARRAY tenant_tables
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I
       USING (NULLIF(current_setting(''app.current_tenant_id'', true), '''') IS NOT NULL AND tenant_id = current_setting(''app.current_tenant_id'', true))
       WITH CHECK (NULLIF(current_setting(''app.current_tenant_id'', true), '''') IS NOT NULL AND tenant_id = current_setting(''app.current_tenant_id'', true))',
      t, t
    );
  END LOOP;
END $$;

-- Memberships allow scoped login lookup by app.login_user_id (read-only) while forcing tenant_id isolation for all writes & general queries.
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_memberships ON memberships;
CREATE POLICY tenant_isolation_memberships ON memberships
  FOR SELECT
  USING (
    (NULLIF(current_setting(''app.current_tenant_id'', true), '''') IS NOT NULL AND tenant_id = current_setting(''app.current_tenant_id'', true))
    OR
    (NULLIF(current_setting(''app.login_user_id'', true), '''') IS NOT NULL AND user_id = current_setting(''app.login_user_id'', true))
  );
DROP POLICY IF EXISTS tenant_write_memberships ON memberships;
CREATE POLICY tenant_write_memberships ON memberships
  FOR ALL
  USING (NULLIF(current_setting(''app.current_tenant_id'', true), '''') IS NOT NULL AND tenant_id = current_setting(''app.current_tenant_id'', true))
  WITH CHECK (NULLIF(current_setting(''app.current_tenant_id'', true), '''') IS NOT NULL AND tenant_id = current_setting(''app.current_tenant_id'', true));
