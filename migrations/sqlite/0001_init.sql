-- BidForge AI — Local Demo & Test SQLite Schema (Migration 0001)
-- Used ONLY for local demo/test execution when PostgreSQL is not configured.
-- Production deployments MUST use migrations/postgres/0001_init.sql.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  jurisdiction TEXT NOT NULL DEFAULT 'KSA',
  default_currency TEXT NOT NULL DEFAULT 'SAR',
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  mfa_enabled INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS retention_policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  source_days INTEGER NOT NULL DEFAULT 365,
  derived_days INTEGER NOT NULL DEFAULT 365,
  export_days INTEGER NOT NULL DEFAULT 730,
  backup_expiry_note TEXT NOT NULL,
  legal_hold INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS provider_configs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  provider_type TEXT NOT NULL DEFAULT 'demo_deterministic',
  model_name TEXT NOT NULL DEFAULT 'deterministic-template-v1',
  data_region TEXT NOT NULL DEFAULT 'configurable-pending-review',
  endpoint_url TEXT,
  allow_external_inference INTEGER NOT NULL DEFAULT 0,
  training_opt_out INTEGER NOT NULL DEFAULT 1,
  max_tokens_per_run INTEGER NOT NULL DEFAULT 4096,
  kill_switch INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_cards (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'SAR',
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  rate_card_id TEXT NOT NULL REFERENCES rate_cards(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  roles_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review',
  approved_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rule_sets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'KSA',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rule_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  rule_set_id TEXT NOT NULL REFERENCES rule_sets(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  tax_profile_json TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  source_reference TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending_review',
  approved_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approval_policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  bid_type TEXT NOT NULL DEFAULT 'ALL',
  required_stages_json TEXT NOT NULL,
  margin_floor_pct TEXT NOT NULL DEFAULT '22.00',
  allow_exception INTEGER NOT NULL DEFAULT 1,
  exception_approver_role TEXT NOT NULL DEFAULT 'executive_approver',
  is_demo_default INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bids (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  opportunity_code TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'KSA',
  deadline TEXT NOT NULL,
  response_language TEXT NOT NULL DEFAULT 'en',
  currency TEXT NOT NULL DEFAULT 'SAR',
  bid_type TEXT NOT NULL DEFAULT 'IT_SI',
  confidentiality TEXT NOT NULL DEFAULT 'confidential',
  crm_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'intake',
  owner_id TEXT NOT NULL REFERENCES users(id),
  current_version_id TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bid_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  summary_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS source_files (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  original_name TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  sha256_hash TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 1,
  scan_status TEXT NOT NULL DEFAULT 'clean',
  parse_status TEXT NOT NULL DEFAULT 'uploaded',
  parse_error TEXT,
  extracted_pages_json TEXT,
  ocr_used INTEGER NOT NULL DEFAULT 0,
  source_type TEXT NOT NULL DEFAULT 'rfp',
  classification TEXT NOT NULL DEFAULT 'confidential',
  allowed_reuse INTEGER NOT NULL DEFAULT 0,
  retention_policy_id TEXT REFERENCES retention_policies(id),
  uploader_id TEXT NOT NULL REFERENCES users(id),
  version_number INTEGER NOT NULL DEFAULT 1,
  superseded_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS extracted_requirements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  source_file_id TEXT NOT NULL REFERENCES source_files(id) ON DELETE CASCADE,
  stable_code TEXT NOT NULL,
  text TEXT NOT NULL,
  category TEXT NOT NULL,
  mandatory INTEGER NOT NULL DEFAULT 1,
  mandatory_confidence TEXT NOT NULL DEFAULT 'medium',
  deadline TEXT,
  location_page INTEGER NOT NULL DEFAULT 1,
  location_section TEXT NOT NULL DEFAULT '',
  citation_quote TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.85,
  origin_type TEXT NOT NULL DEFAULT 'source_extracted',
  review_status TEXT NOT NULL DEFAULT 'unreviewed',
  owner_id TEXT REFERENCES users(id),
  response_text TEXT NOT NULL DEFAULT '',
  risk_level TEXT NOT NULL DEFAULT 'medium',
  stale INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS knowledge_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  lifecycle_status TEXT NOT NULL DEFAULT 'draft',
  owner_id TEXT NOT NULL REFERENCES users(id),
  confidentiality TEXT NOT NULL DEFAULT 'internal',
  allowed_use TEXT NOT NULL DEFAULT 'proposal_evidence',
  expiry_date TEXT,
  conflict_group TEXT,
  current_version_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS asset_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES knowledge_assets(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  content TEXT NOT NULL,
  source_provenance TEXT NOT NULL,
  approved_by TEXT REFERENCES users(id),
  approved_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bid_disabled_assets (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES knowledge_assets(id) ON DELETE CASCADE,
  disabled_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (bid_id, asset_id)
);

CREATE TABLE IF NOT EXISTS citations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  source_file_id TEXT REFERENCES source_files(id) ON DELETE SET NULL,
  knowledge_asset_id TEXT REFERENCES knowledge_assets(id) ON DELETE SET NULL,
  asset_version_id TEXT REFERENCES asset_versions(id) ON DELETE SET NULL,
  page_number INTEGER,
  section_ref TEXT,
  excerpt TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  status TEXT NOT NULL,
  provider_type TEXT NOT NULL,
  model_name TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  input_summary TEXT NOT NULL,
  output_json TEXT,
  injection_flags_json TEXT,
  error_message TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS retrieval_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  run_id TEXT REFERENCES ai_runs(id) ON DELETE SET NULL,
  asset_id TEXT NOT NULL REFERENCES knowledge_assets(id) ON DELETE CASCADE,
  asset_version_id TEXT NOT NULL REFERENCES asset_versions(id) ON DELETE CASCADE,
  match_score REAL NOT NULL,
  match_reason TEXT NOT NULL,
  included INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS draft_sections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  section_key TEXT NOT NULL,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  current_version_id TEXT,
  is_controlled INTEGER NOT NULL DEFAULT 1,
  rtl_direction TEXT NOT NULL DEFAULT 'ltr',
  updated_at TEXT NOT NULL,
  UNIQUE (bid_id, section_key)
);

CREATE TABLE IF NOT EXISTS draft_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  section_id TEXT NOT NULL REFERENCES draft_sections(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  content TEXT NOT NULL,
  citations_json TEXT NOT NULL DEFAULT '[]',
  needs_confirmation_count INTEGER NOT NULL DEFAULT 0,
  is_demo_output INTEGER NOT NULL DEFAULT 0,
  model_provider TEXT NOT NULL,
  model_name TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  run_id TEXT REFERENCES ai_runs(id) ON DELETE SET NULL,
  retrieved_asset_ids_json TEXT NOT NULL DEFAULT '[]',
  source_ids_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS estimates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  bid_version_id TEXT NOT NULL REFERENCES bid_versions(id) ON DELETE CASCADE,
  rate_card_version_id TEXT REFERENCES rate_versions(id),
  tax_profile_id TEXT REFERENCES rule_versions(id),
  currency TEXT NOT NULL DEFAULT 'SAR',
  line_items_json TEXT NOT NULL,
  overall_discount_pct TEXT NOT NULL DEFAULT '0',
  assumptions TEXT NOT NULL DEFAULT '',
  exclusions TEXT NOT NULL DEFAULT '',
  subtotal TEXT NOT NULL,
  discount_total TEXT NOT NULL,
  taxable_amount TEXT NOT NULL,
  tax_amount TEXT NOT NULL,
  total_price TEXT NOT NULL,
  delivery_cost TEXT NOT NULL,
  gross_margin_pct TEXT NOT NULL,
  markup_pct TEXT NOT NULL,
  margin_floor_pct TEXT NOT NULL,
  below_floor INTEGER NOT NULL DEFAULT 0,
  requires_confirmation INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS findings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  rule_version_id TEXT REFERENCES rule_versions(id),
  severity TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  rationale TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolved_by TEXT REFERENCES users(id),
  resolution_note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  bid_version_id TEXT NOT NULL REFERENCES bid_versions(id) ON DELETE CASCADE,
  version_hash TEXT NOT NULL,
  stage TEXT NOT NULL,
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  is_exception_approval INTEGER NOT NULL DEFAULT 0,
  decided_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS export_artifacts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  bid_version_id TEXT NOT NULL REFERENCES bid_versions(id) ON DELETE CASCADE,
  format TEXT NOT NULL,
  is_draft_watermark INTEGER NOT NULL DEFAULT 1,
  content_hash TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  exported_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  prev_hash TEXT NOT NULL,
  event_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS incidents_dsr (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  record_type TEXT NOT NULL,
  subject_ref TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  details_json TEXT NOT NULL DEFAULT '{}',
  legal_hold INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_bids_tenant ON bids(tenant_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_req_tenant_bid ON extracted_requirements(tenant_id, bid_id);
CREATE INDEX IF NOT EXISTS idx_ka_tenant_status ON knowledge_assets(tenant_id, lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_events(tenant_id, created_at);
