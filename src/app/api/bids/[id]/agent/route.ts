import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { loadLatestRun, startRun } from '@/server/services/bid-agent';
import { enforceFeature, enforceLimit } from '@/server/services/subscription-gate';

async function findBid(db: Awaited<ReturnType<typeof tenantDb>>, tenantId: string, bidId: string) {
  return db.queryOne<{ id: string; title: string; deadline: string; created_at: string | null }>(
    `SELECT id, title, deadline, created_at FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, tenantId]
  );
}

/** The latest bid agent run for this bid, with every step it reached. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const run = await loadLatestRun(db, auth.session.tenantId, bidId, { canSeePrices: canSeePrices(auth.session.role) });
  return NextResponse.json({ run });
}

/** Starts a new run. The agent proposes the first step and waits for a decision. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid-agent', limit: 20, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await findBid(db, auth.session.tenantId, bidId);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const planRefusal =
    (await enforceFeature(db, auth.session.tenantId, 'bid_agent')) ?? (await enforceLimit(db, auth.session.tenantId, 'aiRunsPerMonth'));
  if (planRefusal) return planRefusal;
  const run = await startRun(
    { db, tenantId: auth.session.tenantId, userId: auth.session.userId, canSeePrices: canSeePrices(auth.session.role) },
    bid
  );
  return NextResponse.json({ run }, { status: 201 });
}
