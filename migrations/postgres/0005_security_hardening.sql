-- 0005: security hardening
--   * account lockout + server-side session revocation columns
--   * Row-Level Security on EVERY tenant-owned table (earlier migrations covered only some),
--     with WITH CHECK so writes are constrained as well as reads
--   * least-privilege grants for the runtime role, append-only audit log
--
-- Role model (see deploy/postgres-init/01-roles.sh):
--   bidforge_owner  owns the schema, runs migrations/seed. Never used by the web process.
--   bidforge_app    runtime role: no DDL, not a table owner, so RLS always applies to it.

ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_requirement_stable_code
  ON extracted_requirements(tenant_id, bid_id, stable_code);

-- `memberships` is deliberately excluded: it is the identity lookup used to establish which
-- tenant a session belongs to, before any tenant context exists.
DO $$
DECLARE
  t TEXT;
BEGIN
  FOR t IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables tb
      ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
    WHERE c.table_schema = 'public'
      AND c.column_name = 'tenant_id'
      AND tb.table_type = 'BASE TABLE'
      AND c.table_name <> 'memberships'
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
    GRANT USAGE ON SCHEMA public TO bidforge_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO bidforge_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO bidforge_app;
    -- The runtime role may read which migrations are applied, nothing more.
    REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM bidforge_app;
    -- Audit log is append-only for the application.
    REVOKE UPDATE, DELETE ON audit_events FROM bidforge_app;
  END IF;
END $$;
