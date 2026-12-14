-- 0008: Bid/No-Bid qualification, supplier registry, and subcontractor quotation comparison (SQLite).

CREATE TABLE IF NOT EXISTS bid_no_bid_assessments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  strategic_fit_score INTEGER NOT NULL CHECK (strategic_fit_score BETWEEN 1 AND 5),
  technical_capability_score INTEGER NOT NULL CHECK (technical_capability_score BETWEEN 1 AND 5),
  commercial_viability_score INTEGER NOT NULL CHECK (commercial_viability_score BETWEEN 1 AND 5),
  resource_availability_score INTEGER NOT NULL CHECK (resource_availability_score BETWEEN 1 AND 5),
  risk_exposure_score INTEGER NOT NULL CHECK (risk_exposure_score BETWEEN 1 AND 5),
  total_weighted_score INTEGER NOT NULL,
  recommendation TEXT NOT NULL CHECK (recommendation IN ('bid', 'conditional_bid', 'no_bid')),
  decision TEXT NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'approved_bid', 'approved_no_bid')),
  rationale TEXT NOT NULL DEFAULT '',
  conditions TEXT NOT NULL DEFAULT '',
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, bid_id)
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  cr_number TEXT NOT NULL DEFAULT '',
  vat_number TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'KSA',
  contact_name TEXT NOT NULL DEFAULT '',
  contact_email TEXT NOT NULL DEFAULT '',
  rating INTEGER NOT NULL DEFAULT 3 CHECK (rating BETWEEN 1 AND 5),
  approved_vendor INTEGER NOT NULL DEFAULT 1,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS supplier_quotes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  boq_item_id TEXT REFERENCES boq_items(id) ON DELETE SET NULL,
  quote_reference TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'SAR',
  quantity TEXT NOT NULL DEFAULT '1',
  unit_price TEXT NOT NULL DEFAULT '0',
  total_price TEXT NOT NULL DEFAULT '0',
  lead_time_days INTEGER NOT NULL DEFAULT 14,
  validity_date TEXT,
  compliant INTEGER NOT NULL DEFAULT 1,
  selected_for_pricing INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bid_no_bid_bid ON bid_no_bid_assessments(tenant_id, bid_id);
CREATE INDEX IF NOT EXISTS idx_suppliers_tenant ON suppliers(tenant_id, name);
CREATE INDEX IF NOT EXISTS idx_supplier_quotes_bid ON supplier_quotes(tenant_id, bid_id, boq_item_id);
