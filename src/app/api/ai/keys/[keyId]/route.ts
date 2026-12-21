import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { deleteAiKey, updateAiKey } from '@/server/services/ai-credentials';
import { loadAiKeysState } from '@/server/services/ai-keys-state';
import { AI_KEY_PROVIDERS } from '@/lib/ai/providers';
import { ApiKeySchema, KeyModelSchema, KeyNameSchema } from '@/lib/ai/key-schemas';

const UpdateSchema = z.object({
  name: KeyNameSchema,
  provider: z.enum(AI_KEY_PROVIDERS),
  model: KeyModelSchema,
  // Optional: leave out to keep the saved key and only change the name or model.
  apiKey: ApiKeySchema.optional(),
});

/** Changes one saved key's name, model or the key itself. Admins only. */
export async function PUT(request: NextRequest, context: { params: Promise<{ keyId: string }> }) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-save', limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { keyId } = await context.params;
  const parsed = UpdateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const fields = Object.keys(parsed.error.flatten().fieldErrors);
    return NextResponse.json({ error: 'Check the name, provider, model and key.', fields }, { status: 400 });
  }
  const db = await tenantDb(auth.session.tenantId);
  const result = await updateAiKey(db, { tenantId: auth.session.tenantId, userId: auth.session.userId, keyId, ...parsed.data });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(await loadAiKeysState(db, auth.session.tenantId, { isAdmin: true }));
}

/** Removes one saved key. Agents that used it go back to the main key. Admins only. */
export async function DELETE(request: NextRequest, context: { params: Promise<{ keyId: string }> }) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-save', limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const { keyId } = await context.params;
  const db = await tenantDb(auth.session.tenantId);
  const removed = await deleteAiKey(db, auth.session.tenantId, auth.session.userId, keyId);
  if (!removed) return NextResponse.json({ error: 'This key was not found.' }, { status: 404 });
  return NextResponse.json(await loadAiKeysState(db, auth.session.tenantId, { isAdmin: true }));
}
