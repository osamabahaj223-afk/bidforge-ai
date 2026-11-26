-- BidForge AI — Local Demo & Test SQLite Migration 0002: Company Profiles, Brand Assets & Branding Snapshots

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
  show_registration_id INTEGER NOT NULL DEFAULT 0,
  show_tax_id INTEGER NOT NULL DEFAULT 0,
  show_address INTEGER NOT NULL DEFAULT 1,
  show_contact INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  is_default INTEGER NOT NULL DEFAULT 0,
  current_version_id TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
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
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS company_profile_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  company_profile_id TEXT NOT NULL REFERENCES company_profiles(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  brand_asset_id TEXT REFERENCES brand_assets(id),
  profile_data_json TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_templates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  language_mode TEXT NOT NULL DEFAULT 'bilingual',
  is_default INTEGER NOT NULL DEFAULT 0,
  current_version_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS template_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES document_templates(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  layout_config_json TEXT NOT NULL,
  created_at TEXT NOT NULL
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
  snapshot_json TEXT NOT NULL,
  snapshot_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

ALTER TABLE bids ADD COLUMN company_profile_id TEXT REFERENCES company_profiles(id);
ALTER TABLE bids ADD COLUMN template_id TEXT REFERENCES document_templates(id);
ALTER TABLE export_artifacts ADD COLUMN branding_snapshot_id TEXT REFERENCES bid_branding_snapshots(id);

CREATE INDEX IF NOT EXISTS idx_cp_tenant ON company_profiles(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_bbs_bid_ver ON bid_branding_snapshots(tenant_id, bid_id, bid_version_id);
