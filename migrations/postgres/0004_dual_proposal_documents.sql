-- BidForge AI — PostgreSQL Migration 0004: Separate Technical & Commercial Proposal Documents

ALTER TABLE document_templates
  ADD COLUMN IF NOT EXISTS document_scope TEXT NOT NULL DEFAULT 'both'
  CHECK (document_scope IN ('technical', 'commercial', 'both'));

ALTER TABLE bids
  ADD COLUMN IF NOT EXISTS technical_template_id TEXT REFERENCES document_templates(id),
  ADD COLUMN IF NOT EXISTS commercial_template_id TEXT REFERENCES document_templates(id),
  ADD COLUMN IF NOT EXISTS technical_version_id TEXT,
  ADD COLUMN IF NOT EXISTS commercial_version_id TEXT,
  ADD COLUMN IF NOT EXISTS technical_status TEXT NOT NULL DEFAULT 'intake',
  ADD COLUMN IF NOT EXISTS commercial_status TEXT NOT NULL DEFAULT 'intake';

ALTER TABLE bid_versions
  ADD COLUMN IF NOT EXISTS document_type TEXT NOT NULL DEFAULT 'technical'
  CHECK (document_type IN ('technical', 'commercial'));

ALTER TABLE approvals
  ADD COLUMN IF NOT EXISTS document_type TEXT NOT NULL DEFAULT 'technical'
  CHECK (document_type IN ('technical', 'commercial'));

ALTER TABLE export_artifacts
  ADD COLUMN IF NOT EXISTS document_type TEXT NOT NULL DEFAULT 'technical'
  CHECK (document_type IN ('technical', 'commercial'));

ALTER TABLE findings
  ADD COLUMN IF NOT EXISTS document_type TEXT NOT NULL DEFAULT 'technical'
  CHECK (document_type IN ('technical', 'commercial', 'shared'));

ALTER TABLE extracted_requirements
  ADD COLUMN IF NOT EXISTS mapped_document_type TEXT NOT NULL DEFAULT 'technical'
  CHECK (mapped_document_type IN ('technical', 'commercial', 'both'));

ALTER TABLE draft_sections
  ADD COLUMN IF NOT EXISTS document_type TEXT NOT NULL DEFAULT 'technical'
  CHECK (document_type IN ('technical', 'commercial'));

ALTER TABLE draft_sections DROP CONSTRAINT IF EXISTS draft_sections_bid_id_section_key_key;
ALTER TABLE draft_sections ADD CONSTRAINT draft_sections_bid_doc_sec_key UNIQUE (bid_id, document_type, section_key);

UPDATE bids
SET technical_template_id = COALESCE(technical_template_id, template_id),
    technical_version_id = COALESCE(technical_version_id, current_version_id),
    technical_status = COALESCE(status, 'intake');

CREATE INDEX IF NOT EXISTS idx_draft_sections_bid_doc ON draft_sections(tenant_id, bid_id, document_type, sort_order);
CREATE INDEX IF NOT EXISTS idx_bid_versions_doc ON bid_versions(tenant_id, bid_id, document_type, version_number);
CREATE INDEX IF NOT EXISTS idx_approvals_doc ON approvals(tenant_id, bid_id, document_type, bid_version_id);
