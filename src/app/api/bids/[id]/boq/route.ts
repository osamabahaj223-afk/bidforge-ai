import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { extractBoqItemsFromBidSources, type BoqRequirementInput, type BoqSourceFileInput } from '@/lib/boq-parser';
import { canSeePrices } from '@/server/auth/price-visibility';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import {
  computeBoqItemTotals,
  getLatestNormalizedBoq,
  persistExtractedBoqAndObligations,
  validateBoqRevision,
} from '@/server/services/boq';

const BoqPatchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('validate'),
    revisionId: z.string().min(1),
  }),
  z.object({
    action: z.literal('convert_obligation'),
    obligationId: z.string().min(1),
  }),
  z.object({
    action: z.literal('add_item'),
    itemNumber: z.string().max(40).default(''),
    section: z.string().max(120).default('General'),
    description: z.string().trim().min(2).max(500),
    unit: z.string().max(40).default('unit'),
    revisedQuantity: z.string().regex(/^\d+(\.\d{1,4})?$/).default('1'),
    unitRate: z.string().regex(/^\d+(\.\d{1,4})?$/).default('0'),
  }),
  z.object({
    action: z.literal('update_item'),
    itemId: z.string().min(1),
    itemNumber: z.string().max(40).optional(),
    section: z.string().max(120).optional(),
    description: z.string().trim().min(2).max(500).optional(),
    unit: z.string().max(40).optional(),
    revisedQuantity: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    unitRate: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    materialCost: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    labourCost: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    equipmentCost: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    subcontractorCost: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    logisticsCost: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    overheads: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    contingency: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    riskAllowance: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    profit: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
    reviewStatus: z.enum(['confirmed', 'needs_review', 'not_found', 'conflicting', 'assumption', 'user_confirmed']).optional(),
  }),
]);

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const data = await getLatestNormalizedBoq(db, auth.session.tenantId, bidId);
  if (!canSeePrices(auth.session.role)) {
    return NextResponse.json({
      ...data,
      internalCostsRedacted: true,
      // The mismatch message quotes the rate and the total.
      validations: data.validations.map((v) =>
        v.issueType === 'incorrect_calculation' ? { ...v, message: 'Calculation mismatch on a priced item.' } : v
      ),
      items: data.items.map((item) => ({
        ...item,
        unitRate: '[REDACTED]',
        totalAmount: '[REDACTED]',
        sellingPrice: '[REDACTED]',
        materialCost: '[REDACTED]',
        labourCost: '[REDACTED]',
        equipmentCost: '[REDACTED]',
        subcontractorCost: '[REDACTED]',
        logisticsCost: '[REDACTED]',
        overheads: '[REDACTED]',
        contingency: '[REDACTED]',
        riskAllowance: '[REDACTED]',
        profit: '[REDACTED]',
      })),
    });
  }

  return NextResponse.json({ ...data, internalCostsRedacted: false });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'estimate:write', {
    name: 'boq_extract',
    limit: 20,
    windowMs: 60_000,
  });
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string; currency: string }>(
    `SELECT id, currency FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const [sourceFiles, requirements] = await Promise.all([
    db.query<BoqSourceFileInput>(
      `SELECT id, original_name, superseded_by, parse_status, extracted_pages_json
       FROM source_files
       WHERE bid_id = ? AND tenant_id = ? AND superseded_by IS NULL
       ORDER BY created_at ASC`,
      [bidId, auth.session.tenantId]
    ),
    db.query<BoqRequirementInput>(
      `SELECT id, stable_code, text, category, mandatory, source_file_id, location_page, location_section
       FROM extracted_requirements
       WHERE bid_id = ? AND tenant_id = ?
       ORDER BY stable_code ASC`,
      [bidId, auth.session.tenantId]
    ),
  ]);

  const result = extractBoqItemsFromBidSources(sourceFiles, requirements);
  const persisted = await persistExtractedBoqAndObligations({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    userId: auth.session.userId,
    currency: bid.currency || 'SAR',
    boqItems: result.boqItems,
    obligations: result.obligations,
  });

  const now = new Date().toISOString();
  const runId = randomId('run');

  await db.execute(
    `INSERT INTO ai_runs (id, tenant_id, bid_id, stage, status, provider_type, model_name, prompt_version, input_summary, output_json, injection_flags_json, created_by, created_at, completed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      runId,
      auth.session.tenantId,
      bidId,
      'boq_extractor',
      'completed',
      'deterministic_parser',
      'boq-extractor-v2',
      'boq-extract-v2',
      `Active sources: ${sourceFiles.length}; requirements: ${requirements.length}`,
      JSON.stringify({
        revisionId: persisted.revisionId,
        totalExtracted: result.totalExtracted,
        fromTables: result.fromTables,
        obligationsSeparated: result.obligations.length,
      }),
      '[]',
      auth.session.userId,
      now,
      now,
    ]
  );

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'estimate.boq_extracted',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: {
      runId,
      revisionId: persisted.revisionId,
      totalExtracted: result.totalExtracted,
      fromTables: result.fromTables,
      obligationsSeparated: result.obligations.length,
    },
  });

  const normalized = await getLatestNormalizedBoq(db, auth.session.tenantId, bidId);
  return NextResponse.json({
    runId,
    ...result,
    normalized,
  });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'estimate:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string; currency: string }>(
    `SELECT id, currency FROM bids WHERE id = ? AND tenant_id = ?`,
    [bidId, auth.session.tenantId]
  );
  if (!bid) {
    return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  }

  const body = await request.json().catch(() => null);
  const parsed = BoqPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid BOQ update payload', details: parsed.error.flatten() }, { status: 400 });
  }

  const now = new Date().toISOString();
  const payload = parsed.data;

  if (payload.action === 'validate') {
    await validateBoqRevision(db, auth.session.tenantId, bidId, payload.revisionId);
    const normalized = await getLatestNormalizedBoq(db, auth.session.tenantId, bidId);
    return NextResponse.json(normalized);
  }

  // Ensure a BOQ revision exists for add_item or convert_obligation
  const ensureRevision = async () => {
    const existing = await db.queryOne<{ id: string }>(
      `SELECT id FROM boq_revisions WHERE tenant_id = ? AND bid_id = ? ORDER BY version_number DESC LIMIT 1`,
      [auth.session.tenantId, bidId]
    );
    if (existing) return existing.id;
    const revId = randomId('brev');
    await db.execute(
      `INSERT INTO boq_revisions (id, tenant_id, bid_id, revision_type, version_number, title, currency, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [revId, auth.session.tenantId, bidId, 'validated', 1, 'Working BOQ v1', bid.currency || 'SAR', '', auth.session.userId, now]
    );
    return revId;
  };

  if (payload.action === 'convert_obligation') {
    const ob = await db.queryOne<{
      id: string;
      title: string;
      description: string;
      converted_to_boq_item_id: string | null;
    }>(
      `SELECT id, title, description, converted_to_boq_item_id
       FROM obligations_register WHERE id = ? AND tenant_id = ? AND bid_id = ?`,
      [payload.obligationId, auth.session.tenantId, bidId]
    );
    if (!ob) {
      return NextResponse.json({ error: 'Obligation not found' }, { status: 404 });
    }
    if (ob.converted_to_boq_item_id) {
      return NextResponse.json({ error: 'Obligation is already converted to a BOQ item' }, { status: 409 });
    }

    const revisionId = await ensureRevision();
    const countRow = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM boq_items WHERE tenant_id = ? AND revision_id = ?`,
      [auth.session.tenantId, revisionId]
    );
    const nextOrder = Number(countRow?.cnt ?? 0) + 1;
    const itemId = randomId('boqi');
    const itemNumber = `OBL-${String(nextOrder).padStart(3, '0')}`;

    await db.execute(
      `INSERT INTO boq_items (
         id, tenant_id, bid_id, revision_id, item_number, section, subsection, description, specification,
         unit, original_quantity, revised_quantity, unit_rate, total_amount, currency, selling_price,
         review_status, sort_order, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        itemId,
        auth.session.tenantId,
        bidId,
        revisionId,
        itemNumber,
        'Converted Obligations',
        '',
        ob.title,
        ob.description,
        'lump_sum',
        '1',
        '1',
        '0',
        '0.00',
        bid.currency || 'SAR',
        '0.00',
        'user_confirmed',
        nextOrder,
        now,
        now,
      ]
    );

    await db.execute(
      `UPDATE obligations_register SET converted_to_boq_item_id = ?, review_status = 'user_confirmed' WHERE id = ? AND tenant_id = ?`,
      [itemId, ob.id, auth.session.tenantId]
    );

    await recordAuditEvent(db, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'estimate.obligation_converted_to_boq',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { obligationId: ob.id, boqItemId: itemId },
    });

    await validateBoqRevision(db, auth.session.tenantId, bidId, revisionId);
    return NextResponse.json(await getLatestNormalizedBoq(db, auth.session.tenantId, bidId));
  }

  if (payload.action === 'add_item') {
    const revisionId = await ensureRevision();
    const countRow = await db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM boq_items WHERE tenant_id = ? AND revision_id = ?`,
      [auth.session.tenantId, revisionId]
    );
    const nextOrder = Number(countRow?.cnt ?? 0) + 1;
    const itemId = randomId('boqi');
    const computed = computeBoqItemTotals({ revisedQuantity: payload.revisedQuantity, unitRate: payload.unitRate });

    await db.execute(
      `INSERT INTO boq_items (
         id, tenant_id, bid_id, revision_id, item_number, section, subsection, description, specification,
         unit, original_quantity, revised_quantity, unit_rate, total_amount, currency, selling_price,
         review_status, sort_order, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        itemId,
        auth.session.tenantId,
        bidId,
        revisionId,
        payload.itemNumber || `BOQ-${String(nextOrder).padStart(3, '0')}`,
        payload.section,
        '',
        payload.description,
        '',
        payload.unit,
        payload.revisedQuantity,
        payload.revisedQuantity,
        payload.unitRate,
        computed.totalAmount,
        bid.currency || 'SAR',
        computed.sellingPrice,
        'user_confirmed',
        nextOrder,
        now,
        now,
      ]
    );

    await validateBoqRevision(db, auth.session.tenantId, bidId, revisionId);
    return NextResponse.json(await getLatestNormalizedBoq(db, auth.session.tenantId, bidId));
  }

  // update_item
  const existingItem = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM boq_items WHERE id = ? AND tenant_id = ? AND bid_id = ?`,
    [payload.itemId, auth.session.tenantId, bidId]
  );
  if (!existingItem) {
    return NextResponse.json({ error: 'BOQ item not found' }, { status: 404 });
  }

  const nextQty = payload.revisedQuantity ?? String(existingItem.revised_quantity ?? '0');
  const nextRate = payload.unitRate ?? String(existingItem.unit_rate ?? '0');
  const nextMat = payload.materialCost ?? String(existingItem.material_cost ?? '0');
  const nextLab = payload.labourCost ?? String(existingItem.labour_cost ?? '0');
  const nextEq = payload.equipmentCost ?? String(existingItem.equipment_cost ?? '0');
  const nextSub = payload.subcontractorCost ?? String(existingItem.subcontractor_cost ?? '0');
  const nextLog = payload.logisticsCost ?? String(existingItem.logistics_cost ?? '0');
  const nextOv = payload.overheads ?? String(existingItem.overheads ?? '0');
  const nextCont = payload.contingency ?? String(existingItem.contingency ?? '0');
  const nextRisk = payload.riskAllowance ?? String(existingItem.risk_allowance ?? '0');
  const nextProfit = payload.profit ?? String(existingItem.profit ?? '0');

  const computed = computeBoqItemTotals({
    revisedQuantity: nextQty,
    unitRate: nextRate,
    materialCost: nextMat,
    labourCost: nextLab,
    equipmentCost: nextEq,
    subcontractorCost: nextSub,
    logisticsCost: nextLog,
    overheads: nextOv,
    contingency: nextCont,
    riskAllowance: nextRisk,
    profit: nextProfit,
  });

  await db.execute(
    `UPDATE boq_items
     SET item_number = ?, section = ?, description = ?, unit = ?, revised_quantity = ?, unit_rate = ?,
         total_amount = ?, material_cost = ?, labour_cost = ?, equipment_cost = ?, subcontractor_cost = ?,
         logistics_cost = ?, overheads = ?, contingency = ?, risk_allowance = ?, profit = ?,
         selling_price = ?, review_status = ?, updated_at = ?
     WHERE id = ? AND tenant_id = ?`,
    [
      payload.itemNumber ?? String(existingItem.item_number ?? ''),
      payload.section ?? String(existingItem.section ?? ''),
      payload.description ?? String(existingItem.description ?? ''),
      payload.unit ?? String(existingItem.unit ?? ''),
      nextQty,
      nextRate,
      computed.totalAmount,
      nextMat,
      nextLab,
      nextEq,
      nextSub,
      nextLog,
      nextOv,
      nextCont,
      nextRisk,
      nextProfit,
      computed.sellingPrice,
      payload.reviewStatus ?? String(existingItem.review_status ?? 'needs_review'),
      now,
      payload.itemId,
      auth.session.tenantId,
    ]
  );

  await validateBoqRevision(db, auth.session.tenantId, bidId, String(existingItem.revision_id));
  return NextResponse.json(await getLatestNormalizedBoq(db, auth.session.tenantId, bidId));
}
