import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { recordAuditEvent } from '@/server/services/audit';
import { PartyInputSchema, checkPartyInput, initialRelationshipStatus, listParties } from '@/server/services/project-configuration';

type Ctx = { params: Promise<{ id: string; partyId: string }> };

/** Replaces a party's details. Sending the whole party keeps the rules simple and the audit exact. */
export async function PATCH(request: NextRequest, context: Ctx) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid_parties', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId, partyId } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const parsed = PartyInputSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const db = await tenantDb(auth.session.tenantId);
  const existing = await db.queryOne<{ id: string; relationship: string | null; relationship_status: string }>(
    `SELECT id, relationship, relationship_status FROM bid_parties WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [partyId, bidId, auth.session.tenantId]
  );
  if (!existing) return NextResponse.json({ error: 'Party not found' }, { status: 404 });
  const check = await checkPartyInput(db, auth.session.tenantId, parsed.data);
  if (!check.ok) return NextResponse.json({ error: check.error, code: check.code }, { status: 400 });

  const d = parsed.data;
  // A new relationship starts over as unconfirmed unless the person states it again.
  const status =
    d.relationshipStatus ??
    ((d.relationship ?? null) === existing.relationship ? (existing.relationship_status as 'unconfirmed' | 'stated' | 'evidenced') : initialRelationshipStatus(d));
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE bid_parties SET name = ?, company_profile_id = ?, roles_json = ?, custom_roles_json = ?, relationship = ?, custom_relationship = ?,
         relationship_status = ?, evidence_note = ?, credential_basis = ?, responsibilities = ?, updated_at = ?
       WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
      [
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
        new Date().toISOString(),
        partyId,
        bidId,
        auth.session.tenantId,
      ]
    );
    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'bid.party_updated',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { partyId, roles: d.roles, relationship: d.relationship ?? null, relationshipStatus: status },
    });
  }, auth.session.tenantId);
  const parties = await listParties(db, auth.session.tenantId, bidId);
  return NextResponse.json({ party: parties.find((p) => p.id === partyId), parties });
}

export async function DELETE(request: NextRequest, context: Ctx) {
  const auth = await requireApiAuth(request, 'bid:write', { name: 'bid_parties', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId, partyId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const existing = await db.queryOne<{ id: string; name: string }>(
    `SELECT id, name FROM bid_parties WHERE id = ? AND bid_id = ? AND tenant_id = ?`,
    [partyId, bidId, auth.session.tenantId]
  );
  if (!existing) return NextResponse.json({ error: 'Party not found' }, { status: 404 });
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM bid_parties WHERE id = ? AND bid_id = ? AND tenant_id = ?`, [partyId, bidId, auth.session.tenantId]);
    await recordAuditEvent(tx, {
      tenantId: auth.session.tenantId,
      actorId: auth.session.userId,
      eventType: 'bid.party_removed',
      resourceType: 'bid',
      resourceId: bidId,
      metadata: { partyId },
    });
  }, auth.session.tenantId);
  return NextResponse.json({ parties: await listParties(db, auth.session.tenantId, bidId) });
}
