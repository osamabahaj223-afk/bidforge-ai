import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { discussPipeline, findPipelineBid } from '@/server/services/bid-pipeline';
import { RULES_MODEL_ID } from '@/lib/bid-agent/pipeline';

const BodySchema = z.object({ model: z.string().trim().min(1).max(200).default(RULES_MODEL_ID) });

/**
 * The three agents work on the run together: all at once, then they discuss each other's points
 * and agree next steps. Each still only proposes; a person accepts or skips each proposal.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string; runId: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid-pipeline-agent', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId, runId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findPipelineBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const parsed = BodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const result = await discussPipeline(
    { db, tenantId: auth.session.tenantId, userId: auth.session.userId, canSeePrices: canSeePrices(auth.session.role) },
    bid,
    runId,
    parsed.data.model
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ run: result.run });
}
