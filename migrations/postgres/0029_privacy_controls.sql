-- 0029: Personal data controls (postgres).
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
  external_ai_ack_at TIMESTAMPTZ,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE incidents_dsr ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;
ALTER TABLE incidents_dsr ADD COLUMN IF NOT EXISTS detected_at TIMESTAMPTZ;
ALTER TABLE incidents_dsr ADD COLUMN IF NOT EXISTS authority_notified_at TIMESTAMPTZ;
ALTER TABLE incidents_dsr ADD COLUMN IF NOT EXISTS subjects_notified_at TIMESTAMPTZ;
ALTER TABLE incidents_dsr ADD COLUMN IF NOT EXISTS raised_by_subject BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE privacy_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_privacy_settings ON privacy_settings;
CREATE POLICY tenant_isolation_privacy_settings ON privacy_settings
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
    GRANT SELECT, INSERT, UPDATE ON privacy_settings TO bidforge_app;
  END IF;
END $$;

-- The register's Reject and Close actions store 'rejected' and 'closed', which the first schema did not allow.
ALTER TABLE incidents_dsr DROP CONSTRAINT IF EXISTS incidents_dsr_status_check;
ALTER TABLE incidents_dsr ADD CONSTRAINT incidents_dsr_status_check
  CHECK (status IN ('open','in_progress','completed','blocked_legal_hold','rejected','closed'));
