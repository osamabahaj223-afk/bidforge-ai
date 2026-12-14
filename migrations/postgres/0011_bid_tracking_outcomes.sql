-- 0011: Bid tracking (PostgreSQL). Key dates of a tender (enquiries, site visit, submission, envelope
-- opening, award) and the result once the buyer decides, for win/loss reporting.
-- Dates are ISO calendar dates (YYYY-MM-DD) kept as TEXT so both databases return the same shape;
-- money is a decimal string (decimal.js).

CREATE TABLE IF NOT EXISTS bid_key_dates (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('enquiry_deadline', 'site_visit', 'pre_bid_meeting', 'submission_deadline', 'envelope_opening', 'award_expected', 'other')),
  due_date TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  done BOOLEAN NOT NULL DEFAULT FALSE,
  position INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bid_key_dates_bid ON bid_key_dates(tenant_id, bid_id);
CREATE INDEX IF NOT EXISTS idx_bid_key_dates_due ON bid_key_dates(tenant_id, due_date);

CREATE TABLE IF NOT EXISTS bid_outcomes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  bid_id TEXT NOT NULL REFERENCES bids(id) ON DELETE CASCADE,
  result TEXT NOT NULL DEFAULT 'in_progress' CHECK (result IN ('in_progress', 'submitted', 'won', 'lost', 'cancelled', 'withdrawn', 'no_bid')),
  submitted_on TEXT,
  decided_on TEXT,
  our_price_sar TEXT,
  winning_price_sar TEXT,
  winning_bidder TEXT NOT NULL DEFAULT '',
  loss_reasons TEXT NOT NULL DEFAULT '',
  lessons TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, bid_id)
);

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['bid_key_dates', 'bid_outcomes']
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
    GRANT SELECT, INSERT, UPDATE, DELETE ON bid_key_dates, bid_outcomes TO bidforge_app;
  END IF;
END $$;
