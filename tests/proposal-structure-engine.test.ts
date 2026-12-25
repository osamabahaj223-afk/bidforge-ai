import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POST as createBid } from '@/app/api/bids/route';
import { GET as getToc, POST as postToc, PATCH as patchToc } from '@/app/api/bids/[id]/toc/route';
import { POST as uploadFile } from '@/app/api/bids/[id]/files/route';
import { POST as processFile } from '@/app/api/bids/[id]/files/[fileId]/process/route';
import {
  COMMERCIAL_MASTER_LIBRARY,
  TECHNICAL_MASTER_LIBRARY,
} from '@/lib/proposal-templates/master-library';
import {
  getIndustryPack,
  inferIndustryPackKey,
  listIndustryPacks,
  registerIndustryPack,
} from '@/lib/proposal-templates/industry-packs';
import { proposalStructure } from '@/lib/proposal-templates/structures';
import { buildAuthedRequest, setupIsolatedTestEnv } from './helpers/test-harness';

describe('Phase 1 — Proposal Structure Engine (Master Libraries, Industry Packs & Tender-Driven TOC)', () => {
  let ctx: Awaited<ReturnType<typeof setupIsolatedTestEnv>>;

  beforeEach(async () => {
    ctx = await setupIsolatedTestEnv();
  });

  afterEach(() => {
    ctx?.cleanup();
  });

  it('provides complete 53 Technical and 36 Commercial master library sections with unique keys', () => {
    expect(TECHNICAL_MASTER_LIBRARY.length).toBe(53);
    expect(COMMERCIAL_MASTER_LIBRARY.length).toBe(36);

    const techKeys = new Set(TECHNICAL_MASTER_LIBRARY.map((s) => s.key));
    const commKeys = new Set(COMMERCIAL_MASTER_LIBRARY.map((s) => s.key));
    expect(techKeys.size).toBe(53);
    expect(commKeys.size).toBe(36);
  });

  it('supports configurable industry template packs and dynamic pack registration', () => {
    const packs = listIndustryPacks();
    expect(packs.map((p) => p.packKey)).toEqual(
      expect.arrayContaining(['it_si', 'manpower', 'epc_construction', 'consulting'])
    );
    expect(inferIndustryPackKey('EPC construction substation civil works HSE QA/QC')).toBe('epc_construction');
    expect(inferIndustryPackKey('Manpower staff augmentation Saudization Nitaqat Iqama')).toBe('manpower');

    registerIndustryPack({
      packKey: 'telecom_custom',
      name: 'Telecom & Fiber',
      description: 'Custom telecom pack',
      defaultCurrency: 'SAR',
      defaultTaxPct: '15',
      technicalSectionKeys: ['tech_cover_page', 'executive_summary', 'technical_architecture'],
      commercialSectionKeys: ['comm_cover_page', 'commercial_pricing_schedule'],
      matchKeywords: ['fiber', '5g', 'telecom'],
    });
    expect(getIndustryPack('telecom_custom').name).toBe('Telecom & Fiber');
  });

  it('analyzes tender documents and generates relevant Technical and Commercial TOCs (not a 53/36 dump)', async () => {
    const createRes = await createBid(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          title: '132kV Substation EPC Construction & Commissioning',
          customerName: 'Saudi Electricity Company',
          opportunityCode: 'RFP-EPC-2026-09',
          deadline: '2026-12-30T14:00:00+03:00',
          responseLanguage: 'en',
          currency: 'SAR',
          bidType: 'rfp',
        },
      })
    );
    expect(createRes.status).toBe(201);
    const { bid } = (await createRes.json()) as { bid: { id: string } };
    const epcBidId = bid.id;

    // Upload an EPC tender text mentioning Bid Bond, Performance Bond, HSE, and Nitaqat
    const form = new FormData();
    form.append(
      'file',
      new File(
        [
          [
            'RFP-EPC-2026-09: Substation Construction & Commissioning.',
            'Two-envelope submission via Etimad.',
            'Technical evaluation weight: 70%. Commercial weight: 30%.',
            'Mandatory: Bid Bond 2%, Performance Bond 5%, validity 120 days, ZATCA VAT 15%.',
            'HSE ISO 45001 and Saudization Nitaqat certificate required. Project Manager CV required.',
          ].join('\n'),
        ],
        'epc-tender.txt',
        { type: 'text/plain' }
      )
    );
    form.append('sourceType', 'rfp');
    const upRes = await uploadFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${epcBidId}/files`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        formData: form,
      }),
      { params: Promise.resolve({ id: epcBidId }) }
    );
    expect(upRes.status).toBe(201);
    const upData = (await upRes.json()) as { file: { id: string } };
    const procRes = await processFile(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${epcBidId}/files/${upData.file.id}/process`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {},
      }),
      { params: Promise.resolve({ id: epcBidId, fileId: upData.file.id }) }
    );
    expect(procRes.status).toBe(200);

    const genRes = await postToc(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${epcBidId}/toc`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { action: 'generate', documentType: 'both' },
      }),
      { params: Promise.resolve({ id: epcBidId }) }
    );
    expect(genRes.status).toBe(201);
    const genData = await genRes.json();
    expect(genData.analysis.industryPackKey).toBe('epc_construction');
    expect(genData.analysis.bondsAndTerms.bidBondMentioned).toBe(true);
    expect(genData.analysis.bondsAndTerms.performanceBondMentioned).toBe(true);
    expect(genData.analysis.bondsAndTerms.validityDays).toBe(120);

    const getRes = await getToc(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${epcBidId}/toc`,
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: epcBidId }) }
    );
    expect(getRes.status).toBe(200);
    const tocData = await getRes.json();

    // The government format, plus the "if it applies" sections this tender's own words call for.
    const techKeys = tocData.technicalSections.map((s: { section_key: string }) => s.section_key);
    const commKeys = tocData.commercialSections.map((s: { section_key: string }) => s.section_key);
    for (const kind of ['technical', 'commercial'] as const) {
      const keys = kind === 'technical' ? techKeys : commKeys;
      const format = proposalStructure('government', kind);
      expect(keys).toEqual(expect.arrayContaining(format.filter((e) => e.level === 'required').map((e) => e.key)));
      expect(keys.length).toBeLessThan(format.length);
    }
    expect(techKeys).toContain('saudization_plan');
    expect(techKeys).toContain('hse_plan');
    expect(commKeys).toContain('bid_bond');

    // Mandatory sections are locked and cannot be removed while locked
    const lockedSec = tocData.technicalSections.find((s: { is_locked: number | boolean }) => Boolean(s.is_locked));
    expect(lockedSec).toBeDefined();
    const removeLocked = await patchToc(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${epcBidId}/toc`,
        method: 'PATCH',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: { operation: 'remove', sectionId: lockedSec.id },
      }),
      { params: Promise.resolve({ id: epcBidId }) }
    );
    expect(removeLocked.status).toBe(409);

    // Save Technical TOC as a reusable template
    const saveTplRes = await postToc(
      buildAuthedRequest({
        url: `http://localhost:3000/api/bids/${epcBidId}/toc`,
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          action: 'save_template',
          documentType: 'technical',
          templateName: 'EPC Substation TOC Template',
        },
      }),
      { params: Promise.resolve({ id: epcBidId }) }
    );
    expect(saveTplRes.status).toBe(201);
    const savedTpl = await saveTplRes.json();
    expect(savedTpl.templateId).toBeTruthy();
  });

  it('imports a client-prescribed TOC preserving client section order and enforces tenant isolation', async () => {
    const impRes = await postToc(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/toc',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
        body: {
          action: 'import_client_toc',
          documentType: 'technical',
          sourceDocName: 'Client-Mandated-Format.docx',
          rawTocText: '1. Transmittal Letter\n2. Proposed Engineering Approach\n3. Saudization Plan',
        },
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(impRes.status).toBe(201);

    const getRes = await getToc(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/toc',
        method: 'GET',
        userId: 'usr_owner_a',
        tenantId: 'ten_demo_riyadh',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    const tocData = await getRes.json();
    expect(tocData.technicalSections.map((s: { title: string }) => s.title)).toEqual([
      'Transmittal Letter',
      'Proposed Engineering Approach',
      'Saudization Plan',
    ]);
    expect(tocData.technicalSections[0].source_doc_name).toBe('Client-Mandated-Format.docx');

    // Cross-tenant isolation check
    const crossRes = await getToc(
      buildAuthedRequest({
        url: 'http://localhost:3000/api/bids/bid_demo_riyadh_01/toc',
        method: 'GET',
        userId: 'usr_owner_b',
        tenantId: 'ten_demo_jeddah',
      }),
      { params: Promise.resolve({ id: 'bid_demo_riyadh_01' }) }
    );
    expect(crossRes.status).toBe(404);
  });
});
