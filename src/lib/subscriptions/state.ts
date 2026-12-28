/**
 * Pure subscription logic: what a company's subscription means right now, how close it is to its
 * limits, and what an invoice comes to. No database and no clock of its own (callers pass `now`),
 * so the same rules run in tests, on the server and on screen.
 *
 * Money uses decimal.js and is returned as strings with two decimals (AGENTS.md section 3.3).
 */
import Decimal from 'decimal.js';
import {
  INVOICE_DUE_DAYS,
  LIMIT_KEYS,
  PLANS,
  RENEWAL_GRACE_DAYS,
  VAT_RATE_PCT,
  WARNING_THRESHOLD,
  isPlanCode,
  planLimits,
  type BillingCycle,
  type FeatureKey,
  type LimitKey,
  type PlanCode,
  type PlanDefinition,
  type PlanLimits,
} from './plans';

export const STORED_STATUSES = ['trialing', 'active', 'past_due', 'cancelled', 'expired'] as const;
export type StoredStatus = (typeof STORED_STATUSES)[number];

/** What the subscription means today, after dates are taken into account. */
export type EffectiveStatus =
  | 'not_configured'
  | 'trialing'
  | 'trial_ended'
  | 'active'
  | 'ending'
  | 'renewal_due'
  | 'past_due'
  | 'cancelled'
  | 'expired';

export interface SubscriptionRecord {
  tenantId: string;
  planCode: PlanCode;
  status: StoredStatus;
  billingCycle: BillingCycle;
  trialEndsAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  pendingPlanCode: PlanCode | null;
  /** Percent off the plan price, e.g. "40" for the founding offer. */
  discountPct: string;
  /** Contract price per billing cycle in SAR, replacing the plan price, or null. */
  priceOverrideSar: string | null;
  /** Contract limits that replace the plan's own. A key that is present with null means no limit. */
  limitOverrides: Partial<PlanLimits>;
  paymentProvider: string;
  notes: string;
  updatedAt: string | null;
}

export interface EffectiveState {
  configured: boolean;
  status: EffectiveStatus;
  plan: PlanDefinition | null;
  limits: PlanLimits;
  /** New bids, AI runs, uploads and users can be added. Reading and exporting work either way. */
  canCreateWork: boolean;
  /** Whole days left in the trial or the paid period, or in the grace period after renewal. */
  daysLeft: number | null;
  /** The date that matters next: trial end, renewal or the end of the grace period. */
  keyDate: string | null;
}

const DAY_MS = 86_400_000;
const UNLIMITED: PlanLimits = { users: null, bidsPerMonth: null, aiRunsPerMonth: null, storageMb: null };

function time(value: string | null | undefined): number | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
}

function daysBetween(fromMs: number, toMs: number): number {
  return Math.ceil((toMs - fromMs) / DAY_MS);
}

export function addDays(iso: string | Date, days: number): string {
  const base = typeof iso === 'string' ? new Date(iso) : iso;
  return new Date(base.getTime() + days * DAY_MS).toISOString();
}

/** The same calendar day one billing cycle later (31 Jan + 1 month = 28 or 29 Feb). */
export function addCycle(iso: string, cycle: BillingCycle): string {
  const d = new Date(iso);
  const months = cycle === 'yearly' ? 12 : 1;
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return target.toISOString();
}

/** Start of the current calendar month in Riyadh time (UTC+3, no daylight saving), as an ISO instant. */
export function riyadhMonthStart(now: Date): string {
  const riyadh = new Date(now.getTime() + 3 * 3600_000);
  return new Date(Date.UTC(riyadh.getUTCFullYear(), riyadh.getUTCMonth(), 1) - 3 * 3600_000).toISOString();
}

/** The plan limits with the company's contract overrides applied. */
export function effectiveLimits(record: SubscriptionRecord | null): PlanLimits {
  if (!record) return { ...UNLIMITED };
  const base = planLimits(PLANS[record.planCode]);
  const out: PlanLimits = { ...base };
  for (const key of LIMIT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(record.limitOverrides, key)) {
      const v = record.limitOverrides[key];
      out[key] = v === null || v === undefined ? null : Math.max(0, Math.floor(Number(v)));
    }
  }
  return out;
}

export function resolveState(record: SubscriptionRecord | null, now: Date): EffectiveState {
  if (!record) {
    return { configured: false, status: 'not_configured', plan: null, limits: { ...UNLIMITED }, canCreateWork: true, daysLeft: null, keyDate: null };
  }
  const plan = PLANS[record.planCode];
  const limits = effectiveLimits(record);
  const nowMs = now.getTime();
  const base = { configured: true, plan, limits };

  if (record.status === 'expired') return { ...base, status: 'expired', canCreateWork: false, daysLeft: null, keyDate: record.currentPeriodEnd };
  if (record.status === 'cancelled') return { ...base, status: 'cancelled', canCreateWork: false, daysLeft: null, keyDate: record.currentPeriodEnd };

  if (record.status === 'trialing') {
    const end = time(record.trialEndsAt);
    if (end === null) return { ...base, status: 'trialing', canCreateWork: true, daysLeft: null, keyDate: null };
    if (nowMs >= end) return { ...base, status: 'trial_ended', canCreateWork: false, daysLeft: 0, keyDate: record.trialEndsAt };
    return { ...base, status: 'trialing', canCreateWork: true, daysLeft: daysBetween(nowMs, end), keyDate: record.trialEndsAt };
  }

  const end = time(record.currentPeriodEnd);
  if (end !== null && nowMs >= end) {
    if (record.cancelAtPeriodEnd) return { ...base, status: 'cancelled', canCreateWork: false, daysLeft: 0, keyDate: record.currentPeriodEnd };
    const graceEnd = end + RENEWAL_GRACE_DAYS * DAY_MS;
    if (nowMs >= graceEnd) return { ...base, status: 'expired', canCreateWork: false, daysLeft: 0, keyDate: new Date(graceEnd).toISOString() };
    return {
      ...base,
      status: record.status === 'past_due' ? 'past_due' : 'renewal_due',
      canCreateWork: true,
      daysLeft: daysBetween(nowMs, graceEnd),
      keyDate: new Date(graceEnd).toISOString(),
    };
  }

  const daysLeft = end === null ? null : daysBetween(nowMs, end);
  if (record.status === 'past_due') return { ...base, status: 'past_due', canCreateWork: true, daysLeft, keyDate: record.currentPeriodEnd };
  if (record.cancelAtPeriodEnd) return { ...base, status: 'ending', canCreateWork: true, daysLeft, keyDate: record.currentPeriodEnd };
  return { ...base, status: 'active', canCreateWork: true, daysLeft, keyDate: record.currentPeriodEnd };
}

export interface UsageCounts {
  users: number;
  bidsPerMonth: number;
  aiRunsPerMonth: number;
  /** Megabytes, may have decimals. */
  storageMb: number;
}

export type MeterLevel = 'ok' | 'warning' | 'at_limit' | 'over_limit';

export interface UsageMeter {
  key: LimitKey;
  used: number;
  limit: number | null;
  /** 0..1+ share of the limit, or null when there is no limit. */
  share: number | null;
  level: MeterLevel;
}

export function usageMeters(usage: UsageCounts, limits: PlanLimits): UsageMeter[] {
  return LIMIT_KEYS.map((key) => {
    const used = usage[key];
    const limit = limits[key];
    if (limit === null) return { key, used, limit, share: null, level: 'ok' as MeterLevel };
    const share = limit === 0 ? (used > 0 ? Infinity : 1) : used / limit;
    const level: MeterLevel = used > limit ? 'over_limit' : used >= limit ? 'at_limit' : share >= WARNING_THRESHOLD ? 'warning' : 'ok';
    return { key, used, limit, share: Number.isFinite(share) ? share : null, level };
  });
}

export type GateCode = 'subscription_inactive' | 'limit_reached' | 'feature_not_in_plan';

export interface GateRefusal {
  code: GateCode;
  message: string;
  limit?: LimitKey;
}

const STATUS_REFUSAL: Partial<Record<EffectiveStatus, string>> = {
  trial_ended: 'The free trial has ended. Choose a plan on the Subscription page to keep adding work; your bids stay readable.',
  cancelled: 'The subscription has been cancelled. Your bids stay readable; ask the platform owner to restart it to add new work.',
  expired: 'The subscription has expired. Your bids stay readable; renew it to add new work.',
};

const LIMIT_REFUSAL: Record<LimitKey, string> = {
  users: 'The plan allows {0} active users and they are all in use. Upgrade the plan or deactivate a user first.',
  bidsPerMonth: 'The plan allows {0} new bids a month and this month’s are used. Upgrade the plan or wait for next month.',
  aiRunsPerMonth: 'The plan allows {0} AI runs a month and this month’s are used. Upgrade the plan or wait for next month.',
  storageMb: 'The plan allows {0} MB of files and this upload would go over it. Upgrade the plan or remove old files first.',
};

/** Fill `{0}` in a refusal so the API and the screen say the same thing. */
export function fillRefusal(template: string, value: number | string): string {
  return template.replace('{0}', String(value));
}

/**
 * Whether one more unit (or `amount` units, e.g. megabytes) of `key` is allowed. Returns null when
 * allowed, else the reason. Reads and exports are never gated.
 */
export function checkAllowance(state: EffectiveState, usage: UsageCounts, key: LimitKey, amount = 1): GateRefusal | null {
  if (!state.canCreateWork) {
    return { code: 'subscription_inactive', message: STATUS_REFUSAL[state.status] ?? STATUS_REFUSAL.expired! };
  }
  const limit = state.limits[key];
  if (limit === null) return null;
  if (usage[key] + amount > limit) {
    return { code: 'limit_reached', message: fillRefusal(LIMIT_REFUSAL[key], limit), limit: key };
  }
  return null;
}

export function checkFeature(state: EffectiveState, feature: FeatureKey): GateRefusal | null {
  if (!state.configured || !state.plan) return null;
  if (!state.canCreateWork) return { code: 'subscription_inactive', message: STATUS_REFUSAL[state.status] ?? STATUS_REFUSAL.expired! };
  if (state.plan.features.includes(feature)) return null;
  return {
    code: 'feature_not_in_plan',
    message: `This is not part of the ${state.plan.name} plan. Upgrade to Professional or Enterprise to use it.`,
  };
}

/** Plan price for one billing cycle, before discount and VAT. */
export function cyclePrice(record: Pick<SubscriptionRecord, 'planCode' | 'billingCycle' | 'priceOverrideSar'>, planCode: PlanCode = record.planCode): Decimal {
  if (record.priceOverrideSar && planCode === record.planCode) return new Decimal(record.priceOverrideSar);
  const plan = PLANS[planCode];
  if (record.billingCycle === 'monthly' && plan.monthlyPriceSar) return new Decimal(plan.monthlyPriceSar);
  return new Decimal(plan.yearlyPriceSar);
}

export interface InvoiceAmounts {
  subtotalSar: string;
  discountSar: string;
  vatSar: string;
  totalSar: string;
}

export function invoiceAmounts(subtotal: Decimal.Value, discountPct: Decimal.Value): InvoiceAmounts {
  const sub = new Decimal(subtotal).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const pct = Decimal.min(Decimal.max(new Decimal(discountPct || 0), 0), 100);
  const discount = sub.mul(pct).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const net = sub.minus(discount);
  const vat = net.mul(VAT_RATE_PCT).div(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return {
    subtotalSar: sub.toFixed(2),
    discountSar: discount.toFixed(2),
    vatSar: vat.toFixed(2),
    totalSar: net.plus(vat).toFixed(2),
  };
}

/**
 * What an upgrade costs for the rest of the current period: the new plan's price for the days left,
 * less the unused part of the current plan. Never below zero.
 */
/** Share of the current paid period still to come (0..1). */
export function prorationShare(record: SubscriptionRecord, now: Date): Decimal {
  const start = time(record.currentPeriodStart);
  const end = time(record.currentPeriodEnd);
  if (start === null || end === null || end <= start) return new Decimal(0);
  const nowMs = Math.min(Math.max(now.getTime(), start), end);
  return new Decimal(end - nowMs).div(end - start);
}

export function prorationSubtotal(record: SubscriptionRecord, toPlan: PlanCode, now: Date): Decimal {
  const share = prorationShare(record, now);
  if (share.isZero()) return new Decimal(0);
  const current = cyclePrice(record);
  const next = cyclePrice({ ...record, priceOverrideSar: null }, toPlan);
  const diff = next.minus(current).mul(share);
  return Decimal.max(diff, 0).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function invoiceDueDate(issuedAt: string): string {
  return addDays(issuedAt, INVOICE_DUE_DAYS);
}

/** Which way a change of plan goes. */
export function planDirection(from: PlanCode, to: PlanCode): 'upgrade' | 'downgrade' | 'same' {
  const a = PLANS[from].rank;
  const b = PLANS[to].rank;
  return b > a ? 'upgrade' : b < a ? 'downgrade' : 'same';
}

/** Limits the company's current use would break on the target plan, e.g. 5 users on a 3-user plan. */
export function downgradeBlockers(usage: UsageCounts, record: SubscriptionRecord, to: PlanCode): LimitKey[] {
  const target = effectiveLimits({ ...record, planCode: to, limitOverrides: {} });
  return (['users', 'storageMb'] as LimitKey[]).filter((k) => target[k] !== null && usage[k] > (target[k] as number));
}

export function parseRecordRow(row: Record<string, unknown> | null): SubscriptionRecord | null {
  if (!row) return null;
  const plan = String(row.plan_code ?? '');
  if (!isPlanCode(plan)) return null;
  const pending = row.pending_plan_code ? String(row.pending_plan_code) : null;
  let overrides: Partial<PlanLimits> = {};
  try {
    const parsed = JSON.parse(String(row.limit_overrides_json ?? '{}')) as Record<string, unknown>;
    for (const key of LIMIT_KEYS) {
      if (Object.prototype.hasOwnProperty.call(parsed, key)) {
        const v = parsed[key];
        overrides[key] = v === null ? null : Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : null;
      }
    }
  } catch {
    overrides = {};
  }
  const status = String(row.status ?? 'trialing');
  return {
    tenantId: String(row.tenant_id),
    planCode: plan,
    status: (STORED_STATUSES as readonly string[]).includes(status) ? (status as StoredStatus) : 'trialing',
    billingCycle: row.billing_cycle === 'monthly' ? 'monthly' : 'yearly',
    trialEndsAt: (row.trial_ends_at as string | null) ?? null,
    currentPeriodStart: (row.current_period_start as string | null) ?? null,
    currentPeriodEnd: (row.current_period_end as string | null) ?? null,
    cancelAtPeriodEnd: row.cancel_at_period_end === true || Number(row.cancel_at_period_end) === 1,
    pendingPlanCode: pending && isPlanCode(pending) ? pending : null,
    discountPct: row.discount_pct === null || row.discount_pct === undefined ? '0' : String(row.discount_pct),
    priceOverrideSar: row.price_override_sar === null || row.price_override_sar === undefined || row.price_override_sar === '' ? null : String(row.price_override_sar),
    limitOverrides: overrides,
    paymentProvider: String(row.payment_provider ?? 'manual'),
    notes: String(row.notes ?? ''),
    updatedAt: (row.updated_at as string | null) ?? null,
  };
}
