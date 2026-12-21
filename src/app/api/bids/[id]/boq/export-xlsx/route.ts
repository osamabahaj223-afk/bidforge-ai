import { NextRequest, NextResponse } from 'next/server';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { getLatestNormalizedBoq } from '@/server/services/boq';
import { generateBoqWorkbookBuffer } from '@/server/services/exporter-xlsx';
import { buildCommercialModelView } from '@/server/services/commercial-model';
import type { DatabaseAdapter } from '@/server/db/adapter';

/**
 * VAT for the workbook comes from the workspace tax profile, the same record the estimate uses, never
 * a fixed number. Not confirmed until the profile version is approved; no rate at all when VAT is off
 * or no profile exists.
 */
async function vatFromTaxProfile(db: DatabaseAdapter, tenantId: string): Promise<{ pct: string | null; confirmed: boolean }> {
  const row = await db.queryOne<{ tax_profile_json: string; review_status: string }>(
    `SELECT tax_profile_json, review_status FROM rule_versions WHERE tenant_id = ? ORDER BY version_number DESC LIMIT 1`,
    [tenantId]
  );
  if (!row) return { pct: null, confirmed: false };
  let raw: { vatEnabled?: unknown; vatRatePct?: unknown; requiresConfirmation?: unknown } = {};
  try {
    raw = typeof row.tax_profile_json === 'string' ? JSON.parse(row.tax_profile_json) : row.tax_profile_json;
  } catch {
    return { pct: null, confirmed: false };
  }
  const rate = String(raw.vatRatePct ?? '');
  if (!raw.vatEnabled || !/^\d{1,3}(\.\d{1,4})?$/.test(rate)) return { pct: null, confirmed: false };
  return { pct: rate, confirmed: row.review_status === 'approved' && !raw.requiresConfirmation };
}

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

  const vat = await vatFromTaxProfile(db, auth.session.tenantId);
  // Manpower and the payment schedule carry prices, so they go only to roles that may see them.
  const commercial = canSeeInternal ? await buildCommercialModelView(db, auth.session.tenantId, bidId) : null;
  const buffer = await generateBoqWorkbookBuffer({
    bidTitle: bid.title,
    customerName: bid.customer_name,
    opportunityCode: bid.opportunity_code,
    currency: bid.currency || 'SAR',
    vatPct: vat.pct,
    vatConfirmed: vat.confirmed,
    items,
    includeInternalCosting: wantsInternal && canSeeInternal,
    rtl,
    manpower: commercial?.manpower ?? null,
    schedule: commercial?.schedule ?? null,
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
