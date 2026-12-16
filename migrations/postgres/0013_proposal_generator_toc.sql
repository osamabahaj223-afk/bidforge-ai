-- BidForge AI — PostgreSQL Migration 0013: Proposal Structure Engine (TOC Metadata & Tender Analysis)

ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT '';
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS classification TEXT NOT NULL DEFAULT 'mandatory'
  CHECK (classification IN ('mandatory', 'optional', 'conditional'));
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS owner_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS evidence_required TEXT NOT NULL DEFAULT '';
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS requirement_source TEXT NOT NULL DEFAULT '';
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS source_doc_name TEXT NOT NULL DEFAULT '';
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS source_ref TEXT NOT NULL DEFAULT '';
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS generation_status TEXT NOT NULL DEFAULT 'not_started'
  CHECK (generation_status IN ('not_started', 'drafted', 'reviewed', 'approved'));

CREATE TABLE IF NOT EXISTS bid_tender_analyses (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  client_name TEXT NOT NULL DEFAULT '',
  project_title TEXT NOT NULL DEFAULT '',
  tender_reference TEXT NOT NULL DEFAULT '',
  submission_deadline TEXT,
  prescribed_format TEXT NOT NULL DEFAULT '',
  industry_pack_key TEXT NOT NULL DEFAULT 'it_si',
  evaluation_criteria_json TEXT NOT NULL DEFAULT '[]',
  required_certificates_json TEXT NOT NULL DEFAULT '[]',
  required_personnel_json TEXT NOT NULL DEFAULT '[]',
  bonds_and_terms_json TEXT NOT NULL DEFAULT '{}',
  addenda_summary_json TEXT NOT NULL DEFAULT '[]',
  conflicts_and_gaps_json TEXT NOT NULL DEFAULT '[]',
  analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bid_id)
);

CREATE INDEX IF NOT EXISTS idx_bid_tender_analyses_bid ON bid_tender_analyses(tenant_id, bid_id);

ALTER TABLE bid_tender_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE bid_tender_analyses FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_bid_tender_analyses ON bid_tender_analyses;
CREATE POLICY tenant_isolation_bid_tender_analyses ON bid_tender_analyses
  USING (tenant_id = current_setting('app.current_tenant_id', true));
