import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { getAiKeyStatus, testWorkspaceKey } from '@/server/services/ai-credentials';

/** Tries the saved key with one short fixed prompt. Admins only; no workspace data is sent. */
export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-test', limit: 6, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const db = await tenantDb(auth.session.tenantId);
  const result = await testWorkspaceKey(db, auth.session.tenantId, auth.session.userId);
  if (!result) return NextResponse.json({ error: 'No key is saved.' }, { status: 404 });
  const key = await getAiKeyStatus(db, auth.session.tenantId, { isAdmin: true });
  return NextResponse.json({ result, key });
}
