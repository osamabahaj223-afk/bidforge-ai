import { NextRequest, NextResponse } from 'next/server';
import { SaveEstimateSchema } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { ensureDbReady } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { calculateEstimate, type TaxProfileInput } from '@/server/services/estimator';
import { snapshotBidAndInvalidateApprovals } from '@/server/services/versioning';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'estimate:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = SaveEstimateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const db = await ensureDbReady();
  const bid = await db.queryOne<{
    id: string;
    currency: string;
    current_version_id: string | null;
    commercial_version_id: string | null;
  }>(
    `SELECT id, currency, current_version_id, commercial_version_id FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const policy = await db.queryOne<{ margin_floor_pct: string }>(
    `SELECT margin_floor_pct FROM approval_policies WHERE tenant_id = ? ORDER BY updated_at DESC LIMIT 1`,
    [auth.session.tenantId]
  );

  const ruleVer = parsed.data.taxProfileId
    ? await db.queryOne<{ id: string; tax_profile_json: string; review_status: string }>(
        `SELECT id, tax_profile_json, review_status FROM rule_versions WHERE id = ? AND tenant_id = ?`,
        [parsed.data.taxProfileId, auth.session.tenantId]
      )
    : await db.queryOne<{ id: string; tax_profile_json: string; review_status: string }>(
        `SELECT id, tax_profile_json, review_status FROM rule_versions WHERE tenant_id = ? ORDER BY version_number DESC LIMIT 1`,
        [auth.session.tenantId]
      );

  const defaultTaxProfile: TaxProfileInput = {
    profileName: 'Unconfigured Tax Profile (Requires Confirmation)',
    vatEnabled: false,
    vatRatePct: '0',
    withholdingTaxPct: '0',
    requiresConfirmation: true,
  };

  let taxProfile = defaultTaxProfile;
  if (ruleVer) {
    const raw =
      typeof ruleVer.tax_profile_json === 'string'
        ? JSON.parse(ruleVer.tax_profile_json)
        : ruleVer.tax_profile_json;
    taxProfile = {
      profileName: raw.profileName ?? defaultTaxProfile.profileName,
      vatEnabled: Boolean(raw.vatEnabled),
      vatRatePct: String(raw.vatRatePct ?? '0'),
      withholdingTaxPct: String(raw.withholdingTaxPct ?? '0'),
      requiresConfirmation: ruleVer.review_status !== 'approved' || Boolean(raw.requiresConfirmation),
    };
  }

  const computed = calculateEstimate({
    lineItems: parsed.data.lineItems,
    overallDiscountPct: parsed.data.overallDiscountPct,
    taxProfile,
    marginFloorPct: policy?.margin_floor_pct ?? '22.00',
  });

  const estimateId = randomId('est');
  const now = new Date().toISOString();

  const snapshot = await db.transaction(async (tx) => {
    const bidVersionId = bid.commercial_version_id ?? bid.current_version_id ?? randomId('bv');

    await tx.execute(
      `INSERT INTO estimates
       (id, tenant_id, bid_id, bid_version_id, rate_card_version_id, tax_profile_id, currency, line_items_json, overall_discount_pct, assumptions, exclusions, subtotal, discount_total, taxable_amount, tax_amount, total_price, delivery_cost, gross_margin_pct, markup_pct, margin_floor_pct, below_floor, requires_confirmation, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        estimateId,
        auth.session.tenantId,
        bidId,
        bidVersionId,
        parsed.data.rateCardVersionId ?? null,
        ruleVer?.id ?? null,
        bid.currency,
        JSON.stringify(computed.lineItems),
        parsed.data.overallDiscountPct,
        parsed.data.assumptions,
        parsed.data.exclusions,
        computed.subtotal,
        computed.discountTotal,
        computed.taxableAmount,
        computed.taxAmount,
        computed.totalPrice,
        computed.deliveryCost,
        computed.grossMarginPct,
        computed.markupPct,
        computed.marginFloorPct,
        computed.belowFloor ? 1 : 0,
        computed.requiresConfirmation ? 1 : 0,
        auth.session.userId,
        now,
      ]
    );

    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'estimate.saved',
      resourceType: 'estimate',
      resourceId: estimateId,
      metadata: {
        bidId,
        totalPrice: computed.totalPrice,
        grossMarginPct: computed.grossMarginPct,
        belowFloor: computed.belowFloor,
      },
    });

    return snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: 'commercial',
      actorId: auth.session.userId,
      summaryNote: `Commercial estimate updated (Total ${bid.currency} ${computed.totalPrice}, Margin ${computed.grossMarginPct}%)`,
    });
  }, auth.session.tenantId);

  const saved = await db.queryOne(`SELECT * FROM estimates WHERE id = ? AND tenant_id = ?`, [
    estimateId,
    auth.session.tenantId,
  ]);

  return NextResponse.json({ estimate: saved, computed, snapshot }, { status: 201 });
}
