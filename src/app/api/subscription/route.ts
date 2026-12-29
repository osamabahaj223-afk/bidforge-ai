import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { BILLING_CYCLES, PLAN_CODES, publicPlanCatalogue } from '@/lib/subscriptions/plans';
import { requireApiAuth } from '@/server/auth/session';
import { SubscriptionError, applySelfService, isPlatformOwner, subscriptionSnapshot } from '@/server/services/subscriptions';

const ActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('change_plan'), planCode: z.enum(PLAN_CODES), billingCycle: z.enum(BILLING_CYCLES).optional() }),
  z.object({ action: z.literal('start_subscription'), planCode: z.enum(PLAN_CODES), billingCycle: z.enum(BILLING_CYCLES) }),
  z.object({ action: z.literal('cancel_at_period_end') }),
  z.object({ action: z.literal('resume') }),
  z.object({ action: z.literal('cancel_pending_change') }),
]);

/** The company's own subscription: plan, dates, usage against limits and billing history. Admins only. */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage');
  if (!auth.ok) return auth.response;
  const snapshot = await subscriptionSnapshot(auth.db, auth.session.tenantId);
  return NextResponse.json({ ...snapshot, plans: publicPlanCatalogue(), platformOwner: isPlatformOwner(auth.session) });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'subscription_change', limit: 20, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  try {
    const result = await applySelfService(auth.db, auth.session, parsed.data);
    const snapshot = await subscriptionSnapshot(auth.db, auth.session.tenantId);
    return NextResponse.json({ message: result.message, invoice: result.invoice, ...snapshot, plans: publicPlanCatalogue() });
  } catch (err) {
    if (err instanceof SubscriptionError) return NextResponse.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
