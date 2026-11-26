-- BidForge AI — SQLite Migration 0003: Proposal Templates, Section Structure & Requirement Mapping

ALTER TABLE document_templates ADD COLUMN client_segment TEXT NOT NULL DEFAULT 'General';
ALTER TABLE document_templates ADD COLUMN industry TEXT NOT NULL DEFAULT 'IT & Systems Integration';
ALTER TABLE document_templates ADD COLUMN proposal_type TEXT NOT NULL DEFAULT 'Technical & Commercial';
ALTER TABLE document_templates ADD COLUMN status TEXT NOT NULL DEFAULT 'approved';
ALTER TABLE document_templates ADD COLUMN source_docx_name TEXT;
ALTER TABLE document_templates ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';

ALTER TABLE draft_sections ADD COLUMN is_optional INTEGER NOT NULL DEFAULT 0;
ALTER TABLE draft_sections ADD COLUMN section_number TEXT NOT NULL DEFAULT '';

ALTER TABLE extracted_requirements ADD COLUMN mapped_section_key TEXT;
ALTER TABLE extracted_requirements ADD COLUMN suggested_section_title TEXT;
ALTER TABLE extracted_requirements ADD COLUMN unmapped_review_required INTEGER NOT NULL DEFAULT 0;
