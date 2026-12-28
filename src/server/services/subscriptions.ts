/**
 * Subscriptions on the server: reading a company's plan and usage, the limit checks that routes
 * call before adding work, plan changes by the company's admin, and the platform owner's controls.
 *
 * Every read and write goes through a tenant-scoped adapter, so PostgreSQL Row-Level Security
 * applies; the platform owner's view opens each company through its own tenant context.
 * Money is computed here with decimal.js (src/lib/subscriptions/state.ts), never on screen.
 */
import crypto from 'node:crypto';
import Decimal from 'decimal.js';
import type { SessionContext } from '@/lib/types';
import {
  DEFAULT_TRIAL_DAYS,
  PLANS,
  type BillingCycle,
  type LimitKey,
  type PlanCode,
  type PlanLimits,
  type FeatureKey,
} from '@/lib/subscriptions/plans';
import {
  addCycle,
  addDays,
  checkAllowance,
  checkFeature,
  cyclePrice,
  downgradeBlockers,
  invoiceAmounts,
  invoiceDueDate,
  parseRecordRow,
  planDirection,
  prorationShare,
  prorationSubtotal,
  resolveState,
  riyadhMonthStart,
  usageMeters,
  type EffectiveState,
  type GateRefusal,
  type StoredStatus,
  type SubscriptionRecord,
  type UsageCounts,
  type UsageMeter,
} from '@/lib/subscriptions/state';
import { getConfig } from '../config';
import type { DatabaseAdapter } from '../db/adapter';
import { randomId } from '../security/crypto';
import { recordAuditEvent } from './audit';
import { billingProviderFor } from './billing/provider';

export interface InvoiceRow {
  id: string;
  invoice_number: string;
  kind: 'subscription' | 'upgrade' | 'renewal';
  plan_code: string;
  billing_cycle: string;
  period_start: string | null;
  period_end: string | null;
  description: string;
  currency: string;
  subtotal_sar: string;
  discount_sar: string;
  vat_sar: string;
  total_sar: string;
  status: 'issued' | 'paid' | 'void';
  issued_at: string;
  due_at: string;
  paid_at: string | null;
  payment_provider: string;
  payment_reference: string | null;
}

export interface SubscriptionSnapshot {
  record: SubscriptionRecord | null;
  state: EffectiveState;
  usage: UsageCounts;
  meters: UsageMeter[];
  invoices: InvoiceRow[];
  openInvoiceTotalSar: string;
  billing: { provider: string; testMode: boolean; instructions: string };
}

export class SubscriptionError extends Error {
  constructor(
    message: string,
    public readonly status: number = 409
  ) {
    super(message);
  }
}

/** The platform owner is a workspace admin whose email the operator listed in PLATFORM_OWNER_EMAILS. */
export function isPlatformOwner(session: Pick<SessionContext, 'role' | 'email'>): boolean {
  // Read from the configuration on every call (not the session flag), so removing an address takes effect at once.
  if (session.role !== 'admin') return false;
  return getConfig().platformOwnerEmails.includes(session.email.trim().toLowerCase());
}

export async function loadSubscription(db: DatabaseAdapter, tenantId: string): Promise<SubscriptionRecord | null> {
  const row = await db.queryOne<Record<string, unknown>>(`SELECT * FROM tenant_subscriptions WHERE tenant_id = ?`, [tenantId]);
  return parseRecordRow(row);
}

export async function loadUsage(db: DatabaseAdapter, tenantId: string, now: Date = new Date()): Promise<UsageCounts> {
  const monthStart = riyadhMonthStart(now);
  const [users, bids, aiRuns, agentRuns, pipelineRuns, files, brand] = await Promise.all([
    db.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ? AND u.is_active = TRUE`,
      [tenantId]
    ),
    db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM bids WHERE tenant_id = ? AND created_at >= ?`, [tenantId, monthStart]),
    db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM ai_runs WHERE tenant_id = ? AND created_at >= ?`, [tenantId, monthStart]),
    db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM bid_agent_runs WHERE tenant_id = ? AND created_at >= ?`, [tenantId, monthStart]),
    db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM bid_pipeline_runs WHERE tenant_id = ? AND created_at >= ?`, [tenantId, monthStart]),
    db.queryOne<{ total: number | string | null }>(`SELECT COALESCE(SUM(size_bytes), 0) AS total FROM source_files WHERE tenant_id = ?`, [tenantId]),
    db.queryOne<{ total: number | string | null }>(`SELECT COALESCE(SUM(size_bytes), 0) AS total FROM brand_assets WHERE tenant_id = ?`, [tenantId]),
  ]);
  const bytes = Number(files?.total ?? 0) + Number(brand?.total ?? 0);
  return {
    users: Number(users?.count ?? 0),
    bidsPerMonth: Number(bids?.count ?? 0),
    aiRunsPerMonth: Number(aiRuns?.count ?? 0) + Number(agentRuns?.count ?? 0) + Number(pipelineRuns?.count ?? 0),
    storageMb: Math.round((bytes / (1024 * 1024)) * 100) / 100,
  };
}

export async function listInvoices(db: DatabaseAdapter, tenantId: string): Promise<InvoiceRow[]> {
  const rows = await db.query<InvoiceRow>(
    `SELECT id, invoice_number, kind, plan_code, billing_cycle, period_start, period_end, description, currency,
            subtotal_sar, discount_sar, vat_sar, total_sar, status, issued_at, due_at, paid_at, payment_provider, payment_reference
     FROM subscription_invoices WHERE tenant_id = ? ORDER BY issued_at DESC, invoice_number DESC`,
    [tenantId]
  );
  return rows.map((r) => ({
    ...r,
    subtotal_sar: money(r.subtotal_sar),
    discount_sar: money(r.discount_sar),
    vat_sar: money(r.vat_sar),
    total_sar: money(r.total_sar),
  }));
}

function money(value: unknown): string {
  const n = String(value ?? '0');
  return /^-?\d+(\.\d+)?$/.test(n) ? (Number.isInteger(Number(n)) && !n.includes('.') ? `${n}.00` : n) : '0.00';
}

function sumMoney(values: string[]): string {
  // Two-decimal strings: add as integer halalas so no float rounding creeps in.
  let halalas = BigInt(0);
  for (const v of values) {
    const [int, frac = ''] = v.split('.');
    halalas += BigInt(int ?? '0') * BigInt(100) + BigInt((frac + '00').slice(0, 2)) * (v.startsWith('-') ? BigInt(-1) : BigInt(1));
  }
  const neg = halalas < BigInt(0);
  const abs = neg ? -halalas : halalas;
  return `${neg ? '-' : ''}${abs / BigInt(100)}.${(abs % BigInt(100)).toString().padStart(2, '0')}`;
}

export async function subscriptionSnapshot(db: DatabaseAdapter, tenantId: string, now: Date = new Date()): Promise<SubscriptionSnapshot> {
  const [record, usage, invoices] = await Promise.all([loadSubscription(db, tenantId), loadUsage(db, tenantId, now), listInvoices(db, tenantId)]);
  const state = resolveState(record, now);
  const provider = billingProviderFor(record?.paymentProvider ?? getConfig().billingProvider);
  const collection = await provider.requestPayment({
    invoiceId: '',
    invoiceNumber: '',
    tenantId,
    tenantName: '',
    totalSar: '0.00',
    description: '',
    dueAt: now.toISOString(),
  });
  return {
    record,
    state,
    usage,
    meters: usageMeters(usage, state.limits),
    invoices,
    openInvoiceTotalSar: sumMoney(invoices.filter((i) => i.status === 'issued').map((i) => i.total_sar)),
    billing: { provider: provider.id, testMode: provider.testMode, instructions: collection.instructions },
  };
}

/** The reason new work is refused, or null. Used by every route that adds users, bids, AI runs or files. */
export async function subscriptionRefusal(
  db: DatabaseAdapter,
  tenantId: string,
  key: LimitKey,
  amount = 1,
  now: Date = new Date()
): Promise<GateRefusal | null> {
  const record = await loadSubscription(db, tenantId);
  if (!record) return null;
  const state = resolveState(record, now);
  const usage = await loadUsage(db, tenantId, now);
  return checkAllowance(state, usage, key, amount);
}

export async function featureRefusal(db: DatabaseAdapter, tenantId: string, feature: FeatureKey, now: Date = new Date()): Promise<GateRefusal | null> {
  const record = await loadSubscription(db, tenantId);
  if (!record) return null;
  return checkFeature(resolveState(record, now), feature);
}

async function writeRecord(db: DatabaseAdapter, record: SubscriptionRecord, actorId: string | null, now: Date): Promise<void> {
  const values = [
    record.planCode,
    record.status,
    record.billingCycle,
    record.trialEndsAt,
    record.currentPeriodStart,
    record.currentPeriodEnd,
    record.cancelAtPeriodEnd,
    record.pendingPlanCode,
    record.discountPct,
    record.priceOverrideSar,
    JSON.stringify(record.limitOverrides),
    record.paymentProvider,
    record.notes,
    now.toISOString(),
    actorId,
  ];
  await db.execute(
    `INSERT INTO tenant_subscriptions (tenant_id, plan_code, status, billing_cycle, trial_ends_at, current_period_start, current_period_end,
       cancel_at_period_end, pending_plan_code, discount_pct, price_override_sar, limit_overrides_json, payment_provider, notes, updated_at, updated_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id) DO UPDATE SET plan_code = excluded.plan_code, status = excluded.status, billing_cycle = excluded.billing_cycle,
       trial_ends_at = excluded.trial_ends_at, current_period_start = excluded.current_period_start, current_period_end = excluded.current_period_end,
       cancel_at_period_end = excluded.cancel_at_period_end, pending_plan_code = excluded.pending_plan_code, discount_pct = excluded.discount_pct,
       price_override_sar = excluded.price_override_sar, limit_overrides_json = excluded.limit_overrides_json, payment_provider = excluded.payment_provider,
       notes = excluded.notes, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [record.tenantId, ...values, now.toISOString()]
  );
}

function invoiceNumber(now: Date): string {
  const ym = now.toISOString().slice(0, 7).replace('-', '');
  return `BF-${ym}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function issueInvoice(
  db: DatabaseAdapter,
  input: {
    tenantId: string;
    kind: InvoiceRow['kind'];
    planCode: PlanCode;
    billingCycle: BillingCycle;
    periodStart: string | null;
    periodEnd: string | null;
    description: string;
    subtotal: string;
    discountPct: string;
    provider: string;
    actorId: string | null;
  },
  now: Date
): Promise<InvoiceRow | null> {
  const amounts = invoiceAmounts(input.subtotal, input.discountPct);
  if (Number(amounts.totalSar) <= 0) return null;
  const id = randomId('inv');
  const issuedAt = now.toISOString();
  const number = invoiceNumber(now);
  await db.execute(
    `INSERT INTO subscription_invoices (id, tenant_id, invoice_number, kind, plan_code, billing_cycle, period_start, period_end, description, currency,
       subtotal_sar, discount_sar, vat_sar, total_sar, status, issued_at, due_at, payment_provider, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'SAR', ?, ?, ?, ?, 'issued', ?, ?, ?, ?, ?)`,
    [
      id,
      input.tenantId,
      number,
      input.kind,
      input.planCode,
      input.billingCycle,
      input.periodStart,
      input.periodEnd,
      input.description,
      amounts.subtotalSar,
      amounts.discountSar,
      amounts.vatSar,
      amounts.totalSar,
      issuedAt,
      invoiceDueDate(issuedAt),
      input.provider,
      input.actorId,
      issuedAt,
    ]
  );
  const rows = await listInvoices(db, input.tenantId);
  return rows.find((r) => r.id === id) ?? null;
}

/** A new company's free pilot (used by scripts/create-tenant.ts and the platform view). */
export async function startTrial(
  db: DatabaseAdapter,
  tenantId: string,
  planCode: PlanCode,
  trialDays: number = DEFAULT_TRIAL_DAYS,
  actorId: string | null = null,
  now: Date = new Date()
): Promise<SubscriptionRecord> {
  const record: SubscriptionRecord = {
    tenantId,
    planCode,
    status: 'trialing',
    billingCycle: 'yearly',
    trialEndsAt: addDays(now, trialDays),
    currentPeriodStart: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    pendingPlanCode: null,
    discountPct: '0',
    priceOverrideSar: null,
    limitOverrides: {},
    paymentProvider: getConfig().billingProvider,
    notes: '',
    updatedAt: now.toISOString(),
  };
  await writeRecord(db, record, actorId, now);
  await recordAuditEvent(db, {
    tenantId,
    actorId,
    eventType: 'subscription.trial_started',
    resourceType: 'subscription',
    resourceId: tenantId,
    metadata: { plan: planCode, trial_days: trialDays },
  });
  return record;
}

function periodDescription(planCode: PlanCode, cycle: BillingCycle, start: string, end: string): string {
  return `BidForge AI ${PLANS[planCode].name} plan, ${cycle === 'monthly' ? 'monthly' : 'yearly'}, ${start.slice(0, 10)} to ${end.slice(0, 10)}`;
}

export type SelfServiceAction =
  | { action: 'change_plan'; planCode: PlanCode; billingCycle?: BillingCycle }
  | { action: 'start_subscription'; planCode: PlanCode; billingCycle: BillingCycle }
  | { action: 'cancel_at_period_end' }
  | { action: 'resume' }
  | { action: 'cancel_pending_change' };

/**
 * What a company's own admin may do: pick a plan during the trial, start paying, upgrade now
 * (charged for the rest of the period), downgrade at renewal, and cancel or resume at renewal.
 * Enterprise is set by the platform owner under a contract.
 */
export async function applySelfService(
  db: DatabaseAdapter,
  session: SessionContext,
  input: SelfServiceAction,
  now: Date = new Date()
): Promise<{ record: SubscriptionRecord; invoice: InvoiceRow | null; message: string }> {
  const tenantId = session.tenantId;
  const current = await loadSubscription(db, tenantId);
  if (!current) throw new SubscriptionError('No plan has been set up for this company yet. The platform owner sets the first plan.');
  const state = resolveState(current, now);
  let next: SubscriptionRecord = { ...current };
  let invoice: InvoiceRow | null = null;
  let message = '';

  if (input.action === 'change_plan' || input.action === 'start_subscription') {
    const target = PLANS[input.planCode];
    if (!target.selfServe && input.planCode !== current.planCode) {
      throw new SubscriptionError('The Enterprise plan is set up under a contract. Contact BidForge AI to move to it.');
    }
    const cycle: BillingCycle = input.billingCycle ?? current.billingCycle;
    if (cycle === 'monthly' && !target.monthlyPriceSar) {
      throw new SubscriptionError(`The ${target.name} plan is paid yearly.`, 400);
    }
    const usage = await loadUsage(db, tenantId, now);
    const blockers = downgradeBlockers(usage, current, input.planCode);
    if (planDirection(current.planCode, input.planCode) === 'downgrade' && blockers.length) {
      throw new SubscriptionError(
        blockers.includes('users')
          ? `The ${target.name} plan allows ${target.limits.users.value} active users. Deactivate users first, then choose it again.`
          : `The ${target.name} plan allows less file storage than this company uses. Remove old files first, then choose it again.`
      );
    }

    const startNow = input.action === 'start_subscription' || state.status === 'trial_ended' || state.status === 'expired' || state.status === 'cancelled';
    if (state.status === 'trialing' && input.action === 'change_plan') {
      next = { ...next, planCode: input.planCode, billingCycle: cycle };
      message = `The trial now uses the ${target.name} plan.`;
    } else if (startNow) {
      if (state.status === 'cancelled' && current.status === 'cancelled') {
        throw new SubscriptionError('This subscription was cancelled by the platform owner. Contact BidForge AI to restart it.');
      }
      const start = now.toISOString();
      const end = addCycle(start, cycle);
      next = {
        ...next,
        planCode: input.planCode,
        billingCycle: cycle,
        status: 'active',
        trialEndsAt: current.trialEndsAt,
        currentPeriodStart: start,
        currentPeriodEnd: end,
        cancelAtPeriodEnd: false,
        pendingPlanCode: null,
        priceOverrideSar: input.planCode === current.planCode ? current.priceOverrideSar : null,
      };
      invoice = await issueInvoice(
        db,
        {
          tenantId,
          kind: 'subscription',
          planCode: input.planCode,
          billingCycle: cycle,
          periodStart: start,
          periodEnd: end,
          description: periodDescription(input.planCode, cycle, start, end),
          subtotal: cyclePrice(next).toFixed(2),
          discountPct: next.discountPct,
          provider: next.paymentProvider,
          actorId: session.userId,
        },
        now
      );
      message = `The ${target.name} plan is active until ${end.slice(0, 10)}.`;
    } else {
      const direction = planDirection(current.planCode, input.planCode);
      if (direction === 'same' && cycle === current.billingCycle) throw new SubscriptionError('This company is already on that plan.', 400);
      if (direction === 'upgrade' || direction === 'same') {
        let subtotal: string;
        let periodStart = now.toISOString();
        let periodEnd = current.currentPeriodEnd;
        if (cycle !== current.billingCycle) {
          // A new billing cycle starts a new period today, less the unused part of the current one.
          const unusedShare = prorationShare(current, now);
          const credit = cyclePrice(current).mul(unusedShare);
          const price = cyclePrice({ ...current, planCode: input.planCode, billingCycle: cycle, priceOverrideSar: null });
          subtotal = Decimal.max(price.minus(credit), 0).toFixed(2);
          periodEnd = addCycle(periodStart, cycle);
          next = { ...next, currentPeriodStart: periodStart, currentPeriodEnd: periodEnd };
        } else {
          subtotal = prorationSubtotal(current, input.planCode, now).toFixed(2);
          periodStart = now.toISOString();
        }
        next = { ...next, planCode: input.planCode, billingCycle: cycle, pendingPlanCode: null, priceOverrideSar: null };
        invoice = await issueInvoice(
          db,
          {
            tenantId,
            kind: 'upgrade',
            planCode: input.planCode,
            billingCycle: cycle,
            periodStart,
            periodEnd,
            description: `Change from ${PLANS[current.planCode].name} (${current.billingCycle}) to ${target.name} (${cycle}) for the period to ${(periodEnd ?? '').slice(0, 10)}`,
            subtotal,
            discountPct: next.discountPct,
            provider: next.paymentProvider,
            actorId: session.userId,
          },
          now
        );
        message = `The ${target.name} plan applies now.`;
      } else {
        next = { ...next, pendingPlanCode: input.planCode, cancelAtPeriodEnd: false };
        message = `The ${target.name} plan starts at renewal on ${(current.currentPeriodEnd ?? '').slice(0, 10)}.`;
      }
    }
  } else if (input.action === 'cancel_at_period_end') {
    if (state.status !== 'active' && state.status !== 'past_due' && state.status !== 'renewal_due') {
      throw new SubscriptionError('Only a paid subscription can be cancelled at renewal. A trial simply ends on its date.');
    }
    next = { ...next, cancelAtPeriodEnd: true, pendingPlanCode: null };
    message = `The subscription ends on ${(current.currentPeriodEnd ?? '').slice(0, 10)}. Bids stay readable after that.`;
  } else if (input.action === 'resume') {
    if (state.status !== 'ending') throw new SubscriptionError('The subscription is not set to end.', 400);
    next = { ...next, cancelAtPeriodEnd: false };
    message = 'The subscription will renew as usual.';
  } else {
    next = { ...next, pendingPlanCode: null };
    message = 'The plan change at renewal was withdrawn.';
  }

  await writeRecord(db, next, session.userId, now);
  await recordAuditEvent(db, {
    tenantId,
    actorId: session.userId,
    eventType: `subscription.${input.action}`,
    resourceType: 'subscription',
    resourceId: tenantId,
    metadata: { plan: next.planCode, pending: next.pendingPlanCode, cycle: next.billingCycle, invoice: invoice?.invoice_number ?? null },
  });
  return { record: next, invoice, message };
}

export interface OwnerUpdate {
  planCode?: PlanCode;
  status?: StoredStatus;
  billingCycle?: BillingCycle;
  trialEndsAt?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  cancelAtPeriodEnd?: boolean;
  pendingPlanCode?: PlanCode | null;
  discountPct?: string;
  priceOverrideSar?: string | null;
  limitOverrides?: Partial<PlanLimits>;
  notes?: string;
}

/** The platform owner's edit of one company's subscription. Creates the record when the company has none. */
export async function updateByOwner(
  db: DatabaseAdapter,
  tenantId: string,
  patch: OwnerUpdate,
  actorId: string,
  now: Date = new Date()
): Promise<SubscriptionRecord> {
  const current =
    (await loadSubscription(db, tenantId)) ??
    ({
      tenantId,
      planCode: patch.planCode ?? 'starter',
      status: 'trialing',
      billingCycle: 'yearly',
      trialEndsAt: addDays(now, DEFAULT_TRIAL_DAYS),
      currentPeriodStart: null,
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      pendingPlanCode: null,
      discountPct: '0',
      priceOverrideSar: null,
      limitOverrides: {},
      paymentProvider: getConfig().billingProvider,
      notes: '',
      updatedAt: null,
    } satisfies SubscriptionRecord);
  const next: SubscriptionRecord = {
    ...current,
    ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
  } as SubscriptionRecord;
  if (next.billingCycle === 'monthly' && !PLANS[next.planCode].monthlyPriceSar && !next.priceOverrideSar) {
    throw new SubscriptionError(`The ${PLANS[next.planCode].name} plan has no monthly price. Set a contract price or choose yearly.`, 400);
  }
  if (next.status === 'active' && (!next.currentPeriodStart || !next.currentPeriodEnd)) {
    const start = next.currentPeriodStart ?? now.toISOString();
    next.currentPeriodStart = start;
    next.currentPeriodEnd = next.currentPeriodEnd ?? addCycle(start, next.billingCycle);
  }
  if (next.pendingPlanCode === next.planCode) next.pendingPlanCode = null;
  await writeRecord(db, next, actorId, now);
  await recordAuditEvent(db, {
    tenantId,
    actorId,
    eventType: 'subscription.updated_by_platform_owner',
    resourceType: 'subscription',
    resourceId: tenantId,
    metadata: { fields: Object.keys(patch).sort(), plan: next.planCode, status: next.status },
  });
  return next;
}

/** Start the next period: applies a pending plan change, issues the renewal invoice and keeps the company active. */
export async function renewByOwner(db: DatabaseAdapter, tenantId: string, actorId: string, now: Date = new Date()) {
  const current = await loadSubscription(db, tenantId);
  if (!current) throw new SubscriptionError('This company has no plan to renew. Set a plan first.', 404);
  const planCode = current.pendingPlanCode ?? current.planCode;
  const end = current.currentPeriodEnd ? new Date(current.currentPeriodEnd) : null;
  // Renew from the old end date while it is close; after a long gap the new period starts today.
  const start = end && now.getTime() - end.getTime() < 30 * 86_400_000 ? end.toISOString() : now.toISOString();
  const next: SubscriptionRecord = {
    ...current,
    planCode,
    pendingPlanCode: null,
    status: 'active',
    cancelAtPeriodEnd: false,
    currentPeriodStart: start,
    currentPeriodEnd: addCycle(start, current.billingCycle),
    priceOverrideSar: planCode === current.planCode ? current.priceOverrideSar : null,
  };
  const invoice = await issueInvoice(
    db,
    {
      tenantId,
      kind: 'renewal',
      planCode,
      billingCycle: next.billingCycle,
      periodStart: next.currentPeriodStart,
      periodEnd: next.currentPeriodEnd,
      description: periodDescription(planCode, next.billingCycle, next.currentPeriodStart!, next.currentPeriodEnd!),
      subtotal: cyclePrice(next).toFixed(2),
      discountPct: next.discountPct,
      provider: next.paymentProvider,
      actorId,
    },
    now
  );
  await writeRecord(db, next, actorId, now);
  await recordAuditEvent(db, {
    tenantId,
    actorId,
    eventType: 'subscription.renewed',
    resourceType: 'subscription',
    resourceId: tenantId,
    metadata: { plan: planCode, invoice: invoice?.invoice_number ?? null, period_end: next.currentPeriodEnd },
  });
  return { record: next, invoice };
}

/** Record a payment received outside the app, or void an invoice issued by mistake. */
export async function settleInvoice(
  db: DatabaseAdapter,
  tenantId: string,
  invoiceId: string,
  action: 'mark_paid' | 'void',
  reference: string | null,
  actorId: string,
  now: Date = new Date()
): Promise<InvoiceRow> {
  const row = await db.queryOne<{ id: string; status: string; invoice_number: string }>(
    `SELECT id, status, invoice_number FROM subscription_invoices WHERE id = ? AND tenant_id = ?`,
    [invoiceId, tenantId]
  );
  if (!row) throw new SubscriptionError('Invoice not found', 404);
  if (row.status !== 'issued') throw new SubscriptionError(`This invoice is already ${row.status}.`);
  if (action === 'mark_paid') {
    await db.execute(`UPDATE subscription_invoices SET status = 'paid', paid_at = ?, payment_reference = ? WHERE id = ? AND tenant_id = ?`, [
      now.toISOString(),
      reference,
      invoiceId,
      tenantId,
    ]);
    // A past-due company that has paid everything it owes is active again.
    const open = await db.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM subscription_invoices WHERE tenant_id = ? AND status = 'issued'`,
      [tenantId]
    );
    if (Number(open?.count ?? 0) === 0) {
      await db.execute(`UPDATE tenant_subscriptions SET status = 'active', updated_at = ? WHERE tenant_id = ? AND status = 'past_due'`, [
        now.toISOString(),
        tenantId,
      ]);
    }
  } else {
    await db.execute(`UPDATE subscription_invoices SET status = 'void', payment_reference = ? WHERE id = ? AND tenant_id = ?`, [reference, invoiceId, tenantId]);
  }
  await recordAuditEvent(db, {
    tenantId,
    actorId,
    eventType: action === 'mark_paid' ? 'subscription.invoice_paid' : 'subscription.invoice_void',
    resourceType: 'subscription_invoice',
    resourceId: invoiceId,
    metadata: { invoice: row.invoice_number },
  });
  const rows = await listInvoices(db, tenantId);
  return rows.find((r) => r.id === invoiceId)!;
}

export interface CompanySubscriptionRow {
  tenantId: string;
  name: string;
  slug: string;
  isDemo: boolean;
  createdAt: string;
  snapshot: SubscriptionSnapshot;
}

/** Every company with its subscription, for the platform owner. Each company is read in its own tenant context. */
export async function listCompanies(root: DatabaseAdapter, now: Date = new Date()): Promise<CompanySubscriptionRow[]> {
  const tenants = await root.query<{ id: string; name: string; slug: string; is_demo: number | boolean; created_at: string }>(
    `SELECT id, name, slug, is_demo, created_at FROM tenants ORDER BY name ASC`
  );
  const out: CompanySubscriptionRow[] = [];
  for (const t of tenants) {
    const snapshot = await subscriptionSnapshot(root.forTenant(t.id), t.id, now);
    out.push({ tenantId: t.id, name: t.name, slug: t.slug, isDemo: Boolean(t.is_demo), createdAt: t.created_at, snapshot });
  }
  return out;
}

export interface PlatformSummary {
  companies: number;
  paying: number;
  trialing: number;
  needsAttention: number;
  openInvoicesSar: string;
  /** Yearly value of paying companies' plans after discounts, excluding VAT. */
  contractedYearlySar: string;
}

export function platformSummary(rows: CompanySubscriptionRow[]): PlatformSummary {
  let yearly = new Decimal(0);
  let open = new Decimal(0);
  let paying = 0;
  let trialing = 0;
  let attention = 0;
  for (const r of rows) {
    const { record, state } = r.snapshot;
    open = open.plus(r.snapshot.openInvoiceTotalSar);
    if (state.status === 'trialing') trialing += 1;
    if (['trial_ended', 'renewal_due', 'past_due', 'expired'].includes(state.status) || r.snapshot.meters.some((m) => m.level === 'at_limit' || m.level === 'over_limit')) {
      attention += 1;
    }
    if (record && ['active', 'ending', 'renewal_due', 'past_due'].includes(state.status)) {
      paying += 1;
      const price = cyclePrice(record).mul(record.billingCycle === 'monthly' ? 12 : 1);
      yearly = yearly.plus(price.minus(price.mul(record.discountPct).div(100)));
    }
  }
  return {
    companies: rows.length,
    paying,
    trialing,
    needsAttention: attention,
    openInvoicesSar: open.toFixed(2),
    contractedYearlySar: yearly.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
  };
}
