-- 0019: Tender intelligence and requirement tracing (PostgreSQL).
-- Requirements get a typed trace code (TR technical, CR commercial, LG legal, AD administrative), the
-- clause number, an interpretation, the agent responsible for the answer and the bidder's evidence.
-- Source files get an automatic document class, a duplicate link and the tables read from them.
-- Each generated tender intelligence report is kept as a numbered version.
-- Numbered 0019 so it sorts after 0017 and 0018 whichever way the open migrations are renumbered.

ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS requirement_type TEXT
  CHECK (requirement_type IS NULL OR requirement_type IN ('technical', 'commercial', 'legal', 'administrative'));
ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS trace_code TEXT;
ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS clause_ref TEXT;
ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS interpretation TEXT;
ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS responsible_agent TEXT
  CHECK (responsible_agent IS NULL OR responsible_agent IN ('technical', 'commercial', 'compliance'));
ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS evidence_text TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_extracted_requirements_trace_code
  ON extracted_requirements(tenant_id, bid_id, trace_code) WHERE trace_code IS NOT NULL;

ALTER TABLE source_files ADD COLUMN IF NOT EXISTS doc_class TEXT;
ALTER TABLE source_files ADD COLUMN IF NOT EXISTS doc_class_confidence TEXT;
ALTER TABLE source_files ADD COLUMN IF NOT EXISTS doc_class_signals_json TEXT;
ALTER TABLE source_files ADD COLUMN IF NOT EXISTS duplicate_of TEXT REFERENCES source_files(id) ON DELETE SET NULL;
ALTER TABLE source_files ADD COLUMN IF NOT EXISTS tables_json TEXT;
CREATE INDEX IF NOT EXISTS idx_source_files_hash ON source_files(tenant_id, bid_id, sha256_hash);

CREATE TABLE IF NOT EXISTS bid_intelligence_reports (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  report_json TEXT NOT NULL,
  generated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bid_id, version)
);
CREATE INDEX IF NOT EXISTS idx_bid_intelligence_reports_bid ON bid_intelligence_reports(tenant_id, bid_id, version);

ALTER TABLE bid_intelligence_reports ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_bid_intelligence_reports ON bid_intelligence_reports;
CREATE POLICY tenant_isolation_bid_intelligence_reports ON bid_intelligence_reports
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON bid_intelligence_reports TO bidforge_app;
  END IF;
END $$;
