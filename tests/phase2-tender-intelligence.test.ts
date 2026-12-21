import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { POST as processFile } from '@/app/api/bids/[id]/files/[fileId]/process/route';
import { GET as getReport, POST as postReport } from '@/app/api/bids/[id]/intelligence/report/route';
import { PATCH as updateReq } from '@/app/api/bids/[id]/requirements/[requirementId]/route';
import { inspectUploadedFile } from '@/server/security/file-guard';
import { parseCsv, parseDocumentBuffer, serializeTables } from '@/server/services/parser';
import { parseNumericInput } from '@/lib/boq-parser';
import { classifyTenderDocument } from '@/lib/tender-intelligence/classify-document';
import {
  extractClauseRef,
  formatTraceCode,
  nextTraceSequences,
  requirementTypeFor,
  responsibleAgentFor,
} from '@/lib/tender-intelligence/requirement-trace';
import { buildTenderIntelligenceReport, detectJurisdiction, type IntelligencePage } from '@/lib/tender-intelligence/report';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

const TENANT = 'ten_demo_riyadh';
const BID = 'bid_demo_riyadh_01';
const OWNER = 'usr_owner_a';
const OTHER_TENANT_USER = 'usr_owner_b';
const OTHER_TENANT = 'ten_demo_jeddah';

function page(text: string, p = 1, fileName = 'rfp.pdf'): IntelligencePage {
  return { fileId: 'sf_x', fileName, page: p, text };
}

describe('Phase 2: requirement tracing rules', () => {
  it('types requirements and gives each type its own code and owner', () => {
    expect(requirementTypeFor('Technical', 'The system shall support SSO for 5,000 users.')).toBe('technical');
    expect(requirementTypeFor('Commercial', 'Prices shall be quoted per unit.')).toBe('commercial');
    expect(requirementTypeFor('General', 'The bidder must submit a performance bond of 5%.')).toBe('legal');
    expect(requirementTypeFor('General', 'يجب تقديم الضمان الابتدائي مع العرض')).toBe('legal');
    expect(requirementTypeFor('General', 'Offers must be submitted via Etimad before the closing date.')).toBe('administrative');
    expect(requirementTypeFor('Compliance', 'The vendor must comply with the security policy.')).toBe('legal');
    expect(responsibleAgentFor('technical')).toBe('technical');
    expect(responsibleAgentFor('commercial')).toBe('commercial');
    expect(responsibleAgentFor('legal')).toBe('compliance');
    expect(responsibleAgentFor('administrative')).toBe('compliance');
    expect(formatTraceCode('technical', 7)).toBe('TR-007');
    expect(formatTraceCode('legal', 12)).toBe('LG-012');
  });

  it('continues numbering per prefix and never reuses a number', () => {
    const seq = nextTraceSequences(['TR-001', 'TR-009', 'CR-002', null, 'REQ-044', 'XX-100']);
    expect(seq).toEqual({ technical: 9, commercial: 2, legal: 0, administrative: 0 });
  });

  it('reads clause numbers only when the tender gives them', () => {
    expect(extractClauseRef('3.2.1 The contractor shall provide 24/7 support.', null)).toBe('3.2.1');
    expect(extractClauseRef('As per Clause 14.3, the supplier must insure the works.', null)).toBe('14.3');
    expect(extractClauseRef('يجب على المورد الالتزام', 'البند (٥) الضمانات')).toBe('5');
    expect(extractClauseRef('The supplier shall deliver training.', 'Section 4.2 Training')).toBe('4.2');
    expect(extractClauseRef('The supplier shall deliver training.', 'Page 3')).toBeNull();
    // A year or a long number is not a clause.
    expect(extractClauseRef('2026 budget shall cover', null)).toBeNull();
  });
});

describe('Phase 2: document classification', () => {
  it('classifies common tender documents with a confidence and its reasons', () => {
    const boq = classifyTenderDocument('BOQ_v2.xlsx', 'Sheet: BOQ\nRow 1: Item | Description | Unit | Qty | Unit Rate');
    expect(boq.docClass).toBe('boq');
    expect(boq.confidence).toBe('high');
    expect(boq.signals.length).toBeGreaterThan(0);

    expect(classifyTenderDocument('Addendum-1.pdf', 'Addendum No. 1. This addendum supersedes clause 4.').docClass).toBe('addendum');
    expect(classifyTenderDocument('كراسة الشروط.pdf', 'كراسة الشروط والمواصفات للمنافسة العامة').docClass).toBe('rfp');
    expect(classifyTenderDocument('notes.txt', 'Hello world').docClass).toBe('other');
    // "contractor" in a file name is not a "tor" (terms of reference) hit.
    expect(classifyTenderDocument('contractor-list.txt', 'list').docClass).toBe('contract');
  });
});

describe('Phase 2: tender intelligence report', () => {
  const saudiPages: IntelligencePage[] = [
    page(
      [
        'Tender Name: Supply of IT support engineers for the Ministry portal',
        'Tender No.: 260101-ABC-01',
        'The Employer is the Ministry of Digital Services',
        'Offers must be submitted via Etimad. The technical and financial offers shall be submitted in separate envelopes.',
        'Last date for submission of bids: 15/03/2027',
        'Contract duration: 24 months',
        'Bid bond of 2% of the bid value is required.',
        'Offers shall remain valid for 90 days.',
        'Evaluation criteria: technical score 70% and financial score 30%.',
        'Prices in SAR inclusive of VAT. Payment terms: monthly in arrears.',
        'The contractor shall provide 25 engineers on site 24/7.',
        'Bidders must submit a valid Commercial Registration and Zakat certificate.',
        'Liquidated damages of 10% of the contract value apply for delay.',
      ].join('\n')
    ),
  ];

  it('fills fields from the files, each with the file and page it came from', () => {
    const report = buildTenderIntelligenceReport({
      pages: saudiPages,
      documents: [],
      requirements: [
        { traceCode: 'TR-001', type: 'technical', mandatory: true, reviewStatus: 'unreviewed', stale: false },
        { traceCode: 'LG-001', type: 'legal', mandatory: true, reviewStatus: 'compliant', stale: false },
      ],
      contractConditions: [],
      bid: { title: null, clientName: null, tenderNumber: null, referenceNumber: null, submissionDeadline: null, currency: null, jurisdiction: null },
      now: new Date('2026-12-21T00:00:00Z'),
    });
    const f = report.fields;
    expect(f.tenderTitle.value).toContain('IT support engineers');
    expect(f.tenderReference.value).toBe('260101-ABC-01');
    expect(f.client.value).toContain('Ministry of Digital Services');
    expect(f.submissionDeadline.value).toBe('2027-03-15');
    expect(f.contractDuration.value).toBe('24 months');
    expect(f.submissionPlatform.value).toBe('Etimad');
    expect(f.submissionStructure.value).toBe('two_envelope');
    expect(f.bidBond.value).toBe('2%');
    expect(f.offerValidity.value).toBe('90 days');
    expect(f.currency.value).toBe('SAR');
    expect(f.evaluationMethodology.value).toContain('70%');
    for (const key of ['tenderTitle', 'submissionDeadline', 'bidBond'] as const) {
      expect(f[key].sources[0]?.fileName).toBe('rfp.pdf');
      expect(f[key].sources[0]?.page).toBe(1);
    }
    expect(report.jurisdiction.framework).toBe('saudi');
    expect(report.mandatoryDocuments.some((d) => /Commercial Registration/.test(d.text))).toBe(true);
    expect(report.technicalHighlights.some((d) => /24\/7/.test(d.text))).toBe(true);
    expect(report.requirements).toMatchObject({ total: 2, mandatory: 2, unreviewedMandatory: 1 });
    // Not in the text: never filled in.
    expect(f.performanceBond.status).toBe('not_found');
    expect(report.missingInformation).toContain('performanceBond');
  });

  it('falls back to saved bid values and says so, and lists what is still missing', () => {
    const report = buildTenderIntelligenceReport({
      pages: [page('General text with no tender facts at all in it.')],
      documents: [],
      requirements: [],
      contractConditions: [],
      bid: { title: 'Portal bid', clientName: 'Acme', tenderNumber: 'T-9', referenceNumber: null, submissionDeadline: '2027-01-10', currency: 'SAR', jurisdiction: 'KSA' },
    });
    expect(report.fields.tenderTitle).toMatchObject({ status: 'from_bid', value: 'Portal bid', sources: [] });
    expect(report.fields.submissionDeadline.status).toBe('from_bid');
    expect(report.missingInformation).toContain('evaluationMethodology');
    expect(report.missingInformation).not.toContain('tenderTitle');
  });

  it('detects international development-bank tenders and asks when signals are mixed', () => {
    const wb = detectJurisdiction([
      page('This procurement follows the World Bank Procurement Regulations for IPF Borrowers. Bid Data Sheet. Prices in USD.'),
    ]);
    expect(wb.framework).toBe('international');
    expect(wb.internationalSignals).toContain('World Bank');

    const mixed = detectJurisdiction([page('Ministry of Finance, Kingdom of Saudi Arabia. Financed by the World Bank. Submit via Etimad.')]);
    expect(mixed.needsConfirmation).toBe(true);

    const none = detectJurisdiction([page('Nothing about any country here.')]);
    expect(none).toMatchObject({ framework: 'unknown', needsConfirmation: true });
  });
});

describe('Phase 2: more file types', () => {
  it('reads CSV with quotes, commas and semicolons', () => {
    expect(parseCsv('Item,Description,Qty\n1,"Cable, Cat6 ""shielded""",100\n')).toEqual([
      ['Item', 'Description', 'Qty'],
      ['1', 'Cable, Cat6 "shielded"', '100'],
    ]);
    expect(parseCsv('البند;الوصف;الكمية\r\n1;كابل;5')).toEqual([
      ['البند', 'الوصف', 'الكمية'],
      ['1', 'كابل', '5'],
    ]);
  });

  it('parses a CSV upload into BOQ-style rows and a table', async () => {
    const buf = Buffer.from('Item,Description,Unit,Qty\n1,Network switch,No.,4\n', 'utf8');
    expect((await inspectUploadedFile('boq.csv', buf)).ok).toBe(true);
    const parsed = await parseDocumentBuffer('.csv', buf);
    expect(parsed.pages[0]!.text).toContain('Row 2: 1 | Network switch | No. | 4');
    expect(parsed.tables?.[0]?.headers).toEqual(['Item', 'Description', 'Unit', 'Qty']);
  });

  it('reads PowerPoint slides as pages', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file('ppt/presentation.xml', '<p:presentation/>');
    zip.file('ppt/slides/slide2.xml', '<p:sld><a:p><a:r><a:t>Second slide: SLA 99.9%</a:t></a:r></a:p></p:sld>');
    zip.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>Scope &amp; </a:t></a:r><a:r><a:t>approach</a:t></a:r></a:p></p:sld>');
    const buf = await zip.generateAsync({ type: 'nodebuffer' });
    expect((await inspectUploadedFile('briefing.pptx', buf)).ok).toBe(true);
    const parsed = await parseDocumentBuffer('.pptx', buf);
    expect(parsed.pages.map((p) => p.page)).toEqual([1, 2]);
    expect(parsed.pages[0]!.text).toContain('Scope & approach');
    expect(parsed.pages[1]!.text).toContain('SLA 99.9%');
  });

  it('accepts a tender ZIP only when every file in it passes the upload checks', async () => {
    const good = new JSZip();
    good.file('Tender/rfp.txt', 'The supplier shall provide support.');
    good.file('__MACOSX/Tender/._rfp.txt', Buffer.from([0, 1, 2, 3]));
    const goodBuf = await good.generateAsync({ type: 'nodebuffer' });
    const ok = await inspectUploadedFile('tender.zip', goodBuf);
    expect(ok.ok).toBe(true);
    const parsed = await parseDocumentBuffer('.zip', goodBuf);
    expect(parsed.pages).toHaveLength(1);

    const bad = new JSZip();
    bad.file('rfp.txt', 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    // Compressed, so the archive's own bytes do not show the signature: the member check finds it.
    const badCheck = await inspectUploadedFile('tender.zip', await bad.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    expect(badCheck.ok).toBe(false);
    expect(badCheck.code).toBe('zip_member_rejected');

    const fake = new JSZip();
    fake.file('drawing.pdf', 'not really a pdf');
    expect((await inspectUploadedFile('tender.zip', await fake.generateAsync({ type: 'nodebuffer' }))).ok).toBe(false);
  });

  it('caps stored tables and says so', () => {
    const many = Array.from({ length: 205 }, (_, i) => ({ source: `t${i}`, headers: ['a'], rows: [['1']] }));
    const stored = JSON.parse(serializeTables(many)!);
    expect(stored.tables).toHaveLength(200);
    expect(stored.truncated).toBe(true);
    expect(serializeTables([])).toBeNull();
  });

  it('never turns a negative BOQ value positive', () => {
    expect(parseNumericInput('1,250.50')).toBe('1250.50');
    expect(parseNumericInput('١٢٣٫٥')).toBe('123.5');
    expect(parseNumericInput('-500')).toBe('');
    expect(parseNumericInput('(500.00)')).toBe('');
    expect(parseNumericInput('SAR -12')).toBe('');
    expect(parseNumericInput('12.345678')).toBe('');
  });
});

describe('Phase 2: API', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;
  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });
  afterEach(async () => {
    await ctx.cleanup();
  });

  async function upload(name: string, text: string) {
    const fd = new FormData();
    fd.append('file', new File([Buffer.from(text, 'utf8')], name, { type: 'text/plain' }));
    return uploadFile(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/files`, userId: OWNER, tenantId: TENANT, formData: fd }),
      { params: Promise.resolve({ id: BID }) }
    );
  }

  async function process(fileId: string) {
    return processFile(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/files/${fileId}/process`, userId: OWNER, tenantId: TENANT, method: 'POST' }),
      { params: Promise.resolve({ id: BID, fileId }) }
    );
  }

  const TENDER = [
    'Section 4 Technical requirements',
    '4.1 The contractor shall provide 25 IT support engineers on site.',
    '4.2 The system must support single sign-on for all users.',
    'Section 7 Guarantees',
    '7.1 The bidder must submit a bid bond of 2% with the offer.',
    'Offers must be submitted via Etimad before the closing date.',
    'Prices shall be quoted in SAR per month.',
  ].join('\n');

  it('extracts typed, traceable requirements and classifies the file', async () => {
    const up = await upload('Tender Booklet RFP.txt', TENDER);
    expect(up.status).toBe(201);
    const fileId = (await up.json()).file.id as string;
    const pr = await process(fileId);
    expect(pr.status).toBe(200);
    const out = await pr.json();
    expect(out.insertedCount).toBeGreaterThanOrEqual(4);
    expect(out.docClass.docClass).toBe('rfp');

    const reqs = await ctx.db.query<{
      trace_code: string;
      requirement_type: string;
      clause_ref: string | null;
      responsible_agent: string;
      text: string;
    }>(`SELECT trace_code, requirement_type, clause_ref, responsible_agent, text FROM extracted_requirements WHERE bid_id = ? AND source_file_id = ? ORDER BY created_at`, [BID, fileId]);
    const byText = (s: string) => reqs.find((r) => r.text.includes(s))!;
    expect(byText('25 IT support engineers')).toMatchObject({ requirement_type: 'technical', clause_ref: '4.1', responsible_agent: 'technical' });
    expect(byText('25 IT support engineers').trace_code).toMatch(/^TR-\d{3}$/);
    expect(byText('bid bond')).toMatchObject({ requirement_type: 'legal', clause_ref: '7.1', responsible_agent: 'compliance' });
    expect(byText('bid bond').trace_code).toMatch(/^LG-\d{3}$/);
    expect(byText('Etimad')).toMatchObject({ requirement_type: 'administrative', responsible_agent: 'compliance' });
    expect(byText('quoted in SAR')).toMatchObject({ requirement_type: 'commercial', responsible_agent: 'commercial' });
    expect(new Set(reqs.map((r) => r.trace_code)).size).toBe(reqs.length);

    const file = await ctx.db.queryOne<{ doc_class: string; doc_class_confidence: string }>(
      `SELECT doc_class, doc_class_confidence FROM source_files WHERE id = ?`,
      [fileId]
    );
    expect(file?.doc_class).toBe('rfp');

    // The person records the interpretation and evidence on a requirement.
    const target = await ctx.db.queryOne<{ id: string }>(
      `SELECT id FROM extracted_requirements WHERE bid_id = ? AND trace_code = ?`,
      [BID, byText('25 IT support engineers').trace_code]
    );
    const patch = await updateReq(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${BID}/requirements/${target!.id}`,
        method: 'PATCH',
        userId: OWNER,
        tenantId: TENANT,
        body: { interpretation: '25 people on site in business hours', evidenceText: 'CV pack, Annex C', clauseRef: '4.1(a)' },
      }),
      { params: Promise.resolve({ id: BID, requirementId: target!.id }) }
    );
    expect(patch.status).toBe(200);
    const saved = await ctx.db.queryOne<{ interpretation: string; evidence_text: string; clause_ref: string }>(
      `SELECT interpretation, evidence_text, clause_ref FROM extracted_requirements WHERE id = ?`,
      [target!.id]
    );
    expect(saved).toEqual({ interpretation: '25 people on site in business hours', evidence_text: 'CV pack, Annex C', clause_ref: '4.1(a)' });
  });

  it('refuses an identical re-upload and keeps a renamed copy without adding its requirements again', async () => {
    const first = await upload('rfp-a.txt', TENDER);
    const firstId = (await first.json()).file.id as string;
    await process(firstId);

    const same = await upload('rfp-a.txt', TENDER);
    expect(same.status).toBe(409);
    expect((await same.json()).code).toBe('duplicate_file');

    const copy = await upload('copy-of-rfp.txt', TENDER);
    expect(copy.status).toBe(201);
    const copyBody = await copy.json();
    expect(copyBody.duplicateOf.id).toBe(firstId);
    const pr = await process(copyBody.file.id);
    const prBody = await pr.json();
    expect(prBody.insertedCount).toBe(0);
    expect(prBody.duplicateOf).toBe(firstId);
  });

  it('stores numbered report versions, scoped to the tenant', async () => {
    const up = await upload('rfp-report.txt', TENDER);
    await process((await up.json()).file.id);

    const empty = await getReport(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/intelligence/report`, userId: OWNER, tenantId: TENANT }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect((await empty.json()).report).toBeNull();

    const gen = async () =>
      postReport(
        buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/intelligence/report`, method: 'POST', userId: OWNER, tenantId: TENANT, body: {} }),
        { params: Promise.resolve({ id: BID }) }
      );
    const r1 = await gen();
    expect(r1.status).toBe(201);
    const b1 = await r1.json();
    expect(b1.report.version).toBe(1);
    expect(b1.report.report.fields.submissionPlatform.value).toBe('Etimad');
    expect(b1.report.report.fields.submissionPlatform.sources[0].fileName).toBeTruthy();
    expect(b1.report.report.requirements.byType.technical).toBeGreaterThan(0);
    const r2 = await gen();
    expect((await r2.json()).report.version).toBe(2);

    const latest = await getReport(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/intelligence/report`, userId: OWNER, tenantId: TENANT }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect((await latest.json()).report.version).toBe(2);

    const foreign = await getReport(
      buildAuthedRequest({ url: `http://localhost:3000/api/bids/${BID}/intelligence/report`, userId: OTHER_TENANT_USER, tenantId: OTHER_TENANT }),
      { params: Promise.resolve({ id: BID }) }
    );
    expect(foreign.status).toBe(404);
  });
});
