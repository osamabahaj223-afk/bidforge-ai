import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { decideStep } from '@/server/services/bid-agent';
import { AGENT_STEP_KEYS } from '@/lib/bid-agent/steps';

const DecisionSchema = z.object({
  stepKey: z.enum(AGENT_STEP_KEYS),
  action: z.enum(['accept', 'skip', 'cancel']),
  note: z.string().trim().max(1000).default(''),
  applyFacts: z.array(z.enum(['country', 'bidBondPct', 'offerValidityDays', 'twoEnvelopes'])).max(4).default([]),
});

/** Accepts, skips or cancels the current step of a run. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string; runId: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid-agent-step', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId, runId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string; title: string; deadline: string; created_at: string | null }>(
    `SELECT id, title, deadline, created_at FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const parsed = DecisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid decision', details: parsed.error.flatten() }, { status: 400 });
  }
  const result = await decideStep(
    { db, tenantId: auth.session.tenantId, userId: auth.session.userId, canSeePrices: canSeePrices(auth.session.role) },
    bid,
    runId,
    parsed.data
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ run: result.run });
}
