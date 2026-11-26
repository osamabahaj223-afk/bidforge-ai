-- BidForge AI — PostgreSQL Migration 0003: Proposal Templates, Section Structure & Requirement Mapping

ALTER TABLE document_templates ADD COLUMN IF NOT EXISTS client_segment TEXT NOT NULL DEFAULT 'General';
ALTER TABLE document_templates ADD COLUMN IF NOT EXISTS industry TEXT NOT NULL DEFAULT 'IT & Systems Integration';
ALTER TABLE document_templates ADD COLUMN IF NOT EXISTS proposal_type TEXT NOT NULL DEFAULT 'Technical & Commercial';
ALTER TABLE document_templates ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('draft','approved','retired'));
ALTER TABLE document_templates ADD COLUMN IF NOT EXISTS source_docx_name TEXT;
ALTER TABLE document_templates ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS is_optional BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE draft_sections ADD COLUMN IF NOT EXISTS section_number TEXT NOT NULL DEFAULT '';

ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS mapped_section_key TEXT;
ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS suggested_section_title TEXT;
ALTER TABLE extracted_requirements ADD COLUMN IF NOT EXISTS unmapped_review_required BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE document_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE template_versions ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['document_templates','template_versions']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I', t, t);
    EXECUTE format('CREATE POLICY tenant_isolation_%I ON %I USING (tenant_id = current_setting(''app.current_tenant_id'', true))', t, t);
  END LOOP;
END $$;
