import { NextRequest, NextResponse } from 'next/server';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { getLatestNormalizedBoq } from '@/server/services/boq';
import { generateBoqWorkbookBuffer } from '@/server/services/exporter-xlsx';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{
    id: string;
    title: string;
    customer_name: string;
    opportunity_code: string;
    currency: string;
    response_language: string;
  }>(
    `SELECT id, title, customer_name, opportunity_code, currency, response_language
     FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );

  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const wantsInternal = request.nextUrl.searchParams.get('internal') === 'true';
  const canSeeInternal =
    hasPermission(auth.session.role, 'estimate:write') ||
    hasPermission(auth.session.role, 'approve:commercial') ||
    hasPermission(auth.session.role, 'approve:executive') ||
    hasPermission(auth.session.role, 'admin:manage');

  if (wantsInternal && !canSeeInternal) {
    return NextResponse.json(
      { error: 'Forbidden: role is not authorized to export internal costing sheets.' },
      { status: 403 }
    );
  }

  const { items } = await getLatestNormalizedBoq(db, auth.session.tenantId, bidId);
  const rtl = request.nextUrl.searchParams.get('lang') === 'ar' || bid.response_language === 'ar';

  const buffer = await generateBoqWorkbookBuffer({
    bidTitle: bid.title,
    customerName: bid.customer_name,
    opportunityCode: bid.opportunity_code,
    currency: bid.currency || 'SAR',
    vatPct: 15,
    items,
    includeInternalCosting: wantsInternal && canSeeInternal,
    rtl,
  });

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'export.boq_xlsx',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: {
      itemCount: items.length,
      includeInternalCosting: wantsInternal && canSeeInternal,
    },
  });

  const safeCode = (bid.opportunity_code || 'BOQ').replace(/[^a-zA-Z0-9_-]/g, '_');
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${safeCode}_BOQ.xlsx"`,
      'Cache-Control': 'no-store',
    },
  });
}
