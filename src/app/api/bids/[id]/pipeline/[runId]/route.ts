import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { cancelPipeline, findPipelineBid } from '@/server/services/bid-pipeline';

/** Cancels a pipeline run that is still in progress. Nothing the agents proposed is applied. */
export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string; runId: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid-pipeline', limit: 20, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId, runId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findPipelineBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const result = await cancelPipeline(
    { db, tenantId: auth.session.tenantId, userId: auth.session.userId, canSeePrices: canSeePrices(auth.session.role) },
    bidId,
    runId
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ run: result.run });
}
