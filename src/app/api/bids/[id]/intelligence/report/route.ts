import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import {
  generateTenderIntelligenceReport,
  loadLatestTenderIntelligenceReport,
} from '@/server/services/tender-intelligence';

/** The latest Tender Intelligence Report for the bid, or null when none has been generated yet. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const latest = await loadLatestTenderIntelligenceReport(db, auth.session.tenantId, bidId);
  return NextResponse.json({ report: latest });
}

/** Reads the current tender files again and stores a new report version. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'intelligence_report', limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const stored = await generateTenderIntelligenceReport({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    actorId: auth.session.userId,
  });
  if (!stored) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  return NextResponse.json({ report: stored }, { status: 201 });
}
