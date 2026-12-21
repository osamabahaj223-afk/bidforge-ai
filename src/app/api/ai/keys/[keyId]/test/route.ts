import { NextRequest, NextResponse } from 'next/server';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { testAiKey } from '@/server/services/ai-credentials';
import { loadAiKeysState } from '@/server/services/ai-keys-state';

/** Tries one saved key with one short fixed prompt. Admins only; no workspace data is sent. */
export async function POST(request: NextRequest, context: { params: Promise<{ keyId: string }> }) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-test', limit: 6, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { keyId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const result = await testAiKey(db, auth.session.tenantId, auth.session.userId, keyId);
  if (!result) return NextResponse.json({ error: 'This key was not found.' }, { status: 404 });
  return NextResponse.json({ result, ...(await loadAiKeysState(db, auth.session.tenantId, { isAdmin: true })) });
}
