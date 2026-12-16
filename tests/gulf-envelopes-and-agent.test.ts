import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as envelopesGet, PATCH as envelopesPatch, PUT as envelopesPut } from '@/app/api/bids/[id]/envelopes/route';
import { GET as agentGet, POST as agentStart } from '@/app/api/bids/[id]/agent/route';
import { POST as agentDecide } from '@/app/api/bids/[id]/agent/[runId]/route';
import { GET as readinessGet, PUT as readinessPut } from '@/app/api/bids/[id]/submission-readiness/route';
import { PATCH as adminUsersPatch } from '@/app/api/admin/users/route';
import { POST as assistantPost } from '@/app/api/bids/[id]/assistant/route';
import {
  COUNTRIES,
  COUNTRY_CODES,
  GULF_DOCUMENTS,
  documentsForCountry,
  saudiEnvelopeFor,
} from '@/lib/gulf-tender/countries';
import { EMPTY_GULF_SETTINGS, evaluateEnvelopes, findGulfMentions, type EnvelopeContentFacts } from '@/lib/gulf-tender/envelopes';
import { acceptModelQuestions, detectTenderFacts, findClarificationCandidates } from '@/lib/bid-agent/steps';
import { inspectTechnicalPriceLeakage } from '@/server/services/leakage-guard';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';
import type { DatabaseAdapter } from '@/server/db/adapter';

const TODAY = '2026-12-14';
const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';

function content(overrides: Partial<EnvelopeContentFacts['technical']> = {}, estimate: EnvelopeContentFacts['commercial']['estimate'] = null): EnvelopeContentFacts {
  return {
    technical: { sections: 3, emptySections: [], needsConfirmation: 0, priceLeakage: [], ...overrides },
    commercial: { sections: 1, emptySections: [], needsConfirmation: 0, estimate },
  };
}

describe('Gulf country rules', () => {
  it('gives every country and document a source, and bilingual document titles', () => {
    for (const code of COUNTRY_CODES) {
      const c = COUNTRIES[code];
      expect(c.code).toBe(code);
      expect(c.envelopeMode.source.url).toMatch(/^https:\/\//);
    }
    const keys = GULF_DOCUMENTS.map((d) => d.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const d of GULF_DOCUMENTS) {
      expect(/[؀-ۿ]/.test(d.titleAr)).toBe(true);
      expect(d.tenderKeywords.global).toBe(false);
    }
  });

  it('keeps Saudi documents in the Saudi engine and sorts them into the two envelopes', () => {
    expect(documentsForCountry('SA')).toEqual([]);
    expect(saudiEnvelopeFor('financial_offer')).toBe('commercial');
    expect(saudiEnvelopeFor('initial_guarantee')).toBe('commercial');
    expect(saudiEnvelopeFor('commercial_registration')).toBe('technical');
  });

  it('lists the documents of each country, Kuwait with the CAPT registration', () => {
    const kw = documentsForCountry('KW').map((d) => d.key);
    expect(kw).toContain('kw.capt_registration');
    expect(kw).toContain('gulf.bid_bond');
    expect(kw).not.toContain('ae.trade_licence');
  });
});

describe('Envelope readiness outside Saudi Arabia', () => {
  it('takes the Kuwaiti bid bond from the estimated value and rounds it up to the fils', () => {
    const r = evaluateEnvelopes({
      country: 'KW',
      today: TODAY,
      settings: { ...EMPTY_GULF_SETTINGS, openingDate: '2027-01-20', estimatedValue: '123456.789', bidBondPct: '2', bidBondAmount: '2000' },
      content: content(),
    });
    expect(r.bidBond.base).toBe('estimated_value');
    // 2% of 123456.789 = 2469.13578, rounded up to three decimals.
    expect(r.bidBond.requiredAmount).toBe('2469.136');
    expect(r.commercial.issues.some((i) => i.severity === 'blocker' && /short of the 2469\.136 KWD/.test(i.message))).toBe(true);
  });

  it('asks for the estimated value when the bond is a share of it', () => {
    const r = evaluateEnvelopes({
      country: 'KW',
      today: TODAY,
      settings: { ...EMPTY_GULF_SETTINGS, openingDate: '2027-01-20', offerValue: '5000', bidBondPct: '2' },
      content: content(),
    });
    expect(r.bidBond.requiredAmount).toBeNull();
    expect(r.issues.some((i) => /estimated tender value/.test(i.message))).toBe(true);
  });

  it('blocks a bid bond that stops before the date the rules require', () => {
    const r = evaluateEnvelopes({
      country: 'AE-DU',
      today: TODAY,
      settings: {
        ...EMPTY_GULF_SETTINGS,
        openingDate: '2027-01-20',
        estimatedValue: '1000000',
        bidBondPct: '2',
        bidBondAmount: '20000',
        bidBondValidUntil: '2027-02-01',
        offerValidityDays: 90,
      },
      content: content(),
    });
    expect(r.bidBond.mustRunUntil).not.toBeNull();
    expect(r.bidBond.mustRunUntil! > '2027-02-01').toBe(true);
    expect(r.commercial.issues.some((i) => i.severity === 'blocker' && /has to run until/.test(i.message))).toBe(true);
  });

  it('warns about an offer validity longer than the Kuwaiti maximum', () => {
    const r = evaluateEnvelopes({
      country: 'KW',
      today: TODAY,
      settings: { ...EMPTY_GULF_SETTINGS, openingDate: '2027-01-20', offerValidityDays: 120 },
      content: content(),
    });
    expect(r.issues.some((i) => /at most 90/.test(i.message))).toBe(true);
  });

  it('blocks prices in the technical proposal, but only warns when one envelope is allowed', () => {
    const leak = content({ priceLeakage: [{ section: 'Approach', excerpt: 'QAR 25,000' }] });
    const two = evaluateEnvelopes({
      country: 'QA',
      today: TODAY,
      settings: { ...EMPTY_GULF_SETTINGS, openingDate: '2027-01-20', tenderRequiresTwoEnvelopes: true },
      content: leak,
    });
    expect(two.technical.issues.some((i) => i.severity === 'blocker' && i.message.startsWith('Prices appear'))).toBe(true);

    const one = evaluateEnvelopes({
      country: 'BH',
      today: TODAY,
      settings: { ...EMPTY_GULF_SETTINGS, openingDate: '2027-01-20', tenderRequiresTwoEnvelopes: false },
      content: leak,
    });
    expect(one.separateEnvelopes).toBe(false);
    expect(one.technical.issues.some((i) => i.severity === 'warning' && i.message.startsWith('Prices appear'))).toBe(true);
    expect(one.technical.issues.some((i) => i.severity === 'blocker' && i.message.startsWith('Prices appear'))).toBe(false);
  });

  it('blocks a commercial offer without an estimate or with unpriced lines', () => {
    const none = evaluateEnvelopes({ country: 'OM', today: TODAY, settings: EMPTY_GULF_SETTINGS, content: content() });
    expect(none.commercial.issues.some((i) => i.severity === 'blocker' && /no estimate/.test(i.message))).toBe(true);

    const unpriced = evaluateEnvelopes({
      country: 'OM',
      today: TODAY,
      settings: EMPTY_GULF_SETTINGS,
      content: content({}, { currency: 'OMR', totalPrice: '1000', requiresConfirmation: false, belowFloor: false, unpricedLines: 2 }),
    });
    expect(unpriced.commercial.issues.some((i) => i.severity === 'blocker' && /2 lines have no price/.test(i.message))).toBe(true);
  });

  it('blocks a mandatory document that expires before the opening', () => {
    const r = evaluateEnvelopes({
      country: 'AE',
      today: TODAY,
      settings: { ...EMPTY_GULF_SETTINGS, openingDate: '2027-03-01' },
      items: [
        { itemKey: 'ae.trade_licence', status: 'ready', referenceNo: 'TL-1', issueDate: null, expiryDate: '2027-02-01', notes: '' },
      ],
      content: content(),
    });
    const doc = r.technical.documents.find((d) => d.key === 'ae.trade_licence')!;
    expect(doc.issues.some((i) => i.severity === 'blocker' && /before the opening/.test(i.message))).toBe(true);
    expect(r.technical.readinessPct).toBeLessThan(100);
  });

  it('finds where the tender pack mentions a document', () => {
    const mentions = findGulfMentions(
      [
        { id: 'f1', original_name: 'RFP.pdf', extracted_pages_json: JSON.stringify([{ page: 4, text: 'Bidders must be registered with CAPT.' }]) },
        { id: 'f2', original_name: 'Old.pdf', superseded_by: 'f1', extracted_pages_json: JSON.stringify([{ page: 1, text: 'CAPT registration' }]) },
      ],
      'KW'
    );
    expect(mentions['kw.capt_registration']).toEqual([{ fileId: 'f1', fileName: 'RFP.pdf', page: 4 }]);
  });
});

describe('Price leakage in Gulf currencies', () => {
  it('finds Gulf currency amounts in English and Arabic', () => {
    for (const text of ['Fee of QAR 25,000.50', '1,250.750 KWD', 'BHD 12.500', '5,000 درهم', '٥٠٠ ريال', 'ر.ق 100', '1000 د.ك']) {
      expect(inspectTechnicalPriceLeakage(text).findings.length, text).toBeGreaterThan(0);
    }
  });

  it('does not flag ordinary numbers or Arabic words', () => {
    for (const text of ['ISO 9001 certified', '24/7 support', 'Phase 2 within 30 days', 'إرسال 100 رسالة', 'دراسة 2024']) {
      expect(inspectTechnicalPriceLeakage(text).findings.length, text).toBe(0);
    }
  });
});

describe('Bid agent reading', () => {
  const pages = [
    {
      fileName: 'RFP.pdf',
      page: 2,
      text:
        'Central Agency for Public Tenders, State of Kuwait. Prices in KWD. The bid bond shall be 2% of the estimated value. ' +
        'Offers shall remain valid for 90 days from the closing date. Technical and financial offers shall be submitted in separate sealed envelopes.',
    },
  ];

  it('reads the country, bond rate, validity and envelopes with the page they come from', () => {
    const f = detectTenderFacts(pages);
    expect(f.country?.code).toBe('KW');
    expect(f.bidBondPct?.value).toBe('2');
    expect(f.offerValidityDays?.value).toBe(90);
    expect(f.twoEnvelopes?.value).toBe(true);
    expect(f.bidBondPct?.evidence.page).toBe(2);
  });

  it('prefers Dubai over the UAE when a Dubai buyer is named', () => {
    const f = detectTenderFacts([{ fileName: 'a', page: 1, text: 'Government of Dubai eSupply tender. Prices in AED.' }]);
    expect(f.country?.code).toBe('AE-DU');
  });

  it('suggests clarification questions for vague requirements', () => {
    const qs = findClarificationCandidates([
      { code: 'REQ-001', text: 'Supply approximately 40 laptops.', fileName: 'a', page: 1, mandatory: true, mandatoryConfidence: 'high' },
      { code: 'REQ-002', text: 'Provide an OIDC login.', fileName: 'a', page: 1, mandatory: true, mandatoryConfidence: 'high' },
      { code: 'REQ-003', text: 'Use Oracle or approved equivalent.', fileName: 'a', page: 2, mandatory: false, mandatoryConfidence: 'high' },
    ]);
    expect(qs.map((q) => q.requirementCode)).toEqual(['REQ-001', 'REQ-003']);
  });

  it('keeps model wording only when it rewords the same questions safely', () => {
    const original = findClarificationCandidates([
      { code: 'REQ-1001', text: 'Quantity TBD.', fileName: 'a', page: 1, mandatory: true, mandatoryConfidence: 'high' },
    ]);
    expect(acceptModelQuestions('1. Could you confirm the quantity for REQ-1001?', original)?.[0]?.question).toContain('REQ-1001');
    expect(acceptModelQuestions('Could you confirm the quantity for REQ-1001 at SAR 5?', original)).toBeNull();
    expect(acceptModelQuestions('Please visit https://example.com about REQ-1001 now', original)).toBeNull();
    expect(acceptModelQuestions('Could you confirm the quantity?', original)).toBeNull();
    expect(acceptModelQuestions('a REQ-1001 question\nand an extra line here', original)).toBeNull();
  });
});

describe('Envelope and agent APIs', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  const envUrl = `http://localhost:3000/api/bids/${BID}/envelopes`;
  const agentUrl = `http://localhost:3000/api/bids/${BID}/agent`;
  const params = { params: Promise.resolve({ id: BID }) };

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
  });
  afterEach(async () => {
    await cleanup();
  });

  function req(userId: string, method = 'GET', body?: unknown, url = envUrl, tenantId = TENANT) {
    return buildAuthedRequest({ url, method, userId, tenantId, body });
  }

  it('defaults to Saudi Arabia and switches to another Gulf country', async () => {
    const first = await envelopesGet(req('usr_owner_a'), params);
    expect(first.status).toBe(200);
    const json = await first.json();
    expect(json.country).toBe('SA');
    expect(json.result.technical.documents.length).toBeGreaterThan(0);
    expect(json.result.commercial.documents.some((d: { key: string }) => d.key === 'financial_offer')).toBe(true);

    const put = await envelopesPut(
      req('usr_owner_a', 'PUT', {
        country: 'QA',
        openingDate: '2027-02-10',
        offerValue: '150000',
        bidBondPct: '2',
        bidBondAmount: '3000',
        offerValidityDays: 90,
        tenderRequiresTwoEnvelopes: true,
      }),
      params
    );
    expect(put.status).toBe(200);
    const saved = await put.json();
    expect(saved.country).toBe('QA');
    expect(saved.result.country.currency).toBe('QAR');
    expect(saved.result.bidBond.requiredAmount).toBe('3000.00');

    const patch = await envelopesPatch(
      req('usr_owner_a', 'PATCH', { itemKey: 'qa.classification', status: 'ready', referenceNo: 'CL-9', expiryDate: '2027-12-31' }),
      params
    );
    expect(patch.status).toBe(200);
    const after = await patch.json();
    const doc = after.result.technical.documents.find((d: { key: string }) => d.key === 'qa.classification');
    expect(doc.state.status).toBe('ready');

    const audit = await db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = ? AND resource_id = ? AND event_type IN ('bid.envelope_settings_updated', 'bid.submission_item_updated')`,
      [TENANT, BID]
    );
    expect(audit.length).toBe(2);
  });

  it('rejects bad input and unknown documents', async () => {
    expect((await envelopesPut(req('usr_owner_a', 'PUT', { country: 'EG' }), params)).status).toBe(400);
    expect((await envelopesPut(req('usr_owner_a', 'PUT', { country: 'KW', bidBondPct: '150' }), params)).status).toBe(400);
    expect((await envelopesPatch(req('usr_owner_a', 'PATCH', { itemKey: 'made.up', status: 'ready' }), params)).status).toBe(400);
  });

  it('hides prices from reviewers and keeps the saved values when they save', async () => {
    await envelopesPut(req('usr_owner_a', 'PUT', { country: 'KW', estimatedValue: '100000', bidBondPct: '2', bidBondAmount: '1000' }), params);

    const asTech = await (await envelopesGet(req('usr_tech_a'), params)).json();
    expect(asTech.pricesRedacted).toBe(true);
    expect(asTech.settings.estimatedValue).toBeNull();
    expect(asTech.result.bidBond.requiredAmount).toBeNull();
    expect(JSON.stringify(asTech.result.commercial.issues)).not.toMatch(/\d\s*KWD/);

    // Technical reviewers cannot write at all.
    expect((await envelopesPut(req('usr_tech_a', 'PUT', { country: 'KW' }), params)).status).toBe(403);

    const asComm = await (await envelopesGet(req('usr_comm_a'), params)).json();
    expect(asComm.pricesRedacted).toBe(false);
    expect(asComm.settings.estimatedValue).toBe('100000');
  });

  it('hides the Saudi offer value and guarantee amounts from roles that may not see prices', async () => {
    const ref = `http://localhost:3000/api/bids/${BID}/submission-readiness`;
    const profile = {
      sector: 'government',
      regime: 'gtpl_1440',
      announcementDate: '2026-12-01',
      openingDate: '2027-01-20',
      offerValueSar: '1000000',
      initialGuaranteePct: '1',
    };
    expect((await readinessPut(req('usr_owner_a', 'PUT', profile, ref), params)).status).toBe(200);
    const tech = await (await readinessGet(req('usr_tech_a', 'GET', undefined, ref), params)).json();
    expect(tech.pricesRedacted).toBe(true);
    expect(tech.profile.offerValueSar).toBeNull();
    expect(tech.readiness.guarantees.finalAmountSar).toBeNull();

    const owner = await (await readinessGet(req('usr_owner_a', 'GET', undefined, ref), params)).json();
    expect(owner.profile.offerValueSar).toBe('1000000');
    expect(owner.readiness.guarantees.initialAmountSar).toBe('10000.00');

    // The Saudi view inside the envelope screen hides it the same way.
    const env = await (await envelopesGet(req('usr_tech_a'), params)).json();
    expect(env.saudiProfile.offerValueSar).toBeNull();
    expect(env.result.bidBond.requiredAmount).toBeNull();
  });

  it('runs the agent one reviewed step at a time and applies only the facts accepted', async () => {
    await db.execute(`UPDATE source_files SET extracted_pages_json = ? WHERE id = 'sf_demo_01' AND tenant_id = ?`, [
      JSON.stringify([
        {
          page: 1,
          text:
            'State of Kuwait. Central Agency for Public Tenders. Prices in KWD. The bid bond shall be 2% of the estimated value. ' +
            'Offers shall remain valid for 90 days. Technical and financial offers shall be submitted in separate sealed envelopes.',
        },
      ]),
      TENANT,
    ]);

    const start = await agentStart(req('usr_owner_a', 'POST', {}, agentUrl), params);
    expect(start.status).toBe(201);
    const { run } = await start.json();
    expect(run.status).toBe('in_progress');
    expect(run.steps).toHaveLength(1);
    const step = run.steps[0];
    expect(step.key).toBe('tender_facts');
    expect(step.status).toBe('proposed');
    const factKeys = step.output.facts.map((f: { key: string }) => f.key).sort();
    expect(factKeys).toEqual(['bidBondPct', 'country', 'offerValidityDays', 'twoEnvelopes']);

    const decideUrl = `${agentUrl}/${run.id}`;
    const runParams = { params: Promise.resolve({ id: BID, runId: run.id }) };

    // Deciding a step that is not current is refused.
    const wrong = await agentDecide(req('usr_owner_a', 'POST', { stepKey: 'clarifications', action: 'accept' }, decideUrl), runParams);
    expect(wrong.status).toBe(409);

    // Reviewers may read but not decide.
    expect((await agentDecide(req('usr_tech_a', 'POST', { stepKey: 'tender_facts', action: 'accept' }, decideUrl), runParams)).status).toBe(403);

    const accepted = await agentDecide(
      req('usr_owner_a', 'POST', { stepKey: 'tender_facts', action: 'accept', applyFacts: ['country', 'bidBondPct'] }, decideUrl),
      runParams
    );
    expect(accepted.status).toBe(200);
    const afterFirst = (await accepted.json()).run;
    expect(afterFirst.currentStep).toBe(1);
    expect(afterFirst.steps[0].status).toBe('accepted');
    expect(afterFirst.steps[1].key).toBe('requirements_coverage');

    const env = await (await envelopesGet(req('usr_owner_a'), params)).json();
    expect(env.country).toBe('KW');
    expect(env.settings.bidBondPct).toBe('2');
    // Not accepted, so not applied.
    expect(env.settings.offerValidityDays).toBeNull();
    expect(env.settings.tenderRequiresTwoEnvelopes).toBeNull();

    // The same step cannot be decided twice.
    expect((await agentDecide(req('usr_owner_a', 'POST', { stepKey: 'tender_facts', action: 'accept' }, decideUrl), runParams)).status).toBe(409);

    // Walk the rest of the steps by skipping or accepting.
    let current = afterFirst;
    for (const key of ['requirements_coverage', 'technical_envelope', 'commercial_envelope', 'clarifications', 'submission_plan']) {
      const res = await agentDecide(req('usr_owner_a', 'POST', { stepKey: key, action: key === 'clarifications' ? 'skip' : 'accept' }, decideUrl), runParams);
      expect(res.status, key).toBe(200);
      current = (await res.json()).run;
    }
    expect(current.status).toBe('completed');
    expect(current.steps.map((s: { status: string }) => s.status)).toEqual(['accepted', 'accepted', 'accepted', 'accepted', 'skipped', 'accepted']);

    const latest = await (await agentGet(req('usr_tech_a', 'GET', undefined, agentUrl), params)).json();
    expect(latest.run.id).toBe(run.id);

    const events = await db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = ? AND event_type LIKE 'ai.bid_agent_%'`,
      [TENANT]
    );
    expect(events.map((e) => e.event_type)).toContain('ai.bid_agent_completed');
  });

  it('cancels a run, and a new run replaces one in progress', async () => {
    const a = (await (await agentStart(req('usr_owner_a', 'POST', {}, agentUrl), params)).json()).run;
    const b = (await (await agentStart(req('usr_owner_a', 'POST', {}, agentUrl), params)).json()).run;
    expect(b.id).not.toBe(a.id);
    const oldRun = await agentDecide(
      req('usr_owner_a', 'POST', { stepKey: 'tender_facts', action: 'accept' }, `${agentUrl}/${a.id}`),
      { params: Promise.resolve({ id: BID, runId: a.id }) }
    );
    expect(oldRun.status).toBe(409);

    const cancel = await agentDecide(
      req('usr_owner_a', 'POST', { stepKey: 'tender_facts', action: 'cancel' }, `${agentUrl}/${b.id}`),
      { params: Promise.resolve({ id: BID, runId: b.id }) }
    );
    expect((await cancel.json()).run.status).toBe('cancelled');
  });

  it('does not reveal or run on another tenant’s bid', async () => {
    expect((await envelopesGet(req('usr_owner_b', 'GET', undefined, envUrl, 'ten_demo_jeddah'), params)).status).toBe(404);
    expect((await agentStart(req('usr_owner_b', 'POST', {}, agentUrl, 'ten_demo_jeddah'), params)).status).toBe(404);
    const run = (await (await agentStart(req('usr_owner_a', 'POST', {}, agentUrl), params)).json()).run;
    const other = await agentDecide(
      req('usr_owner_b', 'POST', { stepKey: 'tender_facts', action: 'accept' }, `${agentUrl}/${run.id}`, 'ten_demo_jeddah'),
      { params: Promise.resolve({ id: BID, runId: run.id }) }
    );
    expect(other.status).toBe(404);
  });

  it('stops a workspace admin from locking an account that also belongs to another workspace', async () => {
    await db.execute(
      `INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES ('mem_cross', ?, 'usr_owner_b', 'contributor', ?)`,
      [TENANT, new Date().toISOString()]
    );
    const url = 'http://localhost:3000/api/admin/users';
    const lock = await adminUsersPatch(req('usr_admin_a', 'PATCH', { userId: 'usr_owner_b', isActive: false }, url));
    expect(lock.status).toBe(409);
    const role = await adminUsersPatch(req('usr_admin_a', 'PATCH', { userId: 'usr_owner_b', role: 'technical_reviewer' }, url));
    expect(role.status).toBe(200);
    const user = await db.queryOne<{ is_active: number | boolean }>(`SELECT is_active FROM users WHERE id = 'usr_owner_b'`, []);
    expect(Boolean(user?.is_active)).toBe(true);
  });
});

describe('Tender assistant with a local model', () => {
  let db: DatabaseAdapter;
  let cleanup: () => Promise<void>;
  const url = `http://localhost:3000/api/bids/${BID}/assistant`;
  const params = { params: Promise.resolve({ id: BID }) };
  const realFetch = globalThis.fetch;

  beforeEach(async () => {
    ({ db, cleanup } = await setupIsolatedTestEnv());
    process.env.AI_PROVIDER = 'local_openai_compatible';
    process.env.AI_ENDPOINT_URL = 'http://127.0.0.1:11434/v1/chat/completions';
    process.env.AI_MODEL = 'test-model';
    await db.execute(`DELETE FROM provider_configs WHERE tenant_id = ?`, [TENANT]);
    await db.execute(
      `INSERT INTO provider_configs (id, tenant_id, provider_type, model_name, updated_at)
       VALUES ('pc_test', ?, 'local_openai_compatible', 'test-model', ?)`,
      [TENANT, new Date().toISOString()]
    );
  });
  afterEach(async () => {
    globalThis.fetch = realFetch;
    delete process.env.AI_PROVIDER;
    delete process.env.AI_ENDPOINT_URL;
    delete process.env.AI_MODEL;
    await cleanup();
  });

  function modelSays(text: string) {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ choices: [{ message: { content: text }, finish_reason: 'stop' }] }), { status: 200 })
    ) as unknown as typeof fetch;
  }

  async function ask() {
    const res = await assistantPost(
      buildAuthedRequest({ url, method: 'POST', userId: 'usr_owner_a', tenantId: TENANT, body: { question: 'Which identity provider must we integrate with?' } }),
      params
    );
    expect(res.status).toBe(200);
    return res.json();
  }

  it('uses a local model even though external inference is off, when it cites real evidence', async () => {
    modelSays('The platform must integrate with an existing OIDC identity provider [Source: sf_demo_01, p.1].');
    const json = await ask();
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    expect(json.mode).toBe('llm');
    expect(json.answer).toContain('sf_demo_01');
  });

  it('falls back to the evidence list when the model cites something it was not given', async () => {
    modelSays('The platform must integrate with Azure AD as stated in the annex [Source: sf_made_up, p.9].');
    const json = await ask();
    expect(json.mode).toBe('deterministic_grounded');
    expect(json.answer).not.toContain('sf_made_up');
  });

  it('falls back when the model answer carries a price', async () => {
    modelSays('Integration with the OIDC provider costs SAR 45,000 [Source: sf_demo_01, p.1].');
    const json = await ask();
    expect(json.mode).toBe('deterministic_grounded');
    expect(json.answer).not.toContain('45,000');
  });
});
