import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { applySupplierQuote, ApplyQuoteSchema } from '@/server/services/supplier-quote-import';

/**
 * Record the reviewed lines of an uploaded quotation as supplier quotes and return the estimate
 * lines they price, with the margin applied. The estimate itself is saved by the estimates route,
 * which takes the cost of these lines from the stored quotes.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'estimate:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const body = await request.json().catch(() => null);
  const parsed = ApplyQuoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Check the quotation lines: every line needs a description, a quantity and a unit cost.', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const outcome = await applySupplierQuote({
    db,
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    bidId,
    input: parsed.data,
  });
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  return NextResponse.json(outcome, { status: 201 });
}
