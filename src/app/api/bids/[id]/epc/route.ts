import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

const CreateEpcSchema = z.object({
  registerType: z.enum(['wbs', 'deliverable', 'procurement_package', 'equipment', 'milestone', 'interface', 'epc_risk']),
  code: z.string().max(40).default(''),
  title: z.string().trim().min(2).max(300),
  discipline: z.string().max(80).default('General'),
  ownerRole: z.string().max(80).default(''),
  targetDate: z.string().nullable().optional(),
  contractModel: z
    .enum(['lump_sum_turnkey', 'unit_rate', 'remeasurement', 'cost_reimbursable', 'epc', 'epcm', 'framework', 'service_contract', 'design_build'])
    .default('lump_sum_turnkey'),
  status: z.string().max(40).default('open'),
  notes: z.string().max(2000).default(''),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const items = await db.query<Record<string, unknown>>(
    `SELECT * FROM epc_registers WHERE tenant_id = ? AND bid_id = ? ORDER BY register_type ASC, created_at ASC`,
    [auth.session.tenantId, bidId]
  );

  return NextResponse.json({ items });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);

  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [
    bidId,
    auth.session.tenantId,
  ]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });

  const body = await request.json().catch(() => null);
  const parsed = CreateEpcSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid EPC register item', details: parsed.error.flatten() }, { status: 400 });
  }

  const id = randomId('epc');
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO epc_registers (
       id, tenant_id, bid_id, register_type, code, title, discipline,
       owner_role, target_date, contract_model, status, notes, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      auth.session.tenantId,
      bidId,
      parsed.data.registerType,
      parsed.data.code || id.slice(-6).toUpperCase(),
      parsed.data.title,
      parsed.data.discipline,
      parsed.data.ownerRole,
      parsed.data.targetDate ?? null,
      parsed.data.contractModel,
      parsed.data.status,
      parsed.data.notes,
      now,
    ]
  );

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'bid.epc_register_added',
    resourceType: 'bid',
    resourceId: bidId,
    metadata: { id, registerType: parsed.data.registerType },
  });

  const item = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM epc_registers WHERE id = ? AND tenant_id = ?`,
    [id, auth.session.tenantId]
  );
  return NextResponse.json({ item }, { status: 201 });
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(request, 'bid:write');
  if (!auth.ok) return auth.response;

  const { id: bidId } = await context.params;
  const itemId = request.nextUrl.searchParams.get('itemId');
  if (!itemId) return NextResponse.json({ error: 'Missing itemId' }, { status: 400 });

  const db = await tenantDb(auth.session.tenantId);
  await db.execute(`DELETE FROM epc_registers WHERE id = ? AND tenant_id = ? AND bid_id = ?`, [
    itemId,
    auth.session.tenantId,
    bidId,
  ]);
  return NextResponse.json({ ok: true });
}
