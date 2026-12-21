-- 0017: Company documents kept once per company profile, optional expiry checks, and an Arabic
-- heading on every proposal section (SQLite).
--
-- company_documents: one row per document (commercial registration, zakat and tax, GOSI, chamber
-- of commerce, Saudization...) per company profile. Every tender of the company reads these rows,
-- so a document is entered once. A bid can still mark a document "not needed for this tender".
-- Dates are ISO calendar dates (YYYY-MM-DD) and are optional.

CREATE TABLE IF NOT EXISTS company_documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  company_profile_id TEXT NOT NULL REFERENCES company_profiles(id) ON DELETE CASCADE,
  doc_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready' CHECK (status IN ('pending', 'in_progress', 'ready', 'not_applicable')),
  reference_no TEXT NOT NULL DEFAULT '',
  issue_date TEXT,
  expiry_date TEXT,
  notes TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, company_profile_id, doc_key)
);

CREATE INDEX IF NOT EXISTS idx_company_documents_profile ON company_documents(tenant_id, company_profile_id);

-- Expiry dates are optional until a company turns the check on.
ALTER TABLE company_profiles ADD COLUMN check_document_expiry INTEGER NOT NULL DEFAULT 0;

-- Arabic heading of each section, so an offer can be exported in Arabic or in Arabic and English.
ALTER TABLE draft_sections ADD COLUMN title_ar TEXT NOT NULL DEFAULT '';

-- Older builds appended "(Arabic RTL Ready)" to Arabic section titles; it is not part of the heading.
UPDATE draft_sections
SET title = TRIM(REPLACE(title, '(Arabic RTL Ready)', ''))
WHERE title LIKE '%(Arabic RTL Ready)%';
