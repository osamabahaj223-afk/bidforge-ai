import { NextRequest, NextResponse } from 'next/server';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { getLatestNormalizedBoq } from '@/server/services/boq';
import { computeCostBreakdown, computeMarginScenarios } from '@/server/services/commercial-scenarios';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const canSeeInternalCosts =
    hasPermission(auth.session.role, 'estimate:write') ||
    hasPermission(auth.session.role, 'approve:commercial') ||
    hasPermission(auth.session.role, 'approve:executive') ||
    hasPermission(auth.session.role, 'admin:manage');
  if (!canSeeInternalCosts) {
    return NextResponse.json(
      { error: 'Forbidden: role is not authorized to view internal cost breakdowns or margin scenarios.' },
      { status: 403 }
    );
  }

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string; currency: string }>(
    `SELECT id, currency FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const { items } = await getLatestNormalizedBoq(db, auth.session.tenantId, bidId);
  const breakdown = computeCostBreakdown(items);
  const vatPct = request.nextUrl.searchParams.get('vat') ?? '15';
  const scenarios = computeMarginScenarios(breakdown.totalCost, vatPct);

  return NextResponse.json({
    currency: bid.currency || 'SAR',
    vatPct,
    breakdown,
    scenarios,
  });
}
