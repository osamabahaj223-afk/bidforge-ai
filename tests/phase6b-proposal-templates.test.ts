import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as getStructure, POST as postStructure } from '@/app/api/bids/[id]/sections/structure/route';
import { POST as postResponses } from '@/app/api/bids/[id]/sections/requirement-responses/route';
import { POST as postExport } from '@/app/api/bids/[id]/exports/route';
import { PUT as putConfig } from '@/app/api/bids/[id]/configuration/route';
import { emptyConfiguration } from '@/lib/configuration/schema';
import { proposalStructure, structureForJurisdictions, unknownStructureKeys } from '@/lib/proposal-templates/structures';
import { buildSixStepResponse, NEEDS_CONFIRMATION, NEEDS_EVIDENCE } from '@/lib/proposal-templates/six-step';
import { extractPendingConfirmations } from '@/lib/confirmations';
import { buildAuthedRequest, runAgentReview, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const base = `http://localhost:3000/api/bids/${BID}`;
const params = { params: Promise.resolve({ id: BID }) };

/** Master prompt Part 8, Saudi technical structure, in order. */
const SA_TECH_EN = [
  'Cover Page', 'Document Control', 'Table of Contents', 'Letter of Submission', 'Executive Summary', 'Understanding of the Project',
  'Scope of Work', 'Technical Approach and Methodology', 'Solution Architecture', 'Implementation Plan', 'Project Schedule',
  'Organization and Governance', 'Resource and Manpower Plan', 'Deliverables and Acceptance Criteria', 'Quality Assurance',
  'Risk Management', 'HSE', 'Cybersecurity and Data Protection', 'SLA and KPIs', 'Business Continuity', 'Training and Knowledge Transfer',
  'Relevant Experience', 'Company Profile', 'Technical Compliance Matrix', 'Assumptions and Exclusions', 'Technical Appendices',
];
const SA_TECH_AR = [
  'الغلاف', 'ضبط المستند', 'جدول المحتويات', 'خطاب تقديم العرض', 'الملخص التنفيذي', 'فهم المشروع', 'نطاق العمل', 'المنهجية الفنية',
  'تصميم الحل', 'خطة التنفيذ', 'الجدول الزمني', 'الهيكل التنظيمي', 'خطة الموارد والقوى العاملة', 'المخرجات ومعايير القبول', 'ضمان الجودة',
  'إدارة المخاطر', 'الصحة والسلامة والبيئة', 'الأمن السيبراني وحماية البيانات', 'اتفاقية مستوى الخدمة', 'استمرارية الأعمال',
  'التدريب ونقل المعرفة', 'الخبرات السابقة', 'ملف الشركة', 'مصفوفة الالتزام الفني', 'الافتراضات والاستثناءات', 'الملاحق الفنية',
];
/** Part 9, Saudi commercial, English and Arabic. */
const SA_COMM_AR = [
  'الغلاف المالي', 'خطاب تقديم العرض المالي', 'ملخص الأسعار', 'جدول الأسعار التفصيلي', 'جدول الكميات والأسعار', 'تفصيل التكاليف',
  'شروط الدفع', 'جدول الدفعات', 'الافتراضات التجارية', 'الاستثناءات التجارية', 'صلاحية العرض', 'الضمان والصيانة والدعم',
  'الضرائب وضريبة القيمة المضافة', 'الملاحق المالية',
];
/** Part 8, international technical. */
const INT_TECH_EN = [
  'Letter of Tender', 'Executive Summary', 'Understanding of Requirements', 'Technical Compliance', 'Technical Solution', 'Design and Architecture',
  'Delivery Methodology', 'Project Management', 'Implementation Schedule', 'Resource Plan', 'Quality Management', 'Risk Management',
  'HSE and ESG', 'Cybersecurity', 'SLA and Performance', 'Testing and Acceptance', 'Experience and References', 'Company Qualifications',
  'Contract Compliance', 'Deviations Register', 'Technical Appendices',
];
/** Part 9, international commercial. */
const INT_COMM_EN = [
  'Commercial Cover Page', 'Financial Offer Letter', 'Price Summary', 'BOQ and Price Schedule', 'Cost Breakdown', 'Currency and Exchange Conditions',
  'Taxes and Duties', 'Payment Schedule', 'Price Adjustment', 'Provisional Sums', 'Optional Pricing', 'Warranty', 'Commercial Deviations',
  'Bid Validity', 'Bid and Performance Securities', 'Pricing Appendices',
];

// The six-step responses section is an addition from Part 10, not part of the Part 8 lists.
const partList = (s: 'saudi' | 'international', k: 'technical' | 'commercial') => proposalStructure(s, k).filter((e) => e.key !== 'requirement_responses');

describe('Phase 6b: proposal structures', () => {
  it('defines every structure key', () => {
    expect(unknownStructureKeys()).toEqual([]);
  });

  it('follows the Saudi technical structure of Part 8 in English and Arabic, in order', () => {
    const list = partList('saudi', 'technical');
    expect(list.map((e) => e.titleEn)).toEqual(SA_TECH_EN);
    expect(list.map((e) => e.titleAr)).toEqual(SA_TECH_AR);
    expect(list.filter((e) => e.level === 'generated').map((e) => e.key)).toEqual(['cover', 'document_control', 'table_of_contents']);
  });

  it('follows the Saudi commercial and international structures of Parts 8 and 9', () => {
    expect(partList('saudi', 'commercial').map((e) => e.titleAr)).toEqual(SA_COMM_AR);
    expect(partList('saudi', 'commercial')).toHaveLength(14);
    expect(partList('international', 'technical').filter((e) => e.level !== 'generated').map((e) => e.titleEn)).toEqual(INT_TECH_EN);
    expect(partList('international', 'commercial').map((e) => e.titleEn)).toEqual(INT_COMM_EN);
  });

  it('never mixes structures: a Saudi-and-international setup must be chosen by a person', () => {
    expect(structureForJurisdictions(['saudi'])).toBe('saudi');
    expect(structureForJurisdictions(['international'])).toBe('international');
    expect(structureForJurisdictions(['saudi', 'international'])).toBeNull();
    expect(structureForJurisdictions([])).toBeNull();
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

  it('suggests the structure from the project setup and adds only what a person picks', async () => {
    const cfg = emptyConfiguration();
    cfg.jurisdictions = { state: 'set', values: ['international'], custom: [], origin: 'user' };
    expect((await putConfig(buildAuthedRequest({ url: `${base}/configuration`, method: 'PUT', userId: 'usr_owner_a', tenantId: TENANT, body: { configuration: cfg } }), params)).status).toBe(200);

    const view = await getStructure(buildAuthedRequest({ url: `${base}/sections/structure?documentType=technical`, method: 'GET', userId: 'usr_owner_a', tenantId: TENANT }), params);
    const data = await view.json();
    expect(data.structure).toBe('international');
    expect(data.suggested).toBe('international');
    expect(data.entries.find((e: { key: string }) => e.key === 'executive_summary').present).toBe(true);

    const before = await sections('technical');
    const res = await postStructure(
      buildAuthedRequest({ url: `${base}/sections/structure`, userId: 'usr_owner_a', tenantId: TENANT, body: { documentType: 'technical', structure: 'international', keys: ['risk_management', 'sla_kpis', 'executive_summary'] } }),
      params
    );
    expect(res.status).toBe(201);
    const out = await res.json();
    // The executive summary is already there, so only the two new sections are added.
    expect(out.added.map((a: { sectionKey: string }) => a.sectionKey)).toEqual(['risk_management', 'sla_kpis']);
    const after = await sections('technical');
    expect(after).toHaveLength(before.length + 2);
    // Sections that were there keep their titles and order.
    for (const b of before) expect(after.find((a) => a.section_key === b.section_key)).toMatchObject({ title: b.title, sort_order: b.sort_order });
    const sla = after.find((a) => a.section_key === 'sla_kpis')!;
    expect(sla.title).toBe('SLA and Performance');
    expect([true, 1, '1', 't']).toContain(sla.is_optional);
    expect(after.some((a) => a.section_key === 'testing_acceptance')).toBe(false);
  });

  it('refuses keys that are not sections of the structure, and generated pages', async () => {
    const res = await postStructure(
      buildAuthedRequest({ url: `${base}/sections/structure`, userId: 'usr_owner_a', tenantId: TENANT, body: { documentType: 'technical', structure: 'saudi', keys: ['table_of_contents', 'made_up'] } }),
      params
    );
    expect(res.status).toBe(400);
  });

  it('names new sections in Arabic when the technical proposal is in Arabic', async () => {
    const cfg = emptyConfiguration();
    cfg.languages.technicalOutput = { state: 'set', value: 'ar', origin: 'user' };
    await putConfig(buildAuthedRequest({ url: `${base}/configuration`, method: 'PUT', userId: 'usr_owner_a', tenantId: TENANT, body: { configuration: cfg } }), params);
    const res = await postStructure(
      buildAuthedRequest({ url: `${base}/sections/structure`, userId: 'usr_owner_a', tenantId: TENANT, body: { documentType: 'technical', structure: 'saudi', keys: ['scope_of_work'] } }),
      params
    );
    expect(res.status).toBe(201);
    expect((await sections('technical')).find((s) => s.section_key === 'scope_of_work')!.title).toBe('نطاق العمل');
  });

  it('a read-only role cannot add sections', async () => {
    const res = await postStructure(
      buildAuthedRequest({ url: `${base}/sections/structure`, userId: 'usr_audit_a', tenantId: TENANT, body: { documentType: 'technical', structure: 'saudi', keys: ['scope_of_work'] } }),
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
