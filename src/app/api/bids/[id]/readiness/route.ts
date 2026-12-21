import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { buildReadinessReport } from '@/server/services/readiness';

/** The proposal readiness dashboard (master prompt Part 15). Reads only; counts and statuses, no amounts. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  return NextResponse.json(await buildReadinessReport(db, auth.session.tenantId, bidId));
}
