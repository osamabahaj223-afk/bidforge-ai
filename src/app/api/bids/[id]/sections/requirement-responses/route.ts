import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { writeRequirementResponses } from '@/server/services/proposal-structure';

/** Writes the six-step responses to the technical requirements as a new version of their section. */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireApiAuth(request, 'draft:edit', { name: 'requirement_responses', limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const result = await writeRequirementResponses({ db, tenantId: auth.session.tenantId, bidId, actorId: auth.session.userId });
  return NextResponse.json(result, { status: 201 });
}
