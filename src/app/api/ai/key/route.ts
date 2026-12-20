import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { deleteWorkspaceKey, getAiGateStatus, getAiKeyStatus, saveWorkspaceKey } from '@/server/services/ai-credentials';
import { AI_KEY_PROVIDERS, API_KEY_PATTERN, MODEL_NAME_PATTERN } from '@/lib/ai/providers';

/**
 * The workspace's own AI provider key (AI dashboard).
 * GET: anyone signed in sees which provider and model are connected; only admins see the last four
 * characters. The key itself is never returned. PUT/DELETE: admins only.
 */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const db = await tenantDb(auth.session.tenantId);
  const isAdmin = hasPermission(auth.session.role, 'admin:manage');
  const [key, gate] = await Promise.all([getAiKeyStatus(db, auth.session.tenantId, { isAdmin }), getAiGateStatus(db, auth.session.tenantId)]);
  return NextResponse.json({ key, gate });
}

const SaveSchema = z.object({
  provider: z.enum(AI_KEY_PROVIDERS),
  model: z.string().trim().regex(MODEL_NAME_PATTERN, 'Use letters, digits and . _ - : / only'),
  // Optional: leave out to keep the saved key and only change the model.
  apiKey: z
    .string()
    .trim()
    .regex(API_KEY_PATTERN, 'The key should be 16 to 400 characters with no spaces')
    .optional(),
  allowExternal: z.boolean().optional(),
});

export async function PUT(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-save', limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const parsed = SaveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    // Never echo the submitted values back: one of them is a secret.
    const fields = Object.keys(parsed.error.flatten().fieldErrors);
    return NextResponse.json({ error: 'Check the provider, model and key.', fields }, { status: 400 });
  }
  const db = await tenantDb(auth.session.tenantId);
  const result = await saveWorkspaceKey(db, { tenantId: auth.session.tenantId, userId: auth.session.userId, ...parsed.data });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  const [key, gate] = await Promise.all([getAiKeyStatus(db, auth.session.tenantId, { isAdmin: true }), getAiGateStatus(db, auth.session.tenantId)]);
  return NextResponse.json({ key, gate });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-save', limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const db = await tenantDb(auth.session.tenantId);
  const removed = await deleteWorkspaceKey(db, auth.session.tenantId, auth.session.userId);
  if (!removed) return NextResponse.json({ error: 'No key is saved.' }, { status: 404 });
  const [key, gate] = await Promise.all([getAiKeyStatus(db, auth.session.tenantId, { isAdmin: true }), getAiGateStatus(db, auth.session.tenantId)]);
  return NextResponse.json({ key, gate });
}
