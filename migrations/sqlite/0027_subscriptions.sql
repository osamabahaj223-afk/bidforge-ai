-- 0027: Subscriptions (sqlite). One subscription per company (plan, status, trial and renewal dates,
-- contract price and limit overrides) and its billing history. Plans themselves live in code
-- (src/lib/subscriptions/plans.ts). A company with no row here has no plan assigned and no limits.
CREATE TABLE IF NOT EXISTS tenant_subscriptions (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  plan_code TEXT NOT NULL CHECK (plan_code IN ('starter', 'professional', 'enterprise')),
  status TEXT NOT NULL DEFAULT 'trialing' CHECK (status IN ('trialing', 'active', 'past_due', 'cancelled', 'expired')),
  billing_cycle TEXT NOT NULL DEFAULT 'yearly' CHECK (billing_cycle IN ('yearly', 'monthly')),
  trial_ends_at TEXT,
  current_period_start TEXT,
  current_period_end TEXT,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  pending_plan_code TEXT CHECK (pending_plan_code IS NULL OR pending_plan_code IN ('starter', 'professional', 'enterprise')),
  discount_pct TEXT NOT NULL DEFAULT '0',
  price_override_sar TEXT,
  limit_overrides_json TEXT NOT NULL DEFAULT '{}',
  payment_provider TEXT NOT NULL DEFAULT 'manual',
  provider_customer_ref TEXT,
  provider_subscription_ref TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS subscription_invoices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('subscription', 'upgrade', 'renewal')),
  plan_code TEXT NOT NULL,
  billing_cycle TEXT NOT NULL,
  period_start TEXT,
  period_end TEXT,
  description TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'SAR',
  subtotal_sar TEXT NOT NULL,
  discount_sar TEXT NOT NULL DEFAULT '0.00',
  vat_sar TEXT NOT NULL,
  total_sar TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'void')),
  issued_at TEXT NOT NULL,
  due_at TEXT NOT NULL,
  paid_at TEXT,
  payment_provider TEXT NOT NULL DEFAULT 'manual',
  payment_reference TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_subscription_invoices_tenant ON subscription_invoices(tenant_id, issued_at);
