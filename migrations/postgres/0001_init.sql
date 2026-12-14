-- BidForge AI — Production PostgreSQL Schema (Migration 0001)
-- Enforces tenant_id on all tenant-owned tables and defines Row-Level Security (RLS) policies.
-- Run with a superuser or migration role; application queries set `app.current_tenant_id`.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
-- Optional for production semantic search (enable when pgvector is installed):
-- CREATE EXTENSION IF NOT EXISTS "vector";

CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  jurisdiction TEXT NOT NULL DEFAULT 'KSA',
  default_currency TEXT NOT NULL DEFAULT 'SAR',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','bid_owner','contributor','technical_reviewer','commercial_reviewer','executive_approver','auditor')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE IF NOT EXISTS retention_policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  source_days INTEGER NOT NULL DEFAULT 365,
  derived_days INTEGER NOT NULL DEFAULT 365,
  export_days INTEGER NOT NULL DEFAULT 730,
  backup_expiry_note TEXT NOT NULL DEFAULT 'Encrypted backups expire on rotating 30-day schedule unless under legal hold.',
  legal_hold BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS provider_configs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
  provider_type TEXT NOT NULL DEFAULT 'demo_deterministic',
  model_name TEXT NOT NULL DEFAULT 'deterministic-template-v1',
  data_region TEXT NOT NULL DEFAULT 'configurable-pending-review',
  endpoint_url TEXT,
  allow_external_inference BOOLEAN NOT NULL DEFAULT FALSE,
  training_opt_out BOOLEAN NOT NULL DEFAULT TRUE,
  max_tokens_per_run INTEGER NOT NULL DEFAULT 4096,
  kill_switch BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_cards (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'SAR',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rate_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  rate_card_id TEXT NOT NULL REFERENCES rate_cards(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  roles_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review','approved','retired')),
  approved_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rule_sets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'KSA',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rule_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  rule_set_id TEXT NOT NULL REFERENCES rule_sets(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  tax_profile_json JSONB NOT NULL,
  rules_json JSONB NOT NULL,
  source_reference TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (review_status IN ('pending_review','approved','retired')),
  approved_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approval_policies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  bid_type TEXT NOT NULL DEFAULT 'ALL',
  required_stages_json JSONB NOT NULL,
  margin_floor_pct TEXT NOT NULL DEFAULT '22.00',
  allow_exception BOOLEAN NOT NULL DEFAULT TRUE,
  exception_approver_role TEXT NOT NULL DEFAULT 'executive_approver',
  is_demo_default BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bids (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  opportunity_code TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'KSA',
  deadline TIMESTAMPTZ NOT NULL,
  response_language TEXT NOT NULL DEFAULT 'en' CHECK (response_language IN ('en','ar','bilingual')),
  currency TEXT NOT NULL DEFAULT 'SAR',
  bid_type TEXT NOT NULL DEFAULT 'IT_SI',
  confidentiality TEXT NOT NULL DEFAULT 'confidential' CHECK (confidentiality IN ('internal','confidential','restricted')),
  crm_notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'intake' CHECK (status IN ('intake','drafting','in_review','approved','exported','archived')),
  owner_id TEXT NOT NULL REFERENCES users(id),
  current_version_id TEXT,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bid_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  summary_note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  scan_status TEXT NOT NULL DEFAULT 'clean' CHECK (scan_status IN ('pending','clean','quarantined','failed')),
  parse_status TEXT NOT NULL DEFAULT 'uploaded' CHECK (parse_status IN ('uploaded','processing','parsed','failed')),
  parse_error TEXT,
  extracted_pages_json JSONB,
  ocr_used BOOLEAN NOT NULL DEFAULT FALSE,
  source_type TEXT NOT NULL DEFAULT 'rfp',
  classification TEXT NOT NULL DEFAULT 'confidential',
  allowed_reuse BOOLEAN NOT NULL DEFAULT FALSE,
  retention_policy_id TEXT REFERENCES retention_policies(id),
  uploader_id TEXT NOT NULL REFERENCES users(id),
  version_number INTEGER NOT NULL DEFAULT 1,
  superseded_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS extracted_requirements (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  source_file_id TEXT NOT NULL REFERENCES source_files(id) ON DELETE CASCADE,
  stable_code TEXT NOT NULL,
  text TEXT NOT NULL,
  category TEXT NOT NULL,
  mandatory BOOLEAN NOT NULL DEFAULT TRUE,
  mandatory_confidence TEXT NOT NULL DEFAULT 'medium',
  deadline TEXT,
  location_page INTEGER NOT NULL DEFAULT 1,
  location_section TEXT NOT NULL DEFAULT '',
  citation_quote TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.85,
  origin_type TEXT NOT NULL DEFAULT 'source_extracted' CHECK (origin_type IN ('source_extracted','model_inferred')),
  review_status TEXT NOT NULL DEFAULT 'unreviewed' CHECK (review_status IN ('unreviewed','compliant','partial','exception','clarification','not_applicable')),
  owner_id TEXT REFERENCES users(id),
  response_text TEXT NOT NULL DEFAULT '',
  risk_level TEXT NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low','medium','high')),
  stale BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS knowledge_assets (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  tags_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  lifecycle_status TEXT NOT NULL DEFAULT 'draft' CHECK (lifecycle_status IN ('draft','review','approved','retired')),
  owner_id TEXT NOT NULL REFERENCES users(id),
  confidentiality TEXT NOT NULL DEFAULT 'internal',
  allowed_use TEXT NOT NULL DEFAULT 'proposal_evidence',
  expiry_date TEXT,
  conflict_group TEXT,
  current_version_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS asset_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES knowledge_assets(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  content TEXT NOT NULL,
  source_provenance TEXT NOT NULL,
  approved_by TEXT REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bid_disabled_assets (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES knowledge_assets(id) ON DELETE CASCADE,
  disabled_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_runs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued','running','completed','failed','blocked')),
  provider_type TEXT NOT NULL,
  model_name TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  input_summary TEXT NOT NULL,
  output_json JSONB,
  injection_flags_json JSONB,
  error_message TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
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
  included BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS draft_sections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  section_key TEXT NOT NULL,
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  current_version_id TEXT,
  is_controlled BOOLEAN NOT NULL DEFAULT TRUE,
  rtl_direction TEXT NOT NULL DEFAULT 'ltr' CHECK (rtl_direction IN ('ltr','rtl')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bid_id, section_key)
);

CREATE TABLE IF NOT EXISTS draft_versions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  section_id TEXT NOT NULL REFERENCES draft_sections(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  content TEXT NOT NULL,
  citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  needs_confirmation_count INTEGER NOT NULL DEFAULT 0,
  is_demo_output BOOLEAN NOT NULL DEFAULT FALSE,
  model_provider TEXT NOT NULL,
  model_name TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  run_id TEXT REFERENCES ai_runs(id) ON DELETE SET NULL,
  retrieved_asset_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS estimates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  bid_version_id TEXT NOT NULL REFERENCES bid_versions(id) ON DELETE CASCADE,
  rate_card_version_id TEXT REFERENCES rate_versions(id),
  tax_profile_id TEXT REFERENCES rule_versions(id),
  currency TEXT NOT NULL DEFAULT 'SAR',
  line_items_json JSONB NOT NULL,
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
  below_floor BOOLEAN NOT NULL DEFAULT FALSE,
  requires_confirmation BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS findings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  rule_version_id TEXT REFERENCES rule_versions(id),
  severity TEXT NOT NULL CHECK (severity IN ('blocker','warning','info')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  rationale TEXT NOT NULL,
  source_ref TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','exception_granted')),
  resolved_by TEXT REFERENCES users(id),
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  bid_version_id TEXT NOT NULL REFERENCES bid_versions(id) ON DELETE CASCADE,
  version_hash TEXT NOT NULL,
  stage TEXT NOT NULL CHECK (stage IN ('bid_owner','technical_reviewer','commercial_reviewer','executive_approver')),
  reviewer_id TEXT NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK (decision IN ('pending','approved','rejected','changes_requested','invalidated')),
  reason TEXT NOT NULL DEFAULT '',
  is_exception_approval BOOLEAN NOT NULL DEFAULT FALSE,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS export_artifacts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  bid_version_id TEXT NOT NULL REFERENCES bid_versions(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN ('pdf','docx')),
  is_draft_watermark BOOLEAN NOT NULL DEFAULT TRUE,
  content_hash TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  exported_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  prev_hash TEXT NOT NULL,
  event_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS incidents_dsr (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  record_type TEXT NOT NULL CHECK (record_type IN ('incident','dsr_export','dsr_delete')),
  subject_ref TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','completed','blocked_legal_hold')),
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  legal_hold BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

-- Indexes for tenant-scoped queries
CREATE INDEX IF NOT EXISTS idx_bids_tenant ON bids(tenant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_req_tenant_bid ON extracted_requirements(tenant_id, bid_id);
CREATE INDEX IF NOT EXISTS idx_ka_tenant_status ON knowledge_assets(tenant_id, lifecycle_status);
CREATE INDEX IF NOT EXISTS idx_audit_tenant_created ON audit_events(tenant_id, created_at ASC);

-- Row-Level Security (PostgreSQL defense-in-depth)
ALTER TABLE bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE extracted_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE draft_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE estimates ENABLE ROW LEVEL SECURITY;
ALTER TABLE approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE export_artifacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['bids','source_files','extracted_requirements','knowledge_assets','draft_sections','estimates','approvals','export_artifacts','audit_events']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I', t, t);
    EXECUTE format('CREATE POLICY tenant_isolation_%I ON %I USING (tenant_id = current_setting(''app.current_tenant_id'', true))', t, t);
  END LOOP;
END $$;
