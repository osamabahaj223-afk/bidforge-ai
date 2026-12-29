import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getStructure, POST as postStructure } from '@/app/api/bids/[id]/sections/structure/route';
import { POST as postResponses } from '@/app/api/bids/[id]/sections/requirement-responses/route';
import { POST as postExport } from '@/app/api/bids/[id]/exports/route';
import { PUT as putConfig } from '@/app/api/bids/[id]/configuration/route';
import { emptyConfiguration } from '@/lib/configuration/schema';
import { proposalStructure, structureOfBid } from '@/lib/proposal-templates/structures';
import { buildSixStepResponse, NEEDS_CONFIRMATION, NEEDS_EVIDENCE } from '@/lib/proposal-templates/six-step';
import { extractPendingConfirmations } from '@/lib/confirmations';
import { buildAuthedRequest, runAgentReview, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const base = `http://localhost:3000/api/bids/${BID}`;
const params = { params: Promise.resolve({ id: BID }) };

/** Form letters of the government (EXPRO) instructions, English and Arabic, in the order of the technical envelope. */
const GOV_TECH_FORMS = [['S', 'ق'], ['F', 'و'], ['G', 'ز'], ['H', 'ح'], ['J', 'ي'], ['K', 'ك'], ['L', 'ل'], ['M', 'م'], ['N', 'ن'], ['O', 'س'], ['Y', 'ذ']];
const GOV_COMM_FORMS = [['A', 'أ'], ['B', 'ب'], ['C', 'ج'], ['T', 'ر'], ['V', 'ت'], ['Y', 'ذ']];

const required = (s: 'government' | 'aramco', k: 'technical' | 'commercial') => proposalStructure(s, k).filter((e) => e.level === 'required');

describe('Phase 6b: proposal structures', () => {
  it('uses every key once and gives each section an English and an Arabic heading', () => {
    for (const s of ['government', 'aramco'] as const) {
      for (const k of ['technical', 'commercial'] as const) {
        const list = proposalStructure(s, k);
        expect(new Set(list.map((e) => e.key)).size).toBe(list.length);
        for (const e of list) {
          expect(e.titleEn, e.key).toMatch(/[A-Za-z]/);
          expect(e.titleAr, e.key).toMatch(/[\u0600-\u06FF]/);
        }
      }
    }
  });

  it.each([['technical', GOV_TECH_FORMS], ['commercial', GOV_COMM_FORMS]] as const)('names the government %s forms in both languages', (kind, forms) => {
    const list = required('government', kind);
    for (const [en, ar] of forms) {
      expect(list.some((e) => new RegExp(`Forms? ${en}\\b`).test(e.titleEn) && new RegExp(`(النموذج|النموذجان|النماذج) ${ar}`).test(e.titleAr)), `Form ${en}`).toBe(true);
    }
  });

  it('follows the Aramco envelopes', () => {
    expect(required('aramco', 'technical').map((e) => e.key)).toEqual(['technical_cover_letter', 'bidding_instructions', 'general_requirements', 'technical_documents']);
    expect(required('aramco', 'commercial').map((e) => e.key)).toEqual(['offer_letter', 'incoterms_details', 'priced_boq', 'line_item_details']);
  });

  it('recognises the format of a bid from its sections, else from the customer', () => {
    expect(structureOfBid('Ministry of Health', ['bidding_instructions', 'general_requirements'])).toBe('aramco');
    expect(structureOfBid('Saudi Aramco', [])).toBe('aramco');
    expect(structureOfBid('Ministry of Health', [])).toBe('government');
  });
});

describe('Phase 6b: six-step responses', () => {
  const req = {
    code: 'TR-001',
    text: 'The supplier shall provide 24/7 helpdesk support.',
    source: { fileName: 'RFP.pdf', page: 12, clause: '4.2' },
    interpretation: '',
    response: '',
    evidence: '',
    mandatory: true,
  };

  it('writes all six steps and marks every gap instead of inventing content', () => {
    const out = buildSixStepResponse(req);
    for (const label of ['Requirement', 'Understanding', 'Proposed Solution', 'Implementation', 'Evidence', 'Acceptance']) {
      expect(out).toContain(`**${label}:**`);
    }
    expect(out).toContain('(RFP.pdf, page 12, 4.2)');
    expect(out).toContain('TR-001 (mandatory)');
    expect(out).toContain(NEEDS_EVIDENCE);
    // Understanding, solution, implementation and acceptance are missing, and evidence is too.
    expect(extractPendingConfirmations(out).length).toBe(5);
  });

  it('uses what a person recorded and the acceptance wording the tender gives', () => {
    const out = buildSixStepResponse({
      ...req,
      text: 'The helpdesk shall run 24/7. The service is accepted when the client signs the handover certificate.',
      interpretation: 'Round-the-clock first-line support.',
      response: 'A staffed service desk in three shifts.',
      evidence: 'ISO 20000 certificate, valid to 2027.',
      implementation: 'Mobilised in week 2.',
    });
    expect(out).toContain('Round-the-clock first-line support.');
    expect(out).toContain('accepted when the client signs the handover certificate.');
    expect(extractPendingConfirmations(out)).toHaveLength(0);
  });

  it('writes Arabic labels for an Arabic proposal', () => {
    const out = buildSixStepResponse(req, 'ar');
    for (const label of ['المتطلب', 'الفهم', 'الحل المقترح', 'التنفيذ', 'الدليل', 'القبول']) expect(out).toContain(`**${label}:**`);
    expect(out).toContain('الصفحة 12');
  });
});

describe('Phase 6b: adding structure sections and writing responses', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  const sections = (docType: string) =>
    ctx.db.query<{ section_key: string; title: string; sort_order: number; is_optional: unknown }>(
      `SELECT section_key, title, sort_order, is_optional FROM draft_sections WHERE tenant_id = ? AND bid_id = ? AND document_type = ? ORDER BY sort_order`,
      [TENANT, BID, docType]
    );

  it('suggests the format from the buyer type and adds only what a person picks', async () => {
    // The buyer type decides the format (migration 0030 set it from the customer name for older bids).
    await ctx.db.execute(`UPDATE bids SET customer_name = 'Saudi Aramco', buyer_sector = 'oil_gas', oil_gas_buyer = 'saudi_aramco' WHERE id = ?`, [BID]);
    const view = await getStructure(buildAuthedRequest({ url: `${base}/sections/structure?documentType=technical`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }), params);
    const data = await view.json();
    expect(data.structure).toBe('aramco');
    expect(data.suggested).toBe('aramco');

    const before = await sections('technical');
    const res = await postStructure(
      buildAuthedRequest({ url: `${base}/sections/structure`, userId: 'usr_owner_a', tenantId: TENANT, body: { documentType: 'technical', structure: 'aramco', keys: ['bidding_instructions', 'part_number_revision', 'executive_summary'] } }),
      params
    );
    expect(res.status).toBe(201);
    const out = await res.json();
    // The executive summary is already there, so only the two new sections are added.
    expect(out.added.map((a: { sectionKey: string }) => a.sectionKey)).toEqual(['bidding_instructions', 'part_number_revision']);
    const after = await sections('technical');
    expect(after).toHaveLength(before.length + 2);
    // Sections that were there keep their titles and order.
    for (const b of before) expect(after.find((a) => a.section_key === b.section_key)).toMatchObject({ title: b.title, sort_order: b.sort_order });
    const part = after.find((a) => a.section_key === 'part_number_revision')!;
    expect(part.title).toBe(proposalStructure('aramco', 'technical').find((e) => e.key === 'part_number_revision')!.titleEn);
    expect([true, 1, '1', 't']).toContain(part.is_optional);
    expect(after.some((a) => a.section_key === 'general_requirements')).toBe(false);
  });

  it('refuses keys that are not sections of the structure, and generated pages', async () => {
    const res = await postStructure(
      buildAuthedRequest({ url: `${base}/sections/structure`, userId: 'usr_owner_a', tenantId: TENANT, body: { documentType: 'technical', structure: 'government', keys: ['table_of_contents', 'made_up'] } }),
      params
    );
    expect(res.status).toBe(400);
  });

  it('names new sections in Arabic when the technical proposal is in Arabic', async () => {
    const cfg = emptyConfiguration();
    cfg.languages.technicalOutput = { state: 'set', value: 'ar', origin: 'user' };
    await putConfig(buildAuthedRequest({ url: `${base}/configuration`, method: 'PUT', userId: 'usr_owner_a', tenantId: TENANT, body: { configuration: cfg } }), params);
    const res = await postStructure(
      buildAuthedRequest({ url: `${base}/sections/structure`, userId: 'usr_owner_a', tenantId: TENANT, body: { documentType: 'technical', structure: 'government', keys: ['hse_plan'] } }),
      params
    );
    expect(res.status).toBe(201);
    expect((await sections('technical')).find((s) => s.section_key === 'hse_plan')!.title).toContain('النموذج ل');
  });

  it('a read-only role cannot add sections', async () => {
    const res = await postStructure(
      buildAuthedRequest({ url: `${base}/sections/structure`, userId: 'usr_audit_a', tenantId: TENANT, body: { documentType: 'technical', structure: 'government', keys: ['hse_plan'] } }),
      params
    );
    expect(res.status).toBe(403);
  });

  it('another company cannot read or change this bid', async () => {
    const view = await getStructure(buildAuthedRequest({ url: `${base}/sections/structure?documentType=technical`, method: 'GET', userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), params);
    expect(view.status).toBe(404);
  });

  it('writes six-step responses for every requirement, counts the gaps and holds final export on them', async () => {
    const res = await postResponses(buildAuthedRequest({ url: `${base}/sections/requirement-responses`, userId: 'usr_owner_a', tenantId: TENANT, body: {} }), params);
    expect(res.status).toBe(201);
    const out = await res.json();
    const reqCount = await ctx.db.queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM extracted_requirements WHERE tenant_id = ? AND bid_id = ?`, [TENANT, BID]);
    expect(out.requirements).toBe(Number(reqCount!.n));
    expect(out.versionNumber).toBe(1);
    expect(out.openMarkers).toBeGreaterThan(0);

    const version = await ctx.db.queryOne<{ content: string; needs_confirmation_count: number; model_provider: string }>(
      `SELECT dv.content, dv.needs_confirmation_count, dv.model_provider FROM draft_sections ds JOIN draft_versions dv ON dv.id = ds.current_version_id
       WHERE ds.tenant_id = ? AND ds.bid_id = ? AND ds.section_key = 'requirement_responses'`,
      [TENANT, BID]
    );
    expect(version!.model_provider).toBe('rules');
    expect(Number(version!.needs_confirmation_count)).toBe(out.openMarkers);
    expect(version!.content).toContain('**Proposed Solution:**');
    expect(version!.content).toContain(NEEDS_CONFIRMATION);

    // Writing again makes a new version; the section is not duplicated.
    const again = await (await postResponses(buildAuthedRequest({ url: `${base}/sections/requirement-responses`, userId: 'usr_owner_a', tenantId: TENANT, body: {} }), params)).json();
    expect(again.versionNumber).toBe(2);
    expect((await sections('technical')).filter((s) => s.section_key === 'requirement_responses')).toHaveLength(1);

    await runAgentReview(ctx.db, BID, { overrideReason: 'Reviewed by the bid owner for this test.' });
    const fin = await postExport(buildAuthedRequest({ url: `${base}/exports`, userId: 'usr_owner_a', tenantId: TENANT, body: { format: 'pdf', mode: 'final', documentType: 'technical' } }), params);
    expect(fin.status).not.toBe(201);
    expect(JSON.stringify(await fin.json())).toMatch(/NEEDS CONFIRMATION|COMPANY TO PROVIDE/);
  });
});
