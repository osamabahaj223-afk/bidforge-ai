-- 0026: Details a person enters against a "needs confirmation" statement in a proposal section (sqlite).
-- One row per section and statement. statement_key is a hash of the statement's normalized wording, so the
-- details stay linked when the line moves or the section is redrafted. Redrafts read these rows: a statement
-- with details is written from the details, and a statement a person confirmed loses its marker.
CREATE TABLE IF NOT EXISTS section_confirmation_details (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  section_id TEXT NOT NULL REFERENCES draft_sections(id) ON DELETE CASCADE,
  statement_key TEXT NOT NULL,
  statement TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'provided' CHECK (status IN ('provided', 'confirmed')),
  confirmed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  confirmed_at TEXT,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, section_id, statement_key)
);
CREATE INDEX IF NOT EXISTS idx_section_confirmation_details_bid ON section_confirmation_details(tenant_id, bid_id);
