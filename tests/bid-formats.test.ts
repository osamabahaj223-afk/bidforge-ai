import { buildEnvelopes, saveGulfSettings } from '@/server/services/gulf-envelopes';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import fs from 'node:fs';
import path from 'node:path';
import { POST as createBid } from '@/app/api/bids/route';
import { POST as postApproval } from '@/app/api/bids/[id]/approvals/route';
import { POST as runDrafts } from '@/app/api/bids/[id]/draft-runs/route';
import { POST as saveEstimate } from '@/app/api/bids/[id]/estimates/route';
import { PATCH as updateRequirement } from '@/app/api/bids/[id]/requirements/[requirementId]/route';
import { GET as getBidDetail } from '@/app/api/bids/[id]/route';
import { PUT as applyFormat } from '@/app/api/bids/[id]/sections/structure/route';
import { amountInWords } from '@/lib/bid-forms/amount-words';
import { draftNote, hasDraftNotes, stripDraftNotes } from '@/lib/bid-forms/draft-notes';
import { answersOnly, totalsWrittenIn } from '@/lib/bid-forms/forms';
import { extractPendingConfirmations, resolveAllConfirmationsInContent, resolveConfirmationInContent } from '@/lib/confirmations';
import { proposalStructure, structureForCustomer, structureSectionRows } from '@/lib/proposal-templates/structures';
import { tenantDb } from '@/server/db';
import { evaluateExportGate, generateBidExport } from '@/server/services/exporter';
import { buildAuthedRequest, confirmAllDraftMarkers, runAgentReview, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const BASE = `http://localhost:3000/api/bids/${BID}`;
const at = { params: Promise.resolve({ id: BID }) };
const KINDS = ['technical', 'commercial'] as const;
type Kind = (typeof KINDS)[number];

describe('Total in words', () => {
  it('writes English amounts', () => {
    expect(amountInWords('397900.00', 'SAR', 'en')).toMatch(/three hundred and ninety-seven thousand, nine hundred Saudi riyals only/i);
    expect(amountInWords('1.05', 'SAR', 'en')).toMatch(/halalas/);
  });
  it('writes Arabic amounts with the noun each number needs', () => {
    expect(amountInWords('3.00', 'SAR', 'ar')).toBe('فقط ثلاثة ريالات سعودية لا غير');
    expect(amountInWords('200000.00', 'SAR', 'ar')).toBe('فقط مائتا ألف ريال سعودي لا غير');
    expect(amountInWords('2000.00', 'SAR', 'ar')).toBe('فقط ألفا ريال سعودي لا غير');
    expect(amountInWords('15.25', 'SAR', 'ar')).toBe('فقط خمسة عشر ريالًا سعوديًا وخمس وعشرون هللة لا غير');
    expect(amountInWords('397900.00', 'SAR', 'ar')).toBe('فقط ثلاثمائة وسبعة وتسعون ألفًا وتسعمائة ريال سعودي لا غير');
  });
});

describe('Draft notes', () => {
  it('are removed with everything else left in place', () => {
    const content = `${draftNote('en', 'Finance checks this.', '')}\n\nText stays. *(Shares conflict group "X" with another asset (retired or competing version). Verify before citing.)*\n\n| A | B |\n|---|---|\n| 1 | 2 |`;
    expect(hasDraftNotes(content)).toBe(true);
    const out = stripDraftNotes(content);
    expect(out).not.toMatch(/Finance|conflict/);
    expect(out).toContain('Text stays.');
    expect(out).toContain('| 1 | 2 |');
  });
});

describe('Reading a form for review', () => {
  it('keeps the answers and drops the questions', () => {
    const out = answersOnly('technical_cover_letter', '| Information requested | Tenderer response |\n|---|---|\n| License or registration No. | 101 |\n| Title | Senior engineer |\nWe supply one firewall.');
    expect(out).not.toMatch(/License/);
    expect(out).toContain('Senior engineer');
    expect(out).toContain('one firewall');
  });
});

describe('Filling in a form field', () => {
  const row = '| Signed by (name) | [NEEDS CONFIRMATION] |';
  it('puts the answer in the field and keeps the label', () => {
    expect(resolveConfirmationInContent(row, 0, 'Sara Ali')).toBe('| Signed by (name) | Sara Ali |');
    expect(resolveConfirmationInContent('- Addenda received: [NEEDS CONFIRMATION]', 0, '1, 2')).toBe('- Addenda received: 1, 2');
    expect(resolveConfirmationInContent('1. We will not withdraw it for [NEEDS CONFIRMATION] calendar days from the deadline.', 0, '90')).toBe('1. We will not withdraw it for 90 calendar days from the deadline.');
  });
  it('fills one blank at a time in a row with several', () => {
    expect(resolveConfirmationInContent('| 1 | [NEEDS CONFIRMATION] | [NEEDS CONFIRMATION] |', 0, 'x')).toBe('| 1 | x | [NEEDS CONFIRMATION] |');
  });
  it('never confirms a blank that has no answer', () => {
    expect(extractPendingConfirmations(resolveAllConfirmationsInContent(row))).toHaveLength(1);
    expect(resolveAllConfirmationsInContent('- We hold ISO 9001. [NEEDS CONFIRMATION]')).toBe('- We hold ISO 9001.');
  });
});

describe('Government and Aramco formats', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  const req = (userId: string, url: string, body?: unknown, method?: string) =>
    buildAuthedRequest({ url, userId, tenantId: TENANT, body, method: method ?? (body ? 'POST' : 'GET') });
  const estimate = (rate = '4800.00') => ({
    overallDiscountPct: '0', assumptions: 'Working hours', exclusions: 'Hardware',
    lineItems: [
      { id: 'l1', roleCode: 'SOL_ARCH', roleName: 'Solution Architect', quantity: '20', unit: 'day', unitSellRate: rate, unitCostRate: '2900.00', discountPct: '0', sourceRef: 'P1' },
      { id: 'l2', roleCode: 'DEV', roleName: 'Senior Developer', quantity: '100', unit: 'day', unitSellRate: '2500.00', unitCostRate: '1500.00', discountPct: '0', sourceRef: 'P1' },
    ],
  });
  const sections = (kind: Kind) =>
    ctx.db.query<{ id: string; section_key: string; title: string; rtl_direction: string; content: string | null }>(
      `SELECT ds.id, ds.section_key, ds.title, ds.rtl_direction, dv.content FROM draft_sections ds LEFT JOIN draft_versions dv ON dv.id = ds.current_version_id
       WHERE ds.tenant_id = ? AND ds.bid_id = ? AND ds.document_type = ? ORDER BY ds.sort_order`,
      [TENANT, BID, kind]
    );

  async function prepare(structure: 'government' | 'aramco', lang: 'en' | 'ar' | 'bilingual') {
    await ctx.db.execute(`UPDATE bids SET response_language = ?, technical_output_language = ?, commercial_output_language = ? WHERE id = ?`, [lang, lang, lang, BID]);
    for (const documentType of KINDS) {
      const res = await applyFormat(req('usr_owner_a', `${BASE}/sections/structure`, { documentType, structure }, 'PUT'), at);
      expect(res.status).toBe(200);
    }
    const { requirements } = await (await getBidDetail(req('usr_owner_a', BASE), at)).json();
    for (const r of requirements) {
      await updateRequirement(req('usr_owner_a', `${BASE}/requirements/${r.id}`, { reviewStatus: 'compliant', responseText: 'Addressed.' }, 'PATCH'), { params: Promise.resolve({ id: BID, requirementId: r.id }) });
    }
    expect((await saveEstimate(req('usr_comm_a', `${BASE}/estimates`, estimate()), at)).status).toBe(201);
    expect((await runDrafts(req('usr_owner_a', `${BASE}/draft-runs`, {}), at)).status).toBe(201);
  }

  async function text(kind: Kind, format: 'pdf' | 'docx', mode: 'final' | 'draft_preview', name?: string) {
    const db = await tenantDb(TENANT);
    const out = await generateBidExport({ db, tenantId: TENANT, bidId: BID, documentType: kind, actorId: 'usr_owner_a', format, mode, includePrices: true });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    if (!out.ok) throw new Error('export refused');
    const row = await ctx.db.queryOne<{ storage_key: string }>(`SELECT storage_key FROM export_artifacts WHERE id = ?`, [out.exportId]);
    const bytes = fs.readFileSync(path.join(process.env.STORAGE_ROOT!, row!.storage_key));
    // Set only when a person wants to look at the files.
    if (process.env.SAMPLE_DIR && name) fs.writeFileSync(path.join(process.env.SAMPLE_DIR, `${name}-${kind}-${mode === 'final' ? 'final' : 'draft'}.${format}`), bytes);
    if (format === 'pdf') {
      const { extractText, getDocumentProxy } = await import('unpdf');
      const { text: t } = await extractText(await getDocumentProxy(new Uint8Array(bytes)), { mergePages: true });
      return Array.isArray(t) ? t.join('\n') : String(t);
    }
    const zip = await JSZip.loadAsync(bytes);
    const parts = Object.keys(zip.files).filter((f) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(f));
    return (await Promise.all(parts.map((f) => zip.file(f)!.async('string')))).join('\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
  }

  async function approve(kind: Kind) {
    for (const [stage, userId] of [['bid_owner', 'usr_owner_a'], ['technical_reviewer', 'usr_tech_a'], ['commercial_reviewer', 'usr_comm_a'], ['executive_approver', 'usr_exec_a']] as const) {
      const { versions } = await (await getBidDetail(req('usr_owner_a', BASE), at)).json();
      const ver = versions.find((v: { document_type: string }) => v.document_type === kind);
      const res = await postApproval(req(userId, `${BASE}/approvals`, { documentType: kind, stage, decision: 'approved', reason: 'Approved in this test', isExceptionApproval: stage === 'executive_approver', bidVersionId: ver.id, versionHash: ver.content_hash }), at);
      expect(res.status).toBe(201);
    }
  }

  it('picks the format from the customer', () => {
    expect(structureForCustomer('Saudi Aramco')).toBe('aramco');
    expect(structureForCustomer('أرامكو السعودية')).toBe('aramco');
    expect(structureForCustomer('Ministry of Health')).toBe('government');
  });

  it.each([['government', 'en'], ['government', 'ar'], ['government', 'bilingual'], ['aramco', 'en'], ['aramco', 'ar'], ['aramco', 'bilingual']] as const)(
    '%s, %s: every section has its own content, prices match, and notes leave with approval',
    async (structure, language) => {
      // A bilingual offer is written in English under English and Arabic headings.
      const lang = language === 'ar' ? 'ar' : 'en';
      const name = `${structure}-${language}`;
      await prepare(structure, language);
      for (const kind of KINDS) {
        const rows = await sections(kind);
        expect(rows.map((r) => r.section_key)).toEqual(expect.arrayContaining(structureSectionRows(structure, kind, lang).map((r) => r.key)));
        const bodies = rows.filter((r) => r.content).map((r) => r.content);
        expect(bodies.length).toBe(rows.length);
        expect(new Set(bodies).size).toBe(bodies.length);
        if (lang === 'ar') for (const r of rows) expect(r.title, r.section_key).toMatch(/[\u0600-\u06FF]/);
      }

      // The offer: item lines, one total in figures and words, commitments and a signature block.
      const comm = Object.fromEntries((await sections('commercial')).map((s) => [s.section_key, s.content ?? '']));
      const est = await ctx.db.queryOne<{ total_price: string }>(`SELECT total_price FROM estimates WHERE bid_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1`, [BID]);
      expect(comm.priced_boq).toContain('Solution Architect');
      expect(comm.priced_boq).toContain('96,000.00');
      expect(comm.priced_boq).toContain('Senior Developer');
      for (const key of ['offer_letter', 'priced_boq']) expect(totalsWrittenIn(comm[key]!)).toEqual([Number(est!.total_price).toFixed(2)]);
      expect(comm.offer_letter).toContain(amountInWords(est!.total_price, 'SAR', lang)!);
      expect(comm.offer_letter).toContain(lang === 'ar' ? 'اسم الموقع' : 'Signed by (name)');
      // No price in the technical document.
      for (const s of await sections('technical')) expect(s.content ?? '', s.section_key).not.toContain('96,000');

      const draft = await text('commercial', 'docx', 'draft_preview', name);
      expect(draft).toContain(lang === 'ar' ? 'مسودة' : 'DRAFT');
      expect(draft).toContain(lang === 'ar' ? 'بصمة المحتوى' : 'Content fingerprint');
      expect(draft).toContain(lang === 'ar' ? 'الإدارة المالية' : 'Finance must review');
      await text('technical', 'pdf', 'draft_preview', name);

      await confirmAllDraftMarkers(ctx.db, BID);
      for (const kind of KINDS) await approve(kind);
      await runAgentReview(ctx.db, BID, { overrideReason: 'Accepted for this test by the bid owner' });
      for (const kind of KINDS) {
        for (const format of ['docx', 'pdf'] as const) {
          const final = await text(kind, format, 'final', name);
          expect(final).not.toMatch(/DRAFT|draft|Finance|fingerprint|INTERNAL|Requires|NEEDS CONFIRMATION|مسودة|بصمة|الإدارة المالية|يتطلب تأكيد/);
          if (language === 'bilingual') {
            expect(final).toMatch(/[A-Za-z]{4}/);
            expect(final).toMatch(/[\u0600-\u06FF\uFB50-\uFEFF]{3}/);
          }
          // Filling instructions are for the team only.
          expect(final).not.toMatch(/write “None”|Add a row|If you bid|فاكتب|أضف صفًا/);
          if (lang === 'ar') {
            expect(final).not.toMatch(/Commercial|Technical Proposal|Prepared For|Table of Contents|Page \d|Subtotal|Assumptions|Source References/);
          }
        }
      }
    },
    90000
  );

  it('refuses a final commercial export whose letter shows an old total', async () => {
    await prepare('government', 'en');
    expect((await saveEstimate(req('usr_comm_a', `${BASE}/estimates`, estimate('5000.00')), at)).status).toBe(201);
    const gate = await evaluateExportGate({ db: await tenantDb(TENANT), tenantId: TENANT, bidId: BID, documentType: 'commercial' });
    expect(gate.reasons.join('\n')).toMatch(/different total from the saved estimate/);
  });

  it('applying a format removes only empty sections, and keeps written text', async () => {
    const [first] = await sections('commercial');
    const now = new Date().toISOString();
    await ctx.db.execute(
      `INSERT INTO draft_versions (id, tenant_id, section_id, version_number, content, citations_json, needs_confirmation_count, model_provider, model_name, prompt_version, created_by, created_at)
       VALUES ('dv_keep', ?, ?, 99, 'Text a person wrote.', '[]', 0, 'human_edit', 'none', 'none', 'usr_owner_a', ?)`,
      [TENANT, first!.id, now]
    );
    await ctx.db.execute(`UPDATE draft_sections SET current_version_id = 'dv_keep', section_key = 'my_own_section' WHERE id = ?`, [first!.id]);
    const res = await applyFormat(req('usr_owner_a', `${BASE}/sections/structure`, { documentType: 'commercial', structure: 'government' }, 'PUT'), at);
    expect(res.status).toBe(200);
    expect((await res.json()).kept).toBe(1);
    const after = await sections('commercial');
    expect(after.at(-1)).toMatchObject({ section_key: 'my_own_section', content: 'Text a person wrote.' });
    expect(after[0]!.section_key).toBe('offer_letter');
  });

  it('a read-only role, and another company, cannot apply a format', async () => {
    const body = { documentType: 'commercial', structure: 'government' };
    expect((await applyFormat(req('usr_audit_a', `${BASE}/sections/structure`, body, 'PUT'), at)).status).toBe(403);
    const other = buildAuthedRequest({ url: `${BASE}/sections/structure`, userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah', method: 'PUT', body });
    expect((await applyFormat(other, at)).status).toBe(404);
  });

  it.each([['Saudi Aramco', 'KSA', 'aramco'], ['Ministry of Health', 'KSA', 'government']] as const)('a new bid for %s starts from its format', async (customerName, jurisdiction, structure) => {
    const res = await createBid(req('usr_owner_a', 'http://localhost:3000/api/bids', { title: 'New bid', customerName, opportunityCode: `T-${structure}`, deadline: '2027-03-01T10:00:00+03:00', responseLanguage: 'ar', currency: 'SAR', bidType: 'rfp', jurisdiction }));
    expect(res.status).toBe(201);
    const { bid } = await res.json();
    for (const kind of KINDS) {
      const rows = await ctx.db.query<{ section_key: string; title: string }>(`SELECT section_key, title FROM draft_sections WHERE bid_id = ? AND document_type = ? ORDER BY sort_order`, [bid.id, kind]);
      expect(rows.map((r) => r.section_key)).toEqual(proposalStructure(structure, kind).filter((e) => e.level === 'required').map((e) => e.key));
    }

    // The submission checklist follows the same buyer.
    const load = () => buildEnvelopes(ctx.db, 'ten_demo_riyadh', { id: bid.id, deadline: '2027-03-01T10:00:00+03:00' }, { canSeePrices: true });
    const check = async () => {
      const { result, saudiProfile } = await load();
      const keys = [...result.technical.documents, ...result.commercial.documents].map((d) => d.key);
      expect(keys).toEqual(expect.arrayContaining(['technical_offer', 'financial_offer']));
      if (structure === 'aramco') {
        expect(result.country.portal).toBe('Saudi Aramco e-bidding portal');
        expect(result.separateEnvelopes).toBe(true);
        expect(result.rules).toEqual([]);
        expect(result.offerValidUntil).toBeNull();
        expect(keys).not.toContain('tender_booklet_purchased');
        expect(saudiProfile?.sector).toBe('private');
      } else {
        expect(result.country.portal).toBe('Etimad');
        expect(result.rules.length).toBeGreaterThan(0);
        expect(result.offerValidUntil).not.toBeNull();
        expect(keys).toContain('tender_booklet_purchased');
        expect(saudiProfile?.sector).toBe('government');
      }
    };
    await check();
    // Saving the country details first must not turn an Aramco bid into a government one.
    const { country, settings } = await load();
    await saveGulfSettings(ctx.db, { tenantId: 'ten_demo_riyadh', bidId: bid.id, userId: 'usr_owner_a', country, settings });
    await check();
  });
});
