-- 0019: Tender intelligence and requirement tracing (SQLite). See the PostgreSQL file for notes.
ALTER TABLE extracted_requirements ADD COLUMN requirement_type TEXT
  CHECK (requirement_type IS NULL OR requirement_type IN ('technical', 'commercial', 'legal', 'administrative'));
ALTER TABLE extracted_requirements ADD COLUMN trace_code TEXT;
ALTER TABLE extracted_requirements ADD COLUMN clause_ref TEXT;
ALTER TABLE extracted_requirements ADD COLUMN interpretation TEXT;
ALTER TABLE extracted_requirements ADD COLUMN responsible_agent TEXT
  CHECK (responsible_agent IS NULL OR responsible_agent IN ('technical', 'commercial', 'compliance'));
ALTER TABLE extracted_requirements ADD COLUMN evidence_text TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_extracted_requirements_trace_code
  ON extracted_requirements(tenant_id, bid_id, trace_code) WHERE trace_code IS NOT NULL;

ALTER TABLE source_files ADD COLUMN doc_class TEXT;
ALTER TABLE source_files ADD COLUMN doc_class_confidence TEXT;
ALTER TABLE source_files ADD COLUMN doc_class_signals_json TEXT;
ALTER TABLE source_files ADD COLUMN duplicate_of TEXT REFERENCES source_files(id) ON DELETE SET NULL;
ALTER TABLE source_files ADD COLUMN tables_json TEXT;
CREATE INDEX IF NOT EXISTS idx_source_files_hash ON source_files(tenant_id, bid_id, sha256_hash);

CREATE TABLE IF NOT EXISTS bid_intelligence_reports (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  report_json TEXT NOT NULL,
  generated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (bid_id, version)
);
CREATE INDEX IF NOT EXISTS idx_bid_intelligence_reports_bid ON bid_intelligence_reports(tenant_id, bid_id, version);
