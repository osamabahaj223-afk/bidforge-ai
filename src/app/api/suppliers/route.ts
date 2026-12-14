import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';

const CreateSupplierSchema = z.object({
  name: z.string().trim().min(2).max(200),
  category: z.string().trim().min(2).max(100).default('General'),
  crNumber: z.string().max(60).default(''),
  vatNumber: z.string().max(60).default(''),
  country: z.string().max(80).default('KSA'),
  contactName: z.string().max(120).default(''),
  contactEmail: z.string().max(160).default(''),
  rating: z.number().int().min(1).max(5).default(3),
  approvedVendor: z.boolean().default(true),
  notes: z.string().max(2000).default(''),
});

export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;

  const db = await tenantDb(auth.session.tenantId);
  const suppliers = await db.query<Record<string, unknown>>(
    `SELECT * FROM suppliers WHERE tenant_id = ? ORDER BY name ASC`,
    [auth.session.tenantId]
  );
  return NextResponse.json({ suppliers });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'estimate:write');
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = CreateSupplierSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid supplier payload', details: parsed.error.flatten() }, { status: 400 });
  }

  const db = await tenantDb(auth.session.tenantId);
  const id = randomId('sup');
  const now = new Date().toISOString();

  await db.execute(
    `INSERT INTO suppliers (
       id, tenant_id, name, category, cr_number, vat_number, country,
       contact_name, contact_email, rating, approved_vendor, notes, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      auth.session.tenantId,
      parsed.data.name,
      parsed.data.category,
      parsed.data.crNumber,
      parsed.data.vatNumber,
      parsed.data.country,
      parsed.data.contactName,
      parsed.data.contactEmail,
      parsed.data.rating,
      parsed.data.approvedVendor ? 1 : 0,
      parsed.data.notes,
      now,
    ]
  );

  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'supplier.created',
    resourceType: 'supplier',
    resourceId: id,
    metadata: { name: parsed.data.name, category: parsed.data.category },
  });

  const supplier = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM suppliers WHERE id = ? AND tenant_id = ?`,
    [id, auth.session.tenantId]
  );
  return NextResponse.json({ supplier }, { status: 201 });
}
