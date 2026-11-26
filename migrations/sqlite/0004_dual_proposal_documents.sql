-- BidForge AI — SQLite Migration 0004: Separate Technical & Commercial Proposal Documents

PRAGMA foreign_keys = OFF;

ALTER TABLE document_templates ADD COLUMN document_scope TEXT NOT NULL DEFAULT 'both';

ALTER TABLE bids ADD COLUMN technical_template_id TEXT REFERENCES document_templates(id);
ALTER TABLE bids ADD COLUMN commercial_template_id TEXT REFERENCES document_templates(id);
ALTER TABLE bids ADD COLUMN technical_version_id TEXT;
ALTER TABLE bids ADD COLUMN commercial_version_id TEXT;
ALTER TABLE bids ADD COLUMN technical_status TEXT NOT NULL DEFAULT 'intake';
ALTER TABLE bids ADD COLUMN commercial_status TEXT NOT NULL DEFAULT 'intake';

ALTER TABLE bid_versions ADD COLUMN document_type TEXT NOT NULL DEFAULT 'technical';
ALTER TABLE approvals ADD COLUMN document_type TEXT NOT NULL DEFAULT 'technical';
ALTER TABLE export_artifacts ADD COLUMN document_type TEXT NOT NULL DEFAULT 'technical';
ALTER TABLE findings ADD COLUMN document_type TEXT NOT NULL DEFAULT 'technical';
ALTER TABLE extracted_requirements ADD COLUMN mapped_document_type TEXT NOT NULL DEFAULT 'technical';

-- Rebuild draft_sections to allow the same section_key across 'technical' and 'commercial' documents
CREATE TABLE IF NOT EXISTS draft_sections_v4 (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL DEFAULT 'technical' CHECK (document_type IN ('technical', 'commercial')),
  section_key TEXT NOT NULL,
  title TEXT NOT NULL,
  section_number TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL,
  current_version_id TEXT,
  is_controlled INTEGER NOT NULL DEFAULT 1,
  is_optional INTEGER NOT NULL DEFAULT 0,
  rtl_direction TEXT NOT NULL DEFAULT 'ltr',
  updated_at TEXT NOT NULL,
  UNIQUE (bid_id, document_type, section_key)
);

INSERT INTO draft_sections_v4 (
  id, tenant_id, bid_id, document_type, section_key, title, section_number, sort_order, current_version_id, is_controlled, is_optional, rtl_direction, updated_at
)
SELECT
  id,
  tenant_id,
  bid_id,
  CASE WHEN section_key LIKE 'commercial%' THEN 'commercial' ELSE 'technical' END,
  section_key,
  title,
  COALESCE(section_number, ''),
  sort_order,
  current_version_id,
  is_controlled,
  COALESCE(is_optional, 0),
  rtl_direction,
  updated_at
FROM draft_sections;

DROP TABLE draft_sections;
ALTER TABLE draft_sections_v4 RENAME TO draft_sections;

UPDATE bids
SET technical_template_id = COALESCE(technical_template_id, template_id),
    technical_version_id = COALESCE(technical_version_id, current_version_id),
    technical_status = COALESCE(status, 'intake');

PRAGMA foreign_keys = ON;

CREATE INDEX IF NOT EXISTS idx_draft_sections_bid_doc ON draft_sections(tenant_id, bid_id, document_type, sort_order);
CREATE INDEX IF NOT EXISTS idx_bid_versions_doc ON bid_versions(tenant_id, bid_id, document_type, version_number);
CREATE INDEX IF NOT EXISTS idx_approvals_doc ON approvals(tenant_id, bid_id, document_type, bid_version_id);
