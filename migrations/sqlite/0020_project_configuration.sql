-- 0020: Project configuration and parties (SQLite). See the PostgreSQL file for notes.
CREATE TABLE IF NOT EXISTS bid_configurations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  config_json TEXT NOT NULL,
  changed_sections_json TEXT NOT NULL DEFAULT '[]',
  change_note TEXT NOT NULL DEFAULT '',
  changed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (bid_id, version)
);
CREATE INDEX IF NOT EXISTS idx_bid_configurations_bid ON bid_configurations(tenant_id, bid_id, version);

ALTER TABLE bids ADD COLUMN configuration_version INTEGER;
ALTER TABLE bids ADD COLUMN technical_output_language TEXT
  CHECK (technical_output_language IS NULL OR technical_output_language IN ('en', 'ar', 'bilingual'));
ALTER TABLE bids ADD COLUMN commercial_output_language TEXT
  CHECK (commercial_output_language IS NULL OR commercial_output_language IN ('en', 'ar', 'bilingual'));

CREATE TABLE IF NOT EXISTS bid_parties (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  company_profile_id TEXT REFERENCES company_profiles(id) ON DELETE SET NULL,
  roles_json TEXT NOT NULL DEFAULT '[]',
  custom_roles_json TEXT NOT NULL DEFAULT '[]',
  relationship TEXT,
  custom_relationship TEXT,
  relationship_status TEXT NOT NULL DEFAULT 'unconfirmed'
    CHECK (relationship_status IN ('unconfirmed', 'stated', 'evidenced')),
  evidence_note TEXT NOT NULL DEFAULT '',
  credential_basis TEXT NOT NULL DEFAULT '',
  responsibilities TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bid_parties_bid ON bid_parties(tenant_id, bid_id, sort_order);
