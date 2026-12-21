import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { loadCollaborationView, runCollaborationReview } from '@/server/services/collaboration';

/** The agent collaboration workspace: topics, their exchange, statuses and decisions. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  return NextResponse.json(await loadCollaborationView(db, auth.session.tenantId, bidId));
}

/** The Master Bid Controller reviews the bid: opens, refreshes, escalates and closes topics. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'collaboration_review', limit: 20, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const summary = await runCollaborationReview({ db, tenantId: auth.session.tenantId, bidId, actorId: auth.session.userId });
  if (!summary) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  return NextResponse.json({ summary, ...(await loadCollaborationView(db, auth.session.tenantId, bidId)) });
}
