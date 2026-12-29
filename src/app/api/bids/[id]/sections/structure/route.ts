import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { addStructureSections, applyStructure, loadStructureView } from '@/server/services/proposal-structure';
import { STRUCTURE_KEYS } from '@/lib/proposal-templates/structures';

const Kind = z.enum(['technical', 'commercial']);
const Structure = z.enum(STRUCTURE_KEYS);

/** One format (government, Aramco, private or oil and gas) for one document, with the sections the bid already has. */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const kind = Kind.safeParse(request.nextUrl.searchParams.get('documentType') ?? 'technical');
  const structure = request.nextUrl.searchParams.get('structure');
  const chosen = structure ? Structure.safeParse(structure) : null;
  if (!kind.success || (chosen && !chosen.success)) return NextResponse.json({ error: 'Invalid documentType or structure' }, { status: 400 });
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  return NextResponse.json(await loadStructureView(db, auth.session.tenantId, bidId, kind.data, chosen?.success ? chosen.data : undefined));
}

const AddSchema = z.object({ documentType: Kind, structure: Structure, keys: z.array(z.string().trim().min(1).max(60)).min(1).max(40) });

/** Adds the sections a person picked; never renames, moves or deletes existing ones. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const parsed = AddSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request', issues: parsed.error.issues }, { status: 400 });
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const result = await addStructureSections({
    db,
    tenantId: auth.session.tenantId,
    bidId,
    actorId: auth.session.userId,
    kind: parsed.data.documentType,
    structure: parsed.data.structure,
    keys: parsed.data.keys,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(
    { added: result.added, ...(await loadStructureView(db, auth.session.tenantId, bidId, parsed.data.documentType, parsed.data.structure)) },
    { status: result.added.length ? 201 : 200 }
  );
}

const ApplySchema = z.object({ documentType: Kind, structure: Structure });

/** Makes the whole document follow a format. Only empty sections outside the format are removed. */
export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'draft:edit');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const parsed = ApplySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request', issues: parsed.error.issues }, { status: 400 });
  const tenantId = auth.session.tenantId;
  const db = await tenantDb(tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const { documentType: kind, structure } = parsed.data;
  const result = await applyStructure({ db, tenantId, bidId, actorId: auth.session.userId, kind, structure });
  return NextResponse.json({ ...result, ...(await loadStructureView(db, tenantId, bidId, kind, structure)) });
}
