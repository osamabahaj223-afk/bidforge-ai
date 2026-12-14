-- 0007: Bilingual user preference, normalized BOQ tables, and contractual obligations register (PostgreSQL).

ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_language TEXT NOT NULL DEFAULT 'en';

CREATE TABLE IF NOT EXISTS boq_revisions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  revision_type TEXT NOT NULL CHECK (revision_type IN ('original', 'extracted', 'validated', 'internal_costing', 'client_pricing', 'revised')),
  version_number INTEGER NOT NULL DEFAULT 1,
  source_file_id TEXT REFERENCES source_files(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'SAR',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS boq_items (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  revision_id TEXT NOT NULL REFERENCES boq_revisions(id) ON DELETE CASCADE,
  item_number TEXT NOT NULL DEFAULT '',
  section TEXT NOT NULL DEFAULT '',
  subsection TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  specification TEXT NOT NULL DEFAULT '',
  unit TEXT NOT NULL DEFAULT '',
  original_quantity TEXT NOT NULL DEFAULT '0',
  revised_quantity TEXT NOT NULL DEFAULT '0',
  unit_rate TEXT NOT NULL DEFAULT '0',
  total_amount TEXT NOT NULL DEFAULT '0',
  currency TEXT NOT NULL DEFAULT 'SAR',
  material_cost TEXT NOT NULL DEFAULT '0',
  labour_cost TEXT NOT NULL DEFAULT '0',
  equipment_cost TEXT NOT NULL DEFAULT '0',
  subcontractor_cost TEXT NOT NULL DEFAULT '0',
  logistics_cost TEXT NOT NULL DEFAULT '0',
  overheads TEXT NOT NULL DEFAULT '0',
  contingency TEXT NOT NULL DEFAULT '0',
  risk_allowance TEXT NOT NULL DEFAULT '0',
  profit TEXT NOT NULL DEFAULT '0',
  selling_price TEXT NOT NULL DEFAULT '0',
  assumptions TEXT NOT NULL DEFAULT '',
  exclusions TEXT NOT NULL DEFAULT '',
  source_page INTEGER,
  source_sheet TEXT,
  source_cell TEXT,
  review_status TEXT NOT NULL DEFAULT 'needs_review' CHECK (review_status IN ('confirmed', 'needs_review', 'not_found', 'conflicting', 'assumption', 'user_confirmed')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS boq_validations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  revision_id TEXT NOT NULL REFERENCES boq_revisions(id) ON DELETE CASCADE,
  boq_item_id TEXT REFERENCES boq_items(id) ON DELETE CASCADE,
  issue_type TEXT NOT NULL CHECK (issue_type IN ('duplicate_item_number', 'duplicate_description', 'missing_quantity', 'missing_unit', 'missing_rate', 'incorrect_calculation', 'unpriced_item', 'provisional_sum', 'clarification_required', 'scope_gap')),
  severity TEXT NOT NULL DEFAULT 'warning' CHECK (severity IN ('info', 'warning', 'error')),
  message TEXT NOT NULL,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS obligations_register (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  source_file_id TEXT REFERENCES source_files(id) ON DELETE SET NULL,
  obligation_type TEXT NOT NULL CHECK (obligation_type IN ('contractual_obligation', 'technical_requirement', 'deliverable', 'manpower_requirement', 'equipment_requirement', 'commercial_condition', 'risk_allowance')),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  source_location TEXT NOT NULL DEFAULT '',
  citation_quote TEXT NOT NULL DEFAULT '',
  mandatory BOOLEAN NOT NULL DEFAULT TRUE,
  converted_to_boq_item_id TEXT REFERENCES boq_items(id) ON DELETE SET NULL,
  review_status TEXT NOT NULL DEFAULT 'needs_review' CHECK (review_status IN ('confirmed', 'needs_review', 'not_found', 'conflicting', 'assumption', 'user_confirmed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_boq_revisions_bid ON boq_revisions(tenant_id, bid_id, version_number);
CREATE INDEX IF NOT EXISTS idx_boq_items_revision ON boq_items(tenant_id, revision_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_boq_validations_revision ON boq_validations(tenant_id, revision_id, resolved);
CREATE INDEX IF NOT EXISTS idx_obligations_bid ON obligations_register(tenant_id, bid_id, obligation_type);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['boq_revisions', 'boq_items', 'boq_validations', 'obligations_register']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I USING (tenant_id = current_setting(''app.current_tenant_id'', true)) WITH CHECK (tenant_id = current_setting(''app.current_tenant_id'', true))',
      t, t
    );
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON boq_revisions, boq_items, boq_validations, obligations_register TO bidforge_app;
  END IF;
END $$;
