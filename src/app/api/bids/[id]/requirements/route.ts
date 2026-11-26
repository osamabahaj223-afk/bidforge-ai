import { NextRequest, NextResponse } from 'next/server';
import { withTenantAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return withTenantAuth(
    request,
    async (session) => {
      const { id: bidId } = await context.params;
      const db = await ensureDbReady();

      const bid = await db.queryOne(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
        bidId,
        session.tenantId,
      ]);
      if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

      const requirements = await db.query(
        `SELECT * FROM extracted_requirements WHERE bid_id = ? AND tenant_id = ? ORDER BY stable_code ASC`,
        [bidId, session.tenantId]
      );

      return NextResponse.json({ requirements });
    },
    'bid:read'
  );
}
