-- 0009: Contract risk analysis, EPC registers, industry packs, and compliance standards registry (SQLite).

CREATE TABLE IF NOT EXISTS contract_risk_findings (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  source_file_id TEXT REFERENCES source_files(id) ON DELETE SET NULL,
  clause_ref TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('payment_terms', 'liquidated_damages', 'performance_bond', 'warranty_dlp', 'liability_indemnity', 'termination_suspension', 'governing_law', 'tax_escalation', 'scope_variation', 'general')),
  source_location TEXT NOT NULL DEFAULT '',
  evidence_excerpt TEXT NOT NULL,
  risk_level TEXT NOT NULL DEFAULT 'medium' CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  financial_exposure TEXT NOT NULL DEFAULT '',
  recommended_mitigation TEXT NOT NULL DEFAULT '',
  review_status TEXT NOT NULL DEFAULT 'needs_review' CHECK (review_status IN ('needs_review', 'accepted', 'clarification_requested', 'deviation_proposed', 'resolved')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS epc_registers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  register_type TEXT NOT NULL CHECK (register_type IN ('wbs', 'deliverable', 'procurement_package', 'equipment', 'milestone', 'interface', 'epc_risk')),
  code TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  discipline TEXT NOT NULL DEFAULT 'General',
  owner_role TEXT NOT NULL DEFAULT '',
  target_date TEXT,
  contract_model TEXT NOT NULL DEFAULT 'lump_sum_turnkey',
  status TEXT NOT NULL DEFAULT 'open',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS industry_pack_configs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  pack_key TEXT NOT NULL,
  name TEXT NOT NULL,
  default_currency TEXT NOT NULL DEFAULT 'SAR',
  default_tax_pct TEXT NOT NULL DEFAULT '15',
  contract_models_json TEXT NOT NULL DEFAULT '[]',
  checklist_items_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, pack_key)
);

CREATE TABLE IF NOT EXISTS compliance_standards_registry (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  standard_code TEXT NOT NULL,
  title TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'KSA',
  applicability_status TEXT NOT NULL DEFAULT 'requires_authorized_review' CHECK (applicability_status IN ('applicable', 'conditional', 'not_applicable', 'requires_authorized_review')),
  owner_role TEXT NOT NULL DEFAULT 'admin',
  evidence_notes TEXT NOT NULL DEFAULT '',
  last_reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, standard_code)
);

CREATE INDEX IF NOT EXISTS idx_contract_risk_bid ON contract_risk_findings(tenant_id, bid_id, risk_level);
CREATE INDEX IF NOT EXISTS idx_epc_registers_bid ON epc_registers(tenant_id, bid_id, register_type);
CREATE INDEX IF NOT EXISTS idx_industry_packs_tenant ON industry_pack_configs(tenant_id, active);
CREATE INDEX IF NOT EXISTS idx_compliance_standards_tenant ON compliance_standards_registry(tenant_id, jurisdiction);
