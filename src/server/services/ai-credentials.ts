import type { DatabaseAdapter } from '../db/adapter';
import { getConfig } from '../config';
import { randomId } from '../security/crypto';
import { openTenantSecret, sealTenantSecret } from '../security/secret-box';
import { recordAuditEvent } from './audit';
import { friendlyNetworkNote } from './ai-network';
import { confirmExternalAiNotice, getPrivacySettings, refuseExternalAiIfKsaOnly } from './data-protection';
import { callChatCompletion, resolveWorkspaceKeyTarget, type WorkspaceProviderKey } from './llm';
import {
  AGENT_CHOICE_MAIN,
  AGENT_CHOICE_RULES,
  AI_AGENT_KEYS,
  AI_PROVIDER_PRESETS,
  MAX_AI_KEYS,
  isAiKeyProvider,
  keyHint,
  type AiAgentKey,
  type AiGateStatus,
  type AiKeyAssignment,
  type AiKeyMode,
  type AiKeyProvider,
  type AiKeyView,
} from '@/lib/ai/providers';

export type { AiGateStatus, AiKeyAssignment, AiKeyView };

/**
 * The workspace's own AI provider keys.
 *
 * A workspace admin saves up to MAX_AI_KEYS keys on the AI dashboard, each with a name, a provider
 * and a model, and chooses which key the three agents use: one main key for all of them, or a key per
 * agent. Every key is encrypted before it is stored (secret-box.ts), decrypted only on the server
 * just before a model call, and never returned to a browser, written to a log or put in an audit
 * event. Screens see the name, the provider, the model and the last four characters (admins only).
 */

interface KeyRow {
  id: string;
  name: string;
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

/** A decrypted key with its id and name. Server only; never return this from an API route. */
export interface NamedProviderKey extends WorkspaceProviderKey {
  id: string;
  name: string;
}

function isTrue(v: unknown): boolean {
  return v === true || v === 1 || v === '1' || v === 't';
}

async function loadRows(db: DatabaseAdapter, tenantId: string): Promise<KeyRow[]> {
  return db.query<KeyRow>(
    `SELECT k.id, k.name, k.provider, k.model, k.key_ciphertext, k.key_hint, k.last_test_at, k.last_test_ok, k.last_test_note, k.updated_at,
       u.name AS updated_by_name
     FROM ai_provider_keys k LEFT JOIN users u ON u.id = k.updated_by
     WHERE k.tenant_id = ? ORDER BY k.created_at, k.id`,
    [tenantId]
  );
}

interface SettingsRow {
  mode: string;
  main_key_id: string | null;
}

async function loadSettings(db: DatabaseAdapter, tenantId: string): Promise<SettingsRow> {
  const row = await db.queryOne<SettingsRow>(`SELECT mode, main_key_id FROM ai_key_settings WHERE tenant_id = ?`, [tenantId]);
  return row ?? { mode: 'shared', main_key_id: null };
}

/** The saved key choices: the mode, the main key and each agent's choice ('main', 'rules' or a key id). */
export async function getAiKeyAssignment(db: DatabaseAdapter, tenantId: string): Promise<AiKeyAssignment> {
  const [settings, rows, keys] = await Promise.all([
    loadSettings(db, tenantId),
    db.query<{ agent_key: string; choice: string; key_id: string | null }>(`SELECT agent_key, choice, key_id FROM ai_agent_keys WHERE tenant_id = ?`, [tenantId]),
    db.query<{ id: string }>(`SELECT id FROM ai_provider_keys WHERE tenant_id = ?`, [tenantId]),
  ]);
  const ids = new Set(keys.map((k) => k.id));
  const agents = Object.fromEntries(AI_AGENT_KEYS.map((k) => [k, AGENT_CHOICE_MAIN])) as Record<AiAgentKey, string>;
  for (const r of rows) {
    if (!(AI_AGENT_KEYS as readonly string[]).includes(r.agent_key)) continue;
    const agent = r.agent_key as AiAgentKey;
    if (r.choice === 'rules') agents[agent] = AGENT_CHOICE_RULES;
    // A key that was removed falls back to the main key.
    else if (r.choice === 'key' && r.key_id && ids.has(r.key_id)) agents[agent] = r.key_id;
  }
  return {
    mode: settings.mode === 'per_agent' ? 'per_agent' : 'shared',
    mainKeyId: settings.main_key_id && ids.has(settings.main_key_id) ? settings.main_key_id : null,
    agents,
  };
}

/** Each agent's choice once the mode is applied: in shared mode every agent uses the main key. */
export function effectiveAgentChoices(assignment: AiKeyAssignment): Record<AiAgentKey, string> {
  if (assignment.mode === 'shared') return Object.fromEntries(AI_AGENT_KEYS.map((k) => [k, AGENT_CHOICE_MAIN])) as Record<AiAgentKey, string>;
  return assignment.agents;
}

export async function listAiKeys(db: DatabaseAdapter, tenantId: string, options: { isAdmin: boolean }): Promise<AiKeyView[]> {
  const [rows, assignment] = await Promise.all([loadRows(db, tenantId), getAiKeyAssignment(db, tenantId)]);
  const choices = effectiveAgentChoices(assignment);
  return rows
    .filter((row) => isAiKeyProvider(row.provider))
    .map((row) => {
      const provider = row.provider as AiKeyProvider;
      const usedBy: AiKeyView['usedBy'] = [];
      if (assignment.mainKeyId === row.id) usedBy.push('main');
      for (const agent of AI_AGENT_KEYS) {
        const c = choices[agent];
        if (c === row.id || (c === AGENT_CHOICE_MAIN && assignment.mainKeyId === row.id)) usedBy.push(agent);
      }
      return {
        id: row.id,
        name: row.name,
        provider,
        providerLabel: AI_PROVIDER_PRESETS[provider].label,
        model: row.model,
        keyHint: options.isAdmin ? row.key_hint : null,
        readable: openTenantSecret(row.key_ciphertext, tenantId) !== null,
        updatedAt: String(row.updated_at),
        updatedBy: row.updated_by_name,
        lastTest: row.last_test_at ? { at: String(row.last_test_at), ok: isTrue(row.last_test_ok), note: row.last_test_note } : null,
        usedBy,
      };
    });
}

/** One decrypted key. Null when it is not this workspace's, or can no longer be decrypted. */
export async function loadAiKey(db: DatabaseAdapter, tenantId: string, keyId: string): Promise<NamedProviderKey | null> {
  const row = await db.queryOne<{ id: string; name: string; provider: string; model: string; key_ciphertext: string }>(
    `SELECT id, name, provider, model, key_ciphertext FROM ai_provider_keys WHERE tenant_id = ? AND id = ?`,
    [tenantId, keyId]
  );
  if (!row || !isAiKeyProvider(row.provider)) return null;
  const apiKey = openTenantSecret(row.key_ciphertext, tenantId);
  if (!apiKey) return null;
  return { id: row.id, name: row.name, provider: row.provider, model: row.model, apiKey };
}

/** The decrypted main key for a model call. Server only; never return this from an API route. */
export async function loadWorkspaceKey(db: DatabaseAdapter, tenantId: string): Promise<NamedProviderKey | null> {
  const assignment = await getAiKeyAssignment(db, tenantId);
  return assignment.mainKeyId ? loadAiKey(db, tenantId, assignment.mainKeyId) : null;
}

/** What an agent's key choice comes to, with the key decrypted. Server only. */
export type AgentKeyChoice =
  | { kind: 'rules' }
  | { kind: 'main' }
  | { kind: 'key'; keyId: string; key: NamedProviderKey | null };

export async function loadAgentKeyChoices(db: DatabaseAdapter, tenantId: string): Promise<Record<AiAgentKey, AgentKeyChoice>> {
  const choices = effectiveAgentChoices(await getAiKeyAssignment(db, tenantId));
  const out = {} as Record<AiAgentKey, AgentKeyChoice>;
  for (const agent of AI_AGENT_KEYS) {
    const c = choices[agent];
    if (c === AGENT_CHOICE_RULES) out[agent] = { kind: 'rules' };
    else if (c === AGENT_CHOICE_MAIN) out[agent] = { kind: 'main' };
    else out[agent] = { kind: 'key', keyId: c, key: await loadAiKey(db, tenantId, c) };
  }
  return out;
}

export async function getAiGateStatus(db: DatabaseAdapter, tenantId: string): Promise<AiGateStatus> {
  const row = await db.queryOne<{ allow_external_inference: unknown; kill_switch: unknown }>(
    `SELECT allow_external_inference, kill_switch FROM provider_configs WHERE tenant_id = ?`,
    [tenantId]
  );
  const cfg = getConfig();
  const privacy = await getPrivacySettings(db, tenantId);
  return {
    serverAllowsExternal: cfg.aiAllowExternalInference,
    // External AI is the admin's opt-in, so a workspace without settings has it off.
    workspaceAllowsExternal: row ? isTrue(row.allow_external_inference) : false,
    killSwitch: row ? isTrue(row.kill_switch) : false,
    ksaOnly: privacy.dataLocation === 'ksa_only',
    noticeConfirmed: privacy.externalAi.current,
    noticeConfirmedAt: privacy.externalAi.confirmedAt,
  };
}

export type KeyResult = { ok: true; id: string } | { ok: false; status: number; error: string };

async function nameTaken(db: DatabaseAdapter, tenantId: string, name: string, exceptId: string | null): Promise<boolean> {
  const rows = await db.query<{ id: string; name: string }>(`SELECT id, name FROM ai_provider_keys WHERE tenant_id = ?`, [tenantId]);
  const wanted = name.trim().toLowerCase();
  return rows.some((r) => r.id !== exceptId && r.name.trim().toLowerCase() === wanted);
}

async function ensureSettingsRow(db: DatabaseAdapter, tenantId: string, userId: string, now: string): Promise<void> {
  const existing = await db.queryOne<{ tenant_id: string }>(`SELECT tenant_id FROM ai_key_settings WHERE tenant_id = ?`, [tenantId]);
  if (!existing) {
    await db.execute(`INSERT INTO ai_key_settings (tenant_id, mode, main_key_id, updated_by, updated_at) VALUES (?, 'shared', NULL, ?, ?)`, [
      tenantId,
      userId,
      now,
    ]);
  }
}

export interface CreateKeyInput {
  tenantId: string;
  userId: string;
  name: string;
  provider: AiKeyProvider;
  model: string;
  apiKey: string;
}

/** Saves a new key. The first key a workspace saves becomes its main key. */
export async function createAiKey(db: DatabaseAdapter, input: CreateKeyInput): Promise<KeyResult> {
  const count = await db.queryOne<{ count: number }>(`SELECT COUNT(*) AS count FROM ai_provider_keys WHERE tenant_id = ?`, [input.tenantId]);
  if (Number(count?.count ?? 0) >= MAX_AI_KEYS) return { ok: false, status: 409, error: 'This workspace already has the most keys allowed. Remove one first.' };
  const name = input.name.trim();
  if (await nameTaken(db, input.tenantId, name, null)) return { ok: false, status: 409, error: 'Another key already has this name. Choose another name.' };
  const now = new Date().toISOString();
  const id = randomId('aik');
  await db.execute(
    `INSERT INTO ai_provider_keys (id, tenant_id, name, provider, model, key_ciphertext, key_hint, created_by, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.tenantId, name, input.provider, input.model, sealTenantSecret(input.apiKey, input.tenantId), keyHint(input.apiKey), input.userId, input.userId, now, now]
  );
  await ensureSettingsRow(db, input.tenantId, input.userId, now);
  const assignment = await getAiKeyAssignment(db, input.tenantId);
  if (!assignment.mainKeyId) {
    await db.execute(`UPDATE ai_key_settings SET main_key_id = ?, updated_by = ?, updated_at = ? WHERE tenant_id = ?`, [id, input.userId, now, input.tenantId]);
  }
  await recordAuditEvent(db, {
    tenantId: input.tenantId,
    actorId: input.userId,
    eventType: 'ai.workspace_key_saved',
    resourceType: 'tenant',
    resourceId: input.tenantId,
    // Never the key, not even its last characters.
    metadata: { keyId: id, provider: input.provider, model: input.model },
  });
  return { ok: true, id };
}

export interface UpdateKeyInput {
  tenantId: string;
  userId: string;
  keyId: string;
  name: string;
  provider: AiKeyProvider;
  model: string;
  /** A new key. Leave out to keep the saved key and change only the name or model. */
  apiKey?: string;
}

export async function updateAiKey(db: DatabaseAdapter, input: UpdateKeyInput): Promise<KeyResult> {
  const existing = await db.queryOne<{ id: string; provider: string }>(`SELECT id, provider FROM ai_provider_keys WHERE tenant_id = ? AND id = ?`, [
    input.tenantId,
    input.keyId,
  ]);
  if (!existing) return { ok: false, status: 404, error: 'This key was not found.' };
  const name = input.name.trim();
  if (await nameTaken(db, input.tenantId, name, input.keyId)) return { ok: false, status: 409, error: 'Another key already has this name. Choose another name.' };
  const now = new Date().toISOString();
  if (!input.apiKey) {
    // A key belongs to one provider: switching provider needs the new provider's key.
    if (existing.provider !== input.provider) return { ok: false, status: 400, error: 'Enter the API key for the new provider.' };
    await db.execute(
      `UPDATE ai_provider_keys SET name = ?, model = ?, updated_by = ?, updated_at = ?, last_test_at = NULL, last_test_ok = NULL, last_test_note = ''
       WHERE tenant_id = ? AND id = ?`,
      [name, input.model, input.userId, now, input.tenantId, input.keyId]
    );
  } else {
    await db.execute(
      `UPDATE ai_provider_keys SET name = ?, provider = ?, model = ?, key_ciphertext = ?, key_hint = ?, updated_by = ?, updated_at = ?,
         last_test_at = NULL, last_test_ok = NULL, last_test_note = ''
       WHERE tenant_id = ? AND id = ?`,
      [name, input.provider, input.model, sealTenantSecret(input.apiKey, input.tenantId), keyHint(input.apiKey), input.userId, now, input.tenantId, input.keyId]
    );
  }
  await recordAuditEvent(db, {
    tenantId: input.tenantId,
    actorId: input.userId,
    eventType: input.apiKey ? 'ai.workspace_key_saved' : 'ai.workspace_key_model_changed',
    resourceType: 'tenant',
    resourceId: input.tenantId,
    metadata: { keyId: input.keyId, provider: input.provider, model: input.model },
  });
  return { ok: true, id: input.keyId };
}

/**
 * Removes a key. An agent that used it goes back to the main key; when it was the main key, there is
 * no main key until an admin picks one, so nothing is sent to another provider without a choice.
 */
export async function deleteAiKey(db: DatabaseAdapter, tenantId: string, userId: string, keyId: string): Promise<boolean> {
  const existing = await db.queryOne<{ id: string }>(`SELECT id FROM ai_provider_keys WHERE tenant_id = ? AND id = ?`, [tenantId, keyId]);
  if (!existing) return false;
  const now = new Date().toISOString();
  await db.execute(`UPDATE ai_agent_keys SET choice = 'main', key_id = NULL, updated_at = ? WHERE tenant_id = ? AND key_id = ?`, [now, tenantId, keyId]);
  await db.execute(`UPDATE ai_key_settings SET main_key_id = NULL, updated_by = ?, updated_at = ? WHERE tenant_id = ? AND main_key_id = ?`, [
    userId,
    now,
    tenantId,
    keyId,
  ]);
  await db.execute(`DELETE FROM ai_provider_keys WHERE tenant_id = ? AND id = ?`, [tenantId, keyId]);
  await recordAuditEvent(db, {
    tenantId,
    actorId: userId,
    eventType: 'ai.workspace_key_deleted',
    resourceType: 'tenant',
    resourceId: tenantId,
    metadata: { keyId },
  });
  return true;
}

export interface SaveAssignmentInput {
  tenantId: string;
  userId: string;
  mode: AiKeyMode;
  mainKeyId: string | null;
  agents: Record<AiAgentKey, string>;
  /** The workspace admin's consent to send tender text to the external providers. */
  allowExternal?: boolean;
}

export type AssignmentResult = { ok: true } | { ok: false; status: number; error: string };

export async function saveAiKeyAssignment(db: DatabaseAdapter, input: SaveAssignmentInput): Promise<AssignmentResult> {
  const keys = await db.query<{ id: string }>(`SELECT id FROM ai_provider_keys WHERE tenant_id = ?`, [input.tenantId]);
  const ids = new Set(keys.map((k) => k.id));
  if (input.mainKeyId !== null && !ids.has(input.mainKeyId)) return { ok: false, status: 400, error: 'Choose a saved key.' };
  for (const agent of AI_AGENT_KEYS) {
    const c = input.agents[agent];
    if (c !== AGENT_CHOICE_MAIN && c !== AGENT_CHOICE_RULES && !ids.has(c)) return { ok: false, status: 400, error: 'Choose a saved key.' };
  }
  if (input.allowExternal === true) {
    const refused = await refuseExternalAiIfKsaOnly(db, input.tenantId);
    if (refused) return { ok: false, status: 409, error: refused };
  }
  const now = new Date().toISOString();
  await ensureSettingsRow(db, input.tenantId, input.userId, now);
  await db.execute(`UPDATE ai_key_settings SET mode = ?, main_key_id = ?, updated_by = ?, updated_at = ? WHERE tenant_id = ?`, [
    input.mode,
    input.mainKeyId,
    input.userId,
    now,
    input.tenantId,
  ]);
  for (const agent of AI_AGENT_KEYS) {
    const c = input.agents[agent];
    const choice = c === AGENT_CHOICE_MAIN ? 'main' : c === AGENT_CHOICE_RULES ? 'rules' : 'key';
    const keyId = choice === 'key' ? c : null;
    const res = await db.execute(`UPDATE ai_agent_keys SET choice = ?, key_id = ?, updated_at = ? WHERE tenant_id = ? AND agent_key = ?`, [
      choice,
      keyId,
      now,
      input.tenantId,
      agent,
    ]);
    if (res.changes === 0) {
      await db.execute(`INSERT INTO ai_agent_keys (tenant_id, agent_key, choice, key_id, updated_at) VALUES (?, ?, ?, ?, ?)`, [
        input.tenantId,
        agent,
        choice,
        keyId,
        now,
      ]);
    }
  }
  if (typeof input.allowExternal === 'boolean') {
    await db.execute(`UPDATE provider_configs SET allow_external_inference = ?, updated_at = ? WHERE tenant_id = ?`, [
      input.allowExternal ? 1 : 0,
      now,
      input.tenantId,
    ]);
    // The box sits under the notice about sending data outside Saudi Arabia; saving it ticked confirms that notice.
    if (input.allowExternal) await confirmExternalAiNotice(db, input.tenantId, input.userId);
  }
  await recordAuditEvent(db, {
    tenantId: input.tenantId,
    actorId: input.userId,
    eventType: 'ai.agent_keys_assigned',
    resourceType: 'tenant',
    resourceId: input.tenantId,
    metadata: {
      mode: input.mode,
      mainKeyId: input.mainKeyId,
      agents: input.agents,
      ...(typeof input.allowExternal === 'boolean' ? { allowExternal: input.allowExternal } : {}),
    },
  });
  return { ok: true };
}

export type TestKeyResult = { ok: boolean; note: string };

/**
 * Sends one short fixed prompt with one saved key. No tender or company text goes out. The server
 * flag must allow external calls; the workspace switch is not needed because nothing of the
 * workspace's is sent.
 */
export async function testAiKey(db: DatabaseAdapter, tenantId: string, userId: string, keyId: string): Promise<TestKeyResult | null> {
  const row = await db.queryOne<{ id: string }>(`SELECT id FROM ai_provider_keys WHERE tenant_id = ? AND id = ?`, [tenantId, keyId]);
  if (!row) return null;
  const key = await loadAiKey(db, tenantId, keyId);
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
      result = { ok: false, note: 'External AI is switched off on this server, so the key was not tried. Remove AI_ALLOW_EXTERNAL_INFERENCE=false from the .env file and restart BidForge.' };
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
  await db.execute(`UPDATE ai_provider_keys SET last_test_at = ?, last_test_ok = ?, last_test_note = ? WHERE tenant_id = ? AND id = ?`, [
    new Date().toISOString(),
    result.ok ? 1 : 0,
    result.note,
    tenantId,
    keyId,
  ]);
  await recordAuditEvent(db, {
    tenantId,
    actorId: userId,
    eventType: 'ai.workspace_key_tested',
    resourceType: 'tenant',
    resourceId: tenantId,
    metadata: { keyId, ok: result.ok },
  });
  return result;
}

/** Turns a transport reason into a sentence an admin can act on. Never echoes provider text. */
export function friendlyFailure(reason: string): string {
  if (/HTTP 401|HTTP 403/.test(reason)) return 'The provider refused the key. Check that it is correct and active.';
  if (/HTTP 404/.test(reason)) return 'The provider does not offer this model to this key. Choose Change to pick one from the key’s list of models.';
  if (/HTTP 400/.test(reason)) return 'The provider did not accept the request. Check the model name.';
  if (/HTTP 429/.test(reason)) return 'The provider says the key is over its rate or spending limit.';
  if (/HTTP 5\d\d/.test(reason)) return 'The provider had a server error. Try again later.';
  return friendlyNetworkNote(reason) ?? 'The provider did not answer as expected. Check the model name and try again.';
}
