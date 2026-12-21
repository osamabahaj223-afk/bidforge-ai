import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { hasPermission, requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { createAiKey } from '@/server/services/ai-credentials';
import { loadAiKeysState } from '@/server/services/ai-keys-state';
import { AI_KEY_PROVIDERS } from '@/lib/ai/providers';
import { ApiKeySchema, KeyModelSchema, KeyNameSchema } from '@/lib/ai/key-schemas';

/**
 * The workspace's own AI provider keys (AI dashboard).
 * GET: anyone signed in sees the keys' names, providers and models, which agent uses which, and the
 * model each agent will use; only admins see the last four characters. A key itself is never
 * returned. POST (add a key): admins only.
 */
export async function GET(request: NextRequest) {
  const auth = await requireApiAuth(request, 'bid:read');
  if (!auth.ok) return auth.response;
  const db = await tenantDb(auth.session.tenantId);
  const isAdmin = hasPermission(auth.session.role, 'admin:manage');
  return NextResponse.json(await loadAiKeysState(db, auth.session.tenantId, { isAdmin }));
}

const CreateSchema = z.object({
  name: KeyNameSchema,
  provider: z.enum(AI_KEY_PROVIDERS),
  model: KeyModelSchema,
  apiKey: ApiKeySchema,
});

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-save', limit: 10, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const parsed = CreateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    // Never echo the submitted values back: one of them is a secret.
    const fields = Object.keys(parsed.error.flatten().fieldErrors);
    return NextResponse.json({ error: 'Check the name, provider, model and key.', fields }, { status: 400 });
  }
  const db = await tenantDb(auth.session.tenantId);
  const result = await createAiKey(db, { tenantId: auth.session.tenantId, userId: auth.session.userId, ...parsed.data });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ id: result.id, ...(await loadAiKeysState(db, auth.session.tenantId, { isAdmin: true })) }, { status: 201 });
}
