import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as modelsPost } from '@/app/api/ai/keys/models/route';
import { AI_KEY_PROVIDERS, AI_PROVIDER_PRESETS, BUILT_IN_MODELS, MODEL_NAME_PATTERN, detectProviderFromKey, suggestModel, type AiModelOption, type AiModelsAnswer } from '@/lib/ai/providers';
import { AR_CATALOGUE } from '@/lib/i18n/ar-catalogue';
import { friendlyListFailure, parseModelList } from '@/server/services/ai-models';
import { classifyNetworkError, networkFailureReason } from '@/server/services/ai-network';
import { friendlyFailure } from '@/server/services/ai-credentials';
import { createAiKey } from '@/server/services/ai-credentials';
import type { DatabaseAdapter } from '@/server/db/adapter';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const URL_MODELS = 'http://localhost:3000/api/ai/keys/models';
// Built at run time so the secret scan never sees a key-shaped string in the source.
const GEMINI_KEY = ['AI', 'za'].join('') + 'Fake0000Test1111Gemini2222Key3333x';
const OPENAI_KEY = ['s', 'k-proj-'].join('') + 'fake0000test1111openai';
const CLAUDE_KEY = ['s', 'k-ant-'].join('') + 'api03-fake0000test1111claude';
const ODD_KEY = ['not', 'a', 'known', 'provider', 'key', '0000'].join('-');

const realFetch = globalThis.fetch;
const post = (body: unknown, userId = 'usr_admin_a') => modelsPost(buildAuthedRequest({ url: URL_MODELS, method: 'POST', userId, tenantId: TENANT, body }));

const GEMINI_LIST = {
  models: [
    { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
    { name: 'models/gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite <b>', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-3.8-flash-tts', displayName: 'TTS', supportedGenerationMethods: ['generateContent'] },
  ],
};

interface Call {
  url: string;
  init: RequestInit;
}

function mockFetch(status: number, body: unknown): Call[] {
  const calls: Call[] = [];
  globalThis.fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  return calls;
}

describe('Finding the provider from a key', () => {
  it('reads each provider’s key prefix and gives up on anything else', () => {
    expect(detectProviderFromKey(GEMINI_KEY)).toBe('gemini');
    expect(detectProviderFromKey(OPENAI_KEY)).toBe('openai');
    expect(detectProviderFromKey(CLAUDE_KEY)).toBe('anthropic');
    expect(detectProviderFromKey(`  ${GEMINI_KEY} `)).toBe('gemini');
    expect(detectProviderFromKey(ODD_KEY)).toBeNull();
    expect(detectProviderFromKey('')).toBeNull();
  });
});

describe('Reading a provider’s model list', () => {
  it('keeps chat models only, newest first, marks models for older accounts and cleans display names', () => {
    const models = parseModelList('gemini', GEMINI_LIST);
    expect(models.map((m) => m.id)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash']);
    expect(models.find((m) => m.id === 'gemini-2.5-flash')!.olderAccountsOnly).toBe(true);
    expect(models.find((m) => m.id === 'gemini-3.5-flash-lite')!.label).toBe('Gemini 3.5 Flash-Lite b');
  });

  it('drops OpenAI models that cannot chat and ids that are not model names', () => {
    const models = parseModelList('openai', {
      data: [{ id: 'gpt-4.1-mini' }, { id: 'gpt-5' }, { id: 'text-embedding-3-small' }, { id: 'whisper-1' }, { id: 'gpt-image-1' }, { id: 'o3-pro' }, { id: 'gpt-4o<script>' }, { id: 42 }],
    });
    expect(models.map((m) => m.id)).toEqual(['gpt-5', 'gpt-4.1-mini']);
  });

  it('reads Anthropic’s list with its display names', () => {
    const models = parseModelList('anthropic', { data: [{ id: 'claude-sonnet-5-5', display_name: 'Claude Sonnet 5.5' }] });
    expect(models).toEqual([{ id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', olderAccountsOnly: false }]);
  });

  it('survives an unexpected answer', () => {
    expect(parseModelList('gemini', null)).toEqual([]);
    expect(parseModelList('openai', { data: 'nope' })).toEqual([]);
  });

  it('suggests the preset model, then a preferred family, and never a model for older accounts', () => {
    const gemini = parseModelList('gemini', GEMINI_LIST);
    expect(AI_PROVIDER_PRESETS.gemini.defaultModel).toBe('gemini-3.8-flash');
    expect(suggestModel('gemini', gemini)).toBe('gemini-3.8-flash');
    const withoutPreset = gemini.filter((m) => m.id !== 'gemini-3.8-flash');
    expect(suggestModel('gemini', withoutPreset)).toBe('gemini-3.5-flash-lite');
    const onlyOld: AiModelOption[] = [{ id: 'gemini-2.5-flash', label: 'x', olderAccountsOnly: true }];
    expect(suggestModel('gemini', onlyOld)).toBeNull();
    expect(suggestModel('openai', [])).toBeNull();
  });

  it('has Arabic for every list note', () => {
    const network = (['dns', 'certificate', 'refused', 'unknown'] as const).map((k) => networkFailureReason(k));
    for (const reason of ['HTTP 401', 'HTTP 400', 'HTTP 429', 'HTTP 503', 'timed out', 'could not be reached', 'other', ...network]) {
      for (const provider of ['openai', 'gemini'] as const) expect(AR_CATALOGUE[friendlyListFailure(provider, reason)], reason).toBeTruthy();
      expect(AR_CATALOGUE[friendlyFailure(`Model endpoint ${reason}`)], reason).toBeTruthy();
    }
  });

  it('offers a built-in list of current models for every provider, default first', () => {
    for (const provider of AI_KEY_PROVIDERS) {
      const list = BUILT_IN_MODELS[provider];
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list[0]!.id).toBe(AI_PROVIDER_PRESETS[provider].defaultModel);
      expect(new Set(list.map((m) => m.id)).size).toBe(list.length);
      for (const m of list) expect(MODEL_NAME_PATTERN.test(m.id), m.id).toBe(true);
    }
    expect(BUILT_IN_MODELS.openai.some((m) => m.id === 'gpt-4.1-mini')).toBe(false);
  });
});

describe('why a provider could not be reached', () => {
  const fetchFailed = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code }) });

  it('tells a missing address, a certificate check and a blocked connection apart', () => {
    expect(classifyNetworkError(fetchFailed('ENOTFOUND'))).toEqual({ kind: 'dns', code: 'ENOTFOUND' });
    expect(classifyNetworkError(fetchFailed('SELF_SIGNED_CERT_IN_CHAIN')).kind).toBe('certificate');
    expect(classifyNetworkError(fetchFailed('UNABLE_TO_GET_ISSUER_CERT_LOCALLY')).kind).toBe('certificate');
    expect(classifyNetworkError(fetchFailed('ECONNREFUSED')).kind).toBe('refused');
    expect(classifyNetworkError(fetchFailed('UND_ERR_CONNECT_TIMEOUT')).kind).toBe('refused');
    expect(classifyNetworkError(Object.assign(new Error('aborted'), { name: 'AbortError' })).kind).toBe('timeout');
    expect(classifyNetworkError(new TypeError('fetch failed')).kind).toBe('unknown');
    expect(friendlyListFailure('gemini', networkFailureReason('certificate'))).toMatch(/certificate/);
    expect(friendlyFailure(`Model endpoint ${networkFailureReason('dns')}`)).toMatch(/look up the provider/);
  });
});

describe('POST /api/ai/keys/models', () => {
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

  it('finds the provider from a typed key and lists its models, sending the key only in a header to that provider', async () => {
    const calls = mockFetch(200, GEMINI_LIST);
    const res = await post({ apiKey: GEMINI_KEY });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(GEMINI_KEY);
    const body = JSON.parse(text) as AiModelsAnswer;
    expect(body).toMatchObject({ ok: true, provider: 'gemini', detectedProvider: 'gemini', suggested: 'gemini-3.8-flash', note: null });
    expect(body.models.map((m) => m.id)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash']);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(AI_PROVIDER_PRESETS.gemini.modelsEndpoint);
    expect(calls[0]!.url).not.toContain(GEMINI_KEY);
    expect(calls[0]!.init.redirect).toBe('error');
    expect((calls[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe(GEMINI_KEY);
  });

  it('uses each provider’s own header', async () => {
    const calls = mockFetch(200, { data: [{ id: 'claude-sonnet-5-5' }] });
    const body = (await (await post({ apiKey: CLAUDE_KEY })).json()) as AiModelsAnswer;
    expect(body).toMatchObject({ ok: true, provider: 'anthropic', suggested: 'claude-sonnet-5-5' });
    expect(calls[0]!.url).toBe(AI_PROVIDER_PRESETS.anthropic.modelsEndpoint);
    expect(calls[0]!.init.headers).toMatchObject({ 'x-api-key': CLAUDE_KEY, 'anthropic-version': '2023-06-01' });
  });

  it('sends nothing when the key belongs to another provider than the one picked, or the provider cannot be told', async () => {
    const calls = mockFetch(200, GEMINI_LIST);
    const mismatch = (await (await post({ apiKey: GEMINI_KEY, provider: 'openai' })).json()) as AiModelsAnswer;
    expect(mismatch).toMatchObject({ ok: false, detectedProvider: 'gemini', note: expect.stringMatching(/another provider/) });
    const unknown = (await (await post({ apiKey: ODD_KEY })).json()) as AiModelsAnswer;
    expect(unknown).toMatchObject({ ok: false, provider: null, note: expect.stringMatching(/Pick the provider/) });
    expect(calls).toHaveLength(0);
    // Once picked, an unknown-looking key is tried with that provider.
    const picked = (await (await post({ apiKey: ODD_KEY, provider: 'gemini' })).json()) as AiModelsAnswer;
    expect(picked.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(AR_CATALOGUE[mismatch.note!]).toBeTruthy();
    expect(AR_CATALOGUE[unknown.note!]).toBeTruthy();
  });

  it('says when a saved key’s model is not in its list and suggests one it has', async () => {
    const made = await createAiKey(db, { tenantId: TENANT, userId: 'usr_admin_a', name: 'AI gemini', provider: 'gemini', model: 'gemini-neon', apiKey: GEMINI_KEY });
    expect(made.ok).toBe(true);
    const calls = mockFetch(200, GEMINI_LIST);
    const res = await post({ keyId: made.ok ? made.id : '' });
    const text = await res.text();
    expect(text).not.toContain(GEMINI_KEY);
    expect(JSON.parse(text)).toMatchObject({ ok: true, provider: 'gemini', savedModel: 'gemini-neon', savedModelListed: false, suggested: 'gemini-3.8-flash' });
    expect((calls[0]!.init.headers as Record<string, string>)['x-goog-api-key']).toBe(GEMINI_KEY);
    expect((await post({ keyId: 'aik_missing' })).status).toBe(404);
  });

  it('turns a refused key into a plain sentence and never passes on the provider’s text', async () => {
    mockFetch(400, { error: { message: 'API key not valid. secret-detail' } });
    const res = await post({ apiKey: GEMINI_KEY });
    const text = await res.text();
    expect(text).not.toContain('secret-detail');
    expect(JSON.parse(text)).toMatchObject({ ok: false, models: [], note: expect.stringMatching(/Google did not accept this key/) });
  });

  it('says what blocked the connection when the provider cannot be reached', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code: 'SELF_SIGNED_CERT_IN_CHAIN' }) });
    }) as unknown as typeof fetch;
    const answer = (await (await post({ apiKey: GEMINI_KEY })).json()) as AiModelsAnswer;
    expect(answer).toMatchObject({ ok: false, provider: 'gemini', models: [], note: expect.stringMatching(/certificate check/) });
    expect(AR_CATALOGUE[answer.note!]).toBeTruthy();
  });

  it('lists nothing when the server switches external AI off, and only admins may ask', async () => {
    const calls = mockFetch(200, GEMINI_LIST);
    process.env.AI_ALLOW_EXTERNAL_INFERENCE = 'false';
    const off = (await (await post({ apiKey: GEMINI_KEY })).json()) as AiModelsAnswer;
    expect(off).toMatchObject({ ok: false, note: expect.stringMatching(/switched off/) });
    expect(AR_CATALOGUE[off.note!]).toBeTruthy();
    expect(calls).toHaveLength(0);
    delete process.env.AI_ALLOW_EXTERNAL_INFERENCE;
    expect((await post({ apiKey: GEMINI_KEY }, 'usr_owner_a')).status).toBe(403);
    expect((await post({})).status).toBe(400);
  });
});
