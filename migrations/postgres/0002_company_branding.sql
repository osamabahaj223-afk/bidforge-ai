-- BidForge AI — Production PostgreSQL Migration 0002: Company Profiles, Brand Assets & Branding Snapshots

CREATE TABLE IF NOT EXISTS company_profiles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  profile_name TEXT NOT NULL,
  legal_name TEXT NOT NULL,
  display_name TEXT NOT NULL,
  registration_id TEXT NOT NULL DEFAULT '',
  tax_id TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  brand_color TEXT NOT NULL DEFAULT '#0f4c81',
  header_text TEXT NOT NULL DEFAULT '',
  footer_text TEXT NOT NULL DEFAULT '',
  cover_subtitle TEXT NOT NULL DEFAULT 'Technical & Commercial Proposal',
  show_registration_id BOOLEAN NOT NULL DEFAULT FALSE,
  show_tax_id BOOLEAN NOT NULL DEFAULT FALSE,
  show_address BOOLEAN NOT NULL DEFAULT TRUE,
  show_contact BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','enabled','retired')),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  current_version_id TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS brand_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  company_profile_id TEXT NOT NULL REFERENCES company_profiles(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width_px INTEGER,
  height_px INTEGER,
  scan_status TEXT NOT NULL DEFAULT 'clean',
  uploaded_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS company_profile_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  company_profile_id TEXT NOT NULL REFERENCES company_profiles(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  brand_asset_id TEXT REFERENCES brand_assets(id),
  profile_data_json JSONB NOT NULL,
  content_hash TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS document_templates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  language_mode TEXT NOT NULL DEFAULT 'bilingual' CHECK (language_mode IN ('en','ar','bilingual')),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  current_version_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS template_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES document_templates(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  layout_config_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bid_branding_snapshots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  bid_version_id TEXT NOT NULL REFERENCES bid_versions(id) ON DELETE CASCADE,
  company_profile_id TEXT NOT NULL REFERENCES company_profiles(id),
  company_profile_version_id TEXT NOT NULL REFERENCES company_profile_versions(id),
  brand_asset_id TEXT REFERENCES brand_assets(id),
  template_version_id TEXT REFERENCES template_versions(id),
  snapshot_json JSONB NOT NULL,
  snapshot_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE bids ADD COLUMN IF NOT EXISTS company_profile_id TEXT REFERENCES company_profiles(id);
ALTER TABLE bids ADD COLUMN IF NOT EXISTS template_id TEXT REFERENCES document_templates(id);
ALTER TABLE export_artifacts ADD COLUMN IF NOT EXISTS branding_snapshot_id TEXT REFERENCES bid_branding_snapshots(id);

CREATE INDEX IF NOT EXISTS idx_cp_tenant ON company_profiles(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_bbs_bid_ver ON bid_branding_snapshots(tenant_id, bid_id, bid_version_id);

ALTER TABLE company_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_profile_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE bid_branding_snapshots ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['company_profiles','brand_assets','company_profile_versions','bid_branding_snapshots']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I', t, t);
    EXECUTE format('CREATE POLICY tenant_isolation_%I ON %I USING (tenant_id = current_setting(''app.current_tenant_id'', true))', t, t);
  END LOOP;
END $$;
