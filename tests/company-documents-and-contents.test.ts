import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getReadiness, PATCH as patchReadiness } from '@/app/api/bids/[id]/submission-readiness/route';
import {
  GET as getCompanyDocs,
  PATCH as patchCompanyDocs,
  PUT as putCompanyDoc,
} from '@/app/api/admin/company-profiles/[id]/documents/route';
import { GET as getToc } from '@/app/api/bids/[id]/table-of-contents/route';
import { applyCompanyDocuments, COMPANY_DOCUMENTS, isCompanyDocument } from '@/lib/company-documents';
import { EMPTY_GULF_SETTINGS, evaluateEnvelopes } from '@/lib/gulf-tender/envelopes';
import {
  buildTableOfContents,
  cleanSectionTitle,
  defaultSectionRows,
  GULF_PROPOSAL_SECTIONS,
  missingSections,
  SECTION_ORDER,
  sectionOutlineText,
  templateSectionDefs,
} from '@/lib/gulf-tender/proposal-sections';
import { SECTION_OUTLINE } from '@/lib/gulf-tender/section-outline';
import { ALL_MASTER_SECTIONS } from '@/lib/proposal-templates/master-library';
import { MASTER_GROUPS_AR, MASTER_TITLES_AR } from '@/lib/proposal-templates/master-library-ar';
import { DEFAULT_PROFILE, evaluateSubmissionReadiness, type ChecklistItemState } from '@/lib/saudi-tender/readiness';
import { arabicSectionTitle, englishSectionTitle } from '@/lib/section-titles';
import { renderFullProposalHtml } from '@/server/services/rich-formatter';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const ARABIC = /[\u0600-\u06FF]/;
const LATIN = /[A-Za-z]/;

function state(itemKey: string, extra: Partial<ChecklistItemState> = {}): ChecklistItemState {
  return { itemKey, status: 'ready', referenceNo: '', issueDate: null, expiryDate: null, notes: '', ...extra };
}

describe('Company documents', () => {
  it('covers the Saudi company documents and the Gulf company registrations, not tender items', () => {
    for (const key of ['commercial_registration', 'zakat_tax_certificate', 'gosi_certificate', 'chamber_membership', 'saudization_certificate']) {
      expect(isCompanyDocument(key)).toBe(true);
    }
    expect(isCompanyDocument('ae.trade_licence')).toBe(true);
    for (const key of ['tender_booklet_purchased', 'technical_offer', 'initial_guarantee', 'arabic_documents', 'gulf.bid_bond']) {
      expect(isCompanyDocument(key)).toBe(false);
    }
    for (const d of COMPANY_DOCUMENTS) expect(d.titleAr).toMatch(ARABIC);
  });

  it('takes company documents from the profile, unless the bid marks them not needed', () => {
    const merged = applyCompanyDocuments(
      [state('gosi_certificate', { status: 'not_applicable' }), state('zakat_tax_certificate', { status: 'pending' }), state('technical_offer')],
      [
        state('gosi_certificate', { referenceNo: 'G-1' }),
        state('zakat_tax_certificate', { referenceNo: 'Z-1' }),
        state('commercial_registration', { status: 'pending' }),
        state('technical_offer', { referenceNo: 'not a company document' }),
      ]
    );
    const by = new Map(merged.map((m) => [m.itemKey, m]));
    expect(by.get('gosi_certificate')).toMatchObject({ status: 'not_applicable', source: 'bid' });
    expect(by.get('zakat_tax_certificate')).toMatchObject({ status: 'ready', referenceNo: 'Z-1', source: 'company_profile' });
    expect(by.has('commercial_registration')).toBe(false);
    expect(by.get('technical_offer')).toMatchObject({ referenceNo: '', source: 'bid' });
  });
});

describe('Optional expiry dates', () => {
  const profile = { ...DEFAULT_PROFILE, openingDate: '2027-02-01', offerValueSar: '1000000' };
  const today = '2027-01-15';

  it('raises nothing about missing or past document dates when the check is off', () => {
    const items = [
      state('commercial_registration'),
      state('gosi_certificate', { expiryDate: '2027-01-01' }),
      state('saudization_certificate'),
    ];
    const off = evaluateSubmissionReadiness({ profile, items, today, checkDocumentExpiry: false });
    const messages = off.issues.map((i) => i.message).join('\n');
    expect(messages).not.toMatch(/expiry date|issue date|expired|expires/i);
    const on = evaluateSubmissionReadiness({ profile, items, today, checkDocumentExpiry: true });
    expect(on.issues.some((i) => i.message.includes('Add the expiry date of the commercial registration'))).toBe(true);
    expect(on.issues.some((i) => i.itemKey === 'gosi_certificate' && i.severity === 'blocker')).toBe(true);
  });

  it('keeps checking the initial guarantee, which is set per tender', () => {
    const r = evaluateSubmissionReadiness({
      profile,
      items: [state('initial_guarantee', { expiryDate: '2027-02-10' })],
      today,
      checkDocumentExpiry: false,
    });
    expect(r.issues.some((i) => i.itemKey === 'initial_guarantee' && i.severity === 'blocker')).toBe(true);
  });

  it('applies the same switch to Gulf envelope documents', () => {
    const settings = { ...EMPTY_GULF_SETTINGS, openingDate: '2027-02-01' };
    const items = [state('ae.trade_licence')];
    const off = evaluateEnvelopes({ country: 'AE', today, settings, items, checkDocumentExpiry: false });
    const on = evaluateEnvelopes({ country: 'AE', today, settings, items, checkDocumentExpiry: true });
    const msgs = (r: typeof off) => [...r.technical.issues, ...r.commercial.issues].map((i) => i.message).join('\n');
    expect(msgs(off)).not.toMatch(/expiry date of the uae trade licence/i);
    expect(msgs(on)).toMatch(/expiry date of the uae trade licence/i);
  });

  it('counts an offer written in Arabic, or in Arabic and English, as the Arabic text', () => {
    const en = evaluateSubmissionReadiness({ profile, items: [], today, offerLanguage: 'en' });
    const bi = evaluateSubmissionReadiness({ profile, items: [], today, offerLanguage: 'bilingual' });
    expect(en.issues.some((i) => i.itemKey === 'arabic_documents')).toBe(true);
    expect(bi.issues.some((i) => i.itemKey === 'arabic_documents')).toBe(false);
    expect(bi.items.find((i) => i.key === 'arabic_documents')!.state.source).toBe('bid_language');
  });
});

describe('Bilingual table of contents', () => {
  it('lists every standard section once, in submission order, with Arabic sub-headings', () => {
    for (const envelope of ['technical', 'commercial'] as const) {
      const keys = GULF_PROPOSAL_SECTIONS.filter((s) => s.envelope === envelope).map((s) => s.key).sort();
      expect([...SECTION_ORDER[envelope]].sort()).toEqual(keys);
    }
    for (const s of GULF_PROPOSAL_SECTIONS) {
      expect(s.titleAr).toMatch(ARABIC);
      expect(s.titleAr).not.toMatch(LATIN);
      expect(SECTION_OUTLINE[s.key]?.length ?? 0).toBeGreaterThan(0);
    }
    for (const list of Object.values(SECTION_OUTLINE)) {
      for (const h of list) {
        expect(h.ar).toMatch(ARABIC);
        expect(h.ar).not.toMatch(/[A-Za-z]{2,}/);
        expect(h.en).toMatch(LATIN);
      }
    }
  });

  it('numbers sections and sub-headings and opens a technical offer with the covering letter', () => {
    const toc = buildTableOfContents('technical', 'SA', 'bilingual');
    expect(toc[0]!.key).toBe('technical_cover_letter');
    expect(toc.at(-1)!.key).toBe('appendices');
    expect(toc[1]!.children[0]!.num).toBe('2.1');
    expect(toc.map((t) => t.key)).toEqual(expect.arrayContaining(['project_management', 'training_knowledge_transfer', 'support_warranty']));
    // Arabic or bilingual offers do not need the separate Arabic summary sections.
    expect(toc.some((t) => t.key === 'arabic_summary')).toBe(false);
    expect(buildTableOfContents('technical', 'AE', 'en').some((t) => t.key === 'arabic_summary')).toBe(true);
  });

  it('starts a bid with Arabic headings stored beside English ones', () => {
    const rows = defaultSectionRows('technical', 'SA', 'bilingual');
    expect(rows.every((r) => ARABIC.test(r.titleAr))).toBe(true);
    expect(rows.every((r) => !ARABIC.test(r.title))).toBe(true);
    const ar = defaultSectionRows('commercial', 'AE', 'ar');
    expect(ar.every((r) => ARABIC.test(r.title) && r.dir === 'rtl')).toBe(true);
    expect(ar.some((r) => r.key === 'arabic_commercial_summary')).toBe(false);
    expect(sectionOutlineText('offer_letter', 'bilingual')).toContain('Offer validity period / مدة سريان العرض');
  });

  it('no longer labels Arabic sections "(Arabic RTL Ready)"', () => {
    for (const d of templateSectionDefs('commercial', 'AE')) expect(d.title).not.toMatch(/RTL Ready/);
    expect(cleanSectionTitle('الملخص المالي والشروط التجارية (Arabic RTL Ready)')).toBe('الملخص المالي والشروط التجارية');
    const missing = missingSections('commercial', 'AE', [{ section_key: 'x', title: 'ملخص العرض المالي باللغة العربية (Arabic RTL Ready)' }]);
    expect(missing.some((m) => m.key === 'arabic_commercial_summary')).toBe(false);
  });

  it('has an Arabic heading for every master library section and group', () => {
    for (const s of ALL_MASTER_SECTIONS) {
      expect(MASTER_TITLES_AR[s.key], s.key).toMatch(ARABIC);
      expect(MASTER_GROUPS_AR[s.group], s.group).toMatch(ARABIC);
    }
  });

  it('finds the Arabic and English heading of a saved section', () => {
    expect(arabicSectionTitle({ section_key: 'team_cvs', title: 'Our team' })).toBe('فريق العمل والكوادر الرئيسية والسير الذاتية');
    expect(arabicSectionTitle({ section_key: 'team_cvs', title: 'Our team', title_ar: 'فريقنا' })).toBe('فريقنا');
    expect(arabicSectionTitle({ section_key: 'comm_vat_taxes', title: 'VAT' })).toBe('ضريبة القيمة المضافة والضرائب الأخرى');
    expect(englishSectionTitle({ section_key: 'offer_letter', title: 'خطاب تقديم العرض (صيغة العطاء)' })).toBe('Bid Submission Letter (Form of Tender)');
  });

  it('shows both headings in a bilingual preview', () => {
    const html = renderFullProposalHtml({
      documentType: 'technical',
      title: 'Portal',
      customerName: 'Ministry',
      opportunityCode: 'T-1',
      deadline: '2027-02-01T09:00:00Z',
      currency: 'SAR',
      versionNumber: 1,
      versionHash: 'abc',
      isDraftWatermark: true,
      branding: null,
      logoDataUri: null,
      templateConfig: null,
      language: 'bilingual',
      sections: [{ title: 'Executive Summary', titleAr: 'الملخص التنفيذي', sectionNumber: '1.', content: 'Text', rtlDirection: 'ltr' }],
      estimate: null,
      sourceLookup: new Map(),
    });
    expect(html).toContain('1. Executive Summary');
    expect(html).toContain('1. الملخص التنفيذي');
  });
});

describe('Company documents and contents API', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  const bidId = 'bid_demo_riyadh_01';
  const profileId = 'cp_demo_najd';
  const docsUrl = `http://localhost:3000/api/admin/company-profiles/${profileId}/documents`;
  const readinessUrl = `http://localhost:3000/api/bids/${bidId}/submission-readiness`;
  const docsParams = { params: Promise.resolve({ id: profileId }) };
  const bidParams = { params: Promise.resolve({ id: bidId }) };

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
    // Pin the bid to the profile whose documents the test saves.
    await ctx.db.execute(`UPDATE bids SET company_profile_id = ? WHERE id = ? AND tenant_id = ?`, [profileId, bidId, 'ten_demo_riyadh']);
  });

  afterEach(async () => {
    await ctx.cleanup();
  });

  it('saves a document once in the profile and every tender reads it', async () => {
    const put = await putCompanyDoc(
      buildAuthedRequest({
        url: docsUrl,
        method: 'PUT',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'gosi_certificate', status: 'ready', referenceNo: 'GOSI-77' },
      }),
      docsParams
    );
    expect(put.status).toBe(200);
    const saved = await put.json();
    expect(saved.profile.checkDocumentExpiry).toBe(false);
    expect(saved.documents.find((d: ChecklistItemState) => d.itemKey === 'gosi_certificate').referenceNo).toBe('GOSI-77');

    const res = await getReadiness(buildAuthedRequest({ url: readinessUrl, userId: 'usr_tech_a', tenantId: 'ten_demo_riyadh' }), bidParams);
    const body = await res.json();
    expect(body.companyProfile.id).toBe(profileId);
    expect(body.checkDocumentExpiry).toBe(false);
    const gosi = body.readiness.items.find((i: { key: string }) => i.key === 'gosi_certificate');
    expect(gosi.state).toMatchObject({ status: 'ready', referenceNo: 'GOSI-77', source: 'company_profile' });
    expect(gosi.issues).toHaveLength(0);

    // The bid can still say the tender does not ask for it.
    const off = await patchReadiness(
      buildAuthedRequest({
        url: readinessUrl,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'gosi_certificate', status: 'not_applicable' },
      }),
      bidParams
    );
    const offBody = await off.json();
    expect(offBody.readiness.items.find((i: { key: string }) => i.key === 'gosi_certificate').state.status).toBe('not_applicable');

    const audits = await ctx.db.query<{ event_type: string }>(
      `SELECT event_type FROM audit_events WHERE tenant_id = ? AND resource_id = ? AND event_type LIKE 'company.%'`,
      ['ten_demo_riyadh', profileId]
    );
    expect(audits.map((a) => a.event_type)).toEqual(['company.document_updated']);
  });

  it('turns the expiry check on and off for the company', async () => {
    const patch = await patchCompanyDocs(
      buildAuthedRequest({ url: docsUrl, method: 'PATCH', userId: 'usr_admin_a', tenantId: 'ten_demo_riyadh', body: { checkDocumentExpiry: true } }),
      docsParams
    );
    expect(patch.status).toBe(200);
    expect((await patch.json()).profile.checkDocumentExpiry).toBe(true);
    const res = await getReadiness(buildAuthedRequest({ url: readinessUrl, userId: 'usr_tech_a', tenantId: 'ten_demo_riyadh' }), bidParams);
    expect((await res.json()).checkDocumentExpiry).toBe(true);
  });

  it('lets only admins change company documents and keeps tenants apart', async () => {
    const asOwner = await putCompanyDoc(
      buildAuthedRequest({
        url: docsUrl,
        method: 'PUT',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'gosi_certificate', status: 'ready' },
      }),
      docsParams
    );
    expect(asOwner.status).toBe(403);

    const otherTenant = await getCompanyDocs(buildAuthedRequest({ url: docsUrl, userId: 'usr_owner_b', tenantId: 'ten_demo_jeddah' }), docsParams);
    expect(otherTenant.status).toBe(404);

    const notCompanyDoc = await putCompanyDoc(
      buildAuthedRequest({
        url: docsUrl,
        method: 'PUT',
        userId: 'usr_admin_a',
        tenantId: 'ten_demo_riyadh',
        body: { itemKey: 'technical_offer', status: 'ready' },
      }),
      docsParams
    );
    expect(notCompanyDoc.status).toBe(400);
  });

  it('returns the bid and standard contents in both languages', async () => {
    const res = await getToc(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${bidId}/table-of-contents`, userId: 'usr_tech_a', tenantId: 'ten_demo_riyadh' }),
      bidParams
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.standard.technical.length).toBeGreaterThanOrEqual(24);
    for (const e of [...body.bid.technical, ...body.bid.commercial]) {
      expect(e.titleAr).toMatch(ARABIC);
      expect(e.titleEn).not.toMatch(/RTL Ready/);
    }
  });
});
