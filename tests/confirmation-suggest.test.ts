import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as suggest } from '@/app/api/bids/[id]/sections/[sectionId]/confirmations/suggest/route';
import { PUT as saveDetails } from '@/app/api/bids/[id]/sections/[sectionId]/confirmations/route';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const SECTION = 'sec_demo_delivery_methodology';
const url = `http://localhost:3000/api/bids/${BID}/sections/${SECTION}/confirmations/suggest`;
const params = { params: Promise.resolve({ id: BID, sectionId: SECTION }) };
const ask = (statement: string) =>
  suggest(buildAuthedRequest({ url, method: 'POST', userId: 'usr_owner_a', tenantId: TENANT, body: { statement } }), params);

describe('Suggest with AI for a confirmation', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    delete process.env.AI_PROVIDER;
    delete process.env.AI_ENDPOINT_URL;
    delete process.env.AI_MODEL;
    await ctx.cleanup();
  });

  it('without a model, builds the suggestion from the tender clause and cites it', async () => {
    const res = await ask('REQ-003 Complete Phase 1 Core Portal and Identity Integration within 12 weeks. Confirm technical approach.');
    expect(res.status).toBe(200);
    const out = await res.json();
    expect(out.generator).toBe('rules');
    expect(out.suggestion).toContain('REQ-003');
    expect(out.suggestion).toContain('[Source: sf_demo_01');
    expect(out.sources.map((s: { label: string }) => s.label)).toContain('REQ-003');
  });

  it('writes a draft with placeholders when nothing supports the statement, and says what is missing', async () => {
    const res = await ask('Underwater welding divers hold commercial diving licences for the harbour basin.');
    const out = await res.json();
    expect(out.draft).toBe(true);
    expect(out.generator).toBe('rules');
    expect(out.suggestion).toMatch(/\[ADD: [^\]]+\]/);
    // The draft cites nothing, so it never passes for sourced text.
    expect(out.suggestion).not.toMatch(/REQ-\d|\[Source:|\[ka_|\[Bid record\]/);
    expect(out.sources).toEqual([]);
    expect(out.missing.length).toBeGreaterThan(0);
    // No model is set up in the demo workspace, so the screen is told why and what to do.
    expect(typeof out.aiNote).toBe('string');
  });

  it('refuses to confirm details that still hold a draft placeholder, but saves them', async () => {
    const put = (confirm: boolean) =>
      saveDetails(
        buildAuthedRequest({
          url: url.replace(/\/suggest$/, ''),
          method: 'PUT',
          userId: 'usr_owner_a',
          tenantId: TENANT,
          body: { items: [{ statement: 'Delivery lead named.', details: 'Delivery lead: [ADD: name and role].', confirm }] },
        }),
        params
      );
    expect((await put(true)).status).toBe(422);
    expect((await put(false)).status).toBe(200);
  });

  it('with a model, drafts unsupported statements and falls back to the template when the draft invents a figure', async () => {
    process.env.AI_PROVIDER = 'local_openai_compatible';
    process.env.AI_ENDPOINT_URL = 'http://model-server:11434/v1/chat/completions';
    process.env.AI_MODEL = 'local-test-model';
    await ctx.db.execute(`UPDATE provider_configs SET provider_type = 'local_openai_compatible' WHERE tenant_id = ?`, [TENANT]);
    const reply = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }), { status: 200 });
    // First call: the grounded suggestion (nothing cited survives). Second: the draft.
    let draftText = 'Our diving team works under [ADD: the diving standard you follow], led by [ADD: name of the diving supervisor].';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        return reply(String(body.messages[0].content).includes('Nothing in the tender or the company library') ? draftText : 'Divers are certified.\nMISSING: the licences');
      })
    );
    const statement = 'Underwater welding divers hold commercial diving licences for the harbour basin.';
    let out = await (await ask(statement)).json();
    expect(out.draft).toBe(true);
    expect(out.generator).toBe('model');
    expect(out.suggestion).toContain('[ADD: name of the diving supervisor]');

    draftText = 'Our team of 14 certified divers has worked since 2009 on harbour projects for many clients in the region.';
    out = await (await ask(statement)).json();
    expect(out.draft).toBe(true);
    expect(out.generator).toBe('rules');
    expect(out.suggestion).not.toContain('14');
    expect(out.suggestion).toMatch(/\[ADD: /);
  });

  it('with a model, keeps only cited sentences and drops an invented name', async () => {
    process.env.AI_PROVIDER = 'local_openai_compatible';
    process.env.AI_ENDPOINT_URL = 'http://model-server:11434/v1/chat/completions';
    process.env.AI_MODEL = 'local-test-model';
    await ctx.db.execute(`UPDATE provider_configs SET provider_type = 'local_openai_compatible' WHERE tenant_id = ?`, [TENANT]);
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    'Phase 1 covers the core portal and identity integration within 12 weeks of kickoff (REQ-003). Eng. Omar Saleh leads it.\nMISSING: the name of the delivery lead; the plan document reference',
                },
                finish_reason: 'stop',
              },
            ],
          }),
          { status: 200 }
        )
    );
    vi.stubGlobal('fetch', fetchMock);
    const res = await ask('REQ-003 Complete Phase 1 Core Portal and Identity Integration within 12 weeks. Confirm technical approach.');
    const out = await res.json();
    expect(out.generator).toBe('model');
    expect(out.suggestion).toContain('(REQ-003)');
    expect(out.suggestion).not.toContain('Omar');
    expect(out.missing).toContain('the name of the delivery lead');
    expect(out.missing.some((m: string) => m.includes('left out'))).toBe(true);
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent.messages[1].content).toContain('<<<UNTRUSTED_DOCUMENT_DATA');
  });
});
