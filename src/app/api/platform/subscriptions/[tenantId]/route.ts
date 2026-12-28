import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BILLING_CYCLES, LIMIT_KEYS, MAX_TRIAL_DAYS, PLAN_CODES } from '@/lib/subscriptions/plans';
import { STORED_STATUSES } from '@/lib/subscriptions/state';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import {
  SubscriptionError,
  isPlatformOwner,
  renewByOwner,
  settleInvoice,
  startTrial,
  subscriptionSnapshot,
  updateByOwner,
} from '@/server/services/subscriptions';

const TENANT_ID = /^[A-Za-z0-9_-]{1,80}$/;
const isoDate = z.string().datetime({ offset: true }).nullable();
const money = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Use an amount such as 45000 or 45000.50');

const UpdateSchema = z
  .object({
    planCode: z.enum(PLAN_CODES),
    status: z.enum(STORED_STATUSES),
    billingCycle: z.enum(BILLING_CYCLES),
    trialEndsAt: isoDate,
    currentPeriodStart: isoDate,
    currentPeriodEnd: isoDate,
    cancelAtPeriodEnd: z.boolean(),
    pendingPlanCode: z.enum(PLAN_CODES).nullable(),
    discountPct: z.string().regex(/^(100|\d{1,2})(\.\d{1,2})?$/, 'Use a percentage from 0 to 100'),
    priceOverrideSar: money.nullable(),
    limitOverrides: z.object(Object.fromEntries(LIMIT_KEYS.map((k) => [k, z.number().int().min(0).max(10_000_000).nullable().optional()]))).strict(),
    notes: z.string().max(2000),
  })
  .partial()
  .strict();

const ActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('renew') }),
  z.object({ action: z.literal('start_trial'), planCode: z.enum(PLAN_CODES), trialDays: z.number().int().min(1).max(MAX_TRIAL_DAYS) }),
  z.object({ action: z.literal('mark_paid'), invoiceId: z.string().min(1).max(80), reference: z.string().trim().max(120).optional() }),
  z.object({ action: z.literal('void'), invoiceId: z.string().min(1).max(80), reference: z.string().trim().max(120).optional() }),
]);

async function ownerContext(request: NextRequest, params: Promise<{ tenantId: string }>) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'platform_subscriptions', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return { ok: false as const, response: auth.response };
  if (!isPlatformOwner(auth.session)) {
    return { ok: false as const, response: NextResponse.json({ error: 'Only the platform owner can change other companies’ subscriptions.' }, { status: 403 }) };
  }
  const { tenantId } = await params;
  if (!TENANT_ID.test(tenantId)) return { ok: false as const, response: NextResponse.json({ error: 'Company not found' }, { status: 404 }) };
  const root = await ensureDbReady();
  const tenant = await root.queryOne<{ id: string }>(`SELECT id FROM tenants WHERE id = ?`, [tenantId]);
  if (!tenant) return { ok: false as const, response: NextResponse.json({ error: 'Company not found' }, { status: 404 }) };
  return { ok: true as const, auth, tenantId, db: root.forTenant(tenantId) };
}

async function readBody(request: NextRequest): Promise<unknown | undefined> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ tenantId: string }> }) {
  const ctx = await ownerContext(request, context.params);
  if (!ctx.ok) return ctx.response;
  const body = await readBody(request);
  if (body === undefined) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  const parsed = UpdateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  try {
    await updateByOwner(ctx.db, ctx.tenantId, parsed.data, ctx.auth.session.userId);
    return NextResponse.json({ snapshot: await subscriptionSnapshot(ctx.db, ctx.tenantId) });
  } catch (err) {
    if (err instanceof SubscriptionError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ tenantId: string }> }) {
  const ctx = await ownerContext(request, context.params);
  if (!ctx.ok) return ctx.response;
  const body = await readBody(request);
  if (body === undefined) return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const d = parsed.data;
  try {
    if (d.action === 'renew') await renewByOwner(ctx.db, ctx.tenantId, ctx.auth.session.userId);
    else if (d.action === 'start_trial') await startTrial(ctx.db, ctx.tenantId, d.planCode, d.trialDays, ctx.auth.session.userId);
    else await settleInvoice(ctx.db, ctx.tenantId, d.invoiceId, d.action, d.reference || null, ctx.auth.session.userId);
    return NextResponse.json({ snapshot: await subscriptionSnapshot(ctx.db, ctx.tenantId) });
  } catch (err) {
    if (err instanceof SubscriptionError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
