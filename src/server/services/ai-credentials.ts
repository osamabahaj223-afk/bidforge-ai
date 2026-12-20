import type { DatabaseAdapter } from '../db/adapter';
import { getConfig } from '../config';
import { randomId } from '../security/crypto';
import { openTenantSecret, sealTenantSecret } from '../security/secret-box';
import { recordAuditEvent } from './audit';
import { callChatCompletion, resolveWorkspaceKeyTarget, type WorkspaceProviderKey } from './llm';
import { AI_PROVIDER_PRESETS, isAiKeyProvider, keyHint, type AiGateStatus, type AiKeyProvider, type AiKeyStatus } from '@/lib/ai/providers';

export type { AiGateStatus, AiKeyStatus };

/**
 * The workspace's own AI provider key.
 *
 * One key per workspace, managed by an admin on the AI dashboard. It is encrypted before it is
 * stored (secret-box.ts), decrypted only on the server just before a model call, and never returned
 * to a browser, written to a log or put in an audit event. Screens see the provider, the model and
 * the last four characters.
 */

interface CredentialRow {
  provider: string;
  model: string;
  key_ciphertext: string;
  key_hint: string;
  last_test_at: string | null;
  last_test_ok: unknown;
  last_test_note: string;
  updated_at: string;
  updated_by_name: string | null;
}

function isTrue(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 't';
}

async function loadRow(db: DatabaseAdapter, tenantId: string): Promise<CredentialRow | null> {
  return db.queryOne<CredentialRow>(
    `SELECT c.provider, c.model, c.key_ciphertext, c.key_hint, c.last_test_at, c.last_test_ok, c.last_test_note, c.updated_at,
       u.name AS updated_by_name
     FROM ai_provider_credentials c LEFT JOIN users u ON u.id = c.updated_by
     WHERE c.tenant_id = ?`,
    [tenantId]
  );
}

export async function getAiKeyStatus(db: DatabaseAdapter, tenantId: string, options: { isAdmin: boolean }): Promise<AiKeyStatus> {
  const row = await loadRow(db, tenantId);
  if (!row || !isAiKeyProvider(row.provider)) {
    return { saved: false, provider: null, providerLabel: null, model: null, keyHint: null, readable: true, updatedAt: null, updatedBy: null, lastTest: null };
  }
  return {
    saved: true,
    provider: row.provider,
    providerLabel: AI_PROVIDER_PRESETS[row.provider].label,
    model: row.model,
    keyHint: options.isAdmin ? row.key_hint : null,
    readable: openTenantSecret(row.key_ciphertext, tenantId) !== null,
    updatedAt: String(row.updated_at),
    updatedBy: row.updated_by_name,
    lastTest: row.last_test_at ? { at: String(row.last_test_at), ok: isTrue(row.last_test_ok), note: row.last_test_note } : null,
  };
}

/** The decrypted key for a model call. Server only; never return this from an API route. */
export async function loadWorkspaceKey(db: DatabaseAdapter, tenantId: string): Promise<WorkspaceProviderKey | null> {
  const row = await db.queryOne<{ provider: string; model: string; key_ciphertext: string }>(
    `SELECT provider, model, key_ciphertext FROM ai_provider_credentials WHERE tenant_id = ?`,
    [tenantId]
  );
  if (!row || !isAiKeyProvider(row.provider)) return null;
  const apiKey = openTenantSecret(row.key_ciphertext, tenantId);
  if (!apiKey) return null;
  return { provider: row.provider, model: row.model, apiKey };
}

export async function getAiGateStatus(db: DatabaseAdapter, tenantId: string): Promise<AiGateStatus> {
  const row = await db.queryOne<{ allow_external_inference: unknown; kill_switch: unknown }>(
    `SELECT allow_external_inference, kill_switch FROM provider_configs WHERE tenant_id = ?`,
    [tenantId]
  );
  const cfg = getConfig();
  return {
    serverAllowsExternal: cfg.aiAllowExternalInference,
    workspaceAllowsExternal: row ? isTrue(row.allow_external_inference) : cfg.aiAllowExternalInference,
    killSwitch: row ? isTrue(row.kill_switch) : false,
  };
}

export interface SaveKeyInput {
  tenantId: string;
  userId: string;
  provider: AiKeyProvider;
  model: string;
  /** A new key. Leave out to keep the saved key and change only the provider's model. */
  apiKey?: string;
  /** The workspace admin's consent to send tender text to the external provider. */
  allowExternal?: boolean;
}

export type SaveKeyResult = { ok: true } | { ok: false; status: number; error: string };

export async function saveWorkspaceKey(db: DatabaseAdapter, input: SaveKeyInput): Promise<SaveKeyResult> {
  const existing = await db.queryOne<{ id: string; provider: string }>(`SELECT id, provider FROM ai_provider_credentials WHERE tenant_id = ?`, [
    input.tenantId,
  ]);
  const now = new Date().toISOString();
  if (!input.apiKey) {
    if (!existing) return { ok: false, status: 400, error: 'Enter the API key.' };
    // A key belongs to one provider: switching provider needs the new provider's key.
    if (existing.provider !== input.provider) return { ok: false, status: 400, error: 'Enter the API key for the new provider.' };
    await db.execute(
      `UPDATE ai_provider_credentials SET model = ?, updated_by = ?, updated_at = ?, last_test_at = NULL, last_test_ok = NULL, last_test_note = ''
       WHERE tenant_id = ?`,
      [input.model, input.userId, now, input.tenantId]
    );
  } else {
    const sealed = sealTenantSecret(input.apiKey, input.tenantId);
    if (existing) {
      await db.execute(
        `UPDATE ai_provider_credentials SET provider = ?, model = ?, key_ciphertext = ?, key_hint = ?, updated_by = ?, updated_at = ?,
           last_test_at = NULL, last_test_ok = NULL, last_test_note = ''
         WHERE tenant_id = ?`,
        [input.provider, input.model, sealed, keyHint(input.apiKey), input.userId, now, input.tenantId]
      );
    } else {
      await db.execute(
        `INSERT INTO ai_provider_credentials (id, tenant_id, provider, model, key_ciphertext, key_hint, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [randomId('aik'), input.tenantId, input.provider, input.model, sealed, keyHint(input.apiKey), input.userId, input.userId, now, now]
      );
    }
  }
  if (typeof input.allowExternal === 'boolean') {
    await db.execute(`UPDATE provider_configs SET allow_external_inference = ?, updated_at = ? WHERE tenant_id = ?`, [
      input.allowExternal ? 1 : 0,
      now,
      input.tenantId,
    ]);
  }
  await recordAuditEvent(db, {
    tenantId: input.tenantId,
    actorId: input.userId,
    eventType: input.apiKey ? 'ai.workspace_key_saved' : 'ai.workspace_key_model_changed',
    resourceType: 'tenant',
    resourceId: input.tenantId,
    // Never the key, not even its last characters.
    metadata: { provider: input.provider, model: input.model, ...(typeof input.allowExternal === 'boolean' ? { allowExternal: input.allowExternal } : {}) },
  });
  return { ok: true };
}

export async function deleteWorkspaceKey(db: DatabaseAdapter, tenantId: string, userId: string): Promise<boolean> {
  const res = await db.execute(`DELETE FROM ai_provider_credentials WHERE tenant_id = ?`, [tenantId]);
  if (res.changes === 0) return false;
  await recordAuditEvent(db, {
    tenantId,
    actorId: userId,
    eventType: 'ai.workspace_key_deleted',
    resourceType: 'tenant',
    resourceId: tenantId,
    metadata: {},
  });
  return true;
}

export type TestKeyResult = { ok: boolean; note: string };

/**
 * Sends one short fixed prompt with the saved key. No tender or company text goes out. The server
 * flag must allow external calls; the workspace switch is not needed because nothing of the
 * workspace's is sent.
 */
export async function testWorkspaceKey(db: DatabaseAdapter, tenantId: string, userId: string): Promise<TestKeyResult | null> {
  const key = await loadWorkspaceKey(db, tenantId);
  const row = await db.queryOne<{ id: string }>(`SELECT id FROM ai_provider_credentials WHERE tenant_id = ?`, [tenantId]);
  if (!row) return null;
  let result: TestKeyResult;
  if (!key) {
    result = { ok: false, note: 'The saved key could not be read. Save the key again.' };
  } else {
    const target = resolveWorkspaceKeyTarget({
      providerType: 'openai_compatible',
      modelName: key.model,
      endpointUrl: null,
      allowExternalInference: true,
      maxTokensPerRun: 64,
      workspaceKey: key,
    });
    if (!target || target.kind === 'none') {
      result = { ok: false, note: 'This server does not allow external AI, so the key was not tried. The operator sets AI_ALLOW_EXTERNAL_INFERENCE=true.' };
    } else {
      const res = await callChatCompletion({
        target,
        maxTokens: 32,
        system: 'You are a connection check. Reply with the single word OK.',
        user: 'Connection check.',
      });
      // A reply cut at the token limit still proves the key and model work.
      result = res.ok || /cut off/.test(res.reason)
        ? { ok: true, note: 'Connected. The provider answered with this model.' }
        : { ok: false, note: friendlyFailure(res.reason) };
    }
  }
  await db.execute(`UPDATE ai_provider_credentials SET last_test_at = ?, last_test_ok = ?, last_test_note = ? WHERE tenant_id = ?`, [
    new Date().toISOString(),
    result.ok ? 1 : 0,
    result.note,
    tenantId,
  ]);
  await recordAuditEvent(db, {
    tenantId,
    actorId: userId,
    eventType: 'ai.workspace_key_tested',
    resourceType: 'tenant',
    resourceId: tenantId,
    metadata: { ok: result.ok },
  });
  return result;
}

/** Turns a transport reason into a sentence an admin can act on. Never echoes provider text. */
export function friendlyFailure(reason: string): string {
  if (/HTTP 401|HTTP 403/.test(reason)) return 'The provider refused the key. Check that it is correct and active.';
  if (/HTTP 404/.test(reason)) return 'The provider does not know this model name. Check the model.';
  if (/HTTP 400/.test(reason)) return 'The provider did not accept the request. Check the model name.';
  if (/HTTP 429/.test(reason)) return 'The provider says the key is over its rate or spending limit.';
  if (/HTTP 5\d\d/.test(reason)) return 'The provider had a server error. Try again later.';
  if (/timed out/.test(reason)) return 'The provider did not answer in time. Try again.';
  if (/could not be reached/.test(reason)) return 'The provider could not be reached from this server.';
  return 'The provider did not answer as expected. Check the model name and try again.';
}
