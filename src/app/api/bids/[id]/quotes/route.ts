import Decimal from 'decimal.js';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import { computeBoqItemTotals } from '@/server/services/boq';

const CreateQuoteSchema = z.object({
  supplierId: z.string().min(1),
  boqItemId: z.string().nullable().optional(),
  quoteReference: z.string().max(100).default(''),
  currency: z.string().min(3).max(8).default('SAR'),
  quantity: z.string().regex(/^\d+(\.\d{1,4})?$/).default('1'),
  unitPrice: z.string().regex(/^\d+(\.\d{1,4})?$/),
  leadTimeDays: z.number().int().min(0).max(3650).default(14),
  validityDate: z.string().nullable().optional(),
  compliant: z.boolean().default(true),
  notes: z.string().max(2000).default(''),
});

const SelectQuoteSchema = z.object({
  quoteId: z.string().min(1),
  applyToBoqItem: z.boolean().default(true),
});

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
      { error: 'Forbidden: role is not authorized to view internal supplier quotations.' },
      { status: 403 }
    );
  }

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const quotes = await db.query<Record<string, unknown>>(
    `SELECT q.*, s.name AS supplier_name, s.category AS supplier_category, s.rating AS supplier_rating
     FROM supplier_quotes q
     JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = q.tenant_id
     WHERE q.tenant_id = ? AND q.bid_id = ?
     ORDER BY CAST(q.total_price AS REAL) ASC, q.created_at ASC`,
    [auth.session.tenantId, bidId]
  );

  return NextResponse.json({ quotes });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'estimate:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const body = await request.json().catch(() => null);
  const parsed = CreateQuoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid supplier quote', details: parsed.error.flatten() }, { status: 400 });
  }

  const supplier = await db.queryOne<{ id: string }>(
    `SELECT id FROM suppliers WHERE id = ? AND tenant_id = ?`,
    [parsed.data.supplierId, auth.session.tenantId]
  );
  if (!supplier) {
    return NextResponse.json({ error: 'Supplier not found in tenant registry' }, { status: 404 });
  }

  const totalPrice = new Decimal(parsed.data.quantity)
    .times(new Decimal(parsed.data.unitPrice))
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    .toFixed(2);

  const id = randomId('sq');
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO supplier_quotes (
       id, tenant_id, bid_id, supplier_id, boq_item_id, quote_reference, currency,
       quantity, unit_price, total_price, lead_time_days, validity_date, compliant,
       selected_for_pricing, notes, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      auth.session.tenantId,
      bidId,
      parsed.data.supplierId,
      parsed.data.boqItemId ?? null,
      parsed.data.quoteReference,
      parsed.data.currency,
      parsed.data.quantity,
      parsed.data.unitPrice,
      totalPrice,
      parsed.data.leadTimeDays,
      parsed.data.validityDate ?? null,
      parsed.data.compliant,
      false,
      parsed.data.notes,
      now,
    ]
  );

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'supplier_quote.created',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { quoteId: id, supplierId: parsed.data.supplierId, totalPrice },
  });

  const saved = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM supplier_quotes WHERE id = ? AND tenant_id = ?`,
    [id, auth.session.tenantId]
  );
  return NextResponse.json({ quote: saved }, { status: 201 });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'estimate:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const body = await request.json().catch(() => null);
  const parsed = SelectQuoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid selection payload', details: parsed.error.flatten() }, { status: 400 });
  }

  const quote = await db.queryOne<{
    id: string;
    boq_item_id: string | null;
    total_price: string;
  }>(
    `SELECT id, boq_item_id, total_price FROM supplier_quotes WHERE id = ? AND tenant_id = ? AND bid_id = ?`,
    [parsed.data.quoteId, auth.session.tenantId, bidId]
  );
  if (!quote) {
    return NextResponse.json({ error: 'Quote not found' }, { status: 404 });
  }

  if (quote.boq_item_id) {
    await db.execute(
      `UPDATE supplier_quotes SET selected_for_pricing = ? WHERE tenant_id = ? AND bid_id = ? AND boq_item_id = ?`,
      [false, auth.session.tenantId, bidId, quote.boq_item_id]
    );
  }
  await db.execute(
    `UPDATE supplier_quotes SET selected_for_pricing = ? WHERE id = ? AND tenant_id = ?`,
    [true, quote.id, auth.session.tenantId]
  );

  if (parsed.data.applyToBoqItem && quote.boq_item_id) {
    const boqItem = await db.queryOne<Record<string, unknown>>(
      `SELECT * FROM boq_items WHERE id = ? AND tenant_id = ? AND bid_id = ?`,
      [quote.boq_item_id, auth.session.tenantId, bidId]
    );
    if (boqItem) {
      const computed = computeBoqItemTotals({
        revisedQuantity: String(boqItem.revised_quantity ?? '1'),
        unitRate: String(boqItem.unit_rate ?? '0'),
        materialCost: String(boqItem.material_cost ?? '0'),
        labourCost: String(boqItem.labour_cost ?? '0'),
        equipmentCost: String(boqItem.equipment_cost ?? '0'),
        subcontractorCost: quote.total_price,
        logisticsCost: String(boqItem.logistics_cost ?? '0'),
        overheads: String(boqItem.overheads ?? '0'),
        contingency: String(boqItem.contingency ?? '0'),
        riskAllowance: String(boqItem.risk_allowance ?? '0'),
        profit: String(boqItem.profit ?? '0'),
      });
      await db.execute(
        `UPDATE boq_items SET subcontractor_cost = ?, selling_price = ?, updated_at = ? WHERE id = ? AND tenant_id = ?`,
        [quote.total_price, computed.sellingPrice, new Date().toISOString(), boqItem.id, auth.session.tenantId]
      );
    }
  }

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'supplier_quote.selected',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { quoteId: quote.id, boqItemId: quote.boq_item_id, totalPrice: quote.total_price },
  });

  return NextResponse.json({ ok: true, selectedQuoteId: quote.id });
}
