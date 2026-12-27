import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as keysGet, POST as keysPost } from '@/app/api/ai/keys/route';
import { DELETE as keyDelete } from '@/app/api/ai/keys/[keyId]/route';
import { PUT as agentKeysPut } from '@/app/api/ai/agent-keys/route';
import { GET as pipelineGet, POST as pipelineStart } from '@/app/api/bids/[id]/pipeline/route';
import { POST as discussPost } from '@/app/api/bids/[id]/pipeline/[runId]/discuss/route';
import { POST as agentPost } from '@/app/api/bids/[id]/pipeline/[runId]/agents/[agent]/route';
import { ACTIVITY_TEXT, type PipelineRunView } from '@/lib/bid-agent/pipeline';
import { AI_PROVIDER_PRESETS, MAX_AI_KEYS, type AgentModelInfo } from '@/lib/ai/providers';
import { AR_CATALOGUE } from '@/lib/i18n/ar-catalogue';
import { makeTr } from '@/lib/i18n/translate';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { createAiKey, saveAiKeyAssignment } from '@/server/services/ai-credentials';

const TENANT = 'ten_demo_riyadh';
const OTHER_TENANT = 'ten_demo_jeddah';
const BID = 'bid_demo_riyadh_01';
const KEYS_URL = 'http://localhost:3000/api/ai/keys';
const ASSIGN_URL = 'http://localhost:3000/api/ai/agent-keys';
const BASE = `http://localhost:3000/api/bids/${BID}`;
// Built at run time so the secret scan never sees a key-shaped string in the source.
const fakeKey = (tag: string) => ['not', 'a', 'real', 'provider', 'key', tag].join('-');
const KEY_A = fakeKey('openai0000aaaa');
const KEY_B = fakeKey('claude0000bbbb');
const KEY_C = fakeKey('gemini0000cccc');

const realFetch = globalThis.fetch;
const req = (userId: string, url: string, method = 'GET', body?: unknown, tenantId = TENANT) => buildAuthedRequest({ url, method, userId, tenantId, body });
const params = { params: Promise.resolve({ id: BID }) };

interface KeysState {
  id?: string;
  keys: Array<{ id: string; name: string; usedBy: string[]; keyHint: string | null }>;
  assignment: { mode: string; mainKeyId: string | null; agents: Record<string, string> };
  agents: AgentModelInfo[];
}

async function addKey(name: string, provider: string, model: string, apiKey: string, userId = 'usr_admin_a'): Promise<{ status: number; json: KeysState }> {
  const res = await keysPost(req(userId, KEYS_URL, 'POST', { name, provider, model, apiKey }));
  return { status: res.status, json: (await res.json()) as KeysState };
}

async function assign(body: unknown, userId = 'usr_admin_a', tenantId = TENANT) {
  return agentKeysPut(req(userId, ASSIGN_URL, 'PUT', body, tenantId));
}

async function state(userId = 'usr_admin_a', tenantId = TENANT): Promise<KeysState> {
  return (await (await keysGet(req(userId, KEYS_URL, 'GET', undefined, tenantId))).json()) as KeysState;
}

const byAgent = (agents: AgentModelInfo[]) => Object.fromEntries(agents.map((a) => [a.agent, a]));

describe('Several AI keys, and a key per agent', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  let a: string;
  let b: string;
  let c: string;

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
    await db.execute(`UPDATE source_files SET extracted_pages_json = ? WHERE id = 'sf_demo_01' AND tenant_id = ?`, [
      JSON.stringify([{ page: 3, text: 'Bid submission deadline: 20 January 2027. The contractor shall pay unlimited liability for all consequential losses.' }]),
      TENANT,
    ]);
    a = (await addKey('Analyst key', 'openai', 'gpt-4.1-mini', KEY_A)).json.id!;
    b = (await addKey('Main Claude key', 'anthropic', 'claude-sonnet-5-5', KEY_B)).json.id!;
    c = (await addKey('Reviewer key', 'gemini', 'gemini-2.5-flash', KEY_C)).json.id!;
  });
  afterEach(async () => {
    globalThis.fetch = realFetch;
    delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
    await cleanup();
  });

  it('keeps several named keys, shows only their last four characters, and makes the first one the main key', async () => {
    const s = await state();
    expect(s.keys.map((k) => k.name)).toEqual(['Analyst key', 'Main Claude key', 'Reviewer key']);
    expect(s.keys.map((k) => k.keyHint)).toEqual(['aaaa', 'bbbb', 'cccc']);
    expect(s.assignment).toMatchObject({ mode: 'shared', mainKeyId: a });
    const text = JSON.stringify(s);
    for (const k of [KEY_A, KEY_B, KEY_C]) expect(text).not.toContain(k);
    // Not an admin: names and models, no hints.
    const owner = await state('usr_owner_a');
    expect(owner.keys.every((k) => k.keyHint === null)).toBe(true);
    // Another workspace sees none of them.
    expect((await state('usr_owner_b', OTHER_TENANT)).keys).toEqual([]);
  });

  it('refuses a duplicate name and more than the allowed number of keys', async () => {
    expect((await addKey('analyst KEY', 'openai', 'gpt-4.1', fakeKey('dup00000dddd'))).status).toBe(409);
    // Filled through the service: the route allows only ten saves a minute.
    for (let i = 3; i < MAX_AI_KEYS; i++) {
      const made = await createAiKey(db, { tenantId: TENANT, userId: 'usr_admin_a', name: `Spare ${i}`, provider: 'openai', model: 'gpt-4.1', apiKey: fakeKey(`spare000${i}`.padEnd(12, '0')) });
      expect(made.ok).toBe(true);
    }
    const over = await createAiKey(db, { tenantId: TENANT, userId: 'usr_admin_a', name: 'One too many', provider: 'openai', model: 'gpt-4.1', apiKey: fakeKey('over00000eee') });
    expect(over).toMatchObject({ ok: false, status: 409, error: expect.stringMatching(/most keys allowed/) });
    expect((await state()).keys).toHaveLength(MAX_AI_KEYS);
  });

  it('gives each agent its own key and model, and each agent calls only its own provider with its own key', async () => {
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'false';
    const res = await assign({
      mode: 'per_agent',
      mainKeyId: b,
      agents: { tender_analyst: a, proposal_writer: 'rules', compliance_reviewer: c },
      allowExternal: true,
    });
    expect(res.status).toBe(200);
    const saved = (await res.json()) as KeysState;
    expect(saved.keys.find((k) => k.id === a)!.usedBy).toEqual(['tender_analyst']);
    expect(saved.keys.find((k) => k.id === b)!.usedBy).toEqual(['main']);
    expect(saved.keys.find((k) => k.id === c)!.usedBy).toEqual(['compliance_reviewer']);

    // The server flag is set to false: every agent says why it uses the built-in rules.
    expect(saved.agents.every((i) => i.source === 'rules')).toBe(true);
    expect(byAgent(saved.agents).proposal_writer!.reason).toBe('Set to the built-in rules on the AI dashboard.');

    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'true';
    const list = await (await pipelineGet(req('usr_owner_a', `${BASE}/pipeline`), params)).json();
    expect(list.models).toEqual([
      { id: 'rules', label: 'Built-in rules (no model)' },
      { id: 'ai-keys', label: 'Each agent’s own key and model' },
    ]);
    expect(list.modelNote).toMatch(/Some agents use the built-in rules/);
    const models = byAgent(list.agentModels);
    expect(models.tender_analyst).toMatchObject({ source: 'workspace', providerLabel: 'OpenAI', model: 'gpt-4.1-mini', keyName: 'Analyst key' });
    expect(models.proposal_writer).toMatchObject({ source: 'rules' });
    expect(models.compliance_reviewer).toMatchObject({ source: 'workspace', providerLabel: 'Google Gemini', model: 'gemini-2.5-flash', keyName: 'Reviewer key' });

    const calls: Array<{ url: string; auth: string; body: string }> = [];
    globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), auth: (init?.headers as Record<string, string>).Authorization ?? '', body: String(init?.body ?? '') });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Understood, I will look at those points before we answer.' }, finish_reason: 'stop' }] }), {
        status: 200,
      });
    }) as unknown as typeof fetch;

    const run = (await (await pipelineStart(req('usr_owner_a', `${BASE}/pipeline`, 'POST', {}), params)).json()).run as PipelineRunView;
    const out = (await (
      await discussPost(req('usr_owner_a', `${BASE}/pipeline/${run.id}/discuss`, 'POST', { model: 'ai-keys' }), { params: Promise.resolve({ id: BID, runId: run.id }) })
    ).json()).run as PipelineRunView;

    // The activity box says which model, provider and key each agent started with.
    const starts = Object.fromEntries(out.activity.filter((e) => e.kind === 'start').map((e) => [e.actor, e]));
    expect(starts.tender_analyst).toMatchObject({ text: ACTIVITY_TEXT.agentStartedKey, args: ['gpt-4.1-mini', 'OpenAI', 'Analyst key'] });
    expect(starts.proposal_writer).toMatchObject({ text: ACTIVITY_TEXT.agentStarted, args: ['Built-in rules (no model)'] });
    expect(starts.compliance_reviewer).toMatchObject({ text: ACTIVITY_TEXT.agentStartedKey, args: ['gemini-2.5-flash', 'Google Gemini', 'Reviewer key'] });

    // So do the agents of the run.
    const agents = Object.fromEntries(out.agents.map((x) => [x.key, x]));
    expect(agents.tender_analyst).toMatchObject({ modelLabel: 'gpt-4.1-mini', providerLabel: 'OpenAI', keyName: 'Analyst key' });
    expect(agents.proposal_writer).toMatchObject({ model: 'rules', providerLabel: null, keyName: null });
    expect(agents.compliance_reviewer).toMatchObject({ modelLabel: 'gemini-2.5-flash', providerLabel: 'Google Gemini', keyName: 'Reviewer key' });

    // Every model call went to the agent's own provider with that provider's key; the main key was not used.
    expect(calls.length).toBeGreaterThan(0);
    const pairs: Record<string, string> = {
      [AI_PROVIDER_PRESETS.openai.endpoint]: `Bearer ${KEY_A}`,
      [AI_PROVIDER_PRESETS.gemini.endpoint]: `Bearer ${KEY_C}`,
    };
    for (const call of calls) expect(pairs[call.url], call.url).toBe(call.auth);
    expect(calls.some((x) => x.url === AI_PROVIDER_PRESETS.gemini.endpoint)).toBe(true);
    expect(calls.some((x) => x.auth.includes(KEY_B))).toBe(false);
    expect(calls.every((x) => x.body.includes(x.url === AI_PROVIDER_PRESETS.gemini.endpoint ? 'gemini-2.5-flash' : 'gpt-4.1-mini'))).toBe(true);
    // Each model call in the log names the model of the agent that made it.
    for (const e of out.activity.filter((x) => x.kind === 'model')) {
      expect(e.args[0]).toBe(e.actor === 'compliance_reviewer' ? 'gemini-2.5-flash' : 'gpt-4.1-mini');
    }
    expect(JSON.stringify(out)).not.toMatch(/not-a-real-provider-key/);
  });

  it('runs one agent alone with its own model', async () => {
    await assign({ mode: 'per_agent', mainKeyId: b, agents: { tender_analyst: 'main', proposal_writer: 'main', compliance_reviewer: c }, allowExternal: true });
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'true';
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'Several mandatory requirements still have no answer yet.' }, finish_reason: 'stop' }] }), { status: 200 })
    ) as unknown as typeof fetch;
    const run = (await (await pipelineStart(req('usr_owner_a', `${BASE}/pipeline`, 'POST', {}), params)).json()).run as PipelineRunView;
    const res = await agentPost(req('usr_owner_a', `${BASE}/pipeline/${run.id}/agents/compliance_reviewer`, 'POST', { action: 'run', model: 'ai-keys' }), {
      params: Promise.resolve({ id: BID, runId: run.id, agent: 'compliance_reviewer' }),
    });
    const out = (await res.json()).run as PipelineRunView;
    expect(out.activity.find((e) => e.kind === 'model')).toMatchObject({ actor: 'compliance_reviewer', args: ['gemini-2.5-flash', 'review summary'] });
    const fetchMock = globalThis.fetch as unknown as { mock: { calls: Array<[string]> } };
    expect(fetchMock.mock.calls.every(([url]) => url === AI_PROVIDER_PRESETS.gemini.endpoint)).toBe(true);
  });

  it('uses one key for all three agents in shared mode, and follows a change of main key', async () => {
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'true';
    await assign({ mode: 'shared', mainKeyId: b, agents: { tender_analyst: a, proposal_writer: 'rules', compliance_reviewer: c }, allowExternal: true });
    let s = await state();
    // In shared mode the per-agent choices are kept but not used.
    expect(s.agents.every((i) => i.keyName === 'Main Claude key' && i.model === 'claude-sonnet-5-5')).toBe(true);
    expect(s.keys.find((k) => k.id === b)!.usedBy).toEqual(['main', 'tender_analyst', 'proposal_writer', 'compliance_reviewer']);
    const list = await (await pipelineGet(req('usr_owner_a', `${BASE}/pipeline`), params)).json();
    expect(list.models[1]).toEqual({ id: 'ai-keys', label: 'claude-sonnet-5-5 (Anthropic Claude)' });
    expect(list.modelNote).toBeNull();

    await assign({ mode: 'shared', mainKeyId: c, agents: s.assignment.agents });
    s = await state();
    expect(s.agents.every((i) => i.keyName === 'Reviewer key' && i.providerLabel === 'Google Gemini')).toBe(true);
  });

  it('sends agents back to the main key when their key is removed, and to the built-in rules when the main key is removed', async () => {
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'true';
    await assign({ mode: 'per_agent', mainKeyId: b, agents: { tender_analyst: a, proposal_writer: 'main', compliance_reviewer: c }, allowExternal: true });

    let res = await keyDelete(req('usr_admin_a', `${KEYS_URL}/${c}`, 'DELETE'), { params: Promise.resolve({ keyId: c }) });
    let s = (await res.json()) as KeysState;
    expect(s.assignment.agents.compliance_reviewer).toBe('main');
    expect(byAgent(s.agents).compliance_reviewer).toMatchObject({ keyName: 'Main Claude key' });

    res = await keyDelete(req('usr_admin_a', `${KEYS_URL}/${b}`, 'DELETE'), { params: Promise.resolve({ keyId: b }) });
    s = (await res.json()) as KeysState;
    expect(s.assignment.mainKeyId).toBeNull();
    const now = byAgent(s.agents);
    expect(now.tender_analyst).toMatchObject({ keyName: 'Analyst key' });
    expect(now.proposal_writer).toMatchObject({ source: 'rules', reason: 'No AI key is set for this agent.' });
    expect(now.compliance_reviewer).toMatchObject({ source: 'rules', reason: 'No AI key is set for this agent.' });
  });

  it('refuses non-admins and keys that are not this workspace’s', async () => {
    const good = { mode: 'per_agent', mainKeyId: a, agents: { tender_analyst: a, proposal_writer: b, compliance_reviewer: c } };
    expect((await assign(good, 'usr_owner_a')).status).toBe(403);
    expect((await assign({ ...good, mainKeyId: 'aik_not_ours' })).status).toBe(400);
    expect((await assign({ ...good, agents: { ...good.agents, proposal_writer: 'aik_not_ours' } })).status).toBe(400);
    expect((await assign({ ...good, mode: 'everyone' })).status).toBe(400);
    // Another workspace cannot point its agents at this workspace's key.
    const cross = await saveAiKeyAssignment(db, {
      tenantId: OTHER_TENANT,
      userId: 'usr_owner_b',
      mode: 'per_agent',
      mainKeyId: null,
      agents: { tender_analyst: a, proposal_writer: 'main', compliance_reviewer: 'main' },
    });
    expect(cross).toEqual({ ok: false, status: 400, error: 'Choose a saved key.' });
    expect((await assign(good)).status).toBe(200);
  });

  it('says so when an agent’s key can no longer be read', async () => {
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'true';
    await assign({ mode: 'per_agent', mainKeyId: b, agents: { tender_analyst: a, proposal_writer: 'main', compliance_reviewer: 'main' }, allowExternal: true });
    await db.execute(`UPDATE ai_provider_keys SET key_ciphertext = 'v1.broken.value.here' WHERE id = ? AND tenant_id = ?`, [a, TENANT]);
    const s = await state();
    expect(byAgent(s.agents).tender_analyst).toMatchObject({ source: 'rules', reason: expect.stringMatching(/can no longer be read/) });
    expect(byAgent(s.agents).proposal_writer).toMatchObject({ source: 'workspace', keyName: 'Main Claude key' });
  });
});

describe('Arabic for the per-agent key texts', () => {
  it('has Arabic for every sentence the server writes about keys and agents', () => {
    for (const text of [
      'Each agent’s own key and model',
      'Some agents use the built-in rules. The AI dashboard shows why.',
      'AI is switched off for this workspace (kill switch).',
      'Set to the built-in rules on the AI dashboard.',
      'Its key can no longer be read on this server. An admin enters the key again.',
      'External AI is switched off on this server. Remove AI_ALLOW_EXTERNAL_INFERENCE=false from the .env file and restart BidForge.',
      'External AI is not allowed for this workspace yet. An admin ticks the box on the AI dashboard.',
      'The provider is blocked by this server’s network rules.',
      'The key cannot be used with the current settings.',
      'No AI key is set for this agent.',
      'Your server',
      'This deployment’s provider',
      'This workspace already has the most keys allowed. Remove one first.',
      'Another key already has this name. Choose another name.',
      'Choose a saved key.',
      'Check the key for each agent.',
      ACTIVITY_TEXT.agentStartedKey,
      ACTIVITY_TEXT.agentStartedModel,
    ]) {
      expect(AR_CATALOGUE[text], text).toBeTruthy();
    }
    const ar = makeTr('ar');
    expect(ar(ACTIVITY_TEXT.agentStartedKey, 'gpt-4.1-mini', 'OpenAI', 'Writer key')).toBe('بدأ العمل بالنموذج gpt-4.1-mini من OpenAI، باستخدام المفتاح «Writer key».');
    expect(ar(ACTIVITY_TEXT.agentStartedModel, 'llama3', 'Your server')).toBe('بدأ العمل بالنموذج llama3 من خادمك.');
  });
});

describe('Migration 0017', () => {
  it('moves the one saved key over as the main key and keeps it readable', () => {
    const dir = path.resolve(__dirname, '../migrations/sqlite');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    const db = new DatabaseSync(':memory:');
    for (const f of files.filter((x) => x < '0017')) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
    db.exec(`INSERT INTO tenants (id, name, slug, created_at) VALUES ('ten_m', 'Migrated Co', 'migrated-co', '2026-12-20T00:00:00Z')`);
    db.prepare(
      `INSERT INTO ai_provider_credentials (id, tenant_id, provider, model, key_ciphertext, key_hint) VALUES ('aik_old', 'ten_m', 'anthropic', 'claude-sonnet-5-5', 'v1.sealed.value.x', 'wxyz')`
    ).run();
    db.exec(fs.readFileSync(path.join(dir, files.find((x) => x.startsWith('0017'))!), 'utf8'));

    expect(db.prepare(`SELECT id, name, provider, model, key_ciphertext, key_hint FROM ai_provider_keys`).all()).toEqual([
      { id: 'aik_old', name: 'Anthropic Claude key', provider: 'anthropic', model: 'claude-sonnet-5-5', key_ciphertext: 'v1.sealed.value.x', key_hint: 'wxyz' },
    ]);
    expect(db.prepare(`SELECT tenant_id, mode, main_key_id FROM ai_key_settings`).all()).toEqual([{ tenant_id: 'ten_m', mode: 'shared', main_key_id: 'aik_old' }]);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'ai_provider_credentials'`).all()).toEqual([]);
    const cols = (db.prepare(`PRAGMA table_info(bid_pipeline_agents)`).all() as Array<{ name: string }>).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['model_provider', 'model_key_name']));
    db.close();
  });
});
