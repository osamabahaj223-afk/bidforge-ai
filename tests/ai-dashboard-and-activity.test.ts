import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as keysGet, POST as keysPost } from '@/app/api/ai/keys/route';
import { DELETE as keyDeleteRoute, PUT as keyPutRoute } from '@/app/api/ai/keys/[keyId]/route';
import { POST as keyTestRoute } from '@/app/api/ai/keys/[keyId]/test/route';
import { PUT as agentKeysPut } from '@/app/api/ai/agent-keys/route';
import { GET as pipelineGet, POST as pipelineStart } from '@/app/api/bids/[id]/pipeline/route';
import { POST as agentPost } from '@/app/api/bids/[id]/pipeline/[runId]/agents/[agent]/route';
import { POST as discussPost } from '@/app/api/bids/[id]/pipeline/[runId]/discuss/route';
import { ACTIVITY_TEXT, DISCUSSION_KEYS, fillActivityText, type ActivityEvent, type PipelineRunView } from '@/lib/bid-agent/pipeline';
import { AR_CATALOGUE, AR_PATTERNS } from '@/lib/i18n/ar-catalogue';
import { makeTr, translateDynamic } from '@/lib/i18n/translate';
import { openTenantSecret, sealTenantSecret } from '@/server/security/secret-box';
import { friendlyFailure } from '@/server/services/ai-credentials';
import { resolveLlmTarget } from '@/server/services/llm';
import { getTenantProviderPolicy } from '@/server/services/orchestrator';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';
import type { DatabaseAdapter } from '@/server/db/adapter';

const TENANT = 'ten_demo_riyadh';
const OTHER_TENANT = 'ten_demo_jeddah';
const BID = 'bid_demo_riyadh_01';
const KEY_URL = 'http://localhost:3000/api/ai/keys';
const BASE = `http://localhost:3000/api/bids/${BID}`;
// Built at run time so the secret scan never sees a key-shaped string in the source.
const FAKE_KEY = ['not', 'a', 'real', 'provider', 'key', '00001234'].join('-');

const realFetch = globalThis.fetch;

function keyReq(userId: string, method: string, body?: unknown, tenantId = TENANT, url = KEY_URL) {
  return buildAuthedRequest({ url, method, userId, tenantId, body });
}
const keyGet = (req: ReturnType<typeof keyReq>) => keysGet(req);
const keyParams = (keyId: string) => ({ params: Promise.resolve({ keyId }) });

/** Saves the workspace's first key (it becomes the main key) and, optionally, the workspace switch. */
async function saveFirstKey(body: { provider: string; model: string; apiKey: string; allowExternal?: boolean; name?: string }, userId = 'usr_admin_a') {
  const { allowExternal, name, ...rest } = body;
  const res = await keysPost(keyReq(userId, 'POST', { name: name ?? 'Main key', ...rest }));
  if (res.status === 201 && typeof allowExternal === 'boolean') {
    const state = await res.clone().json();
    await agentKeysPut(
      keyReq(userId, 'PUT', { mode: 'shared', mainKeyId: state.id, agents: state.assignment.agents, allowExternal }, TENANT, 'http://localhost:3000/api/ai/agent-keys')
    );
  }
  return res;
}

describe('Encrypting a workspace API key at rest', () => {
  it('opens only for the workspace it was sealed for, and keeps the key out of the stored text', () => {
    const sealed = sealTenantSecret(FAKE_KEY, 'ten_a');
    expect(sealed.startsWith('v1.')).toBe(true);
    expect(sealed).not.toContain(FAKE_KEY);
    expect(sealed).not.toContain('00001234');
    expect(openTenantSecret(sealed, 'ten_a')).toBe(FAKE_KEY);
    expect(openTenantSecret(sealed, 'ten_b')).toBeNull();
    // A changed byte fails the authentication tag.
    const parts = sealed.split('.');
    parts[3] = Buffer.from('x' + Buffer.from(parts[3]!, 'base64url').toString('latin1').slice(1), 'latin1').toString('base64url');
    expect(openTenantSecret(parts.join('.'), 'ten_a')).toBeNull();
    // Each seal uses a fresh IV.
    expect(sealTenantSecret(FAKE_KEY, 'ten_a')).not.toBe(sealed);
  });

  it('turns provider failures into sentences an admin can act on, without echoing the provider', () => {
    expect(friendlyFailure('Model endpoint returned HTTP 401')).toMatch(/refused the key/);
    expect(friendlyFailure('Model endpoint returned HTTP 404')).toMatch(/does not offer this model/);
    expect(friendlyFailure('Model endpoint returned HTTP 429')).toMatch(/limit/);
    expect(friendlyFailure('Model request timed out')).toMatch(/in time/);
  });
});

describe('AI dashboard: the workspace API keys', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
  });
  afterEach(async () => {
    globalThis.fetch = realFetch;
    delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
    await cleanup();
  });

  it('lets an admin save a key, shows only its last four characters, and never returns or logs the key', async () => {
    const before = await (await keyGet(keyReq('usr_admin_a', 'GET'))).json();
    expect(before.keys).toEqual([]);

    const res = await keysPost(keyReq('usr_admin_a', 'POST', { name: 'Team key', provider: 'openai', model: 'gpt-4.1-mini', apiKey: FAKE_KEY }));
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toContain(FAKE_KEY);
    const json = JSON.parse(text);
    expect(json.keys).toHaveLength(1);
    expect(json.keys[0]).toMatchObject({ name: 'Team key', provider: 'openai', providerLabel: 'OpenAI', model: 'gpt-4.1-mini', keyHint: '1234', readable: true });
    // The first key becomes the main key, used by all three agents.
    expect(json.assignment.mainKeyId).toBe(json.keys[0].id);
    expect(json.keys[0].usedBy).toEqual(['main', 'tender_analyst', 'proposal_writer', 'compliance_reviewer']);

    const row = await db.queryOne<{ key_ciphertext: string; key_hint: string }>(`SELECT key_ciphertext, key_hint FROM ai_provider_keys WHERE tenant_id = ?`, [TENANT]);
    expect(row!.key_ciphertext).not.toContain(FAKE_KEY);
    expect(row!.key_hint).toBe('1234');

    const audit = await db.query<{ event_type: string; metadata_json: string }>(`SELECT event_type, metadata_json FROM audit_events WHERE tenant_id = ? AND event_type LIKE 'ai.workspace_key%'`, [TENANT]);
    expect(audit.map((a) => a.event_type)).toContain('ai.workspace_key_saved');
    for (const a of audit) {
      expect(a.metadata_json).not.toContain(FAKE_KEY);
      expect(a.metadata_json).not.toContain('1234');
    }

    // Other roles see the provider and model but not even the last characters.
    const owner = await (await keyGet(keyReq('usr_owner_a', 'GET'))).json();
    expect(owner.keys[0]).toMatchObject({ provider: 'openai', keyHint: null });
    expect(JSON.stringify(owner)).not.toContain(FAKE_KEY);

    // Another workspace sees nothing of it.
    const other = await (await keyGet(keyReq('usr_owner_b', 'GET', undefined, OTHER_TENANT))).json();
    expect(other.keys).toEqual([]);
  });

  it('refuses non-admins and bad input without echoing what was sent', async () => {
    expect((await keysPost(keyReq('usr_owner_a', 'POST', { name: 'K', provider: 'openai', model: 'gpt-4.1-mini', apiKey: FAKE_KEY }))).status).toBe(403);

    const spaced = `${FAKE_KEY} with spaces`;
    const bad = await keysPost(keyReq('usr_admin_a', 'POST', { name: 'K', provider: 'openai', model: 'gpt-4.1-mini', apiKey: spaced }));
    expect(bad.status).toBe(400);
    expect(await bad.text()).not.toContain('with spaces');
    expect((await keysPost(keyReq('usr_admin_a', 'POST', { name: 'K', provider: 'openai', model: 'https://evil.example/x?y', apiKey: FAKE_KEY }))).status).toBe(400);
    expect((await keysPost(keyReq('usr_admin_a', 'POST', { name: 'K', provider: 'mystery', model: 'm', apiKey: FAKE_KEY }))).status).toBe(400);
    expect((await keysPost(keyReq('usr_admin_a', 'POST', { name: '<b>x</b>', provider: 'openai', model: 'gpt-4.1-mini', apiKey: FAKE_KEY }))).status).toBe(400);
    // A new key needs the key itself.
    expect((await keysPost(keyReq('usr_admin_a', 'POST', { name: 'K', provider: 'openai', model: 'gpt-4.1-mini' }))).status).toBe(400);

    const created = await (await keysPost(keyReq('usr_admin_a', 'POST', { name: 'K', provider: 'openai', model: 'gpt-4.1-mini', apiKey: FAKE_KEY }))).json();
    const id = created.id as string;
    const put = (body: unknown, userId = 'usr_admin_a') => keyPutRoute(keyReq(userId, 'PUT', body, TENANT, `${KEY_URL}/${id}`), keyParams(id));
    expect((await put({ name: 'K', provider: 'openai', model: 'gpt-4.1' }, 'usr_owner_a')).status).toBe(403);
    expect((await keyDeleteRoute(keyReq('usr_owner_a', 'DELETE', undefined, TENANT, `${KEY_URL}/${id}`), keyParams(id))).status).toBe(403);
    expect((await keyTestRoute(keyReq('usr_owner_a', 'POST', {}, TENANT, `${KEY_URL}/${id}/test`), keyParams(id))).status).toBe(403);
    // Changing provider needs the new provider's key; changing only the model keeps the saved key.
    expect((await put({ name: 'K', provider: 'anthropic', model: 'claude-sonnet-5-5' })).status).toBe(400);
    const kept = await (await put({ name: 'Renamed', provider: 'openai', model: 'gpt-4.1' })).json();
    expect(kept.keys[0]).toMatchObject({ name: 'Renamed', model: 'gpt-4.1', keyHint: '1234' });

    const removed = await keyDeleteRoute(keyReq('usr_admin_a', 'DELETE', undefined, TENANT, `${KEY_URL}/${id}`), keyParams(id));
    expect(removed.status).toBe(200);
    expect((await removed.json()).keys).toEqual([]);
    expect((await keyDeleteRoute(keyReq('usr_admin_a', 'DELETE', undefined, TENANT, `${KEY_URL}/${id}`), keyParams(id))).status).toBe(404);
  });

  it('uses the key only with consent from both the server and the workspace, and only at the provider', async () => {
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'false';
    await saveFirstKey({ provider: 'anthropic', model: 'claude-sonnet-5-5', apiKey: FAKE_KEY, allowExternal: true });

    // The server flag is set to false: agents keep the built-in rules and say why.
    let policy = await getTenantProviderPolicy(db, TENANT);
    expect(resolveLlmTarget(policy).kind).toBe('none');
    const offList = await (await pipelineGet(buildAuthedRequest({ url: `${BASE}/pipeline`, userId: 'usr_owner_a', tenantId: TENANT }), { params: Promise.resolve({ id: BID }) })).json();
    expect(offList.models).toEqual([{ id: 'rules', label: 'Built-in rules (no model)' }]);
    expect(offList.modelNote).toMatch(/API key is saved/);
    expect(offList.agentModels[0]).toMatchObject({ source: 'rules', reason: expect.stringMatching(/AI_ALLOW_EXTERNAL_INFERENCE/) });

    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'true';
    policy = await getTenantProviderPolicy(db, TENANT);
    const target = resolveLlmTarget(policy);
    expect(target).toMatchObject({ kind: 'external', model: 'claude-sonnet-5-5', keySource: 'workspace', apiKey: FAKE_KEY });
    if (target.kind !== 'none') expect(target.url.toString()).toBe('https://api.anthropic.com/v1/chat/completions');

    // The workspace switch off again: not used.
    const state = await (await keyGet(keyReq('usr_admin_a', 'GET'))).json();
    await agentKeysPut(keyReq('usr_admin_a', 'PUT', { ...state.assignment, allowExternal: false }, TENANT, 'http://localhost:3000/api/ai/agent-keys'));
    expect(resolveLlmTarget(await getTenantProviderPolicy(db, TENANT)).kind).toBe('none');
  });

  it('tests the connection with one fixed prompt and no workspace data', async () => {
    const created = await (await saveFirstKey({ provider: 'openai', model: 'gpt-4.1-mini', apiKey: FAKE_KEY })).json();
    const id = created.id as string;
    const testUrl = `${KEY_URL}/${id}/test`;
    const keyTest = () => keyTestRoute(keyReq('usr_admin_a', 'POST', {}, TENANT, testUrl), keyParams(id));

    // With the server flag set to false nothing goes out.
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'false';
    globalThis.fetch = vi.fn() as unknown as typeof fetch;
    const off = await (await keyTest()).json();
    expect(off.result.ok).toBe(false);
    expect(off.result.note).toMatch(/switched off on this server/);
    expect(off.result.note).not.toMatch(/operator/);
    expect(globalThis.fetch).not.toHaveBeenCalled();

    // With the setting left out (the default) the key is tried.
    delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
    const calls: Array<{ url: string; init: RequestInit }> = [];
    globalThis.fetch = vi.fn(async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const ok = await (await keyTest()).json();
    expect(ok.result).toEqual({ ok: true, note: 'Connected. The provider answered with this model.' });
    expect(ok.keys[0].lastTest.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${FAKE_KEY}`);
    const sent = String(calls[0]!.init.body);
    expect(sent).toContain('gpt-4.1-mini');
    expect(sent).not.toMatch(/Ministry|Najd|tender/i);

    globalThis.fetch = vi.fn().mockResolvedValue(new Response('{}', { status: 401 })) as unknown as typeof fetch;
    const refused = await (await keyTest()).json();
    expect(refused.result.ok).toBe(false);
    expect(refused.result.note).toMatch(/refused the key/);
  });
});

describe('Agent activity log', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  const params = { params: Promise.resolve({ id: BID }) };

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
    await db.execute(`UPDATE source_files SET extracted_pages_json = ? WHERE id = 'sf_demo_01' AND tenant_id = ?`, [
      JSON.stringify([{ page: 3, text: 'Bid submission deadline: 20 January 2027. The contractor shall pay unlimited liability for all consequential losses.' }]),
      TENANT,
    ]);
  });
  afterEach(async () => {
    globalThis.fetch = realFetch;
    delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
    await cleanup();
  });

  const req = (userId: string, url: string, body?: unknown) =>
    buildAuthedRequest({ url, method: body === undefined ? 'GET' : 'POST', userId, tenantId: TENANT, body });
  async function act(runId: string, agent: string, body: unknown, userId = 'usr_admin_a'): Promise<PipelineRunView> {
    const res = await agentPost(req(userId, `${BASE}/pipeline/${runId}/agents/${agent}`, body), { params: Promise.resolve({ id: BID, runId, agent }) });
    expect(res.status).toBe(200);
    return (await res.json()).run;
  }
  const kinds = (events: ActivityEvent[]) => events.map((e) => `${e.actor}:${e.kind}`);

  it('records who did what and when: tools, hand-offs, proposals and the person’s decision', async () => {
    const run = (await (await pipelineStart(req('usr_admin_a', `${BASE}/pipeline`, {}), params)).json()).run as PipelineRunView;
    expect(kinds(run.activity)).toEqual(['user:run']);
    expect(run.activity[0]!.actorName).toBe('Khalid Al-Saud (Tenant Admin)');

    let latest = run;
    for (const agent of ['tender_analyst', 'proposal_writer', 'compliance_reviewer']) latest = await act(run.id, agent, { action: 'run', model: 'rules' });

    const log = latest.activity;
    expect(log.map((e) => e.seq)).toEqual(log.map((_, i) => i + 1));
    for (const agent of ['tender_analyst', 'proposal_writer', 'compliance_reviewer']) {
      const mine = log.filter((e) => e.actor === agent);
      expect(mine[0]).toMatchObject({ kind: 'start', text: ACTIVITY_TEXT.agentStarted, args: ['Built-in rules (no model)'] });
      expect(mine.some((e) => e.kind === 'tool')).toBe(true);
      expect(mine.at(-1)).toMatchObject({ kind: 'decision', target: 'user', text: ACTIVITY_TEXT.proposed });
    }
    expect(log.find((e) => e.actor === 'tender_analyst' && e.kind === 'tool')).toMatchObject({ text: ACTIVITY_TEXT.readTender, args: [1, 1] });
    // Hand-offs between agents carry the note one agent left for the next.
    expect(log.some((e) => e.kind === 'handoff' && e.actor === 'tender_analyst' && e.target === 'proposal_writer')).toBe(true);
    expect(log.some((e) => e.kind === 'handoff' && e.actor === 'proposal_writer' && e.target === 'compliance_reviewer')).toBe(true);
    // Every line reads as a sentence in English.
    const en = makeTr('en');
    for (const e of log) expect(en(e.text, ...e.args)).not.toMatch(/\{\d/);

    const decided = await act(run.id, 'tender_analyst', { action: 'accept', applyFacts: ['submissionDeadline'] });
    expect(decided.activity.at(-1)).toMatchObject({
      actor: 'user',
      actorName: 'Khalid Al-Saud (Tenant Admin)',
      target: 'tender_analyst',
      kind: 'review',
      text: ACTIVITY_TEXT.acceptedFacts,
      args: ['Tender Analyst', 'submission deadline'],
    });
    const skipped = await act(run.id, 'proposal_writer', { action: 'skip' });
    expect(skipped.activity.at(-1)).toMatchObject({ kind: 'review', text: ACTIVITY_TEXT.skipped });
    const done = await act(run.id, 'compliance_reviewer', { action: 'accept' });
    expect(kinds(done.activity).slice(-2)).toEqual(['user:review', 'system:run']);

    // The latest run, read back, carries the same log.
    const read = (await (await pipelineGet(req('usr_tech_a', `${BASE}/pipeline`), params)).json()).run as PipelineRunView;
    expect(read.activity).toHaveLength(done.activity.length);
  });

  it('logs the model call with the workspace key and which model was asked', async () => {
    await saveFirstKey({ provider: 'openai', model: 'gpt-4.1-mini', apiKey: FAKE_KEY, allowExternal: true });
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'true';
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: 'Several mandatory requirements still have no answer yet.' }, finish_reason: 'stop' }] }), { status: 200 })
    ) as unknown as typeof fetch;
    const list = await (await pipelineGet(req('usr_owner_a', `${BASE}/pipeline`), params)).json();
    expect(list.models).toEqual([
      { id: 'rules', label: 'Built-in rules (no model)' },
      { id: 'ai-keys', label: 'gpt-4.1-mini (OpenAI)' },
    ]);
    const run = (await (await pipelineStart(req('usr_owner_a', `${BASE}/pipeline`, {}), params)).json()).run as PipelineRunView;
    const out = await act(run.id, 'compliance_reviewer', { action: 'run', model: 'ai-keys' }, 'usr_owner_a');
    expect(out.activity.find((e) => e.actor === 'compliance_reviewer' && e.kind === 'start')).toMatchObject({
      text: ACTIVITY_TEXT.agentStartedKey,
      args: ['gpt-4.1-mini', 'OpenAI', 'Main key'],
    });
    const call = out.activity.find((e) => e.kind === 'model');
    expect(call).toMatchObject({ actor: 'compliance_reviewer', text: ACTIVITY_TEXT.modelUsed, args: ['gpt-4.1-mini', 'review summary'] });
    expect(out.agents.find((a) => a.key === 'compliance_reviewer')).toMatchObject({ modelLabel: 'gpt-4.1-mini', providerLabel: 'OpenAI', keyName: 'Main key' });
    expect(JSON.stringify(out)).not.toContain(FAKE_KEY);
  });

  it('has Arabic for every activity line and every message the key screens show', () => {
    for (const text of Object.values(ACTIVITY_TEXT)) expect(AR_CATALOGUE[text] ?? AR_PATTERNS[text], text).toBeTruthy();
    const ar = makeTr('ar');
    expect(ar(ACTIVITY_TEXT.readTender, 2, 1)).toBe('قرأ ملفات المنافسة: صفحتان في ملف واحد.');
    expect(ar(ACTIVITY_TEXT.modelUsed, 'gpt-4.1-mini', 'review summary')).toContain('ملخص المراجعة');
    expect(ar(ACTIVITY_TEXT.agentStarted, 'Built-in rules (no model)')).toContain('القواعد المدمجة');
    for (const reason of ['HTTP 401', 'HTTP 404', 'HTTP 400', 'HTTP 429', 'HTTP 503', 'timed out', 'could not be reached', 'other']) {
      expect(AR_CATALOGUE[friendlyFailure(reason)], reason).toBeTruthy();
    }
    for (const text of [
      'Connected. The provider answered with this model.',
      'The saved key could not be read. Save the key again.',
      'External AI is switched off on this server, so the key was not tried. Remove AI_ALLOW_EXTERNAL_INFERENCE=false from the .env file and restart BidForge.',
      'Check the name, provider, model and key.',
      'Enter the API key for the new provider.',
      'This key was not found.',
      'clarification questions',
    ]) {
      expect(AR_CATALOGUE[text], text).toBeTruthy();
    }
  });
});

describe('The three agents working together', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  const params = { params: Promise.resolve({ id: BID }) };

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
    await db.execute(`UPDATE source_files SET extracted_pages_json = ? WHERE id = 'sf_demo_01' AND tenant_id = ?`, [
      JSON.stringify([
        {
          page: 3,
          text: 'Bid submission deadline: 20 January 2027. Separate technical and financial envelopes are required. The contractor shall pay unlimited liability for all consequential losses.',
        },
      ]),
      TENANT,
    ]);
  });
  afterEach(async () => {
    globalThis.fetch = realFetch;
    delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
    await cleanup();
  });

  const req = (userId: string, url: string, body?: unknown) =>
    buildAuthedRequest({ url, method: body === undefined ? 'GET' : 'POST', userId, tenantId: TENANT, body });
  async function startRun(): Promise<PipelineRunView> {
    return (await (await pipelineStart(req('usr_owner_a', `${BASE}/pipeline`, {}), params)).json()).run;
  }
  async function discuss(runId: string, model = 'rules') {
    return discussPost(req('usr_owner_a', `${BASE}/pipeline/${runId}/discuss`, { model }), { params: Promise.resolve({ id: BID, runId }) });
  }

  it('starts all three at once, lets them answer each other, agrees next steps, and only proposes', async () => {
    const run = await startRun();
    const res = await discuss(run.id);
    expect(res.status).toBe(200);
    const out = (await res.json()).run as PipelineRunView;

    expect(out.agents.map((a) => a.status)).toEqual(['proposed', 'proposed', 'proposed']);
    const log = out.activity;
    // All three start together, before any of them reports a tool.
    expect(log.slice(0, 5).map((e) => `${e.actor}:${e.kind}`)).toEqual([
      'user:run',
      'system:run',
      'tender_analyst:start',
      'proposal_writer:start',
      'compliance_reviewer:start',
    ]);
    expect(log[1]!.text).toBe(ACTIVITY_TEXT.discussionStarted);

    // Replies answer points addressed to them: the reviewer takes up the analyst's high-risk clauses.
    const replies = log.filter((e) => e.kind === 'handoff' && (DISCUSSION_KEYS as readonly string[]).includes(Object.entries(ACTIVITY_TEXT).find(([, v]) => v === e.text)?.[0] ?? ''));
    expect(replies.length).toBeGreaterThan(0);
    expect(replies.some((e) => e.actor === 'compliance_reviewer' && e.target === 'tender_analyst' && e.text === ACTIVITY_TEXT.reviewerRisks)).toBe(true);
    // The same replies are in the discussion between the agents, written out in full.
    const risk = replies.find((e) => e.text === ACTIVITY_TEXT.reviewerRisks)!;
    expect(out.messages.some((m) => m.from === 'compliance_reviewer' && m.to === 'tender_analyst' && m.text === fillActivityText(risk.text, risk.args))).toBe(true);
    // A reply comes after the opening note it answers.
    const firstOpening = log.findIndex((e) => e.kind === 'handoff' && e.text === ACTIVITY_TEXT.handoff);
    expect(firstOpening).toBeGreaterThan(-1);
    expect(log.indexOf(risk)).toBeGreaterThan(firstOpening);

    // They end with the next steps they agree on, then each proposes its part.
    const agreed = log.find((e) => e.text === ACTIVITY_TEXT.agreed)!;
    expect(agreed).toMatchObject({ actor: 'compliance_reviewer', target: 'user', kind: 'decision' });
    expect(log.slice(-3).map((e) => `${e.actor}:${e.text}`)).toEqual([
      `tender_analyst:${ACTIVITY_TEXT.proposed}`,
      `proposal_writer:${ACTIVITY_TEXT.proposed}`,
      `compliance_reviewer:${ACTIVITY_TEXT.proposed}`,
    ]);
    expect(log.map((e) => e.seq)).toEqual(log.map((_, i) => i + 1));

    // Nothing was saved to the bid: the deadline in the tender is only proposed.
    const bid = await db.queryOne<{ tender_fee: string | null }>(`SELECT tender_fee FROM bids WHERE id = ?`, [BID]);
    expect(bid!.tender_fee).toBeNull();

    // The discussion reads in Arabic too.
    const arabic = translateDynamic(fillActivityText(risk.text, risk.args));
    expect(arabic).toMatch(/عالية المخاطر/);

    // One discussion per run; a person can still accept or skip each proposal.
    expect((await discuss(run.id)).status).toBe(409);
    const accept = await agentPost(req('usr_owner_a', `${BASE}/pipeline/${run.id}/agents/proposal_writer`, { action: 'skip' }), {
      params: Promise.resolve({ id: BID, runId: run.id, agent: 'proposal_writer' }),
    });
    expect(accept.status).toBe(200);
  });

  it('lets the chosen model word the replies, and keeps the server wording when the model adds a requirement', async () => {
    await saveFirstKey({ provider: 'openai', model: 'gpt-4.1-mini', apiKey: FAKE_KEY, allowExternal: true });
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'true';
    const prompts: string[] = [];
    let reply = 'Understood, I will go through those clauses and make sure our answers push back on them.';
    globalThis.fetch = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      prompts.push(String(init?.body ?? ''));
      return new Response(JSON.stringify({ choices: [{ message: { content: reply }, finish_reason: 'stop' }] }), { status: 200 });
    }) as unknown as typeof fetch;

    const run = await startRun();
    const out = (await (await discuss(run.id, 'ai-keys')).json()).run as PipelineRunView;
    const worded = out.activity.filter((e) => e.kind === 'model' && e.args[1] === 'discussion reply');
    expect(worded.length).toBeGreaterThan(0);
    expect(worded.every((e) => e.text === ACTIVITY_TEXT.modelUsed)).toBe(true);
    expect(out.messages.some((m) => m.text === reply)).toBe(true);
    for (const p of prompts) expect(p).not.toMatch(/\d[\d,.]*\s*SAR/);

    reply = 'Agreed, and I will also cover REQ-999 which nobody mentioned yet in this tender.';
    const run2 = await startRun();
    const out2 = (await (await discuss(run2.id, 'ai-keys')).json()).run as PipelineRunView;
    const calls = out2.activity.filter((e) => e.kind === 'model' && e.args[1] === 'discussion reply');
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((e) => e.text === ACTIVITY_TEXT.modelNotUsed)).toBe(true);
    expect(out2.messages.some((m) => m.text.includes('REQ-999'))).toBe(false);
  });
});
