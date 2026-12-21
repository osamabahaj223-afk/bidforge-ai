import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { randomId } from '@/server/security/crypto';
import { recordAuditEvent } from '@/server/services/audit';
import {
  PartyInputSchema,
  checkPartyInput,
  initialRelationshipStatus,
  listParties,
} from '@/server/services/project-configuration';

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  return NextResponse.json({ parties: await listParties(db, auth.session.tenantId, bidId) });
}

/** Adds an organisation taking part in this bid, with its roles in this bid and its relationship to the bidder. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid_parties', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = PartyInputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const check = await checkPartyInput(db, auth.session.tenantId, parsed.data);
  if (!check.ok) return NextResponse.json({ error: check.error, code: check.code }, { status: 400 });

  const d = parsed.data;
  const id = randomId('pty');
  const now = new Date().toISOString();
  const status = initialRelationshipStatus(d);
  await db.transaction(async (tx) => {
    const order = await tx.queryOne<{ n: number | null }>(`SELECT MAX(sort_order) AS n FROM bid_parties WHERE tenant_id = ? AND bid_id = ?`, [
      auth.session.tenantId,
      bidId,
    ]);
    await tx.execute(
      `INSERT INTO bid_parties (id, tenant_id, bid_id, name, company_profile_id, roles_json, custom_roles_json, relationship, custom_relationship,
         relationship_status, evidence_note, credential_basis, responsibilities, sort_order, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        auth.session.tenantId,
        bidId,
        d.name,
        d.companyProfileId ?? null,
        JSON.stringify([...new Set(d.roles)]),
        JSON.stringify(d.customRoles),
        d.relationship ?? null,
        d.relationship === 'custom' ? (d.customRelationship ?? null) : null,
        status,
        d.evidenceNote,
        d.credentialBasis,
        d.responsibilities,
        Number(order?.n ?? 0) + 1,
        auth.session.userId,
        now,
        now,
      ]
    );
    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'bid.party_added',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { partyId: id, roles: d.roles, relationship: d.relationship ?? null, relationshipStatus: status },
    });
  }, auth.session.tenantId);
  const parties = await listParties(db, auth.session.tenantId, bidId);
  return NextResponse.json({ party: parties.find((p) => p.id === id), parties }, { status: 201 });
}
