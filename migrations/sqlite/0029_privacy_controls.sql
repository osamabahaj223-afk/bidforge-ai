-- 0029: Personal data controls (sqlite).
-- privacy_settings holds one row per workspace: where its data may be processed, who to contact about
-- personal data, and the admin's confirmation of the notice shown before tender text may go to an AI
-- provider outside Saudi Arabia. incidents_dsr gains the dates a privacy request or a breach is tracked by.
CREATE TABLE IF NOT EXISTS privacy_settings (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  data_location TEXT NOT NULL DEFAULT 'consent_required' CHECK (data_location IN ('consent_required','ksa_only')),
  controller_name TEXT NOT NULL DEFAULT '',
  privacy_contact_email TEXT NOT NULL DEFAULT '',
  dpo_name TEXT NOT NULL DEFAULT '',
  dpo_email TEXT NOT NULL DEFAULT '',
  external_ai_notice_version TEXT,
  external_ai_ack_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  external_ai_ack_at TEXT,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE incidents_dsr ADD COLUMN due_at TEXT;
ALTER TABLE incidents_dsr ADD COLUMN detected_at TEXT;
ALTER TABLE incidents_dsr ADD COLUMN authority_notified_at TEXT;
ALTER TABLE incidents_dsr ADD COLUMN subjects_notified_at TEXT;
ALTER TABLE incidents_dsr ADD COLUMN raised_by_subject INTEGER NOT NULL DEFAULT 0;
