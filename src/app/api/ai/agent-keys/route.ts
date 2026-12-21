import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { saveAiKeyAssignment } from '@/server/services/ai-credentials';
import { loadAiKeysState } from '@/server/services/ai-keys-state';

/**
 * Which key each agent uses (AI dashboard).
 * GET: anyone signed in. PUT: admins only. mode "shared" gives all three agents the main key;
 * "per_agent" gives each agent its own choice: "main" (same as the main key), "rules" or a key id.
 */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const db = await tenantDb(auth.session.tenantId);
  return NextResponse.json(await loadAiKeysState(db, auth.session.tenantId, { isAdmin: hasPermission(auth.session.role, 'admin:manage') }));
}

const Choice = z.string().trim().min(1).max(80);
const AssignmentSchema = z.object({
  mode: z.enum(['shared', 'per_agent']),
  mainKeyId: z.string().trim().min(1).max(80).nullable(),
  agents: z.object({ tender_analyst: Choice, proposal_writer: Choice, compliance_reviewer: Choice }),
  allowExternal: z.boolean().optional(),
});

export async function PUT(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-save', limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const parsed = AssignmentSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Check the key for each agent.' }, { status: 400 });
  const db = await tenantDb(auth.session.tenantId);
  const result = await saveAiKeyAssignment(db, { tenantId: auth.session.tenantId, userId: auth.session.userId, ...parsed.data });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(await loadAiKeysState(db, auth.session.tenantId, { isAdmin: true }));
}
