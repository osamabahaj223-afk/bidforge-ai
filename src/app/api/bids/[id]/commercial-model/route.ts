import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { canSeePrices } from '@/server/auth/price-visibility';
import { tenantDb } from '@/server/db';
import { CommercialModelSchema, buildCommercialModelView, redactCommercialView, saveCommercialModel } from '@/server/services/commercial-model';

/** Manpower costing and payment schedule. Costs, rates and margins only for roles that may see prices (D-007). */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ currency: string }>(`SELECT currency FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const view = await buildCommercialModelView(db, auth.session.tenantId, bidId);
  const seesPrices = canSeePrices(auth.session.role);
  return NextResponse.json({ currency: bid.currency, canSeePrices: seesPrices, ...(seesPrices ? view : redactCommercialView(view)) });
}

const PutSchema = z.object({ model: CommercialModelSchema, changeNote: z.string().max(500).default('') });

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'estimate:write', { name: 'commercial_model', limit: 30, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const parsed = PutSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid commercial model', issues: parsed.error.issues }, { status: 400 });
  const ids = new Set<string>();
  for (const r of parsed.data.model.manpower) {
    if (ids.has(r.id)) return NextResponse.json({ error: 'Each role needs its own id', code: 'duplicate_role_id' }, { status: 400 });
    ids.add(r.id);
  }
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ currency: string }>(`SELECT currency FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const result = await saveCommercialModel({ db, tenantId: auth.session.tenantId, bidId, actorId: auth.session.userId, model: parsed.data.model, changeNote: parsed.data.changeNote });
  const view = await buildCommercialModelView(db, auth.session.tenantId, bidId);
  return NextResponse.json({ ...result, currency: bid.currency, canSeePrices: true, ...view });
}
