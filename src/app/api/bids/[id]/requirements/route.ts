import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const requirements = await db.query(
    `SELECT * FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ? ORDER BY stable_code ASC`,
    [bidId, auth.session.tenantId]
  );

  return NextResponse.json({ requirements });
}
