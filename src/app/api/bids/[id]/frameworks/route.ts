import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { loadBidFrameworks } from '@/server/services/regulatory-frameworks';

/** The legal framework(s) and instrument versions that apply to the bid, kept per framework. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const result = await loadBidFrameworks({ db, tenantId: auth.session.tenantId, bidId });
  if (!result) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  // RegExp fields do not serialise; send only the data a screen needs.
  const strip = (list: typeof result.byFramework.saudi) =>
    list.map(({ source, reason, citation }) => {
      const { citedBy: _citedBy, ...rest } = source;
      return { source: rest, reason, citation: citation ?? null };
    });
  return NextResponse.json({
    frameworks: result.frameworks,
    dates: result.dates,
    buyerIsGovernment: result.buyerIsGovernment,
    saudi: strip(result.byFramework.saudi),
    international: strip(result.byFramework.international),
    warnings: result.warnings,
  });
}
