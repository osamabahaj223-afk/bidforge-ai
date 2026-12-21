import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { loadCollaborationView, recordUserAction } from '@/server/services/collaboration';

const Reason = z.string().trim().min(3).max(1000);
const ActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('answer'), text: z.string().trim().min(1).max(2000) }),
  z.object({ action: z.literal('instruct'), text: z.string().trim().min(1).max(2000) }),
  z.object({ action: z.literal('accept_position'), agent: z.enum(['technical', 'commercial', 'compliance']), reason: z.string().trim().max(1000).optional() }),
  z.object({ action: z.literal('override'), reason: Reason }),
  z.object({ action: z.literal('accept_deviation'), reason: Reason }),
  z.object({ action: z.literal('reopen') }),
]);

/**
 * A person takes part in a topic. Anyone who works on the bid (bid, drafting or estimate rights) may
 * answer or instruct; closing a topic by decision (accept a position, override, accept a deviation) or
 * reopening it needs bid:write, since it can release the export gate.
 */
export async function POST(request: NextRequest, context: { params: Promise<{ id: string; topicId: string }> }) {
  const auth = await requireApiAuth(request, 'bid:read', { name: 'collaboration_action', limit: 60, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { id: bidId, topicId } = await context.params;
  const parsed = ActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid action', issues: parsed.error.issues }, { status: 400 });
  const role = auth.session.role;
  const canTalk = hasPermission(role, 'bid:write') || hasPermission(role, 'draft:edit') || hasPermission(role, 'estimate:write');
  const decides = parsed.data.action !== 'answer' && parsed.data.action !== 'instruct';
  if (!canTalk || (decides && !hasPermission(role, 'bid:write'))) {
    return NextResponse.json({ error: 'You do not have permission for this action.' }, { status: 403 });
  }
  const db = await tenantDb(auth.session.tenantId);
  const bid = await db.queryOne<{ id: string }>(`SELECT id FROM bids WHERE id = ? AND tenant_id = ?`, [bidId, auth.session.tenantId]);
  if (!bid) return NextResponse.json({ error: 'Bid not found' }, { status: 404 });
  const result = await recordUserAction({ db, tenantId: auth.session.tenantId, bidId, topicId, userId: auth.session.userId, input: parsed.data });
  if (!result.ok) return NextResponse.json({ error: result.error, code: result.code }, { status: result.status });
  return NextResponse.json(await loadCollaborationView(db, auth.session.tenantId, bidId));
}
