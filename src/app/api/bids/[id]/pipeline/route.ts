import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { findPipelineBid, listModelOptions, loadLatestPipeline, startPipeline } from '@/server/services/bid-pipeline';
import { enforceLimit } from '@/server/services/subscription-gate';

/** The latest three-agent pipeline run of this bid, with the discussion between the agents and the models on offer. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findPipelineBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const [run, models] = await Promise.all([
    loadLatestPipeline(db, auth.session.tenantId, bidId, { canSeePrices: canSeePrices(auth.session.role) }),
    listModelOptions(db, auth.session.tenantId),
  ]);
  return NextResponse.json({ run, models: models.options, modelNote: models.note, agentModels: models.agents });
}

/** Starts a new pipeline run. The three agents wait until someone runs them. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid-pipeline', limit: 20, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findPipelineBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const aiRefusal = await enforceLimit(db, auth.session.tenantId, 'aiRunsPerMonth');
  if (aiRefusal) return aiRefusal;
  const run = await startPipeline(
    { db, tenantId: auth.session.tenantId, userId: auth.session.userId, canSeePrices: canSeePrices(auth.session.role) },
    bid
  );
  return NextResponse.json({ run }, { status: 201 });
}
