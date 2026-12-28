-- 0027: Subscriptions (postgres). One subscription per company (plan, status, trial and renewal dates,
-- contract price and limit overrides) and its billing history. Plans themselves live in code
-- (src/lib/subscriptions/plans.ts). A company with no row here has no plan assigned and no limits.
-- Both tables hold tenant data, so Row-Level Security applies; the platform owner's view reads each
-- company through its own tenant context.
CREATE TABLE IF NOT EXISTS tenant_subscriptions (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL CHECK (plan_code IN ('starter', 'professional', 'enterprise')),
  status TEXT NOT NULL DEFAULT 'trialing' CHECK (status IN ('trialing', 'active', 'past_due', 'cancelled', 'expired')),
  billing_cycle TEXT NOT NULL DEFAULT 'yearly' CHECK (billing_cycle IN ('yearly', 'monthly')),
  trial_ends_at TIMESTAMPTZ,
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
  pending_plan_code TEXT CHECK (pending_plan_code IS NULL OR pending_plan_code IN ('starter', 'professional', 'enterprise')),
  discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
  price_override_sar NUMERIC(14, 2),
  limit_overrides_json TEXT NOT NULL DEFAULT '{}',
  payment_provider TEXT NOT NULL DEFAULT 'manual',
  provider_customer_ref TEXT,
  provider_subscription_ref TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS subscription_invoices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('subscription', 'upgrade', 'renewal')),
  plan_code TEXT NOT NULL,
  billing_cycle TEXT NOT NULL,
  period_start TIMESTAMPTZ,
  period_end TIMESTAMPTZ,
  description TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'SAR',
  subtotal_sar NUMERIC(14, 2) NOT NULL,
  discount_sar NUMERIC(14, 2) NOT NULL DEFAULT 0,
  vat_sar NUMERIC(14, 2) NOT NULL,
  total_sar NUMERIC(14, 2) NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'void')),
  issued_at TIMESTAMPTZ NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  paid_at TIMESTAMPTZ,
  payment_provider TEXT NOT NULL DEFAULT 'manual',
  payment_reference TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_subscription_invoices_tenant ON subscription_invoices(tenant_id, issued_at);

ALTER TABLE tenant_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_tenant_subscriptions ON tenant_subscriptions;
CREATE POLICY tenant_isolation_tenant_subscriptions ON tenant_subscriptions
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

ALTER TABLE subscription_invoices ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_subscription_invoices ON subscription_invoices;
CREATE POLICY tenant_isolation_subscription_invoices ON subscription_invoices
  USING (tenant_id = current_setting('app.current_tenant_id', true))
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'bidforge_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_subscriptions, subscription_invoices TO bidforge_app;
  END IF;
END $$;
