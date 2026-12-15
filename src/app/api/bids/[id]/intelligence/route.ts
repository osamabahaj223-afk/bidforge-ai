import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { buildBidIntelligence, type IntelligenceBid } from '@/server/services/bid-intelligence';

/** The bid intelligence side panel: key tender info, alerts, missing items, company document matches and sources. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<IntelligenceBid>(
    `SELECT id, title, deadline, created_at, customer_name, opportunity_code, reference_number, client_department,
            tender_fee, contract_duration, currency
     FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const intelligence = await buildBidIntelligence(db, auth.session.tenantId, bid, { canSeePrices: canSeePrices(auth.session.role) });
  return NextResponse.json({ intelligence });
}
