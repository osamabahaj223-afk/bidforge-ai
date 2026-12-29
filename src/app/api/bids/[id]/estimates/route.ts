import { NextRequest, NextResponse } from 'next/server';
import { SaveEstimateSchema } from '@/lib/types';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { calculateEstimate, type TaxProfileInput } from '@/server/services/estimator';
import { quoteCostsForEstimate } from '@/server/services/supplier-quote-import';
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

  const db = await tenantDb(auth.session.tenantId);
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

  // Cost rates are server-authoritative. A client must not be able to lift the reported margin
  // (and dodge the margin-floor gate) by sending a low cost. Lines whose role is on the approved
  // rate card take their cost from the card; anything else is recorded as a manual cost basis,
  // which the compliance gate treats like a margin exception.
  const rateVersion = parsed.data.rateCardVersionId
    ? await db.queryOne<{ id: string; roles_json: string; status: string }>(
        `SELECT id, roles_json, status FROM rate_versions WHERE id = ? AND tenant_id = ?`,
        [parsed.data.rateCardVersionId, auth.session.tenantId]
      )
    : await db.queryOne<{ id: string; roles_json: string; status: string }>(
        `SELECT rv.id, rv.roles_json, rv.status
         FROM rate_versions rv
         JOIN rate_cards rc ON rc.id = rv.rate_card_id AND rc.tenant_id = rv.tenant_id
         WHERE rv.tenant_id = ? AND rv.status = 'approved'
         ORDER BY rc.is_default DESC, rv.version_number DESC LIMIT 1`,
        [auth.session.tenantId]
      );
  if (parsed.data.rateCardVersionId && !rateVersion) {
    return NextResponse.json({ error: 'Selected rate card version was not found' }, { status: 400 });
  }
  if (rateVersion && rateVersion.status !== 'approved') {
    return NextResponse.json({ error: 'Selected rate card version is not approved yet' }, { status: 400 });
  }

  const cardRoles: Array<{ roleCode: string; unitCostRate: string }> = rateVersion
    ? typeof rateVersion.roles_json === 'string'
      ? JSON.parse(rateVersion.roles_json)
      : rateVersion.roles_json
    : [];
  const cardCostByRole = new Map(cardRoles.map((r) => [r.roleCode, String(r.unitCostRate)]));

  // Lines priced from an uploaded supplier quotation take their cost from the stored quote of this
  // bid (cost per unit in the bid currency, before VAT), not from what the client sends.
  const quoteCosts = await quoteCostsForEstimate(
    db,
    auth.session.tenantId,
    bidId,
    parsed.data.lineItems.map((li) => li.supplierQuoteId ?? '')
  );

  const lineItems = parsed.data.lineItems.map((li) => {
    const quoteCost = li.supplierQuoteId ? quoteCosts.get(li.supplierQuoteId) : undefined;
    if (quoteCost !== undefined) {
      return { ...li, unitCostRate: quoteCost, costSource: 'supplier_quote' as const };
    }
    const base = { ...li, supplierQuoteId: null };
    const cardCost = cardCostByRole.get(li.roleCode);
    return cardCost !== undefined
      ? { ...base, unitCostRate: cardCost, costSource: 'rate_card' as const }
      : { ...base, costSource: 'manual' as const };
  });
  const manualCostLineCount = lineItems.filter((li) => li.costSource === 'manual').length;

  const marginFloorPct = policy?.margin_floor_pct ?? '22.00';
  let computed: ReturnType<typeof calculateEstimate>;
  try {
    computed = calculateEstimate({
      lineItems,
      overallDiscountPct: parsed.data.overallDiscountPct,
      taxProfile,
      marginFloorPct: String(marginFloorPct),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Estimate could not be calculated' },
      { status: 400 }
    );
  }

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
        rateVersion?.id ?? null,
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
        belowFloor: computed.belowFloor,
        rateCardVersionId: rateVersion?.id ?? null,
        manualCostLineCount,
      },
    });

    return snapshotBidAndInvalidateApprovals({
      db: tx,
      tenantId: auth.session.tenantId,
      bidId,
      documentType: 'commercial',
      actorId: auth.session.userId,
      // No figures here: this note is shown to every role and printed in the client's revision history.
      summaryNote: 'Commercial estimate updated',
    });
  }, auth.session.tenantId);

  const saved = await db.queryOne(`SELECT * FROM estimates WHERE id = ? AND tenant_id = ?`, [
    estimateId,
    auth.session.tenantId,
  ]);

  return NextResponse.json({ estimate: saved, computed, snapshot, manualCostLineCount }, { status: 201 });
}
