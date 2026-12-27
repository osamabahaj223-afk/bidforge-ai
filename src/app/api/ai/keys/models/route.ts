import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiAuth } from '@/server/auth/session';
import { tenantDb } from '@/server/db';
import { loadAiKey } from '@/server/services/ai-credentials';
import { listModelsForKey } from '@/server/services/ai-models';
import { recordAuditEvent } from '@/server/services/audit';
import { AI_KEY_PROVIDERS, detectProviderFromKey, suggestModel, type AiKeyProvider, type AiModelsAnswer as ModelsAnswer } from '@/lib/ai/providers';
import { ApiKeySchema } from '@/lib/ai/key-schemas';

/**
 * Which provider a key is for and which models it can use (AI dashboard, admins only).
 *
 * Either a key the admin is typing (apiKey, with the provider they picked, if any) or a saved key
 * (keyId), whose key is read on the server and never sent back. The key goes only to its own
 * provider's fixed list address; when the key's prefix says it belongs to another provider than the
 * one picked, nothing is sent. Nothing of the workspace's is sent either.
 */
const BodySchema = z
  .object({
    apiKey: ApiKeySchema.optional(),
    provider: z.enum(AI_KEY_PROVIDERS).optional(),
    keyId: z.string().trim().min(1).max(80).optional(),
  })
  .refine((b) => Boolean(b.apiKey) !== Boolean(b.keyId), { message: 'Send a key or a saved key id' });

function answer(a: ModelsAnswer, status = 200) {
  return NextResponse.json(a, { status });
}

export async function POST(request: NextRequest) {
  const auth = await requireApiAuth(request, 'admin:manage', { name: 'ai-key-models', limit: 12, windowMs: 60_000 });
  if (!auth.ok) return auth.response;
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    // Never echo the submitted values back: one of them is a secret.
    return NextResponse.json({ error: 'Check the key and try again.' }, { status: 400 });
  }
  const { apiKey: typedKey, provider: picked, keyId } = parsed.data;
  const db = await tenantDb(auth.session.tenantId);

  let provider: AiKeyProvider;
  let apiKey: string;
  let detectedProvider: AiKeyProvider | null = null;
  let savedModel: string | undefined;
  if (keyId) {
    const saved = await loadAiKey(db, auth.session.tenantId, keyId);
    if (!saved) {
      const exists = await db.queryOne<{ id: string }>(`SELECT id FROM ai_provider_keys WHERE tenant_id = ? AND id = ?`, [auth.session.tenantId, keyId]);
      if (!exists) return NextResponse.json({ error: 'This key was not found.' }, { status: 404 });
      return answer({ ok: false, provider: null, detectedProvider: null, models: [], suggested: null, note: 'The saved key could not be read. Save the key again.' });
    }
    provider = saved.provider;
    apiKey = saved.apiKey;
    savedModel = saved.model;
  } else {
    apiKey = typedKey!;
    detectedProvider = detectProviderFromKey(apiKey);
    if (picked && detectedProvider && picked !== detectedProvider) {
      return answer({
        ok: false,
        provider: picked,
        detectedProvider,
        models: [],
        suggested: null,
        note: 'This key looks like it is for another provider, so it was not sent. Pick the provider shown, or check the key.',
      });
    }
    const chosen = picked ?? detectedProvider;
    if (!chosen) {
      return answer({ ok: false, provider: null, detectedProvider: null, models: [], suggested: null, note: 'The provider could not be told from this key. Pick the provider, and its models will load.' });
    }
    provider = chosen;
  }

  const list = await listModelsForKey(provider, apiKey);
  await recordAuditEvent(db, {
    tenantId: auth.session.tenantId,
    actorId: auth.session.userId,
    eventType: 'ai.workspace_key_models_listed',
    resourceType: 'tenant',
    resourceId: auth.session.tenantId,
    // Never the key, not even its last characters.
    metadata: { provider, ok: list.ok, count: list.ok ? list.models.length : 0, ...(keyId ? { keyId } : {}) },
  });
  if (!list.ok) {
    return answer({ ok: false, provider, detectedProvider, models: [], suggested: null, note: list.note, ...(savedModel ? { savedModel, savedModelListed: false } : {}) });
  }
  return answer({
    ok: true,
    provider,
    detectedProvider,
    models: list.models,
    suggested: suggestModel(provider, list.models),
    note: null,
    ...(savedModel ? { savedModel, savedModelListed: list.models.some((m) => m.id === savedModel) } : {}),
  });
}
