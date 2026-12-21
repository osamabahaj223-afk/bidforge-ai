import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getConfig, PUT as putConfig } from '@/app/api/bids/[id]/configuration/route';
import { POST as addParty } from '@/app/api/bids/[id]/parties/route';
import { PATCH as patchParty, DELETE as deleteParty } from '@/app/api/bids/[id]/parties/[partyId]/route';
import { CONTRACT_TYPES, PRICING_MODELS } from '@/lib/configuration/catalogue';
import { emptyConfiguration, normaliseConfiguration, validateConfiguration } from '@/lib/configuration/schema';
import { configurationQuestions, suggestionsFromReport } from '@/lib/configuration/questions';
import { buildTenderIntelligenceReport } from '@/lib/tender-intelligence/report';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const OWNER = 'usr_owner_a';

describe('Phase 3a: catalogues and configuration rules', () => {
  it('keeps the six dimensions apart: a pricing model is not a contract type', () => {
    const contract = new Set(CONTRACT_TYPES.map((c) => c.code));
    for (const p of PRICING_MODELS) expect(contract.has(p.code)).toBe(false);
    // 19 + 11 + 9 + 13 + 7 from the owner's categories; "Other / custom" is a free entry, not a code.
    expect(CONTRACT_TYPES.length).toBe(59);
    for (const c of CONTRACT_TYPES) expect(c.ar.length).toBeGreaterThan(1);

    const cfg = emptyConfiguration();
    cfg.contractTypes = { state: 'set', values: ['time_and_materials'], custom: [], origin: 'user' };
    expect(validateConfiguration(cfg)).toEqual([{ path: 'contractTypes', code: 'unknown_code', value: 'time_and_materials' }]);
  });

  it('lets a section be unknown, skipped, set, or hold custom entries', () => {
    const cfg = emptyConfiguration();
    cfg.industries = { state: 'unknown', values: ['it'], custom: ['Smart parking'], origin: 'user' };
    cfg.strategies = { state: 'skipped', values: ['competitive'], custom: [], origin: 'user' };
    const n = normaliseConfiguration(cfg);
    expect(n.industries.state).toBe('set');
    expect(n.industries.custom).toEqual(['Smart parking']);
    expect(n.strategies).toMatchObject({ state: 'skipped', values: [] });
    expect(validateConfiguration(n)).toEqual([]);

    const single = emptyConfiguration();
    single.detailLevel = { state: 'set', values: ['concise', 'standard'], custom: [], origin: 'user' };
    expect(validateConfiguration(single).map((i) => i.code)).toContain('too_many_values');
  });

  it('Test F: asks for what the tender does not say and never fills it in', () => {
    const report = buildTenderIntelligenceReport({
      pages: [{ fileId: 'f', fileName: 'rfp.pdf', page: 1, text: 'Offers must be submitted via Etimad in Riyadh, Kingdom of Saudi Arabia. Contract duration: 12 months.' }],
      documents: [],
      requirements: [],
      contractConditions: [],
      bid: { title: null, clientName: null, tenderNumber: null, referenceNumber: null, submissionDeadline: null, currency: null, jurisdiction: null },
    });
    const suggestions = suggestionsFromReport(report);
    expect(suggestions.map((s) => s.section)).toContain('jurisdictions');
    expect(suggestions.find((s) => s.section === 'duration')?.months).toBe(12);
    // Contract type and the contracting entity are never inferred from the files.
    expect(suggestions.some((s) => (s.section as string) === 'contractTypes')).toBe(false);

    const questions = configurationQuestions(emptyConfiguration(), [], report);
    const keys = questions.map((q) => q.key);
    expect(keys).toContain('contract_type');
    expect(keys).toContain('contracting_entity');
    expect(keys).toContain('bidding_company');
    expect(questions[0]!.severity).toBe('critical');
  });

  it('shows follow-up questions only when an earlier answer makes them relevant', () => {
    const cfg = emptyConfiguration();
    expect(configurationQuestions(cfg, [], null).some((q) => q.key === 'jv_members')).toBe(false);
    cfg.contractTypes = { state: 'set', values: ['joint_venture', 'epc', 'manpower_supply'], custom: [], origin: 'user' };
    const keys = configurationQuestions(cfg, [], null).map((q) => q.key);
    expect(keys).toEqual(expect.arrayContaining(['jv_members', 'fidic', 'manpower_duration']));
  });
});

describe('Phase 3a: API acceptance tests', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  const url = `http://localhost:3000/api/bids/${BID}/configuration`;
  const params = { params: Promise.resolve({ id: BID }) };
  const put = (body: unknown, userId = OWNER) => putConfig(buildAuthedRequest({ url, method: 'PUT', userId, tenantId: TENANT, body }), params);
  const get = () => getConfig(buildAuthedRequest({ url, userId: OWNER, tenantId: TENANT }), params);

  it('Test A: keeps several contract types and the pricing model in their own fields', async () => {
    const cfg = emptyConfiguration();
    cfg.contractTypes = { state: 'set', values: ['manpower_supply', 'managed_services'], custom: [], origin: 'user' };
    cfg.pricingModels = { state: 'set', values: ['time_and_materials'], custom: [], origin: 'user' };
    const res = await put({ configuration: cfg, changeNote: 'Initial setup' });
    expect(res.status).toBe(200);
    const body = await (await get()).json();
    expect(body.version).toBe(1);
    expect(body.configuration.contractTypes.values).toEqual(['manpower_supply', 'managed_services']);
    expect(body.configuration.pricingModels.values).toEqual(['time_and_materials']);

    const wrong = emptyConfiguration();
    wrong.contractTypes = { state: 'set', values: ['time_and_materials'], custom: [], origin: 'user' };
    const bad = await put({ configuration: wrong });
    expect(bad.status).toBe(400);
    expect((await bad.json()).issues[0]).toMatchObject({ path: 'contractTypes', code: 'unknown_code' });
  });

  it('Test D: changing the project keeps files and requirements and records every version', async () => {
    const reqsBefore = await ctx.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM extracted_requirements WHERE bid_id = ?`, [BID]);
    const gov = emptyConfiguration();
    gov.clientCategories = { state: 'set', values: ['government'], custom: [], origin: 'user' };
    gov.industries = { state: 'set', values: ['it'], custom: [], origin: 'user' };
    gov.contractTypes = { state: 'set', values: ['system_integration'], custom: [], origin: 'user' };
    expect((await put({ configuration: gov, changeNote: 'Government IT tender' })).status).toBe(200);

    const priv = structuredClone(gov);
    priv.clientCategories.values = ['private'];
    priv.contractTypes.values = ['managed_services'];
    priv.pricingModels = { state: 'set', values: ['recurring_subscription'], custom: [], origin: 'user' };
    const res = await put({ configuration: priv, changeNote: 'Now a private managed-services opportunity' });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.version).toBe(2);
    expect(body.history.map((h: { version: number }) => h.version)).toEqual([2, 1]);
    expect(body.history[0].changedSections).toEqual(expect.arrayContaining(['clientCategories', 'contractTypes', 'pricingModels']));
    expect(body.history[0].changeNote).toBe('Now a private managed-services opportunity');

    // Saving the same thing again adds no version.
    const again = await put({ configuration: priv });
    expect((await again.json()).version).toBe(2);

    const reqsAfter = await ctx.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM extracted_requirements WHERE bid_id = ?`, [BID]);
    expect(Number(reqsAfter?.n)).toBe(Number(reqsBefore?.n));
    const audit = await ctx.db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = ? AND event_type = 'bid.configuration_changed'`,
      [TENANT]
    );
    expect(audit).toHaveLength(2);
  });

  it('Test E (settings): each language setting is kept on its own, and an approved document asks before its language changes', async () => {
    const cfg = emptyConfiguration();
    cfg.languages.agentDiscussion = { state: 'set', value: 'en', origin: 'user' };
    cfg.languages.technicalOutput = { state: 'set', value: 'bilingual', origin: 'user' };
    cfg.languages.commercialOutput = { state: 'set', value: 'en', origin: 'user' };
    expect((await put({ configuration: cfg })).status).toBe(200);
    const body = await (await get()).json();
    expect(body.configuration.languages.agentDiscussion.value).toBe('en');
    expect(body.configuration.languages.technicalOutput.value).toBe('bilingual');
    const bid = await ctx.db.queryOne<{ technical_output_language: string; commercial_output_language: string }>(
      `SELECT technical_output_language, commercial_output_language FROM bids WHERE id = ?`,
      [BID]
    );
    expect(bid).toEqual({ technical_output_language: 'bilingual', commercial_output_language: 'en' });

    // An approval on the technical document: changing its language now needs confirmation.
    const version = await ctx.db.queryOne<{ technical_version_id: string }>(`SELECT technical_version_id FROM bids WHERE id = ?`, [BID]);
    const hashRow = await ctx.db.queryOne<{ content_hash: string }>(`SELECT content_hash FROM bid_versions WHERE id = ?`, [version!.technical_version_id]);
    await ctx.db.execute(
      `INSERT INTO approvals (id, tenant_id, bid_id, bid_version_id, version_hash, stage, reviewer_id, decision, reason, document_type, decided_at)
       VALUES ('apr_test_lang', ?, ?, ?, ?, 'technical_reviewer', 'usr_tech_a', 'approved', 'ok', 'technical', ?)`,
      [TENANT, BID, version!.technical_version_id, hashRow!.content_hash, new Date().toISOString()]
    );
    const arabic = structuredClone(cfg);
    arabic.languages.technicalOutput.value = 'ar';
    const blocked = await put({ configuration: arabic });
    expect(blocked.status).toBe(409);
    const blockedBody = await blocked.json();
    expect(blockedBody.code).toBe('language_change_needs_confirmation');
    expect(blockedBody.documents).toEqual(['technical']);

    const confirmed = await put({ configuration: arabic, confirmLanguageChange: true });
    expect(confirmed.status).toBe(200);
    expect((await confirmed.json()).saved.invalidatedApprovals).toBeGreaterThanOrEqual(1);
    const apr = await ctx.db.queryOne<{ decision: string }>(`SELECT decision FROM approvals WHERE id = 'apr_test_lang'`, []);
    expect(apr?.decision).toBe('invalidated');
  });

  it('Test B (setup): parent, subsidiary and subcontractor each keep their own role; related parties stay unconfirmed until stated', async () => {
    const pUrl = `http://localhost:3000/api/bids/${BID}/parties`;
    const add = async (body: unknown) =>
      addParty(buildAuthedRequest({ url: pUrl, userId: OWNER, tenantId: TENANT, body }), params);

    const parent = await add({ name: 'Najd Holding', roles: ['related_company', 'authorised_signatory'], relationship: 'parent' });
    expect(parent.status).toBe(201);
    const parentBody = await parent.json();
    expect(parentBody.party.relationshipStatus).toBe('unconfirmed');

    const sub = await add({ name: 'Najd Systems', roles: ['bidding_company', 'contracting_entity'], relationship: 'self' });
    expect((await sub.json()).party.roles).toEqual(['bidding_company', 'contracting_entity']);
    const subc = await add({ name: 'Gulf Cabling Co', roles: ['subcontractor'], relationship: 'subcontractor_of_bidder', responsibilities: 'Structured cabling' });
    expect(subc.status).toBe(201);

    const view = await (await get()).json();
    expect(view.parties).toHaveLength(3);
    const keys = view.questions.map((q: { key: string }) => q.key);
    expect(keys).toContain(`related_${parentBody.party.id}`);
    expect(keys).not.toContain('bidding_company');
    expect(keys).not.toContain('contracting_entity');

    const confirmed = await patchParty(
      buildAuthedRequest({
        url: `${pUrl}/${parentBody.party.id}`,
        method: 'PATCH',
        userId: OWNER,
        tenantId: TENANT,
        body: { name: 'Najd Holding', roles: ['related_company'], relationship: 'parent', relationshipStatus: 'evidenced', evidenceNote: 'CR extract lists Najd Holding as 100% owner' },
      }),
      { params: Promise.resolve({ id: BID, partyId: parentBody.party.id }) }
    );
    expect((await confirmed.json()).party.relationshipStatus).toBe('evidenced');
    const after = await (await get()).json();
    expect(after.questions.map((q: { key: string }) => q.key)).not.toContain(`related_${parentBody.party.id}`);

    // "Evidenced" needs the evidence written down; unknown roles are refused.
    const noEvidence = await add({ name: 'X Co', roles: ['supplier'], relationship: 'affiliate', relationshipStatus: 'evidenced' });
    expect((await noEvidence.json()).code).toBe('evidence_missing');
    const badRole = await add({ name: 'Y Co', roles: ['time_and_materials'] });
    expect((await badRole.json()).code).toBe('unknown_role');

    const del = await deleteParty(
      buildAuthedRequest({ url: `${pUrl}/${parentBody.party.id}`, method: 'DELETE', userId: OWNER, tenantId: TENANT }),
      { params: Promise.resolve({ id: BID, partyId: parentBody.party.id }) }
    );
    expect((await del.json()).parties).toHaveLength(2);
  });

  it('keeps one workspace’s setup away from another and stops read-only roles from changing it', async () => {
    const foreign = await getConfig(buildAuthedRequest({ url, userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), params);
    expect(foreign.status).toBe(404);
    const auditor = await put({ configuration: emptyConfiguration() }, 'usr_audit_a');
    expect(auditor.status).toBe(403);
  });
});
